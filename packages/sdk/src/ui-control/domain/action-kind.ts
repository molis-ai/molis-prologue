export type UiActionKindV1 = "pointer" | "key" | "text" | "navigate" | "wait";

export type UiActionKindValueV1 = Readonly<{
  readonly kind: UiActionKindV1;
}>;

export type UiActionKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const KINDS = Object.freeze(["pointer", "key", "text", "navigate", "wait"] as const);
const ROOT_KEYS = Object.freeze(["kind"] as const);
const FORBIDDEN = Object.freeze([
  "point",
  "button",
  "key",
  "modifiers",
  "textResourceRef",
  "url",
  "condition",
  "timeoutMs",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "targetRef",
] as const);

function invalid(): UiActionKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is UiActionKindV1 {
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

export function classifyUiActionKindV1(input: unknown): UiActionKindResultV1 {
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
