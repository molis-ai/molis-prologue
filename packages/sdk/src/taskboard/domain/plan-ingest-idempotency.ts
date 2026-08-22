import {
  validatePlanIngestPolicyV1,
  type PlanIngestPolicyResultV1,
  type PlanIngestPolicyValueV1,
} from "./plan-ingest-policy.js";

export type PlanIngestIdempotencyValueV1 = Readonly<{
  readonly nodes: PlanIngestPolicyValueV1["nodes"];
  readonly dependencies: PlanIngestPolicyValueV1["dependencies"];
  readonly runRef: PlanIngestPolicyValueV1["runRef"];
  readonly turnRef: PlanIngestPolicyValueV1["turnRef"];
  readonly planResourceRef: PlanIngestPolicyValueV1["planResourceRef"];
  readonly failurePolicy: PlanIngestPolicyValueV1["failurePolicy"];
  readonly idempotencyKey: string;
}>;

export type PlanIngestIdempotencyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestIdempotencyValueV1 }>
  | Extract<PlanIngestPolicyResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
  "failurePolicy",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "planHash",
  "budget",
  "boardRef",
  "expectedBoardRevision",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): PlanIngestIdempotencyResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isBoundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum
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

export function validatePlanIngestIdempotencyV1(input: unknown): PlanIngestIdempotencyResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const policy = validatePlanIngestPolicyV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        planResourceRef: root.get("planResourceRef"),
        failurePolicy: root.get("failurePolicy"),
      }),
    );
    if (policy.status === "error") return policy;
    const idempotencyKey = root.get("idempotencyKey");
    if (!isBoundedText(idempotencyKey, 1, 256)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: policy.value.nodes,
        dependencies: policy.value.dependencies,
        runRef: policy.value.runRef,
        turnRef: policy.value.turnRef,
        planResourceRef: policy.value.planResourceRef,
        failurePolicy: policy.value.failurePolicy,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
