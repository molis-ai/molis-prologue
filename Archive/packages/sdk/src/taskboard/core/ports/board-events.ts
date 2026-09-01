import type { ExactRef } from "../../../kernel/identity.js";

export type DigestV1 = `sha256:${string}`;

export type BoardEventCursorOpaqueV1 = string;

export type BoardEventAppendErrorCodeV1 =
  | "EVENT_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "EVENT_SEQUENCE_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "STORAGE_CORRUPT"
  | "STORAGE_UNAVAILABLE"
  | "LEASE_HELD"
  | "LEASE_LOST";

export type BoardEventSubscriptionErrorCodeV1 =
  | "SUBSCRIPTION_INVALID"
  | "SUBSCRIPTION_LIMIT_EXCEEDED"
  | "SUBSCRIPTION_CONCURRENT_NEXT"
  | "CURSOR_INVALID"
  | "EVENT_GAP"
  | "SUBSCRIPTION_UNAVAILABLE"
  | "SUBSCRIPTION_OVERFLOW"
  | "SUBSCRIPTION_CANCELLED";

export type BoardMutationKindV1 =
  | "create"
  | "add-nodes"
  | "replace-dependencies"
  | "start-node"
  | "complete-node"
  | "fail-node"
  | "cancel-node"
  | "cancel-board"
  | "set-goal"
  | "update-goal"
  | "clear-goal";

export type BoardMutationPayloadV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "taskboard.board_mutation";
  readonly boardRef: ExactRef<"task-board">;
  readonly mutationKind: BoardMutationKindV1;
  readonly changedNodeRefs: readonly ExactRef<"task-node">[];
}>;

export type BoardMutationPayloadDescriptorV1 = Readonly<{
  readonly kind: "taskboard.board_mutation";
  readonly schemaVersion: 1;
  readonly maxEncodedBytes: 16384;
  validate(
    input: unknown,
  ):
    | Readonly<{ readonly ok: true; readonly value: BoardMutationPayloadV1 }>
    | Readonly<{ readonly ok: false; readonly code: "EVENT_INVALID" | "BOARD_LIMIT_EXCEEDED" }>;
}>;

export type BoardEventIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly eventId: string;
  readonly streamRef: ExactRef<"event-stream">;
  readonly occurredAtMs: number;
  readonly kind: "taskboard.board_mutation";
  readonly payloadSchemaVersion: 1;
  readonly safePayload: BoardMutationPayloadV1;
  readonly source: Readonly<{
    readonly kind: "board-mutation-fact";
    readonly ref: ExactRef<"task-board">;
    readonly mutationId: DigestV1;
    readonly mutationFingerprint: DigestV1;
  }>;
}>;

export type VerifiedBoardEventAppendReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly streamRef: ExactRef<"event-stream">;
  readonly eventId: string;
  readonly eventCursor: BoardEventCursorOpaqueV1;
}>;

export type VerifiedBoardMutationEventV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly streamRef: ExactRef<"event-stream">;
  readonly eventId: string;
  readonly eventCursor: BoardEventCursorOpaqueV1;
  readonly occurredAtMs: number;
  readonly payload: BoardMutationPayloadV1;
}>;

export type BoardEventPortResultV1<T, E extends string> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: E }>;

export interface VerifiedBoardEventSubscriptionV1
  extends AsyncIterableIterator<
    BoardEventPortResultV1<VerifiedBoardMutationEventV1, BoardEventSubscriptionErrorCodeV1>
  > {}

export interface BoardEventPort {
  append(
    input: Readonly<{ readonly schemaVersion: 1; readonly intent: BoardEventIntentV1 }>,
  ): Promise<BoardEventPortResultV1<VerifiedBoardEventAppendReceiptV1, BoardEventAppendErrorCodeV1>>;
  subscribe(
    input: Readonly<{
      readonly schemaVersion: 1;
      readonly streamRef: ExactRef<"event-stream">;
      readonly afterCursor?: BoardEventCursorOpaqueV1;
      readonly bufferSize: number;
      readonly signal?: AbortSignal;
    }>,
  ): BoardEventPortResultV1<VerifiedBoardEventSubscriptionV1, BoardEventSubscriptionErrorCodeV1>;
}

const PAYLOAD_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "boardRef",
  "mutationKind",
  "changedNodeRefs",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const REF_LIMIT = 32;
const MAX_ENCODED_BYTES = 16384;
const TEXT_ENCODER = new TextEncoder();

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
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

function encodeOrderedPayload(value: BoardMutationPayloadV1): Uint8Array {
  const refs = value.changedNodeRefs.map((ref) =>
    `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${JSON.stringify(ref.revision)}}`,
  );
  const json =
    `{"schemaVersion":1,"kind":${JSON.stringify(value.kind)},"boardRef":{"kind":${JSON.stringify(value.boardRef.kind)},"id":${JSON.stringify(value.boardRef.id)},"revision":${JSON.stringify(value.boardRef.revision)}},"mutationKind":${JSON.stringify(value.mutationKind)},"changedNodeRefs":[${refs.join(",")}]}`;
  return TEXT_ENCODER.encode(json);
}

function freezeRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function validatePayload(
  input: unknown,
):
  | Readonly<{ readonly ok: true; readonly value: BoardMutationPayloadV1 }>
  | Readonly<{ readonly ok: false; readonly code: "EVENT_INVALID" | "BOARD_LIMIT_EXCEEDED" }> {
  const closed = readClosedOwn(input, PAYLOAD_KEYS);
  if (!closed || closed.size !== PAYLOAD_KEYS.length) {
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  if (closed.get("schemaVersion") !== 1) {
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  if (closed.get("kind") !== "taskboard.board_mutation") {
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  const boardRef = readExactRef(closed.get("boardRef"), "task-board");
  if (!boardRef) {
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  const mutationKind = closed.get("mutationKind");
  if (typeof mutationKind !== "string" || !(MUTATION_KINDS as readonly string[]).includes(mutationKind)) {
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  const rawRefs = readDenseArray(closed.get("changedNodeRefs"), REF_LIMIT);
  if (rawRefs === undefined) {
    if (
      Array.isArray(closed.get("changedNodeRefs")) &&
      (closed.get("changedNodeRefs") as unknown[]).length > REF_LIMIT
    ) {
      return Object.freeze({ ok: false as const, code: "BOARD_LIMIT_EXCEEDED" as const });
    }
    return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
  }
  const changedNodeRefs: Array<ExactRef<"task-node">> = [];
  const seen = new Set<string>();
  let previous: string | undefined;
  for (const item of rawRefs) {
    const ref = readExactRef(item, "task-node");
    if (!ref) {
      return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
    }
    if (seen.has(ref.id)) {
      return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
    }
    if (previous !== undefined && ref.id <= previous) {
      return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
    }
    seen.add(ref.id);
    previous = ref.id;
    changedNodeRefs.push(freezeRef(ref));
  }
  const value = Object.freeze({
    schemaVersion: 1 as const,
    kind: "taskboard.board_mutation" as const,
    boardRef: freezeRef(boardRef),
    mutationKind: mutationKind as BoardMutationKindV1,
    changedNodeRefs: Object.freeze(changedNodeRefs),
  });
  const encoded = encodeOrderedPayload(value);
  if (encoded.byteLength > MAX_ENCODED_BYTES) {
    return Object.freeze({ ok: false as const, code: "BOARD_LIMIT_EXCEEDED" as const });
  }
  return Object.freeze({ ok: true as const, value });
}

export const TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1: BoardMutationPayloadDescriptorV1 =
  Object.freeze({
    kind: "taskboard.board_mutation" as const,
    schemaVersion: 1 as const,
    maxEncodedBytes: 16384 as const,
    validate: validatePayload,
  });
