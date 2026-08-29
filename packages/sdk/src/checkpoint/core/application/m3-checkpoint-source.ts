import { persistCheckpointV1 } from "./persist-checkpoint.js";
import { getCheckpointV1 } from "./get-checkpoint.js";
import { validateCreateCheckpointInputV1 } from "../domain/create-input.js";
import {
  computeM3CheckpointHandleDigestV1,
  type M3CheckpointInspectResultV1,
  type M3CheckpointPrepareResultV1,
  type M3CheckpointSourceV1,
} from "../domain/m3-checkpoint.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "runtimeOwner"]);
const PREPARE_REQUIRED = Object.freeze(["schemaVersion", "create", "checkpointId"]);
const INSPECT_REQUIRED = Object.freeze(["schemaVersion", "checkpointRef"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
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

function asCheckpointId(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("\0")) return undefined;
  const bytes = UTF8.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function copyCheckpointRef(value: unknown): ExactRef<"checkpoint"> | undefined {
  const snapshot = closedMap(value, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.get("kind") !== "checkpoint") return undefined;
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (typeof id !== "string" || typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) {
    return undefined;
  }
  return Object.freeze({ kind: "checkpoint" as const, id, revision });
}

export function createM3CheckpointSourceV1(input: unknown): M3CheckpointSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const runtimeOwner = copyOwner(factory.get("runtimeOwner"));
  if (!capturedGet || !capturedCommit || !runtimeOwner) factoryInvalid();
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  const inspectStore = Object.freeze({ get: capturedGet });
  return Object.freeze({
    async prepare(raw: unknown): Promise<M3CheckpointPrepareResultV1> {
      const request = closedMap(raw, PREPARE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) {
        return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      }
      const checkpointId = asCheckpointId(request.get("checkpointId"));
      const created = validateCreateCheckpointInputV1(request.get("create"));
      if (!checkpointId || created.status !== "ok") {
        return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      }
      if (created.value.reason !== "before_mutation") {
        return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      }
      const persisted = await persistCheckpointV1(Object.freeze({
        store: persistStore,
        runtimeOwner,
        checkpointId,
        command: Object.freeze({ kind: "begin-capture" as const }),
        idempotencyKey: created.value.idempotencyKey,
      }));
      if (persisted.status !== "ok") return persisted;
      if (persisted.value.record.state !== "capturing") {
        return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      }
      const checkpointRef = copyCheckpointRef(persisted.value.checkpointRef);
      if (!checkpointRef) return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      const handleDigest = computeM3CheckpointHandleDigestV1({
        checkpointRef,
        storeRevision: persisted.value.storeRevision,
        idempotencyKey: created.value.idempotencyKey,
      });
      if (!handleDigest) return { status: "error", code: "CHECKPOINT_INPUT_INVALID" };
      return {
        status: "ok",
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-before-mutation-checkpoint" as const,
          checkpointRef,
          state: "capturing" as const,
          reason: "before_mutation" as const,
          storeRevision: persisted.value.storeRevision,
          handleDigest,
        }),
      };
    },
    inspect(raw: unknown): Promise<M3CheckpointInspectResultV1> {
      const request = closedMap(raw, INSPECT_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) {
        return Promise.resolve({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
      }
      return getCheckpointV1(Object.freeze({
        store: inspectStore,
        runtimeOwner,
        checkpointRef: request.get("checkpointRef"),
      }));
    },
  });
}
