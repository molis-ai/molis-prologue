import type { createPrivateResults } from "../../runtime/core/index.js";
import {
  createPrologueError,
  stableStringify,
  isJsonData,
  isPrologueError,
  redactPublicText,
  validateExactRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import { decodeJsonOutput, type ModelEvent, type ModelParams, type ModelProtocol } from "../../model/core/index.js";
import { isPlainRecord } from "../../host/core/index.js";
import type { FunctionRegistry } from "./contract.js";

/** 一次函数执行的终态回执。带键时产出保存在应用作用域的加密结果中。 */
export interface FunctionReceipt {
  readonly runRef: ExactRef<"run">;
  readonly contractRef: ExactRef<"function-contract">;
  /** 只有带了键的那一次才有。 */
  readonly idempotencyKey?: string;
  /** 通过校验的类型化结果。 */
  readonly output: unknown;
  /** 这次是不是从结果缓存里恢复的。**恢复时 Provider 次数为零。** */
  readonly replayed: boolean;
}

export interface FunctionRunInput {
  readonly contractRef: ExactRef<"function-contract">;
  readonly input: unknown;
  /**
   * 可选。**只在想复用结果时给**：同键同内容回原回执、不再打模型，
   * 同键不同内容冲突。不给就是一次普通调用，每次都真跑。
   *
   * 函数调用不改外界，所以失败（超时、不是 JSON、校验不过、模型报错）
   * 不占这把键——同一个键直接重试就是。
   */
  readonly idempotencyKey?: string;
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly params?: ModelParams;
  readonly timeoutMs?: number;
  /**
   * 怎么把输入变成给模型的话。**App 的事**——Prologue 不认识业务。
   * 不给就用一份朴素的默认：把输入序列化，要求只回 JSON。
   */
  readonly prompt?: (input: unknown) => string;
}

/** 一次模型往返。由装配根接到 Session/Run 上——**不是第二条循环**。 */
export type FunctionCaller = (input: {
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly text: string;
  readonly params?: ModelParams;
  readonly timeoutMs?: number;
}) => Promise<{ readonly runRef: ExactRef<"run">; readonly text: string; readonly terminal: ModelEvent }>;

export interface FunctionAttempt {
  readonly receipt: FunctionReceipt;
  readonly completedAtMs: number;
}

export interface FunctionEngine {
  run(input: FunctionRunInput): Promise<FunctionReceipt>;
  /** Specify the contract when multiple functions share a key. Without it, read the most recent registered result. */
  replay(idempotencyKey: string, contractRef?: ExactRef<"function-contract">): Promise<FunctionReceipt>;
}

function checkKey(key: unknown): void {
  if (typeof key !== "string") throw createPrologueError("FUNCTION_INPUT_INVALID", "A function result key must be a string.");
}

function snapshotRequest(submitted: FunctionRunInput, contractRef: ExactRef<"function-contract">): FunctionRunInput {
  try {
    return {
      ...submitted,
      contractRef,
      input: structuredClone(submitted.input),
      credentialRef: { ...submitted.credentialRef },
      ...(submitted.params && { params: structuredClone(submitted.params) }),
    };
  } catch {
    throw createPrologueError("FUNCTION_INPUT_INVALID", "The function input or model parameters could not be copied. Nothing was sent.");
  }
}

function safeFingerprint(input: unknown): string {
  try {
    if (!isJsonData(input)) throw new TypeError();
    return stableStringify(input);
  } catch {
    throw createPrologueError(
      "FUNCTION_INPUT_INVALID",
      "That input cannot be serialized as JSON; nothing was sent.",
    );
  }
}

/** 稳定序列化：键排序，让同一份输入永远得到同一个指纹。 */
function protectedOutput(validators: ReturnType<FunctionRegistry["validatorsOf"]>) {
  const validate = validators.validateOutput.bind(validators);
  return (output: unknown, input: unknown) => validate(structuredClone(output), structuredClone(input));
}

function defaultPrompt(input: unknown): string {
  return (
    "Answer with a single JSON object and nothing else. No prose, no code fence.\n\n" +
    `Input:\n${safeFingerprint(input)}`
  );
}

/**
 * 从模型回的文本里取出 JSON。
 *
 * **取不出来就是失败**，不把整段文字当成「差不多的结果」交差——
 * 那正是这块要挡住的事。
 */
function parseOutput(text: string): unknown {
  const decoded = decodeJsonOutput(text, { allowCodeFence: true });
  if (decoded.ok) return decoded.value;
  throw createPrologueError(
    "FUNCTION_OUTPUT_INVALID",
    "The model's reply was not a JSON object; it was not turned into a typed result.",
  );
}

/** 打一次模型、按这次的输入验输出。成功才有回执；任何失败都只是抛出，什么也不留。 */
async function callOnce(
  call: FunctionCaller,
  input: FunctionRunInput,
  validators: ReturnType<FunctionRegistry["validatorsOf"]>,
): Promise<FunctionReceipt> {
  const called = await call({
    protocol: input.protocol,
    endpoint: input.endpoint,
    model: input.model,
    credentialRef: input.credentialRef,
    text: input.prompt ? input.prompt(structuredClone(input.input)) : defaultPrompt(input.input),
    ...(input.params === undefined ? {} : { params: input.params }),
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
  });

  if (called.terminal.type !== "completed") {
    throw createPrologueError(
      "FUNCTION_RUN_FAILED",
      `That function run ended as ${called.terminal.type}; there is no typed result.`,
    );
  }

  const output = parseOutput(called.text);
  const outputCheck = validators.validateOutput(output, input.input);
  if (!outputCheck.ok) {
    throw createPrologueError(
      "FUNCTION_OUTPUT_INVALID",
      `The model's reply does not satisfy the contract: ${redactPublicText(outputCheck.why)}. It was not turned into a typed result.`,
    );
  }

  return {
    runRef: called.runRef,
    contractRef: input.contractRef,
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    output,
    replayed: false,
  };
}

export function createFunctionEngine(deps: {
  readonly registry: FunctionRegistry;
  readonly call: FunctionCaller;
  readonly results: ReturnType<typeof createPrivateResults<FunctionAttempt>>;
  readonly now: () => Promise<number>;
  readonly onSkipped: () => void;
}): FunctionEngine {
  // Only live calls are held here. The Runtime ledger owns all completed results.
  const pending = new Map<string, { fingerprint: string; work: Promise<FunctionReceipt> }>();
  const conflict = () => createPrologueError("FUNCTION_IDEMPOTENCY_CONFLICT", "This key was used for a different function input.");
  const load = async (id: string, key: string) => {
    try {
      const saved = await deps.results.get(id, key);
      if (!saved) return undefined;
      const malformed = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "A function result could not be decoded.");
      const value = saved.value;
      if (!value || !Number.isFinite(value.completedAtMs) || !isPlainRecord(value.receipt) ||
          value.receipt.idempotencyKey !== key || !("output" in value.receipt)) throw malformed();
      try {
        const ref = validateExactRef(value.receipt.contractRef, "function-contract");
        if (ref.id !== id || ref.revision !== 1) throw malformed();
        validateExactRef(value.receipt.runRef, "run");
        return { ...saved, original: JSON.parse(saved.fingerprint) as unknown };
      } catch { throw malformed(); }
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "STORAGE_RECONCILE_REQUIRED") throw error;
      deps.onSkipped();
      throw error;
    }
  };
  type Saved = NonNullable<Awaited<ReturnType<typeof load>>>;
  const execute = async (input: FunctionRunInput, key: string, fingerprint: string,
    validators: ReturnType<FunctionRegistry["validatorsOf"]>): Promise<FunctionReceipt> => {
    const id = input.contractRef.id;
    const prior = await load(id, key);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw conflict();
      if (validators.validateOutput(prior.value.receipt.output, input.input).ok) return { ...prior.value.receipt, replayed: true };
      await prior.discard();
    }
    const receipt = await callOnce(deps.call, input, validators);
    try {
      const saved = await deps.results.record(id, key, fingerprint, { receipt, completedAtMs: await deps.now() });
      if (!saved.replayed) return receipt;
      const winner = await load(id, key);
      if (!winner || winner.fingerprint !== fingerprint) throw conflict();
      if (!validators.validateOutput(winner.value.receipt.output, input.input).ok)
        throw createPrologueError("FUNCTION_OUTPUT_INVALID", "The committed result does not satisfy the current validator.");
      return { ...winner.value.receipt, replayed: true };
    } catch (error) {
      if (isPrologueError(error) && error.code === "RUNTIME_IDEMPOTENCY_CONFLICT") throw conflict();
      throw error;
    }
  };
  return {
    async run(submitted) {
      const contract = deps.registry.resolve(submitted.contractRef);
      const attached = deps.registry.validatorsOf(contract.ref);
      const validators = {
        validateInput: attached.validateInput.bind(attached),
        validateOutput: protectedOutput(attached),
      };
      const snapshot = snapshotRequest(submitted, contract.ref);
      const key = snapshot.idempotencyKey;
      if (key !== undefined) checkKey(key);
      const check = validators.validateInput(structuredClone(snapshot.input));
      if (!check.ok) throw createPrologueError("FUNCTION_INPUT_INVALID", `The function input did not pass validation. ${redactPublicText(check.why)}. Nothing was sent.`);
      if (key === undefined) return callOnce(deps.call, snapshot, validators);
      const fingerprint = safeFingerprint(snapshot.input);
      const identity = JSON.stringify([contract.id, key]);
      const active = pending.get(identity);
      if (active) {
        if (active.fingerprint !== fingerprint) throw conflict();
        const result = structuredClone(await active.work);
        if (!validators.validateOutput(result.output, snapshot.input).ok)
          throw createPrologueError("FUNCTION_OUTPUT_INVALID", "The concurrent result does not satisfy this validator.");
        return { ...result, replayed: true };
      }
      const work = execute(snapshot, key, fingerprint, validators);
      pending.set(identity, { fingerprint, work });
      try { return await work; } finally { pending.delete(identity); }
    },
    async replay(key, ref) {
      checkKey(key);
      const contracts = ref ? [deps.registry.resolve(ref)] : deps.registry.list();
      let latest: Saved | undefined;
      for (const contract of contracts) {
        const saved = await load(contract.id, key).catch(error => {
          if (!isPrologueError(error) || error.code !== "STORAGE_RECONCILE_REQUIRED") throw error;
          return undefined;
        });
        if (saved && (!latest || saved.value.completedAtMs >= latest.value.completedAtMs)) latest = saved;
      }
      if (!latest) throw createPrologueError("FUNCTION_RUN_NOT_REPLAYABLE", "No successful function result is held under that key.");
      const receipt = latest.value.receipt;
      const current = deps.registry.resolve(receipt.contractRef);
      if (current.attached && !protectedOutput(deps.registry.validatorsOf(current.ref))(receipt.output, latest.original).ok)
        throw createPrologueError("FUNCTION_OUTPUT_INVALID", "The saved result does not satisfy the current validator.");
      return { ...receipt, replayed: true };
    },
  };
}
