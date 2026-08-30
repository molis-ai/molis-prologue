import type { ExactRef } from "../../../kernel/identity.js";
import {
  validatePlanIngestBudgetV1,
  type PlanIngestBudgetResultV1,
  type PlanIngestBudgetValueV1,
} from "./plan-ingest-budget.js";

export type PlanIngestBoardRefValueV1 = Readonly<{
  readonly nodes: PlanIngestBudgetValueV1["nodes"];
  readonly dependencies: PlanIngestBudgetValueV1["dependencies"];
  readonly runRef: PlanIngestBudgetValueV1["runRef"];
  readonly turnRef: PlanIngestBudgetValueV1["turnRef"];
  readonly planResourceRef: PlanIngestBudgetValueV1["planResourceRef"];
  readonly failurePolicy: PlanIngestBudgetValueV1["failurePolicy"];
  readonly idempotencyKey: string;
  readonly planHash: string;
  readonly budget: PlanIngestBudgetValueV1["budget"];
  readonly boardRef: ExactRef<"task-board">;
}>;

export type PlanIngestBoardRefResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestBoardRefValueV1 }>
  | Extract<PlanIngestBudgetResultV1, { readonly status: "error" }>;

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
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "persist",
  "expectedBoardRevision",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const BOARD_KIND = "task-board";

function invalid(): PlanIngestBoardRefResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validatePlanIngestBoardRefV1(input: unknown): PlanIngestBoardRefResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 10) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const budgeted = validatePlanIngestBudgetV1(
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
      }),
    );
    if (budgeted.status === "error") return budgeted;
    const boardRef = readExactRef(root.get("boardRef"), BOARD_KIND);
    if (!boardRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: budgeted.value.nodes,
        dependencies: budgeted.value.dependencies,
        runRef: budgeted.value.runRef,
        turnRef: budgeted.value.turnRef,
        planResourceRef: budgeted.value.planResourceRef,
        failurePolicy: budgeted.value.failurePolicy,
        idempotencyKey: budgeted.value.idempotencyKey,
        planHash: budgeted.value.planHash,
        budget: budgeted.value.budget,
        boardRef,
      }),
    });
  } catch {
    return invalid();
  }
}
