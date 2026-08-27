import type { ExactRef } from "../../../kernel/identity.js";
import {
  validatePlanIngestTurnV1,
  type PlanIngestTurnResultV1,
  type PlanIngestTurnValueV1,
} from "./plan-ingest-turn.js";

export type PlanIngestResourceValueV1 = Readonly<{
  readonly nodes: PlanIngestTurnValueV1["nodes"];
  readonly dependencies: PlanIngestTurnValueV1["dependencies"];
  readonly runRef: PlanIngestTurnValueV1["runRef"];
  readonly turnRef: PlanIngestTurnValueV1["turnRef"];
  readonly planResourceRef: ExactRef<"result-resource">;
}>;

export type PlanIngestResourceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestResourceValueV1 }>
  | Extract<PlanIngestTurnResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "nodes",
  "dependencies",
  "runRef",
  "turnRef",
  "planResourceRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "planHash",
  "budget",
  "failurePolicy",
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RESOURCE_KIND = "result-resource";

function invalid(): PlanIngestResourceResultV1 {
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

export function validatePlanIngestResourceV1(input: unknown): PlanIngestResourceResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const turn = validatePlanIngestTurnV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
      }),
    );
    if (turn.status === "error") return turn;
    const planResourceRef = readExactRef(root.get("planResourceRef"), RESOURCE_KIND);
    if (!planResourceRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: turn.value.nodes,
        dependencies: turn.value.dependencies,
        runRef: turn.value.runRef,
        turnRef: turn.value.turnRef,
        planResourceRef,
      }),
    });
  } catch {
    return invalid();
  }
}
