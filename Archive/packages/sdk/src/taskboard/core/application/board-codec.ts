import type { CanonicalJsonEncodingLimitsV1 } from "../../../kernel/canonical-json.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ClockReading } from "../../../kernel/clock.js";
import type { CanonicalStoreCodec } from "../../../kernel/store.js";
import type {
  GoalBudgetCeilingV1,
  GoalConstraintV1,
  GoalVerificationSpecV1,
} from "../domain/goal-closed-types.js";
import {
  prepareBoardGoalPersistIntentV1,
  type BoardGoalPersistCommandV1,
  type BoardGoalPersistIntentV1,
} from "../domain/goal-persist-intent.js";
import type { BoardDagBoardStateV1, BoardDagNodeStateV1 } from "../domain/dag-reduce.js";
import type { BoardFailurePolicyV1 } from "../domain/failure-policy.js";
import type { TaskNodeDraftKindV1 } from "../domain/node-draft.js";
import type { BoardEventIntentV1, BoardMutationKindV1, BoardMutationPayloadV1 } from "../ports/board-events.js";

export type DigestV1 = `sha256:${string}`;

export type GoalSpecV1 = Readonly<{
  readonly outcome: string;
  readonly constraints: readonly GoalConstraintV1[];
  readonly verification: GoalVerificationSpecV1;
  readonly budgetCeiling?: GoalBudgetCeilingV1;
}>;

export type LastCommandV1 = Readonly<{
  readonly idempotencyKey: string;
  readonly command: BoardGoalPersistCommandV1;
  readonly inputFingerprint: DigestV1;
}>;

export type LegacyGoalEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly boardRef: ExactRef<"task-board">;
  readonly persistIntent: BoardGoalPersistIntentV1;
  readonly lastCommand: LastCommandV1;
}>;

export type StoredDependencyV1 = Readonly<{
  readonly fromNodeId: string;
  readonly toNodeId: string;
}>;

export type StoredTaskNodeV1 = Readonly<{
  readonly ref: ExactRef<"task-node">;
  readonly clientNodeKey: string;
  readonly kind: TaskNodeDraftKindV1;
  readonly titleSummary: string;
  readonly inputResourceRefs: readonly ExactRef<"result-resource">[];
  readonly optional: boolean;
  readonly assigneeRef?: ExactRef<"character">;
  readonly state: BoardDagNodeStateV1;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly resultRefs: readonly ExactRef<"result-resource">[];
  readonly errorRef?: ExactRef<"error-record">;
  readonly reasonCode?: string;
  readonly revision: number;
}>;

export type StoredBoardSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"task-board">;
  readonly runRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: BoardDagBoardStateV1;
  readonly failurePolicy: BoardFailurePolicyV1;
  readonly titleSummary?: string;
  readonly nodes: readonly StoredTaskNodeV1[];
  readonly dependencies: readonly StoredDependencyV1[];
  readonly currentPlanRef?: ExactRef<"plan-snapshot">;
  readonly goal?: GoalSpecV1;
  readonly revision: number;
}>;

export type BoardMutationFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly idempotencyKey: string;
  readonly mutationKind: BoardMutationKindV1;
  readonly mutationId: DigestV1;
  readonly mutationFingerprint: DigestV1;
  readonly acceptedAt: ClockReading;
  readonly boardRef: ExactRef<"task-board">;
  readonly changedNodeRefs: readonly ExactRef<"task-node">[];
  readonly receiptRef: ExactRef<"board-mutation-receipt">;
  readonly eventIntent: BoardEventIntentV1;
}>;

export type BoardSnapshotEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly recordType: "board-snapshot";
  readonly snapshot: StoredBoardSnapshotV1;
  readonly lastMutation: BoardMutationFactV1;
}>;

export type TaskBoardEntryStoreValueV1 = LegacyGoalEnvelopeV1 | BoardSnapshotEnvelopeV1;

export const TASK_BOARD_CANONICAL_LIMITS_V1: CanonicalJsonEncodingLimitsV1 = Object.freeze({
  maxDepth: 16,
  maxNodes: 8192,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 1048576,
});

export const TASK_BOARD_COMBINED_WIRE_CAP_V1 = 1048576;
export const TASK_BOARD_AGGREGATE_NODE_LIMIT_V1 = 32;
export const TASK_BOARD_AGGREGATE_DEPENDENCY_LIMIT_V1 = 64;
export const TASK_BOARD_PAYLOAD_MAX_ENCODED_BYTES_V1 = 16384;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const EVENT_ID_PATTERN = /^evt_board_[0-9a-f]{64}$/;
const RECEIPT_ID_PATTERN = /^bmr_[0-9a-f]{64}$/;
const BOARD_ID_PATTERN = /^board_[0-9a-f]{64}$/;
const NODE_ID_PATTERN = /^node_[0-9a-f]{64}$/;
const REVISION_MAX = 2147483647;
const REF_LIMIT = 32;
const NODE_LIMIT = 32;
const DEP_LIMIT = 64;
const KEY_MAX = 64;
const TITLE_MAX = 1024;
const OUTCOME_MAX = 1024;
const CONSTRAINT_LIMIT = 32;
const SUMMARY_MAX = 1024;
const REASON_MAX = 256;
const KEY_TEXT_MAX = 256;
const COMMANDS = Object.freeze(["set", "update", "clear"] as const);
const NODE_KINDS = Object.freeze([
  "agent",
  "tool",
  "approval",
  "checkpoint",
  "synthesis",
] as const);
const NODE_STATES = Object.freeze([
  "created",
  "waiting-dependencies",
  "ready",
  "running",
  "waiting-children",
  "waiting-user",
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
] as const);
const BOARD_STATES = Object.freeze([
  "created",
  "running",
  "waiting",
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
] as const);
const POLICIES = Object.freeze([
  "fail-dependents",
  "cancel-dependents",
  "block-dependents",
] as const);
const MUTATION_KINDS = Object.freeze([
  "create",
  "add-nodes",
  "replace-dependencies",
  "start-node",
  "complete-node",
  "fail-node",
  "cancel-node",
  "cancel-board",
  "set-goal",
  "update-goal",
  "clear-goal",
] as const);
const LEGACY_ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "boardRef",
  "persistIntent",
  "lastCommand",
] as const);
const NEW_ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "recordType",
  "snapshot",
  "lastMutation",
] as const);
const INTENT_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "codecId",
  "command",
  "boardRef",
  "inputFingerprint",
  "goal",
] as const);
const LAST_COMMAND_KEYS = Object.freeze(["idempotencyKey", "command", "inputFingerprint"] as const);
const GOAL_KEYS = Object.freeze(["outcome", "constraints", "verification", "budgetCeiling"] as const);
const BUDGET_KEYS = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "runRef",
  "sessionRef",
  "state",
  "failurePolicy",
  "titleSummary",
  "nodes",
  "dependencies",
  "currentPlanRef",
  "goal",
  "revision",
] as const);
const NODE_KEYS = Object.freeze([
  "ref",
  "clientNodeKey",
  "kind",
  "titleSummary",
  "inputResourceRefs",
  "optional",
  "assigneeRef",
  "state",
  "attemptRef",
  "resultRefs",
  "errorRef",
  "reasonCode",
  "revision",
] as const);
const DEP_KEYS = Object.freeze(["fromNodeId", "toNodeId"] as const);
const FACT_KEYS = Object.freeze([
  "schemaVersion",
  "idempotencyKey",
  "mutationKind",
  "mutationId",
  "mutationFingerprint",
  "acceptedAt",
  "boardRef",
  "changedNodeRefs",
  "receiptRef",
  "eventIntent",
] as const);
const CLOCK_KEYS = Object.freeze(["wallTimeMs", "monotonicMs", "clockFingerprint"] as const);
const EVENT_INTENT_KEYS = Object.freeze([
  "schemaVersion",
  "eventId",
  "streamRef",
  "occurredAtMs",
  "kind",
  "payloadSchemaVersion",
  "safePayload",
  "source",
] as const);
const PAYLOAD_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "boardRef",
  "mutationKind",
  "changedNodeRefs",
] as const);
const SOURCE_KEYS = Object.freeze(["kind", "ref", "mutationId", "mutationFingerprint"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const CONSTRAINT_KEYS = Object.freeze(["summary"] as const);
const VERIFICATION_KEYS = Object.freeze(["algorithm"] as const);

class CodecFailure extends Error {
  readonly code = "BOARD_SNAPSHOT_CORRUPT" as const;
  constructor() {
    super("BOARD_SNAPSHOT_CORRUPT");
    Object.freeze(this);
  }
}

function fail(): never {
  throw new CodecFailure();
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isBoundedText(value: unknown, minimum: number, maximum: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function isDigest(value: unknown): value is DigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isClockTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function freezeRef<K extends string>(kind: K, id: string, revision: number): ExactRef<K> {
  return Object.freeze({ kind, id, revision });
}

function readExactRef<K extends string>(input: unknown, expectedKind: K, idPattern?: RegExp): ExactRef<K> {
  const values = readClosed(input, REF_KEYS);
  if (!values || values.size !== 3) return fail();
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return fail();
  if (idPattern !== undefined && !idPattern.test(id)) return fail();
  return freezeRef(expectedKind, id, revision);
}

function readRefArray<K extends string>(
  input: unknown,
  expectedKind: K,
  maxLength: number,
): readonly ExactRef<K>[] {
  const raw = readDenseArray(input, maxLength);
  if (raw === undefined) return fail();
  const refs: Array<ExactRef<K>> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const ref = readExactRef(item, expectedKind);
    if (seen.has(ref.id)) return fail();
    seen.add(ref.id);
    refs.push(ref);
  }
  return Object.freeze(refs);
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sortedById<T extends { readonly id: string }>(items: readonly T[]): readonly T[] {
  const copy = items.slice();
  copy.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return copy;
}

function encodeJson(value: string | number | boolean): string {
  if (typeof value === "number" && (Object.is(value, -0) || !Number.isFinite(value))) return fail();
  return JSON.stringify(value);
}

function encodeRef(ref: ExactRef<string>): string {
  return `{"kind":${encodeJson(ref.kind)},"id":${encodeJson(ref.id)},"revision":${encodeJson(ref.revision)}}`;
}

function encodeRefArray(refs: readonly ExactRef<string>[]): string {
  return `[${refs.map(encodeRef).join(",")}]`;
}

function encodeGoal(goal: GoalSpecV1, budgetCostBeforeWall: boolean): string {
  const constraints = `[${goal.constraints.map((item) => `{"summary":${encodeJson(item.summary)}}`).join(",")}]`;
  const verification = `{"algorithm":${encodeJson(goal.verification.algorithm)}}`;
  let body =
    `{"outcome":${encodeJson(goal.outcome)},"constraints":${constraints},"verification":${verification}`;
  if (goal.budgetCeiling !== undefined) {
    const budget = goal.budgetCeiling;
    let budgetJson =
      `{"maxIterations":${encodeJson(budget.maxIterations)},"maxInputTokens":${encodeJson(budget.maxInputTokens)},"maxOutputTokens":${encodeJson(budget.maxOutputTokens)}`;
    if (budgetCostBeforeWall) {
      if (budget.maxCostMicrounits !== undefined) {
        budgetJson += `,"maxCostMicrounits":${encodeJson(budget.maxCostMicrounits)}`;
      }
      budgetJson += `,"wallTimeMs":${encodeJson(budget.wallTimeMs)}}`;
    } else {
      budgetJson += `,"wallTimeMs":${encodeJson(budget.wallTimeMs)}`;
      if (budget.maxCostMicrounits !== undefined) {
        budgetJson += `,"maxCostMicrounits":${encodeJson(budget.maxCostMicrounits)}`;
      }
      budgetJson += "}";
    }
    body += `,"budgetCeiling":${budgetJson}`;
  }
  return `${body}}`;
}

function encodePersistIntent(intent: BoardGoalPersistIntentV1): string {
  let json =
    `{"schemaVersion":1,"kind":${encodeJson(intent.kind)},"codecId":${encodeJson(intent.codecId)},"command":${encodeJson(intent.command)},"boardRef":${encodeRef(intent.boardRef)},"inputFingerprint":${encodeJson(intent.inputFingerprint)}`;
  if (intent.goal !== undefined) {
    json += `,"goal":${encodeGoal(intent.goal, false)}`;
  }
  return `${json}}`;
}

function encodeLegacy(value: LegacyGoalEnvelopeV1): Uint8Array {
  const json =
    `{"schemaVersion":1,"boardRef":${encodeRef(value.boardRef)},"persistIntent":${encodePersistIntent(value.persistIntent)},"lastCommand":{"idempotencyKey":${encodeJson(value.lastCommand.idempotencyKey)},"command":${encodeJson(value.lastCommand.command)},"inputFingerprint":${encodeJson(value.lastCommand.inputFingerprint)}}}`;
  return TEXT_ENCODER.encode(json);
}

function encodeClock(clock: ClockReading): string {
  return `{"wallTimeMs":${encodeJson(clock.wallTimeMs)},"monotonicMs":${encodeJson(clock.monotonicMs)},"clockFingerprint":${encodeJson(clock.clockFingerprint)}}`;
}

function encodePayload(payload: BoardMutationPayloadV1): string {
  return `{"schemaVersion":1,"kind":${encodeJson(payload.kind)},"boardRef":${encodeRef(payload.boardRef)},"mutationKind":${encodeJson(payload.mutationKind)},"changedNodeRefs":${encodeRefArray(payload.changedNodeRefs)}}`;
}

function encodeEventIntent(intent: BoardEventIntentV1): string {
  const source =
    `{"kind":${encodeJson(intent.source.kind)},"ref":${encodeRef(intent.source.ref)},"mutationId":${encodeJson(intent.source.mutationId)},"mutationFingerprint":${encodeJson(intent.source.mutationFingerprint)}}`;
  return `{"schemaVersion":1,"eventId":${encodeJson(intent.eventId)},"streamRef":${encodeRef(intent.streamRef)},"occurredAtMs":${encodeJson(intent.occurredAtMs)},"kind":${encodeJson(intent.kind)},"payloadSchemaVersion":1,"safePayload":${encodePayload(intent.safePayload)},"source":${source}}`;
}

function encodeNode(node: StoredTaskNodeV1): string {
  let json =
    `{"ref":${encodeRef(node.ref)},"clientNodeKey":${encodeJson(node.clientNodeKey)},"kind":${encodeJson(node.kind)},"titleSummary":${encodeJson(node.titleSummary)},"inputResourceRefs":${encodeRefArray(node.inputResourceRefs)},"optional":${encodeJson(node.optional)}`;
  if (node.assigneeRef !== undefined) json += `,"assigneeRef":${encodeRef(node.assigneeRef)}`;
  json += `,"state":${encodeJson(node.state)}`;
  if (node.attemptRef !== undefined) json += `,"attemptRef":${encodeRef(node.attemptRef)}`;
  json += `,"resultRefs":${encodeRefArray(node.resultRefs)}`;
  if (node.errorRef !== undefined) json += `,"errorRef":${encodeRef(node.errorRef)}`;
  if (node.reasonCode !== undefined) json += `,"reasonCode":${encodeJson(node.reasonCode)}`;
  json += `,"revision":${encodeJson(node.revision)}}`;
  return json;
}

function encodeSnapshot(snapshot: StoredBoardSnapshotV1): string {
  let json =
    `{"schemaVersion":1,"ref":${encodeRef(snapshot.ref)},"runRef":${encodeRef(snapshot.runRef)},"sessionRef":${encodeRef(snapshot.sessionRef)},"state":${encodeJson(snapshot.state)},"failurePolicy":${encodeJson(snapshot.failurePolicy)}`;
  if (snapshot.titleSummary !== undefined) json += `,"titleSummary":${encodeJson(snapshot.titleSummary)}`;
  json += `,"nodes":[${snapshot.nodes.map(encodeNode).join(",")}]`;
  json += `,"dependencies":[${snapshot.dependencies.map((dep) => `{"fromNodeId":${encodeJson(dep.fromNodeId)},"toNodeId":${encodeJson(dep.toNodeId)}}`).join(",")}]`;
  if (snapshot.currentPlanRef !== undefined) json += `,"currentPlanRef":${encodeRef(snapshot.currentPlanRef)}`;
  if (snapshot.goal !== undefined) json += `,"goal":${encodeGoal(snapshot.goal, true)}`;
  json += `,"revision":${encodeJson(snapshot.revision)}}`;
  return json;
}

function encodeFact(fact: BoardMutationFactV1): string {
  return `{"schemaVersion":1,"idempotencyKey":${encodeJson(fact.idempotencyKey)},"mutationKind":${encodeJson(fact.mutationKind)},"mutationId":${encodeJson(fact.mutationId)},"mutationFingerprint":${encodeJson(fact.mutationFingerprint)},"acceptedAt":${encodeClock(fact.acceptedAt)},"boardRef":${encodeRef(fact.boardRef)},"changedNodeRefs":${encodeRefArray(fact.changedNodeRefs)},"receiptRef":${encodeRef(fact.receiptRef)},"eventIntent":${encodeEventIntent(fact.eventIntent)}}`;
}

function encodeSnapshotEnvelope(value: BoardSnapshotEnvelopeV1): Uint8Array {
  const json =
    `{"schemaVersion":1,"recordType":"board-snapshot","snapshot":${encodeSnapshot(value.snapshot)},"lastMutation":${encodeFact(value.lastMutation)}}`;
  return TEXT_ENCODER.encode(json);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function readCommand(value: unknown): BoardGoalPersistCommandV1 {
  if (typeof value !== "string" || !(COMMANDS as readonly string[]).includes(value)) return fail();
  return value as BoardGoalPersistCommandV1;
}

function readBoundedInt(value: unknown, min: number, max: number): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    value < min ||
    value > max
  ) {
    return fail();
  }
  return value;
}

function readGoal(input: unknown): GoalSpecV1 {
  const values = readClosed(input, GOAL_KEYS);
  if (!values) return fail();
  if (!values.has("outcome") || !values.has("constraints") || !values.has("verification")) return fail();
  const outcome = values.get("outcome");
  if (!isBoundedText(outcome, 1, OUTCOME_MAX)) return fail();
  const rawConstraints = readDenseArray(values.get("constraints"), CONSTRAINT_LIMIT);
  if (rawConstraints === undefined) return fail();
  const constraints: GoalConstraintV1[] = [];
  for (const item of rawConstraints) {
    const closed = readClosed(item, CONSTRAINT_KEYS);
    if (!closed || closed.size !== 1) return fail();
    const summary = closed.get("summary");
    if (!isBoundedText(summary, 1, SUMMARY_MAX)) return fail();
    constraints.push(Object.freeze({ summary }));
  }
  const verificationClosed = readClosed(values.get("verification"), VERIFICATION_KEYS);
  if (!verificationClosed || verificationClosed.size !== 1) return fail();
  if (verificationClosed.get("algorithm") !== "goal-v1") return fail();
  const goal: {
    outcome: string;
    constraints: readonly GoalConstraintV1[];
    verification: GoalVerificationSpecV1;
    budgetCeiling?: GoalBudgetCeilingV1;
  } = {
    outcome,
    constraints: Object.freeze(constraints),
    verification: Object.freeze({ algorithm: "goal-v1" as const }),
  };
  if (values.has("budgetCeiling")) {
    const budgetClosed = readClosed(values.get("budgetCeiling"), BUDGET_KEYS);
    if (!budgetClosed) return fail();
    if (
      !budgetClosed.has("maxIterations") ||
      !budgetClosed.has("maxInputTokens") ||
      !budgetClosed.has("maxOutputTokens") ||
      !budgetClosed.has("wallTimeMs")
    ) {
      return fail();
    }
    const ceiling: {
      maxIterations: number;
      maxInputTokens: number;
      maxOutputTokens: number;
      maxCostMicrounits?: number;
      wallTimeMs: number;
    } = {
      maxIterations: readBoundedInt(budgetClosed.get("maxIterations"), 1, 256),
      maxInputTokens: readBoundedInt(budgetClosed.get("maxInputTokens"), 1, 2_000_000),
      maxOutputTokens: readBoundedInt(budgetClosed.get("maxOutputTokens"), 1, 2_000_000),
      wallTimeMs: readBoundedInt(budgetClosed.get("wallTimeMs"), 1000, 86_400_000),
    };
    if (budgetClosed.has("maxCostMicrounits")) {
      ceiling.maxCostMicrounits = readBoundedInt(
        budgetClosed.get("maxCostMicrounits"),
        0,
        Number.MAX_SAFE_INTEGER,
      );
    }
    goal.budgetCeiling = Object.freeze(ceiling) as GoalBudgetCeilingV1;
  }
  return Object.freeze(goal) as GoalSpecV1;
}

function readPersistIntent(input: unknown): BoardGoalPersistIntentV1 {
  const values = readClosed(input, INTENT_KEYS);
  if (!values) return fail();
  if (values.get("schemaVersion") !== 1) return fail();
  if (values.get("kind") !== "task-board-entry") return fail();
  if (values.get("codecId") !== "task-board-entry-v1") return fail();
  const command = readCommand(values.get("command"));
  const boardRef = readExactRef(values.get("boardRef"), "task-board");
  const inputFingerprint = values.get("inputFingerprint");
  if (!isDigest(inputFingerprint)) return fail();
  const intent: {
    schemaVersion: 1;
    kind: "task-board-entry";
    codecId: "task-board-entry-v1";
    command: BoardGoalPersistCommandV1;
    boardRef: ExactRef<"task-board">;
    inputFingerprint: DigestV1;
    goal?: GoalSpecV1;
  } = {
    schemaVersion: 1,
    kind: "task-board-entry",
    codecId: "task-board-entry-v1",
    command,
    boardRef,
    inputFingerprint,
  };
  if (command === "clear") {
    if (values.has("goal")) return fail();
  } else {
    if (!values.has("goal")) return fail();
    intent.goal = readGoal(values.get("goal"));
  }
  return Object.freeze(intent) as BoardGoalPersistIntentV1;
}

function verifyLegacyFingerprint(
  intent: BoardGoalPersistIntentV1,
  idempotencyKey: string,
): void {
  const envelope: {
    boardRef: ExactRef<"task-board">;
    expectedRevision: number;
    idempotencyKey: string;
    goal?: GoalSpecV1;
  } = {
    boardRef: intent.boardRef,
    expectedRevision: intent.boardRef.revision,
    idempotencyKey,
  };
  if (intent.goal !== undefined) envelope.goal = intent.goal;
  const prepared = prepareBoardGoalPersistIntentV1(
    Object.freeze({ command: intent.command, envelope: Object.freeze(envelope) }),
  );
  if (prepared.status !== "ok") return fail();
  if (prepared.value.inputFingerprint !== intent.inputFingerprint) return fail();
}

function decodeLegacy(parsed: unknown): LegacyGoalEnvelopeV1 {
  const root = readClosed(parsed, LEGACY_ROOT_KEYS);
  if (!root || root.size !== 4) return fail();
  if (root.get("schemaVersion") !== 1) return fail();
  const boardRef = readExactRef(root.get("boardRef"), "task-board");
  const persistIntent = readPersistIntent(root.get("persistIntent"));
  const lastClosed = readClosed(root.get("lastCommand"), LAST_COMMAND_KEYS);
  if (!lastClosed || lastClosed.size !== 3) return fail();
  const idempotencyKey = lastClosed.get("idempotencyKey");
  const command = readCommand(lastClosed.get("command"));
  const inputFingerprint = lastClosed.get("inputFingerprint");
  if (!isBoundedText(idempotencyKey, 1, KEY_TEXT_MAX) || !isDigest(inputFingerprint)) return fail();
  if (command !== persistIntent.command) return fail();
  if (inputFingerprint !== persistIntent.inputFingerprint) return fail();
  if (!refsEqual(boardRef, persistIntent.boardRef)) return fail();
  verifyLegacyFingerprint(persistIntent, idempotencyKey);
  return Object.freeze({
    schemaVersion: 1 as const,
    boardRef,
    persistIntent,
    lastCommand: Object.freeze({
      idempotencyKey,
      command,
      inputFingerprint,
    }),
  });
}

function isNotStarted(state: BoardDagNodeStateV1): boolean {
  return (
    state === "created" ||
    state === "waiting-dependencies" ||
    state === "ready" ||
    state === "blocked"
  );
}

function isInProgress(state: BoardDagNodeStateV1): boolean {
  return state === "running" || state === "waiting-children" || state === "waiting-user";
}

function assertNodeFields(node: StoredTaskNodeV1): void {
  const state = node.state;
  if (isNotStarted(state)) {
    if (node.attemptRef !== undefined || node.errorRef !== undefined || node.reasonCode !== undefined) {
      return fail();
    }
    if (node.resultRefs.length !== 0) return fail();
    return;
  }
  if (isInProgress(state)) {
    if (node.attemptRef === undefined) return fail();
    if (node.errorRef !== undefined || node.reasonCode !== undefined) return fail();
    if (node.resultRefs.length !== 0) return fail();
    return;
  }
  if (state === "succeeded") {
    if (node.attemptRef === undefined) return fail();
    if (node.errorRef !== undefined || node.reasonCode !== undefined) return fail();
    return;
  }
  if (state === "failed") {
    if (node.resultRefs.length !== 0) return fail();
    if (node.reasonCode === "upstream-failed") {
      if (node.errorRef !== undefined) return fail();
      return;
    }
    if (node.reasonCode !== undefined) return fail();
    if (node.attemptRef === undefined || node.errorRef === undefined) return fail();
    return;
  }
  if (state === "cancelled") {
    if (node.attemptRef !== undefined || node.errorRef !== undefined) return fail();
    if (node.resultRefs.length !== 0) return fail();
    if (node.reasonCode === undefined) return fail();
    if (node.reasonCode !== "upstream-cancelled" && !isBoundedText(node.reasonCode, 1, REASON_MAX)) {
      return fail();
    }
  }
}

function readClock(input: unknown): ClockReading {
  const values = readClosed(input, CLOCK_KEYS);
  if (!values || values.size !== 3) return fail();
  const wallTimeMs = values.get("wallTimeMs");
  const monotonicMs = values.get("monotonicMs");
  const clockFingerprint = values.get("clockFingerprint");
  if (!isClockTime(wallTimeMs) || !isClockTime(monotonicMs)) return fail();
  if (typeof clockFingerprint !== "string") return fail();
  const byteLength = utf8Length(clockFingerprint);
  if (
    byteLength < 1 ||
    byteLength > 256 ||
    !CLOCK_FINGERPRINT_PATTERN.test(clockFingerprint)
  ) {
    return fail();
  }
  return Object.freeze({ wallTimeMs, monotonicMs, clockFingerprint });
}

function readPayload(input: unknown): BoardMutationPayloadV1 {
  const values = readClosed(input, PAYLOAD_KEYS);
  if (!values || values.size !== 5) return fail();
  if (values.get("schemaVersion") !== 1) return fail();
  if (values.get("kind") !== "taskboard.board_mutation") return fail();
  const boardRef = readExactRef(values.get("boardRef"), "task-board", BOARD_ID_PATTERN);
  const mutationKind = values.get("mutationKind");
  if (typeof mutationKind !== "string" || !(MUTATION_KINDS as readonly string[]).includes(mutationKind)) {
    return fail();
  }
  const changedNodeRefs = readRefArray(values.get("changedNodeRefs"), "task-node", REF_LIMIT);
  const sorted = sortedById(changedNodeRefs);
  for (let index = 0; index < changedNodeRefs.length; index += 1) {
    if (changedNodeRefs[index]?.id !== sorted[index]?.id) return fail();
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "taskboard.board_mutation" as const,
    boardRef,
    mutationKind: mutationKind as BoardMutationKindV1,
    changedNodeRefs,
  });
}

function readEventIntent(input: unknown, snapshot: StoredBoardSnapshotV1, fact: Omit<BoardMutationFactV1, "eventIntent">): BoardEventIntentV1 {
  const values = readClosed(input, EVENT_INTENT_KEYS);
  if (!values || values.size !== 8) return fail();
  if (values.get("schemaVersion") !== 1) return fail();
  const eventId = values.get("eventId");
  if (typeof eventId !== "string" || !EVENT_ID_PATTERN.test(eventId)) return fail();
  const expectedEventId = `evt_board_${fact.mutationId.slice("sha256:".length)}`;
  if (eventId !== expectedEventId) return fail();
  const streamRef = readExactRef(values.get("streamRef"), "event-stream");
  if (streamRef.id !== snapshot.sessionRef.id || streamRef.revision !== 1) return fail();
  const occurredAtMs = values.get("occurredAtMs");
  if (occurredAtMs !== fact.acceptedAt.wallTimeMs) return fail();
  if (values.get("kind") !== "taskboard.board_mutation") return fail();
  if (values.get("payloadSchemaVersion") !== 1) return fail();
  const safePayload = readPayload(values.get("safePayload"));
  if (!refsEqual(safePayload.boardRef, fact.boardRef)) return fail();
  if (safePayload.mutationKind !== fact.mutationKind) return fail();
  if (safePayload.changedNodeRefs.length !== fact.changedNodeRefs.length) return fail();
  for (let index = 0; index < fact.changedNodeRefs.length; index += 1) {
    const left = safePayload.changedNodeRefs[index];
    const right = fact.changedNodeRefs[index];
    if (left === undefined || right === undefined || !refsEqual(left, right)) return fail();
  }
  const sourceClosed = readClosed(values.get("source"), SOURCE_KEYS);
  if (!sourceClosed || sourceClosed.size !== 4) return fail();
  if (sourceClosed.get("kind") !== "board-mutation-fact") return fail();
  const sourceRef = readExactRef(sourceClosed.get("ref"), "task-board", BOARD_ID_PATTERN);
  if (!refsEqual(sourceRef, fact.boardRef)) return fail();
  const mutationId = sourceClosed.get("mutationId");
  const mutationFingerprint = sourceClosed.get("mutationFingerprint");
  if (mutationId !== fact.mutationId || mutationFingerprint !== fact.mutationFingerprint) return fail();
  return Object.freeze({
    schemaVersion: 1 as const,
    eventId,
    streamRef,
    occurredAtMs: fact.acceptedAt.wallTimeMs,
    kind: "taskboard.board_mutation" as const,
    payloadSchemaVersion: 1 as const,
    safePayload,
    source: Object.freeze({
      kind: "board-mutation-fact" as const,
      ref: sourceRef,
      mutationId: fact.mutationId,
      mutationFingerprint: fact.mutationFingerprint,
    }),
  });
}

function readNode(input: unknown): StoredTaskNodeV1 {
  const values = readClosed(input, NODE_KEYS);
  if (!values) return fail();
  const required = [
    "ref",
    "clientNodeKey",
    "kind",
    "titleSummary",
    "inputResourceRefs",
    "optional",
    "state",
    "resultRefs",
    "revision",
  ] as const;
  for (const key of required) {
    if (!values.has(key)) return fail();
  }
  const ref = readExactRef(values.get("ref"), "task-node", NODE_ID_PATTERN);
  const clientNodeKey = values.get("clientNodeKey");
  if (
    typeof clientNodeKey !== "string" ||
    clientNodeKey.length < 1 ||
    clientNodeKey.length > KEY_MAX ||
    clientNodeKey.includes("\0") ||
    hasUnpairedSurrogate(clientNodeKey)
  ) {
    return fail();
  }
  const kind = values.get("kind");
  if (typeof kind !== "string" || !(NODE_KINDS as readonly string[]).includes(kind)) return fail();
  const titleSummary = values.get("titleSummary");
  if (!isBoundedText(titleSummary, 1, TITLE_MAX)) return fail();
  const optional = values.get("optional");
  if (typeof optional !== "boolean") return fail();
  const state = values.get("state");
  if (typeof state !== "string" || !(NODE_STATES as readonly string[]).includes(state)) return fail();
  const revision = values.get("revision");
  if (!isExactRevision(revision) || revision !== ref.revision) return fail();
  const node: {
    ref: ExactRef<"task-node">;
    clientNodeKey: string;
    kind: TaskNodeDraftKindV1;
    titleSummary: string;
    inputResourceRefs: readonly ExactRef<"result-resource">[];
    optional: boolean;
    assigneeRef?: ExactRef<"character">;
    state: BoardDagNodeStateV1;
    attemptRef?: ExactRef<"attempt">;
    resultRefs: readonly ExactRef<"result-resource">[];
    errorRef?: ExactRef<"error-record">;
    reasonCode?: string;
    revision: number;
  } = {
    ref,
    clientNodeKey,
    kind: kind as TaskNodeDraftKindV1,
    titleSummary,
    inputResourceRefs: readRefArray(values.get("inputResourceRefs"), "result-resource", REF_LIMIT),
    optional,
    state: state as BoardDagNodeStateV1,
    resultRefs: readRefArray(values.get("resultRefs"), "result-resource", REF_LIMIT),
    revision,
  };
  if (values.has("assigneeRef")) node.assigneeRef = readExactRef(values.get("assigneeRef"), "character");
  if (values.has("attemptRef")) node.attemptRef = readExactRef(values.get("attemptRef"), "attempt");
  if (values.has("errorRef")) node.errorRef = readExactRef(values.get("errorRef"), "error-record");
  if (values.has("reasonCode")) {
    const reasonCode = values.get("reasonCode");
    if (!isBoundedText(reasonCode, 1, REASON_MAX) && reasonCode !== "upstream-failed" && reasonCode !== "upstream-cancelled") {
      return fail();
    }
    if (typeof reasonCode !== "string") return fail();
    node.reasonCode = reasonCode;
  }
  const frozen = Object.freeze(node) as StoredTaskNodeV1;
  assertNodeFields(frozen);
  return frozen;
}

function readSnapshot(input: unknown): StoredBoardSnapshotV1 {
  const values = readClosed(input, SNAPSHOT_KEYS);
  if (!values) return fail();
  const required = [
    "schemaVersion",
    "ref",
    "runRef",
    "sessionRef",
    "state",
    "failurePolicy",
    "nodes",
    "dependencies",
    "revision",
  ] as const;
  for (const key of required) {
    if (!values.has(key)) return fail();
  }
  if (values.get("schemaVersion") !== 1) return fail();
  const ref = readExactRef(values.get("ref"), "task-board", BOARD_ID_PATTERN);
  const runRef = readExactRef(values.get("runRef"), "agent-run");
  const sessionRef = readExactRef(values.get("sessionRef"), "session");
  const state = values.get("state");
  if (typeof state !== "string" || !(BOARD_STATES as readonly string[]).includes(state)) return fail();
  const failurePolicy = values.get("failurePolicy");
  if (typeof failurePolicy !== "string" || !(POLICIES as readonly string[]).includes(failurePolicy)) {
    return fail();
  }
  const revision = values.get("revision");
  if (!isExactRevision(revision) || revision !== ref.revision) return fail();
  const rawNodes = readDenseArray(values.get("nodes"), NODE_LIMIT);
  if (rawNodes === undefined) return fail();
  const nodes: StoredTaskNodeV1[] = [];
  const keyByRefId = new Map<string, string>();
  const refIdByKey = new Map<string, string>();
  let previousNodeId: string | undefined;
  for (const item of rawNodes) {
    const node = readNode(item);
    if (previousNodeId !== undefined && node.ref.id <= previousNodeId) return fail();
    previousNodeId = node.ref.id;
    if (keyByRefId.has(node.ref.id) || refIdByKey.has(node.clientNodeKey)) return fail();
    keyByRefId.set(node.ref.id, node.clientNodeKey);
    refIdByKey.set(node.clientNodeKey, node.ref.id);
    nodes.push(node);
  }
  const rawDeps = readDenseArray(values.get("dependencies"), DEP_LIMIT);
  if (rawDeps === undefined) return fail();
  const dependencies: StoredDependencyV1[] = [];
  const seenEdges = new Set<string>();
  let previousEdge: string | undefined;
  for (const item of rawDeps) {
    const closed = readClosed(item, DEP_KEYS);
    if (!closed || closed.size !== 2) return fail();
    const fromNodeId = closed.get("fromNodeId");
    const toNodeId = closed.get("toNodeId");
    if (typeof fromNodeId !== "string" || typeof toNodeId !== "string") return fail();
    if (!keyByRefId.has(fromNodeId) || !keyByRefId.has(toNodeId)) return fail();
    if (fromNodeId === toNodeId) return fail();
    const edgeKey = `${fromNodeId}\0${toNodeId}`;
    if (seenEdges.has(edgeKey)) return fail();
    seenEdges.add(edgeKey);
    if (previousEdge !== undefined && edgeKey <= previousEdge) return fail();
    previousEdge = edgeKey;
    dependencies.push(Object.freeze({ fromNodeId, toNodeId }));
  }
  const snapshot: {
    schemaVersion: 1;
    ref: ExactRef<"task-board">;
    runRef: ExactRef<"agent-run">;
    sessionRef: ExactRef<"session">;
    state: BoardDagBoardStateV1;
    failurePolicy: BoardFailurePolicyV1;
    titleSummary?: string;
    nodes: readonly StoredTaskNodeV1[];
    dependencies: readonly StoredDependencyV1[];
    currentPlanRef?: ExactRef<"plan-snapshot">;
    goal?: GoalSpecV1;
    revision: number;
  } = {
    schemaVersion: 1,
    ref,
    runRef,
    sessionRef,
    state: state as BoardDagBoardStateV1,
    failurePolicy: failurePolicy as BoardFailurePolicyV1,
    nodes: Object.freeze(nodes),
    dependencies: Object.freeze(dependencies),
    revision,
  };
  if (values.has("titleSummary")) {
    const titleSummary = values.get("titleSummary");
    if (!isBoundedText(titleSummary, 1, TITLE_MAX)) return fail();
    snapshot.titleSummary = titleSummary;
  }
  if (values.has("currentPlanRef")) {
    snapshot.currentPlanRef = readExactRef(values.get("currentPlanRef"), "plan-snapshot");
  }
  if (values.has("goal")) snapshot.goal = readGoal(values.get("goal"));
  return Object.freeze(snapshot) as StoredBoardSnapshotV1;
}

function readFact(input: unknown, snapshot: StoredBoardSnapshotV1): BoardMutationFactV1 {
  const values = readClosed(input, FACT_KEYS);
  if (!values || values.size !== FACT_KEYS.length) return fail();
  if (values.get("schemaVersion") !== 1) return fail();
  const idempotencyKey = values.get("idempotencyKey");
  if (!isBoundedText(idempotencyKey, 1, KEY_TEXT_MAX)) return fail();
  const mutationKind = values.get("mutationKind");
  if (typeof mutationKind !== "string" || !(MUTATION_KINDS as readonly string[]).includes(mutationKind)) {
    return fail();
  }
  const mutationId = values.get("mutationId");
  const mutationFingerprint = values.get("mutationFingerprint");
  if (!isDigest(mutationId) || !isDigest(mutationFingerprint)) return fail();
  const acceptedAt = readClock(values.get("acceptedAt"));
  const boardRef = readExactRef(values.get("boardRef"), "task-board", BOARD_ID_PATTERN);
  if (!refsEqual(boardRef, snapshot.ref)) return fail();
  const changedNodeRefs = readRefArray(values.get("changedNodeRefs"), "task-node", REF_LIMIT);
  const nodeIds = new Set(snapshot.nodes.map((node) => node.ref.id));
  const sorted = sortedById(changedNodeRefs);
  for (let index = 0; index < changedNodeRefs.length; index += 1) {
    const ref = changedNodeRefs[index];
    if (ref === undefined || ref.id !== sorted[index]?.id) return fail();
    if (!nodeIds.has(ref.id)) return fail();
  }
  const receiptRef = readExactRef(values.get("receiptRef"), "board-mutation-receipt");
  if (!RECEIPT_ID_PATTERN.test(receiptRef.id) || receiptRef.revision !== 1) return fail();
  if (receiptRef.id !== `bmr_${mutationId.slice("sha256:".length)}`) return fail();
  const partial = Object.freeze({
    schemaVersion: 1 as const,
    idempotencyKey,
    mutationKind: mutationKind as BoardMutationKindV1,
    mutationId,
    mutationFingerprint,
    acceptedAt,
    boardRef,
    changedNodeRefs,
    receiptRef,
  });
  const eventIntent = readEventIntent(values.get("eventIntent"), snapshot, partial);
  return Object.freeze({
    ...partial,
    eventIntent,
  });
}

function decodeSnapshot(parsed: unknown): BoardSnapshotEnvelopeV1 {
  const root = readClosed(parsed, NEW_ROOT_KEYS);
  if (!root || root.size !== 4) return fail();
  if (root.get("schemaVersion") !== 1) return fail();
  if (root.get("recordType") !== "board-snapshot") return fail();
  const snapshot = readSnapshot(root.get("snapshot"));
  const lastMutation = readFact(root.get("lastMutation"), snapshot);
  if (snapshot.ref.revision !== snapshot.revision) return fail();
  if (lastMutation.boardRef.revision !== snapshot.revision) return fail();
  return Object.freeze({
    schemaVersion: 1 as const,
    recordType: "board-snapshot" as const,
    snapshot,
    lastMutation,
  });
}

function classify(parsed: unknown): "legacy" | "snapshot" {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return fail();
  try {
    if (Object.getPrototypeOf(parsed) !== Object.prototype) return fail();
  } catch {
    return fail();
  }
  let hasRecordType = false;
  let hasLegacy = false;
  for (const key of Reflect.ownKeys(parsed)) {
    if (typeof key !== "string") return fail();
    if (key === "recordType" || key === "snapshot" || key === "lastMutation") hasRecordType = true;
    if (key === "boardRef" || key === "persistIntent" || key === "lastCommand") hasLegacy = true;
  }
  if (hasRecordType && hasLegacy) return fail();
  if (hasRecordType) return "snapshot";
  if (hasLegacy) return "legacy";
  return fail();
}

export function isLegacyGoalEnvelopeV1(value: unknown): value is LegacyGoalEnvelopeV1 {
  if (typeof value !== "object" || value === null) return false;
  try {
    return classify(value) === "legacy";
  } catch {
    return false;
  }
}

export function isBoardSnapshotEnvelopeV1(value: unknown): value is BoardSnapshotEnvelopeV1 {
  if (typeof value !== "object" || value === null) return false;
  try {
    return classify(value) === "snapshot";
  } catch {
    return false;
  }
}

function encodeValueUncapped(value: TaskBoardEntryStoreValueV1): Uint8Array {
  if (isBoardSnapshotEnvelopeV1(value) && !isLegacyGoalEnvelopeV1(value)) {
    const decoded = decodeSnapshot(value);
    return encodeSnapshotEnvelope(decoded);
  }
  if (isLegacyGoalEnvelopeV1(value) && !isBoardSnapshotEnvelopeV1(value)) {
    const decoded = decodeLegacy(value);
    return encodeLegacy(decoded);
  }
  return fail();
}

function encodeValue(value: TaskBoardEntryStoreValueV1): Uint8Array {
  const bytes = encodeValueUncapped(value);
  if (isBoardSnapshotEnvelopeV1(value) && bytes.byteLength > TASK_BOARD_COMBINED_WIRE_CAP_V1) {
    return fail();
  }
  return bytes;
}

export function encodeTaskBoardEntryStoreBytesV1(
  value: Readonly<TaskBoardEntryStoreValueV1>,
): Uint8Array {
  return encodeValueUncapped(value as TaskBoardEntryStoreValueV1);
}

function decodeBytes(bytes: Uint8Array): TaskBoardEntryStoreValueV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(TEXT_DECODER.decode(bytes));
  } catch {
    return fail();
  }
  const kind = classify(parsed);
  if (kind === "legacy") {
    const value = decodeLegacy(parsed);
    const encoded = encodeLegacy(value);
    if (!equalBytes(encoded, bytes)) return fail();
    return value;
  }
  if (bytes.byteLength > TASK_BOARD_COMBINED_WIRE_CAP_V1) return fail();
  const value = decodeSnapshot(parsed);
  const encoded = encodeSnapshotEnvelope(value);
  if (!equalBytes(encoded, bytes)) return fail();
  if (encoded.byteLength > TASK_BOARD_COMBINED_WIRE_CAP_V1) return fail();
  return value;
}

export const TASK_BOARD_ENTRY_STORE_CODEC: CanonicalStoreCodec<TaskBoardEntryStoreValueV1> =
  Object.freeze({
    codecId: "task-board-entry-v1",
    codecVersion: 1,
    encode(value: Readonly<TaskBoardEntryStoreValueV1>): Uint8Array {
      return encodeValue(value as TaskBoardEntryStoreValueV1);
    },
    decode(bytes: Uint8Array): Readonly<TaskBoardEntryStoreValueV1> {
      return decodeBytes(bytes);
    },
  });

export function encodeTaskBoardCanonicalV1(value: unknown): ReturnType<typeof encodeCanonicalJsonValueV1> {
  return encodeCanonicalJsonValueV1(
    Object.freeze({
      schemaVersion: 1,
      value,
      limits: TASK_BOARD_CANONICAL_LIMITS_V1,
    }),
  );
}

export function sha256FramedCanonicalV1(tag: string, value: unknown): DigestV1 {
  const encoded = encodeTaskBoardCanonicalV1(value);
  if (encoded.status !== "valid") return fail();
  const frame = new Uint8Array(4 + encoded.bytes.byteLength);
  const view = new DataView(frame.buffer);
  view.setUint32(0, encoded.bytes.byteLength, false);
  frame.set(encoded.bytes, 4);
  const tagBytes = TEXT_ENCODER.encode(tag);
  const joined = new Uint8Array(tagBytes.byteLength + frame.byteLength);
  joined.set(tagBytes, 0);
  joined.set(frame, tagBytes.byteLength);
  return sha256Digest(joined);
}

export function digestHexV1(digest: DigestV1): string {
  return digest.slice("sha256:".length);
}
