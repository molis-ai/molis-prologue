import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import {
  createStrategyCoreGateProjectionV1,
  type StrategyCoreGateErrorCodeV1,
} from "./strategy-core-gate.js";
import type { StrategySlotIdV1 } from "./strategy-resolution.js";

export type StrategyCoreGateInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly gateProfile: "runtime-1.0-core";
  readonly coreProfileDigest: `sha256:${string}`;
  readonly strategyResolutionFingerprint: `sha256:${string}`;
  readonly effectiveSlots: readonly StrategySlotIdV1[];
  readonly unavailableSlots: readonly StrategySlotIdV1[];
  readonly inputDigest: `sha256:${string}`;
}>;

export type StrategyCoreGateInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyCoreGateInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyCoreGateErrorCodeV1 }>;

const TEXT_ENCODER = new TextEncoder();
const GATE_TAG = "prologue-strategy-core-gate-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function registryInvalid(): StrategyCoreGateInputResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_REGISTRY_INVALID" as const });
}

function digestOf(tag: string, payload: Uint8Array): `sha256:${string}` {
  const prefix = TEXT_ENCODER.encode(tag);
  const combined = new Uint8Array(prefix.byteLength + payload.byteLength);
  combined.set(prefix, 0);
  combined.set(payload, prefix.byteLength);
  return sha256Digest(combined);
}

export function createStrategyCoreGateInputV1(input: unknown): StrategyCoreGateInputResultV1 {
  try {
    const projected = createStrategyCoreGateProjectionV1(input);
    if (projected.status !== "ok") return projected;
    const canonical = Object.freeze({
      schemaVersion: 1 as const,
      gateProfile: projected.value.gateProfile,
      coreProfileDigest: projected.value.coreProfileDigest,
      strategyResolutionFingerprint: projected.value.strategyResolutionFingerprint,
      effectiveSlots: projected.value.effectiveSlots.slice(),
      unavailableSlots: projected.value.unavailableSlots.slice(),
    });
    const encoded = encodeCanonicalJsonValueV1(Object.freeze({
      schemaVersion: 1,
      value: canonical,
      limits: ENCODE_LIMITS,
    }));
    if (encoded.status !== "valid") return registryInvalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        gateProfile: projected.value.gateProfile,
        coreProfileDigest: projected.value.coreProfileDigest,
        strategyResolutionFingerprint: projected.value.strategyResolutionFingerprint,
        effectiveSlots: projected.value.effectiveSlots,
        unavailableSlots: projected.value.unavailableSlots,
        inputDigest: digestOf(GATE_TAG, encoded.bytes),
      }),
    });
  } catch {
    return registryInvalid();
  }
}
