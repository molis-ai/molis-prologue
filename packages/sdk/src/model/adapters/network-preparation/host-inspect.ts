import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  createModelNetworkHostPrepare,
} from "./host-prepare.js";
import type {
  ModelNetworkHostInspectPort,
  ModelNetworkInspectReasonV1,
  ModelNetworkInspectResultV1,
  ModelNetworkInspectTerminalV1,
  ModelNetworkInspectValueV1,
} from "../../core/ports/model-network-preparation.js";

const FACTORY_KEYS = Object.freeze(["profilePrepare", "inspectNative"] as const);
const INSPECT_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "dispatchFingerprint",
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
  "HOST_RESPONSE_LOST",
  "HOST_RESTARTED",
  "DISPATCH_STATE_AMBIGUOUS",
  "STREAM_STATE_LOST",
  "HOST_CONTRACT_VIOLATION",
] as const);
const TERMINALS = Object.freeze(["ended", "failed", "cancelled"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function invalid(): ModelNetworkInspectResultV1 {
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

function projectInspection(input: unknown): ModelNetworkInspectValueV1 | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const status = Object.getOwnPropertyDescriptor(input, "status")?.value;
  if (status === "known_not_dispatched") {
    const values = readClosedOwn(input, ["schemaVersion", "status", "receiptDigest"]);
    const receiptDigest = readDigest(values?.get("receiptDigest"));
    if (!values || values.get("schemaVersion") !== 1 || !receiptDigest) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "known_not_dispatched" as const,
      receiptDigest,
    });
  }
  if (status === "active") {
    const values = readClosedOwn(input, [
      "schemaVersion",
      "status",
      "dispatchReceiptRef",
      "receiptDigest",
    ]);
    const receiptDigest = readDigest(values?.get("receiptDigest"));
    const dispatchReceiptRef = decodeExactRefV1(
      values?.get("dispatchReceiptRef"),
      "model-network-dispatch",
    );
    if (
      !values ||
      values.get("schemaVersion") !== 1 ||
      !receiptDigest ||
      dispatchReceiptRef.status !== "ok"
    ) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "active" as const,
      dispatchReceiptRef: dispatchReceiptRef.value,
      receiptDigest,
    });
  }
  if (status === "dispatched_terminal") {
    const values = readClosedOwn(input, [
      "schemaVersion",
      "status",
      "dispatchReceiptRef",
      "terminal",
      "receiptDigest",
    ]);
    const terminal = values?.get("terminal");
    const receiptDigest = readDigest(values?.get("receiptDigest"));
    const dispatchReceiptRef = decodeExactRefV1(
      values?.get("dispatchReceiptRef"),
      "model-network-dispatch",
    );
    if (
      !values ||
      values.get("schemaVersion") !== 1 ||
      !receiptDigest ||
      dispatchReceiptRef.status !== "ok" ||
      typeof terminal !== "string" ||
      !(TERMINALS as readonly string[]).includes(terminal)
    ) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched_terminal" as const,
      dispatchReceiptRef: dispatchReceiptRef.value,
      terminal: terminal as ModelNetworkInspectTerminalV1,
      receiptDigest,
    });
  }
  if (status === "unknown") {
    const values = readClosedOwn(input, [
      "schemaVersion",
      "status",
      "reasonCode",
      "receiptDigest",
    ]);
    const reasonCode = values?.get("reasonCode");
    if (
      !values ||
      values.get("schemaVersion") !== 1 ||
      typeof reasonCode !== "string" ||
      !(REASONS as readonly string[]).includes(reasonCode)
    ) {
      return undefined;
    }
    const body: {
      schemaVersion: 1;
      status: "unknown";
      reasonCode: ModelNetworkInspectReasonV1;
      receiptDigest?: `sha256:${string}`;
    } = {
      schemaVersion: 1,
      status: "unknown",
      reasonCode: reasonCode as ModelNetworkInspectReasonV1,
    };
    if (values.has("receiptDigest")) {
      const receiptDigest = readDigest(values.get("receiptDigest"));
      if (!receiptDigest) return undefined;
      body.receiptDigest = receiptDigest;
    }
    return Object.freeze(body);
  }
  return undefined;
}

export function createModelNetworkHostInspect(input: unknown): ModelNetworkHostInspectPort {
  const factory = readClosedOwn(input, FACTORY_KEYS);
  const profilePrepare = factory?.get("profilePrepare");
  const inspectNative = factory?.get("inspectNative");
  if (!factory || typeof inspectNative !== "function") {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const prepared = createModelNetworkHostPrepare(Object.freeze({ profilePrepare }));
  const inspect = (raw: unknown): ModelNetworkInspectResultV1 => {
    const root = readClosedOwn(raw, INSPECT_KEYS);
    if (
      !root ||
      root.size !== 3 ||
      root.get("schemaVersion") !== 1
    ) {
      return invalid();
    }
    const attemptRef = decodeExactRefV1(root.get("attemptRef"), "attempt");
    const dispatchFingerprint = readDigest(root.get("dispatchFingerprint"));
    if (attemptRef.status !== "ok" || !dispatchFingerprint) return invalid();
    let native: unknown;
    try {
      native = inspectNative(Object.freeze({
        schemaVersion: 1,
        attemptRef: attemptRef.value,
        dispatchFingerprint,
      }));
    } catch {
      return invalid();
    }
    const value = projectInspection(native);
    if (!value) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value,
    });
  };
  return Object.freeze({
    prepare: prepared.prepare.bind(prepared),
    execute: prepared.execute.bind(prepared),
    inspect,
  });
}
