import type { ExactRef } from "../../../kernel/identity.js";

export type InterventionReceiptStateV1 =
  | "queued"
  | "claimed"
  | "running"
  | "waiting_input"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type InterventionReceiptCoreV1 = Readonly<{
  readonly ref: ExactRef<"intervention-receipt">;
  readonly intentRef: ExactRef<"intervention-intent">;
  readonly childRef: ExactRef<"subagent-run">;
  readonly revision: number;
  readonly state: InterventionReceiptStateV1;
  readonly replayed: boolean;
}>;

export type InterventionReceiptCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: InterventionReceiptCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "intentRef",
  "childRef",
  "revision",
  "state",
  "replayed",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "action",
  "previousState",
  "anchorEventRef",
  "expectedRevision",
  "idempotencyKey",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STATES = Object.freeze([
  "queued",
  "claimed",
  "running",
  "waiting_input",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RECEIPT_KIND = "intervention-receipt";
const INTENT_KIND = "intervention-intent";
const CHILD_KIND = "subagent-run";

function invalid(): InterventionReceiptCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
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

function isRunState(value: unknown): value is InterventionReceiptStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateInterventionReceiptCoreV1(
  input: unknown,
): InterventionReceiptCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const ref = readExactRef(root.get("ref"), RECEIPT_KIND);
    const intentRef = readExactRef(root.get("intentRef"), INTENT_KIND);
    const childRef = readExactRef(root.get("childRef"), CHILD_KIND);
    const revision = root.get("revision");
    const state = root.get("state");
    const replayed = root.get("replayed");
    if (
      !ref ||
      !intentRef ||
      !childRef ||
      !isExactRevision(revision) ||
      !isRunState(state) ||
      typeof replayed !== "boolean"
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref,
        intentRef,
        childRef,
        revision,
        state,
        replayed,
      }),
    });
  } catch {
    return invalid();
  }
}
