import {
  validatePlanIngestIdempotencyV1,
  type PlanIngestIdempotencyResultV1,
  type PlanIngestIdempotencyValueV1,
} from "./plan-ingest-idempotency.js";

export type PlanIngestHashValueV1 = Readonly<{
  readonly nodes: PlanIngestIdempotencyValueV1["nodes"];
  readonly dependencies: PlanIngestIdempotencyValueV1["dependencies"];
  readonly runRef: PlanIngestIdempotencyValueV1["runRef"];
  readonly turnRef: PlanIngestIdempotencyValueV1["turnRef"];
  readonly planResourceRef: PlanIngestIdempotencyValueV1["planResourceRef"];
  readonly failurePolicy: PlanIngestIdempotencyValueV1["failurePolicy"];
  readonly idempotencyKey: string;
  readonly planHash: string;
}>;

export type PlanIngestHashResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestHashValueV1 }>
  | Extract<PlanIngestIdempotencyResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
  "failurePolicy",
  "idempotencyKey",
  "planHash",
] as const);
const FORBIDDEN = Object.freeze([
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

function invalid(): PlanIngestHashResultV1 {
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

export function validatePlanIngestHashV1(input: unknown): PlanIngestHashResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const ingest = validatePlanIngestIdempotencyV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        planResourceRef: root.get("planResourceRef"),
        failurePolicy: root.get("failurePolicy"),
        idempotencyKey: root.get("idempotencyKey"),
      }),
    );
    if (ingest.status === "error") return ingest;
    const planHash = root.get("planHash");
    if (!isBoundedText(planHash, 1, 256)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: ingest.value.nodes,
        dependencies: ingest.value.dependencies,
        runRef: ingest.value.runRef,
        turnRef: ingest.value.turnRef,
        planResourceRef: ingest.value.planResourceRef,
        failurePolicy: ingest.value.failurePolicy,
        idempotencyKey: ingest.value.idempotencyKey,
        planHash,
      }),
    });
  } catch {
    return invalid();
  }
}
