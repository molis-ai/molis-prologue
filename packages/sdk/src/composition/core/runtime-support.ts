/**
 * 装配相、句柄和各成员文件共用的小东西：Runtime 是否 ready 的检查与统一的 ledgerFailures 记账。
 */

import type { RuntimeState } from "./runtime.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { redactAuditEntry, type AuditEntry } from "../../observability/core/index.js";

export interface ReadinessCells {
  readonly state: RuntimeState;
  readonly stopping?: boolean;
  readonly shutdownPromise?: Promise<unknown> | undefined;
}

export function isRuntimeReady(cells: ReadinessCells): boolean {
  return cells.state === "ready" && cells.stopping !== true && cells.shutdownPromise === undefined;
}

export function assertReady(cells: ReadinessCells): void {
  if (!isRuntimeReady(cells)) {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
}

export const MAX_LEDGER_FAILURES = 256;
const ledgerSeqByArray = new WeakMap<AuditEntry[], number>();

/**
 * 统一向 `ledgerFailures` 追加脱敏诊断条目：单调递增 `seq`（裁剪后仍不重复）并严格维持 256 条上限。
 */
export function pushLedgerFailure(
  ledgerFailures: AuditEntry[],
  entry: Omit<AuditEntry, "seq">,
): AuditEntry {
  const lastRecorded = ledgerFailures[ledgerFailures.length - 1]?.seq ?? 0;
  const nextSeq = Math.max(ledgerSeqByArray.get(ledgerFailures) ?? 0, lastRecorded, ledgerFailures.length) + 1;
  ledgerSeqByArray.set(ledgerFailures, nextSeq);
  const full = redactAuditEntry({ ...entry, seq: nextSeq });
  ledgerFailures.push(full);
  if (ledgerFailures.length > MAX_LEDGER_FAILURES) {
    ledgerFailures.splice(0, ledgerFailures.length - MAX_LEDGER_FAILURES);
  }
  return full;
}
