import {
  clipExecutionProfileV1,
  mergeExecutionProfileV1,
  type ExecutionProfileEffortV1,
  type ExecutionProfilePresetV1,
  type ExecutionProfileSandboxV1,
} from "../domain/execution-profile-resolution.js";

export type AgentExecutionResolutionReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly preset: ExecutionProfilePresetV1;
  readonly modelReasoningEffort: ExecutionProfileEffortV1;
  readonly sandboxMode: ExecutionProfileSandboxV1;
  readonly refinement: "off" | "on";
  readonly profileFingerprint: `sha256:${string}`;
  readonly strategy?: "standard";
}>;

export type ExecutionProfileReceiptErrorCodeV1 =
  | "EXECUTION_PROFILE_INVALID"
  | "POLICY_ESCALATION_DENIED"
  | "MODEL_REASONING_EFFORT_UNSUPPORTED"
  | "REFINEMENT_STRATEGY_UNAVAILABLE";

export type ExecutionProfileReceiptResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentExecutionResolutionReceiptV1 }>
  | Readonly<{ readonly status: "error"; readonly code: ExecutionProfileReceiptErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runtime",
  "character",
  "start",
  "parent",
  "host",
  "policy",
  "chosenLayer",
  "strategy",
] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshot",
  "ownerFingerprint",
  "digest",
  "execute",
  "path",
  "owner",
  "callback",
  "grant",
  "profile",
  "latest",
  "current",
  "origin",
] as const);
const CHOSEN = Object.freeze(["start", "character", "runtime", "default"] as const);

function invalid(): ExecutionProfileReceiptResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EXECUTION_PROFILE_INVALID" as const,
  });
}

function unavailable(): ExecutionProfileReceiptResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "REFINEMENT_STRATEGY_UNAVAILABLE" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isChosenLayer(value: unknown): value is "start" | "character" | "runtime" | "default" {
  return typeof value === "string" && (CHOSEN as readonly string[]).includes(value);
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

export function resolveExecutionProfileReceiptV1(
  input: unknown,
): ExecutionProfileReceiptResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtime") || !root.has("chosenLayer")) return invalid();
    const chosenLayer = root.get("chosenLayer");
    if (!isChosenLayer(chosenLayer)) return invalid();
    if (root.has("strategy")) {
      const strategy = root.get("strategy");
      if (typeof strategy !== "string") return invalid();
      if (strategy !== "standard") return unavailable();
    }
    const mergeInput: Record<string, unknown> = {
      runtime: root.get("runtime"),
    };
    if (root.has("character")) mergeInput.character = root.get("character");
    if (root.has("start")) mergeInput.start = root.get("start");
    const merged = mergeExecutionProfileV1(Object.freeze(mergeInput));
    if (merged.status !== "ok") return merged;
    const clipInput: Record<string, unknown> = {
      profile: Object.freeze({
        preset: merged.value.profile.preset,
        effort: merged.value.profile.effort,
        sandboxMode: merged.value.profile.sandboxMode,
        refinement: merged.value.profile.refinement,
      }),
      chosenLayer,
    };
    if (root.has("parent")) clipInput.parent = root.get("parent");
    if (root.has("host")) clipInput.host = root.get("host");
    if (root.has("policy")) clipInput.policy = root.get("policy");
    const clipped = clipExecutionProfileV1(Object.freeze(clipInput));
    if (clipped.status !== "ok") return clipped;
    const receipt: {
      schemaVersion: 1;
      preset: ExecutionProfilePresetV1;
      modelReasoningEffort: ExecutionProfileEffortV1;
      sandboxMode: ExecutionProfileSandboxV1;
      refinement: "off" | "on";
      profileFingerprint: `sha256:${string}`;
      strategy?: "standard";
    } = {
      schemaVersion: 1,
      preset: clipped.value.profile.preset,
      modelReasoningEffort: clipped.value.profile.effort,
      sandboxMode: clipped.value.profile.sandboxMode,
      refinement: clipped.value.profile.refinement,
      profileFingerprint: clipped.value.profileFingerprint,
    };
    if (clipped.value.profile.refinement === "on") {
      receipt.strategy = "standard";
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(receipt),
    });
  } catch {
    return invalid();
  }
}
