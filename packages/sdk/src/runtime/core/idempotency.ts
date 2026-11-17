import { createPrologueError } from "../../kernel/core/index.js";
import { decodeMetadata, encodeMetadata, isPlainRecord, type StorageRecord } from "../../host/core/index.js";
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

/** Read the original command without claiming it or executing its callback. */
export type IdempotentInspection<T> =
  | { readonly state: "absent" }
  | { readonly state: "pending" }
  | { readonly state: "completed"; readonly value: T };

interface LedgerEntry {
  readonly command?: string;
  readonly key?: string;
  readonly fingerprint: string;
  /** 缺省是旧格式的完成记录；claimed 不得被当成空结果回放。 */
  readonly state?: "claimed" | "completed";
  readonly outcome?: unknown;
}

/** 只核读者要比的那一项。`outcome` 是什么都行——结果是 `undefined` 时落盘就没有这个字段。 */
const isLedgerEntry = (value: unknown): value is LedgerEntry =>
  isPlainRecord(value) && typeof value.fingerprint === "string" &&
  (value.state === undefined || value.state === "claimed" || value.state === "completed");

function completedOutcome(entry: LedgerEntry): unknown {
  if (entry.state === "claimed") {
    throw createPrologueError(
      "STORAGE_RECONCILE_REQUIRED",
      "This command key is already claimed but has no committed result; it was not executed again.",
    );
  }
  return entry.outcome;
}

function entryId(command: string, key: string): string {
  return `v2.${command.length}.${command}.${key}`;
}

async function readEntry(store: ScopedStorage, input: { readonly command: string; readonly key: string }): Promise<{
  readonly held: StorageRecord | undefined;
  readonly entry: LedgerEntry | undefined;
}> {
  const held = await store.get({ kind: LEDGER_KIND, id: entryId(input.command, input.key) });
  if (held !== undefined && !held.tombstoned) {
    const entry = decodeMetadata(held, isLedgerEntry, "idempotency ledger");
    if (entry.command !== input.command || entry.key !== input.key) {
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This stored command identity cannot be verified; nothing was replayed or dispatched.");
    }
    return { held, entry };
  }
  const legacy = await store.get({ kind: LEDGER_KIND, id: `${input.command}.${input.key}` });
  if (legacy === undefined || legacy.tombstoned) return { held, entry: undefined };
  const entry = decodeMetadata(legacy, isLedgerEntry, "idempotency ledger");
  if (entry.command !== undefined || entry.key !== undefined) {
    return { held, entry: entry.command === input.command && entry.key === input.key ? entry : undefined };
  }
  if (input.command.includes(".") || input.key.includes(".")) {
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A legacy command address is ambiguous; its owner must be reconciled before it can be replayed.");
  }
  return { held, entry };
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
  const { held, entry } = await readEntry(store, input);

  if (entry !== undefined) {
    if (entry.fingerprint !== input.fingerprint) {
      throw createPrologueError(
        "RUNTIME_IDEMPOTENCY_CONFLICT",
        `This idempotency key was already used for different input; it will not be overwritten.`,
      );
    }
    return { value: completedOutcome(entry) as T, replayed: true };
  }

  // 先占位再跑；失败不释放键，因为回调可能已经改变了外界。
  const claim = await store.commit({
    kind: LEDGER_KIND,
    id,
    expectedVersion: held?.version ?? 0,
    metadata: encodeMetadata({ command: input.command, key: input.key, fingerprint: input.fingerprint, state: "claimed" } satisfies LedgerEntry),
  });
  const value = await run();
  await store.commit({
    kind: LEDGER_KIND,
    id,
    expectedVersion: claim.version,
    metadata: encodeMetadata({ command: input.command, key: input.key, fingerprint: input.fingerprint, state: "completed", outcome: value } satisfies LedgerEntry),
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
  const { entry } = await readEntry(store, input);
  if (entry === undefined) {
    return undefined;
  }
  return completedOutcome(entry) as T;
}

export async function inspectIdempotent<T>(
  store: ScopedStorage,
  input: { readonly command: string; readonly key: string },
): Promise<IdempotentInspection<T>> {
  const { entry } = await readEntry(store, input);
  if (entry === undefined) return { state: "absent" };
  if (entry.state === "claimed") return { state: "pending" };
  return { state: "completed", value: entry.outcome as T };
}
