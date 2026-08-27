import type { ExactRef } from "../../../kernel/identity.js";
import {
  validatePlanIngestRunV1,
  type PlanIngestRunResultV1,
  type PlanIngestRunValueV1,
} from "./plan-ingest-run.js";

export type PlanIngestTurnValueV1 = Readonly<{
  readonly nodes: PlanIngestRunValueV1["nodes"];
  readonly dependencies: PlanIngestRunValueV1["dependencies"];
  readonly runRef: PlanIngestRunValueV1["runRef"];
  readonly turnRef: ExactRef<"agent-turn">;
}>;

export type PlanIngestTurnResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanIngestTurnValueV1 }>
  | Extract<PlanIngestRunResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["nodes", "dependencies", "runRef", "turnRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "planResourceRef",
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
const TURN_KIND = "agent-turn";

function invalid(): PlanIngestTurnResultV1 {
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

export function validatePlanIngestTurnV1(input: unknown): PlanIngestTurnResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const run = validatePlanIngestRunV1(
      Object.freeze({
        nodes: root.get("nodes"),
        dependencies: root.get("dependencies"),
        runRef: root.get("runRef"),
      }),
    );
    if (run.status === "error") return run;
    const turnRef = readExactRef(root.get("turnRef"), TURN_KIND);
    if (!turnRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: run.value.nodes,
        dependencies: run.value.dependencies,
        runRef: run.value.runRef,
        turnRef,
      }),
    });
  } catch {
    return invalid();
  }
}
