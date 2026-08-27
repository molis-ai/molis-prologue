import {
  classifyBoardFailurePolicyV1,
  type BoardFailurePolicyV1,
} from "./failure-policy.js";

export type BoardDagNodeStateV1 =
  | "created"
  | "waiting-dependencies"
  | "ready"
  | "running"
  | "waiting-children"
  | "waiting-user"
  | "blocked"
  | "succeeded"
  | "failed"
  | "cancelled";

export type BoardDagBoardStateV1 =
  | "created"
  | "running"
  | "waiting"
  | "blocked"
  | "succeeded"
  | "failed"
  | "cancelled";

export type BoardDagUpstreamReasonV1 = "upstream-failed" | "upstream-cancelled";

export type BoardDagNodeV1 = Readonly<{
  readonly id: string;
  readonly state: BoardDagNodeStateV1;
  readonly optional: boolean;
  readonly reason?: BoardDagUpstreamReasonV1;
}>;

export type BoardDagReduceValueV1 = Readonly<{
  readonly failurePolicy: BoardFailurePolicyV1;
  readonly boardState: BoardDagBoardStateV1;
  readonly nodes: readonly BoardDagNodeV1[];
}>;

export type BoardDagReduceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardDagReduceValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "FAILURE_POLICY_INVALID" | "BOARD_CYCLE" | "DEPENDENCY_INVALID";
    }>;

type WorkingNode = {
  id: string;
  state: BoardDagNodeStateV1;
  optional: boolean;
  reason: BoardDagUpstreamReasonV1 | undefined;
};

type Graph = Readonly<{
  outgoing: ReadonlyMap<string, readonly string[]>;
  incoming: ReadonlyMap<string, readonly string[]>;
  incident: ReadonlySet<string>;
}>;

const ROOT_KEYS = Object.freeze(["failurePolicy", "nodes", "dependencies"] as const);
const NODE_KEYS = Object.freeze(["id", "state", "optional"] as const);
const DEP_KEYS = Object.freeze(["from", "to"] as const);
const NODE_STATES = Object.freeze([
  "created",
  "waiting-dependencies",
  "ready",
  "running",
  "waiting-children",
  "waiting-user",
  "blocked",
  "succeeded",
  "failed",
  "cancelled",
] as const);
const NODE_LIMIT = 32;
const DEPENDENCY_LIMIT = 64;
const ID_MAX = 64;

function invalid(): BoardDagReduceResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
}

function cycle(): BoardDagReduceResultV1 {
  return Object.freeze({ status: "error" as const, code: "BOARD_CYCLE" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isNodeState(value: unknown): value is BoardDagNodeStateV1 {
  return typeof value === "string" && (NODE_STATES as readonly string[]).includes(value);
}

function isNodeId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= ID_MAX;
}

function isNotStarted(state: BoardDagNodeStateV1): boolean {
  return (
    state === "created" ||
    state === "waiting-dependencies" ||
    state === "ready" ||
    state === "blocked"
  );
}

function isInProgress(state: BoardDagNodeStateV1): boolean {
  return state === "running" || state === "waiting-children" || state === "waiting-user";
}

function isTerminal(state: BoardDagNodeStateV1): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}

function isGraph(value: Graph | BoardDagReduceResultV1): value is Graph {
  return !("status" in value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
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

function readNodes(value: unknown): WorkingNode[] | undefined {
  const raw = readDenseArray(value, NODE_LIMIT);
  if (raw === undefined) return undefined;
  const nodes: WorkingNode[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const closed = readClosed(item, NODE_KEYS);
    if (!closed) return undefined;
    const id = closed.get("id");
    const state = closed.get("state");
    const optional = closed.get("optional");
    if (!isNodeId(id) || !isNodeState(state) || typeof optional !== "boolean") return undefined;
    if (seen.has(id)) return undefined;
    seen.add(id);
    nodes.push({ id, state, optional, reason: undefined });
  }
  return nodes;
}

function readDependencies(
  value: unknown,
): ReadonlyArray<Readonly<{ from: string; to: string }>> | undefined {
  const raw = readDenseArray(value, DEPENDENCY_LIMIT);
  if (raw === undefined) return undefined;
  const edges: Array<Readonly<{ from: string; to: string }>> = [];
  for (const item of raw) {
    const closed = readClosed(item, DEP_KEYS);
    if (!closed) return undefined;
    const from = closed.get("from");
    const to = closed.get("to");
    if (typeof from !== "string" || typeof to !== "string") return undefined;
    edges.push(Object.freeze({ from, to }));
  }
  return edges;
}

function buildGraph(
  nodes: readonly WorkingNode[],
  edges: ReadonlyArray<Readonly<{ from: string; to: string }>>,
): Graph | BoardDagReduceResultV1 {
  const ids = new Set<string>();
  for (const node of nodes) ids.add(node.id);
  const outgoingLists = new Map<string, string[]>();
  const incomingLists = new Map<string, string[]>();
  const incident = new Set<string>();
  const seenEdges = new Map<string, Set<string>>();
  for (const node of nodes) {
    outgoingLists.set(node.id, []);
    incomingLists.set(node.id, []);
  }
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) return invalid();
    if (edge.from === edge.to) return cycle();
    const seenTo = seenEdges.get(edge.from);
    if (seenTo !== undefined && seenTo.has(edge.to)) return invalid();
    if (seenTo === undefined) {
      seenEdges.set(edge.from, new Set([edge.to]));
    } else {
      seenTo.add(edge.to);
    }
    incident.add(edge.from);
    incident.add(edge.to);
    const outgoing = outgoingLists.get(edge.from);
    const incoming = incomingLists.get(edge.to);
    if (outgoing === undefined || incoming === undefined) return invalid();
    outgoing.push(edge.to);
    incoming.push(edge.from);
  }
  if (hasCycle(nodes, outgoingLists)) return cycle();
  return {
    outgoing: outgoingLists,
    incoming: incomingLists,
    incident,
  };
}

function hasCycle(
  nodes: readonly WorkingNode[],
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
  for (const node of nodes) {
    if (walk(node.id)) return true;
  }
  return false;
}

function collectSeeds(
  policy: BoardFailurePolicyV1,
  nodes: readonly WorkingNode[],
): Set<string> {
  const seeds = new Set<string>();
  for (const node of nodes) {
    if (node.state === "failed") {
      seeds.add(node.id);
      continue;
    }
    if (
      node.state === "cancelled" &&
      (policy === "cancel-dependents" || policy === "block-dependents")
    ) {
      seeds.add(node.id);
    }
  }
  return seeds;
}

function transitiveDependents(
  seeds: ReadonlySet<string>,
  outgoing: ReadonlyMap<string, readonly string[]>,
): Set<string> {
  const dependents = new Set<string>();
  const seen = new Set<string>(seeds);
  const queue: string[] = [];
  for (const seed of seeds) queue.push(seed);
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === undefined) continue;
    const next = outgoing.get(current);
    if (next === undefined) continue;
    for (const child of next) {
      if (seen.has(child)) continue;
      seen.add(child);
      dependents.add(child);
      queue.push(child);
    }
  }
  return dependents;
}

function applyPolicy(
  policy: BoardFailurePolicyV1,
  nodes: WorkingNode[],
  dependents: ReadonlySet<string>,
): Set<string> {
  const rewritten = new Set<string>();
  for (const node of nodes) {
    if (!dependents.has(node.id)) continue;
    if (policy === "fail-dependents") {
      if (isTerminal(node.state)) continue;
      node.state = "failed";
      node.reason = "upstream-failed";
      rewritten.add(node.id);
      continue;
    }
    if (!isNotStarted(node.state)) continue;
    if (policy === "cancel-dependents") {
      node.state = "cancelled";
      node.reason = "upstream-cancelled";
      rewritten.add(node.id);
      continue;
    }
    node.state = "blocked";
    node.reason = undefined;
    rewritten.add(node.id);
  }
  return rewritten;
}

function applyReadiness(
  nodes: WorkingNode[],
  graph: Graph,
  rewritten: ReadonlySet<string>,
): void {
  const byId = new Map<string, WorkingNode>();
  for (const node of nodes) byId.set(node.id, node);
  for (const node of nodes) {
    if (!isNotStarted(node.state) || rewritten.has(node.id) || !graph.incident.has(node.id)) {
      continue;
    }
    const preds = graph.incoming.get(node.id) ?? [];
    let allSucceeded = true;
    for (const predId of preds) {
      const pred = byId.get(predId);
      if (pred === undefined || pred.state !== "succeeded") {
        allSucceeded = false;
        break;
      }
    }
    node.state = allSucceeded ? "ready" : "waiting-dependencies";
  }
}

function foldBoard(
  policy: BoardFailurePolicyV1,
  nodes: readonly WorkingNode[],
): BoardDagBoardStateV1 {
  for (const node of nodes) {
    if (isInProgress(node.state)) return "running";
  }
  if (policy === "block-dependents") {
    for (const node of nodes) {
      if (node.state === "blocked") return "blocked";
    }
  }
  let requiredFailed = false;
  let requiredAllSucceeded = true;
  let requiredAllSucceededOrCancelled = true;
  let requiredCancelled = false;
  let anyReady = false;
  for (const node of nodes) {
    if (node.state === "ready") anyReady = true;
    if (node.optional) continue;
    if (node.state === "failed") requiredFailed = true;
    if (node.state !== "succeeded") requiredAllSucceeded = false;
    if (node.state !== "succeeded" && node.state !== "cancelled") {
      requiredAllSucceededOrCancelled = false;
    }
    if (node.state === "cancelled") requiredCancelled = true;
  }
  if (requiredFailed) return "failed";
  if (requiredAllSucceeded) return "succeeded";
  if (requiredAllSucceededOrCancelled && requiredCancelled) return "cancelled";
  if (anyReady) return "waiting";
  return "created";
}

function freezeNode(node: WorkingNode): BoardDagNodeV1 {
  if (node.reason === undefined) {
    return Object.freeze({ id: node.id, state: node.state, optional: node.optional });
  }
  return Object.freeze({
    id: node.id,
    state: node.state,
    optional: node.optional,
    reason: node.reason,
  });
}

export function reduceBoardDagV1(input: unknown): BoardDagReduceResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const policyResult = classifyBoardFailurePolicyV1({
      failurePolicy: root.get("failurePolicy"),
    });
    if (policyResult.status === "error") return policyResult;
    const failurePolicy = policyResult.value.failurePolicy;
    const nodes = readNodes(root.get("nodes"));
    if (nodes === undefined) return invalid();
    const edges = readDependencies(root.get("dependencies"));
    if (edges === undefined) return invalid();
    const graph = buildGraph(nodes, edges);
    if (!isGraph(graph)) return graph;
    const seeds = collectSeeds(failurePolicy, nodes);
    const dependents = transitiveDependents(seeds, graph.outgoing);
    const rewritten = applyPolicy(failurePolicy, nodes, dependents);
    applyReadiness(nodes, graph, rewritten);
    const boardState = foldBoard(failurePolicy, nodes);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        failurePolicy,
        boardState,
        nodes: Object.freeze(nodes.map(freezeNode)),
      }),
    });
  } catch {
    return invalid();
  }
}
