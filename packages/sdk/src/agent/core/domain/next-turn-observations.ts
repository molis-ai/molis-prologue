import type { ExactRef } from "../../../kernel/identity.js";
import {
  copyExactRefForAgent,
  freezeDeep,
  readClosedDataObject,
  snapshotValue,
} from "./run.js";

export type NextTurnCallStateV1 =
  | "authorized"
  | "dispatching"
  | "observing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type NextTurnObservationEnvelopeV1 =
  | Readonly<{
    readonly schemaVersion: 1;
    readonly decision: "continue";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
    readonly observationRefs: readonly ExactRef<"tool-observation">[];
  }>
  | Readonly<{
    readonly schemaVersion: 1;
    readonly decision: "reconcile";
    readonly runRef: ExactRef<"agent-run">;
    readonly turnRef: ExactRef<"agent-turn">;
  }>;

export type NextTurnObservationErrorCodeV1 = "LOOP_PROTOCOL_VIOLATION" | "TOOL_OBSERVATION_INVALID";

export type NextTurnObservationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: NextTurnObservationEnvelopeV1 }>
  | Readonly<{ readonly status: "error"; readonly code: NextTurnObservationErrorCodeV1 }>;

type DecodedCallV1 = Readonly<{
  readonly ref: ExactRef<"tool-call">;
  readonly logicalIndex: number;
  readonly state: NextTurnCallStateV1;
}>;

type DecodedObservationV1 = Readonly<{
  readonly observationRef: ExactRef<"tool-observation">;
  readonly callRef: ExactRef<"tool-call">;
  readonly logicalIndex: number;
}>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "runRef", "turnRef", "calls", "observations"] as const);
const CALL_KEYS = Object.freeze(["ref", "logicalIndex", "state"] as const);
const OBSERVATION_KEYS = Object.freeze(["observationRef", "callRef", "logicalIndex"] as const);
const CALL_STATES = Object.freeze([
  "authorized",
  "dispatching",
  "observing",
  "succeeded",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);
const IN_FLIGHT = Object.freeze(["authorized", "dispatching", "observing"] as const);
const FORBIDDEN_KEYS = Object.freeze([
  "path",
  "url",
  "cwd",
  "argv",
  "callback",
  "execute",
  "dispatch",
  "fence",
  "grant",
  "hash",
  "fingerprint",
  "text",
  "body",
  "message",
  "prompt",
  "pending",
  "wait-input",
  "terminal",
  "model",
  "host",
  "fetch",
] as const);

function protocol(): NextTurnObservationResultV1 {
  return Object.freeze({ status: "error" as const, code: "LOOP_PROTOCOL_VIOLATION" as const });
}

function observationInvalid(): NextTurnObservationResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_OBSERVATION_INVALID" as const });
}

function ok(value: NextTurnObservationEnvelopeV1): NextTurnObservationResultV1 {
  return freezeDeep({ status: "ok" as const, value });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isCallState(value: unknown): value is NextTurnCallStateV1 {
  return typeof value === "string" && (CALL_STATES as readonly string[]).includes(value);
}

function isInFlight(state: NextTurnCallStateV1): boolean {
  return (IN_FLIGHT as readonly string[]).includes(state);
}

function isLogicalIndex(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1
  );
}

function refKey<K extends string>(ref: ExactRef<K>): string {
  return `${ref.kind}\u0000${ref.id}\u0000${ref.revision}`;
}

function hasForbiddenKey(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto === Array.prototype) {
      if (!Array.isArray(value)) return true;
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string") return true;
        if (key === "length") continue;
        if ((FORBIDDEN_KEYS as readonly string[]).includes(key)) return true;
      }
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

function readClosedArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function decodeCall(input: unknown): DecodedCallV1 | undefined {
  const snapshot = readClosedDataObject(input, CALL_KEYS);
  if (!snapshot) return undefined;
  const ref = copyExactRefForAgent(snapshotValue(snapshot, "ref"), "tool-call");
  const logicalIndex = snapshotValue(snapshot, "logicalIndex");
  const state = snapshotValue(snapshot, "state");
  if (!ref || !isLogicalIndex(logicalIndex) || !isCallState(state)) return undefined;
  return Object.freeze({ ref, logicalIndex, state });
}

function decodeObservation(input: unknown): DecodedObservationV1 | undefined {
  const snapshot = readClosedDataObject(input, OBSERVATION_KEYS);
  if (!snapshot) return undefined;
  const observationRef = copyExactRefForAgent(snapshotValue(snapshot, "observationRef"), "tool-observation");
  const callRef = copyExactRefForAgent(snapshotValue(snapshot, "callRef"), "tool-call");
  const logicalIndex = snapshotValue(snapshot, "logicalIndex");
  if (!observationRef || !callRef || !isLogicalIndex(logicalIndex)) return undefined;
  return Object.freeze({ observationRef, callRef, logicalIndex });
}

function hasDuplicateKeys(keys: readonly string[]): boolean {
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export function compileNextTurnObservationEnvelopeV1(input: unknown): NextTurnObservationResultV1 {
  try {
    if (hasForbiddenKey(input, new Set())) return protocol();
    const root = readClosedDataObject(input, ROOT_KEYS);
    if (!root || snapshotValue(root, "schemaVersion") !== 1) return protocol();
    const runRef = copyExactRefForAgent(snapshotValue(root, "runRef"), "agent-run");
    const turnRef = copyExactRefForAgent(snapshotValue(root, "turnRef"), "agent-turn");
    if (!runRef || !turnRef) return protocol();
    const rawCalls = readClosedArray(snapshotValue(root, "calls"));
    const rawObservations = readClosedArray(snapshotValue(root, "observations"));
    if (!rawCalls || !rawObservations || rawCalls.length < 1) return protocol();

    const calls: DecodedCallV1[] = [];
    let inFlight = false;
    let needsReconcile = false;
    for (const entry of rawCalls) {
      const call = decodeCall(entry);
      if (!call) return protocol();
      if (isInFlight(call.state)) inFlight = true;
      if (call.state === "reconciliation-required") needsReconcile = true;
      calls.push(call);
    }

    const observations: DecodedObservationV1[] = [];
    for (const entry of rawObservations) {
      const observation = decodeObservation(entry);
      if (!observation) return protocol();
      observations.push(observation);
    }

    if (inFlight) return protocol();
    if (needsReconcile) {
      return ok({
        schemaVersion: 1,
        decision: "reconcile",
        runRef,
        turnRef,
      });
    }

    if (
      hasDuplicateKeys(calls.map((call) => refKey(call.ref))) ||
      hasDuplicateKeys(calls.map((call) => String(call.logicalIndex))) ||
      hasDuplicateKeys(observations.map((row) => refKey(row.observationRef))) ||
      hasDuplicateKeys(observations.map((row) => refKey(row.callRef))) ||
      hasDuplicateKeys(observations.map((row) => String(row.logicalIndex)))
    ) {
      return observationInvalid();
    }

    const byRef = new Map<string, DecodedCallV1>();
    for (const call of calls) {
      byRef.set(refKey(call.ref), call);
    }

    const attached = new Map<string, DecodedObservationV1>();
    for (const observation of observations) {
      const call = byRef.get(refKey(observation.callRef));
      if (!call || call.logicalIndex !== observation.logicalIndex) return observationInvalid();
      if (call.state === "cancelled") return observationInvalid();
      attached.set(refKey(call.ref), observation);
    }

    const matched: DecodedObservationV1[] = [];
    for (const call of calls) {
      const observation = attached.get(refKey(call.ref));
      if (call.state === "cancelled") {
        if (observation) return observationInvalid();
        continue;
      }
      if (!observation) return observationInvalid();
      matched.push(observation);
    }

    matched.sort((left, right) => left.logicalIndex - right.logicalIndex);
    return ok({
      schemaVersion: 1,
      decision: "continue",
      runRef,
      turnRef,
      observationRefs: matched.map((row) => row.observationRef),
    });
  } catch {
    return protocol();
  }
}
