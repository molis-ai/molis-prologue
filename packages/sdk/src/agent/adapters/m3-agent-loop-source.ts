import { startAgentRunV1, type AgentStartResultV1 } from "../core/application/start-agent.js";
import { computeM3AgentLoopHandleDigestV1, computeM3AgentRunIdempotencyKeyV1 } from "../core/domain/m3-agent-loop.js";
import type {
  M3AgentLoopErrorCodeV1,
  M3AgentLoopResultV1,
  M3AgentLoopSourceV1,
} from "../core/ports/m3-agent-loop.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze([
  "schemaVersion",
  "store",
  "clock",
  "runtime",
  "session",
  "operations",
]);
const START_REQUIRED = Object.freeze(["schemaVersion", "bootstrap", "toolCallHandle"]);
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
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const START_CODES = new Set<M3AgentLoopErrorCodeV1>([
  "AGENT_INPUT_INVALID",
  "AGENT_START_DENIED",
  "AGENT_START_TIMEOUT",
  "IDEMPOTENCY_CONFLICT",
]);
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

function invalid(): M3AgentLoopResultV1 {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" as const });
}

function startError(code: unknown): M3AgentLoopResultV1 {
  if (typeof code === "string" && START_CODES.has(code as M3AgentLoopErrorCodeV1)) {
    return Object.freeze({ status: "error" as const, code: code as M3AgentLoopErrorCodeV1 });
  }
  return invalid();
}

export function createM3AgentLoopSourceV1(input: unknown): M3AgentLoopSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const capturedNow = captureMethod(factory.get("clock"), "now");
  const capturedSessionGet = captureMethod(factory.get("session"), "get");
  const capturedPrepare = captureMethod(factory.get("operations"), "prepare");
  const runtime = copyRuntime(factory.get("runtime"));
  if (!capturedGet || !capturedCommit || !capturedNow || !capturedSessionGet || !capturedPrepare || !runtime) {
    factoryInvalid();
  }
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  const clock = Object.freeze({ now: capturedNow });
  const session = Object.freeze({ get: capturedSessionGet });
  const operations = Object.freeze({ prepare: capturedPrepare });
  return Object.freeze({
    async start(raw: unknown): Promise<M3AgentLoopResultV1> {
      const request = closedMap(raw, START_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const bootstrap = copyBootstrap(request.get("bootstrap"));
      const toolCallRef = copyToolCallHandle(request.get("toolCallHandle"));
      const toolCallHandleDigest = copyToolCallDigest(request.get("toolCallHandle"));
      if (!bootstrap || !toolCallRef || !toolCallHandleDigest) return invalid();
      const runKey = computeM3AgentRunIdempotencyKeyV1({
        idempotencyKey: bootstrap.idempotencyKey,
        bootstrapDigest: bootstrap.bootstrapDigest,
      });
      if (!runKey) return invalid();
      let started: AgentStartResultV1;
      try {
        started = await startAgentRunV1(Object.freeze({
          schemaVersion: 1,
          receipt: bootstrap.receipt,
          runtime,
          session,
          operations,
          store: persistStore,
          clock,
          idempotencyKey: runKey,
        }));
      } catch {
        return invalid();
      }
      if (started.status !== "started") {
        return startError(started.error.code);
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
  });
}
