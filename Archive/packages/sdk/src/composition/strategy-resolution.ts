import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";
import {
  createStrategyRegistryV1,
  type ExactRefV1,
  type StrategyDescriptorV1,
  type StrategyOwnerItemIdV1,
  type StrategyRegistryErrorCodeV1,
  type StrategySlotIdV1,
} from "./strategy-registry.js";

export type StrategyResolutionErrorCodeV1 =
  | StrategyRegistryErrorCodeV1
  | "STRATEGY_RESOLUTION_CONFLICT";

export type StrategyResolutionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyResolutionReceiptV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyResolutionErrorCodeV1 }>;

export type StrategyResolutionReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRefV1<"strategy-resolution">;
  readonly runtimeInstanceId: string;
  readonly runRef: ExactRefV1<"agent-run">;
  readonly preset: "standard";
  readonly registryDigest: `sha256:${string}`;
  readonly capabilityTruthDigest: `sha256:${string}`;
  readonly requested: readonly StrategyRequestedRowV1[];
  readonly effective: readonly StrategyEffectiveRowV1[];
  readonly unavailable: readonly StrategyUnavailableRowV1[];
  readonly fallbacks: readonly StrategyFallbackRowV1[];
  readonly hardBoundaryDigest: `sha256:${string}`;
  readonly fingerprint: `sha256:${string}`;
}>;

export type StrategyRequestedRowV1 = Readonly<{
  readonly slot: StrategySlotIdV1;
  readonly source: "explicit" | "runtime_default" | "standard";
  readonly strategyRef?: ExactRefV1<"strategy">;
}>;

export type StrategyEffectiveRowV1 = Readonly<{
  readonly slot: StrategySlotIdV1;
  readonly strategyRef: ExactRefV1<"strategy">;
  readonly ownerItemId: StrategyOwnerItemIdV1;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
  readonly source: "explicit" | "runtime_default" | "standard" | "declared_fallback";
}>;

export type StrategyUnavailableRowV1 = Readonly<{
  readonly slot: StrategySlotIdV1;
  readonly reasonCode: "STRATEGY_UNAVAILABLE";
}>;

export type StrategyFallbackRowV1 = Readonly<{
  readonly slot: StrategySlotIdV1;
  readonly primaryRef: ExactRefV1<"strategy">;
  readonly fallbackRef: ExactRefV1<"strategy">;
  readonly triggers: readonly ("preflight_unavailable" | "execution_failure")[];
  readonly onErrorCodes: readonly string[];
}>;

const ROOT_KEYS = Object.freeze([
  "runtimeInstanceId",
  "runRef",
  "request",
  "registry",
  "capabilityTruth",
] as const);
const REQUEST_KEYS = Object.freeze(["preset", "explicitOverrides", "runtimeDefaults"] as const);
const OVERRIDE_KEYS = Object.freeze(["slot", "strategyRef"] as const);
const REGISTRY_KEYS = Object.freeze(["schemaVersion", "descriptors", "registryDigest"] as const);
const TRUTH_KEYS = Object.freeze([
  "schemaVersion",
  "compositionPlanDigest",
  "moduleRegistryDigest",
  "hostManifestDigest",
  "ready",
  "effectiveModules",
  "missingRequiredHostCapabilityIds",
  "missingOptionalHostCapabilityIds",
  "receiptDigest",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
const HARD_BOUNDARIES = Object.freeze([
  "effect-pipeline",
  "frozen-resolution",
  "host-enforcement",
  "operation-attempt-state",
  "pending-state",
  "policy-evaluator",
  "resource-single-writer",
  "system-tooling",
] as const);
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const HARD_TAG = "prologue-strategy-hard-boundaries-v1\0";
const RECEIPT_TAG = "prologue-strategy-resolution-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function registryInvalid(): StrategyResolutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_REGISTRY_INVALID" as const });
}

function descriptorInvalid(): StrategyResolutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_DESCRIPTOR_INVALID" as const });
}

function conflict(): StrategyResolutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_RESOLUTION_CONFLICT" as const });
}

function slotUnknown(): StrategyResolutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_SLOT_UNKNOWN" as const });
}

function hardBoundary(): StrategyResolutionResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_HARD_BOUNDARY_FORBIDDEN" as const });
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

function refKey(ref: ExactRefV1<string>): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
}

function isSlot(value: unknown): value is StrategySlotIdV1 {
  return typeof value === "string" && (SLOTS as readonly string[]).includes(value);
}

function parseSlot(value: unknown): StrategySlotIdV1 | StrategyResolutionResultV1 {
  if (typeof value !== "string") return descriptorInvalid();
  if ((HARD_BOUNDARIES as readonly string[]).includes(value)) return hardBoundary();
  if (!isSlot(value)) return slotUnknown();
  return value;
}

function readOverrides(
  input: unknown,
): ReadonlyMap<StrategySlotIdV1, ExactRefV1<"strategy">> | StrategyResolutionResultV1 | undefined {
  if (input === undefined) return undefined;
  const rows = readDenseArray(input);
  if (!rows) return descriptorInvalid();
  const map = new Map<StrategySlotIdV1, ExactRefV1<"strategy">>();
  for (const row of rows) {
    const values = readClosedOwn(row, OVERRIDE_KEYS);
    if (!values || !values.has("slot") || !values.has("strategyRef")) return descriptorInvalid();
    const slotOrError = parseSlot(values.get("slot"));
    if (typeof slotOrError !== "string") return slotOrError;
    const strategyRef = readExactRef(values.get("strategyRef"), "strategy");
    if (!strategyRef) return descriptorInvalid();
    if (map.has(slotOrError)) return conflict();
    map.set(slotOrError, strategyRef);
  }
  return map;
}

function collectReadyModules(input: unknown): ReadonlySet<string> | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const ready = new Set<string>();
  for (const row of rows) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) return undefined;
    const record = row as Record<string, unknown>;
    const module = record.module;
    const state = record.state;
    if (typeof module !== "string" || typeof state !== "string") return undefined;
    if (state === "ready") {
      if (typeof record.implementationFingerprint !== "string") return undefined;
      ready.add(module);
    }
  }
  return ready;
}

function modulesReady(
  descriptor: StrategyDescriptorV1,
  ready: ReadonlySet<string>,
): boolean {
  for (const module of descriptor.requiredModules) {
    if (!ready.has(module)) return false;
  }
  return true;
}

function findByRef(
  descriptors: readonly StrategyDescriptorV1[],
  ref: ExactRefV1<"strategy">,
): StrategyDescriptorV1 | undefined {
  const key = refKey(ref);
  return descriptors.find((row) => refKey(row.ref) === key);
}

function findStandard(
  descriptors: readonly StrategyDescriptorV1[],
  slot: StrategySlotIdV1,
): StrategyDescriptorV1 | undefined {
  return descriptors.find((row) => row.slot === slot && row.presetTags.length === 1);
}

function digestOf(tag: string, payload: Uint8Array): `sha256:${string}` {
  const prefix = TEXT_ENCODER.encode(tag);
  const combined = new Uint8Array(prefix.byteLength + payload.byteLength);
  combined.set(prefix, 0);
  combined.set(payload, prefix.byteLength);
  return sha256Digest(combined);
}

function hardBoundaryDigest(): `sha256:${string}` {
  return digestOf(HARD_TAG, TEXT_ENCODER.encode(JSON.stringify(HARD_BOUNDARIES)));
}

export function resolveStrategiesV1(input: unknown): StrategyResolutionResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (
      !root ||
      !root.has("runtimeInstanceId") ||
      !root.has("runRef") ||
      !root.has("request") ||
      !root.has("registry") ||
      !root.has("capabilityTruth")
    ) {
      return registryInvalid();
    }
    const runtimeInstanceId = root.get("runtimeInstanceId");
    if (
      typeof runtimeInstanceId !== "string" ||
      utf8Len(runtimeInstanceId) < 1 ||
      utf8Len(runtimeInstanceId) > 256 ||
      !INSTANCE_PATTERN.test(runtimeInstanceId)
    ) {
      return registryInvalid();
    }
    const runRef = readExactRef(root.get("runRef"), "agent-run");
    if (!runRef) return registryInvalid();
    const requestValues = readClosedOwn(root.get("request"), REQUEST_KEYS);
    if (!requestValues || requestValues.get("preset") !== "standard") return descriptorInvalid();
    const explicit = readOverrides(requestValues.get("explicitOverrides"));
    if (explicit && !(explicit instanceof Map)) return explicit;
    const runtimeDefaults = readOverrides(requestValues.get("runtimeDefaults"));
    if (runtimeDefaults && !(runtimeDefaults instanceof Map)) return runtimeDefaults;
    const registryValues = readClosedOwn(root.get("registry"), REGISTRY_KEYS);
    if (
      !registryValues ||
      registryValues.get("schemaVersion") !== 1 ||
      typeof registryValues.get("registryDigest") !== "string" ||
      !DIGEST_PATTERN.test(registryValues.get("registryDigest") as string)
    ) {
      return registryInvalid();
    }
    const rebuilt = createStrategyRegistryV1(registryValues.get("descriptors"));
    if (
      rebuilt.status !== "ok" ||
      rebuilt.value.registryDigest !== registryValues.get("registryDigest")
    ) {
      return registryInvalid();
    }
    const truthValues = readClosedOwn(root.get("capabilityTruth"), TRUTH_KEYS);
    if (
      !truthValues ||
      truthValues.get("schemaVersion") !== 1 ||
      typeof truthValues.get("receiptDigest") !== "string" ||
      !DIGEST_PATTERN.test(truthValues.get("receiptDigest") as string)
    ) {
      return registryInvalid();
    }
    const readyModules = collectReadyModules(truthValues.get("effectiveModules"));
    if (!readyModules) return registryInvalid();
    const descriptors = rebuilt.value.descriptors;
    const requested: StrategyRequestedRowV1[] = [];
    const effective: StrategyEffectiveRowV1[] = [];
    const unavailable: StrategyUnavailableRowV1[] = [];
    const fallbacks: StrategyFallbackRowV1[] = [];
    for (const slot of SLOTS) {
      let source: "explicit" | "runtime_default" | "standard" = "standard";
      let chosen: StrategyDescriptorV1 | undefined;
      const explicitRef = explicit instanceof Map ? explicit.get(slot) : undefined;
      const runtimeRef = runtimeDefaults instanceof Map ? runtimeDefaults.get(slot) : undefined;
      if (explicitRef !== undefined) {
        const found = findByRef(descriptors, explicitRef);
        if (!found || found.slot !== slot) return conflict();
        source = "explicit";
        chosen = found;
      } else if (runtimeRef !== undefined) {
        const found = findByRef(descriptors, runtimeRef);
        if (!found || found.slot !== slot) return conflict();
        source = "runtime_default";
        chosen = found;
      } else {
        chosen = findStandard(descriptors, slot);
      }
      const requestedRow: {
        slot: StrategySlotIdV1;
        source: "explicit" | "runtime_default" | "standard";
        strategyRef?: ExactRefV1<"strategy">;
      } = { slot, source };
      if (chosen !== undefined) requestedRow.strategyRef = chosen.ref;
      requested.push(Object.freeze(requestedRow));
      let accepted: StrategyDescriptorV1 | undefined;
      let acceptedSource: StrategyEffectiveRowV1["source"] = source;
      if (chosen !== undefined && chosen.availability === "available" && modulesReady(chosen, readyModules)) {
        accepted = chosen;
      } else if (
        chosen?.fallback !== undefined &&
        chosen.fallback.triggers.includes("preflight_unavailable")
      ) {
        const target = findByRef(descriptors, chosen.fallback.strategyRef);
        if (
          target !== undefined &&
          target.slot === slot &&
          target.availability === "available" &&
          modulesReady(target, readyModules)
        ) {
          accepted = target;
          acceptedSource = "declared_fallback";
        }
      }
      if (accepted === undefined || accepted.fingerprint === undefined) {
        unavailable.push(Object.freeze({ slot, reasonCode: "STRATEGY_UNAVAILABLE" as const }));
        continue;
      }
      effective.push(Object.freeze({
        slot,
        strategyRef: accepted.ref,
        ownerItemId: accepted.ownerItemId,
        version: accepted.version,
        fingerprint: accepted.fingerprint,
        source: acceptedSource,
      }));
      if (
        acceptedSource !== "declared_fallback" &&
        accepted.fallback !== undefined &&
        accepted.fallback.triggers.includes("execution_failure")
      ) {
        fallbacks.push(Object.freeze({
          slot,
          primaryRef: accepted.ref,
          fallbackRef: accepted.fallback.strategyRef,
          triggers: accepted.fallback.triggers,
          onErrorCodes: accepted.fallback.onErrorCodes,
        }));
      }
    }
    const boundaryDigest = hardBoundaryDigest();
    const capabilityTruthDigest = truthValues.get("receiptDigest") as `sha256:${string}`;
    const canonical = Object.freeze({
      schemaVersion: 1 as const,
      runtimeInstanceId,
      runRef: Object.freeze({ kind: runRef.kind, id: runRef.id, revision: runRef.revision }),
      preset: "standard" as const,
      registryDigest: rebuilt.value.registryDigest,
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
      hardBoundaryDigest: boundaryDigest,
    });
    const encoded = encodeCanonicalJsonValueV1(Object.freeze({
      schemaVersion: 1,
      value: canonical,
      limits: ENCODE_LIMITS,
    }));
    if (encoded.status !== "valid") return registryInvalid();
    const fingerprint = digestOf(RECEIPT_TAG, encoded.bytes);
    const hex = fingerprint.slice("sha256:".length);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref: Object.freeze({
          kind: "strategy-resolution" as const,
          id: `sr_${hex}`,
          revision: 1,
        }),
        runtimeInstanceId,
        runRef,
        preset: "standard" as const,
        registryDigest: rebuilt.value.registryDigest,
        capabilityTruthDigest,
        requested: Object.freeze(requested),
        effective: Object.freeze(effective),
        unavailable: Object.freeze(unavailable),
        fallbacks: Object.freeze(fallbacks),
        hardBoundaryDigest: boundaryDigest,
        fingerprint,
      }),
    });
  } catch {
    return registryInvalid();
  }
}
