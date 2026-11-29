import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { validInputOriginal } from "./input-identity.js";
import type { ModelEvent } from "./types.js";

type Check = (value: unknown) => boolean;
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text: Check = v => typeof v === "string";
const number: Check = v => typeof v === "number" && Number.isFinite(v);
const natural: Check = v => number(v) && Number.isInteger(v) && (v as number) >= 0;
const boolean: Check = v => typeof v === "boolean";
const oneOf = (...values: readonly unknown[]): Check => v => values.includes(v);
const list = (check: Check): Check => v => Array.isArray(v) && v.every(check);
const fields = (required: Readonly<Record<string, Check>>, optional: Readonly<Record<string, Check>> = {}): Check => v =>
  object(v) && Object.entries(required).every(([key, check]) => check(v[key])) &&
  Object.entries(optional).every(([key, check]) => v[key] === undefined || check(v[key]));
const ref = (kind: string): Check => fields({ kind: oneOf(kind), id: text, revision: natural });
const strings = list(text);
const pointer = fields({ session: text, input: text });
const source = oneOf("reported", "estimated", "unknown");
const count = fields({ source }, { tokens: natural });
const usage = fields({ input: count, output: count, cacheRead: count, cacheWrite: count,
  cost: fields({ source }, { amount: number, currency: text }) }, { promptIncludesCache: boolean });
const target = fields({ protocol: text, model: text });
const subagent = { ref: ref("subagent"), session: ref("session"), run: ref("run"), parentSession: ref("session"), parentRun: ref("run") };
const about = { about: pointer };
const error: Check = v => isPrologueError(v) && object(v) && text(v.safeMessage) &&
  (v.status === undefined || (natural(v.status) && (v.status as number) >= 400 && (v.status as number) <= 599));
const inputTarget: Check = v => object(v) && text(v.id) &&
  (v.kind === "board-node" ? text(v.board) : oneOf("input", "app-ref", "todo", "pending")(v.kind));
const handling = fields({
  steerId: text,
  treatment: oneOf("apply-now", "later-step", "new-task", "needs-clarification", "not-adopted", "answered", "noted", "merged"),
  targets: list(inputTarget),
  impacts: list(oneOf("objective", "scope", "priority", "approach", "acceptance", "outputs", "constraint")),
}, { kind: oneOf("supplement", "correction", "constraint", "request", "question"), note: text });

/** Validate the payload vocabulary at external ledger admission, before trusting a projection.
 * The exhaustive key map makes new event variants require an explicit admission rule.
 */
const strictFields = (required: Readonly<Record<string, Check>>, optional: Readonly<Record<string, Check>> = {}): Check => value =>
  fields(required, optional)(value) && object(value) && Object.keys(value).every(key => Object.hasOwn(required, key) || Object.hasOwn(optional, key));
const recallOutcome = oneOf("ready", "none", "skip", "unavailable", "failed", "timeout", "cancelled");
const recallAlgorithm: Check = value => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value);
const recallError: Check = value => typeof value === "string" && /^[A-Z][A-Z0-9_]{0,127}$/.test(value);
const recallAttempt = strictFields({ algorithm: recallAlgorithm, outcome: recallOutcome }, { fallbackFrom: recallAlgorithm, errorCode: recallError });
const recallAttempts: Check = value => Array.isArray(value) && value.length <= 5 && value.every(recallAttempt);
const physicalCount: Check = value => value === "unknown" || natural(value);
const recallUsage = strictFields({}, { inputTokens: natural, outputTokens: natural, cachedInputTokens: natural });
const recallCost = strictFields({ recallerCalls: natural, directoryEntries: physicalCount, directoryEnumerations: physicalCount,
  directoryTraversal: oneOf("full", "bounded", "unknown"), metadataReads: physicalCount, bodyReads: physicalCount,
  recordsScanned: physicalCount, candidatesExposed: natural, complete: boolean }, { recallerUsage: recallUsage, elapsedMs: value => number(value) && (value as number) >= 0 });
const payloads = {
  "model-reported": fields({ model: text }),
  "history-projected": (value: unknown) => fields({ sourceRun: ref("run"), omitted: v => Number.isSafeInteger(v) && (v as number) >= 0, reason: oneOf("unattributed-opening") })(value)
    && object(value) && Object.keys(value).every(key => ["type", "sourceRun", "omitted", "reason"].includes(key))
    && object(value.sourceRun) && Object.keys(value.sourceRun).every(key => ["kind", "id", "revision"].includes(key)),
  prompt: fields({ role: oneOf("system", "user"), text, atMs: number }, {
    steerId: text, source: oneOf("person", "app", "peer"), about: text, key: text, acceptedAtMs: number,
    carried: fields({}, { from: text }),
    injection: ref("envelope"),
  }),
  "text-delta": fields({ text }),
  "reasoning-delta": fields({ text }),
  "steer-applied": fields({ steerId: text }),
  "steer-read": fields({ steerIds: strings, callId: text }),
  "steer-withdrawn": fields({ steerId: text }),
  "inputs-acknowledged": fields({ items: list(handling) }, { callId: text, toolCallId: text }),
  "tool-call": fields({ call: fields({ id: text, name: text, input: object }) }),
  "tool-result": fields({ callId: text, name: text, text }, {
    outcome: oneOf("returned", "failed"), errorCode: text, resourceRef: ref("resource"),
  }),
  unknown: fields({ frame: text }),
  "command-receipt": fields({ callId: text, commandId: text, effectRef: ref("effect"), receiptRef: ref("resource") }),
  fallback: fields({ from: text, to: text, why: text }),
  "retry-waiting": fields({ model: text, attempt: natural, waitMs: number, retryAtMs: number,
    reason: oneOf("rate-limited", "unavailable", "not-sent"), why: text }, { status: natural }),
  "model-switched": fields({ from: target, to: target }),
  "awaiting-approval": fields({ effectRef: ref("effect"), pendingRef: ref("pending"), why: text }, { character: text }),
  "awaiting-input": fields({ pendingRef: ref("pending"), kind: oneOf("text", "single-choice", "confirmation", "questionnaire", "effect-approval"), why: text }, {
    ...about,
    origin: fields({}, { session: text, run: text, character: text, toolCall: text, modelCall: text,
      step: fields({ board: text, node: text, generation: natural }) }),
  }),
  "pending-settled": fields({ pendingRef: ref("pending") }, about),
  "pending-expired": fields({ pendingRef: ref("pending") }, about),
  "pending-cancelled": fields({ pendingRef: ref("pending") }, about),
  tripped: fields({ stage: oneOf("input", "output"), rail: text, why: text, railFailed: boolean }),
  "inbound-flagged": fields({ kind: text, origin: text, rules: strings }),
  "todo-changed": fields({ items: list(fields({ id: text, text, state: oneOf("pending", "in-progress", "done", "abandoned") }, { nodeRef: text })) }),
  "memory-recalled": fields({ method: oneOf("pinned", "recall"), segmentation: oneOf("given", "cjk-bigram"),
    injected: list(fields({ id: text, version: natural })), omitted: list(fields({ id: text, version: natural })), unavailable: strings }, {
    retrieval: strictFields({ receiptId: text, outcome: recallOutcome }, { errorCode: text, queryFrom: oneOf("app", "messages"), attempts: recallAttempts, cost: recallCost }) }),
  "memory-context": fields({ callId: text, status: oneOf("prepared", "not-dispatched", "dispatched-or-unknown", "response-observed"),
    tokens: natural, budgetTokens: natural, basis: oneOf("conservative-estimate", "provider-reported"),
    references: list(fields({ receiptId: text, id: text, version: natural })),
    parts: list(fields({ index: natural, tokens: natural, form: oneOf("entry", "excerpt", "summary") })) }),
  "repeat-noticed": fields({ kind: oneOf("repeated-errors", "repeated-calls", "repeated-text"), count: natural }, { tool: text }),
  usage: fields({ receipt: usage }),
  "usage-recorded": fields({ callId: text, receipt: usage }),
  "turn-changes": fields({ turn: natural, changes: list(fields({ path: text, byteLength: natural, digest: text, checkpointId: text })) }),
  "handed-off": fields({ from: text, to: text, dropped: strings }, { why: text }),
  "subagent-started": fields({ ...subagent, key: text }, { character: text, workspace: text }),
  "subagent-ended": fields({ ...subagent, state: oneOf("completed", "failed", "cancelled") }, { workspace: text }),
  "agent-control": fields({ state: oneOf("running", "pausing", "paused", "sleeping") }, { untilMs: number }),
  "model-response-repair": fields({ reason: oneOf("tool-not-declared", "output-truncated", "stop-held", "input-unacknowledged") }),
  "tools-found": fields({ names: strings }),
  "run-recovered": fields({ atMs: number, transcript: oneOf("durable-prefix"),
    operations: list(fields({ effect_id: text, kind: text, summary: text, outcome: oneOf("completed", "failed", "not-dispatched", "unknown") })),
  }, { questions: list(fields({ ref: ref("pending"), kind: text, prompt: text }, { answered: oneOf(true) })) }),
  "compaction-started": fields({}),
  "compaction-usage-recorded": fields({ callId: text, receipt: usage }),
  "compaction-skipped": fields({}, { usageRecorded: boolean }),
  "compaction-failed": fields({ error }),
  "compaction-cancelled": fields({}),
  compacted: fields({ replaced: natural }, { usageRecorded: boolean }),
  completed: fields({}, { stopReason: oneOf("end", "max-tokens", "tool-use", "refusal", "content-filter", "unknown"), yielded: list(ref("subagent")) }),
  failed: fields({ error }),
  cancelled: fields({}),
} satisfies Record<ModelEvent["type"], Check>;

/**
 * 退役事件换成现役的：`D-32` 删掉的熔断终态 `circuit-tripped` 读成 `failed`（`RUN_INTERRUPTED`），
 * 旧账和旧导出包照常回放、续跑、导出；别的原样交回。只在读旧账、读导出包时用。
 */
export function replaceRetiredEvent(value: unknown): unknown {
  return object(value) && value.type === "circuit-tripped"
    ? { type: "failed", error: createPrologueError("RUN_INTERRUPTED", "This run was stopped by a repeat limit that has since been retired; its recorded steps are kept.") }
    : value;
}

export function isModelEvent(value: unknown): value is ModelEvent {
  if (!object(value) || typeof value.type !== "string" || !Object.hasOwn(payloads, value.type)) return false;
  if (value.type === "prompt" && value.original !== undefined &&
    (value.role !== "user" || typeof value.steerId !== "string" || value.steerId.length === 0 || !validInputOriginal(value.original, value.source))) return false;
  if (value.type === "prompt" && value.injection !== undefined && (value.role !== "user" || value.source !== "peer")) return false;
  return payloads[value.type as ModelEvent["type"]](value);
}
