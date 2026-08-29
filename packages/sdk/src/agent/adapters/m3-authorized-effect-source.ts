import { persistPreparedEffectAuthorizeByPolicyV1 } from "../core/application/persist-effect-authorize.js";
import { computeM3AuthorizedEffectHandleDigestV1 } from "../core/domain/m3-authorized-effect.js";
import type {
  M3AuthorizedEffectResultV1,
  M3AuthorizedEffectSourceV1,
} from "../core/ports/m3-authorized-effect.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "runtimeOwner"]);
const AUTHORIZE_REQUIRED = Object.freeze([
  "schemaVersion",
  "policyHandle",
  "policyReceiptRef",
  "idempotencyKey",
]);
const POLICY_HANDLE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "effectRef",
  "inputHash",
  "decision",
  "reasonCode",
  "hard",
  "targetFingerprint",
  "handleDigest",
]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const UTF8 = new TextEncoder();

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

function captureMethod(store: unknown, name: "get" | "commit"): ((input: unknown) => Promise<unknown>) | undefined {
  if (!isOrdinary(store)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(store, name);
  if (!descriptor || typeof descriptor.value !== "function" || descriptor.enumerable !== true) return undefined;
  const method = descriptor.value as (this: unknown, input: unknown) => Promise<unknown>;
  return (input: unknown) => Reflect.apply(method, store, [input]);
}

function copyOwner(value: unknown): OwnerScope | undefined {
  const snapshot = closedMap(value, OWNER_REQUIRED);
  if (!snapshot) return undefined;
  const appId = snapshot.get("appId");
  const ownerSubjectId = snapshot.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
  return Object.freeze({ appId, ownerSubjectId });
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

function asDigest(value: unknown): `sha256:${string}` | undefined {
  return typeof value === "string" && SHA_PATTERN.test(value) ? value as `sha256:${string}` : undefined;
}

function asIdempotencyKey(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("\0")) return undefined;
  const bytes = UTF8.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function copyPolicyHandle(value: unknown): ExactRef<"effect"> | undefined {
  const snapshot = closedMap(value, POLICY_HANDLE_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-policy-decision" || snapshot.get("decision") !== "allow") return undefined;
  if (typeof snapshot.get("hard") !== "boolean") return undefined;
  if (typeof snapshot.get("reasonCode") !== "string") return undefined;
  if (!asDigest(snapshot.get("inputHash")) || !asDigest(snapshot.get("targetFingerprint")) || !asDigest(snapshot.get("handleDigest"))) {
    return undefined;
  }
  return copyRef(snapshot.get("effectRef"), "effect");
}

function invalid(): M3AuthorizedEffectResultV1 {
  return Object.freeze({ status: "error" as const, code: "EFFECT_INVALID" as const });
}

export function createM3AuthorizedEffectSourceV1(input: unknown): M3AuthorizedEffectSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const runtimeOwner = copyOwner(factory.get("runtimeOwner"));
  if (!capturedGet || !capturedCommit || !runtimeOwner) factoryInvalid();
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  return Object.freeze({
    async authorize(raw: unknown): Promise<M3AuthorizedEffectResultV1> {
      const request = closedMap(raw, AUTHORIZE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const effectRef = copyPolicyHandle(request.get("policyHandle"));
      const policyReceiptRef = copyRef(request.get("policyReceiptRef"), "policy-receipt");
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      if (!effectRef || !policyReceiptRef || !idempotencyKey) return invalid();
      const persisted = await persistPreparedEffectAuthorizeByPolicyV1(Object.freeze({
        store: persistStore,
        runtimeOwner,
        command: Object.freeze({
          kind: "authorize-by-policy" as const,
          effectRef,
          policyReceiptRef,
        }),
        idempotencyKey,
      }));
      if (persisted.status !== "ok") return persisted;
      if (persisted.value.record.state !== "authorized" || persisted.value.record.authorizationSource !== "policy") {
        return invalid();
      }
      const authorizedRef = copyRef(persisted.value.effectRef, "effect");
      if (!authorizedRef) return invalid();
      const handleDigest = computeM3AuthorizedEffectHandleDigestV1({
        effectRef: authorizedRef,
        inputHash: persisted.value.record.inputHash,
        storeRevision: persisted.value.storeRevision,
        policyReceiptRef,
        idempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-authorized-effect" as const,
          effectRef: authorizedRef,
          state: "authorized" as const,
          inputHash: persisted.value.record.inputHash,
          storeRevision: persisted.value.storeRevision,
          handleDigest,
        }),
      });
    },
  });
}
