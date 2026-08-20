import { validateSubagentBudgetV1, type SubagentBudgetValueV1 } from "./budget.js";
import { validateParentLinkV1, type ParentLinkValueV1 } from "./parent-link.js";

export type SubagentSpawnValueV1 = Readonly<{
  readonly parentLink: ParentLinkValueV1;
  readonly budget: SubagentBudgetValueV1;
  readonly idempotencyKey: string;
}>;

export type SubagentSpawnErrorCodeV1 =
  | "SUBAGENT_ASSIGNMENT_INVALID"
  | "SUBAGENT_BUDGET_INVALID";

export type SubagentSpawnResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SubagentSpawnValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SubagentSpawnErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "parentSessionRef",
  "parentOperationRef",
  "assignmentRef",
  "budget",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "latest",
  "owner",
  "parentDepth",
  "activeChildCount",
  "characterRef",
  "modelResolution",
  "toolAllowlist",
  "skillRefs",
  "permissionProfile",
  "refinement",
  "store",
  "journal",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): SubagentSpawnResultV1 {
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

function isIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
  );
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

export function prepareSubagentSpawnV1(input: unknown): SubagentSpawnResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isIdempotencyKey(idempotencyKey)) return invalid();
    const linked = validateParentLinkV1(
      Object.freeze({
        parentSessionRef: root.get("parentSessionRef"),
        parentOperationRef: root.get("parentOperationRef"),
        assignmentRef: root.get("assignmentRef"),
      }),
    );
    if (linked.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: linked.code });
    }
    const budgeted = validateSubagentBudgetV1(root.get("budget"));
    if (budgeted.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: budgeted.code });
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        parentLink: linked.value,
        budget: budgeted.value,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
