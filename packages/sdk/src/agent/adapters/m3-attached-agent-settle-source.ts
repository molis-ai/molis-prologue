import { settleAgentTurnV1 } from "../core/application/settle-agent-turn.js";
import { computeM3AgentTurnSettleHandleDigestV1 } from "../core/domain/m3-agent-loop.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "clock", "runtime"]);
const SETTLE_REQUIRED = Object.freeze(["schemaVersion", "handle", "idempotencyKey", "outcome"]);
const HANDLE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "runRef",
  "sessionRef",
  "operationRef",
  "state",
  "activeTurnRef",
  "handleDigest",
]);
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const OUTCOMES = Object.freeze(["completed", "failed", "cancelled"]);
const SETTLE_CODES = new Set([
  "AGENT_INPUT_INVALID",
  "INVALID_RUN_TRANSITION",
  "PERMISSION_CURRENT_NOT_FOUND",
  "RESOLUTION_DENIED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
]);
const UTF8 = new TextEncoder();

export type M3AttachedAgentSettleResultV1 =
  | Readonly<{ status: "ok"; handle: Readonly<Record<string, unknown>> }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AttachedAgentSettleSourceV1 = Readonly<{
  settle(input: unknown): Promise<M3AttachedAgentSettleResultV1>;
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

function copyTurnHandle(value: unknown): Readonly<{
  runRef: ExactRef<"agent-run">;
  turnId: string;
}> | undefined {
  const snapshot = closedMap(value, HANDLE_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-agent-turn" || snapshot.get("state") !== "running") return undefined;
  const runRef = copyRef(snapshot.get("runRef"), "agent-run");
  const sessionRef = copyRef(snapshot.get("sessionRef"), "session");
  const operationRef = copyRef(snapshot.get("operationRef"), "operation");
  const activeTurnRef = copyRef(snapshot.get("activeTurnRef"), "agent-turn");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!runRef || !sessionRef || !operationRef || !activeTurnRef || !handleDigest) return undefined;
  return Object.freeze({ runRef, turnId: activeTurnRef.id });
}

function readErrorCode(value: unknown): string | undefined {
  if (!isOrdinary(value)) return undefined;
  const code = value.code;
  return typeof code === "string" ? code : undefined;
}

function invalid(): M3AttachedAgentSettleResultV1 {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" });
}

function mappedError(code: unknown): M3AttachedAgentSettleResultV1 {
  if (typeof code === "string" && SETTLE_CODES.has(code)) {
    return Object.freeze({ status: "error" as const, code });
  }
  return invalid();
}

export function createM3AttachedAgentSettleSourceV1(input: unknown): M3AttachedAgentSettleSourceV1 {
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
  const owner = runtime.owner;
  return Object.freeze({
    async settle(raw: unknown): Promise<M3AttachedAgentSettleResultV1> {
      const request = closedMap(raw, SETTLE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const copied = copyTurnHandle(request.get("handle"));
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      const outcome = request.get("outcome");
      if (!copied || !idempotencyKey || typeof outcome !== "string" || !(OUTCOMES as readonly string[]).includes(outcome)) {
        return invalid();
      }
      let settled: Awaited<ReturnType<typeof settleAgentTurnV1>>;
      try {
        settled = await settleAgentTurnV1(Object.freeze({
          store: persistStore,
          clock,
          owner,
          command: Object.freeze({
            runRef: copied.runRef,
            idempotencyKey,
            outcome,
            turnId: copied.turnId,
          }),
        }));
      } catch {
        return invalid();
      }
      if (settled.status !== "settled") {
        return mappedError(readErrorCode(settled.error));
      }
      const runRef = copyRef(settled.handle.runRef, "agent-run");
      const sessionRef = copyRef(settled.handle.sessionRef, "session");
      const operationRef = copyRef(settled.handle.operationRef, "operation");
      const settledTurnRef = copyRef(settled.handle.settledTurnRef, "agent-turn");
      if (!runRef || !sessionRef || !operationRef || !settledTurnRef) return invalid();
      const handleDigest = computeM3AgentTurnSettleHandleDigestV1({
        runRef,
        sessionRef,
        operationRef,
        settledTurnRef,
        outcome: outcome as "completed" | "failed" | "cancelled",
        idempotencyKey,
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
          state: "settled" as const,
          settledTurnRef,
          outcome,
          handleDigest,
        }),
      });
    },
  });
}
