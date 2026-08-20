import { classifyUiActionKindV1 } from "./action-kind.js";
import {
  validateUiActionKeyV1,
  type UiActionKeyV1,
} from "./action-key.js";
import {
  validateUiActionNavigateV1,
  type UiActionNavigateV1,
} from "./action-navigate.js";
import {
  validateUiActionPointerV1,
  type UiActionPointerV1,
} from "./action-pointer.js";
import {
  validateUiActionTextV1,
  type UiActionTextV1,
} from "./action-text.js";

export type UiActionV1 =
  | UiActionPointerV1
  | UiActionKeyV1
  | UiActionTextV1
  | UiActionNavigateV1;

export type UiActionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "UI_ACTION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["action"] as const);
const FORBIDDEN = Object.freeze([
  "targetRef",
  "bounds",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "observe",
] as const);

function invalid(): UiActionResultV1 {
  return Object.freeze({ status: "error" as const, code: "UI_ACTION_INVALID" as const });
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

export function validateUiActionV1(input: unknown): UiActionResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("action")) return invalid();
    const rawAction = root.get("action");
    if (
      typeof rawAction !== "object" ||
      rawAction === null ||
      Array.isArray(rawAction) ||
      Object.getPrototypeOf(rawAction) !== Object.prototype
    ) {
      return invalid();
    }
    const kindDescriptor = Object.getOwnPropertyDescriptor(rawAction, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const kindResult = classifyUiActionKindV1(Object.freeze({ kind: kindDescriptor.value }));
    if (kindResult.status !== "ok") return invalid();
    if (kindResult.value.kind === "wait") return invalid();
    const envelope = Object.freeze({ action: rawAction });
    if (kindResult.value.kind === "pointer") return validateUiActionPointerV1(envelope);
    if (kindResult.value.kind === "key") return validateUiActionKeyV1(envelope);
    if (kindResult.value.kind === "text") return validateUiActionTextV1(envelope);
    if (kindResult.value.kind === "navigate") return validateUiActionNavigateV1(envelope);
    return invalid();
  } catch {
    return invalid();
  }
}
