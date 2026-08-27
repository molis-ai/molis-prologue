import type { ExactRef } from "../../../kernel/identity.js";
import type { AgentBudgetAccountingV1 } from "./budget-accounting.js";
import {
  AGENT_RUN_STATES,
  AGENT_TURN_STATES,
  copyExactRefForAgent,
  freezeDeep,
  readClosedDataObject,
  snapshotValue,
  type AgentRunState,
  type AgentTurnState,
} from "./run.js";

export type AgentEventKindV1 =
  | "run-state"
  | "turn-state"
  | "text-delta"
  | "reasoning-metadata"
  | "tool-call"
  | "tool-observation"
  | "budget"
  | "result-ref"
  | "source-event-unknown";

export type AgentEventV1 =
  | Readonly<{
    readonly kind: "run-state";
    readonly runRef: ExactRef<"agent-run">;
    readonly state: AgentRunState;
  }>
  | Readonly<{
    readonly kind: "turn-state";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
    readonly state: AgentTurnState;
  }>
  | Readonly<{
    readonly kind: "text-delta" | "reasoning-metadata";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
    readonly size: number;
  }>
  | Readonly<{
    readonly kind: "tool-call";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
    readonly toolRef: ExactRef<"tool">;
    readonly index: number;
  }>
  | Readonly<{
    readonly kind: "tool-observation";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
    readonly observationRef: ExactRef<"tool-observation">;
    readonly index: number;
  }>
  | Readonly<{
    readonly kind: "budget";
    readonly runRef: ExactRef<"agent-run">;
    readonly accounting: AgentBudgetAccountingV1;
  }>
  | Readonly<{
    readonly kind: "result-ref";
    readonly runRef: ExactRef<"agent-run">;
    readonly resultRef: ExactRef<"result-resource">;
  }>
  | Readonly<{
    readonly kind: "source-event-unknown";
    readonly runRef: ExactRef<"agent-run">;
  }>;

export type AgentEventResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentEventV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EVENT_INPUT_INVALID" }>;

const ALLOWED_KINDS = Object.freeze([
  "run-state",
  "turn-state",
  "text-delta",
  "reasoning-metadata",
  "tool-call",
  "tool-observation",
  "budget",
  "result-ref",
  "source-event-unknown",
] as const);

const FORBIDDEN_KEYS = Object.freeze([
  "message",
  "prompt",
  "userMessage",
  "text",
  "delta",
  "path",
  "secret",
  "reasoning",
  "body",
  "pending",
  "sequence",
  "cursor",
]);

const ACCOUNTING = Object.freeze(["settled", "estimated", "uncertain"] as const);

function invalid(): AgentEventResultV1 {
  return Object.freeze({ status: "error" as const, code: "EVENT_INPUT_INVALID" as const });
}

function ok(value: AgentEventV1): AgentEventResultV1 {
  return freezeDeep({ status: "ok" as const, value });
}

function isAllowedKind(value: unknown): value is AgentEventKindV1 {
  return typeof value === "string" && (ALLOWED_KINDS as readonly string[]).includes(value);
}

function isRunState(value: unknown): value is AgentRunState {
  return typeof value === "string" && (AGENT_RUN_STATES as readonly string[]).includes(value);
}

function isTurnState(value: unknown): value is AgentTurnState {
  return typeof value === "string" && (AGENT_TURN_STATES as readonly string[]).includes(value);
}

function isAccounting(value: unknown): value is AgentBudgetAccountingV1 {
  return typeof value === "string" && (ACCOUNTING as readonly string[]).includes(value);
}

function isNonNegInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasForbiddenKey(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return true;
  seen.add(value);
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto === Array.prototype) {
      if (!Array.isArray(value)) return true;
      for (const item of value) {
        if (hasForbiddenKey(item, seen)) return true;
      }
      return false;
    }
    if (proto !== Object.prototype) return true;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return true;
      if ((FORBIDDEN_KEYS as readonly string[]).includes(key)) return true;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return true;
      }
      if (hasForbiddenKey(descriptor.value, seen)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function projectRunState(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "state"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const state = snapshotValue(snapshot, "state");
  if (!runRef || !isRunState(state)) return undefined;
  return Object.freeze({ kind: "run-state" as const, runRef, state });
}

function projectTurnState(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "turnRef", "state"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const turnRef = copyExactRefForAgent(snapshotValue(snapshot, "turnRef"), "agent-turn");
  const state = snapshotValue(snapshot, "state");
  if (!runRef || !turnRef || !isTurnState(state)) return undefined;
  return Object.freeze({ kind: "turn-state" as const, runRef, turnRef, state });
}

function projectSized(
  input: unknown,
  kind: "text-delta" | "reasoning-metadata",
): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "turnRef", "size"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const turnRef = copyExactRefForAgent(snapshotValue(snapshot, "turnRef"), "agent-turn");
  const size = snapshotValue(snapshot, "size");
  if (!runRef || !turnRef || !isNonNegInt(size)) return undefined;
  return Object.freeze({ kind, runRef, turnRef, size });
}

function projectToolCall(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "turnRef", "toolRef", "index"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const turnRef = copyExactRefForAgent(snapshotValue(snapshot, "turnRef"), "agent-turn");
  const toolRef = copyExactRefForAgent(snapshotValue(snapshot, "toolRef"), "tool");
  const index = snapshotValue(snapshot, "index");
  if (!runRef || !turnRef || !toolRef || !isNonNegInt(index)) return undefined;
  return Object.freeze({ kind: "tool-call" as const, runRef, turnRef, toolRef, index });
}

function projectObservation(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "turnRef", "observationRef", "index"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const turnRef = copyExactRefForAgent(snapshotValue(snapshot, "turnRef"), "agent-turn");
  const observationRef = copyExactRefForAgent(snapshotValue(snapshot, "observationRef"), "tool-observation");
  const index = snapshotValue(snapshot, "index");
  if (!runRef || !turnRef || !observationRef || !isNonNegInt(index)) return undefined;
  return Object.freeze({
    kind: "tool-observation" as const,
    runRef,
    turnRef,
    observationRef,
    index,
  });
}

function projectBudget(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "accounting"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const accounting = snapshotValue(snapshot, "accounting");
  if (!runRef || !isAccounting(accounting)) return undefined;
  return Object.freeze({ kind: "budget" as const, runRef, accounting });
}

function projectResultRef(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef", "resultRef"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  const resultRef = copyExactRefForAgent(snapshotValue(snapshot, "resultRef"), "result-resource");
  if (!runRef || !resultRef) return undefined;
  return Object.freeze({ kind: "result-ref" as const, runRef, resultRef });
}

function projectUnknown(input: unknown): AgentEventV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "runRef"]);
  if (!snapshot) return undefined;
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!runRef) return undefined;
  return Object.freeze({ kind: "source-event-unknown" as const, runRef });
}

export function projectAgentEventV1(input: unknown): AgentEventResultV1 {
  try {
    if (hasForbiddenKey(input, new Set())) return invalid();
    const kindSnapshot = readClosedDataObject(input, ["kind"], [
      "runRef",
      "state",
      "turnRef",
      "size",
      "toolRef",
      "observationRef",
      "index",
      "accounting",
      "resultRef",
    ]);
    const kind = kindSnapshot ? snapshotValue(kindSnapshot, "kind") : undefined;
    if (kind === "pending" || !isAllowedKind(kind)) return invalid();
    let projected: AgentEventV1 | undefined;
    if (kind === "run-state") projected = projectRunState(input);
    else if (kind === "turn-state") projected = projectTurnState(input);
    else if (kind === "text-delta" || kind === "reasoning-metadata") projected = projectSized(input, kind);
    else if (kind === "tool-call") projected = projectToolCall(input);
    else if (kind === "tool-observation") projected = projectObservation(input);
    else if (kind === "budget") projected = projectBudget(input);
    else if (kind === "result-ref") projected = projectResultRef(input);
    else projected = projectUnknown(input);
    return projected ? ok(projected) : invalid();
  } catch {
    return invalid();
  }
}
