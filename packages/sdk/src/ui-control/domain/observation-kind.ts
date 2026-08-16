export type UiObservationKindV1 =
  | "dom"
  | "accessibility-tree"
  | "screenshot"
  | "window-metadata";

export type UiObservationKindValueV1 = Readonly<{
  readonly kind: UiObservationKindV1;
}>;

export type UiObservationKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiObservationKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_OBSERVATION_INVALID" }>;

const KINDS = Object.freeze([
  "dom",
  "accessibility-tree",
  "screenshot",
  "window-metadata",
] as const);
const ROOT_KEYS = Object.freeze(["kind"] as const);
const FORBIDDEN = Object.freeze([
  "targetRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "abortSignal",
  "bounds",
  "screenshot",
] as const);

function invalid(): UiObservationKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_OBSERVATION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is UiObservationKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifyUiObservationKindV1(input: unknown): UiObservationKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind }),
    });
  } catch {
    return invalid();
  }
}
