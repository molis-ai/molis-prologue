import {
  classifyBoardFailurePolicyV1,
  type BoardFailurePolicyResultV1,
  type BoardFailurePolicyV1,
} from "./failure-policy.js";
import {
  validatePlanIngestResourceV1,
  type PlanIngestResourceResultV1,
  type PlanIngestResourceValueV1,
} from "./plan-ingest-resource.js";

export type PlanIngestPolicyValueV1 = Readonly<{
  readonly nodes: PlanIngestResourceValueV1["nodes"];
  readonly dependencies: PlanIngestResourceValueV1["dependencies"];
  readonly runRef: PlanIngestResourceValueV1["runRef"];
  readonly turnRef: PlanIngestResourceValueV1["turnRef"];
  readonly planResourceRef: PlanIngestResourceValueV1["planResourceRef"];
  readonly failurePolicy: BoardFailurePolicyV1;
}>;

export type PlanIngestPolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestPolicyValueV1 }>
  | Extract<PlanIngestResourceResultV1, { readonly status: "error" }>
  | Extract<BoardFailurePolicyResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
  "failurePolicy",
] as const);
const FORBIDDEN = Object.freeze([
  "planHash",
  "budget",
  "idempotencyKey",
  "boardRef",
  "expectedBoardRevision",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): PlanIngestPolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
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

export function validatePlanIngestPolicyV1(input: unknown): PlanIngestPolicyResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const resource = validatePlanIngestResourceV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        planResourceRef: root.get("planResourceRef"),
      }),
    );
    if (resource.status === "error") return resource;
    const classified = classifyBoardFailurePolicyV1(
      Object.freeze({ failurePolicy: root.get("failurePolicy") }),
    );
    if (classified.status === "error") return classified;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: resource.value.nodes,
        dependencies: resource.value.dependencies,
        runRef: resource.value.runRef,
        turnRef: resource.value.turnRef,
        planResourceRef: resource.value.planResourceRef,
        failurePolicy: classified.value.failurePolicy,
      }),
    });
  } catch {
    return invalid();
  }
}
