import {
  classifyUiObservationKindV1,
  type UiObservationKindV1,
} from "./observation-kind.js";

export type UiObservationKindsValueV1 = Readonly<{
  readonly kinds: readonly UiObservationKindV1[];
}>;

export type UiObservationKindsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiObservationKindsValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_OBSERVATION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["kinds"] as const);
const FORBIDDEN = Object.freeze([
  "targetRef",
  "bounds",
  "abortSignal",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const KIND_LIMIT = 4;

function invalid(): UiObservationKindsResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_OBSERVATION_INVALID" as const });
}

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
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

export function validateUiObservationKindsV1(input: unknown): UiObservationKindsResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const raw = readDenseArray(root.get("kinds"), KIND_LIMIT);
    if (raw === undefined || raw.length < 1) return invalid();
    const kinds: UiObservationKindV1[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const classified = classifyUiObservationKindV1({ kind: item });
      if (classified.status === "error") return classified;
      if (seen.has(classified.value.kind)) return invalid();
      seen.add(classified.value.kind);
      kinds.push(classified.value.kind);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kinds: Object.freeze(kinds),
      }),
    });
  } catch {
    return invalid();
  }
}
