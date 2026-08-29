import { startAgentRunWithPermissionCurrentV1 } from "../core/application/start-agent.js";
import { activateAgentTurnV1 } from "../core/application/activate-agent-turn.js";
import {
  computeM3AgentLoopHandleDigestV1,
  computeM3AgentRunIdempotencyKeyV1,
  computeM3AgentTurnHandleDigestV1,
} from "../core/domain/m3-agent-loop.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze([
  "schemaVersion",
  "store",
  "clock",
  "runtime",
  "session",
  "operations",
  "snapshots",
]);
const START_REQUIRED = Object.freeze(["schemaVersion", "bootstrap", "toolCallHandle", "candidateRef"]);
const ACTIVATE_REQUIRED = Object.freeze(["schemaVersion", "handle", "idempotencyKey"]);
const BOOTSTRAP_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "receipt",
  "sessionRef",
  "idempotencyKey",
  "compositionRef",
  "receiptFingerprint",
  "bootstrapDigest",
]);
const TOOL_CALL_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "callRef",
  "effectRef",
  "toolRef",
  "state",
  "commandKind",
  "handleDigest",
]);
const HANDLE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "runRef",
  "sessionRef",
  "operationRef",
  "state",
  "toolCallRef",
  "handleDigest",
]);
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SNAPSHOTS_REQUIRED = Object.freeze(["get"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const START_CODES = new Set([
  "AGENT_INPUT_INVALID",
  "AGENT_START_DENIED",
  "AGENT_START_TIMEOUT",
  "IDEMPOTENCY_CONFLICT",
  "PERMISSION_CURRENT_UNPUBLISHED",
  "PERMISSION_CURRENT_MISMATCH",
  "PERMISSION_CURRENT_INVALID",
  "PERMISSION_CURRENT_NOT_FOUND",
]);
const ACTIVATE_CODES = new Set([
  "AGENT_INPUT_INVALID",
  "INVALID_RUN_TRANSITION",
  "PERMISSION_CURRENT_NOT_FOUND",
  "RESOLUTION_DENIED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
]);
const UTF8 = new TextEncoder();

export type M3AttachedAgentLoopResultV1 =
  | Readonly<{ status: "ok"; handle: Readonly<Record<string, unknown>> }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AttachedAgentLoopSourceV1 = Readonly<{
  start(input: unknown): Promise<M3AttachedAgentLoopResultV1>;
  activate(input: unknown): Promise<M3AttachedAgentLoopResultV1>;
}>;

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

function captureMethod(target: unknown, name: string): ((...args: readonly unknown[]) => unknown) | undefined {
  if (!isOrdinary(target)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  if (!descriptor || typeof descriptor.value !== "function" || descriptor.enumerable !== true) return undefined;
  const method = descriptor.value as (this: unknown, ...args: readonly unknown[]) => unknown;
  return (...args: readonly unknown[]) => Reflect.apply(method, target, args);
}

function copyOwner(value: unknown): OwnerScope | undefined {
  const snapshot = closedMap(value, OWNER_REQUIRED);
  if (!snapshot) return undefined;
  const appId = snapshot.get("appId");
  const ownerSubjectId = snapshot.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
  return Object.freeze({ appId, ownerSubjectId });
}

function copyRuntime(value: unknown): Readonly<{ schemaVersion: 1; owner: OwnerScope }> | undefined {
  const snapshot = closedMap(value, RUNTIME_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  const owner = copyOwner(snapshot.get("owner"));
  if (!owner) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, owner });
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

function copyBootstrap(value: unknown): Readonly<{
  receipt: unknown;
  idempotencyKey: string;
  bootstrapDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, BOOTSTRAP_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-start-bootstrap") return undefined;
  const sessionRef = copyRef(snapshot.get("sessionRef"), "session");
  const compositionRef = copyRef(snapshot.get("compositionRef"), "agent-resolution-receipt");
  const receiptFingerprint = asDigest(snapshot.get("receiptFingerprint"));
  const bootstrapDigest = asDigest(snapshot.get("bootstrapDigest"));
  const idempotencyKey = asIdempotencyKey(snapshot.get("idempotencyKey"));
  const receipt = snapshot.get("receipt");
  if (!sessionRef || !compositionRef || !receiptFingerprint || !bootstrapDigest || !idempotencyKey || !isOrdinary(receipt)) {
    return undefined;
  }
  return Object.freeze({ receipt, idempotencyKey, bootstrapDigest });
}

function copyToolCallHandle(value: unknown): ExactRef<"tool-call"> | undefined {
  const snapshot = closedMap(value, TOOL_CALL_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (
    snapshot.get("kind") !== "m3-tool-call" ||
    snapshot.get("state") !== "prepared" ||
    snapshot.get("commandKind") !== "execute-program"
  ) {
    return undefined;
  }
  const callRef = copyRef(snapshot.get("callRef"), "tool-call");
  const effectRef = copyRef(snapshot.get("effectRef"), "effect");
  const toolRef = copyRef(snapshot.get("toolRef"), "tool");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!callRef || !effectRef || !toolRef || !handleDigest) return undefined;
  return callRef;
}

function copyToolCallDigest(value: unknown): `sha256:${string}` | undefined {
  const snapshot = closedMap(value, TOOL_CALL_REQUIRED);
  return snapshot ? asDigest(snapshot.get("handleDigest")) : undefined;
}

function copyLoopHandle(value: unknown): ExactRef<"agent-run"> | undefined {
  const snapshot = closedMap(value, HANDLE_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-agent-loop" || snapshot.get("state") !== "prepared") return undefined;
  const runRef = copyRef(snapshot.get("runRef"), "agent-run");
  const sessionRef = copyRef(snapshot.get("sessionRef"), "session");
  const operationRef = copyRef(snapshot.get("operationRef"), "operation");
  const toolCallRef = copyRef(snapshot.get("toolCallRef"), "tool-call");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!runRef || !sessionRef || !operationRef || !toolCallRef || !handleDigest) return undefined;
  return runRef;
}

function readErrorCode(value: unknown): string | undefined {
  if (!isOrdinary(value)) return undefined;
  const code = value.code;
  return typeof code === "string" ? code : undefined;
}

function invalid(): M3AttachedAgentLoopResultV1 {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" });
}

function mappedError(code: unknown, allowed: ReadonlySet<string>): M3AttachedAgentLoopResultV1 {
  if (typeof code === "string" && allowed.has(code)) {
    return Object.freeze({ status: "error" as const, code });
  }
  return invalid();
}

export function createM3AttachedAgentLoopSourceV1(input: unknown): M3AttachedAgentLoopSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const capturedNow = captureMethod(factory.get("clock"), "now");
  const capturedSessionGet = captureMethod(factory.get("session"), "get");
  const capturedPrepare = captureMethod(factory.get("operations"), "prepare");
  const capturedSnapshotGet = captureMethod(factory.get("snapshots"), "get");
  const snapshotsClosed = closedMap(factory.get("snapshots"), SNAPSHOTS_REQUIRED);
  const runtime = copyRuntime(factory.get("runtime"));
  if (
    !capturedGet ||
    !capturedCommit ||
    !capturedNow ||
    !capturedSessionGet ||
    !capturedPrepare ||
    !capturedSnapshotGet ||
    !snapshotsClosed ||
    !runtime
  ) {
    factoryInvalid();
  }
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  const clock = Object.freeze({ now: capturedNow });
  const session = Object.freeze({ get: capturedSessionGet });
  const operations = Object.freeze({ prepare: capturedPrepare });
  const snapshots = Object.freeze({ get: capturedSnapshotGet });
  const owner = runtime.owner;
  return Object.freeze({
    async start(raw: unknown): Promise<M3AttachedAgentLoopResultV1> {
      const request = closedMap(raw, START_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const bootstrap = copyBootstrap(request.get("bootstrap"));
      const toolCallRef = copyToolCallHandle(request.get("toolCallHandle"));
      const toolCallHandleDigest = copyToolCallDigest(request.get("toolCallHandle"));
      const candidateRef = copyRef(request.get("candidateRef"), "permission-snapshot");
      if (!bootstrap || !toolCallRef || !toolCallHandleDigest || !candidateRef) return invalid();
      const runKey = computeM3AgentRunIdempotencyKeyV1({
        idempotencyKey: bootstrap.idempotencyKey,
        bootstrapDigest: bootstrap.bootstrapDigest,
      });
      if (!runKey) return invalid();
      let started: Awaited<ReturnType<typeof startAgentRunWithPermissionCurrentV1>>;
      try {
        started = await startAgentRunWithPermissionCurrentV1(Object.freeze({
          schemaVersion: 1,
          receipt: bootstrap.receipt,
          runtime,
          session,
          operations,
          store: persistStore,
          clock,
          idempotencyKey: runKey,
          snapshots,
          candidateRef,
        }));
      } catch {
        return invalid();
      }
      if (started.status !== "started") {
        return mappedError(readErrorCode(started.error), START_CODES);
      }
      if (started.handle.state !== "prepared") return invalid();
      const runRef = copyRef(started.handle.runRef, "agent-run");
      const sessionRef = copyRef(started.handle.sessionRef, "session");
      const operationRef = copyRef(started.handle.operationRef, "operation");
      if (!runRef || !sessionRef || !operationRef) return invalid();
      const handleDigest = computeM3AgentLoopHandleDigestV1({
        runRef,
        sessionRef,
        operationRef,
        toolCallRef,
        bootstrapDigest: bootstrap.bootstrapDigest,
        toolCallHandleDigest,
        idempotencyKey: bootstrap.idempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-agent-loop" as const,
          runRef,
          sessionRef,
          operationRef,
          state: "prepared" as const,
          toolCallRef,
          handleDigest,
        }),
      });
    },
    async activate(raw: unknown): Promise<M3AttachedAgentLoopResultV1> {
      const request = closedMap(raw, ACTIVATE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const runRef = copyLoopHandle(request.get("handle"));
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      if (!runRef || !idempotencyKey) return invalid();
      let activated: Awaited<ReturnType<typeof activateAgentTurnV1>>;
      try {
        activated = await activateAgentTurnV1(Object.freeze({
          store: persistStore,
          clock,
          owner,
          command: Object.freeze({
            runRef,
            idempotencyKey,
          }),
        }));
      } catch {
        return invalid();
      }
      if (activated.status !== "activated") {
        return mappedError(readErrorCode(activated.error), ACTIVATE_CODES);
      }
      if (activated.handle.state !== "running") return invalid();
      const sessionRef = copyRef(activated.handle.sessionRef, "session");
      const operationRef = copyRef(activated.handle.operationRef, "operation");
      const activeTurnRef = copyRef(activated.handle.activeTurnRef, "agent-turn");
      const activatedRunRef = copyRef(activated.handle.runRef, "agent-run");
      if (!sessionRef || !operationRef || !activeTurnRef || !activatedRunRef) return invalid();
      const handleDigest = computeM3AgentTurnHandleDigestV1({
        runRef: activatedRunRef,
        sessionRef,
        operationRef,
        activeTurnRef,
        idempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-agent-turn" as const,
          runRef: activatedRunRef,
          sessionRef,
          operationRef,
          state: "running" as const,
          activeTurnRef,
          handleDigest,
        }),
      });
    },
  });
}
