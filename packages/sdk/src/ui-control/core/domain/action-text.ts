import type { ExactRef } from "../../../kernel/identity.js";

import { classifyUiActionKindV1 } from "./action-kind.js";

export type UiActionTextV1 = Readonly<{
  readonly kind: "text";
  readonly textResourceRef: ExactRef<"result-resource">;
}>;

export type UiActionTextResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionTextV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["action"] as const);
const ACTION_KEYS = Object.freeze(["kind", "textResourceRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "point",
  "button",
  "url",
  "timeoutMs",
  "modifiers",
  "condition",
  "targetRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): UiActionTextResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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

function readContentRef(input: unknown): ExactRef<"result-resource"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== RESOURCE_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: RESOURCE_KIND, id, revision });
}

export function validateUiActionTextV1(input: unknown): UiActionTextResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("action")) return invalid();
    const action = readClosedOwn(root.get("action"), ACTION_KEYS);
    if (!action || action.size !== 2 || !action.has("kind") || !action.has("textResourceRef")) {
      return invalid();
    }
    const kindResult = classifyUiActionKindV1({ kind: action.get("kind") });
    if (kindResult.status === "error") return kindResult;
    if (kindResult.value.kind !== "text") return invalid();
    const textResourceRef = readContentRef(action.get("textResourceRef"));
    if (!textResourceRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind: "text" as const, textResourceRef }),
    });
  } catch {
    return invalid();
  }
}
