import { persistPreparedEffectV1 } from "../core/application/persist-effect.js";
import { createEffectCurrentLineagePortV1 } from "../core/application/get-effect-current-lineage.js";
import type { EffectCurrentLineagePortV1 } from "../core/application/get-effect-current-lineage.js";
import {
  computeM3PreparedEffectHandleDigestV1,
} from "../core/domain/m3-prepared-effect.js";
import type {
  M3PreparedEffectPrepareResultV1,
  M3PreparedEffectSourceV1,
} from "../core/ports/m3-prepared-effect.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "runtimeOwner"]);
const PREPARE_REQUIRED = Object.freeze(["schemaVersion", "prepare", "effectRef", "idempotencyKey"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);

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

function copyEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  const snapshot = closedMap(value, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.get("kind") !== "effect") return undefined;
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (typeof id !== "string" || typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) {
    return undefined;
  }
  return Object.freeze({ kind: "effect" as const, id, revision });
}

export function createM3PreparedEffectSourceV1(input: unknown): M3PreparedEffectSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const runtimeOwner = copyOwner(factory.get("runtimeOwner"));
  if (!capturedGet || !capturedCommit || !runtimeOwner) factoryInvalid();
  let lineage: EffectCurrentLineagePortV1;
  try {
    lineage = createEffectCurrentLineagePortV1(Object.freeze({
      store: Object.freeze({ get: capturedGet }),
      runtimeOwner,
    }));
  } catch {
    factoryInvalid();
  }
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  return Object.freeze({
    async prepare(raw: unknown): Promise<M3PreparedEffectPrepareResultV1> {
      const request = closedMap(raw, PREPARE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) {
        return { status: "error", code: "EFFECT_INVALID" };
      }
      const idempotencyKey = request.get("idempotencyKey");
      if (typeof idempotencyKey !== "string") {
        return { status: "error", code: "EFFECT_INVALID" };
      }
      const persisted = await persistPreparedEffectV1(Object.freeze({
        store: persistStore,
        runtimeOwner,
        prepare: request.get("prepare"),
        effectRef: request.get("effectRef"),
        idempotencyKey,
      }));
      if (persisted.status !== "ok") return persisted;
      if (persisted.value.record.state !== "prepared") {
        return { status: "error", code: "EFFECT_INVALID" };
      }
      const effectRef = copyEffectRef(persisted.value.effectRef);
      if (!effectRef) return { status: "error", code: "EFFECT_INVALID" };
      const handleDigest = computeM3PreparedEffectHandleDigestV1({
        effectRef,
        inputHash: persisted.value.record.inputHash,
        storeRevision: persisted.value.storeRevision,
        idempotencyKey,
      });
      if (!handleDigest) return { status: "error", code: "EFFECT_INVALID" };
      return {
        status: "ok",
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-prepared-effect" as const,
          effectRef,
          state: "prepared" as const,
          inputHash: persisted.value.record.inputHash,
          storeRevision: persisted.value.storeRevision,
          handleDigest,
        }),
      };
    },
    inspect(raw: unknown) {
      return lineage.inspectCurrent(raw);
    },
  });
}
