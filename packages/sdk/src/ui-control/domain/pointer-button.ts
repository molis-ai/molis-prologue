export type UiPointerButtonV1 = "primary" | "secondary";

export type UiPointerButtonValueV1 = Readonly<{
  readonly button: UiPointerButtonV1;
}>;

export type UiPointerButtonResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiPointerButtonValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const BUTTONS = Object.freeze(["primary", "secondary"] as const);
const ROOT_KEYS = Object.freeze(["button"] as const);
const FORBIDDEN = Object.freeze([
  "point",
  "kind",
  "x",
  "y",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "targetRef",
  "url",
] as const);

function invalid(): UiPointerButtonResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isButton(value: unknown): value is UiPointerButtonV1 {
  return typeof value === "string" && (BUTTONS as readonly string[]).includes(value);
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

export function classifyUiPointerButtonV1(input: unknown): UiPointerButtonResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const button = root.get("button");
    if (!isButton(button)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ button }),
    });
  } catch {
    return invalid();
  }
}
