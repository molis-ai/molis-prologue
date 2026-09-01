import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import { sha256Digest } from "../kernel/sha256.js";

export type StrategyRegistryErrorCodeV1 =
  | "STRATEGY_DESCRIPTOR_INVALID"
  | "STRATEGY_REGISTRY_INVALID"
  | "STRATEGY_SLOT_UNKNOWN"
  | "STRATEGY_HARD_BOUNDARY_FORBIDDEN"
  | "STRATEGY_PLAN_INVALID";

export type StrategySlotIdV1 =
  | "agent-loop-driver"
  | "background-scheduler"
  | "compaction"
  | "context-pack-assembler"
  | "model-resolution"
  | "refinement"
  | "taskboard-plan-ingestion"
  | "tool-scheduler"
  | "ui-control";

export type StrategyOwnerItemIdV1 =
  | "ITEM-03"
  | "ITEM-08"
  | "ITEM-09"
  | "ITEM-11"
  | "ITEM-14"
  | "ITEM-17"
  | "ITEM-25"
  | "ITEM-31";

export type RuntimeModuleIdV1 =
  | "agent"
  | "app-data"
  | "artifact"
  | "character"
  | "function"
  | "hooks"
  | "mcp"
  | "memory"
  | "model"
  | "permissions"
  | "plugin"
  | "session"
  | "skill"
  | "tool"
  | "ui-control";

export type ExactRefV1<K extends string> = Readonly<{
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}>;

export type StrategyFallbackV1 = Readonly<{
  readonly strategyRef: ExactRefV1<"strategy">;
  readonly triggers: readonly ("preflight_unavailable" | "execution_failure")[];
  readonly onErrorCodes: readonly string[];
}>;

export type StrategyDescriptorV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRefV1<"strategy">;
  readonly slot: StrategySlotIdV1;
  readonly ownerItemId: StrategyOwnerItemIdV1;
  readonly sourceContractRef: ExactRefV1<"contract">;
  readonly version: string;
  readonly availability: "available" | "unavailable";
  readonly fingerprint?: `sha256:${string}`;
  readonly unavailableReasonCode?: string;
  readonly requiredModules: readonly RuntimeModuleIdV1[];
  readonly presetTags: readonly "standard"[];
  readonly fallback?: StrategyFallbackV1;
}>;

export type StrategyRegistrySnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly descriptors: readonly StrategyDescriptorV1[];
  readonly registryDigest: `sha256:${string}`;
}>;

export type StrategyRegistryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyRegistrySnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyRegistryErrorCodeV1 }>;

const DESCRIPTOR_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "slot",
  "ownerItemId",
  "sourceContractRef",
  "version",
  "availability",
  "fingerprint",
  "unavailableReasonCode",
  "requiredModules",
  "presetTags",
  "fallback",
] as const);
const FALLBACK_KEYS = Object.freeze(["strategyRef", "triggers", "onErrorCodes"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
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
const MODULE_ORDER = Object.freeze([
  "agent",
  "app-data",
  "artifact",
  "character",
  "function",
  "hooks",
  "mcp",
  "memory",
  "model",
  "permissions",
  "plugin",
  "session",
  "skill",
  "tool",
  "ui-control",
] as const);
const SLOT_OWNERS: Readonly<Record<StrategySlotIdV1, readonly StrategyOwnerItemIdV1[]>> = Object.freeze({
  "agent-loop-driver": Object.freeze(["ITEM-08"] as const),
  "background-scheduler": Object.freeze(["ITEM-25"] as const),
  "compaction": Object.freeze(["ITEM-11"] as const),
  "context-pack-assembler": Object.freeze(["ITEM-11"] as const),
  "model-resolution": Object.freeze(["ITEM-03"] as const),
  refinement: Object.freeze(["ITEM-08", "ITEM-17"] as const),
  "taskboard-plan-ingestion": Object.freeze(["ITEM-09"] as const),
  "tool-scheduler": Object.freeze(["ITEM-14"] as const),
  "ui-control": Object.freeze(["ITEM-31"] as const),
});
const SLOT_STANDARD: Readonly<Record<StrategySlotIdV1, StrategyOwnerItemIdV1>> = Object.freeze({
  "agent-loop-driver": "ITEM-08",
  "background-scheduler": "ITEM-25",
  "compaction": "ITEM-11",
  "context-pack-assembler": "ITEM-11",
  "model-resolution": "ITEM-03",
  refinement: "ITEM-08",
  "taskboard-plan-ingestion": "ITEM-09",
  "tool-scheduler": "ITEM-14",
  "ui-control": "ITEM-31",
});
const SLOT_MIN: Readonly<Record<StrategySlotIdV1, RuntimeModuleIdV1>> = Object.freeze({
  "agent-loop-driver": "agent",
  "background-scheduler": "session",
  "compaction": "agent",
  "context-pack-assembler": "agent",
  "model-resolution": "model",
  refinement: "agent",
  "taskboard-plan-ingestion": "agent",
  "tool-scheduler": "tool",
  "ui-control": "ui-control",
});
const TRIGGERS = Object.freeze(["preflight_unavailable", "execution_failure"] as const);
const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const SEMVER_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REASON_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const TEXT_ENCODER = new TextEncoder();
const REGISTRY_TAG = "prologue-strategy-registry-v1\0";
const ENCODE_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function descriptorInvalid(): StrategyRegistryResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_DESCRIPTOR_INVALID" as const });
}

function registryInvalid(): StrategyRegistryResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_REGISTRY_INVALID" as const });
}

function slotUnknown(): StrategyRegistryResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_SLOT_UNKNOWN" as const });
}

function hardBoundary(): StrategyRegistryResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_HARD_BOUNDARY_FORBIDDEN" as const });
}

function planInvalid(): StrategyRegistryResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_PLAN_INVALID" as const });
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

function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function refKey(ref: ExactRefV1<string>): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
}

function canonicalizeModules(
  input: unknown,
  minimum: RuntimeModuleIdV1,
): readonly RuntimeModuleIdV1[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const seen = new Set<string>();
  for (const row of rows) {
    if (typeof row !== "string" || !(MODULE_ORDER as readonly string[]).includes(row)) {
      return undefined;
    }
    if (seen.has(row)) return undefined;
    seen.add(row);
  }
  if (!seen.has(minimum)) return undefined;
  return Object.freeze(
    MODULE_ORDER.filter((module) => seen.has(module)),
  );
}

function readTriggers(input: unknown): readonly ("preflight_unavailable" | "execution_failure")[] | undefined {
  const rows = readDenseArray(input);
  if (!rows || rows.length === 0) return undefined;
  const seen = new Set<string>();
  const values: ("preflight_unavailable" | "execution_failure")[] = [];
  for (const row of rows) {
    if (row !== "preflight_unavailable" && row !== "execution_failure") return undefined;
    if (seen.has(row)) return undefined;
    seen.add(row);
    values.push(row);
  }
  return Object.freeze(values.slice().sort(compareCodeUnits));
}

function readErrorCodes(input: unknown): readonly string[] | undefined {
  const rows = readDenseArray(input);
  if (!rows) return undefined;
  const seen = new Set<string>();
  const values: string[] = [];
  for (const row of rows) {
    if (typeof row !== "string" || utf8Len(row) < 1 || utf8Len(row) > 64 || !REASON_PATTERN.test(row)) {
      return undefined;
    }
    if (seen.has(row)) return undefined;
    seen.add(row);
    values.push(row);
  }
  return Object.freeze(values.slice().sort(compareCodeUnits));
}

function readFallback(input: unknown): StrategyFallbackV1 | undefined {
  const values = readClosedOwn(input, FALLBACK_KEYS);
  if (!values || !values.has("strategyRef") || !values.has("triggers") || !values.has("onErrorCodes")) {
    return undefined;
  }
  const strategyRef = readExactRef(values.get("strategyRef"), "strategy");
  const triggers = readTriggers(values.get("triggers"));
  const onErrorCodes = readErrorCodes(values.get("onErrorCodes"));
  if (!strategyRef || !triggers || !onErrorCodes) return undefined;
  const hasExecution = triggers.includes("execution_failure");
  if (hasExecution) {
    if (onErrorCodes.length < 1 || onErrorCodes.length > 32) return undefined;
  } else if (onErrorCodes.length !== 0) {
    return undefined;
  }
  return Object.freeze({ strategyRef, triggers, onErrorCodes });
}

type DescriptorParse =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyDescriptorV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyRegistryErrorCodeV1 }>;

function parseDescriptor(input: unknown): DescriptorParse {
  const values = readClosedOwn(input, DESCRIPTOR_KEYS);
  if (
    !values ||
    !values.has("schemaVersion") ||
    !values.has("ref") ||
    !values.has("slot") ||
    !values.has("ownerItemId") ||
    !values.has("sourceContractRef") ||
    !values.has("version") ||
    !values.has("availability") ||
    !values.has("requiredModules") ||
    !values.has("presetTags")
  ) {
    return descriptorInvalid();
  }
  if (values.get("schemaVersion") !== 1) return descriptorInvalid();
  const slotRaw = values.get("slot");
  if (typeof slotRaw !== "string") return descriptorInvalid();
  if ((HARD_BOUNDARIES as readonly string[]).includes(slotRaw)) return hardBoundary();
  if (!(SLOTS as readonly string[]).includes(slotRaw)) return slotUnknown();
  const slot = slotRaw as StrategySlotIdV1;
  const ownerItemId = values.get("ownerItemId");
  if (typeof ownerItemId !== "string" || !SLOT_OWNERS[slot].includes(ownerItemId as StrategyOwnerItemIdV1)) {
    return descriptorInvalid();
  }
  const ref = readExactRef(values.get("ref"), "strategy");
  const sourceContractRef = readExactRef(values.get("sourceContractRef"), "contract");
  const version = values.get("version");
  if (
    !ref ||
    !sourceContractRef ||
    typeof version !== "string" ||
    utf8Len(version) < 1 ||
    utf8Len(version) > 64 ||
    !SEMVER_PATTERN.test(version)
  ) {
    return descriptorInvalid();
  }
  const availability = values.get("availability");
  if (availability !== "available" && availability !== "unavailable") return descriptorInvalid();
  const requiredModules = canonicalizeModules(values.get("requiredModules"), SLOT_MIN[slot]);
  const tags = readDenseArray(values.get("presetTags"));
  if (!requiredModules || !tags) return descriptorInvalid();
  if (tags.length > 1) return descriptorInvalid();
  if (tags.length === 1 && tags[0] !== "standard") return descriptorInvalid();
  const presetTags = Object.freeze(tags.length === 1 ? (["standard"] as const) : []);
  if (presetTags.length === 1 && ownerItemId !== SLOT_STANDARD[slot]) return registryInvalid();
  const parsed: {
    schemaVersion: 1;
    ref: ExactRefV1<"strategy">;
    slot: StrategySlotIdV1;
    ownerItemId: StrategyOwnerItemIdV1;
    sourceContractRef: ExactRefV1<"contract">;
    version: string;
    availability: "available" | "unavailable";
    fingerprint?: `sha256:${string}`;
    unavailableReasonCode?: string;
    requiredModules: readonly RuntimeModuleIdV1[];
    presetTags: readonly "standard"[];
    fallback?: StrategyFallbackV1;
  } = {
    schemaVersion: 1,
    ref,
    slot,
    ownerItemId: ownerItemId as StrategyOwnerItemIdV1,
    sourceContractRef,
    version,
    availability,
    requiredModules,
    presetTags,
  };
  if (availability === "available") {
    if (values.has("unavailableReasonCode") || !values.has("fingerprint")) return descriptorInvalid();
    const fingerprint = values.get("fingerprint");
    if (typeof fingerprint !== "string" || !FINGERPRINT_PATTERN.test(fingerprint)) {
      return descriptorInvalid();
    }
    parsed.fingerprint = fingerprint as `sha256:${string}`;
  } else {
    if (values.has("fingerprint") || !values.has("unavailableReasonCode")) return descriptorInvalid();
    const reason = values.get("unavailableReasonCode");
    if (typeof reason !== "string" || utf8Len(reason) < 1 || utf8Len(reason) > 64 || !REASON_PATTERN.test(reason)) {
      return descriptorInvalid();
    }
    parsed.unavailableReasonCode = reason;
  }
  if (values.has("fallback")) {
    const fallback = readFallback(values.get("fallback"));
    if (!fallback) return descriptorInvalid();
    parsed.fallback = fallback;
  }
  return Object.freeze({ status: "ok" as const, value: Object.freeze(parsed) });
}

function sortDescriptors(rows: readonly StrategyDescriptorV1[]): StrategyDescriptorV1[] {
  return rows.slice().sort((left, right) => {
    const slotCmp = compareCodeUnits(left.slot, right.slot);
    if (slotCmp !== 0) return slotCmp;
    const idCmp = compareCodeUnits(left.ref.id, right.ref.id);
    if (idCmp !== 0) return idCmp;
    return left.ref.revision - right.ref.revision;
  });
}

function toCanonicalDescriptor(row: StrategyDescriptorV1): Record<string, unknown> {
  const body: Record<string, unknown> = {
    schemaVersion: 1,
    ref: { kind: row.ref.kind, id: row.ref.id, revision: row.ref.revision },
    slot: row.slot,
    ownerItemId: row.ownerItemId,
    sourceContractRef: {
      kind: row.sourceContractRef.kind,
      id: row.sourceContractRef.id,
      revision: row.sourceContractRef.revision,
    },
    version: row.version,
    availability: row.availability,
    requiredModules: row.requiredModules.slice(),
    presetTags: row.presetTags.slice(),
  };
  if (row.fingerprint !== undefined) body.fingerprint = row.fingerprint;
  if (row.unavailableReasonCode !== undefined) body.unavailableReasonCode = row.unavailableReasonCode;
  if (row.fallback !== undefined) {
    body.fallback = {
      strategyRef: {
        kind: row.fallback.strategyRef.kind,
        id: row.fallback.strategyRef.id,
        revision: row.fallback.strategyRef.revision,
      },
      triggers: row.fallback.triggers.slice(),
      onErrorCodes: row.fallback.onErrorCodes.slice(),
    };
  }
  return body;
}

export function createStrategyRegistryV1(input: unknown): StrategyRegistryResultV1 {
  try {
    const rows = readDenseArray(input);
    if (!rows) return registryInvalid();
    const descriptors: StrategyDescriptorV1[] = [];
    const seenRefs = new Set<string>();
    const standardBySlot = new Set<string>();
    for (const row of rows) {
      const parsed = parseDescriptor(row);
      if (parsed.status !== "ok") return parsed;
      const key = refKey(parsed.value.ref);
      if (seenRefs.has(key)) return registryInvalid();
      seenRefs.add(key);
      if (parsed.value.presetTags.length === 1) {
        if (standardBySlot.has(parsed.value.slot)) return registryInvalid();
        standardBySlot.add(parsed.value.slot);
      }
      descriptors.push(parsed.value);
    }
    const byKey = new Map<string, StrategyDescriptorV1>();
    for (const row of descriptors) byKey.set(refKey(row.ref), row);
    for (const row of descriptors) {
      if (row.fallback === undefined) continue;
      const targetKey = refKey(row.fallback.strategyRef);
      if (targetKey === refKey(row.ref)) return planInvalid();
      const target = byKey.get(targetKey);
      if (target === undefined || target.slot !== row.slot) return planInvalid();
      if (target.fallback !== undefined) return planInvalid();
    }
    const sorted = Object.freeze(sortDescriptors(descriptors));
    const encoded = encodeCanonicalJsonValueV1(Object.freeze({
      schemaVersion: 1,
      value: Object.freeze({
        schemaVersion: 1,
        descriptors: sorted.map((row) => Object.freeze(toCanonicalDescriptor(row))),
      }),
      limits: ENCODE_LIMITS,
    }));
    if (encoded.status !== "valid") return registryInvalid();
    const prefix = TEXT_ENCODER.encode(REGISTRY_TAG);
    const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
    combined.set(prefix, 0);
    combined.set(encoded.bytes, prefix.byteLength);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        descriptors: sorted,
        registryDigest: sha256Digest(combined),
      }),
    });
  } catch {
    return registryInvalid();
  }
}
