import type { AgentResolverPortsV1 } from "../agent/core/application/default-executor-resolver.js";
import { mergeResolutionV1 } from "../agent/core/application/resolution-merge.js";
import { hashPreparedIntentArgs } from "../agent/core/application/verify-prepared-intent.js";
import {
  buildCommittedReceipt,
} from "../agent/core/domain/resolution-receipt.js";
import { canonicalizeAgentStartInput } from "../agent/core/domain/start-input.js";
import type { ExactRef, OwnerScope } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import { createAtomicStoreKernel } from "../storage/atomic-store.js";
import { createVirtualClock } from "./virtual-clock.js";

export type AgentInputBuilderReasonCodeV1 =
  | "invalid_shape"
  | "unknown_key"
  | "missing_field";

export type AgentInputBuilderResultV1<T> =
  | Readonly<{ status: "ready"; value: T }>
  | Readonly<{
      status: "invalid";
      field: string;
      reasonCode: AgentInputBuilderReasonCodeV1;
    }>;

export type ScriptedResolveStartObserversV1 = {
  freezeCalls: Record<string, number>;
  capabilityCalls: number;
};

export type ScriptedResolveStartHarnessV1 = Readonly<{
  envelope: Readonly<Record<string, unknown>>;
  observers: ScriptedResolveStartObserversV1;
}>;

const UTF8 = new TextEncoder();

const OWNER_FORBIDDEN = Object.freeze([
  "owner",
  "ownerScope",
  "principalId",
  "subjectId",
] as const);

const SNAPSHOT_FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "executionPermissionSnapshotRef",
  "currentSnapshotRef",
  "candidateSnapshotRef",
  "parentSnapshotRef",
  "compositionRef",
  "resolutionReceiptRef",
  "permissionSnapshotHash",
  "executionPermissionSnapshotHash",
  "effectivePermissionHash",
] as const);

const OWNER_FORBIDDEN_SET = new Set<string>(OWNER_FORBIDDEN);
const SNAPSHOT_FORBIDDEN_SET = new Set<string>(SNAPSHOT_FORBIDDEN);

function staleFreezeError(): never {
  const error = new Error("REF_STALE") as Error & { readonly code: "REF_STALE" };
  Object.defineProperty(error, "code", {
    configurable: false,
    enumerable: true,
    value: "REF_STALE",
    writable: false,
  });
  throw Object.freeze(error);
}

const START_DECLARED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "idempotencyKey",
  "prompt",
  "characterRef",
  "collaboratorCharacterRefs",
  "modelResolution",
  "skillRefs",
  "skillIntents",
  "toolAllowlist",
  "toolDenylist",
  "mcpServerRefs",
  "memory",
  "artifactRefs",
  "contextSourceRefs",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);

const START_REQUIRED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "idempotencyKey",
  "prompt",
] as const);

const CONTINUE_DECLARED = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
  "overrides",
] as const);

const CONTINUE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
] as const);

const RUNTIME_DECLARED = Object.freeze(["schemaVersion", "owner", "hostLimits"] as const);
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);

const PORTS_DECLARED = Object.freeze(["capability", "character", "policy"] as const);
const CAPABILITY_DECLARED = Object.freeze(["availability", "outcome"] as const);
const CHARACTER_DECLARED = Object.freeze(["outcome", "reasonCode", "revision"] as const);
const POLICY_DECLARED = Object.freeze(["outcome"] as const);
const MODULE_IDS = Object.freeze([
  "artifact",
  "character",
  "mcp",
  "memory",
  "permissions",
  "skill",
  "tool",
] as const);
const MODULE_SET = new Set<string>(MODULE_IDS);

const HARNESS_DECLARED = Object.freeze([
  "schemaVersion",
  "startInput",
  "runtime",
  "layers",
  "session",
  "lookup",
  "freezeThrow",
  "skillUnavailable",
  "aborted",
  "store",
  "clock",
  "capabilityContextDigest",
] as const);
const HARNESS_REQUIRED = Object.freeze(["schemaVersion", "startInput", "runtime", "layers"] as const);

const INTENT_PLAN_DECLARED = Object.freeze(["schemaVersion", "variant"] as const);
const INTENT_PLAN_REQUIRED = Object.freeze(["variant"] as const);
const INTENT_VARIANTS = Object.freeze([
  "min",
  "hash-mismatch",
  "expired",
  "ref-stale",
  "owner-mismatch",
  "run-mismatch",
  "run-absent-ok",
  "args-not-in-error",
  "run-absent",
  "secret-args",
] as const);
const INTENT_VARIANT_SET = new Set<string>(INTENT_VARIANTS);

const EXPLAIN_DECLARED = Object.freeze([
  "schemaVersion",
  "owner",
  "command",
  "executor",
  "policySource",
  "layers",
  "redaction",
  "idempotencyKey",
] as const);
const EXPLAIN_REQUIRED = Object.freeze([
  "owner",
  "command",
  "executor",
  "policySource",
  "layers",
  "redaction",
  "idempotencyKey",
] as const);

const FREEZE_KINDS = Object.freeze([
  "character",
  "skill",
  "tool",
  "mcp-server",
  "artifact",
  "context-source",
] as const);

const CAPABILITY_OUTCOMES = new Set(["ready", "timeout", "cancelled"]);
const CHARACTER_OUTCOMES = new Set([
  "selected",
  "stale",
  "not-found",
  "disabled",
  "timeout",
  "cancelled",
  "silent-latest",
  "rewrite-revision",
]);
const CHARACTER_REASONS = new Set(["ref_stale", "ref_not_found", "ref_disabled"]);
const POLICY_OUTCOMES = new Set(["selected", "timeout", "cancelled"]);
const SESSION_MODES = new Set(["active", "throw-not-found"]);
const LOOKUP_MODES = new Set(["ok", "stale", "mixed-rev"]);

export const RESOLUTION_TEST_OWNER_V1 = Object.freeze({
  appId: "app.example",
  ownerSubjectId: "owner.example",
});
const OTHER_OWNER = Object.freeze({
  appId: "app.example",
  ownerSubjectId: "owner.other",
});
const SESSION_REF = Object.freeze({
  kind: "session" as const,
  id: "session.example",
  revision: 1,
});
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const INTENT_REF = Object.freeze({
  kind: "skill-intent" as const,
  id: "intent.a",
  revision: 1,
});
const RUN_A = Object.freeze({ kind: "agent-run" as const, id: "run.a", revision: 1 });
const RUN_B = Object.freeze({ kind: "agent-run" as const, id: "run.b", revision: 1 });
const ARGS_OK = Object.freeze({ n: 1 });
const ARGS_BAD = Object.freeze({ n: 2 });
const SECRET_ARGS = "SECRET_ARGS_BODY_TOKEN";
const EXP_FUTURE = "2099-01-01T00:00:00.000Z";
const EXP_PAST = "2000-01-01T00:00:00.000Z";
const NOW_MS = 1_577_836_800_000;
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CLOCK_SEED = `sha256:${"aa".repeat(32)}` as const;
const CONTEXT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const SESSION_META = `sha256:${"11".repeat(32)}` as const;
const FREEZE_DIGEST = `sha256:${"22".repeat(32)}` as const;
const START_MIN_KEY = "start-min-key";
const LAYER_EMPTY = Object.freeze({ schemaVersion: 1 as const });
const EXEC_DEFAULT = Object.freeze({ kind: "default" as const });
const POLICY_ABSENT = Object.freeze({ kind: "absent" as const });

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class BuilderFailure {
  readonly field: string;
  readonly reasonCode: AgentInputBuilderReasonCodeV1;
  constructor(field: string, reasonCode: AgentInputBuilderReasonCodeV1) {
    this.field = field;
    this.reasonCode = reasonCode;
  }
}

function invalid<T>(
  field: string,
  reasonCode: AgentInputBuilderReasonCodeV1,
): AgentInputBuilderResultV1<T> {
  return Object.freeze({ status: "invalid", field, reasonCode });
}

function ready<T>(value: T): AgentInputBuilderResultV1<T> {
  return Object.freeze({ status: "ready", value });
}

function fail(field: string, reasonCode: AgentInputBuilderReasonCodeV1): never {
  throw new BuilderFailure(field, reasonCode);
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function escapePointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${escapePointerToken(token)}`;
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function requireClosed(value: unknown, field: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail(field, "invalid_shape");
  return object;
}

function firstForbidden(keys: readonly string[], allow?: ReadonlySet<string>): string | undefined {
  const owners: string[] = [];
  const snapshots: string[] = [];
  for (const key of keys) {
    if (allow?.has(key)) continue;
    if (OWNER_FORBIDDEN_SET.has(key)) owners.push(key);
    else if (SNAPSHOT_FORBIDDEN_SET.has(key)) snapshots.push(key);
  }
  return minUtf16(owners) ?? minUtf16(snapshots);
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  const unknown: string[] = [];
  for (const key of keys) {
    if (!allow.has(key) && !OWNER_FORBIDDEN_SET.has(key) && !SNAPSHOT_FORBIDDEN_SET.has(key)) {
      unknown.push(key);
    }
  }
  return minUtf16(unknown);
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const key of required) {
    if (!values.has(key)) return key;
  }
  return undefined;
}

function rejectPlanKeys(
  object: ClosedObject,
  allow: ReadonlySet<string>,
  pointer: string,
): void {
  const forbidden = firstForbidden(object.keys, allow);
  if (forbidden !== undefined) fail(childPointer(pointer, forbidden), "invalid_shape");
  const unknown = extraKey(object.keys, allow);
  if (unknown !== undefined) fail(childPointer(pointer, unknown), "unknown_key");
}

function copyJsonValue(value: unknown, pointer: string): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return value;
  }
  if (Array.isArray(value)) {
    const copied: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        fail(pointer, "invalid_shape");
      }
      copied.push(copyJsonValue(value[index], childPointer(pointer, String(index))));
    }
    return copied;
  }
  if (typeof value !== "object") {
    fail(pointer, "invalid_shape");
  }
  const object = readClosedObject(value);
  if (!object) fail(pointer, "invalid_shape");
  const forbidden = firstForbidden(object.keys);
  if (forbidden !== undefined) fail(childPointer(pointer, forbidden), "invalid_shape");
  const out: Record<string, unknown> = {};
  for (const key of object.keys) {
    out[key] = copyJsonValue(object.values.get(key), childPointer(pointer, key));
  }
  return out;
}

function freezeDeep<T>(value: T, seen = new Set<object>()): T {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item, seen);
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      freezeDeep(descriptor.value, seen);
    }
  }
  return Object.freeze(value);
}

function copyDeclared(
  object: ClosedObject,
  declared: readonly string[],
  pointer: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of declared) {
    if (!object.values.has(key)) continue;
    out[key] = copyJsonValue(object.values.get(key), childPointer(pointer, key));
  }
  return out;
}

function copyLiveHandle(value: unknown, field: string): object {
  if (typeof value !== "object" || value === null) fail(field, "invalid_shape");
  return value;
}

function wrapStore(store: object): object {
  const get = Reflect.get(store, "get");
  const list = Reflect.get(store, "list");
  const commit = Reflect.get(store, "commit");
  if (typeof get !== "function" || typeof commit !== "function") {
    fail("/store", "invalid_shape");
  }
  const wrapped: { get: unknown; list?: unknown; commit: unknown } = {
    get: (get as (...args: unknown[]) => unknown).bind(store),
    commit: (commit as (...args: unknown[]) => unknown).bind(store),
  };
  if (typeof list === "function") {
    wrapped.list = list.bind(store);
  }
  return Object.freeze(wrapped);
}

function defaultStore(): object {
  return wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
}

function defaultClock(wallTimeMs: number, monotonicMs: number): object {
  return createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs,
    monotonicMs,
  });
}

function defaultRuntime(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    owner: { appId: RESOLUTION_TEST_OWNER_V1.appId, ownerSubjectId: RESOLUTION_TEST_OWNER_V1.ownerSubjectId },
  };
}

function createSessionPort(mode: string): object {
  return Object.freeze({
    async get() {
      if (mode === "throw-not-found") {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
      return Object.freeze({
        ref: SESSION_REF,
        state: "active",
        persistence: "ephemeral",
        tags: Object.freeze([]),
        favorite: false,
        metadataFingerprint: SESSION_META,
        createdAtMs: 1,
        updatedAtMs: 1,
      });
    },
  });
}

function createSnapshots(lookup: string): object {
  const seen = new Map<string, number>();
  return Object.freeze({
    async inspect(ref: { kind: string; id: string; revision: number }) {
      if (lookup === "stale") {
        return Object.freeze({ status: "stale" as const });
      }
      if (lookup === "mixed-rev") {
        const key = `${ref.kind}:${ref.id}:${ref.revision}`;
        const next = (seen.get(key) ?? 0) + 1;
        seen.set(key, next);
        const pass = next === 1 ? "a" : "b";
        return Object.freeze({
          status: "ok" as const,
          fingerprint: sha256Digest(UTF8.encode(`${ref.id}:${pass}`)),
        });
      }
      return Object.freeze({
        status: "ok" as const,
        fingerprint: sha256Digest(UTF8.encode(`${ref.kind}:${ref.id}:${ref.revision}`)),
      });
    },
  });
}

function createFreezeByKind(
  freezeThrow: string | undefined,
  freezeCalls: Record<string, number>,
): object {
  const freezeByKind: Record<string, object> = {};
  for (const kind of FREEZE_KINDS) {
    freezeByKind[kind] = Object.freeze({
      async freeze() {
        freezeCalls[kind] = (freezeCalls[kind] ?? 0) + 1;
        if (freezeThrow === "REF_STALE") {
          throw staleFreezeError();
        }
        return Object.freeze({
          bundleRef: Object.freeze({
            kind: "frozen-resource-bundle",
            id: `bundle-${kind}`,
            revision: 1,
          }),
          receiptDigest: FREEZE_DIGEST,
        });
      },
    });
  }
  return Object.freeze(freezeByKind);
}

function runBuilder<T>(work: () => T): AgentInputBuilderResultV1<T> {
  try {
    return ready(work());
  } catch (caught) {
    if (caught instanceof BuilderFailure) {
      return invalid(caught.field, caught.reasonCode);
    }
    return invalid("/input", "invalid_shape");
  }
}

function buildClosedCommand(
  plan: unknown,
  declared: readonly string[],
  required: readonly string[],
  pointer: string,
): Record<string, unknown> {
  const object = requireClosed(plan, pointer);
  rejectPlanKeys(object, new Set(declared), pointer);
  const missing = firstMissing(object.values, required);
  if (missing !== undefined) fail(childPointer(pointer, missing), "missing_field");
  return freezeDeep(copyDeclared(object, declared, pointer));
}

export function buildAgentStartInputV1(plan: unknown): AgentInputBuilderResultV1<unknown> {
  return runBuilder(() => buildClosedCommand(plan, START_DECLARED, START_REQUIRED, "/input"));
}

export function buildAgentContinueInputV1(plan: unknown): AgentInputBuilderResultV1<unknown> {
  return runBuilder(() => buildClosedCommand(plan, CONTINUE_DECLARED, CONTINUE_REQUIRED, "/input"));
}

export function buildResolutionRuntimeV1(
  plan: unknown,
): AgentInputBuilderResultV1<{ schemaVersion: 1; owner: OwnerScope; hostLimits?: unknown }> {
  return runBuilder(() => {
    const object = requireClosed(plan, "");
    rejectPlanKeys(object, new Set(RUNTIME_DECLARED), "");
    const missing = firstMissing(object.values, RUNTIME_REQUIRED);
    if (missing !== undefined) fail(`/${missing}`, "missing_field");
    if (object.values.get("schemaVersion") !== 1) fail("/schemaVersion", "invalid_shape");
    const ownerObject = requireClosed(object.values.get("owner"), "/owner");
    rejectPlanKeys(ownerObject, new Set(OWNER_KEYS), "/owner");
    const ownerMissing = firstMissing(ownerObject.values, OWNER_KEYS);
    if (ownerMissing !== undefined) fail(`/owner/${ownerMissing}`, "missing_field");
    const appId = ownerObject.values.get("appId");
    const ownerSubjectId = ownerObject.values.get("ownerSubjectId");
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
      fail("/owner", "invalid_shape");
    }
    const runtime: { schemaVersion: 1; owner: OwnerScope; hostLimits?: unknown } = {
      schemaVersion: 1,
      owner: Object.freeze({ appId, ownerSubjectId }),
    };
    if (object.values.has("hostLimits")) {
      runtime.hostLimits = copyJsonValue(object.values.get("hostLimits"), "/hostLimits");
    }
    return freezeDeep(runtime);
  });
}

function readPortSection(
  value: unknown,
  declared: readonly string[],
  pointer: string,
): ClosedObject | undefined {
  if (value === undefined) return undefined;
  const object = requireClosed(value, pointer);
  rejectPlanKeys(object, new Set(declared), pointer);
  return object;
}

export function buildScriptedResolverPortsV1(
  script: unknown,
): AgentInputBuilderResultV1<AgentResolverPortsV1> {
  return runBuilder(() => {
    const object = requireClosed(script, "");
    rejectPlanKeys(object, new Set(PORTS_DECLARED), "");
    const capability = readPortSection(
      object.values.get("capability"),
      CAPABILITY_DECLARED,
      "/capability",
    );
    const character = readPortSection(
      object.values.get("character"),
      CHARACTER_DECLARED,
      "/character",
    );
    const policy = readPortSection(object.values.get("policy"), POLICY_DECLARED, "/policy");

    const availabilityRaw = capability?.values.get("availability");
    const availability: Record<string, string> = {};
    if (availabilityRaw !== undefined) {
      const availabilityObject = requireClosed(availabilityRaw, "/capability/availability");
      const forbidden = firstForbidden(availabilityObject.keys);
      if (forbidden !== undefined) {
        fail(`/capability/availability/${forbidden}`, "invalid_shape");
      }
      for (const key of availabilityObject.keys) {
        if (!MODULE_SET.has(key)) fail(`/capability/availability/${key}`, "unknown_key");
        const state = availabilityObject.values.get(key);
        if (state !== "assembled" && state !== "unavailable") {
          fail(`/capability/availability/${key}`, "invalid_shape");
        }
        availability[key] = state;
      }
    }

    const capabilityOutcome = capability?.values.get("outcome") ?? "ready";
    if (typeof capabilityOutcome !== "string" || !CAPABILITY_OUTCOMES.has(capabilityOutcome)) {
      fail("/capability/outcome", "invalid_shape");
    }

    const characterOutcome = character?.values.get("outcome") ?? "selected";
    if (typeof characterOutcome !== "string" || !CHARACTER_OUTCOMES.has(characterOutcome)) {
      fail("/character/outcome", "invalid_shape");
    }
    const reasonCode = character?.values.get("reasonCode");
    if (reasonCode !== undefined) {
      if (typeof reasonCode !== "string" || !CHARACTER_REASONS.has(reasonCode)) {
        fail("/character/reasonCode", "invalid_shape");
      }
    }
    const rewriteRevision = character?.values.get("revision");
    if (rewriteRevision !== undefined && typeof rewriteRevision !== "number") {
      fail("/character/revision", "invalid_shape");
    }

    const policyOutcome = policy?.values.get("outcome") ?? "selected";
    if (typeof policyOutcome !== "string" || !POLICY_OUTCOMES.has(policyOutcome)) {
      fail("/policy/outcome", "invalid_shape");
    }

    const ports: AgentResolverPortsV1 = {
      capability: {
        async resolveAssembly(input) {
          if (capabilityOutcome === "timeout") return Object.freeze({ status: "timeout" });
          if (capabilityOutcome === "cancelled") return Object.freeze({ status: "cancelled" });
          return Object.freeze({
            status: "ready",
            availability: Object.freeze(input.requested.map((module) => Object.freeze({
              module,
              state: availability[module] === "unavailable" ? "unavailable" as const : "assembled" as const,
            }))),
          });
        },
      },
      character: {
        async resolveSource(input) {
          const ref = input.characterRef;
          if (characterOutcome === "timeout") return Object.freeze({ status: "timeout" });
          if (characterOutcome === "cancelled") return Object.freeze({ status: "cancelled" });
          if (characterOutcome === "stale") {
            const staleReason = reasonCode === "ref_not_found" || reasonCode === "ref_disabled"
              ? reasonCode
              : "ref_stale";
            return Object.freeze({
              status: "stale",
              ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
              reasonCode: staleReason,
            });
          }
          if (characterOutcome === "not-found") {
            return Object.freeze({
              status: "stale",
              ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
              reasonCode: "ref_not_found" as const,
            });
          }
          if (characterOutcome === "disabled") {
            return Object.freeze({
              status: "stale",
              ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
              reasonCode: "ref_disabled" as const,
            });
          }
          if (characterOutcome === "silent-latest" || characterOutcome === "rewrite-revision") {
            const revision = typeof rewriteRevision === "number" ? rewriteRevision : ref.revision + 1;
            return Object.freeze({
              status: "selected",
              ref: Object.freeze({ kind: ref.kind, id: ref.id, revision }),
            });
          }
          return Object.freeze({
            status: "selected",
            ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
          });
        },
      },
      policy: {
        async resolveSource(input) {
          if (policyOutcome === "timeout") return Object.freeze({ status: "timeout" });
          if (policyOutcome === "cancelled") return Object.freeze({ status: "cancelled" });
          return Object.freeze({
            status: "selected",
            permissionProfile: input.permissionProfile,
          });
        },
      },
    };
    return Object.freeze(ports);
  });
}

function buildHarnessPorts(
  skillUnavailable: boolean,
  observers: ScriptedResolveStartObserversV1,
): AgentResolverPortsV1 {
  return Object.freeze({
    capability: {
      async resolveAssembly(input: { requested: readonly string[] }) {
        observers.capabilityCalls += 1;
        return Object.freeze({
          status: "ready" as const,
          availability: Object.freeze(input.requested.map((module: string) => Object.freeze({
            module,
            state: skillUnavailable && module === "skill" ? "unavailable" as const : "assembled" as const,
          }))),
        });
      },
    },
    character: {
      async resolveSource(input: { characterRef: { kind: string; id: string; revision: number } }) {
        return Object.freeze({
          status: "selected" as const,
          ref: Object.freeze({
            kind: input.characterRef.kind,
            id: input.characterRef.id,
            revision: input.characterRef.revision,
          }),
        });
      },
    },
    policy: {
      async resolveSource(input: { permissionProfile: unknown }) {
        return Object.freeze({
          status: "selected" as const,
          permissionProfile: input.permissionProfile,
        });
      },
    },
  }) as AgentResolverPortsV1;
}

export function buildScriptedResolveStartHarnessV1(
  plan: unknown,
): AgentInputBuilderResultV1<ScriptedResolveStartHarnessV1> {
  return runBuilder(() => {
    const object = requireClosed(plan, "");
    rejectPlanKeys(object, new Set(HARNESS_DECLARED), "");
    const missing = firstMissing(object.values, HARNESS_REQUIRED);
    if (missing !== undefined) fail(`/${missing}`, "missing_field");
    if (object.values.get("schemaVersion") !== 1) fail("/schemaVersion", "invalid_shape");

    const startInput = copyJsonValue(object.values.get("startInput"), "/startInput");
    const runtimeBuilt = buildResolutionRuntimeV1(object.values.get("runtime"));
    if (runtimeBuilt.status !== "ready") {
      fail(runtimeBuilt.field === "" ? "/runtime" : `/runtime${runtimeBuilt.field}`, runtimeBuilt.reasonCode);
    }
    const layers = copyJsonValue(object.values.get("layers"), "/layers");

    let sessionMode = "active";
    if (object.values.has("session")) {
      const session = object.values.get("session");
      if (typeof session !== "string" || !SESSION_MODES.has(session)) {
        fail("/session", "invalid_shape");
      }
      sessionMode = session;
    }

    let lookup = "ok";
    if (object.values.has("lookup")) {
      const lookupValue = object.values.get("lookup");
      if (typeof lookupValue !== "string" || !LOOKUP_MODES.has(lookupValue)) {
        fail("/lookup", "invalid_shape");
      }
      lookup = lookupValue;
    }

    let freezeThrow: string | undefined;
    if (object.values.has("freezeThrow")) {
      const thrown = object.values.get("freezeThrow");
      if (thrown !== "REF_STALE") fail("/freezeThrow", "invalid_shape");
      freezeThrow = thrown;
    }

    let skillUnavailable = false;
    if (object.values.has("skillUnavailable")) {
      const flag = object.values.get("skillUnavailable");
      if (typeof flag !== "boolean") fail("/skillUnavailable", "invalid_shape");
      skillUnavailable = flag;
    }

    let aborted = false;
    if (object.values.has("aborted")) {
      const flag = object.values.get("aborted");
      if (typeof flag !== "boolean") fail("/aborted", "invalid_shape");
      aborted = flag;
    }

    const observers: ScriptedResolveStartObserversV1 = {
      freezeCalls: {},
      capabilityCalls: 0,
    };
    const store = object.values.has("store")
      ? wrapStore(copyLiveHandle(object.values.get("store"), "/store"))
      : defaultStore();
    const clock = object.values.has("clock")
      ? copyLiveHandle(object.values.get("clock"), "/clock")
      : defaultClock(1000, 1000);
    const digest = object.values.has("capabilityContextDigest")
      ? object.values.get("capabilityContextDigest")
      : CONTEXT_DIGEST;
    if (typeof digest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(digest)) {
      fail("/capabilityContextDigest", "invalid_shape");
    }

    const envelope: Record<string, unknown> = {
      schemaVersion: 1,
      startInput,
      runtime: runtimeBuilt.value,
      ports: buildHarnessPorts(skillUnavailable, observers),
      layers,
      session: createSessionPort(sessionMode),
      snapshots: createSnapshots(lookup),
      freezeByKind: createFreezeByKind(freezeThrow, observers.freezeCalls),
      store,
      clock,
      capabilityContextDigest: digest,
    };
    if (aborted) {
      envelope.signal = AbortSignal.abort();
    }
    return Object.freeze({
      envelope: Object.freeze(envelope),
      observers,
    });
  });
}

function normalizeIntentVariant(variant: string): string {
  if (variant === "run-absent") return "run-absent-ok";
  if (variant === "secret-args") return "args-not-in-error";
  return variant;
}

export function buildScriptedIntentEnvelopeV1(plan: unknown): AgentInputBuilderResultV1<unknown> {
  return runBuilder(() => {
    const object = requireClosed(plan, "");
    rejectPlanKeys(object, new Set(INTENT_PLAN_DECLARED), "");
    const missing = firstMissing(object.values, INTENT_PLAN_REQUIRED);
    if (missing !== undefined) fail(`/${missing}`, "missing_field");
    const variantRaw = object.values.get("variant");
    if (typeof variantRaw !== "string" || !INTENT_VARIANT_SET.has(variantRaw)) {
      fail("/variant", "invalid_shape");
    }
    const variant = normalizeIntentVariant(variantRaw);
    const expiresAt = variant === "expired" ? EXP_PAST : EXP_FUTURE;
    const implementationRef = variant === "ref-stale" ? SKILL_B : SKILL_A;
    const args = variant === "hash-mismatch"
      ? ARGS_BAD
      : variant === "args-not-in-error"
        ? Object.freeze({ n: 2, secret: SECRET_ARGS })
        : ARGS_OK;
    const owner = variant === "owner-mismatch" ? OTHER_OWNER : RESOLUTION_TEST_OWNER_V1;
    const hashOk = hashPreparedIntentArgs(ARGS_OK);
    const envelope: Record<string, unknown> = {
      schemaVersion: 1,
      kind: "skill",
      intent: Object.freeze({
        schemaVersion: 1,
        kind: "skill",
        intentRef: INTENT_REF,
        implementationRef,
        canonicalArgsHash: hashOk,
        expiresAt,
      }),
      args,
      frozenRefs: Object.freeze([SKILL_A]),
      expectedOwner: RESOLUTION_TEST_OWNER_V1,
      owner,
      clock: defaultClock(NOW_MS, NOW_MS),
    };
    if (variant === "run-mismatch") {
      envelope.expectedRunRef = RUN_A;
      envelope.runRef = RUN_B;
    }
    return freezeDeep(envelope);
  });
}

function identityStartCommand(command: unknown, idempotencyKey: unknown): Record<string, unknown> {
  const fallback: Record<string, unknown> = {
    schemaVersion: 1,
    sessionRef: { kind: SESSION_REF.kind, id: SESSION_REF.id, revision: SESSION_REF.revision },
    idempotencyKey: typeof idempotencyKey === "string" ? idempotencyKey : START_MIN_KEY,
    prompt: { kind: "text", text: "ok" },
  };
  const object = readClosedObject(command);
  if (!object) return fallback;
  const sessionRef = object.values.get("sessionRef");
  const key = object.values.get("idempotencyKey");
  if (sessionRef !== undefined) fallback.sessionRef = copyJsonValue(sessionRef, "/command/sessionRef");
  if (typeof key === "string") fallback.idempotencyKey = key;
  return fallback;
}

function receiptFromMerge(
  owner: OwnerScope,
  command: unknown,
  executor: unknown,
  policySource: unknown,
  layers: unknown,
  idempotencyKey: unknown,
): unknown {
  const runtime = { schemaVersion: 1 as const, owner };
  const canonical = canonicalizeAgentStartInput(command, runtime);
  const merged = mergeResolutionV1({
    schemaVersion: 1,
    command,
    executor,
    policySource,
    layers,
  });
  if (canonical.status === "valid" && merged.status === "merged") {
    const input: {
      owner: OwnerScope;
      sessionRef: ExactRef<"session">;
      idempotencyKey: string;
      executor: typeof merged.executor;
      skillRefs: typeof merged.skillRefs;
      toolRefs: typeof merged.toolRefs;
      mcpServerRefs: typeof merged.mcpServerRefs;
      contextMountRefs: typeof merged.contextSourceRefs;
      mode: typeof merged.mode;
      inputFingerprint: typeof canonical.inputFingerprint;
      budget?: typeof merged.budget;
    } = {
      owner,
      sessionRef: canonical.value.sessionRef,
      idempotencyKey: canonical.value.idempotencyKey,
      executor: merged.executor,
      skillRefs: merged.skillRefs,
      toolRefs: merged.toolRefs,
      mcpServerRefs: merged.mcpServerRefs,
      contextMountRefs: merged.contextSourceRefs,
      mode: merged.mode,
      inputFingerprint: canonical.inputFingerprint,
    };
    if (merged.budget !== undefined) input.budget = merged.budget;
    return buildCommittedReceipt(input);
  }
  const identity = identityStartCommand(command, idempotencyKey);
  const identityCanonical = canonicalizeAgentStartInput(identity, runtime);
  const identityMerged = mergeResolutionV1({
    schemaVersion: 1,
    command: identity,
    executor: EXEC_DEFAULT,
    policySource: POLICY_ABSENT,
    layers: { runtime: LAYER_EMPTY, host: LAYER_EMPTY },
  });
  if (identityCanonical.status !== "valid" || identityMerged.status !== "merged") {
    fail("/command", "invalid_shape");
  }
  return buildCommittedReceipt({
    owner,
    sessionRef: identityCanonical.value.sessionRef,
    idempotencyKey: identityCanonical.value.idempotencyKey,
    executor: identityMerged.executor,
    skillRefs: identityMerged.skillRefs,
    toolRefs: identityMerged.toolRefs,
    mcpServerRefs: identityMerged.mcpServerRefs,
    contextMountRefs: identityMerged.contextSourceRefs,
    mode: identityMerged.mode,
    inputFingerprint: identityCanonical.inputFingerprint,
  });
}

export function buildExplainEnvelopeV1(plan: unknown): AgentInputBuilderResultV1<unknown> {
  return runBuilder(() => {
    const object = requireClosed(plan, "");
    rejectPlanKeys(object, new Set(EXPLAIN_DECLARED), "");
    const missing = firstMissing(object.values, EXPLAIN_REQUIRED);
    if (missing !== undefined) fail(`/${missing}`, "missing_field");
    const ownerValue = copyJsonValue(object.values.get("owner"), "/owner");
    const ownerObject = requireClosed(ownerValue, "/owner");
    rejectPlanKeys(ownerObject, new Set(OWNER_KEYS), "/owner");
    const appId = ownerObject.values.get("appId");
    const ownerSubjectId = ownerObject.values.get("ownerSubjectId");
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
      fail("/owner", "invalid_shape");
    }
    const owner = Object.freeze({ appId, ownerSubjectId });
    const command = object.values.get("command");
    const executor = object.values.get("executor");
    const policySource = object.values.get("policySource");
    const layers = object.values.get("layers");
    const redaction = copyJsonValue(object.values.get("redaction"), "/redaction");
    const idempotencyKey = object.values.get("idempotencyKey");
    if (typeof idempotencyKey !== "string") fail("/idempotencyKey", "invalid_shape");
    const commandCopy = copyJsonValue(command, "/command");
    const executorCopy = typeof executor === "object" && executor !== null
      ? copyJsonValue(executor, "/executor")
      : executor;
    const policyCopy = copyJsonValue(policySource, "/policySource");
    const layersCopy = copyJsonValue(layers, "/layers");
    const receipt = receiptFromMerge(
      owner,
      commandCopy,
      executorCopy,
      policyCopy,
      layersCopy,
      idempotencyKey,
    );
    return freezeDeep({
      schemaVersion: 1,
      owner,
      receipt,
      command: commandCopy,
      executor: executorCopy,
      policySource: policyCopy,
      layers: layersCopy,
      redaction,
      idempotencyKey,
    });
  });
}

export {
  CONTEXT_DIGEST as RESOLUTION_TEST_CONTEXT_DIGEST_V1,
  STORE_EPOCH as RESOLUTION_TEST_STORE_EPOCH_V1,
  defaultRuntime as resolutionTestRuntimeV1,
};
