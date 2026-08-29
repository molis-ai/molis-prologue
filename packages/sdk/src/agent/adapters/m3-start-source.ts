import { resolveStartInputV1 } from "./resolve-start-input.js";
import {
  computeM3StartBootstrapDigestV1,
  type M3StartBootstrapRequestV1,
} from "../core/domain/m3-start.js";
import {
  createAgentResolutionError,
  type AgentResolutionError,
  type AgentResolutionReceiptV1,
} from "../core/domain/resolution-receipt.js";
import type { M3StartPrepareResultV1, M3StartSourceV1 } from "../core/ports/m3-start.js";

const FACTORY_REQUIRED = Object.freeze([
  "schemaVersion",
  "runtime",
  "ports",
  "layers",
  "session",
  "snapshots",
  "freezeByKind",
  "store",
  "clock",
  "capabilityContextDigest",
]);
const PREPARE_REQUIRED = Object.freeze(["schemaVersion", "startInput"]);
const PREPARE_OPTIONAL = Object.freeze(["signal"]);

function isOrdinaryObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function failInvalid(reasonCode: "unknown_key" | "missing_field" | "invalid_value" | "invalid_shape", field: string): AgentResolutionError {
  return createAgentResolutionError({
    code: "AGENT_INPUT_INVALID",
    reasonCode,
    field,
  });
}

function closedOwnKeys(value: unknown): { keys: string[]; values: Map<string, unknown> } | AgentResolutionError {
  if (!isOrdinaryObject(value)) return failInvalid("invalid_shape", "/input");
  const keys: string[] = [];
  const values = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return failInvalid("invalid_shape", "/input");
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return failInvalid("invalid_shape", "/input");
    }
    if (descriptor.value === undefined) return failInvalid("invalid_shape", "/input");
    keys.push(key);
    values.set(key, descriptor.value);
  }
  return { keys, values };
}

function firstExtra(keys: readonly string[], allowed: ReadonlySet<string>): string | undefined {
  let extra: string | undefined;
  for (const key of keys) {
    if (!allowed.has(key) && (extra === undefined || key < extra)) extra = key;
  }
  return extra;
}

function firstMissing(values: Map<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!values.has(name)) return name;
  }
  return undefined;
}

function requireSchemaVersion(values: Map<string, unknown>): AgentResolutionError | undefined {
  if (!values.has("schemaVersion")) return undefined;
  const schemaVersion = values.get("schemaVersion");
  if (schemaVersion !== 1) return failInvalid("invalid_value", "/input/schemaVersion");
  return undefined;
}

function readClosed(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Map<string, unknown> | AgentResolutionError {
  const closed = closedOwnKeys(value);
  if (!("keys" in closed)) return closed;
  const extra = firstExtra(closed.keys, new Set([...required, ...optional]));
  if (extra !== undefined) return failInvalid("unknown_key", `/input/${extra}`);
  const schemaError = requireSchemaVersion(closed.values);
  if (schemaError) return schemaError;
  const missing = firstMissing(closed.values, required);
  if (missing !== undefined) return failInvalid("missing_field", `/input/${missing}`);
  return closed.values;
}

function captureIdentity<T>(value: unknown): T {
  return value as T;
}

export function createM3StartSourceV1(input: unknown): M3StartSourceV1 {
  const closed = readClosed(input, FACTORY_REQUIRED);
  if (!(closed instanceof Map)) throw closed;
  const captured = Object.freeze({
    runtime: captureIdentity(closed.get("runtime")),
    ports: captureIdentity(closed.get("ports")),
    layers: captureIdentity(closed.get("layers")),
    session: captureIdentity(closed.get("session")),
    snapshots: captureIdentity(closed.get("snapshots")),
    freezeByKind: captureIdentity(closed.get("freezeByKind")),
    store: captureIdentity(closed.get("store")),
    clock: captureIdentity(closed.get("clock")),
    capabilityContextDigest: captureIdentity(closed.get("capabilityContextDigest")),
  });
  return Object.freeze({
    async prepare(prepareInput: unknown): Promise<M3StartPrepareResultV1> {
      const decoded = readClosed(prepareInput, PREPARE_REQUIRED, PREPARE_OPTIONAL);
      if (!(decoded instanceof Map)) return { status: "rejected", error: decoded };
      const envelope: Record<string, unknown> = {
        schemaVersion: 1,
        startInput: decoded.get("startInput"),
        runtime: captured.runtime,
        ports: captured.ports,
        layers: captured.layers,
        session: captured.session,
        snapshots: captured.snapshots,
        freezeByKind: captured.freezeByKind,
        store: captured.store,
        clock: captured.clock,
        capabilityContextDigest: captured.capabilityContextDigest,
      };
      if (decoded.has("signal")) envelope.signal = decoded.get("signal");
      const resolved = await resolveStartInputV1(Object.freeze(envelope));
      if (resolved.status !== "committed") {
        return { status: "rejected", error: resolved.error };
      }
      return materializeBootstrap(resolved.receipt, decoded.get("startInput"));
    },
  });
}

function materializeBootstrap(
  receipt: AgentResolutionReceiptV1,
  startInput: unknown,
): M3StartPrepareResultV1 {
  const idempotencyKey = isOrdinaryObject(startInput) ? startInput.idempotencyKey : undefined;
  if (typeof idempotencyKey !== "string") {
    return {
      status: "rejected",
      error: failInvalid("invalid_value", "/input/startInput/idempotencyKey"),
    };
  }
  const digest = computeM3StartBootstrapDigestV1({
    receiptRef: receipt.ref,
    sessionRef: receipt.sessionRef,
    idempotencyKey,
    receiptFingerprint: receipt.receiptFingerprint,
  });
  if (typeof digest !== "string") {
    return { status: "rejected", error: digest };
  }
  const bootstrap: M3StartBootstrapRequestV1 = Object.freeze({
    schemaVersion: 1,
    kind: "m3-start-bootstrap",
    receipt,
    sessionRef: receipt.sessionRef,
    idempotencyKey,
    compositionRef: receipt.ref,
    receiptFingerprint: receipt.receiptFingerprint,
    bootstrapDigest: digest,
  });
  return { status: "prepared", bootstrap };
}
