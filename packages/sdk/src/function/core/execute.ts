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

/**
 * 结果缓存里的一条：带键跑成功的那一次。
 *
 * **只记成功。** 函数调用不改外界，没跑完的那一次不需要对账——
 * 同一个键再跑一次就是。
 */
export interface FunctionAttempt {
  readonly idempotencyKey: string;
  readonly contractVersion: number;
  /** 冻住的输入指纹。同键不同内容是冲突。 */
  readonly inputFingerprint: string;
  /** 通过校验的回执。 */
  readonly receipt: FunctionReceipt;
}

/** 指纹是输入的稳定 JSON；回放时要按它把输入还原出来对照着验，解不开的条目不能用。 */
function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** 读回来的缓存条目是不是这个形状：回放真正要用的字段都核到，坏的整条跳过，不留到回放时才炸。 */
export function isFunctionAttempt(value: unknown): value is FunctionAttempt {
  if (
    !isPlainRecord(value) ||
    typeof value.idempotencyKey !== "string" ||
    typeof value.contractVersion !== "number" ||
    typeof value.inputFingerprint !== "string" ||
    !parsesAsJson(value.inputFingerprint) ||
    !isPlainRecord(value.receipt)
  ) {
    return false;
  }
  const receipt = value.receipt;
  return (
    isPlainRecord(receipt.contractRef) &&
    typeof receipt.contractRef.id === "string" &&
    isPlainRecord(receipt.runRef) &&
    typeof receipt.contractVersion === "number"
  );
}

/** 结果缓存落在哪。**不给就只在进程内**，重启之后同一个键会真跑一次。 */
export interface FunctionAttemptStore {
  load(): Promise<readonly FunctionAttempt[]>;
  save(attempt: FunctionAttempt): Promise<void>;
}

export interface FunctionEngine {
  run(input: FunctionRunInput): Promise<FunctionReceipt>;
  /** 把落盘的结果缓存读回来。重启后先调它。 */
  hydrate(): Promise<void>;
  /** 按键回放已成功的结果；挂着校验器时再过一遍现在这份输出校验。**不再打模型。** */
  replay(idempotencyKey: string): Promise<FunctionReceipt>;
}

interface LedgerEntry {
  /** 写入 `byKey` 时使用的原始幂等键，避免依赖可能缺失或漂移的 `receipt.idempotencyKey`。 */
  readonly idempotencyKey: string;
  readonly receipt: FunctionReceipt;
  /** 这次输入的指纹。同键不同内容是冲突，不是回放。 */
  readonly inputFingerprint: string;
  readonly contractVersion: number;
}

/** 进程内幂等缓存的防 OOM 上界：满时按 LRU 淘汰最老条目，不拒绝新调用。 */
const MAX_LEDGER_ENTRIES = 1024;

function compositeKey(contractRefId: string, idempotencyKey: string): string {
  return JSON.stringify([contractRefId, idempotencyKey]);
}

function safeFingerprint(input: unknown): string {
  try {
    return stableStringify(input);
  } catch {
    throw createPrologueError(
      "FUNCTION_INPUT_INVALID",
      "That input cannot be serialized as JSON; nothing was sent.",
    );
  }
}

/** 稳定序列化：键排序，让同一份输入永远得到同一个指纹。 */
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
  contractVersion: number,
  validators: ReturnType<FunctionRegistry["validatorsOf"]>,
): Promise<FunctionReceipt> {
  const called = await call({
    protocol: input.protocol,
    endpoint: input.endpoint,
    model: input.model,
    credentialRef: input.credentialRef,
    text: (input.prompt ?? defaultPrompt)(input.input),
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

  return {
    runRef: called.runRef,
    contractRef: input.contractRef,
    contractVersion,
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    output,
    replayed: false,
  };
}

export function createFunctionEngine(deps: {
  readonly registry: FunctionRegistry;
  readonly call: FunctionCaller;
  readonly attempts?: FunctionAttemptStore;
}): FunctionEngine {
  const ledger = new Map<string, LedgerEntry>();
  /** 按原始 `idempotencyKey` 指向最近一次成功的复合键，供 `replay(idempotencyKey)` 查询。 */
  const byKey = new Map<string, string>();
  const inFlight = new Map<
    string,
    {
      readonly fingerprint: string;
      readonly contractVersion: number;
      readonly work: Promise<FunctionReceipt>;
    }
  >();

  /** 移除/淘汰 `byKey` 当前指向条目后回扫 `ledger`，重指至同 `idempotencyKey` 最新存活项。 */
  const reindexKey = (idempotencyKey: string, removedEntryKey: string): void => {
    if (byKey.get(idempotencyKey) !== removedEntryKey) {
      return;
    }
    let latest: string | undefined;
    for (const [candidateKey, candidate] of ledger) {
      if (candidate.idempotencyKey === idempotencyKey) {
        latest = candidateKey;
      }
    }
    if (latest === undefined) {
      byKey.delete(idempotencyKey);
    } else {
      byKey.delete(idempotencyKey);
      byKey.set(idempotencyKey, latest);
    }
  };

  const remember = (entryKey: string, idempotencyKey: string, entry: LedgerEntry): void => {
    if (ledger.has(entryKey)) ledger.delete(entryKey);
    ledger.set(entryKey, entry);
    if (byKey.has(idempotencyKey)) byKey.delete(idempotencyKey);
    byKey.set(idempotencyKey, entryKey);
    while (ledger.size > MAX_LEDGER_ENTRIES) {
      const oldest = ledger.keys().next().value;
      if (oldest === undefined) break;
      const dropped = ledger.get(oldest);
      ledger.delete(oldest);
      if (dropped !== undefined) {
        reindexKey(dropped.idempotencyKey, oldest);
      }
    }
  };

  const forget = (entryKey: string, idempotencyKey: string): void => {
    ledger.delete(entryKey);
    reindexKey(idempotencyKey, entryKey);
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

  /** 带键的成功结果先进进程内缓存，再落盘：落盘失败时错照报，但这一次付过钱的结果不丢。 */
  const settle = async (
    entryKey: string,
    key: string,
    fingerprint: string,
    receipt: FunctionReceipt,
  ): Promise<FunctionReceipt> => {
    remember(entryKey, key, {
      idempotencyKey: key,
      receipt,
      inputFingerprint: fingerprint,
      contractVersion: receipt.contractVersion,
    });
    await deps.attempts?.save({
      idempotencyKey: key,
      contractVersion: receipt.contractVersion,
      inputFingerprint: fingerprint,
      receipt,
    });
    return receipt;
  };

  return {
    async run(input): Promise<FunctionReceipt> {
      const contract = deps.registry.resolve(input.contractRef);
      const validators = deps.registry.validatorsOf(input.contractRef);
      const inputCheck = validators.validateInput(input.input);
      if (!inputCheck.ok) {
        throw createPrologueError(
          "FUNCTION_INPUT_INVALID",
          `That input does not satisfy the contract: ${inputCheck.why}. Nothing was sent.`,
        );
      }

      const key = input.idempotencyKey;
      if (key === undefined) return callOnce(deps.call, input, contract.version, validators);

      const fingerprint = safeFingerprint(input.input);
      const entryKey = compositeKey(input.contractRef.id, key);
      const held = ledger.get(entryKey);
      if (held !== undefined) {
        if (held.inputFingerprint !== fingerprint) {
          throw createPrologueError(
            "FUNCTION_IDEMPOTENCY_CONFLICT",
            "That idempotency key was already used with different input.",
          );
        }
        // 缓存的结果要是同一版本产出的、并且过得了**现在挂着的**校验器（可能热重载过）。
        // 哪样不成就丢掉这条缓存、真跑一次——同一把键不会因此永远卡住。
        if (held.contractVersion === contract.version) {
          const replayed: FunctionReceipt = { ...held.receipt, replayed: true };
          if (validators.validateOutput(replayed.output, input.input).ok) {
            remember(entryKey, key, held);
            return replayed;
          }
        }
        forget(entryKey, key);
      }
      const active = inFlight.get(entryKey);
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

      const work = callOnce(deps.call, input, contract.version, validators)
        .then((receipt) => settle(entryKey, key, fingerprint, receipt));
      inFlight.set(entryKey, {
        fingerprint,
        contractVersion: contract.version,
        work,
      });
      try {
        return await work;
      } finally {
        if (inFlight.get(entryKey)?.work === work) {
          inFlight.delete(entryKey);
        }
      }
    },

    async hydrate(): Promise<void> {
      for (const attempt of (await deps.attempts?.load()) ?? []) {
        const entryKey = compositeKey(attempt.receipt.contractRef.id, attempt.idempotencyKey);
        remember(entryKey, attempt.idempotencyKey, {
          idempotencyKey: attempt.idempotencyKey,
          receipt: attempt.receipt,
          inputFingerprint: attempt.inputFingerprint,
          contractVersion: attempt.contractVersion,
        });
      }
    },

    async replay(idempotencyKey): Promise<FunctionReceipt> {
      const entryKey = byKey.get(idempotencyKey);
      const held = entryKey === undefined ? undefined : ledger.get(entryKey);
      if (held === undefined) {
        throw createPrologueError(
          "FUNCTION_RUN_NOT_REPLAYABLE",
          "No successful function result is held under that idempotency key.",
        );
      }
      const current = deps.registry.resolve(held.receipt.contractRef);
      const replayed = replayFrom(held, current.version);
      // 没挂校验器就原样交回（产出时已经验过）；挂着就过现在这一份。
      // 指纹就是输入的稳定 JSON，按它把输入还原出来对照着验。
      if (!current.attached) return replayed;
      const check = deps.registry.validatorsOf(held.receipt.contractRef)
        .validateOutput(replayed.output, JSON.parse(held.inputFingerprint) as unknown);
      if (!check.ok) {
        throw createPrologueError(
          "FUNCTION_OUTPUT_INVALID",
          `The cached result no longer satisfies the contract: ${check.why}. Run it again to replace it.`,
        );
      }
      return replayed;
    },
  };
}
