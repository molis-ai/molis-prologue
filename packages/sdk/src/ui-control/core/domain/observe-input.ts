import type { ExactRef } from "../../../kernel/identity.js";

import type { UiObservationKindV1 } from "./observation-kind.js";
import { validateUiObservationKindsV1 } from "./observation-kinds.js";

export type UiObserveInputV1 = Readonly<{
  readonly targetRef: ExactRef<"ui-target">;
  readonly kinds: readonly UiObservationKindV1[];
}>;

export type UiObserveInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiObserveInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_OBSERVATION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["targetRef", "kinds"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "bounds",
  "abortSignal",
  "action",
  "timeoutMs",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();
const TARGET_KIND = "ui-target";

function invalid(): UiObserveInputResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_OBSERVATION_INVALID" as const });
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

function readTargetRef(input: unknown): ExactRef<"ui-target"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== TARGET_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: TARGET_KIND, id, revision });
}

export function validateUiObserveInputV1(input: unknown): UiObserveInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2 || !root.has("targetRef") || !root.has("kinds")) {
      return invalid();
    }
    const kindsResult = validateUiObservationKindsV1(Object.freeze({ kinds: root.get("kinds") }));
    if (kindsResult.status === "error") return kindsResult;
    const targetRef = readTargetRef(root.get("targetRef"));
    if (!targetRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        targetRef,
        kinds: kindsResult.value.kinds,
      }),
    });
  } catch {
    return invalid();
  }
}
