import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateDependencyDraftV1,
  type DependencyDraftValueV1,
} from "./dependency-draft.js";
import {
  validateTaskNodeDraftV1,
  type TaskNodeDraftValueV1,
} from "./node-draft.js";

export type BoardAddNodesErrorCodeV1 = "DEPENDENCY_INVALID" | "BOARD_CYCLE";

export type BoardAddNodesValueV1 = Readonly<{
  readonly kind: "add-nodes";
  readonly boardRef: ExactRef<"task-board">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
  readonly nodes: readonly TaskNodeDraftValueV1[];
  readonly dependencies: readonly DependencyDraftValueV1[];
}>;

export type BoardAddNodesResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardAddNodesValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: BoardAddNodesErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "kind",
  "boardRef",
  "expectedRevision",
  "idempotencyKey",
  "nodes",
  "dependencies",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "latest",
  "owner",
  "runRef",
  "failurePolicy",
  "titleSummary",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const NODE_LIMIT = 32;
const DEPENDENCY_LIMIT = 64;
const TEXT_ENCODER = new TextEncoder();
const BOARD_KIND = "task-board";
const ADD_NODES = "add-nodes";

function invalid(): BoardAddNodesResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
}

function cycle(): BoardAddNodesResultV1 {
  return Object.freeze({ status: "error" as const, code: "BOARD_CYCLE" as const });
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

function isBoundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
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

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
        return undefined;
      }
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
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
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

function hasCycle(
  keys: readonly string[],
  outgoing: ReadonlyMap<string, readonly string[]>,
): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const next = outgoing.get(id);
    if (next !== undefined) {
      for (const child of next) {
        if (walk(child)) return true;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const key of keys) {
    if (walk(key)) return true;
  }
  return false;
}

export function prepareBoardAddNodesV1(input: unknown): BoardAddNodesResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    if (root.get("kind") !== ADD_NODES) return invalid();
    const boardRef = readExactRef(root.get("boardRef"), BOARD_KIND);
    if (!boardRef) return invalid();
    const expectedRevision = root.get("expectedRevision");
    if (!isExactRevision(expectedRevision)) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isBoundedText(idempotencyKey, 1, 256)) return invalid();
    const rawNodes = readDenseArray(root.get("nodes"), NODE_LIMIT);
    const rawDeps = readDenseArray(root.get("dependencies"), DEPENDENCY_LIMIT);
    if (rawNodes === undefined || rawDeps === undefined) return invalid();

    const nodes: TaskNodeDraftValueV1[] = [];
    const keySet = new Set<string>();
    for (const item of rawNodes) {
      const drafted = validateTaskNodeDraftV1(item);
      if (drafted.status !== "ok") return invalid();
      if (keySet.has(drafted.value.clientNodeKey)) return invalid();
      keySet.add(drafted.value.clientNodeKey);
      nodes.push(drafted.value);
    }

    const dependencies: DependencyDraftValueV1[] = [];
    const seenEdges = new Map<string, Set<string>>();
    const outgoingLists = new Map<string, string[]>();
    for (const key of keySet) outgoingLists.set(key, []);
    for (const item of rawDeps) {
      const drafted = validateDependencyDraftV1(item);
      if (drafted.status !== "ok") return invalid();
      const from = drafted.value.fromClientNodeKey;
      const to = drafted.value.toClientNodeKey;
      if (!keySet.has(from) || !keySet.has(to)) return invalid();
      const seenTo = seenEdges.get(from);
      if (seenTo !== undefined && seenTo.has(to)) return invalid();
      if (seenTo === undefined) {
        seenEdges.set(from, new Set([to]));
      } else {
        seenTo.add(to);
      }
      const outgoing = outgoingLists.get(from);
      if (outgoing === undefined) return invalid();
      outgoing.push(to);
      dependencies.push(drafted.value);
    }

    const keys = nodes.map((node) => node.clientNodeKey);
    if (hasCycle(keys, outgoingLists)) return cycle();

    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: ADD_NODES,
        boardRef,
        expectedRevision,
        idempotencyKey,
        nodes: Object.freeze(nodes),
        dependencies: Object.freeze(dependencies),
      }),
    });
  } catch {
    return invalid();
  }
}
