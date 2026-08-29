import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { classifySkillExecutionKindV1 } from "./execution-kind.js";
import { validateSkillIntentTurnV1 } from "./intent-turn.js";
import { validateSkillInvocationHandleCoreV1 } from "./invocation-handle.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-invoke-skill-v1\0";
const ID_TAG = "prologue-m3-invoke-skill-id-v1\0";
export const M3_INVOKE_SKILL_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "executionMode"]);
const INVOKE_REQUIRED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "runRef",
  "turnRef",
  "operationRef",
  "target",
  "args",
  "idempotencyKey",
]);
const MODES = new Set(["full", "model_only"]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;

export type M3InvokeSkillHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-invoke-skill";
  invocationRef: ExactRef<"skill-invocation">;
  operationRef: ExactRef<"operation">;
  state: "prepared";
  mode: "finite";
  replayed: boolean;
  handleDigest: `sha256:${string}`;
}>;

export type M3InvokeSkillErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_MODE_UNAVAILABLE";

export type M3InvokeSkillResultV1 =
  | Readonly<{ status: "ok"; handle: M3InvokeSkillHandleV1 }>
  | Readonly<{ status: "error"; code: M3InvokeSkillErrorCodeV1 }>;

export type M3InvokeSkillTargetV1 = Readonly<{
  invoke(input: unknown): Promise<M3InvokeSkillResultV1>;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function deriveM3InvokeSkillInvocationIdV1(idempotencyKey: string): string {
  const digest = sha256Digest(UTF8.encode(`${ID_TAG}${idempotencyKey}`));
  return `skinv.${digest.slice("sha256:".length)}`;
}

export function computeM3InvokeSkillHandleDigestV1(input: Readonly<{
  invocationRef: ExactRef<"skill-invocation">;
  operationRef: ExactRef<"operation">;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-invoke-skill",
      invocationRef: copyExactRef(input.invocationRef),
      operationRef: copyExactRef(input.operationRef),
      mode: "finite",
      idempotencyKey: input.idempotencyKey,
    },
    limits: M3_INVOKE_SKILL_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function isOrdinary(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function factoryInvalid(): never {
  throw Object.freeze({ code: "RUNTIME_OPTIONS_INVALID" as const });
}

function closedMap(value: unknown, required: readonly string[]): Map<string, unknown> | undefined {
  if (!isOrdinary(value)) return undefined;
  const allowed = new Set(required);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string")) return undefined;
  const values = new Map<string, unknown>();
  for (const key of keys as string[]) {
    if (!allowed.has(key)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return undefined;
    }
    values.set(key, descriptor.value);
  }
  for (const name of required) {
    if (!values.has(name)) return undefined;
  }
  return values;
}

function copyRef<K extends string>(value: unknown, kind: K): ExactRef<K> | undefined {
  const snapshot = closedMap(value, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.get("kind") !== kind) return undefined;
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (typeof id !== "string" || !ID_PATTERN.test(id) || UTF8.encode(id).byteLength > 256) return undefined;
  if (
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    !Number.isSafeInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 1 ||
    revision > REVISION_MAX
  ) {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

function closedArgs(value: unknown): boolean {
  if (!isOrdinary(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return false;
    }
  }
  return true;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function invalid(): M3InvokeSkillResultV1 {
  return { status: "error", code: "SKILL_INVALID_MANIFEST" };
}

export function createM3InvokeSkillTargetV1(input: unknown): M3InvokeSkillTargetV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const executionMode = factory.get("executionMode");
  if (typeof executionMode !== "string" || !MODES.has(executionMode)) factoryInvalid();
  const seen = new Map<string, ExactRef<"operation">>();
  return Object.freeze({
    async invoke(raw: unknown): Promise<M3InvokeSkillResultV1> {
      if (executionMode === "model_only") {
        return { status: "error", code: "SKILL_MODE_UNAVAILABLE" };
      }
      const request = closedMap(raw, INVOKE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const sessionRef = copyRef(request.get("sessionRef"), "session");
      const runRef = copyRef(request.get("runRef"), "agent-run");
      const turnRef = copyRef(request.get("turnRef"), "turn");
      const operationRef = copyRef(request.get("operationRef"), "operation");
      const idempotencyKey = request.get("idempotencyKey");
      const args = request.get("args");
      if (
        !sessionRef ||
        !runRef ||
        !turnRef ||
        !operationRef ||
        typeof idempotencyKey !== "string" ||
        idempotencyKey.includes("\0") ||
        UTF8.encode(idempotencyKey).byteLength < 1 ||
        UTF8.encode(idempotencyKey).byteLength > 256 ||
        !closedArgs(args)
      ) {
        return invalid();
      }
      const prior = seen.get(idempotencyKey);
      if (prior && (prior.id !== operationRef.id || prior.revision !== operationRef.revision)) {
        return invalid();
      }
      const target = closedMap(request.get("target"), ["kind", "skillRef"]) ??
        closedMap(request.get("target"), ["kind", "intent"]);
      if (!target) return invalid();
      const kind = target.get("kind");
      if (kind === "skill-ref") {
        if (!copyRef(target.get("skillRef"), "skill")) return invalid();
      } else if (kind === "skill-intent") {
        const intent = validateSkillIntentTurnV1(target.get("intent"));
        if (intent.status !== "ok") return invalid();
        if (!sameRef(intent.value.runRef, runRef) || !sameRef(intent.value.turnRef, turnRef)) return invalid();
      } else {
        return invalid();
      }
      const mode = classifySkillExecutionKindV1(Object.freeze({ kind: "finite" }));
      if (mode.status !== "ok") return invalid();
      const invocationRef = Object.freeze({
        kind: "skill-invocation" as const,
        id: deriveM3InvokeSkillInvocationIdV1(idempotencyKey),
        revision: 1,
      });
      const replayed = seen.has(idempotencyKey);
      const core = validateSkillInvocationHandleCoreV1(Object.freeze({
        invocationRef,
        operationRef,
        state: "prepared",
        mode: "finite",
        replayed,
      }));
      if (core.status !== "ok") return invalid();
      const handleDigest = computeM3InvokeSkillHandleDigestV1({
        invocationRef: core.value.invocationRef,
        operationRef: core.value.operationRef,
        idempotencyKey,
      });
      if (!handleDigest) return invalid();
      seen.set(idempotencyKey, operationRef);
      return {
        status: "ok",
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-invoke-skill" as const,
          invocationRef: core.value.invocationRef,
          operationRef: core.value.operationRef,
          state: "prepared" as const,
          mode: "finite" as const,
          replayed: core.value.replayed,
          handleDigest,
        }),
      };
    },
  });
}
