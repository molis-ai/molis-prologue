import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { assertClockContinuity, validateClockReading } from "../../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  type AtomicStorePort,
  type StoreCommitReceipt,
  type StoredEnvelope,
} from "../../../kernel/store.js";
import { ClockPort } from "../../../kernel/clock.js";
import { prepareBoardAddNodesV1 } from "../domain/add-nodes.js";
import { prepareBoardCreateV1 } from "../domain/board-create.js";
import { prepareBoardCancelBoardV1 } from "../domain/cancel-board.js";
import { prepareBoardCancelNodeV1 } from "../domain/cancel-node.js";
import { prepareBoardCompleteNodeV1 } from "../domain/complete-node.js";
import {
  reduceBoardDagV1,
  type BoardDagBoardStateV1,
  type BoardDagNodeStateV1,
} from "../domain/dag-reduce.js";
import { prepareBoardFailNodeV1 } from "../domain/fail-node.js";
import { validateBoardListLimitV1 } from "../domain/list-nodes-limit.js";
import { prepareBoardReplaceDependenciesV1 } from "../domain/replace-dependencies.js";
import { prepareBoardStartNodeV1 } from "../domain/start-node.js";
import type { BoardGoalPersistIntentV1 } from "../domain/goal-persist-intent.js";
import {
  TASK_BOARD_AGGREGATE_DEPENDENCY_LIMIT_V1,
  TASK_BOARD_AGGREGATE_NODE_LIMIT_V1,
  TASK_BOARD_CANONICAL_LIMITS_V1,
  TASK_BOARD_COMBINED_WIRE_CAP_V1,
  TASK_BOARD_ENTRY_STORE_CODEC,
  digestHexV1,
  encodeTaskBoardCanonicalV1,
  isBoardSnapshotEnvelopeV1,
  isLegacyGoalEnvelopeV1,
  sha256FramedCanonicalV1,
  type BoardMutationFactV1,
  type BoardSnapshotEnvelopeV1,
  type DigestV1,
  type GoalSpecV1,
  type LegacyGoalEnvelopeV1,
  type StoredBoardSnapshotV1,
  type StoredDependencyV1,
  type StoredTaskNodeV1,
  type TaskBoardEntryStoreValueV1,
} from "./board-codec.js";
import type { GetBoardGoalValueV1 } from "./get-goal.js";
import type {
  BoardMutationReceiptV1,
  PreparedGoalMutationInputV1,
  TaskBoardErrorCodeV1,
  TaskBoardResultV1,
} from "./persist-goal.js";
import {
  TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1,
  type BoardEventIntentV1,
  type BoardEventPort,
  type BoardMutationKindV1,
  type VerifiedBoardEventAppendReceiptV1,
  type VerifiedBoardEventSubscriptionV1,
  type VerifiedBoardMutationEventV1,
} from "../ports/board-events.js";
import type { RunRootReadPort, RunRootReadValueV1 } from "../ports/run-root-read.js";

export type {
  BoardMutationReceiptV1,
  PreparedGoalMutationInputV1,
  TaskBoardErrorCodeV1,
  TaskBoardResultV1,
} from "./persist-goal.js";
export type { GetBoardGoalValueV1 } from "./get-goal.js";

export type BoardStateV1 = BoardDagBoardStateV1;
export type NodeStateV1 = BoardDagNodeStateV1;

export type TaskBoardSnapshotV1 = Readonly<{
  readonly ref: ExactRef<"task-board">;
  readonly runRef: ExactRef<"agent-run">;
  readonly state: BoardStateV1;
  readonly failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
  readonly nodeRefs: readonly ExactRef<"task-node">[];
  readonly currentPlanRef?: ExactRef<"plan-snapshot">;
  readonly goal?: GoalSpecV1;
  readonly revision: number;
}>;

export type TaskNodeSnapshotV1 = Readonly<{
  readonly ref: ExactRef<"task-node">;
  readonly boardRef: ExactRef<"task-board">;
  readonly state: NodeStateV1;
  readonly kind: StoredTaskNodeV1["kind"];
  readonly dependencyRefs: readonly ExactRef<"task-node">[];
  readonly assigneeRef?: ExactRef<"character">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly resultRefs: readonly ExactRef<"result-resource">[];
  readonly safeSummary: string;
  readonly revision: number;
}>;

export type NodePageV1 = Readonly<{
  readonly items: readonly TaskNodeSnapshotV1[];
  readonly nextCursor?: string;
  readonly snapshotRevision: number;
}>;

export type BoardEventV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly eventId: string;
  readonly eventCursor: string;
  readonly occurredAtMs: number;
  readonly kind: "board-state" | "node-state";
  readonly boardRef: ExactRef<"task-board">;
  readonly nodeRef?: ExactRef<"task-node">;
  readonly revision: number;
}>;

export interface BoardEventSubscriptionV1
  extends AsyncIterableIterator<TaskBoardResultV1<BoardEventV1>> {
  next(): Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined>>;
  return(): Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined>>;
  [Symbol.asyncIterator](): BoardEventSubscriptionV1;
}

export type GetTaskBoardInputV1 = Readonly<{ readonly boardRef: ExactRef<"task-board"> }>;
export type GetBoardGoalInputV1 = Readonly<{ readonly boardRef: ExactRef<"task-board"> }>;

export interface TaskBoardApplicationDependenciesV1 {
  readonly schemaVersion: 1;
  readonly runtimeOwner: OwnerScope;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly runRoots: RunRootReadPort;
  readonly boardEvents: BoardEventPort;
}

export interface TaskBoardApplicationV1 {
  create(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>>;
  mutate(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>>;
  mutateGoal(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>>;
  getGoal(input: unknown): Promise<TaskBoardResultV1<GetBoardGoalValueV1>>;
  get(input: unknown): Promise<TaskBoardResultV1<TaskBoardSnapshotV1>>;
  listNodes(input: unknown): Promise<TaskBoardResultV1<NodePageV1>>;
  subscribe(input: unknown): TaskBoardResultV1<BoardEventSubscriptionV1>;
}

const FACTORY_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeOwner",
  "store",
  "clock",
  "runRoots",
  "boardEvents",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const GET_KEYS = Object.freeze(["boardRef"] as const);
const LIST_KEYS = Object.freeze(["boardRef", "states", "afterCursor", "limit"] as const);
const SUB_KEYS = Object.freeze(["boardRef", "afterCursor", "bufferSize", "signal"] as const);
const GOAL_MUTATION_KEYS = Object.freeze([
  "schemaVersion",
  "command",
  "idempotencyKey",
  "expectedRevision",
  "persistIntent",
] as const);
const ENVELOPE_KEYS = Object.freeze([
  "ref",
  "ownerDigest",
  "codecVersion",
  "value",
  "valueDigest",
] as const);
const RUN_OK_KEYS = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "operationRef",
  "state",
] as const);
const RUN_STATES = Object.freeze([
  "prepared",
  "running",
  "waiting-input",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);
const RUN_ERRORS = Object.freeze([
  "AGENT_INPUT_INVALID",
  "RUN_NOT_FOUND",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
] as const);
const STORE_KNOWN = Object.freeze(["STORAGE_CORRUPT", "STORAGE_UNAVAILABLE"] as const);
const CLOCK_KNOWN = Object.freeze(["HOST_RESPONSE_INVALID", "CLOCK_UNSAFE"] as const);
const APPEND_KNOWN = Object.freeze([
  "EVENT_INVALID",
  "IDEMPOTENCY_CONFLICT",
  "EVENT_SEQUENCE_CONFLICT",
  "RECONCILIATION_REQUIRED",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "LEASE_HELD",
  "LEASE_LOST",
] as const);
const SUB_OPEN_KNOWN = Object.freeze([
  "SUBSCRIPTION_INVALID",
  "SUBSCRIPTION_LIMIT_EXCEEDED",
  "SUBSCRIPTION_CONCURRENT_NEXT",
  "CURSOR_INVALID",
  "EVENT_GAP",
  "SUBSCRIPTION_UNAVAILABLE",
  "SUBSCRIPTION_OVERFLOW",
  "SUBSCRIPTION_CANCELLED",
] as const);
const NODE_COMMAND_KINDS = Object.freeze([
  "add-nodes",
  "replace-dependencies",
  "start-node",
  "complete-node",
  "fail-node",
  "cancel-node",
] as const);
const NODE_STATE_ORDER = Object.freeze([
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
const ENTRY_KIND = "task-board-entry";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const OPAQUE_CURSOR_MAX = 4096;
const TEXT_ENCODER = new TextEncoder();
const WORST_CLOCK_FINGERPRINT = `A${"a".repeat(255)}`;
const WORST_CLOCK_TIME = Number.MAX_SAFE_INTEGER;
const BOARD_ID_TAG = "prologue.taskboard.board-id.v1\0";
const NODE_ID_TAG = "prologue.taskboard.node-id.v1\0";
const MUTATION_ID_TAG = "prologue.taskboard.mutation-id.v1\0";
const MUTATION_FP_TAG = "prologue.taskboard.mutation-fingerprint.v1\0";
const CURSOR_TAG = "prologue.taskboard.node-page-cursor.v1\0";

type MutableNode = {
  ref: ExactRef<"task-node">;
  clientNodeKey: string;
  kind: StoredTaskNodeV1["kind"];
  titleSummary: string;
  inputResourceRefs: readonly ExactRef<"result-resource">[];
  optional: boolean;
  assigneeRef?: ExactRef<"character">;
  state: NodeStateV1;
  attemptRef?: ExactRef<"attempt">;
  resultRefs: readonly ExactRef<"result-resource">[];
  errorRef?: ExactRef<"error-record">;
  reasonCode?: string;
  revision: number;
  originalRevision: number;
  changed: boolean;
  projectionChanged: boolean;
};

type LoadedRow =
  | { readonly status: "missing" }
  | { readonly status: "legacy"; readonly physicalRevision: number; readonly envelope: LegacyGoalEnvelopeV1; readonly stored: StoredEnvelope<TaskBoardEntryStoreValueV1> }
  | { readonly status: "snapshot"; readonly physicalRevision: number; readonly envelope: BoardSnapshotEnvelopeV1; readonly stored: StoredEnvelope<TaskBoardEntryStoreValueV1> }
  | { readonly status: "error"; readonly result: TaskBoardResultV1<never> };

function hostInvalid<T>(): TaskBoardResultV1<T> {
  return Object.freeze({ status: "error" as const, code: "HOST_RESPONSE_INVALID" as const });
}

function fail<T>(
  code: TaskBoardErrorCodeV1,
  extra?: { readonly currentRevision?: number; readonly ref?: ExactRef<"task-board" | "task-node"> },
): TaskBoardResultV1<T> {
  const error: {
    status: "error";
    code: TaskBoardErrorCodeV1;
    currentRevision?: number;
    ref?: ExactRef<"task-board" | "task-node">;
  } = { status: "error", code };
  if (extra?.currentRevision !== undefined) error.currentRevision = extra.currentRevision;
  if (extra?.ref !== undefined) error.ref = extra.ref;
  return Object.freeze(error);
}

function ok<T>(value: T): TaskBoardResultV1<T> {
  return Object.freeze({ status: "ok" as const, value });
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

function isBoundedOpaque(value: unknown, min: number, max: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= min &&
    utf8Length(value) <= max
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosed(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

function freezeRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function sameRefList<K extends string>(
  left: readonly ExactRef<K>[],
  right: readonly ExactRef<K>[],
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined || !refsEqual(a, b)) return false;
  }
  return true;
}

function readPortMethods(
  input: unknown,
  methods: readonly string[],
): object | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const enumerable: string[] = [];
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") continue;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor === undefined || descriptor.enumerable !== true) continue;
      if (!isDataDescriptor(descriptor) || typeof descriptor.value !== "function") return undefined;
      enumerable.push(key);
    }
    if (enumerable.length !== methods.length) return undefined;
    for (const method of methods) {
      if (!enumerable.includes(method)) return undefined;
    }
    return input;
  } catch {
    return undefined;
  }
}

function readHostCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    const code = descriptor?.value;
    return typeof code === "string" ? code : undefined;
  } catch {
    return undefined;
  }
}

function mapStoreThrow<T>(error: unknown): TaskBoardResultV1<T> {
  const code = readHostCode(error);
  if (code === "STORAGE_CORRUPT" || code === "STORAGE_UNAVAILABLE") {
    return fail(code);
  }
  return fail("STORAGE_UNAVAILABLE");
}

function mapClockThrow<T>(error: unknown): TaskBoardResultV1<T> {
  const code = readHostCode(error);
  if (code === "HOST_RESPONSE_INVALID" || code === "CLOCK_UNSAFE") return fail(code);
  return hostInvalid();
}

function captureAbortIntrinsics():
  | {
      readonly aborted: (this: AbortSignal) => boolean;
      readonly add: typeof EventTarget.prototype.addEventListener;
      readonly remove: typeof EventTarget.prototype.removeEventListener;
    }
  | undefined {
  try {
    const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    if (typeof aborted !== "function" || typeof add !== "function" || typeof remove !== "function") {
      return undefined;
    }
    return { aborted, add, remove };
  } catch {
    return undefined;
  }
}

const ABORT_INTRINSICS = captureAbortIntrinsics();

function isRealAbortSignal(candidate: unknown): candidate is AbortSignal {
  if (ABORT_INTRINSICS === undefined) return false;
  if (typeof candidate !== "object" || candidate === null) return false;
  try {
    Reflect.apply(ABORT_INTRINSICS.aborted, candidate, []);
    return true;
  } catch {
    return false;
  }
}

function signalAborted(signal: AbortSignal | undefined): boolean {
  if (signal === undefined || ABORT_INTRINSICS === undefined) return false;
  try {
    return Reflect.apply(ABORT_INTRINSICS.aborted, signal, []) === true;
  } catch {
    return false;
  }
}

function readKind(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function compareId(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortNodes(nodes: readonly StoredTaskNodeV1[]): StoredTaskNodeV1[] {
  return nodes.slice().sort((left, right) => compareId(left.ref.id, right.ref.id));
}

function sortDeps(deps: readonly StoredDependencyV1[]): StoredDependencyV1[] {
  return deps.slice().sort((left, right) => {
    const from = compareId(left.fromNodeId, right.fromNodeId);
    return from !== 0 ? from : compareId(left.toNodeId, right.toNodeId);
  });
}

function sortRefs<K extends string>(refs: readonly ExactRef<K>[]): Array<ExactRef<K>> {
  return refs.slice().sort((left, right) => compareId(left.id, right.id));
}

function cloneGoal(goal: GoalSpecV1): GoalSpecV1 {
  const copied: {
    outcome: string;
    constraints: readonly { readonly summary: string }[];
    verification: { readonly algorithm: "goal-v1" };
    budgetCeiling?: GoalSpecV1["budgetCeiling"];
  } = {
    outcome: goal.outcome,
    constraints: Object.freeze(goal.constraints.map((item) => Object.freeze({ summary: item.summary }))),
    verification: Object.freeze({ algorithm: "goal-v1" as const }),
  };
  if (goal.budgetCeiling !== undefined) {
    const budget: {
      maxIterations: number;
      maxInputTokens: number;
      maxOutputTokens: number;
      maxCostMicrounits?: number;
      wallTimeMs: number;
    } = {
      maxIterations: goal.budgetCeiling.maxIterations,
      maxInputTokens: goal.budgetCeiling.maxInputTokens,
      maxOutputTokens: goal.budgetCeiling.maxOutputTokens,
      wallTimeMs: goal.budgetCeiling.wallTimeMs,
    };
    if (goal.budgetCeiling.maxCostMicrounits !== undefined) {
      budget.maxCostMicrounits = goal.budgetCeiling.maxCostMicrounits;
    }
    copied.budgetCeiling = Object.freeze(budget) as GoalSpecV1["budgetCeiling"];
  }
  return Object.freeze(copied) as GoalSpecV1;
}

function freezeNode(node: StoredTaskNodeV1): StoredTaskNodeV1 {
  const copied: {
    ref: ExactRef<"task-node">;
    clientNodeKey: string;
    kind: StoredTaskNodeV1["kind"];
    titleSummary: string;
    inputResourceRefs: readonly ExactRef<"result-resource">[];
    optional: boolean;
    assigneeRef?: ExactRef<"character">;
    state: NodeStateV1;
    attemptRef?: ExactRef<"attempt">;
    resultRefs: readonly ExactRef<"result-resource">[];
    errorRef?: ExactRef<"error-record">;
    reasonCode?: string;
    revision: number;
  } = {
    ref: freezeRef(node.ref),
    clientNodeKey: node.clientNodeKey,
    kind: node.kind,
    titleSummary: node.titleSummary,
    inputResourceRefs: Object.freeze(node.inputResourceRefs.map(freezeRef)),
    optional: node.optional,
    state: node.state,
    resultRefs: Object.freeze(node.resultRefs.map(freezeRef)),
    revision: node.revision,
  };
  if (node.assigneeRef !== undefined) copied.assigneeRef = freezeRef(node.assigneeRef);
  if (node.attemptRef !== undefined) copied.attemptRef = freezeRef(node.attemptRef);
  if (node.errorRef !== undefined) copied.errorRef = freezeRef(node.errorRef);
  if (node.reasonCode !== undefined) copied.reasonCode = node.reasonCode;
  return Object.freeze(copied) as StoredTaskNodeV1;
}

function toMutable(node: StoredTaskNodeV1): MutableNode {
  const working: MutableNode = {
    ref: freezeRef(node.ref),
    clientNodeKey: node.clientNodeKey,
    kind: node.kind,
    titleSummary: node.titleSummary,
    inputResourceRefs: Object.freeze(node.inputResourceRefs.map(freezeRef)),
    optional: node.optional,
    state: node.state,
    resultRefs: Object.freeze(node.resultRefs.map(freezeRef)),
    revision: node.revision,
    originalRevision: node.revision,
    changed: false,
    projectionChanged: false,
  };
  if (node.assigneeRef !== undefined) working.assigneeRef = freezeRef(node.assigneeRef);
  if (node.attemptRef !== undefined) working.attemptRef = freezeRef(node.attemptRef);
  if (node.errorRef !== undefined) working.errorRef = freezeRef(node.errorRef);
  if (node.reasonCode !== undefined) working.reasonCode = node.reasonCode;
  return working;
}

function fromMutable(node: MutableNode): StoredTaskNodeV1 {
  const copied: {
    ref: ExactRef<"task-node">;
    clientNodeKey: string;
    kind: StoredTaskNodeV1["kind"];
    titleSummary: string;
    inputResourceRefs: readonly ExactRef<"result-resource">[];
    optional: boolean;
    assigneeRef?: ExactRef<"character">;
    state: NodeStateV1;
    attemptRef?: ExactRef<"attempt">;
    resultRefs: readonly ExactRef<"result-resource">[];
    errorRef?: ExactRef<"error-record">;
    reasonCode?: string;
    revision: number;
  } = {
    ref: Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
    clientNodeKey: node.clientNodeKey,
    kind: node.kind,
    titleSummary: node.titleSummary,
    inputResourceRefs: node.inputResourceRefs,
    optional: node.optional,
    state: node.state,
    resultRefs: node.resultRefs,
    revision: node.revision,
  };
  if (node.assigneeRef !== undefined) copied.assigneeRef = node.assigneeRef;
  if (node.attemptRef !== undefined) copied.attemptRef = node.attemptRef;
  if (node.errorRef !== undefined) copied.errorRef = node.errorRef;
  if (node.reasonCode !== undefined) copied.reasonCode = node.reasonCode;
  return freezeNode(copied as StoredTaskNodeV1);
}

function isNotStarted(state: NodeStateV1): boolean {
  return state === "created" || state === "waiting-dependencies" || state === "ready" || state === "blocked";
}

function isInProgress(state: NodeStateV1): boolean {
  return state === "running" || state === "waiting-children" || state === "waiting-user";
}

function isTerminalNode(state: NodeStateV1): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}

function isTerminalBoard(state: BoardStateV1): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}

function applyStateFields(node: MutableNode, state: NodeStateV1, reason: string | undefined): void {
  node.state = state;
  if (isNotStarted(state)) {
    delete node.attemptRef;
    delete node.errorRef;
    delete node.reasonCode;
    node.resultRefs = Object.freeze([]);
    return;
  }
  if (isInProgress(state)) {
    delete node.errorRef;
    delete node.reasonCode;
    node.resultRefs = Object.freeze([]);
    return;
  }
  if (state === "succeeded") {
    delete node.errorRef;
    delete node.reasonCode;
    return;
  }
  if (state === "failed") {
    node.resultRefs = Object.freeze([]);
    if (reason === "upstream-failed") {
      node.reasonCode = "upstream-failed";
      delete node.errorRef;
      return;
    }
    delete node.reasonCode;
    return;
  }
  if (state === "cancelled") {
    delete node.attemptRef;
    delete node.errorRef;
    node.resultRefs = Object.freeze([]);
    if (reason === "upstream-cancelled") {
      node.reasonCode = "upstream-cancelled";
      return;
    }
    if (reason !== undefined) node.reasonCode = reason;
  }
}

function markChanged(node: MutableNode): void {
  node.changed = true;
  node.revision = node.originalRevision + 1;
}

function incomingCount(nodeId: string, deps: readonly StoredDependencyV1[]): number {
  let count = 0;
  for (const dep of deps) {
    if (dep.toNodeId === nodeId) count += 1;
  }
  return count;
}

function mapsFromNodes(
  nodes: readonly MutableNode[],
):
  | { readonly keyByRefId: Map<string, string>; readonly refIdByKey: Map<string, string> }
  | undefined {
  const keyByRefId = new Map<string, string>();
  const refIdByKey = new Map<string, string>();
  for (const node of nodes) {
    if (keyByRefId.has(node.ref.id) || refIdByKey.has(node.clientNodeKey)) return undefined;
    keyByRefId.set(node.ref.id, node.clientNodeKey);
    refIdByKey.set(node.clientNodeKey, node.ref.id);
  }
  if (keyByRefId.size !== refIdByKey.size) return undefined;
  return { keyByRefId, refIdByKey };
}

function reduceGraph(
  failurePolicy: StoredBoardSnapshotV1["failurePolicy"],
  nodes: MutableNode[],
  deps: readonly StoredDependencyV1[],
): TaskBoardResultV1<BoardDagBoardStateV1> {
  const maps = mapsFromNodes(nodes);
  if (maps === undefined) return fail("BOARD_SNAPSHOT_CORRUPT");
  const reducerNodes = nodes.map((node) =>
    Object.freeze({
      id: node.clientNodeKey,
      state: node.state,
      optional: node.optional,
    }),
  );
  const reducerDeps: Array<Readonly<{ from: string; to: string }>> = [];
  for (const dep of deps) {
    const from = maps.keyByRefId.get(dep.fromNodeId);
    const to = maps.keyByRefId.get(dep.toNodeId);
    if (from === undefined || to === undefined) return fail("BOARD_SNAPSHOT_CORRUPT");
    reducerDeps.push(Object.freeze({ from, to }));
  }
  const reduced = reduceBoardDagV1(
    Object.freeze({
      failurePolicy,
      nodes: Object.freeze(reducerNodes),
      dependencies: Object.freeze(reducerDeps),
    }),
  );
  if (reduced.status !== "ok") return fail(reduced.code);
  const byKey = new Map(nodes.map((node) => [node.clientNodeKey, node]));
  for (const output of reduced.value.nodes) {
    const node = byKey.get(output.id);
    if (node === undefined) return fail("BOARD_SNAPSHOT_CORRUPT");
    const previousState = node.state;
    const previousReason = node.reasonCode;
    const previousError = node.errorRef;
    const previousAttempt = node.attemptRef;
    const previousResults = node.resultRefs;
    applyStateFields(node, output.state, output.reason);
    if (
      node.state !== previousState ||
      node.reasonCode !== previousReason ||
      node.errorRef !== previousError ||
      node.attemptRef !== previousAttempt ||
      !sameRefList(node.resultRefs, previousResults)
    ) {
      markChanged(node);
    }
  }
  return ok(reduced.value.boardState);
}

function publicSnapshot(snapshot: StoredBoardSnapshotV1): TaskBoardSnapshotV1 {
  const value: {
    ref: ExactRef<"task-board">;
    runRef: ExactRef<"agent-run">;
    state: BoardStateV1;
    failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
    nodeRefs: readonly ExactRef<"task-node">[];
    currentPlanRef?: ExactRef<"plan-snapshot">;
    goal?: GoalSpecV1;
    revision: number;
  } = {
    ref: freezeRef(snapshot.ref),
    runRef: freezeRef(snapshot.runRef),
    state: snapshot.state,
    failurePolicy: snapshot.failurePolicy,
    nodeRefs: Object.freeze(snapshot.nodes.map((node) => freezeRef(node.ref))),
    revision: snapshot.revision,
  };
  if (snapshot.currentPlanRef !== undefined) value.currentPlanRef = freezeRef(snapshot.currentPlanRef);
  if (snapshot.goal !== undefined) value.goal = cloneGoal(snapshot.goal);
  return Object.freeze(value) as TaskBoardSnapshotV1;
}

function nodePageItem(
  node: StoredTaskNodeV1,
  boardRef: ExactRef<"task-board">,
  deps: readonly StoredDependencyV1[],
  byId: Map<string, StoredTaskNodeV1>,
): TaskNodeSnapshotV1 {
  const incoming = deps
    .filter((dep) => dep.toNodeId === node.ref.id)
    .map((dep) => byId.get(dep.fromNodeId)?.ref)
    .filter((ref): ref is ExactRef<"task-node"> => ref !== undefined);
  const value: {
    ref: ExactRef<"task-node">;
    boardRef: ExactRef<"task-board">;
    state: NodeStateV1;
    kind: StoredTaskNodeV1["kind"];
    dependencyRefs: readonly ExactRef<"task-node">[];
    assigneeRef?: ExactRef<"character">;
    attemptRef?: ExactRef<"attempt">;
    resultRefs: readonly ExactRef<"result-resource">[];
    safeSummary: string;
    revision: number;
  } = {
    ref: freezeRef(node.ref),
    boardRef: freezeRef(boardRef),
    state: node.state,
    kind: node.kind,
    dependencyRefs: Object.freeze(sortRefs(incoming)),
    resultRefs: Object.freeze(node.resultRefs.map(freezeRef)),
    safeSummary: node.titleSummary,
    revision: node.revision,
  };
  if (node.assigneeRef !== undefined) value.assigneeRef = freezeRef(node.assigneeRef);
  if (node.attemptRef !== undefined) value.attemptRef = freezeRef(node.attemptRef);
  return Object.freeze(value) as TaskNodeSnapshotV1;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlDecode(text: string): Uint8Array | undefined {
  if (text.includes("=") || /[^A-Za-z0-9_-]/.test(text)) return undefined;
  const padded = text.replaceAll("-", "+").replaceAll("_", "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  try {
    const binary = atob(padded + pad);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    if (base64UrlEncode(bytes) !== text) return undefined;
    return bytes;
  } catch {
    return undefined;
  }
}

function buildPageCursor(payload: unknown, digestHex: string): string | undefined {
  const encoded = encodeTaskBoardCanonicalV1(payload);
  if (encoded.status !== "valid") return undefined;
  return `bnp1.${base64UrlEncode(encoded.bytes)}.${digestHex}`;
}

export function createTaskBoardApplicationV1(
  input: unknown,
): TaskBoardResultV1<TaskBoardApplicationV1> {
  const root = readClosed(input, FACTORY_KEYS);
  if (!root || root.size !== FACTORY_KEYS.length) return hostInvalid();
  if (root.get("schemaVersion") !== 1) return hostInvalid();
  let owner: OwnerScope;
  try {
    const ownerRaw = root.get("runtimeOwner");
    const ownerClosed = readClosed(ownerRaw, Object.freeze(["appId", "ownerSubjectId"]));
    if (!ownerClosed || ownerClosed.size !== 2) return hostInvalid();
    owner = Object.freeze({
      appId: ownerClosed.get("appId"),
      ownerSubjectId: ownerClosed.get("ownerSubjectId"),
    }) as OwnerScope;
    deriveOwnerNamespaceDigest(owner);
  } catch {
    return hostInvalid();
  }
  const store = readPortMethods(root.get("store"), ["get", "list", "commit"]) as AtomicStorePort | undefined;
  const clock = readPortMethods(root.get("clock"), ["now"]) as ClockPort | undefined;
  const runRoots = readPortMethods(root.get("runRoots"), ["get"]) as RunRootReadPort | undefined;
  const boardEvents = readPortMethods(root.get("boardEvents"), ["append", "subscribe"]) as
    | BoardEventPort
    | undefined;
  if (!store || !clock || !runRoots || !boardEvents) return hostInvalid();
  const ownerDigest = deriveOwnerNamespaceDigest(owner);
  const storeGet = store.get;
  const storeCommit = store.commit;
  const clockNow = clock.now;
  const runGet = runRoots.get;
  const eventAppend = boardEvents.append;
  const eventSubscribe = boardEvents.subscribe;

  function digestId(tag: string, value: unknown, prefix: string): string {
    return `${prefix}${digestHexV1(sha256FramedCanonicalV1(tag, value))}`;
  }

  function mutationDigest(tag: string, value: unknown): DigestV1 {
    return sha256FramedCanonicalV1(tag, value);
  }

  async function loadRow(boardId: string): Promise<LoadedRow> {
    let stored: StoredEnvelope<TaskBoardEntryStoreValueV1> | null;
    try {
      stored = (await Reflect.apply(storeGet, store, [
        Object.freeze({
          owner,
          kind: ENTRY_KIND,
          id: boardId,
          codec: TASK_BOARD_ENTRY_STORE_CODEC,
        }),
      ])) as StoredEnvelope<TaskBoardEntryStoreValueV1> | null;
    } catch (error) {
      return { status: "error", result: mapStoreThrow(error) };
    }
    if (stored === null) return { status: "missing" };
    const closed = readClosed(stored, ENVELOPE_KEYS);
    if (!closed || closed.size !== ENVELOPE_KEYS.length) {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    const ref = readExactRef(closed.get("ref"), ENTRY_KIND);
    if (!ref || ref.id !== boardId) {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    if (closed.get("ownerDigest") !== ownerDigest) {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    if (closed.get("codecVersion") !== 1) {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    const value = closed.get("value");
    let encoded: Uint8Array;
    try {
      encoded = TASK_BOARD_ENTRY_STORE_CODEC.encode(value as TaskBoardEntryStoreValueV1);
    } catch {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    if (closed.get("valueDigest") !== sha256Digest(encoded)) {
      return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
    }
    if (isLegacyGoalEnvelopeV1(value) && !isBoardSnapshotEnvelopeV1(value)) {
      return {
        status: "legacy",
        physicalRevision: ref.revision,
        envelope: value,
        stored: stored,
      };
    }
    if (isBoardSnapshotEnvelopeV1(value) && !isLegacyGoalEnvelopeV1(value)) {
      return {
        status: "snapshot",
        physicalRevision: ref.revision,
        envelope: value,
        stored: stored,
      };
    }
    return { status: "error", result: fail("BOARD_SNAPSHOT_CORRUPT") };
  }

  async function readRun(
    runRef: ExactRef<"agent-run">,
    mode: "create" | "adopt",
  ): Promise<TaskBoardResultV1<RunRootReadValueV1>> {
    let resolved: unknown;
    try {
      resolved = await Reflect.apply(runGet, runRoots, [
        Object.freeze({ schemaVersion: 1 as const, runRef: freezeRef(runRef) }),
      ]);
    } catch {
      return fail(mode === "create" ? "STORAGE_UNAVAILABLE" : "BOARD_MIGRATION_REQUIRED");
    }
    const closed = readClosed(resolved, Object.freeze(["status", "value", "code"]));
    if (!closed) return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
    if (closed.get("status") === "error") {
      if (closed.has("value") || !closed.has("code") || closed.size !== 2) {
        return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
      }
      const code = closed.get("code");
      if (typeof code !== "string" || !(RUN_ERRORS as readonly string[]).includes(code)) {
        return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
      }
      if (mode === "adopt") return fail("BOARD_MIGRATION_REQUIRED");
      return fail(code as TaskBoardErrorCodeV1);
    }
    if (closed.get("status") !== "ok" || !closed.has("value") || closed.has("code") || closed.size !== 2) {
      return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
    }
    const valueClosed = readClosed(closed.get("value"), RUN_OK_KEYS);
    if (!valueClosed || valueClosed.size !== RUN_OK_KEYS.length) {
      return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
    }
    if (valueClosed.get("schemaVersion") !== 1) {
      return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
    }
    const gotRun = readExactRef(valueClosed.get("runRef"), "agent-run");
    const sessionRef = readExactRef(valueClosed.get("sessionRef"), "session");
    const operationRef = readExactRef(valueClosed.get("operationRef"), "operation");
    const state = valueClosed.get("state");
    if (
      !gotRun ||
      !sessionRef ||
      !operationRef ||
      !refsEqual(gotRun, runRef) ||
      typeof state !== "string" ||
      !(RUN_STATES as readonly string[]).includes(state)
    ) {
      return fail(mode === "create" ? "HOST_RESPONSE_INVALID" : "BOARD_MIGRATION_REQUIRED");
    }
    return ok(
      Object.freeze({
        schemaVersion: 1 as const,
        runRef: freezeRef(gotRun),
        sessionRef: freezeRef(sessionRef),
        operationRef: freezeRef(operationRef),
        state: state as RunRootReadValueV1["state"],
      }),
    );
  }

  function boundedCursor(value: unknown): string | undefined {
    return isBoundedOpaque(value, 1, OPAQUE_CURSOR_MAX) ? value : undefined;
  }

  function validateAppendReceipt(
    receipt: unknown,
    intent: BoardEventIntentV1,
  ): VerifiedBoardEventAppendReceiptV1 | undefined {
    const closed = readClosed(receipt, Object.freeze(["schemaVersion", "streamRef", "eventId", "eventCursor"]));
    if (!closed || closed.size !== 4) return undefined;
    if (closed.get("schemaVersion") !== 1) return undefined;
    const streamRef = readExactRef(closed.get("streamRef"), "event-stream");
    const eventId = closed.get("eventId");
    const eventCursor = boundedCursor(closed.get("eventCursor"));
    if (!streamRef || typeof eventId !== "string" || eventCursor === undefined) return undefined;
    if (!refsEqual(streamRef, intent.streamRef) || eventId !== intent.eventId) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      streamRef: freezeRef(streamRef),
      eventId,
      eventCursor,
    });
  }

  async function drainIntent(
    intent: BoardEventIntentV1,
  ): Promise<TaskBoardResultV1<VerifiedBoardEventAppendReceiptV1>> {
    let resolved: unknown;
    try {
      resolved = await Reflect.apply(eventAppend, boardEvents, [
        Object.freeze({ schemaVersion: 1 as const, intent }),
      ]);
    } catch {
      return fail("RECONCILIATION_REQUIRED");
    }
    const closed = readClosed(resolved, Object.freeze(["status", "value", "code"]));
    if (!closed) return fail("RECONCILIATION_REQUIRED");
    if (closed.get("status") === "error") {
      return fail("RECONCILIATION_REQUIRED");
    }
    if (closed.get("status") !== "ok") return fail("RECONCILIATION_REQUIRED");
    const receipt = validateAppendReceipt(closed.get("value"), intent);
    if (receipt === undefined) return fail("RECONCILIATION_REQUIRED");
    return ok(receipt);
  }

  function validateCommitReceipt(
    receipt: unknown,
    expected: {
      readonly boardId: string;
      readonly expectedRevision: number;
      readonly fingerprint: DigestV1;
      readonly valueDigest: DigestV1;
    },
  ): boolean {
    const closed = readClosed(receipt, Object.freeze([
      "ref",
      "previousRevision",
      "revision",
      "inputFingerprint",
      "valueDigest",
      "leaseFence",
    ]));
    if (!closed) return false;
    if (closed.has("leaseFence") && closed.get("leaseFence") !== undefined) return false;
    const ref = readExactRef(closed.get("ref"), ENTRY_KIND);
    if (!ref || ref.id !== expected.boardId) return false;
    if (closed.get("previousRevision") !== expected.expectedRevision) return false;
    if (closed.get("revision") !== expected.expectedRevision + 1) return false;
    if (closed.get("inputFingerprint") !== expected.fingerprint) return false;
    if (closed.get("valueDigest") !== expected.valueDigest) return false;
    return true;
  }

  function mutationReceipt(
    fact: BoardMutationFactV1,
    eventCursor: string,
  ): BoardMutationReceiptV1 {
    return Object.freeze({
      ref: freezeRef(fact.receiptRef),
      boardRef: freezeRef(fact.boardRef),
      boardRevision: fact.boardRef.revision,
      changedNodeRefs: Object.freeze(fact.changedNodeRefs.map(freezeRef)),
      eventCursor,
    });
  }

  async function replayFact(
    envelope: BoardSnapshotEnvelopeV1,
  ): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const drained = await drainIntent(envelope.lastMutation.eventIntent);
    if (drained.status !== "ok") return drained;
    return ok(mutationReceipt(envelope.lastMutation, drained.value.eventCursor));
  }

  function capacityCommand(prepared: unknown): TaskBoardResultV1<true> {
    const encoded = encodeTaskBoardCanonicalV1(prepared);
    if (encoded.status !== "valid") return fail("BOARD_LIMIT_EXCEEDED");
    return ok(true);
  }

  function buildFact(input: {
    readonly snapshot: StoredBoardSnapshotV1;
    readonly idempotencyKey: string;
    readonly mutationKind: BoardMutationKindV1;
    readonly mutationId: DigestV1;
    readonly mutationFingerprint: DigestV1;
    readonly acceptedAt: { readonly wallTimeMs: number; readonly monotonicMs: number; readonly clockFingerprint: string };
    readonly changedNodeRefs: readonly ExactRef<"task-node">[];
  }): BoardMutationFactV1 {
    const hex = digestHexV1(input.mutationId);
    const payload = Object.freeze({
      schemaVersion: 1 as const,
      kind: "taskboard.board_mutation" as const,
      boardRef: freezeRef(input.snapshot.ref),
      mutationKind: input.mutationKind,
      changedNodeRefs: Object.freeze(input.changedNodeRefs.map(freezeRef)),
    });
    const intent: BoardEventIntentV1 = Object.freeze({
      schemaVersion: 1 as const,
      eventId: `evt_board_${hex}`,
      streamRef: Object.freeze({
        kind: "event-stream" as const,
        id: input.snapshot.sessionRef.id,
        revision: 1,
      }),
      occurredAtMs: input.acceptedAt.wallTimeMs,
      kind: "taskboard.board_mutation" as const,
      payloadSchemaVersion: 1 as const,
      safePayload: payload,
      source: Object.freeze({
        kind: "board-mutation-fact" as const,
        ref: freezeRef(input.snapshot.ref),
        mutationId: input.mutationId,
        mutationFingerprint: input.mutationFingerprint,
      }),
    });
    return Object.freeze({
      schemaVersion: 1 as const,
      idempotencyKey: input.idempotencyKey,
      mutationKind: input.mutationKind,
      mutationId: input.mutationId,
      mutationFingerprint: input.mutationFingerprint,
      acceptedAt: Object.freeze({
        wallTimeMs: input.acceptedAt.wallTimeMs,
        monotonicMs: input.acceptedAt.monotonicMs,
        clockFingerprint: input.acceptedAt.clockFingerprint,
      }),
      boardRef: freezeRef(input.snapshot.ref),
      changedNodeRefs: Object.freeze(input.changedNodeRefs.map(freezeRef)),
      receiptRef: Object.freeze({
        kind: "board-mutation-receipt" as const,
        id: `bmr_${hex}`,
        revision: 1,
      }),
      eventIntent: intent,
    });
  }

  function freezeSnapshot(snapshot: {
    readonly schemaVersion: 1;
    readonly ref: ExactRef<"task-board">;
    readonly runRef: ExactRef<"agent-run">;
    readonly sessionRef: ExactRef<"session">;
    readonly state: BoardStateV1;
    readonly failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
    readonly titleSummary?: string | undefined;
    readonly nodes: readonly StoredTaskNodeV1[];
    readonly dependencies: readonly StoredDependencyV1[];
    readonly currentPlanRef?: ExactRef<"plan-snapshot"> | undefined;
    readonly goal?: GoalSpecV1 | undefined;
    readonly revision: number;
  }): StoredBoardSnapshotV1 {
    const copied: {
      schemaVersion: 1;
      ref: ExactRef<"task-board">;
      runRef: ExactRef<"agent-run">;
      sessionRef: ExactRef<"session">;
      state: BoardStateV1;
      failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
      titleSummary?: string;
      nodes: readonly StoredTaskNodeV1[];
      dependencies: readonly StoredDependencyV1[];
      currentPlanRef?: ExactRef<"plan-snapshot">;
      goal?: GoalSpecV1;
      revision: number;
    } = {
      schemaVersion: 1,
      ref: freezeRef(snapshot.ref),
      runRef: freezeRef(snapshot.runRef),
      sessionRef: freezeRef(snapshot.sessionRef),
      state: snapshot.state,
      failurePolicy: snapshot.failurePolicy,
      nodes: Object.freeze(sortNodes(snapshot.nodes.map(freezeNode))),
      dependencies: Object.freeze(sortDeps(snapshot.dependencies.map((dep) => Object.freeze({
        fromNodeId: dep.fromNodeId,
        toNodeId: dep.toNodeId,
      })))),
      revision: snapshot.revision,
    };
    if (snapshot.titleSummary !== undefined) copied.titleSummary = snapshot.titleSummary;
    if (snapshot.currentPlanRef !== undefined) copied.currentPlanRef = freezeRef(snapshot.currentPlanRef);
    if (snapshot.goal !== undefined) copied.goal = cloneGoal(snapshot.goal);
    return Object.freeze(copied) as StoredBoardSnapshotV1;
  }

  function envelopeOf(
    snapshot: StoredBoardSnapshotV1,
    lastMutation: BoardMutationFactV1,
  ): BoardSnapshotEnvelopeV1 {
    return Object.freeze({
      schemaVersion: 1 as const,
      recordType: "board-snapshot" as const,
      snapshot: freezeSnapshot(snapshot),
      lastMutation,
    });
  }

  function preflightEnvelope(
    snapshot: StoredBoardSnapshotV1,
    lastMutation: BoardMutationFactV1,
  ): TaskBoardResultV1<true> {
    if (snapshot.nodes.length > TASK_BOARD_AGGREGATE_NODE_LIMIT_V1) return fail("BOARD_LIMIT_EXCEEDED");
    if (snapshot.dependencies.length > TASK_BOARD_AGGREGATE_DEPENDENCY_LIMIT_V1) {
      return fail("BOARD_LIMIT_EXCEEDED");
    }
    if (lastMutation.changedNodeRefs.length > TASK_BOARD_AGGREGATE_NODE_LIMIT_V1) {
      return fail("BOARD_LIMIT_EXCEEDED");
    }
    const validated = TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1.validate(lastMutation.eventIntent.safePayload);
    if (!validated.ok) return fail(validated.code);
    const worst = buildFact({
      snapshot,
      idempotencyKey: lastMutation.idempotencyKey,
      mutationKind: lastMutation.mutationKind,
      mutationId: lastMutation.mutationId,
      mutationFingerprint: lastMutation.mutationFingerprint,
      acceptedAt: {
        wallTimeMs: WORST_CLOCK_TIME,
        monotonicMs: WORST_CLOCK_TIME,
        clockFingerprint: WORST_CLOCK_FINGERPRINT,
      },
      changedNodeRefs: lastMutation.changedNodeRefs,
    });
    let encoded: Uint8Array;
    try {
      encoded = TASK_BOARD_ENTRY_STORE_CODEC.encode(envelopeOf(snapshot, worst));
    } catch {
      return fail("BOARD_LIMIT_EXCEEDED");
    }
    if (encoded.byteLength > TASK_BOARD_COMBINED_WIRE_CAP_V1) return fail("BOARD_LIMIT_EXCEEDED");
    return ok(true);
  }

  async function commitEnvelope(input: {
    readonly boardId: string;
    readonly physicalRevision: number;
    readonly envelope: BoardSnapshotEnvelopeV1;
    readonly previousAcceptedAt?: BoardMutationFactV1["acceptedAt"];
  }): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const preflight = preflightEnvelope(input.envelope.snapshot, input.envelope.lastMutation);
    if (preflight.status !== "ok") return preflight;
    let reading;
    try {
      reading = validateClockReading(Reflect.apply(clockNow, clock, []));
    } catch (error) {
      return mapClockThrow(error);
    }
    if (input.previousAcceptedAt !== undefined) {
      try {
        reading = assertClockContinuity(
          Object.freeze({ previous: input.previousAcceptedAt, current: reading }),
        );
      } catch (error) {
        return mapClockThrow(error);
      }
    }
    const fact = buildFact({
      snapshot: input.envelope.snapshot,
      idempotencyKey: input.envelope.lastMutation.idempotencyKey,
      mutationKind: input.envelope.lastMutation.mutationKind,
      mutationId: input.envelope.lastMutation.mutationId,
      mutationFingerprint: input.envelope.lastMutation.mutationFingerprint,
      acceptedAt: reading,
      changedNodeRefs: input.envelope.lastMutation.changedNodeRefs,
    });
    const after = envelopeOf(input.envelope.snapshot, fact);
    let encoded: Uint8Array;
    try {
      encoded = TASK_BOARD_ENTRY_STORE_CODEC.encode(after);
    } catch {
      return fail("BOARD_LIMIT_EXCEEDED");
    }
    if (encoded.byteLength > TASK_BOARD_COMBINED_WIRE_CAP_V1) return fail("BOARD_LIMIT_EXCEEDED");
    const core = Object.freeze({
      owner,
      kind: ENTRY_KIND,
      id: input.boardId,
      expectedRevision: input.physicalRevision,
      value: after,
      codec: TASK_BOARD_ENTRY_STORE_CODEC,
    });
    const fingerprint = computeAtomicCommitFingerprint(core);
    const valueDigest = sha256Digest(encoded);
    let receipt: StoreCommitReceipt;
    try {
      receipt = (await Reflect.apply(storeCommit, store, [
        Object.freeze({
          ...core,
          idempotencyKey: fact.mutationId,
          inputFingerprint: fingerprint,
        }),
      ])) as StoreCommitReceipt;
    } catch (error) {
      const reread = await loadRow(input.boardId);
      if (reread.status === "snapshot") {
        const last = reread.envelope.lastMutation;
        if (
          last.mutationId === fact.mutationId &&
          last.mutationFingerprint === fact.mutationFingerprint &&
          last.mutationKind === fact.mutationKind
        ) {
          return replayFact(reread.envelope);
        }
        return fail("BOARD_REVISION_CONFLICT", { currentRevision: reread.envelope.snapshot.revision });
      }
      if (reread.status === "legacy" || reread.status === "missing") {
        return fail("RECONCILIATION_REQUIRED");
      }
      if (reread.status === "error") {
        const code = readHostCode(error);
        if (reread.result.status === "error" && reread.result.code === "BOARD_SNAPSHOT_CORRUPT") {
          return fail("RECONCILIATION_REQUIRED");
        }
        if (code === "REVISION_CONFLICT") {
          return fail("BOARD_REVISION_CONFLICT", { currentRevision: input.physicalRevision });
        }
        if (code === "IDEMPOTENCY_CONFLICT") return fail("IDEMPOTENCY_CONFLICT");
        if (code === "STORAGE_CORRUPT" || code === "STORAGE_UNAVAILABLE") return fail(code);
        return mapStoreThrow(error);
      }
      return fail("RECONCILIATION_REQUIRED");
    }
    if (
      !validateCommitReceipt(receipt, {
        boardId: input.boardId,
        expectedRevision: input.physicalRevision,
        fingerprint,
        valueDigest,
      })
    ) {
      const reread = await loadRow(input.boardId);
      if (reread.status === "snapshot") {
        const last = reread.envelope.lastMutation;
        if (
          last.mutationId === fact.mutationId &&
          last.mutationFingerprint === fact.mutationFingerprint &&
          last.mutationKind === fact.mutationKind
        ) {
          return replayFact(reread.envelope);
        }
        return fail("BOARD_REVISION_CONFLICT", { currentRevision: reread.envelope.snapshot.revision });
      }
      return fail("RECONCILIATION_REQUIRED");
    }
    const drained = await drainIntent(fact.eventIntent);
    if (drained.status !== "ok") return fail("RECONCILIATION_REQUIRED");
    return ok(mutationReceipt(fact, drained.value.eventCursor));
  }

  function sameMutation(
    last: BoardMutationFactV1,
    idempotencyKey: string,
    mutationId: DigestV1,
    mutationFingerprint: DigestV1,
    mutationKind: BoardMutationKindV1,
  ): "replay" | "conflict" | "other" {
    if (last.idempotencyKey !== idempotencyKey) return "other";
    if (
      last.mutationId === mutationId &&
      last.mutationFingerprint === mutationFingerprint &&
      last.mutationKind === mutationKind
    ) {
      return "replay";
    }
    return "conflict";
  }

  async function createBoard(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const prepared = prepareBoardCreateV1(input);
    if (prepared.status !== "ok") return fail(prepared.code);
    const cap = capacityCommand(prepared.value);
    if (cap.status !== "ok") return cap;
    const boardId = digestId(
      BOARD_ID_TAG,
      Object.freeze({
        schemaVersion: 1,
        ownerNamespaceDigest: ownerDigest,
        runRef: prepared.value.runRef,
        idempotencyKey: prepared.value.idempotencyKey,
      }),
      "board_",
    );
    const mutationId = mutationDigest(
      MUTATION_ID_TAG,
      Object.freeze({
        schemaVersion: 1,
        ownerNamespaceDigest: ownerDigest,
        boardId,
        idempotencyKey: prepared.value.idempotencyKey,
      }),
    );
    const mutationFingerprint = mutationDigest(
      MUTATION_FP_TAG,
      Object.freeze({
        schemaVersion: 1,
        ownerNamespaceDigest: ownerDigest,
        boardId,
        mutationKind: "create",
        preparedCommand: prepared.value,
      }),
    );
    const loaded = await loadRow(boardId);
    if (loaded.status === "error") return loaded.result;
    if (loaded.status === "snapshot") {
      const match = sameMutation(
        loaded.envelope.lastMutation,
        prepared.value.idempotencyKey,
        mutationId,
        mutationFingerprint,
        "create",
      );
      if (match === "replay") return replayFact(loaded.envelope);
      if (match === "conflict") return fail("IDEMPOTENCY_CONFLICT");
      return fail("BOARD_REVISION_CONFLICT", { currentRevision: loaded.envelope.snapshot.revision });
    }
    if (loaded.status === "legacy") {
      const run = await readRun(prepared.value.runRef, "adopt");
      if (run.status !== "ok") return run;
      if (
        loaded.envelope.boardRef.id !== boardId ||
        loaded.envelope.persistIntent.boardRef.id !== boardId
      ) {
        return fail("BOARD_MIGRATION_REQUIRED");
      }
      const snapshotBase: {
        schemaVersion: 1;
        ref: ExactRef<"task-board">;
        runRef: ExactRef<"agent-run">;
        sessionRef: ExactRef<"session">;
        state: BoardStateV1;
        failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
        titleSummary?: string;
        nodes: readonly StoredTaskNodeV1[];
        dependencies: readonly StoredDependencyV1[];
        goal?: GoalSpecV1;
        revision: number;
      } = {
        schemaVersion: 1,
        ref: Object.freeze({ kind: "task-board" as const, id: boardId, revision: 1 }),
        runRef: freezeRef(prepared.value.runRef),
        sessionRef: freezeRef(run.value.sessionRef),
        state: "created",
        failurePolicy: prepared.value.failurePolicy,
        nodes: Object.freeze([]),
        dependencies: Object.freeze([]),
        revision: 1,
      };
      if (prepared.value.titleSummary !== undefined) snapshotBase.titleSummary = prepared.value.titleSummary;
      if (loaded.envelope.persistIntent.goal !== undefined) {
        snapshotBase.goal = cloneGoal(loaded.envelope.persistIntent.goal);
      }
      const snapshot = freezeSnapshot(Object.freeze(snapshotBase) as StoredBoardSnapshotV1);
      const fact = buildFact({
        snapshot,
        idempotencyKey: prepared.value.idempotencyKey,
        mutationKind: "create",
        mutationId,
        mutationFingerprint,
        acceptedAt: { wallTimeMs: 0, monotonicMs: 0, clockFingerprint: "A" },
        changedNodeRefs: Object.freeze([]),
      });
      return commitEnvelope({
        boardId,
        physicalRevision: loaded.physicalRevision,
        envelope: envelopeOf(snapshot, fact),
      });
    }
    const run = await readRun(prepared.value.runRef, "create");
    if (run.status !== "ok") return run;
    const snapshotBase: {
      schemaVersion: 1;
      ref: ExactRef<"task-board">;
      runRef: ExactRef<"agent-run">;
      sessionRef: ExactRef<"session">;
      state: BoardStateV1;
      failurePolicy: StoredBoardSnapshotV1["failurePolicy"];
      titleSummary?: string;
      nodes: readonly StoredTaskNodeV1[];
      dependencies: readonly StoredDependencyV1[];
      revision: number;
    } = {
      schemaVersion: 1,
      ref: Object.freeze({ kind: "task-board" as const, id: boardId, revision: 1 }),
      runRef: freezeRef(prepared.value.runRef),
      sessionRef: freezeRef(run.value.sessionRef),
      state: "created",
      failurePolicy: prepared.value.failurePolicy,
      nodes: Object.freeze([]),
      dependencies: Object.freeze([]),
      revision: 1,
    };
    if (prepared.value.titleSummary !== undefined) snapshotBase.titleSummary = prepared.value.titleSummary;
    const snapshot = freezeSnapshot(Object.freeze(snapshotBase) as StoredBoardSnapshotV1);
    const fact = buildFact({
      snapshot,
      idempotencyKey: prepared.value.idempotencyKey,
      mutationKind: "create",
      mutationId,
      mutationFingerprint,
      acceptedAt: { wallTimeMs: 0, monotonicMs: 0, clockFingerprint: "A" },
      changedNodeRefs: Object.freeze([]),
    });
    return commitEnvelope({
      boardId,
      physicalRevision: 0,
      envelope: envelopeOf(snapshot, fact),
    });
  }

  async function prepareMutationRow(
    boardRef: ExactRef<"task-board">,
    idempotencyKey: string,
    mutationKind: BoardMutationKindV1,
    mutationId: DigestV1,
    mutationFingerprint: DigestV1,
  ): Promise<
    | { readonly status: "ready"; readonly loaded: Extract<LoadedRow, { status: "snapshot" }> }
    | { readonly status: "done"; readonly result: TaskBoardResultV1<BoardMutationReceiptV1> }
  > {
    const loaded = await loadRow(boardRef.id);
    if (loaded.status === "error") return { status: "done", result: loaded.result };
    if (loaded.status === "missing") {
      return { status: "done", result: fail("BOARD_NOT_FOUND") };
    }
    if (loaded.status === "legacy") {
      return { status: "done", result: fail("BOARD_MIGRATION_REQUIRED") };
    }
    const match = sameMutation(
      loaded.envelope.lastMutation,
      idempotencyKey,
      mutationId,
      mutationFingerprint,
      mutationKind,
    );
    if (match === "replay") {
      return { status: "done", result: await replayFact(loaded.envelope) };
    }
    if (match === "conflict") {
      return { status: "done", result: fail("IDEMPOTENCY_CONFLICT") };
    }
    const drained = await drainIntent(loaded.envelope.lastMutation.eventIntent);
    if (drained.status !== "ok") return { status: "done", result: drained };
    if (isTerminalBoard(loaded.envelope.snapshot.state)) {
      return { status: "done", result: fail("NODE_TRANSITION_INVALID") };
    }
    if (boardRef.revision !== loaded.envelope.snapshot.revision) {
      return {
        status: "done",
        result: fail("BOARD_REVISION_CONFLICT", { currentRevision: loaded.envelope.snapshot.revision }),
      };
    }
    return { status: "ready", loaded };
  }

  async function finishMutation(input: {
    readonly loaded: Extract<LoadedRow, { status: "snapshot" }>;
    readonly snapshot: StoredBoardSnapshotV1;
    readonly idempotencyKey: string;
    readonly mutationKind: BoardMutationKindV1;
    readonly mutationId: DigestV1;
    readonly mutationFingerprint: DigestV1;
    readonly preparedCommand: unknown;
    readonly changedNodeRefs: readonly ExactRef<"task-node">[];
  }): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const cap = capacityCommand(input.preparedCommand);
    if (cap.status !== "ok") return cap;
    const fact = buildFact({
      snapshot: input.snapshot,
      idempotencyKey: input.idempotencyKey,
      mutationKind: input.mutationKind,
      mutationId: input.mutationId,
      mutationFingerprint: input.mutationFingerprint,
      acceptedAt: { wallTimeMs: 0, monotonicMs: 0, clockFingerprint: "A" },
      changedNodeRefs: input.changedNodeRefs,
    });
    return commitEnvelope({
      boardId: input.loaded.envelope.snapshot.ref.id,
      physicalRevision: input.loaded.physicalRevision,
      envelope: envelopeOf(input.snapshot, fact),
      previousAcceptedAt: input.loaded.envelope.lastMutation.acceptedAt,
    });
  }

  async function mutateBoard(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const kind = readKind(input);
    if (kind === "add-nodes") {
      const prepared = prepareBoardAddNodesV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      const mutationId = mutationDigest(
        MUTATION_ID_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          idempotencyKey: prepared.value.idempotencyKey,
        }),
      );
      const mutationFingerprint = mutationDigest(
        MUTATION_FP_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          mutationKind: "add-nodes",
          preparedCommand: prepared.value,
        }),
      );
      const ready = await prepareMutationRow(
        prepared.value.boardRef,
        prepared.value.idempotencyKey,
        "add-nodes",
        mutationId,
        mutationFingerprint,
      );
      if (ready.status === "done") return ready.result;
      const snapshot = ready.loaded.envelope.snapshot;
      const working = snapshot.nodes.map(toMutable);
      const maps = mapsFromNodes(working);
      if (maps === undefined) return fail("BOARD_SNAPSHOT_CORRUPT");
      const newDeps: StoredDependencyV1[] = snapshot.dependencies.map((dep) =>
        Object.freeze({ fromNodeId: dep.fromNodeId, toNodeId: dep.toNodeId }),
      );
      for (const draft of prepared.value.nodes) {
        if (maps.refIdByKey.has(draft.clientNodeKey)) return fail("DEPENDENCY_INVALID");
        const nodeId = digestId(
          NODE_ID_TAG,
          Object.freeze({
            schemaVersion: 1,
            ownerNamespaceDigest: ownerDigest,
            boardId: snapshot.ref.id,
            clientNodeKey: draft.clientNodeKey,
          }),
          "node_",
        );
        if (maps.keyByRefId.has(nodeId)) return fail("DEPENDENCY_INVALID");
        const incoming = prepared.value.dependencies.some((dep) => dep.toClientNodeKey === draft.clientNodeKey);
        const created: MutableNode = {
          ref: Object.freeze({ kind: "task-node" as const, id: nodeId, revision: 1 }),
          clientNodeKey: draft.clientNodeKey,
          kind: draft.kind,
          titleSummary: draft.titleSummary,
          inputResourceRefs: draft.inputResourceRefs,
          optional: draft.optional,
          state: incoming ? "waiting-dependencies" : "ready",
          resultRefs: Object.freeze([]),
          revision: 1,
          originalRevision: 0,
          changed: true,
          projectionChanged: true,
        };
        if (draft.assigneeRef !== undefined) created.assigneeRef = draft.assigneeRef;
        working.push(created);
        maps.keyByRefId.set(nodeId, draft.clientNodeKey);
        maps.refIdByKey.set(draft.clientNodeKey, nodeId);
      }
      for (const dep of prepared.value.dependencies) {
        const from = maps.refIdByKey.get(dep.fromClientNodeKey);
        const to = maps.refIdByKey.get(dep.toClientNodeKey);
        if (from === undefined || to === undefined) return fail("DEPENDENCY_INVALID");
        newDeps.push(Object.freeze({ fromNodeId: from, toNodeId: to }));
      }
      if (working.length > TASK_BOARD_AGGREGATE_NODE_LIMIT_V1) return fail("BOARD_LIMIT_EXCEEDED");
      if (newDeps.length > TASK_BOARD_AGGREGATE_DEPENDENCY_LIMIT_V1) return fail("BOARD_LIMIT_EXCEEDED");
      const reduced = reduceGraph(snapshot.failurePolicy, working, newDeps);
      if (reduced.status !== "ok") return reduced;
      let boardState = reduced.value;
      if (snapshot.goal !== undefined && boardState === "succeeded") boardState = "waiting";
      const storedNodes = working.map(fromMutable);
      const changed = sortRefs(
        working.filter((node) => node.changed || node.projectionChanged).map((node) =>
          Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
        ),
      );
      const next: StoredBoardSnapshotV1 = freezeSnapshot({
        ...snapshot,
        ref: Object.freeze({ kind: "task-board" as const, id: snapshot.ref.id, revision: snapshot.revision + 1 }),
        state: boardState,
        nodes: storedNodes,
        dependencies: newDeps,
        revision: snapshot.revision + 1,
        goal: snapshot.goal,
        currentPlanRef: snapshot.currentPlanRef,
        titleSummary: snapshot.titleSummary,
      });
      return finishMutation({
        loaded: ready.loaded,
        snapshot: next,
        idempotencyKey: prepared.value.idempotencyKey,
        mutationKind: "add-nodes",
        mutationId,
        mutationFingerprint,
        preparedCommand: prepared.value,
        changedNodeRefs: changed,
      });
    }
    if (kind === "replace-dependencies") {
      const prepared = prepareBoardReplaceDependenciesV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      const mutationId = mutationDigest(
        MUTATION_ID_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          idempotencyKey: prepared.value.idempotencyKey,
        }),
      );
      const mutationFingerprint = mutationDigest(
        MUTATION_FP_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          mutationKind: "replace-dependencies",
          preparedCommand: prepared.value,
        }),
      );
      const ready = await prepareMutationRow(
        prepared.value.boardRef,
        prepared.value.idempotencyKey,
        "replace-dependencies",
        mutationId,
        mutationFingerprint,
      );
      if (ready.status === "done") return ready.result;
      const snapshot = ready.loaded.envelope.snapshot;
      const working = snapshot.nodes.map(toMutable);
      const target = working.find((node) => node.ref.id === prepared.value.nodeRef.id);
      if (target === undefined) return fail("BOARD_NOT_FOUND");
      if (prepared.value.nodeRef.revision !== target.revision) {
        return fail("BOARD_REVISION_CONFLICT", { currentRevision: snapshot.revision });
      }
      const existingIds = new Set(working.map((node) => node.ref.id));
      for (const ref of prepared.value.dependencyRefs) {
        if (!existingIds.has(ref.id)) return fail("DEPENDENCY_INVALID");
        if (ref.id === target.ref.id) return fail("DEPENDENCY_INVALID");
      }
      const kept = snapshot.dependencies.filter((dep) => dep.toNodeId !== target.ref.id);
      const added = prepared.value.dependencyRefs.map((ref) =>
        Object.freeze({ fromNodeId: ref.id, toNodeId: target.ref.id }),
      );
      const nextDeps = [...kept, ...added];
      if (nextDeps.length > TASK_BOARD_AGGREGATE_DEPENDENCY_LIMIT_V1) return fail("BOARD_LIMIT_EXCEEDED");
      target.projectionChanged = true;
      markChanged(target);
      for (const node of working) {
        if (!isNotStarted(node.state)) continue;
        const incoming = incomingCount(node.ref.id, nextDeps);
        const nextState: NodeStateV1 = incoming === 0 ? "ready" : "waiting-dependencies";
        if (node.state !== nextState) {
          node.state = nextState;
          markChanged(node);
        }
      }
      const reduced = reduceGraph(snapshot.failurePolicy, working, nextDeps);
      if (reduced.status !== "ok") return reduced;
      let boardState = reduced.value;
      if (snapshot.goal !== undefined && boardState === "succeeded") boardState = "waiting";
      const changed = sortRefs(
        working.filter((node) => node.changed || node.projectionChanged).map((node) =>
          Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
        ),
      );
      const next = freezeSnapshot({
        ...snapshot,
        ref: Object.freeze({ kind: "task-board" as const, id: snapshot.ref.id, revision: snapshot.revision + 1 }),
        state: boardState,
        nodes: working.map(fromMutable),
        dependencies: nextDeps,
        revision: snapshot.revision + 1,
      });
      return finishMutation({
        loaded: ready.loaded,
        snapshot: next,
        idempotencyKey: prepared.value.idempotencyKey,
        mutationKind: "replace-dependencies",
        mutationId,
        mutationFingerprint,
        preparedCommand: prepared.value,
        changedNodeRefs: changed,
      });
    }
    if (kind === "start-node") {
      const prepared = prepareBoardStartNodeV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      return mutateSingleNode({
        prepared: prepared.value,
        mutationKind: "start-node",
        edit(node) {
          if (node.state !== "ready") return fail("NODE_TRANSITION_INVALID");
          if (prepared.value.nodeRef.revision !== node.revision || prepared.value.expectedNodeRevision !== node.revision) {
            return fail("BOARD_REVISION_CONFLICT");
          }
          node.state = "running";
          node.attemptRef = freezeRef(prepared.value.attemptRef);
          delete node.errorRef;
          delete node.reasonCode;
          node.resultRefs = Object.freeze([]);
          markChanged(node);
          return ok(true);
        },
      });
    }
    if (kind === "complete-node") {
      const prepared = prepareBoardCompleteNodeV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      return mutateSingleNode({
        prepared: prepared.value,
        mutationKind: "complete-node",
        edit(node) {
          if (node.state !== "running") return fail("NODE_TRANSITION_INVALID");
          if (prepared.value.nodeRef.revision !== node.revision || prepared.value.expectedNodeRevision !== node.revision) {
            return fail("BOARD_REVISION_CONFLICT");
          }
          node.state = "succeeded";
          node.resultRefs = Object.freeze(prepared.value.resultRefs.map(freezeRef));
          delete node.errorRef;
          delete node.reasonCode;
          markChanged(node);
          return ok(true);
        },
      });
    }
    if (kind === "fail-node") {
      const prepared = prepareBoardFailNodeV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      return mutateSingleNode({
        prepared: prepared.value,
        mutationKind: "fail-node",
        edit(node) {
          if (node.state !== "running") return fail("NODE_TRANSITION_INVALID");
          if (prepared.value.nodeRef.revision !== node.revision || prepared.value.expectedNodeRevision !== node.revision) {
            return fail("BOARD_REVISION_CONFLICT");
          }
          node.state = "failed";
          node.errorRef = freezeRef(prepared.value.errorRef);
          delete node.reasonCode;
          node.resultRefs = Object.freeze([]);
          markChanged(node);
          return ok(true);
        },
      });
    }
    if (kind === "cancel-node") {
      const prepared = prepareBoardCancelNodeV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      return mutateSingleNode({
        prepared: prepared.value,
        mutationKind: "cancel-node",
        edit(node) {
          if (!isNotStarted(node.state)) return fail("NODE_TRANSITION_INVALID");
          if (prepared.value.nodeRef.revision !== node.revision || prepared.value.expectedNodeRevision !== node.revision) {
            return fail("BOARD_REVISION_CONFLICT");
          }
          node.state = "cancelled";
          node.reasonCode = prepared.value.reasonCode;
          delete node.attemptRef;
          delete node.errorRef;
          node.resultRefs = Object.freeze([]);
          markChanged(node);
          return ok(true);
        },
      });
    }
    if (kind === "cancel-board") {
      const prepared = prepareBoardCancelBoardV1(input);
      if (prepared.status !== "ok") return fail(prepared.code);
      const mutationId = mutationDigest(
        MUTATION_ID_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          idempotencyKey: prepared.value.idempotencyKey,
        }),
      );
      const mutationFingerprint = mutationDigest(
        MUTATION_FP_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: prepared.value.boardRef.id,
          mutationKind: "cancel-board",
          preparedCommand: prepared.value,
        }),
      );
      const ready = await prepareMutationRow(
        prepared.value.boardRef,
        prepared.value.idempotencyKey,
        "cancel-board",
        mutationId,
        mutationFingerprint,
      );
      if (ready.status === "done") return ready.result;
      const snapshot = ready.loaded.envelope.snapshot;
      const working = snapshot.nodes.map(toMutable);
      if (working.some((node) => isInProgress(node.state))) return fail("NODE_TRANSITION_INVALID");
      for (const node of working) {
        if (isTerminalNode(node.state)) continue;
        node.state = "cancelled";
        node.reasonCode = prepared.value.reasonCode;
        delete node.attemptRef;
        delete node.errorRef;
        node.resultRefs = Object.freeze([]);
        markChanged(node);
      }
      const reduced = reduceGraph(snapshot.failurePolicy, working, snapshot.dependencies);
      if (reduced.status !== "ok") return reduced;
      let boardState = reduced.value;
      if (snapshot.goal !== undefined && boardState === "succeeded") boardState = "waiting";
      const changed = sortRefs(
        working.filter((node) => node.changed || node.projectionChanged).map((node) =>
          Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
        ),
      );
      const next = freezeSnapshot({
        ...snapshot,
        ref: Object.freeze({ kind: "task-board" as const, id: snapshot.ref.id, revision: snapshot.revision + 1 }),
        state: boardState,
        nodes: working.map(fromMutable),
        revision: snapshot.revision + 1,
      });
      return finishMutation({
        loaded: ready.loaded,
        snapshot: next,
        idempotencyKey: prepared.value.idempotencyKey,
        mutationKind: "cancel-board",
        mutationId,
        mutationFingerprint,
        preparedCommand: prepared.value,
        changedNodeRefs: changed,
      });
    }
    return fail("DEPENDENCY_INVALID");

    async function mutateSingleNode(args: {
      readonly prepared: {
        readonly boardRef: ExactRef<"task-board">;
        readonly expectedRevision: number;
        readonly idempotencyKey: string;
        readonly nodeRef: ExactRef<"task-node">;
        readonly expectedNodeRevision: number;
      };
      readonly mutationKind: BoardMutationKindV1;
      readonly edit: (node: MutableNode) => TaskBoardResultV1<true>;
    }): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
      const mutationId = mutationDigest(
        MUTATION_ID_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: args.prepared.boardRef.id,
          idempotencyKey: args.prepared.idempotencyKey,
        }),
      );
      const mutationFingerprint = mutationDigest(
        MUTATION_FP_TAG,
        Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardId: args.prepared.boardRef.id,
          mutationKind: args.mutationKind,
          preparedCommand: args.prepared,
        }),
      );
      const ready = await prepareMutationRow(
        args.prepared.boardRef,
        args.prepared.idempotencyKey,
        args.mutationKind,
        mutationId,
        mutationFingerprint,
      );
      if (ready.status === "done") return ready.result;
      const snapshot = ready.loaded.envelope.snapshot;
      const working = snapshot.nodes.map(toMutable);
      const target = working.find((node) => node.ref.id === args.prepared.nodeRef.id);
      if (target === undefined) return fail("BOARD_NOT_FOUND");
      const edited = args.edit(target);
      if (edited.status !== "ok") {
        if (edited.code === "BOARD_REVISION_CONFLICT") {
          return fail("BOARD_REVISION_CONFLICT", { currentRevision: snapshot.revision });
        }
        return edited;
      }
      const reduced = reduceGraph(snapshot.failurePolicy, working, snapshot.dependencies);
      if (reduced.status !== "ok") return reduced;
      let boardState = reduced.value;
      if (snapshot.goal !== undefined && boardState === "succeeded") boardState = "waiting";
      const changed = sortRefs(
        working.filter((node) => node.changed || node.projectionChanged).map((node) =>
          Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
        ),
      );
      const next = freezeSnapshot({
        ...snapshot,
        ref: Object.freeze({ kind: "task-board" as const, id: snapshot.ref.id, revision: snapshot.revision + 1 }),
        state: boardState,
        nodes: working.map(fromMutable),
        revision: snapshot.revision + 1,
      });
      return finishMutation({
        loaded: ready.loaded,
        snapshot: next,
        idempotencyKey: args.prepared.idempotencyKey,
        mutationKind: args.mutationKind,
        mutationId,
        mutationFingerprint,
        preparedCommand: args.prepared,
        changedNodeRefs: changed,
      });
    }
  }

  async function mutateGoal(input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> {
    const root = readClosed(input, GOAL_MUTATION_KEYS);
    if (!root || root.size !== GOAL_MUTATION_KEYS.length) return fail("GOAL_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("GOAL_INVALID");
    const command = root.get("command");
    if (command !== "set" && command !== "update" && command !== "clear") return fail("GOAL_INVALID");
    const idempotencyKey = root.get("idempotencyKey");
    const expectedRevision = root.get("expectedRevision");
    if (typeof idempotencyKey !== "string" || !isExactRevision(expectedRevision)) return fail("GOAL_INVALID");
    if (!isBoundedOpaque(idempotencyKey, 1, 256)) return fail("GOAL_INVALID");
    const persistIntent = root.get("persistIntent") as BoardGoalPersistIntentV1;
    const intentClosed = readClosed(persistIntent, [
      "schemaVersion",
      "kind",
      "codecId",
      "command",
      "boardRef",
      "inputFingerprint",
      "goal",
    ]);
    if (!intentClosed) return fail("GOAL_INVALID");
    if (
      intentClosed.get("schemaVersion") !== 1 ||
      intentClosed.get("kind") !== "task-board-entry" ||
      intentClosed.get("codecId") !== "task-board-entry-v1" ||
      intentClosed.get("command") !== command
    ) {
      return fail("GOAL_INVALID");
    }
    const boardRef = readExactRef(intentClosed.get("boardRef"), "task-board");
    if (!boardRef || boardRef.revision !== expectedRevision) return fail("GOAL_INVALID");
    if (command === "clear" && intentClosed.has("goal")) return fail("GOAL_INVALID");
    if (command !== "clear" && !intentClosed.has("goal")) return fail("GOAL_INVALID");
    const mutationKind =
      command === "set" ? "set-goal" : command === "update" ? "update-goal" : "clear-goal";
    const preparedCommand = Object.freeze({
      schemaVersion: 1 as const,
      command,
      boardRef,
      expectedRevision,
      idempotencyKey,
      persistIntent,
    });
    const mutationId = mutationDigest(
      MUTATION_ID_TAG,
      Object.freeze({
        schemaVersion: 1,
        ownerNamespaceDigest: ownerDigest,
        boardId: boardRef.id,
        idempotencyKey,
      }),
    );
    const mutationFingerprint = mutationDigest(
      MUTATION_FP_TAG,
      Object.freeze({
        schemaVersion: 1,
        ownerNamespaceDigest: ownerDigest,
        boardId: boardRef.id,
        mutationKind,
        preparedCommand,
      }),
    );
    const ready = await prepareMutationRow(boardRef, idempotencyKey, mutationKind, mutationId, mutationFingerprint);
    if (ready.status === "done") return ready.result;
    const snapshot = ready.loaded.envelope.snapshot;
    const working = snapshot.nodes.map(toMutable);
    const nextGoal = command === "clear" ? undefined : persistIntent.goal;
    const reduced = reduceGraph(snapshot.failurePolicy, working, snapshot.dependencies);
    if (reduced.status !== "ok") return reduced;
    let boardState = reduced.value;
    if (nextGoal !== undefined && boardState === "succeeded") boardState = "waiting";
    const changed = sortRefs(
      working.filter((node) => node.changed || node.projectionChanged).map((node) =>
        Object.freeze({ kind: "task-node" as const, id: node.ref.id, revision: node.revision }),
      ),
    );
    const nextBase: StoredBoardSnapshotV1 = freezeSnapshot({
      ...snapshot,
      ref: Object.freeze({ kind: "task-board" as const, id: snapshot.ref.id, revision: snapshot.revision + 1 }),
      state: boardState,
      nodes: working.map(fromMutable),
      revision: snapshot.revision + 1,
      goal: nextGoal,
    });
    return finishMutation({
      loaded: ready.loaded,
      snapshot: nextBase,
      idempotencyKey,
      mutationKind,
      mutationId,
      mutationFingerprint,
      preparedCommand,
      changedNodeRefs: changed,
    });
  }

  async function getBoard(input: unknown): Promise<TaskBoardResultV1<TaskBoardSnapshotV1>> {
    const root = readClosed(input, GET_KEYS);
    if (!root || root.size !== 1) return fail("BOARD_NOT_FOUND");
    const boardRef = readExactRef(root.get("boardRef"), "task-board");
    if (!boardRef) return fail("BOARD_NOT_FOUND");
    const loaded = await loadRow(boardRef.id);
    if (loaded.status === "error") return loaded.result;
    if (loaded.status === "missing") return fail("BOARD_NOT_FOUND");
    if (loaded.status === "legacy") return fail("BOARD_MIGRATION_REQUIRED");
    if (!refsEqual(boardRef, loaded.envelope.snapshot.ref)) return fail("BOARD_NOT_FOUND");
    return ok(publicSnapshot(loaded.envelope.snapshot));
  }

  async function getGoal(input: unknown): Promise<TaskBoardResultV1<GetBoardGoalValueV1>> {
    const root = readClosed(input, GET_KEYS);
    if (!root || root.size !== 1) return fail("GOAL_INVALID");
    const boardRef = readExactRef(root.get("boardRef"), "task-board");
    if (!boardRef) return fail("GOAL_INVALID");
    const loaded = await loadRow(boardRef.id);
    if (loaded.status === "error") return loaded.result;
    if (loaded.status === "missing") return fail("BOARD_NOT_FOUND");
    if (loaded.status === "legacy") {
      if (
        !refsEqual(boardRef, loaded.envelope.boardRef) ||
        !refsEqual(boardRef, loaded.envelope.persistIntent.boardRef)
      ) {
        return fail("BOARD_NOT_FOUND");
      }
      return ok(
        Object.freeze({
          persistIntent: loaded.envelope.persistIntent,
          boardRef: freezeRef(loaded.envelope.boardRef),
          storeRevision: loaded.physicalRevision,
        }),
      );
    }
    if (boardRef.id !== loaded.envelope.snapshot.ref.id) return fail("BOARD_NOT_FOUND");
    if (boardRef.revision !== loaded.envelope.snapshot.ref.revision) return fail("BOARD_NOT_FOUND");
    if (loaded.envelope.snapshot.goal === undefined) return fail("GOAL_NOT_SET");
    return ok(
      Object.freeze({
        goal: cloneGoal(loaded.envelope.snapshot.goal),
        boardRef: freezeRef(loaded.envelope.snapshot.ref),
        storeRevision: loaded.stored.ref.revision,
      }),
    );
  }

  async function listNodes(input: unknown): Promise<TaskBoardResultV1<NodePageV1>> {
    const root = readClosed(input, LIST_KEYS);
    if (!root) return fail("LIMIT_INVALID");
    if (!root.has("boardRef") || !root.has("limit")) return fail("LIMIT_INVALID");
    const normalizedStates = root.has("states") ? root.get("states") : Object.freeze([]);
    const validated = validateBoardListLimitV1(
      Object.freeze({
        states: normalizedStates,
        boardRef: root.get("boardRef"),
        limit: root.get("limit"),
      }),
    );
    if (validated.status !== "ok") return fail(validated.code);
    let afterCursor: string | undefined;
    if (root.has("afterCursor")) {
      const raw = root.get("afterCursor");
      if (!isBoundedOpaque(raw, 1, OPAQUE_CURSOR_MAX)) return fail("CURSOR_INVALID");
      afterCursor = raw;
    }
    const loaded = await loadRow(validated.value.boardRef.id);
    if (loaded.status === "error") return loaded.result;
    if (loaded.status === "missing") return fail("BOARD_NOT_FOUND");
    if (loaded.status === "legacy") return fail("BOARD_MIGRATION_REQUIRED");
    if (validated.value.boardRef.revision !== loaded.envelope.snapshot.revision) {
      if (afterCursor === undefined) return fail("BOARD_NOT_FOUND");
      return fail("CURSOR_INVALID");
    }
    const snapshot = loaded.envelope.snapshot;
    const states = validated.value.states;
    const filtered = snapshot.nodes.filter((node) =>
      states.length === 0 ? true : states.includes(node.state),
    );
    let start = 0;
    if (afterCursor !== undefined) {
      const parts = afterCursor.split(".");
      if (parts.length !== 3 || parts[0] !== "bnp1" || parts[1] === undefined || parts[2] === undefined) {
        return fail("CURSOR_INVALID");
      }
      const payloadBytes = base64UrlDecode(parts[1]);
      if (payloadBytes === undefined) return fail("CURSOR_INVALID");
      let payload: unknown;
      try {
        payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes));
      } catch {
        return fail("CURSOR_INVALID");
      }
      const encoded = encodeCanonicalJsonValueV1(
        Object.freeze({
          schemaVersion: 1,
          value: payload,
          limits: TASK_BOARD_CANONICAL_LIMITS_V1,
        }),
      );
      if (encoded.status !== "valid" || encoded.bytes.byteLength !== payloadBytes.byteLength) {
        return fail("CURSOR_INVALID");
      }
      for (let index = 0; index < encoded.bytes.byteLength; index += 1) {
        if (encoded.bytes[index] !== payloadBytes[index]) return fail("CURSOR_INVALID");
      }
      const digest = sha256FramedCanonicalV1(CURSOR_TAG, payload);
      if (digestHexV1(digest) !== parts[2]) return fail("CURSOR_INVALID");
      const payloadClosed = readClosed(payload, [
        "schemaVersion",
        "ownerNamespaceDigest",
        "boardRef",
        "states",
        "limit",
        "snapshotRevision",
        "lastNodeRef",
      ]);
      if (!payloadClosed || payloadClosed.size !== 7) return fail("CURSOR_INVALID");
      if (payloadClosed.get("schemaVersion") !== 1) return fail("CURSOR_INVALID");
      if (payloadClosed.get("ownerNamespaceDigest") !== ownerDigest) return fail("CURSOR_INVALID");
      const cursorBoard = readExactRef(payloadClosed.get("boardRef"), "task-board");
      if (!cursorBoard || !refsEqual(cursorBoard, snapshot.ref)) return fail("CURSOR_INVALID");
      if (payloadClosed.get("limit") !== validated.value.limit) return fail("CURSOR_INVALID");
      if (payloadClosed.get("snapshotRevision") !== snapshot.revision) return fail("CURSOR_INVALID");
      const expectedStates = Object.freeze(
        NODE_STATE_ORDER.filter((state) => validated.value.states.includes(state)),
      );
      const cursorStatesRaw = payloadClosed.get("states");
      if (!Array.isArray(cursorStatesRaw) || cursorStatesRaw.length !== expectedStates.length) {
        return fail("CURSOR_INVALID");
      }
      for (let index = 0; index < expectedStates.length; index += 1) {
        if (cursorStatesRaw[index] !== expectedStates[index]) return fail("CURSOR_INVALID");
      }
      const lastNodeRef = readExactRef(payloadClosed.get("lastNodeRef"), "task-node");
      if (!lastNodeRef) return fail("CURSOR_INVALID");
      const anchor = filtered.findIndex((node) => node.ref.id === lastNodeRef.id);
      if (anchor < 0 || filtered[anchor] === undefined || filtered[anchor].ref.revision !== lastNodeRef.revision) {
        return fail("CURSOR_INVALID");
      }
      start = anchor + 1;
    }
    const pageNodes = filtered.slice(start, start + validated.value.limit);
    const byId = new Map(snapshot.nodes.map((node) => [node.ref.id, node]));
    const items = Object.freeze(
      pageNodes.map((node) => nodePageItem(node, snapshot.ref, snapshot.dependencies, byId)),
    );
    const page: {
      items: readonly TaskNodeSnapshotV1[];
      nextCursor?: string;
      snapshotRevision: number;
    } = {
      items,
      snapshotRevision: snapshot.revision,
    };
    if (start + pageNodes.length < filtered.length && pageNodes.length > 0) {
      const last = pageNodes[pageNodes.length - 1];
      if (last !== undefined) {
        const statesPayload = Object.freeze(
          NODE_STATE_ORDER.filter((state) => states.includes(state)),
        );
        const payload = Object.freeze({
          schemaVersion: 1,
          ownerNamespaceDigest: ownerDigest,
          boardRef: freezeRef(snapshot.ref),
          states: statesPayload,
          limit: validated.value.limit,
          snapshotRevision: snapshot.revision,
          lastNodeRef: freezeRef(last.ref),
        });
        const digest = sha256FramedCanonicalV1(CURSOR_TAG, payload);
        const cursor = buildPageCursor(payload, digestHexV1(digest));
        if (cursor === undefined) return fail("BOARD_LIMIT_EXCEEDED");
        page.nextCursor = cursor;
      }
    }
    return ok(Object.freeze(page) as NodePageV1);
  }

  function subscribeBoard(input: unknown): TaskBoardResultV1<BoardEventSubscriptionV1> {
    const root = readClosed(input, SUB_KEYS);
    if (!root || !root.has("boardRef") || !root.has("bufferSize")) return fail("SUBSCRIPTION_INVALID");
    const boardRef = readExactRef(root.get("boardRef"), "task-board");
    const bufferSize = root.get("bufferSize");
    if (
      !boardRef ||
      typeof bufferSize !== "number" ||
      !Number.isInteger(bufferSize) ||
      Object.is(bufferSize, -0) ||
      bufferSize < 1 ||
      bufferSize > 256
    ) {
      return fail("SUBSCRIPTION_INVALID");
    }
    const targetRef = boardRef;
    const buffered: number = bufferSize;
    let afterCursor: string | undefined;
    if (root.has("afterCursor")) {
      const raw = root.get("afterCursor");
      if (!isBoundedOpaque(raw, 1, OPAQUE_CURSOR_MAX)) return fail("SUBSCRIPTION_INVALID");
      afterCursor = raw;
    }
    let signal: AbortSignal | undefined;
    if (root.has("signal")) {
      const descriptor = Object.getOwnPropertyDescriptor(input as object, "signal");
      if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return fail("SUBSCRIPTION_INVALID");
      }
      if (ABORT_INTRINSICS === undefined || !isRealAbortSignal(descriptor.value)) {
        return fail("SUBSCRIPTION_INVALID");
      }
      signal = descriptor.value;
      if (signalAborted(signal)) return fail("SUBSCRIPTION_CANCELLED");
    }
    let terminal: IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined> | undefined;
    let cancelPending = false;
    let pending:
      | {
          readonly resolve: (
            value: IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined>,
          ) => void;
        }
      | undefined;
    let opening = false;
    let inner: VerifiedBoardEventSubscriptionV1 | undefined;
    let started = false;
    let cleaned = false;
    let listenerAttached = false;
    let openedStreamRef: ExactRef<"event-stream"> | undefined;
    let openedBoardId: string | undefined;
    const doneResult: IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined> = Object.freeze({
      done: true as const,
      value: undefined,
    });

    function deliverError(
      code: TaskBoardErrorCodeV1,
    ): IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined> {
      const item = Object.freeze({
        done: false as const,
        value: fail<BoardEventV1>(code),
      });
      terminal = doneResult;
      return item;
    }

    function cleanupInner(): void {
      if (cleaned) return;
      cleaned = true;
      if (listenerAttached && signal !== undefined && ABORT_INTRINSICS !== undefined) {
        listenerAttached = false;
        try {
          Reflect.apply(ABORT_INTRINSICS.remove, signal, ["abort", onAbort]);
        } catch {
          // ignore cleanup throw
        }
      }
      const current = inner;
      inner = undefined;
      if (current !== undefined) {
        try {
          void current.return?.();
        } catch {
          // ignore
        }
      }
    }

    function onAbort(): void {
      if (terminal !== undefined || cancelPending) return;
      if (pending !== undefined) {
        const resolve = pending.resolve;
        pending = undefined;
        terminal = doneResult;
        cleanupInner();
        resolve(deliverError("SUBSCRIPTION_CANCELLED"));
        return;
      }
      cancelPending = true;
      if (opening || inner !== undefined || started) cleanupInner();
    }

    function attachAbortListener(): TaskBoardResultV1<true> | undefined {
      if (signal === undefined || ABORT_INTRINSICS === undefined || listenerAttached) return undefined;
      try {
        Reflect.apply(ABORT_INTRINSICS.add, signal, ["abort", onAbort, Object.freeze({ once: true })]);
        listenerAttached = true;
      } catch {
        return fail("SUBSCRIPTION_INVALID");
      }
      return undefined;
    }

    async function openInner(): Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined>> {
      if (signalAborted(signal) || cancelPending) {
        cleanupInner();
        return deliverError("SUBSCRIPTION_CANCELLED");
      }
      started = true;
      opening = true;
      const loaded = await loadRow(targetRef.id);
      if (terminal !== undefined) return doneResult;
      if (signalAborted(signal)) {
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_CANCELLED");
      }
      if (loaded.status === "error") {
        opening = false;
        cleanupInner();
        return deliverError(
          loaded.result.status === "error" ? loaded.result.code : "BOARD_SNAPSHOT_CORRUPT",
        );
      }
      if (loaded.status === "missing") {
        opening = false;
        cleanupInner();
        return deliverError("BOARD_NOT_FOUND");
      }
      if (loaded.status === "legacy") {
        opening = false;
        cleanupInner();
        return deliverError("BOARD_MIGRATION_REQUIRED");
      }
      if (!refsEqual(targetRef, loaded.envelope.snapshot.ref)) {
        opening = false;
        cleanupInner();
        return deliverError("BOARD_NOT_FOUND");
      }
      const drained = await drainIntent(loaded.envelope.lastMutation.eventIntent);
      if (terminal !== undefined) return doneResult;
      if (signalAborted(signal)) {
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_CANCELLED");
      }
      if (drained.status !== "ok") {
        opening = false;
        cleanupInner();
        return deliverError("RECONCILIATION_REQUIRED");
      }
      const streamRef = Object.freeze({
        kind: "event-stream" as const,
        id: loaded.envelope.snapshot.sessionRef.id,
        revision: 1,
      });
      const subscribeInput: {
        schemaVersion: 1;
        streamRef: ExactRef<"event-stream">;
        afterCursor?: string;
        bufferSize: number;
        signal?: AbortSignal;
      } = {
        schemaVersion: 1,
        streamRef,
        bufferSize: buffered,
      };
      if (afterCursor !== undefined) subscribeInput.afterCursor = afterCursor;
      if (signal !== undefined) subscribeInput.signal = signal;
      if (signalAborted(signal) || terminal !== undefined) {
        opening = false;
        cleanupInner();
        if (cancelPending || signalAborted(signal)) return deliverError("SUBSCRIPTION_CANCELLED");
        return doneResult;
      }
      let opened: unknown;
      try {
        opened = Reflect.apply(eventSubscribe, boardEvents, [Object.freeze(subscribeInput)]);
      } catch {
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (signalAborted(signal) || cancelPending) {
        const closed = readClosed(opened, Object.freeze(["status", "value", "code"]));
        if (closed?.get("status") === "ok") {
          const value = closed.get("value") as VerifiedBoardEventSubscriptionV1 | undefined;
          if (value !== undefined) {
            try {
              void value.return?.();
            } catch {
              // ignore
            }
          }
        }
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_CANCELLED");
      }
      const closed = readClosed(opened, Object.freeze(["status", "value", "code"]));
      if (!closed) {
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (closed.get("status") === "error") {
        const code = closed.get("code");
        opening = false;
        cleanupInner();
        if (typeof code === "string" && (SUB_OPEN_KNOWN as readonly string[]).includes(code)) {
          return deliverError(code as TaskBoardErrorCodeV1);
        }
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (closed.get("status") !== "ok") {
        opening = false;
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      inner = closed.get("value") as VerifiedBoardEventSubscriptionV1;
      openedStreamRef = streamRef;
      openedBoardId = loaded.envelope.snapshot.ref.id;
      opening = false;
      return pullInner(openedBoardId, streamRef);
    }

    function mapVisible(
      event: unknown,
      boardId: string,
      streamRef: ExactRef<"event-stream">,
    ): TaskBoardResultV1<BoardEventV1> {
      const closed = readClosed(event, [
        "schemaVersion",
        "streamRef",
        "eventId",
        "eventCursor",
        "occurredAtMs",
        "payload",
      ]);
      if (!closed || closed.size !== 6) return fail("EVENT_INVALID");
      if (closed.get("schemaVersion") !== 1) return fail("EVENT_INVALID");
      const gotStream = readExactRef(closed.get("streamRef"), "event-stream");
      if (!gotStream || !refsEqual(gotStream, streamRef)) return fail("EVENT_GAP");
      const eventId = closed.get("eventId");
      const eventCursor = boundedCursor(closed.get("eventCursor"));
      const occurredAtMs = closed.get("occurredAtMs");
      if (typeof eventId !== "string" || eventCursor === undefined || typeof occurredAtMs !== "number") {
        return fail("EVENT_INVALID");
      }
      const payload = TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1.validate(closed.get("payload"));
      if (!payload.ok) return fail(payload.code === "BOARD_LIMIT_EXCEEDED" ? "EVENT_INVALID" : payload.code);
      if (payload.value.boardRef.id !== boardId) return fail("EVENT_GAP");
      const kind: "board-state" | "node-state" = (NODE_COMMAND_KINDS as readonly string[]).includes(
        payload.value.mutationKind,
      )
        ? "node-state"
        : "board-state";
      const mapped: {
        schemaVersion: 1;
        eventId: string;
        eventCursor: string;
        occurredAtMs: number;
        kind: "board-state" | "node-state";
        boardRef: ExactRef<"task-board">;
        nodeRef?: ExactRef<"task-node">;
        revision: number;
      } = {
        schemaVersion: 1,
        eventId,
        eventCursor,
        occurredAtMs,
        kind,
        boardRef: freezeRef(payload.value.boardRef),
        revision: payload.value.boardRef.revision,
      };
      if (payload.value.changedNodeRefs.length === 1 && payload.value.changedNodeRefs[0] !== undefined) {
        mapped.nodeRef = freezeRef(payload.value.changedNodeRefs[0]);
      }
      return ok(Object.freeze(mapped) as BoardEventV1);
    }

    async function pullInner(
      boardId: string,
      streamRef: ExactRef<"event-stream">,
    ): Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>, undefined>> {
      if (inner === undefined) return deliverError("SUBSCRIPTION_UNAVAILABLE");
      let next: IteratorResult<unknown, unknown>;
      try {
        next = await inner.next();
      } catch {
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (terminal !== undefined || cancelPending) return doneResult;
      if (signalAborted(signal)) {
        cleanupInner();
        return deliverError("SUBSCRIPTION_CANCELLED");
      }
      if (next.done === true) {
        cleanupInner();
        terminal = doneResult;
        return doneResult;
      }
      const closed = readClosed(next.value, Object.freeze(["status", "value", "code"]));
      if (!closed) {
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (closed.get("status") === "error") {
        const code = closed.get("code");
        cleanupInner();
        if (typeof code === "string" && (SUB_OPEN_KNOWN as readonly string[]).includes(code)) {
          return deliverError(code as TaskBoardErrorCodeV1);
        }
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      if (closed.get("status") !== "ok") {
        cleanupInner();
        return deliverError("SUBSCRIPTION_UNAVAILABLE");
      }
      const mapped = mapVisible(closed.get("value") as VerifiedBoardMutationEventV1, boardId, streamRef);
      if (mapped.status !== "ok") {
        cleanupInner();
        return Object.freeze({ done: false as const, value: mapped });
      }
      return Object.freeze({ done: false as const, value: mapped });
    }

    const iterator: BoardEventSubscriptionV1 = {
      async next() {
        if (pending !== undefined) {
          const first = pending;
          pending = undefined;
          terminal = doneResult;
          cleanupInner();
          first.resolve(doneResult);
          return deliverError("SUBSCRIPTION_CONCURRENT_NEXT");
        }
        if (cancelPending) return deliverError("SUBSCRIPTION_CANCELLED");
        if (terminal !== undefined) return terminal;
        if (signalAborted(signal)) return deliverError("SUBSCRIPTION_CANCELLED");
        if (inner === undefined && !started) {
          const attached = attachAbortListener();
          if (attached !== undefined) return deliverError("SUBSCRIPTION_INVALID");
          if (signalAborted(signal) || cancelPending) return deliverError("SUBSCRIPTION_CANCELLED");
        }
        return await new Promise((resolve) => {
          pending = { resolve };
          const run =
            inner === undefined && !started
              ? openInner()
              : openedBoardId === undefined || openedStreamRef === undefined
                ? Promise.resolve(deliverError("SUBSCRIPTION_UNAVAILABLE"))
                : pullInner(openedBoardId, openedStreamRef);
          void run.then((result) => {
            if (pending === undefined) return;
            pending = undefined;
            if (cancelPending) {
              resolve(deliverError("SUBSCRIPTION_CANCELLED"));
              return;
            }
            resolve(result);
          });
        });
      },
      async return() {
        if (pending !== undefined) {
          const first = pending;
          pending = undefined;
          first.resolve(doneResult);
        }
        terminal = doneResult;
        if (!started) {
          cleanupInner();
          return doneResult;
        }
        cleanupInner();
        return doneResult;
      },
      [Symbol.asyncIterator]() {
        return iterator;
      },
    };
    Object.freeze(iterator.next);
    Object.freeze(iterator.return);
    return ok(Object.freeze(iterator));
  }

  const application: TaskBoardApplicationV1 = Object.freeze({
    create: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> => {
      try {
        return await createBoard(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    mutate: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> => {
      try {
        return await mutateBoard(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    mutateGoal: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<BoardMutationReceiptV1>> => {
      try {
        return await mutateGoal(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    getGoal: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<GetBoardGoalValueV1>> => {
      try {
        return await getGoal(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    get: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<TaskBoardSnapshotV1>> => {
      try {
        return await getBoard(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    listNodes: Object.freeze(async (input: unknown): Promise<TaskBoardResultV1<NodePageV1>> => {
      try {
        return await listNodes(input);
      } catch {
        return fail("STORAGE_UNAVAILABLE");
      }
    }),
    subscribe: Object.freeze((input: unknown): TaskBoardResultV1<BoardEventSubscriptionV1> => {
      try {
        return subscribeBoard(input);
      } catch {
        return fail("SUBSCRIPTION_INVALID");
      }
    }),
  });
  return ok(application);
}
