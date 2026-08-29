import { compileExecuteProgramIntentV1 } from "../core/domain/execute-program-intent.js";
import { computeM3AuthorizedRootHandleDigestV1 } from "../core/domain/m3-authorized-root.js";
import type {
  M3AuthorizedRootResultV1,
  M3AuthorizedRootSourceV1,
} from "../core/ports/m3-authorized-root.js";
import type { ExactRef } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion"]);
const PREPARE_REQUIRED = Object.freeze([
  "schemaVersion",
  "authorizedHandle",
  "checkpointHandle",
  "commandIntent",
  "idempotencyKey",
]);
const AUTHORIZED_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "effectRef",
  "state",
  "inputHash",
  "storeRevision",
  "handleDigest",
]);
const CHECKPOINT_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "checkpointRef",
  "state",
  "reason",
  "storeRevision",
  "handleDigest",
]);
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

function asRevision(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    value < 1 ||
    value > REVISION_MAX
  ) {
    return undefined;
  }
  return value;
}

function asIdempotencyKey(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("\0")) return undefined;
  const bytes = UTF8.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function copyAuthorizedHandle(value: unknown): Readonly<{
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  handleDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, AUTHORIZED_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-authorized-effect" || snapshot.get("state") !== "authorized") return undefined;
  const effectRef = copyRef(snapshot.get("effectRef"), "effect");
  const inputHash = asDigest(snapshot.get("inputHash"));
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!effectRef || !inputHash || !handleDigest || asRevision(snapshot.get("storeRevision")) === undefined) {
    return undefined;
  }
  return Object.freeze({ effectRef, inputHash, handleDigest });
}

function copyCheckpointHandle(value: unknown): Readonly<{
  checkpointRef: ExactRef<"checkpoint">;
  handleDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, CHECKPOINT_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (
    snapshot.get("kind") !== "m3-before-mutation-checkpoint" ||
    snapshot.get("state") !== "capturing" ||
    snapshot.get("reason") !== "before_mutation"
  ) {
    return undefined;
  }
  const checkpointRef = copyRef(snapshot.get("checkpointRef"), "checkpoint");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!checkpointRef || !handleDigest || asRevision(snapshot.get("storeRevision")) === undefined) {
    return undefined;
  }
  return Object.freeze({ checkpointRef, handleDigest });
}

function invalid(): M3AuthorizedRootResultV1 {
  return Object.freeze({ status: "error" as const, code: "ROOT_INPUT_INVALID" as const });
}

function commandInvalid(): M3AuthorizedRootResultV1 {
  return Object.freeze({ status: "error" as const, code: "COMMAND_INTENT_INVALID" as const });
}

export function createM3AuthorizedRootSourceV1(input: unknown): M3AuthorizedRootSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  return Object.freeze({
    async prepare(raw: unknown): Promise<M3AuthorizedRootResultV1> {
      const request = closedMap(raw, PREPARE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const authorized = copyAuthorizedHandle(request.get("authorizedHandle"));
      const checkpoint = copyCheckpointHandle(request.get("checkpointHandle"));
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      if (!authorized || !checkpoint || !idempotencyKey) return invalid();
      const compiled = compileExecuteProgramIntentV1(request.get("commandIntent"));
      if (compiled.status !== "ok") return commandInvalid();
      const spec = compiled.value.spec;
      const rootRef = copyRef(spec.cwdRef.rootRef, "authorized-root");
      const cwdRef = copyRef(spec.cwdRef.ref, "opaque-path");
      if (!rootRef || !cwdRef) return invalid();
      const handleDigest = computeM3AuthorizedRootHandleDigestV1({
        effectRef: authorized.effectRef,
        checkpointRef: checkpoint.checkpointRef,
        rootRef,
        executableBasename: spec.executable.basename,
        argv: spec.argv,
        cwdRef,
        timeoutMs: spec.timeoutMs,
        outputLimitBytes: spec.outputLimitBytes,
        inputHash: authorized.inputHash,
        authorizedHandleDigest: authorized.handleDigest,
        checkpointHandleDigest: checkpoint.handleDigest,
        idempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-authorized-root-command" as const,
          effectRef: authorized.effectRef,
          checkpointRef: checkpoint.checkpointRef,
          rootRef,
          state: "prepared" as const,
          commandKind: "execute-program" as const,
          handleDigest,
        }),
      });
    },
  });
}
