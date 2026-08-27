import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateUiActionReceiptEffectV1,
  type UiActionReceiptEffectResultV1,
  type UiActionReceiptEffectV1,
} from "./action-receipt-effect.js";

export type UiActionReceiptViewV1 = Readonly<{
  readonly ref: UiActionReceiptEffectV1["ref"];
  readonly operationRef: UiActionReceiptEffectV1["operationRef"];
  readonly attemptRef: UiActionReceiptEffectV1["attemptRef"];
  readonly targetRef: UiActionReceiptEffectV1["targetRef"];
  readonly state: UiActionReceiptEffectV1["state"];
  readonly safeSummary: string;
  readonly effectReceiptRef: UiActionReceiptEffectV1["effectReceiptRef"];
  readonly resultingObservationRef: ExactRef<"ui-observation">;
}>;

export type UiActionReceiptViewResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: UiActionReceiptViewV1 }>
  | Extract<UiActionReceiptEffectResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "operationRef",
  "attemptRef",
  "targetRef",
  "state",
  "safeSummary",
  "effectReceiptRef",
  "resultingObservationRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "abortSignal",
  "action",
  "bounds",
  "wait",
  "intentRef",
  "grantRef",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const OBSERVATION_KIND = "ui-observation";

function invalid(): UiActionReceiptViewResultV1 {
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
    utf8Length(value) <= STRING_LIMIT &&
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

function readObservationRef(input: unknown): ExactRef<"ui-observation"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== OBSERVATION_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: OBSERVATION_KIND, id, revision });
}

export function validateUiActionReceiptViewV1(input: unknown): UiActionReceiptViewResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const effect = validateUiActionReceiptEffectV1(
      Object.freeze({
        ref: root.get("ref"),
        operationRef: root.get("operationRef"),
        attemptRef: root.get("attemptRef"),
        targetRef: root.get("targetRef"),
        state: root.get("state"),
        safeSummary: root.get("safeSummary"),
        effectReceiptRef: root.get("effectReceiptRef"),
      }),
    );
    if (effect.status === "error") return effect;
    const resultingObservationRef = readObservationRef(root.get("resultingObservationRef"));
    if (!resultingObservationRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: effect.value.ref,
        operationRef: effect.value.operationRef,
        attemptRef: effect.value.attemptRef,
        targetRef: effect.value.targetRef,
        state: effect.value.state,
        safeSummary: effect.value.safeSummary,
        effectReceiptRef: effect.value.effectReceiptRef,
        resultingObservationRef,
      }),
    });
  } catch {
    return invalid();
  }
}
