import { classifyUiActionKindV1 } from "./action-kind.js";
import { classifyUiPointerButtonV1, type UiPointerButtonV1 } from "./pointer-button.js";

export type UiActionPointerPointV1 = Readonly<{
  readonly x: number;
  readonly y: number;
}>;

export type UiActionPointerV1 = Readonly<{
  readonly kind: "pointer";
  readonly point: UiActionPointerPointV1;
  readonly button: UiPointerButtonV1;
}>;

export type UiActionPointerResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionPointerV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["action"] as const);
const ACTION_KEYS = Object.freeze(["kind", "point", "button"] as const);
const POINT_KEYS = Object.freeze(["x", "y"] as const);
const FORBIDDEN = Object.freeze([
  "url",
  "timeoutMs",
  "modifiers",
  "key",
  "textResourceRef",
  "targetRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): UiActionPointerResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isFiniteCoord(value: unknown): value is number {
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

function readPoint(input: unknown): UiActionPointerPointV1 | undefined {
  const point = readClosedOwn(input, POINT_KEYS);
  if (!point || point.size !== 2) return undefined;
  const x = point.get("x");
  const y = point.get("y");
  if (!isFiniteCoord(x) || !isFiniteCoord(y)) return undefined;
  return Object.freeze({ x, y });
}

export function validateUiActionPointerV1(input: unknown): UiActionPointerResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("action")) return invalid();
    const action = readClosedOwn(root.get("action"), ACTION_KEYS);
    if (
      !action ||
      action.size !== 3 ||
      !action.has("kind") ||
      !action.has("point") ||
      !action.has("button")
    ) {
      return invalid();
    }
    const kindResult = classifyUiActionKindV1({ kind: action.get("kind") });
    if (kindResult.status === "error") return kindResult;
    if (kindResult.value.kind !== "pointer") return invalid();
    const buttonResult = classifyUiPointerButtonV1({ button: action.get("button") });
    if (buttonResult.status === "error") return buttonResult;
    const point = readPoint(action.get("point"));
    if (!point) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: "pointer" as const,
        point,
        button: buttonResult.value.button,
      }),
    });
  } catch {
    return invalid();
  }
}
