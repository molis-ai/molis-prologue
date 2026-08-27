import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { isRefinementMode, type RefinementMode } from "./execution-mode.js";

export type ExecutionProfilePresetV1 = "default" | "worker" | "explorer";
export type ExecutionProfileEffortV1 = "minimal" | "low" | "medium" | "high" | "xhigh";
export type ExecutionProfileSandboxV1 = "read_only" | "workspace_write" | "danger_full_access";

export type ExecutionProfileCanonicalV1 =
  | Readonly<{
      readonly preset: ExecutionProfilePresetV1;
      readonly effort: ExecutionProfileEffortV1;
      readonly sandboxMode: ExecutionProfileSandboxV1;
      readonly refinement: "on";
      readonly strategy: "standard";
    }>
  | Readonly<{
      readonly preset: ExecutionProfilePresetV1;
      readonly effort: ExecutionProfileEffortV1;
      readonly sandboxMode: ExecutionProfileSandboxV1;
      readonly refinement: "off";
    }>;

export type ExecutionProfileFingerprintValueV1 = Readonly<{
  readonly profile: ExecutionProfileCanonicalV1;
  readonly profileFingerprint: `sha256:${string}`;
}>;

export type ExecutionProfileFingerprintResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ExecutionProfileFingerprintValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "EXECUTION_PROFILE_INVALID" }>;

export type ExecutionProfileIntersectErrorCodeV1 =
  | "EXECUTION_PROFILE_INVALID"
  | "POLICY_ESCALATION_DENIED"
  | "MODEL_REASONING_EFFORT_UNSUPPORTED";

export type ExecutionProfileIntersectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ExecutionProfileFingerprintValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: ExecutionProfileIntersectErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["preset", "effort", "sandboxMode", "refinement"] as const);
const PRESETS = Object.freeze(["default", "worker", "explorer"] as const);
const EFFORTS = Object.freeze(["minimal", "low", "medium", "high", "xhigh"] as const);
const SANDBOXES = Object.freeze(["read_only", "workspace_write", "danger_full_access"] as const);
const LAYER_KEYS = Object.freeze(["preset", "effort", "sandboxMode", "refinement"] as const);
const MERGE_ROOT_KEYS = Object.freeze(["character", "start", "runtime"] as const);
const INTERSECT_ROOT_KEYS = Object.freeze(["profile", "parent", "host", "policy"] as const);
const INTERSECT_LAYERS = Object.freeze(["parent", "host", "policy"] as const);
const RESOLVE_ROOT_KEYS = Object.freeze([
  "runtime",
  "character",
  "start",
  "parent",
  "host",
  "policy",
] as const);
const RESOLVE_FORBIDDEN = Object.freeze([
  "permissionSnapshot",
  "ownerFingerprint",
  "digest",
  "execute",
  "path",
  "owner",
  "strategy",
  "callback",
  "grant",
  "profile",
] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshot",
  "ownerFingerprint",
  "digest",
  "execute",
  "path",
  "owner",
  "strategy",
  "callback",
  "grant",
  "parent",
  "host",
  "policy",
] as const);
const INTERSECT_FORBIDDEN = Object.freeze([
  "permissionSnapshot",
  "ownerFingerprint",
  "digest",
  "execute",
  "path",
  "owner",
  "strategy",
  "callback",
  "grant",
  "character",
  "start",
  "runtime",
] as const);
const TEXT_ENCODER = new TextEncoder();
const PROFILE_TAG = "prologue-agent-execution-profile-v1\0";
const AGENT_PROFILE_ENCODING_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function invalid(): ExecutionProfileFingerprintResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EXECUTION_PROFILE_INVALID" as const,
  });
}

function denied(): ExecutionProfileIntersectResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "POLICY_ESCALATION_DENIED" as const,
  });
}

function effortUnsupported(): ExecutionProfileIntersectResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_REASONING_EFFORT_UNSUPPORTED" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPreset(value: unknown): value is ExecutionProfilePresetV1 {
  return typeof value === "string" && (PRESETS as readonly string[]).includes(value);
}

function isEffort(value: unknown): value is ExecutionProfileEffortV1 {
  return typeof value === "string" && (EFFORTS as readonly string[]).includes(value);
}

function isSandbox(value: unknown): value is ExecutionProfileSandboxV1 {
  return typeof value === "string" && (SANDBOXES as readonly string[]).includes(value);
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
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

type LayerPartial = Readonly<{
  preset?: ExecutionProfilePresetV1;
  effort?: ExecutionProfileEffortV1;
  sandboxMode?: ExecutionProfileSandboxV1;
  refinement?: RefinementMode;
}>;

function readLayer(input: unknown): LayerPartial | undefined {
  const values = readClosedOwn(input, LAYER_KEYS);
  if (!values) return undefined;
  const layer: {
    preset?: ExecutionProfilePresetV1;
    effort?: ExecutionProfileEffortV1;
    sandboxMode?: ExecutionProfileSandboxV1;
    refinement?: RefinementMode;
  } = {};
  if (values.has("preset")) {
    const preset = values.get("preset");
    if (!isPreset(preset)) return undefined;
    layer.preset = preset;
  }
  if (values.has("effort")) {
    const effort = values.get("effort");
    if (!isEffort(effort)) return undefined;
    layer.effort = effort;
  }
  if (values.has("sandboxMode")) {
    const sandboxMode = values.get("sandboxMode");
    if (!isSandbox(sandboxMode)) return undefined;
    layer.sandboxMode = sandboxMode;
  }
  if (values.has("refinement")) {
    const refinement = values.get("refinement");
    if (!isRefinementMode(refinement)) return undefined;
    layer.refinement = refinement;
  }
  return Object.freeze(layer);
}

export function computeExecutionProfileFingerprintV1(
  input: unknown,
): ExecutionProfileFingerprintResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const preset = root.get("preset");
    const effort = root.get("effort");
    const sandboxMode = root.get("sandboxMode");
    const refinement = root.get("refinement");
    if (
      !isPreset(preset) ||
      !isEffort(effort) ||
      !isSandbox(sandboxMode) ||
      !isRefinementMode(refinement)
    ) {
      return invalid();
    }
    const profile: ExecutionProfileCanonicalV1 = refinement === "on"
      ? Object.freeze({
          preset,
          effort,
          sandboxMode,
          refinement: "on" as const,
          strategy: "standard" as const,
        })
      : Object.freeze({
          preset,
          effort,
          sandboxMode,
          refinement: "off" as const,
        });
    const encoded = encodeCanonicalJsonValueV1(Object.freeze({
      schemaVersion: 1,
      value: profile,
      limits: AGENT_PROFILE_ENCODING_LIMITS_V1,
    }));
    if (encoded.status !== "valid") return invalid();
    const prefix = TEXT_ENCODER.encode(PROFILE_TAG);
    const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
    combined.set(prefix, 0);
    combined.set(encoded.bytes, prefix.byteLength);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        profile,
        profileFingerprint: sha256Digest(combined),
      }),
    });
  } catch {
    return invalid();
  }
}

export function mergeExecutionProfileV1(
  input: unknown,
): ExecutionProfileFingerprintResultV1 {
  try {
    const root = readClosedOwn(input, MERGE_ROOT_KEYS);
    if (!root || !root.has("runtime")) return invalid();
    const runtime = readLayer(root.get("runtime"));
    if (!runtime) return invalid();
    const character = root.has("character") ? readLayer(root.get("character")) : Object.freeze({});
    if (character === undefined) return invalid();
    const start = root.has("start") ? readLayer(root.get("start")) : Object.freeze({});
    if (start === undefined) return invalid();
    const preset = start.preset ?? character.preset ?? runtime.preset;
    const effort = start.effort ?? character.effort ?? runtime.effort;
    const sandboxMode = start.sandboxMode ?? character.sandboxMode ?? runtime.sandboxMode;
    const refinement = start.refinement ?? character.refinement ?? runtime.refinement ?? "on";
    if (preset === undefined || effort === undefined || sandboxMode === undefined) {
      return invalid();
    }
    return computeExecutionProfileFingerprintV1(Object.freeze({
      preset,
      effort,
      sandboxMode,
      refinement,
    }));
  } catch {
    return invalid();
  }
}

export function intersectExecutionProfileV1(
  input: unknown,
): ExecutionProfileIntersectResultV1 {
  try {
    const root = readClosedOwn(input, INTERSECT_ROOT_KEYS, INTERSECT_FORBIDDEN);
    if (!root || !root.has("profile")) return invalid();
    const first = computeExecutionProfileFingerprintV1(root.get("profile"));
    if (first.status !== "ok") return first;
    for (const name of INTERSECT_LAYERS) {
      if (!root.has(name)) continue;
      const layer = readLayer(root.get(name));
      if (layer === undefined) return invalid();
      if (layer.preset !== undefined && layer.preset !== first.value.profile.preset) {
        return denied();
      }
      if (layer.effort !== undefined && layer.effort !== first.value.profile.effort) {
        return effortUnsupported();
      }
      if (layer.sandboxMode !== undefined && layer.sandboxMode !== first.value.profile.sandboxMode) {
        return denied();
      }
      if (layer.refinement === "off" && first.value.profile.refinement === "on") {
        return denied();
      }
    }
    return computeExecutionProfileFingerprintV1(root.get("profile"));
  } catch {
    return invalid();
  }
}

export function resolveExecutionProfileV1(
  input: unknown,
): ExecutionProfileIntersectResultV1 {
  try {
    const root = readClosedOwn(input, RESOLVE_ROOT_KEYS, RESOLVE_FORBIDDEN);
    if (!root || !root.has("runtime")) return invalid();
    const mergeInput: Record<string, unknown> = {
      runtime: root.get("runtime"),
    };
    if (root.has("character")) mergeInput.character = root.get("character");
    if (root.has("start")) mergeInput.start = root.get("start");
    const merged = mergeExecutionProfileV1(Object.freeze(mergeInput));
    if (merged.status !== "ok") return merged;
    const intersectInput: Record<string, unknown> = {
      profile: Object.freeze({
        preset: merged.value.profile.preset,
        effort: merged.value.profile.effort,
        sandboxMode: merged.value.profile.sandboxMode,
        refinement: merged.value.profile.refinement,
      }),
    };
    if (root.has("parent")) intersectInput.parent = root.get("parent");
    if (root.has("host")) intersectInput.host = root.get("host");
    if (root.has("policy")) intersectInput.policy = root.get("policy");
    return intersectExecutionProfileV1(Object.freeze(intersectInput));
  } catch {
    return invalid();
  }
}

const CLIP_ROOT_KEYS = Object.freeze([
  "profile",
  "chosenLayer",
  "parent",
  "host",
  "policy",
] as const);
const CLIP_CHOSEN = Object.freeze(["start", "character", "runtime", "default"] as const);

function isChosenLayer(value: unknown): value is "start" | "character" | "runtime" | "default" {
  return typeof value === "string" && (CLIP_CHOSEN as readonly string[]).includes(value);
}

export function clipExecutionProfileV1(
  input: unknown,
): ExecutionProfileIntersectResultV1 {
  try {
    const root = readClosedOwn(input, CLIP_ROOT_KEYS, INTERSECT_FORBIDDEN);
    if (!root || !root.has("profile") || !root.has("chosenLayer")) return invalid();
    const chosenLayer = root.get("chosenLayer");
    if (!isChosenLayer(chosenLayer)) return invalid();
    const ceilings: Record<string, unknown> = { profile: root.get("profile") };
    if (root.has("parent")) ceilings.parent = root.get("parent");
    if (root.has("host")) ceilings.host = root.get("host");
    if (root.has("policy")) ceilings.policy = root.get("policy");
    if (chosenLayer === "start" || chosenLayer === "character") {
      return intersectExecutionProfileV1(Object.freeze(ceilings));
    }
    const first = computeExecutionProfileFingerprintV1(root.get("profile"));
    if (first.status !== "ok") return first;
    let refinement = first.value.profile.refinement;
    for (const name of INTERSECT_LAYERS) {
      if (!root.has(name)) continue;
      const layer = readLayer(root.get(name));
      if (layer === undefined) return invalid();
      if (layer.preset !== undefined && layer.preset !== first.value.profile.preset) {
        return denied();
      }
      if (layer.effort !== undefined && layer.effort !== first.value.profile.effort) {
        return effortUnsupported();
      }
      if (layer.sandboxMode !== undefined && layer.sandboxMode !== first.value.profile.sandboxMode) {
        return denied();
      }
      if (layer.refinement === "off" && first.value.profile.refinement === "on") {
        refinement = "off";
      }
    }
    return computeExecutionProfileFingerprintV1(Object.freeze({
      preset: first.value.profile.preset,
      effort: first.value.profile.effort,
      sandboxMode: first.value.profile.sandboxMode,
      refinement,
    }));
  } catch {
    return invalid();
  }
}
