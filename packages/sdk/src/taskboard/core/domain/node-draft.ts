import type { ExactRef } from "../../../kernel/identity.js";

export type TaskNodeDraftKindV1 =
  | "agent"
  | "tool"
  | "approval"
  | "checkpoint"
  | "synthesis";

export type TaskNodeDraftValueV1 = Readonly<{
  readonly clientNodeKey: string;
  readonly kind: TaskNodeDraftKindV1;
  readonly titleSummary: string;
  readonly optional: boolean;
  readonly inputResourceRefs: readonly ExactRef<"result-resource">[];
  readonly assigneeRef?: ExactRef<"character">;
}>;

export type TaskNodeDraftResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: TaskNodeDraftValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "DEPENDENCY_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "clientNodeKey",
  "kind",
  "titleSummary",
  "optional",
  "inputResourceRefs",
  "assigneeRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const KINDS = Object.freeze([
  "agent",
  "tool",
  "approval",
  "checkpoint",
  "synthesis",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "id",
  "state",
  "latest",
  "owner",
  "boardRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const KEY_MAX = 64;
const REF_MAX = 32;
const TEXT_ENCODER = new TextEncoder();

function invalid(): TaskNodeDraftResultV1 {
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

function isClientNodeKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= KEY_MAX &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value)
  );
}

function isTitleSummary(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 1024
  );
}

function isKind(value: unknown): value is TaskNodeDraftKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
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

function readResourceRefs(input: unknown): readonly ExactRef<"result-resource">[] | undefined {
  const raw = readDenseArray(input, REF_MAX);
  if (raw === undefined) return undefined;
  const refs: ExactRef<"result-resource">[] = [];
  for (const item of raw) {
    const ref = readExactRef(item, "result-resource");
    if (!ref) return undefined;
    refs.push(ref);
  }
  return Object.freeze(refs);
}

export function validateTaskNodeDraftV1(input: unknown): TaskNodeDraftResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    if (
      !root.has("clientNodeKey") ||
      !root.has("kind") ||
      !root.has("titleSummary") ||
      !root.has("optional") ||
      !root.has("inputResourceRefs")
    ) {
      return invalid();
    }
    const clientNodeKey = root.get("clientNodeKey");
    const kind = root.get("kind");
    const titleSummary = root.get("titleSummary");
    const optional = root.get("optional");
    const inputResourceRefs = readResourceRefs(root.get("inputResourceRefs"));
    if (!isClientNodeKey(clientNodeKey) || !isKind(kind) || !isTitleSummary(titleSummary)) {
      return invalid();
    }
    if (typeof optional !== "boolean" || !inputResourceRefs) return invalid();
    const value: {
      clientNodeKey: string;
      kind: TaskNodeDraftKindV1;
      titleSummary: string;
      optional: boolean;
      inputResourceRefs: readonly ExactRef<"result-resource">[];
      assigneeRef?: ExactRef<"character">;
    } = {
      clientNodeKey,
      kind,
      titleSummary,
      optional,
      inputResourceRefs,
    };
    if (root.has("assigneeRef")) {
      const assigneeRef = readExactRef(root.get("assigneeRef"), "character");
      if (!assigneeRef) return invalid();
      value.assigneeRef = assigneeRef;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(value) as TaskNodeDraftValueV1,
    });
  } catch {
    return invalid();
  }
}
