import {
  prepareSubagentSpawnV1,
  type SubagentSpawnResultV1,
  type SubagentSpawnValueV1,
} from "./spawn.js";

export type SubagentSpawnToneV1 = "off" | "on";

export type SubagentSpawnToneValueV1 = Readonly<{
  readonly parentLink: SubagentSpawnValueV1["parentLink"];
  readonly budget: SubagentSpawnValueV1["budget"];
  readonly idempotencyKey: string;
  readonly refinement: SubagentSpawnToneV1;
}>;

export type SubagentSpawnToneResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSpawnToneValueV1 }>
  | Extract<SubagentSpawnResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "parentSessionRef",
  "parentOperationRef",
  "assignmentRef",
  "budget",
  "idempotencyKey",
  "refinement",
] as const);
const FORBIDDEN = Object.freeze([
  "characterRef",
  "modelResolution",
  "toolAllowlist",
  "skillRefs",
  "permissionProfile",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "store",
  "journal",
] as const);
const TONES = Object.freeze(["off", "on"] as const);

function invalid(): SubagentSpawnToneResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SUBAGENT_ASSIGNMENT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isTone(value: unknown): value is SubagentSpawnToneV1 {
  return typeof value === "string" && (TONES as readonly string[]).includes(value);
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

export function validateSubagentSpawnToneV1(input: unknown): SubagentSpawnToneResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const spawned = prepareSubagentSpawnV1(
      Object.freeze({
        parentSessionRef: root.get("parentSessionRef"),
        parentOperationRef: root.get("parentOperationRef"),
        assignmentRef: root.get("assignmentRef"),
        budget: root.get("budget"),
        idempotencyKey: root.get("idempotencyKey"),
      }),
    );
    if (spawned.status === "error") return spawned;
    const refinement = root.get("refinement");
    if (!isTone(refinement)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        parentLink: spawned.value.parentLink,
        budget: spawned.value.budget,
        idempotencyKey: spawned.value.idempotencyKey,
        refinement,
      }),
    });
  } catch {
    return invalid();
  }
}
