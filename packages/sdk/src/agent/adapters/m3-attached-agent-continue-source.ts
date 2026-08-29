import { continueAgentRunV1 } from "../core/application/continue-agent.js";
import { computeM3AgentContinueHandleDigestV1 } from "../core/domain/m3-agent-loop.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "clock", "runtime"]);
const CONTINUE_REQUIRED = Object.freeze([
  "schemaVersion",
  "handle",
  "turnIdempotencyKey",
  "continuation",
  "ceiling",
  "remainingBudget",
]);
const HANDLE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "runRef",
  "sessionRef",
  "operationRef",
  "state",
  "settledTurnRef",
  "outcome",
  "handleDigest",
]);
const CONTINUATION_REQUIRED = Object.freeze(["kind"]);
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const OUTCOMES = Object.freeze(["completed", "failed", "cancelled"]);
const CONTINUE_CODES = new Set([
  "CONTINUE_INPUT_INVALID",
  "RUN_NOT_CONTINUABLE",
  "TURN_ALREADY_ACTIVE",
  "RESOLUTION_DENIED",
  "OBSERVATION_NOT_COMMITTED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
  "AGENT_CONTINUE_TIMEOUT",
]);
const UTF8 = new TextEncoder();

export type M3AttachedAgentContinueResultV1 =
  | Readonly<{ status: "ok"; handle: Readonly<Record<string, unknown>> }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AttachedAgentContinueSourceV1 = Readonly<{
  continue(input: unknown): Promise<M3AttachedAgentContinueResultV1>;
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

function asTurnIdempotencyKey(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("\0") || !ID_PATTERN.test(value)) return undefined;
  const bytes = UTF8.encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return undefined;
  return value;
}

function copySettledHandle(value: unknown): Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
}> | undefined {
  const snapshot = closedMap(value, HANDLE_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-agent-turn" || snapshot.get("state") !== "settled") return undefined;
  const outcome = snapshot.get("outcome");
  if (typeof outcome !== "string" || !(OUTCOMES as readonly string[]).includes(outcome)) return undefined;
  const runRef = copyRef(snapshot.get("runRef"), "agent-run");
  const sessionRef = copyRef(snapshot.get("sessionRef"), "session");
  const operationRef = copyRef(snapshot.get("operationRef"), "operation");
  const settledTurnRef = copyRef(snapshot.get("settledTurnRef"), "agent-turn");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!runRef || !sessionRef || !operationRef || !settledTurnRef || !handleDigest) return undefined;
  return Object.freeze({ runRef, sessionRef });
}

function copyContinuation(value: unknown): Readonly<{ kind: "user-input" }> | undefined {
  const snapshot = closedMap(value, CONTINUATION_REQUIRED);
  if (!snapshot || snapshot.get("kind") !== "user-input") return undefined;
  return Object.freeze({ kind: "user-input" as const });
}

function readErrorCode(value: unknown): string | undefined {
  if (!isOrdinary(value)) return undefined;
  const code = value.code;
  return typeof code === "string" ? code : undefined;
}

function invalid(): M3AttachedAgentContinueResultV1 {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" });
}

function mappedError(code: unknown): M3AttachedAgentContinueResultV1 {
  if (typeof code === "string" && CONTINUE_CODES.has(code)) {
    return Object.freeze({ status: "error" as const, code });
  }
  return invalid();
}

export function createM3AttachedAgentContinueSourceV1(input: unknown): M3AttachedAgentContinueSourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  const store = factory.get("store");
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const capturedNow = captureMethod(factory.get("clock"), "now");
  const runtime = copyRuntime(factory.get("runtime"));
  if (!capturedGet || !capturedCommit || !capturedNow || !runtime) factoryInvalid();
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  const clock = Object.freeze({ now: capturedNow });
  return Object.freeze({
    async continue(raw: unknown): Promise<M3AttachedAgentContinueResultV1> {
      const request = closedMap(raw, CONTINUE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const handle = copySettledHandle(request.get("handle"));
      const turnIdempotencyKey = asTurnIdempotencyKey(request.get("turnIdempotencyKey"));
      const continuation = copyContinuation(request.get("continuation"));
      const ceiling = request.get("ceiling");
      const remainingBudget = request.get("remainingBudget");
      if (!handle || !turnIdempotencyKey || !continuation || ceiling === undefined || remainingBudget === undefined) {
        return invalid();
      }
      let continued: Awaited<ReturnType<typeof continueAgentRunV1>>;
      try {
        continued = await continueAgentRunV1(Object.freeze({
          schemaVersion: 1,
          runtime,
          store: persistStore,
          clock,
          command: Object.freeze({
            kind: "continue",
            schemaVersion: 1,
            runRef: handle.runRef,
            sessionRef: handle.sessionRef,
            expectedRunRevision: handle.runRef.revision,
            turnIdempotencyKey,
            continuation,
          }),
          ceiling,
          remainingBudget,
        }));
      } catch {
        return invalid();
      }
      if (continued.status !== "continued") {
        return mappedError(readErrorCode(continued.error));
      }
      if (Object.prototype.hasOwnProperty.call(continued.handle, "activeTurnRef")) return invalid();
      const runRef = copyRef(continued.handle.runRef, "agent-run");
      const sessionRef = copyRef(continued.handle.sessionRef, "session");
      const operationRef = copyRef(continued.handle.operationRef, "operation");
      const turnRef = copyRef(continued.handle.turnRef, "agent-turn");
      if (!runRef || !sessionRef || !operationRef || !turnRef) return invalid();
      const handleDigest = computeM3AgentContinueHandleDigestV1({
        runRef,
        sessionRef,
        operationRef,
        turnRef,
        turnIdempotencyKey,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-agent-turn" as const,
          runRef,
          sessionRef,
          operationRef,
          state: "prepared" as const,
          turnRef,
          handleDigest,
        }),
      });
    },
  });
}
