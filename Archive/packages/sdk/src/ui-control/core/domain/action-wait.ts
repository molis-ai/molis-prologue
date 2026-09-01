import { classifyUiActionKindV1 } from "./action-kind.js";

export type UiActionWaitV1 = Readonly<{
  readonly kind: "wait";
  readonly timeoutMs: number;
}>;

export type UiActionWaitResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionWaitV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["action"] as const);
const ACTION_KEYS = Object.freeze(["kind", "timeoutMs"] as const);
const FORBIDDEN = Object.freeze([
  "condition",
  "modifiers",
  "bounds",
  "point",
  "button",
  "key",
  "url",
  "textResourceRef",
  "targetRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "persist",
  "path",
] as const);

function invalid(): UiActionWaitResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isFiniteTimeout(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0);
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

export function validateUiActionWaitV1(input: unknown): UiActionWaitResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("action")) return invalid();
    const action = readClosedOwn(root.get("action"), ACTION_KEYS);
    if (!action || action.size !== 2 || !action.has("kind") || !action.has("timeoutMs")) {
      return invalid();
    }
    const kindResult = classifyUiActionKindV1({ kind: action.get("kind") });
    if (kindResult.status === "error") return kindResult;
    if (kindResult.value.kind !== "wait") return invalid();
    const timeoutMs = action.get("timeoutMs");
    if (!isFiniteTimeout(timeoutMs)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind: "wait" as const, timeoutMs }),
    });
  } catch {
    return invalid();
  }
}
