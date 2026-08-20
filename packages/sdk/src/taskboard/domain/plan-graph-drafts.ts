import {
  validateDependencyDraftV1,
  type DependencyDraftValueV1,
} from "./dependency-draft.js";
import {
  validateTaskNodeDraftV1,
  type TaskNodeDraftValueV1,
} from "./node-draft.js";
import { validatePlanGraphSizeV1 } from "./plan-graph-size.js";

export type PlanGraphDraftsValueV1 = Readonly<{
  readonly nodes: readonly TaskNodeDraftValueV1[];
  readonly dependencies: readonly DependencyDraftValueV1[];
}>;

export type PlanGraphDraftsErrorCodeV1 =
  | "PLAN_TOO_LARGE"
  | "PLAN_INVALID"
  | "DEPENDENCY_INVALID"
  | "BOARD_CYCLE";

export type PlanGraphDraftsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PlanGraphDraftsValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PlanGraphDraftsErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["nodes", "dependencies"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "latest",
  "owner",
  "runRef",
  "planHash",
  "budget",
  "failurePolicy",
] as const);
const NODE_LIMIT = 32;
const DEPENDENCY_LIMIT = 64;

function invalid(): PlanGraphDraftsResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLAN_INVALID" as const });
}

function dependencyInvalid(): PlanGraphDraftsResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
}

function cycle(): PlanGraphDraftsResultV1 {
  return Object.freeze({ status: "error" as const, code: "BOARD_CYCLE" as const });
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

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function hasCycle(
  keys: readonly string[],
  outgoing: ReadonlyMap<string, readonly string[]>,
): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const walk = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const next = outgoing.get(id);
    if (next !== undefined) {
      for (const child of next) {
        if (walk(child)) return true;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const key of keys) {
    if (walk(key)) return true;
  }
  return false;
}

export function validatePlanGraphDraftsV1(input: unknown): PlanGraphDraftsResultV1 {
  try {
    const size = validatePlanGraphSizeV1(input);
    if (size.status === "error") return size;
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    const rawNodes = readDenseArray(root.get("nodes"), NODE_LIMIT);
    const rawDeps = readDenseArray(root.get("dependencies"), DEPENDENCY_LIMIT);
    if (rawNodes === undefined || rawDeps === undefined) return invalid();
    const nodes: TaskNodeDraftValueV1[] = [];
    const keySet = new Set<string>();
    for (const item of rawNodes) {
      const drafted = validateTaskNodeDraftV1(item);
      if (drafted.status !== "ok") return drafted;
      if (keySet.has(drafted.value.clientNodeKey)) return dependencyInvalid();
      keySet.add(drafted.value.clientNodeKey);
      nodes.push(drafted.value);
    }
    const dependencies: DependencyDraftValueV1[] = [];
    const seenEdges = new Map<string, Set<string>>();
    const outgoingLists = new Map<string, string[]>();
    for (const key of keySet) outgoingLists.set(key, []);
    for (const item of rawDeps) {
      const drafted = validateDependencyDraftV1(item);
      if (drafted.status !== "ok") return drafted;
      const from = drafted.value.fromClientNodeKey;
      const to = drafted.value.toClientNodeKey;
      if (!keySet.has(from) || !keySet.has(to)) return dependencyInvalid();
      const seenTo = seenEdges.get(from);
      if (seenTo !== undefined && seenTo.has(to)) return dependencyInvalid();
      if (seenTo === undefined) {
        seenEdges.set(from, new Set([to]));
      } else {
        seenTo.add(to);
      }
      const outgoing = outgoingLists.get(from);
      if (outgoing === undefined) return dependencyInvalid();
      outgoing.push(to);
      dependencies.push(drafted.value);
    }
    const keys = nodes.map((node) => node.clientNodeKey);
    if (hasCycle(keys, outgoingLists)) return cycle();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        nodes: Object.freeze(nodes),
        dependencies: Object.freeze(dependencies),
      }),
    });
  } catch {
    return invalid();
  }
}
