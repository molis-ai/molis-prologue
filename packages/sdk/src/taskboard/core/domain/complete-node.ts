import type { ExactRef } from "../../../kernel/identity.js";

export type BoardCompleteNodeValueV1 = Readonly<{
  readonly kind: "complete-node";
  readonly boardRef: ExactRef<"task-board">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
  readonly nodeRef: ExactRef<"task-node">;
  readonly expectedNodeRevision: number;
  readonly resultRefs: readonly ExactRef<"result-resource">[];
}>;

export type BoardCompleteNodeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardCompleteNodeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "DEPENDENCY_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "kind",
  "boardRef",
  "expectedRevision",
  "idempotencyKey",
  "nodeRef",
  "expectedNodeRevision",
  "resultRefs",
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
  "nodes",
  "dependencies",
  "attemptRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const RESULT_LIMIT = 32;
const TEXT_ENCODER = new TextEncoder();
const BOARD_KIND = "task-board";
const NODE_KIND = "task-node";
const RESULT_KIND = "result-resource";
const COMPLETE = "complete-node";

function invalid(): BoardCompleteNodeResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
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

export function prepareBoardCompleteNodeV1(input: unknown): BoardCompleteNodeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    if (root.get("kind") !== COMPLETE) return invalid();
    const boardRef = readExactRef(root.get("boardRef"), BOARD_KIND);
    const nodeRef = readExactRef(root.get("nodeRef"), NODE_KIND);
    const expectedRevision = root.get("expectedRevision");
    const expectedNodeRevision = root.get("expectedNodeRevision");
    const idempotencyKey = root.get("idempotencyKey");
    if (!boardRef || !nodeRef) return invalid();
    if (!isExactRevision(expectedRevision) || !isExactRevision(expectedNodeRevision)) {
      return invalid();
    }
    if (!isBoundedText(idempotencyKey, 1, 256)) return invalid();
    const rawRefs = readDenseArray(root.get("resultRefs"), RESULT_LIMIT);
    if (rawRefs === undefined) return invalid();
    const resultRefs: ExactRef<"result-resource">[] = [];
    const seenIds = new Set<string>();
    for (const item of rawRefs) {
      const ref = readExactRef(item, RESULT_KIND);
      if (!ref) return invalid();
      if (seenIds.has(ref.id)) return invalid();
      seenIds.add(ref.id);
      resultRefs.push(ref);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: COMPLETE,
        boardRef,
        expectedRevision,
        idempotencyKey,
        nodeRef,
        expectedNodeRevision,
        resultRefs: Object.freeze(resultRefs),
      }),
    });
  } catch {
    return invalid();
  }
}
