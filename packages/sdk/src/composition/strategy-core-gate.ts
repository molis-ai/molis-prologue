import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import type {
  ExactRefV1,
  StrategyEffectiveRowV1,
  StrategyFallbackRowV1,
  StrategyRequestedRowV1,
  StrategyResolutionReceiptV1,
  StrategySlotIdV1,
  StrategyUnavailableRowV1,
} from "./strategy-resolution.js";

export type StrategyCoreGateErrorCodeV1 =
  | "STRATEGY_REGISTRY_INVALID"
  | "STRATEGY_PROFILE_SCOPE_MISMATCH"
  | "CORE_RELEASE_PROFILE_INVALID";

export type StrategyCoreGateProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly gateProfile: "runtime-1.0-core";
  readonly coreProfileDigest: `sha256:${string}`;
  readonly strategyResolutionFingerprint: `sha256:${string}`;
  readonly effectiveSlots: readonly StrategySlotIdV1[];
  readonly unavailableSlots: readonly StrategySlotIdV1[];
}>;

export type StrategyCoreGateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyCoreGateProjectionV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyCoreGateErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["receipt", "coreProfile", "coreProfileDigest"] as const);
const PROFILE_KEYS = Object.freeze([
  "schemaVersion",
  "profileId",
  "profileRevision",
  "status",
  "requirementsVersion",
  "requirementIds",
  "blockingDecisionRefs",
] as const);
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "runtimeInstanceId",
  "runRef",
  "preset",
  "registryDigest",
  "capabilityTruthDigest",
  "requested",
  "effective",
  "unavailable",
  "fallbacks",
  "hardBoundaryDigest",
  "fingerprint",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const REQUESTED_KEYS = Object.freeze(["slot", "source", "strategyRef"] as const);
const EFFECTIVE_KEYS = Object.freeze([
  "slot",
  "strategyRef",
  "ownerItemId",
  "version",
  "fingerprint",
  "source",
] as const);
const UNAVAILABLE_KEYS = Object.freeze(["slot", "reasonCode"] as const);
const FALLBACK_KEYS = Object.freeze([
  "slot",
  "primaryRef",
  "fallbackRef",
  "triggers",
  "onErrorCodes",
] as const);
const SLOTS = Object.freeze([
  "agent-loop-driver",
  "background-scheduler",
  "compaction",
  "context-pack-assembler",
  "model-resolution",
  "refinement",
  "taskboard-plan-ingestion",
  "tool-scheduler",
  "ui-control",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const RECEIPT_TAG = "prologue-strategy-resolution-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function registryInvalid(): StrategyCoreGateResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_REGISTRY_INVALID" as const });
}

function scopeMismatch(): StrategyCoreGateResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_PROFILE_SCOPE_MISMATCH" as const });
}

function profileInvalid(): StrategyCoreGateResultV1 {
  return Object.freeze({ status: "error" as const, code: "CORE_RELEASE_PROFILE_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSafeRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2147483647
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
      if (typeof key !== "string" || !allowSet.has(key)) return undefined;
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

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const values: unknown[] = [];
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return undefined;
    values.push(input[index]);
  }
  return values;
}

function readExactRef<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRefV1<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (
    kind !== expectedKind ||
    typeof id !== "string" ||
    utf8Len(id) < 1 ||
    utf8Len(id) > 256 ||
    !ID_PATTERN.test(id) ||
    !isSafeRevision(revision)
  ) {
    return undefined;
  }
  if (typeof expectedKind !== "string" || utf8Len(expectedKind) > 64 || !KIND_PATTERN.test(expectedKind)) {
    return undefined;
  }
  return Object.freeze({ kind: expectedKind, id, revision });
}

function isSlot(value: unknown): value is StrategySlotIdV1 {
  return typeof value === "string" && (SLOTS as readonly string[]).includes(value);
}

function readStringList(input: unknown): readonly string[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const values: string[] = [];
  for (const row of rows) {
    if (typeof row !== "string" || utf8Len(row) < 1 || utf8Len(row) > 64) return undefined;
    values.push(row);
  }
  return Object.freeze(values);
}

function readRequested(input: unknown): readonly StrategyRequestedRowV1[] | undefined {
  const rows = readDenseArray(input);
  if (!rows || rows.length !== 9) return undefined;
  const values: StrategyRequestedRowV1[] = [];
  for (const row of rows) {
    const parsed = readClosedOwn(row, REQUESTED_KEYS);
    if (!parsed || !parsed.has("slot") || !parsed.has("source")) return undefined;
    const slot = parsed.get("slot");
    const source = parsed.get("source");
    if (
      !isSlot(slot) ||
      (source !== "explicit" && source !== "runtime_default" && source !== "standard")
    ) {
      return undefined;
    }
    const body: {
      slot: StrategySlotIdV1;
      source: "explicit" | "runtime_default" | "standard";
      strategyRef?: ExactRefV1<"strategy">;
    } = { slot, source };
    if (parsed.has("strategyRef")) {
      const strategyRef = readExactRef(parsed.get("strategyRef"), "strategy");
      if (!strategyRef) return undefined;
      body.strategyRef = strategyRef;
    }
    values.push(Object.freeze(body));
  }
  return Object.freeze(values);
}

function readEffective(input: unknown): readonly StrategyEffectiveRowV1[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const values: StrategyEffectiveRowV1[] = [];
  for (const row of rows) {
    const parsed = readClosedOwn(row, EFFECTIVE_KEYS);
    if (
      !parsed ||
      !parsed.has("slot") ||
      !parsed.has("strategyRef") ||
      !parsed.has("ownerItemId") ||
      !parsed.has("version") ||
      !parsed.has("fingerprint") ||
      !parsed.has("source")
    ) {
      return undefined;
    }
    const slot = parsed.get("slot");
    const source = parsed.get("source");
    const strategyRef = readExactRef(parsed.get("strategyRef"), "strategy");
    const ownerItemId = parsed.get("ownerItemId");
    const version = parsed.get("version");
    const fingerprint = parsed.get("fingerprint");
    if (
      !isSlot(slot) ||
      !strategyRef ||
      typeof ownerItemId !== "string" ||
      typeof version !== "string" ||
      typeof fingerprint !== "string" ||
      !DIGEST_PATTERN.test(fingerprint) ||
      (
        source !== "explicit" &&
        source !== "runtime_default" &&
        source !== "standard" &&
        source !== "declared_fallback"
      )
    ) {
      return undefined;
    }
    values.push(Object.freeze({
      slot,
      strategyRef,
      ownerItemId: ownerItemId as StrategyEffectiveRowV1["ownerItemId"],
      version,
      fingerprint: fingerprint as `sha256:${string}`,
      source,
    }));
  }
  return Object.freeze(values);
}

function readUnavailable(input: unknown): readonly StrategyUnavailableRowV1[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const values: StrategyUnavailableRowV1[] = [];
  for (const row of rows) {
    const parsed = readClosedOwn(row, UNAVAILABLE_KEYS);
    if (!parsed || !parsed.has("slot") || parsed.get("reasonCode") !== "STRATEGY_UNAVAILABLE") {
      return undefined;
    }
    const slot = parsed.get("slot");
    if (!isSlot(slot)) return undefined;
    values.push(Object.freeze({ slot, reasonCode: "STRATEGY_UNAVAILABLE" as const }));
  }
  return Object.freeze(values);
}

function readFallbacks(input: unknown): readonly StrategyFallbackRowV1[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const values: StrategyFallbackRowV1[] = [];
  for (const row of rows) {
    const parsed = readClosedOwn(row, FALLBACK_KEYS);
    if (
      !parsed ||
      !parsed.has("slot") ||
      !parsed.has("primaryRef") ||
      !parsed.has("fallbackRef") ||
      !parsed.has("triggers") ||
      !parsed.has("onErrorCodes")
    ) {
      return undefined;
    }
    const slot = parsed.get("slot");
    const primaryRef = readExactRef(parsed.get("primaryRef"), "strategy");
    const fallbackRef = readExactRef(parsed.get("fallbackRef"), "strategy");
    const triggers = readDenseArray(parsed.get("triggers"));
    const onErrorCodes = readStringList(parsed.get("onErrorCodes"));
    if (!isSlot(slot) || !primaryRef || !fallbackRef || !triggers || !onErrorCodes) return undefined;
    const frozenTriggers: ("preflight_unavailable" | "execution_failure")[] = [];
    for (const trigger of triggers) {
      if (trigger !== "preflight_unavailable" && trigger !== "execution_failure") return undefined;
      frozenTriggers.push(trigger);
    }
    values.push(Object.freeze({
      slot,
      primaryRef,
      fallbackRef,
      triggers: Object.freeze(frozenTriggers),
      onErrorCodes,
    }));
  }
  return Object.freeze(values);
}

function digestOf(tag: string, payload: Uint8Array): `sha256:${string}` {
  const prefix = TEXT_ENCODER.encode(tag);
  const combined = new Uint8Array(prefix.byteLength + payload.byteLength);
  combined.set(prefix, 0);
  combined.set(payload, prefix.byteLength);
  return sha256Digest(combined);
}

function verifyReceipt(input: unknown): StrategyResolutionReceiptV1 | undefined {
  const values = readClosedOwn(input, RECEIPT_KEYS);
  if (
    !values ||
    values.get("schemaVersion") !== 1 ||
    values.get("preset") !== "standard" ||
    typeof values.get("runtimeInstanceId") !== "string" ||
    typeof values.get("registryDigest") !== "string" ||
    typeof values.get("capabilityTruthDigest") !== "string" ||
    typeof values.get("hardBoundaryDigest") !== "string" ||
    typeof values.get("fingerprint") !== "string"
  ) {
    return undefined;
  }
  const runtimeInstanceId = values.get("runtimeInstanceId") as string;
  const registryDigest = values.get("registryDigest") as string;
  const capabilityTruthDigest = values.get("capabilityTruthDigest") as string;
  const hardBoundaryDigest = values.get("hardBoundaryDigest") as string;
  const fingerprint = values.get("fingerprint") as string;
  if (
    utf8Len(runtimeInstanceId) < 1 ||
    utf8Len(runtimeInstanceId) > 256 ||
    !INSTANCE_PATTERN.test(runtimeInstanceId) ||
    !DIGEST_PATTERN.test(registryDigest) ||
    !DIGEST_PATTERN.test(capabilityTruthDigest) ||
    !DIGEST_PATTERN.test(hardBoundaryDigest) ||
    !DIGEST_PATTERN.test(fingerprint)
  ) {
    return undefined;
  }
  const ref = readExactRef(values.get("ref"), "strategy-resolution");
  const runRef = readExactRef(values.get("runRef"), "agent-run");
  const requested = readRequested(values.get("requested"));
  const effective = readEffective(values.get("effective"));
  const unavailable = readUnavailable(values.get("unavailable"));
  const fallbacks = readFallbacks(values.get("fallbacks"));
  if (!ref || !runRef || !requested || !effective || !unavailable || !fallbacks) return undefined;
  if (effective.length + unavailable.length !== 9) return undefined;
  const canonical = Object.freeze({
    schemaVersion: 1 as const,
    runtimeInstanceId,
    runRef: Object.freeze({ kind: runRef.kind, id: runRef.id, revision: runRef.revision }),
    preset: "standard" as const,
    registryDigest,
    capabilityTruthDigest,
    requested: requested.map((row) => {
      const body: Record<string, unknown> = { slot: row.slot, source: row.source };
      if (row.strategyRef !== undefined) {
        body.strategyRef = {
          kind: row.strategyRef.kind,
          id: row.strategyRef.id,
          revision: row.strategyRef.revision,
        };
      }
      return Object.freeze(body);
    }),
    effective: effective.map((row) => Object.freeze({
      slot: row.slot,
      strategyRef: {
        kind: row.strategyRef.kind,
        id: row.strategyRef.id,
        revision: row.strategyRef.revision,
      },
      ownerItemId: row.ownerItemId,
      version: row.version,
      fingerprint: row.fingerprint,
      source: row.source,
    })),
    unavailable: unavailable.map((row) => Object.freeze({
      slot: row.slot,
      reasonCode: row.reasonCode,
    })),
    fallbacks: fallbacks.map((row) => Object.freeze({
      slot: row.slot,
      primaryRef: {
        kind: row.primaryRef.kind,
        id: row.primaryRef.id,
        revision: row.primaryRef.revision,
      },
      fallbackRef: {
        kind: row.fallbackRef.kind,
        id: row.fallbackRef.id,
        revision: row.fallbackRef.revision,
      },
      triggers: row.triggers.slice(),
      onErrorCodes: row.onErrorCodes.slice(),
    })),
    hardBoundaryDigest,
  });
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: canonical,
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") return undefined;
  const expected = digestOf(RECEIPT_TAG, encoded.bytes);
  const hex = expected.slice("sha256:".length);
  if (fingerprint !== expected || ref.id !== `sr_${hex}` || ref.revision !== 1) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    runtimeInstanceId,
    runRef,
    preset: "standard" as const,
    registryDigest: registryDigest as `sha256:${string}`,
    capabilityTruthDigest: capabilityTruthDigest as `sha256:${string}`,
    requested,
    effective,
    unavailable,
    fallbacks,
    hardBoundaryDigest: hardBoundaryDigest as `sha256:${string}`,
    fingerprint: fingerprint as `sha256:${string}`,
  });
}

export function createStrategyCoreGateProjectionV1(
  input: unknown,
): StrategyCoreGateResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("receipt") || !root.has("coreProfile") || !root.has("coreProfileDigest")) {
      return registryInvalid();
    }
    const coreProfileDigest = root.get("coreProfileDigest");
    if (typeof coreProfileDigest !== "string" || !DIGEST_PATTERN.test(coreProfileDigest)) {
      return profileInvalid();
    }
    const profile = readClosedOwn(root.get("coreProfile"), PROFILE_KEYS);
    if (
      !profile ||
      !profile.has("schemaVersion") ||
      !profile.has("profileId") ||
      !profile.has("profileRevision") ||
      !profile.has("status") ||
      !profile.has("requirementsVersion") ||
      !profile.has("requirementIds") ||
      !profile.has("blockingDecisionRefs")
    ) {
      return profileInvalid();
    }
    if (profile.get("schemaVersion") !== "1.0.0") return profileInvalid();
    if (!isSafeRevision(profile.get("profileRevision"))) return profileInvalid();
    const requirementsVersion = profile.get("requirementsVersion");
    if (
      typeof requirementsVersion !== "string" ||
      utf8Len(requirementsVersion) < 1 ||
      utf8Len(requirementsVersion) > 64
    ) {
      return profileInvalid();
    }
    if (
      readStringList(profile.get("requirementIds")) === undefined ||
      readStringList(profile.get("blockingDecisionRefs")) === undefined
    ) {
      return profileInvalid();
    }
    if (profile.get("profileId") !== "runtime-1.0-core" || profile.get("status") !== "frozen") {
      return scopeMismatch();
    }
    const receipt = verifyReceipt(root.get("receipt"));
    if (!receipt) return registryInvalid();
    const seen = new Set<string>();
    const effectiveSlots: StrategySlotIdV1[] = [];
    for (const slot of SLOTS) {
      if (receipt.effective.some((row) => row.slot === slot)) {
        effectiveSlots.push(slot);
        seen.add(slot);
      }
    }
    const unavailableSlots: StrategySlotIdV1[] = [];
    for (const slot of SLOTS) {
      if (receipt.unavailable.some((row) => row.slot === slot)) {
        unavailableSlots.push(slot);
        seen.add(slot);
      }
    }
    if (seen.size !== 9) return registryInvalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        gateProfile: "runtime-1.0-core" as const,
        coreProfileDigest: coreProfileDigest as `sha256:${string}`,
        strategyResolutionFingerprint: receipt.fingerprint,
        effectiveSlots: Object.freeze(effectiveSlots),
        unavailableSlots: Object.freeze(unavailableSlots),
      }),
    });
  } catch {
    return registryInvalid();
  }
}
