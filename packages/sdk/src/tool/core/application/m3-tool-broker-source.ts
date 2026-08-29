import type { ExactRef } from "../../../kernel/identity.js";
import {
  computeM3ToolCallHandleDigestV1,
  deriveM3ToolCallIdV1,
  type M3ToolCallHandleV1,
} from "../domain/m3-tool-broker.js";

export type M3ToolCallResultV1 =
  | Readonly<{ status: "ok"; handle: M3ToolCallHandleV1 }>
  | Readonly<{ status: "error"; code: "TOOL_INPUT_INVALID" }>;

export type M3ToolBrokerSourceV1 = Readonly<{
  prepare(input: unknown): Promise<M3ToolCallResultV1>;
}>;

const FACTORY_REQUIRED = Object.freeze(["schemaVersion"]);
const PREPARE_REQUIRED = Object.freeze([
  "schemaVersion",
  "authorizedHandle",
  "commandHandle",
  "toolRef",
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
const COMMAND_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "effectRef",
  "checkpointRef",
  "rootRef",
  "state",
  "commandKind",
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

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function copyAuthorizedHandle(value: unknown): Readonly<{
  effectRef: ExactRef<"effect">;
  handleDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, AUTHORIZED_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-authorized-effect" || snapshot.get("state") !== "authorized") return undefined;
  const effectRef = copyRef(snapshot.get("effectRef"), "effect");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!effectRef || !asDigest(snapshot.get("inputHash")) || !handleDigest || asRevision(snapshot.get("storeRevision")) === undefined) {
    return undefined;
  }
  return Object.freeze({ effectRef, handleDigest });
}

function copyCommandHandle(value: unknown): Readonly<{
  effectRef: ExactRef<"effect">;
  handleDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, COMMAND_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (
    snapshot.get("kind") !== "m3-authorized-root-command" ||
    snapshot.get("state") !== "prepared" ||
    snapshot.get("commandKind") !== "execute-program"
  ) {
    return undefined;
  }
  const effectRef = copyRef(snapshot.get("effectRef"), "effect");
  const checkpointRef = copyRef(snapshot.get("checkpointRef"), "checkpoint");
  const rootRef = copyRef(snapshot.get("rootRef"), "authorized-root");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!effectRef || !checkpointRef || !rootRef || !handleDigest) return undefined;
  return Object.freeze({ effectRef, handleDigest });
}

function invalid(): M3ToolCallResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_INPUT_INVALID" as const });
}

export function createM3ToolBrokerSourceV1(input: unknown): M3ToolBrokerSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  return Object.freeze({
    async prepare(raw: unknown): Promise<M3ToolCallResultV1> {
      const request = closedMap(raw, PREPARE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const authorized = copyAuthorizedHandle(request.get("authorizedHandle"));
      const command = copyCommandHandle(request.get("commandHandle"));
      const toolRef = copyRef(request.get("toolRef"), "tool");
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      if (!authorized || !command || !toolRef || !idempotencyKey) return invalid();
      if (!sameRef(authorized.effectRef, command.effectRef)) return invalid();
      const callRef = Object.freeze({
        kind: "tool-call" as const,
        id: deriveM3ToolCallIdV1(idempotencyKey),
        revision: 1 as const,
      });
      const handleDigest = computeM3ToolCallHandleDigestV1({
        callRef,
        effectRef: authorized.effectRef,
        toolRef,
        authorizedHandleDigest: authorized.handleDigest,
        commandHandleDigest: command.handleDigest,
        idempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-tool-call" as const,
          callRef,
          effectRef: authorized.effectRef,
          toolRef,
          state: "prepared" as const,
          commandKind: "execute-program" as const,
          handleDigest,
        }),
      });
    },
  });
}
