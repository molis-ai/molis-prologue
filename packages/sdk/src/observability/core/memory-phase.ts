import { isPrologueError, type ExactRef, type PrologueErrorCode } from "../../kernel/core/index.js";
import type { RecallResult } from "../../memory/core/index.js";
import { redactAuditText, type AuditSink } from "./audit.js";

type Identity = { readonly sessionRef: ExactRef<"session">; readonly openingReceiptId: string };
type Begin = { readonly boundary: "begin" };
type Rejected = { readonly boundary: "end"; readonly settlement: "rejected"; readonly errorCode?: PrologueErrorCode };
type NotRun = { readonly boundary: "not-run"; readonly reason: "disabled" | "binding-unavailable" | "recipe" };

/** Synchronous opening observations, independent of the persisted Run audit and its sequence. */
export type MemoryPhaseEntry = Identity & (
  | { readonly phase: "openingMemoryPreparation" } & (Begin | Rejected | NotRun | { readonly boundary: "end"; readonly settlement: "resolved" })
  | { readonly phase: "taskRecall" } & (NotRun | { readonly receiptId: string } & (Begin | Rejected | {
    readonly boundary: "end"; readonly settlement: "resolved";
    readonly outcome: RecallResult["outcome"]; readonly errorCode?: PrologueErrorCode;
  }))
);

/** Composition supplies only the two approved boundaries; the owner keeps errors private. */
export type MemoryPhaseRecorder = (entry: MemoryPhaseEntry, error?: unknown) => void;

function safeCode(error: unknown): PrologueErrorCode | undefined {
  const candidate = typeof error === "string" ? { name: "PrologueError", code: error } : error;
  return isPrologueError(candidate) ? candidate.code : undefined;
}

/** Rebuild fixed fields. Never redact an identity into another operation's pairing key. */
function projection(entry: MemoryPhaseEntry, error: unknown): MemoryPhaseEntry | undefined {
  const { sessionRef, openingReceiptId } = entry;
  const receiptId = entry.phase === "taskRecall" && entry.boundary !== "not-run" ? entry.receiptId : undefined;
  if ([sessionRef.id, openingReceiptId, ...(receiptId === undefined ? [] : [receiptId])]
    .some((identity) => redactAuditText(identity) !== identity)) return undefined;
  const common = {
    sessionRef: Object.freeze({ kind: sessionRef.kind, id: sessionRef.id, revision: sessionRef.revision }), openingReceiptId,
  };
  if (entry.boundary === "not-run") return Object.freeze({ ...common, phase: entry.phase, boundary: "not-run", reason: entry.reason });
  const phase = entry.phase === "taskRecall"
    ? { phase: entry.phase, receiptId: entry.receiptId } : { phase: entry.phase };
  if (entry.boundary === "begin") return Object.freeze({ ...common, ...phase, boundary: "begin" });
  const code = safeCode(error ?? ("errorCode" in entry ? entry.errorCode : undefined));
  const errorCode = code === undefined ? {} : { errorCode: code };
  if (entry.settlement === "rejected") return Object.freeze({ ...common, ...phase, boundary: "end", settlement: "rejected", ...errorCode });
  return entry.phase === "taskRecall"
    ? Object.freeze({ ...common, phase: entry.phase, receiptId: entry.receiptId, boundary: "end", settlement: "resolved", outcome: entry.outcome, ...errorCode })
    : Object.freeze({ ...common, phase: entry.phase, boundary: "end", settlement: "resolved" });
}

export function createMemoryPhaseRecorder(sink: AuditSink | undefined): MemoryPhaseRecorder {
  return (entry, error) => {
    try {
      if (sink?.memoryPhase === undefined) return;
      const observed = projection(entry, error);
      if (observed === undefined) return;
      // Foreign JavaScript can violate the undefined return type. Drain a rejection,
      // but never await it or attach this observation to the execution result.
      const returned: unknown = sink.memoryPhase(observed);
      if (returned !== undefined) void Promise.resolve(returned).catch(() => {});
    } catch {
      // Neither unsafe observations nor a broken diagnostic sink can fail the Run.
    }
  };
}
