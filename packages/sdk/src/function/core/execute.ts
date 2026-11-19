import {
  createPrologueError,
  stableStringify,
  type ExactRef,
} from "../../kernel/core/index.js";
import { decodeJsonOutput, type ModelEvent, type ModelParams, type ModelProtocol } from "../../model/core/index.js";
import { isPlainRecord } from "../../host/core/index.js";
import type { FunctionRegistry } from "./contract.js";

/** 一次函数执行的终态回执。**大正文只留引用**，不塞整篇进来。 */
export interface FunctionReceipt {
  readonly runRef: ExactRef<"run">;
  readonly contractRef: ExactRef<"function-contract">;
  /** 冻住的约定版本。回放时对不上就失败，不改快照去迁就新定义。 */
  readonly contractVersion: number;
  readonly idempotencyKey: string;
  /** 通过校验的类型化结果。 */
  readonly output: unknown;
  /** 这次是不是从幂等账里恢复的。**恢复时 Provider 次数为零。** */
  readonly replayed: boolean;
}

export interface FunctionRunInput {
  readonly contractRef: ExactRef<"function-contract">;
  readonly input: unknown;
  /** 必填。没有幂等键就没法说「同一次」是哪一次。 */
  readonly idempotencyKey: string;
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

/**
 * 一次类型化调用走到哪一步了。
 *
 * **崩溃之后要问得出来。** 只记「成功了没有」的话，一次崩在派出和
 * 回执之间的调用会看起来像从没发生过——而它可能已经花了钱、已经
 * 在对方那边留下了记录。
 */
export type FunctionPhase =
  /** 合同和输入已经冻住、截止已经设好，**还没派出**。 */
  | "prepared"
  /** 已经派出，结果未知。**这一档不许当成功，也不许自动重试。** */
  | "dispatched"
  /** 拿到通过校验的结果。 */
  | "settled";

export interface FunctionAttempt {
  readonly idempotencyKey: string;
  readonly phase: FunctionPhase;
  readonly contractVersion: number;
  /** 冻住的输入指纹。同键不同内容是冲突。 */
  readonly inputFingerprint: string;
  /** 这次的截止。**派出之前就设好**，不然一次挂住的调用没人收得了。 */
  readonly deadlineAtMs: number | undefined;
  /** 只有 `settled` 才有。 */
  readonly receipt?: FunctionReceipt;
}

/** 读回来的尝试账是不是这个形状。阶段必须是三种之一——**认不出的阶段不能当成「没发生过」**。 */
export function isFunctionAttempt(value: unknown): value is FunctionAttempt {
  return (
    isPlainRecord(value) &&
    typeof value.idempotencyKey === "string" &&
    (value.phase === "prepared" || value.phase === "dispatched" || value.phase === "settled") &&
    typeof value.contractVersion === "number" &&
    typeof value.inputFingerprint === "string" &&
    (value.deadlineAtMs === undefined || typeof value.deadlineAtMs === "number") &&
    (value.receipt === undefined || isPlainRecord(value.receipt))
  );
}

/**
 * 尝试账落在哪。**不给就是不落盘**——那时崩溃之后什么也问不出来，
 * 而这一册的完成门要求问得出来。
 */
export interface FunctionAttemptStore {
  load(): Promise<readonly FunctionAttempt[]>;
  save(attempt: FunctionAttempt): Promise<void>;
}

export interface FunctionEngine {
  run(input: FunctionRunInput): Promise<FunctionReceipt>;
  /**
   * 这把钥匙走到哪一步了。**崩溃之后按它问**：准备没准备、派出
   * 没派出。查不到就是没准备过。
   */
  inspect(idempotencyKey: string): Promise<FunctionAttempt | undefined>;
  /** 把落盘的尝试账读回来。重启后先调它。 */
  hydrate(): Promise<void>;
  /** 按幂等键回放已终态的结果。**不再打模型。** */
  replay(idempotencyKey: string): Promise<FunctionReceipt>;
}

interface LedgerEntry {
  readonly receipt: FunctionReceipt;
  /** 这次输入的指纹。同键不同内容是冲突，不是回放。 */
  readonly inputFingerprint: string;
  readonly contractVersion: number;
}

/** 稳定序列化：键排序，让同一份输入永远得到同一个指纹。 */
function defaultPrompt(input: unknown): string {
  return (
    "Answer with a single JSON object and nothing else. No prose, no code fence.\n\n" +
    `Input:\n${stableStringify(input)}`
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

async function executeFreshFunctionAttempt(
  deps: {
    readonly call: FunctionCaller;
    readonly now?: () => Promise<number>;
    readonly remember: (attempt: FunctionAttempt) => Promise<void>;
    readonly recordSettled: (key: string, entry: LedgerEntry) => void;
  },
  input: FunctionRunInput,
  contractVersion: number,
  validators: ReturnType<FunctionRegistry["validatorsOf"]>,
  fingerprint: string,
): Promise<FunctionReceipt> {
  const startedAtMs = (await deps.now?.()) ?? 0;
  const deadlineAtMs = input.timeoutMs === undefined ? undefined : startedAtMs + input.timeoutMs;
  await deps.remember({
    idempotencyKey: input.idempotencyKey,
    phase: "prepared",
    contractVersion,
    inputFingerprint: fingerprint,
    deadlineAtMs,
  });

  const text = (input.prompt ?? defaultPrompt)(input.input);
  await deps.remember({
    idempotencyKey: input.idempotencyKey,
    phase: "dispatched",
    contractVersion,
    inputFingerprint: fingerprint,
    deadlineAtMs,
  });
  const called = await deps.call({
    protocol: input.protocol,
    endpoint: input.endpoint,
    model: input.model,
    credentialRef: input.credentialRef,
    text,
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
      `The model's reply does not satisfy the contract: ${outputCheck.why}. It was not turned into a typed result.`,
    );
  }

  const receipt: FunctionReceipt = {
    runRef: called.runRef,
    contractRef: input.contractRef,
    contractVersion,
    idempotencyKey: input.idempotencyKey,
    output,
    replayed: false,
  };
  await deps.remember({
    idempotencyKey: input.idempotencyKey,
    phase: "settled",
    contractVersion,
    inputFingerprint: fingerprint,
    deadlineAtMs,
    receipt,
  });
  deps.recordSettled(input.idempotencyKey, {
    receipt,
    inputFingerprint: fingerprint,
    contractVersion,
  });
  return receipt;
}

export function createFunctionEngine(deps: {
  readonly registry: FunctionRegistry;
  readonly call: FunctionCaller;
  readonly attempts?: FunctionAttemptStore;
  readonly now?: () => Promise<number>;
}): FunctionEngine {
  const ledger = new Map<string, LedgerEntry>();
  const phases = new Map<string, FunctionAttempt>();
  const inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly contractVersion: number; readonly work: Promise<FunctionReceipt> }
  >();

  const remember = async (attempt: FunctionAttempt): Promise<void> => {
    await deps.attempts?.save(attempt);
    phases.set(attempt.idempotencyKey, attempt);
  };

  const replayFrom = (entry: LedgerEntry, contractVersion: number): FunctionReceipt => {
    if (entry.contractVersion !== contractVersion) {
      throw createPrologueError(
        "FUNCTION_CONTRACT_CONFLICT",
        `That result was produced under contract version ${entry.contractVersion}; ` +
          `it cannot be replayed as version ${contractVersion}.`,
      );
    }
    return { ...entry.receipt, replayed: true };
  };

  return {
    async run(input): Promise<FunctionReceipt> {
      if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A function run needs an idempotency key.");
      }
      const contract = deps.registry.resolve(input.contractRef);
      const validators = deps.registry.validatorsOf(input.contractRef);
      const fingerprint = stableStringify(input.input);
      const held = ledger.get(input.idempotencyKey);
      if (held !== undefined) {
        if (held.inputFingerprint !== fingerprint) {
          throw createPrologueError(
            "FUNCTION_IDEMPOTENCY_CONFLICT",
            "That idempotency key was already used with different input.",
          );
        }
        return replayFrom(held, contract.version);
      }

      const active = inFlight.get(input.idempotencyKey);
      if (active !== undefined) {
        if (active.fingerprint !== fingerprint) {
          throw createPrologueError(
            "FUNCTION_IDEMPOTENCY_CONFLICT",
            "That idempotency key is already running with different input.",
          );
        }
        if (active.contractVersion !== contract.version) {
          throw createPrologueError(
            "FUNCTION_CONTRACT_CONFLICT",
            `That idempotency key is already running under contract version ${active.contractVersion}.`,
          );
        }
        const receipt = await active.work;
        return { ...receipt, replayed: true };
      }

      const seen = phases.get(input.idempotencyKey);
      if (seen?.phase === "dispatched") {
        throw createPrologueError(
          "FUNCTION_RUN_FAILED",
          "That idempotency key was dispatched but never settled; its outcome is unknown. " +
            "Reconcile it before running it again.",
        );
      }

      const inputCheck = validators.validateInput(input.input);
      if (!inputCheck.ok) {
        throw createPrologueError(
          "FUNCTION_INPUT_INVALID",
          `That input does not satisfy the contract: ${inputCheck.why}. Nothing was sent.`,
        );
      }

      const work = executeFreshFunctionAttempt(
        {
          call: deps.call,
          ...(deps.now === undefined ? {} : { now: deps.now }),
          remember,
          recordSettled: (key, entry) => { ledger.set(key, entry); },
        },
        input,
        contract.version,
        validators,
        fingerprint,
      );
      inFlight.set(input.idempotencyKey, { fingerprint, contractVersion: contract.version, work });
      try {
        return await work;
      } finally {
        if (inFlight.get(input.idempotencyKey)?.work === work) {
          inFlight.delete(input.idempotencyKey);
        }
      }
    },

    async inspect(idempotencyKey): Promise<FunctionAttempt | undefined> {
      return phases.get(idempotencyKey);
    },

    async hydrate(): Promise<void> {
      for (const attempt of (await deps.attempts?.load()) ?? []) {
        phases.set(attempt.idempotencyKey, attempt);
        if (attempt.phase === "settled" && attempt.receipt !== undefined) {
          ledger.set(attempt.idempotencyKey, {
            receipt: attempt.receipt,
            inputFingerprint: attempt.inputFingerprint,
            contractVersion: attempt.contractVersion,
          });
        }
      }
    },

    async replay(idempotencyKey): Promise<FunctionReceipt> {
      const held = ledger.get(idempotencyKey);
      if (held === undefined) {
        throw createPrologueError(
          "FUNCTION_RUN_NOT_REPLAYABLE",
          "No terminal function result is held under that idempotency key.",
        );
      }
      const current = deps.registry.resolve(held.receipt.contractRef);
      return replayFrom(held, current.version);
    },
  };
}
