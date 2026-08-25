import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  createModelNetworkHostInspect,
} from "./host-inspect.js";
import type {
  ModelNetworkCancelOutcomeV1,
  ModelNetworkCancelResultV1,
  ModelNetworkCancelValueV1,
  ModelNetworkHostCancelPort,
} from "../../core/ports/model-network-preparation.js";

const FACTORY_KEYS = Object.freeze(["profilePrepare", "inspectNative", "cancelNative"] as const);
const CANCEL_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "dispatchFingerprint",
  "reason",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "outcome",
  "dispatchKnown",
  "receiptDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "origin",
  "path",
  "url",
  "authorization",
] as const);
const REASONS = Object.freeze([
  "caller",
  "connect_timeout",
  "idle_timeout",
  "total_timeout",
] as const);
const OUTCOMES = Object.freeze([
  "cancelled_before_dispatch",
  "cancel_requested_after_dispatch",
  "already_terminal",
  "unknown",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): ModelNetworkCancelResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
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

function readDigest(value: unknown): `sha256:${string}` | undefined {
  return typeof value === "string" && DIGEST_PATTERN.test(value)
    ? value as `sha256:${string}`
    : undefined;
}

function projectCancel(input: unknown): ModelNetworkCancelValueV1 | undefined {
  const values = readClosedOwn(input, RECEIPT_KEYS);
  const outcome = values?.get("outcome");
  const dispatchKnown = values?.get("dispatchKnown");
  const receiptDigest = readDigest(values?.get("receiptDigest"));
  if (
    !values ||
    values.size !== 4 ||
    values.get("schemaVersion") !== 1 ||
    typeof outcome !== "string" ||
    !(OUTCOMES as readonly string[]).includes(outcome) ||
    typeof dispatchKnown !== "boolean" ||
    !receiptDigest
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    outcome: outcome as ModelNetworkCancelOutcomeV1,
    dispatchKnown,
    receiptDigest,
  });
}

export function createModelNetworkHostCancel(input: unknown): ModelNetworkHostCancelPort {
  const factory = readClosedOwn(input, FACTORY_KEYS);
  const profilePrepare = factory?.get("profilePrepare");
  const inspectNative = factory?.get("inspectNative");
  const cancelNative = factory?.get("cancelNative");
  if (!factory || typeof cancelNative !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const inspected = createModelNetworkHostInspect(Object.freeze({
    profilePrepare,
    inspectNative,
  }));
  const cancel = (raw: unknown): ModelNetworkCancelResultV1 => {
    const root = readClosedOwn(raw, CANCEL_KEYS);
    if (
      !root ||
      root.size !== 4 ||
      root.get("schemaVersion") !== 1
    ) {
      return invalid();
    }
    const attemptRef = decodeExactRefV1(root.get("attemptRef"), "attempt");
    const dispatchFingerprint = readDigest(root.get("dispatchFingerprint"));
    const reason = root.get("reason");
    if (
      attemptRef.status !== "ok" ||
      !dispatchFingerprint ||
      typeof reason !== "string" ||
      !(REASONS as readonly string[]).includes(reason)
    ) {
      return invalid();
    }
    let native: unknown;
    try {
      native = cancelNative(Object.freeze({
        schemaVersion: 1,
        attemptRef: attemptRef.value,
        dispatchFingerprint,
        reason,
      }));
    } catch {
      return invalid();
    }
    const value = projectCancel(native);
    if (!value) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value,
    });
  };
  return Object.freeze({
    prepare: inspected.prepare.bind(inspected),
    execute: inspected.execute.bind(inspected),
    inspect: inspected.inspect.bind(inspected),
    cancel,
  });
}
