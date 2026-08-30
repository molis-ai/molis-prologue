import {
  validatePlanIngestBoardRefV1,
  type PlanIngestBoardRefResultV1,
  type PlanIngestBoardRefValueV1,
} from "./plan-ingest-board-ref.js";

export type PlanIngestRevisionValueV1 = Readonly<{
  readonly nodes: PlanIngestBoardRefValueV1["nodes"];
  readonly dependencies: PlanIngestBoardRefValueV1["dependencies"];
  readonly runRef: PlanIngestBoardRefValueV1["runRef"];
  readonly turnRef: PlanIngestBoardRefValueV1["turnRef"];
  readonly planResourceRef: PlanIngestBoardRefValueV1["planResourceRef"];
  readonly failurePolicy: PlanIngestBoardRefValueV1["failurePolicy"];
  readonly idempotencyKey: string;
  readonly planHash: string;
  readonly budget: PlanIngestBoardRefValueV1["budget"];
  readonly boardRef: PlanIngestBoardRefValueV1["boardRef"];
  readonly expectedBoardRevision: number;
}>;

export type PlanIngestRevisionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestRevisionValueV1 }>
  | Extract<PlanIngestBoardRefResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
  "failurePolicy",
  "idempotencyKey",
  "planHash",
  "budget",
  "boardRef",
  "expectedBoardRevision",
] as const);
const FORBIDDEN = Object.freeze([
  "persist",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const REVISION_MAX = 2147483647;

function invalid(): PlanIngestRevisionResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

export function validatePlanIngestRevisionV1(input: unknown): PlanIngestRevisionResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 11) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const boarded = validatePlanIngestBoardRefV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        planResourceRef: root.get("planResourceRef"),
        failurePolicy: root.get("failurePolicy"),
        idempotencyKey: root.get("idempotencyKey"),
        planHash: root.get("planHash"),
        budget: root.get("budget"),
        boardRef: root.get("boardRef"),
      }),
    );
    if (boarded.status === "error") return boarded;
    const expectedBoardRevision = root.get("expectedBoardRevision");
    if (!isExactRevision(expectedBoardRevision)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: boarded.value.nodes,
        dependencies: boarded.value.dependencies,
        runRef: boarded.value.runRef,
        turnRef: boarded.value.turnRef,
        planResourceRef: boarded.value.planResourceRef,
        failurePolicy: boarded.value.failurePolicy,
        idempotencyKey: boarded.value.idempotencyKey,
        planHash: boarded.value.planHash,
        budget: boarded.value.budget,
        boardRef: boarded.value.boardRef,
        expectedBoardRevision,
      }),
    });
  } catch {
    return invalid();
  }
}
