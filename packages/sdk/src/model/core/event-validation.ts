import { createPrologueError, isPrologueError, isSafeHttpStatus } from "../../kernel/core/index.js";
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
  cost: fields({ source }, { amount: number, currency: text }) }, { promptIncludesCache: boolean, total: count });
const attemptFailure = fields({ code: text, retryable: boolean, dispatched: boolean, unanswered: boolean },
  { status: isSafeHttpStatus });
const attempt = fields({ sequence: v => natural(v) && v !== 0, kind: oneOf("first", "retry", "fallback"),
  protocol: text, model: text, outcome: oneOf("completed", "failed", "cancelled") }, { reportedModel: text });
const attemptReceipt: Check = v => object(v) && attempt(v) && (v.outcome !== "failed" || attemptFailure(v.failure));
const target = fields({ protocol: text, model: text });
const subagent = { ref: ref("subagent"), session: ref("session"), run: ref("run"), parentSession: ref("session"), parentRun: ref("run") };
const about = { about: pointer };
const error: Check = v => isPrologueError(v) && object(v) && text(v.safeMessage) &&
  (v.status === undefined || isSafeHttpStatus(v.status));
const recallOutcome = oneOf("ready", "none", "skip", "unavailable", "failed", "timeout", "cancelled");
const recallAttempts = list(fields({ algorithm: text, outcome: recallOutcome }, { fallbackFrom: text, errorCode: text }));
const physicalCount: Check = value => value === "unknown" || natural(value);
const recallUsage = fields({}, { inputTokens: natural, outputTokens: natural, cachedInputTokens: natural });
const recallCost = fields({ recallerCalls: natural, directoryEntries: physicalCount, directoryEnumerations: physicalCount,
  directoryTraversal: oneOf("full", "bounded", "unknown"), metadataReads: physicalCount, bodyReads: physicalCount,
  recordsScanned: physicalCount, candidatesExposed: natural, complete: boolean }, { recallerUsage: recallUsage, elapsedMs: value => number(value) && (value as number) >= 0 });
const payloads = {
  "model-reported": fields({ model: text }, { callId: text }),
  "context-truncated": fields({ source: text, chars: natural, limit: natural }),
  "opening-told": fields({ items: list(v => fields({ kind: oneOf("text"), name: text, resource: text, revision: natural, as: oneOf("original", "derived") })(v) ||
    fields({ kind: oneOf("memory"), memory: text, version: natural, readMode: oneOf("explicit", "task", "resident"), receiptId: text })(v) ||
    fields({ kind: oneOf("runtime"), text })(v)) }),
  "history-projected": fields({ sourceRun: ref("run"), omitted: v => Number.isSafeInteger(v) && (v as number) >= 0, reason: oneOf("unattributed-opening") }),
  prompt: fields({ role: oneOf("system", "user"), text, atMs: number }, {
    steerId: text, source: oneOf("person", "app", "peer"), about: text, key: text, acceptedAtMs: number,
    carried: fields({}, { from: text }),
    injection: ref("envelope"), unread: oneOf(true),
  }),
  "text-delta": fields({ text }),
  "reasoning-delta": fields({ text }),
  "steer-applied": fields({ steerId: text }),
  "steer-read": fields({ steerIds: strings, callId: text }),
  "steer-withdrawn": fields({ steerId: text }),
  "tool-generation": fields({ phase: oneOf("started", "receiving", "ready", "discarded"), index: natural, name: text, bytes: natural },
    { modelCallId: text, callId: text, target: text }),
  "skill-invoked": fields({ callId: text, skillRef: ref("skill"), mode: oneOf("inline", "fork"),
    status: oneOf("succeeded", "failed"), source: oneOf("model", "person", "derived") }),
  "tool-call": fields({ call: fields({ id: text, name: text, input: object }) }),
  "tool-result": fields({ callId: text, name: text, text }, {
    outcome: oneOf("returned", "failed"), errorCode: text, resourceRef: ref("resource"), rereadable: oneOf(true), unknownOutcome: oneOf(true), skillBound: oneOf(true), observationIds: strings,
  }),
  unknown: fields({ frame: text }),
  "command-progress": fields({ callId: text, commandId: text, phase: oneOf("authorized", "dispatched", "running", "finished") },
    { bytes: natural }),
  "command-receipt": fields({ callId: text, commandId: text, effectRef: ref("effect"), receiptRef: ref("resource") }),
  fallback: fields({ from: text, to: text, why: text }, { callId: text }),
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
    retrieval: fields({ receiptId: text, outcome: recallOutcome }, { errorCode: text, queryFrom: oneOf("app", "messages"), attempts: recallAttempts, cost: recallCost }) }),
  "memory-context": fields({ callId: text, status: oneOf("prepared", "not-dispatched", "dispatched-or-unknown", "response-observed"),
    tokens: natural, budgetTokens: natural, basis: oneOf("conservative-estimate", "provider-reported"),
    references: list(fields({ receiptId: text, id: text, version: natural })),
    parts: list(fields({ index: natural, tokens: natural, form: oneOf("entry", "excerpt", "summary") })) }),
  "runtime-said": fields({ text }),
  "repeat-noticed": fields({ kind: oneOf("repeated-errors", "repeated-calls", "repeated-text"), count: natural }, { tool: text }),
  usage: fields({ receipt: usage }, { callId: text }),
  "usage-recorded": fields({ callId: text, receipt: usage }, { toolCallId: text, attempt: attemptReceipt }),
  "turn-changes": fields({ turn: natural, changes: list(fields({ path: text, byteLength: natural, digest: text, checkpointId: text })) }),
  "handed-off": fields({ from: text, to: text, dropped: strings }, { why: text }),
  "effect-unknown": fields({ effectRef: ref("effect"), session: ref("session"), rootSession: ref("session"), effectKind: text, summary: text }),
  "subagent-started": fields({ ...subagent, key: text }, { character: text, workspace: text }),
  "subagent-ended": fields({ ...subagent, state: oneOf("completed", "failed", "cancelled") }, { workspace: text }),
  "agent-control": fields({ state: oneOf("running", "pausing", "paused", "sleeping") }, { untilMs: number }),
  "model-response-repair": fields({ reason: oneOf("output-truncated", "stop-held") }),
  "tools-found": fields({ names: strings }),
  "run-recovered": fields({ atMs: number, transcript: oneOf("durable-prefix"),
    operations: list(fields({ effect_id: text, kind: text, summary: text, outcome: oneOf("completed", "failed", "not-dispatched", "unknown") })),
  }, { questions: list(fields({ ref: ref("pending"), kind: text, prompt: text }, { answered: oneOf(true) })) }),
  "compaction-started": fields({}, { preparation: oneOf("skipped", "completed", "partial", "failed", "cancelled", "timeout", "unavailable") }),
  "compaction-usage-recorded": fields({ callId: text, receipt: usage }),
  "compaction-skipped": fields({}, { usageRecorded: boolean }),
  "compaction-failed": fields({ error }),
  "compaction-cancelled": fields({}),
  "objective-checked": fields({ status: oneOf("park", "stalled", "continue", "met") }),
  compacted: fields({ replaced: natural }, { usageRecorded: boolean, withoutSummary: oneOf(true) }),
  completed: fields({}, { stopReason: oneOf("end", "max-tokens", "tool-use", "refusal", "content-filter", "unknown"), yielded: list(ref("subagent")) }),
  failed: fields({ error }),
  cancelled: fields({}, { reason: oneOf("shutdown") }),
} satisfies Record<ModelEvent["type"], Check>;

/**
 * 旧 SDK 写过、这一版已经没有的事件，读旧账和旧导出包时换成现役的那一份；别的原样交回：
 * - 退役的输入说明账（`inputs-acknowledged` 与它引起的收工挡 `model-response-repair: input-unacknowledged`）
 *   从来不带权威、也没有投影，直接丢掉；
 * - `D-32` 删掉的熔断终态 `circuit-tripped` 读成 `failed`（`RUN_INTERRUPTED`），账照常以终态结尾。
 * 只在读旧账（`deserializeEvents`）、核与导入旧导出包时用。
 */
export function currentEvents(events: readonly unknown[]): unknown[] {
  return events.flatMap((value) => {
    if (!object(value)) return [value];
    if (value.type === "inputs-acknowledged" || (value.type === "model-response-repair" && value.reason === "input-unacknowledged")) return [];
    if (value.type === "circuit-tripped") {
      return [{ type: "failed", error: createPrologueError("RUN_INTERRUPTED", "This run was stopped by a repeat limit that has since been retired; its recorded steps are kept.") }];
    }
    return [value];
  });
}

export function isModelEvent(value: unknown): value is ModelEvent {
  if (!object(value) || typeof value.type !== "string" || !Object.hasOwn(payloads, value.type)) return false;
  if (value.type === "prompt" && value.original !== undefined &&
    (value.role !== "user" || typeof value.steerId !== "string" || value.steerId.length === 0 || !validInputOriginal(value.original, value.source))) return false;
  if (value.type === "prompt" && value.injection !== undefined && (value.role !== "user" || value.source !== "peer")) return false;
  return payloads[value.type as ModelEvent["type"]](value);
}
