import { createPrologueError } from "../../kernel/core/index.js";
import { decodeMetadata, encodeMetadata, isPlainRecord } from "../../host/core/index.js";
import type { ScopedStorage } from "./scope.js";

const LEDGER_KIND = "idempotency";

/**
 * 幂等账。碰撞范围是**应用身份 × 命令种类 × 键**——身份那一维由
 * `ScopedStorage` 的前缀带上，命令种类和键在这里拼。
 *
 * 同一键同一内容再来一次：不新长一份，回上次的结果。
 * 同一键**不同**内容：冲突，不覆盖。分册说得很清楚，
 * 「同一键不同内容冲突」是这一块的完成门之一。
 */
export interface IdempotentOutcome<T> {
  readonly value: T;
  /** `true` 表示这次没有真跑，是把上次的结果回放出来。 */
  readonly replayed: boolean;
}

interface LedgerEntry {
  readonly fingerprint: string;
  readonly outcome: unknown;
}

/** 只核读者要比的那一项。`outcome` 是什么都行——结果是 `undefined` 时落盘就没有这个字段。 */
const isLedgerEntry = (value: unknown): value is LedgerEntry =>
  isPlainRecord(value) && typeof value.fingerprint === "string";

function entryId(command: string, key: string): string {
  // `.` 在寻址片段里是合法字符，用它分隔命令种类和键。
  return `${command}.${key}`;
}

export async function runIdempotent<T>(
  store: ScopedStorage,
  input: {
    readonly command: string;
    readonly key: string;
    /** 输入的内容指纹。同键不同指纹就是冲突。 */
    readonly fingerprint: string;
  },
  run: () => Promise<T>,
): Promise<IdempotentOutcome<T>> {
  const id = entryId(input.command, input.key);
  const held = await store.get({ kind: LEDGER_KIND, id });

  if (held !== undefined && !held.tombstoned) {
    const entry = decodeMetadata(held, isLedgerEntry, "idempotency ledger");
    if (entry.fingerprint !== input.fingerprint) {
      throw createPrologueError(
        "RUNTIME_IDEMPOTENCY_CONFLICT",
        `This idempotency key was already used for different input; it will not be overwritten.`,
      );
    }
    return { value: entry.outcome as T, replayed: true };
  }

  // 先占位再跑：占位用 CAS，两个并发的同键请求只有一个占得到。
  // 另一个拿到 STORAGE_CONFLICT，那正是「不新长一份」。
  const value = await run();
  await store.commit({
    kind: LEDGER_KIND,
    id,
    expectedVersion: held?.version ?? 0,
    metadata: encodeMetadata({ fingerprint: input.fingerprint, outcome: value } satisfies LedgerEntry),
  });
  return { value, replayed: false };
}

/**
 * 按键找回上一次提交的结果。
 *
 * 没提交过、或者被墓碑掉了，都是 `undefined`——**不编一份**：一次
 * 「查不到」和一次「查到一份空的」在排查时是两件完全不同的事。
 */
export async function findIdempotent<T>(
  store: ScopedStorage,
  input: { readonly command: string; readonly key: string },
): Promise<T | undefined> {
  const held = await store.get({ kind: LEDGER_KIND, id: entryId(input.command, input.key) });
  if (held === undefined || held.tombstoned) {
    return undefined;
  }
  return decodeMetadata(held, isLedgerEntry, "idempotency ledger").outcome as T;
}
