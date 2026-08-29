import { controlAgentRunV1 } from "../core/application/control-agent.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion", "store", "clock", "runtime"]);
const CONTROL_REQUIRED = Object.freeze(["schemaVersion", "handle", "idempotencyKey", "kind"]);
const RUNNING_HANDLE_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "runRef",
  "sessionRef",
  "operationRef",
  "state",
  "activeTurnRef",
  "handleDigest",
]);
const SETTLED_HANDLE_REQUIRED = Object.freeze([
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
const RECEIPT_REQUIRED = Object.freeze(["previousState", "state", "runRevision"]);
const RUNTIME_REQUIRED = Object.freeze(["schemaVersion", "owner"]);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const OUTCOMES = Object.freeze(["completed", "failed", "cancelled"]);
const CONTROL_KINDS = Object.freeze(["stop", "pause", "resume"]);
const CONTROL_CODES = new Set([
  "AGENT_INPUT_INVALID",
  "AGENT_COMMAND_INVALID",
  "INVALID_RUN_TRANSITION",
  "RESOLUTION_DENIED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
  "RETRY_NOT_SAFE",
  "RETRY_RECONCILIATION_REQUIRED",
]);
const UTF8 = new TextEncoder();

export type M3AttachedAgentControlResultV1 =
  | Readonly<{ status: "ok"; receipt: Readonly<{ previousState: unknown; state: unknown; runRevision: unknown }> }>
  | Readonly<{ status: "error"; code: string }>;

export type M3AttachedAgentControlSourceV1 = Readonly<{
  control(input: unknown): Promise<M3AttachedAgentControlResultV1>;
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

function copyRunningHandle(value: unknown): ExactRef<"agent-run"> | undefined {
  const snapshot = closedMap(value, RUNNING_HANDLE_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-agent-turn" || snapshot.get("state") !== "running") return undefined;
  const runRef = copyRef(snapshot.get("runRef"), "agent-run");
  const sessionRef = copyRef(snapshot.get("sessionRef"), "session");
  const operationRef = copyRef(snapshot.get("operationRef"), "operation");
  const activeTurnRef = copyRef(snapshot.get("activeTurnRef"), "agent-turn");
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  if (!runRef || !sessionRef || !operationRef || !activeTurnRef || !handleDigest) return undefined;
  return runRef;
}

function copySettledHandle(value: unknown): ExactRef<"agent-run"> | undefined {
  const snapshot = closedMap(value, SETTLED_HANDLE_REQUIRED);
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
  return runRef;
}

function copyRunRef(handle: unknown): ExactRef<"agent-run"> | undefined {
  return copyRunningHandle(handle) ?? copySettledHandle(handle);
}

function copyReceipt(value: unknown): Readonly<{ previousState: unknown; state: unknown; runRevision: unknown }> | undefined {
  const snapshot = closedMap(value, RECEIPT_REQUIRED);
  if (!snapshot) return undefined;
  const previousState = snapshot.get("previousState");
  const state = snapshot.get("state");
  const runRevision = snapshot.get("runRevision");
  if (typeof previousState !== "string" || typeof state !== "string") return undefined;
  if (typeof runRevision !== "number" || !Number.isInteger(runRevision) || Object.is(runRevision, -0)) return undefined;
  return Object.freeze({ previousState, state, runRevision });
}

function readErrorCode(value: unknown): string | undefined {
  if (!isOrdinary(value)) return undefined;
  const code = value.code;
  return typeof code === "string" ? code : undefined;
}

function invalid(): M3AttachedAgentControlResultV1 {
  return Object.freeze({ status: "error" as const, code: "AGENT_INPUT_INVALID" });
}

function mappedError(code: unknown): M3AttachedAgentControlResultV1 {
  if (typeof code === "string" && CONTROL_CODES.has(code)) {
    return Object.freeze({ status: "error" as const, code });
  }
  return invalid();
}

export function createM3AttachedAgentControlSourceV1(input: unknown): M3AttachedAgentControlSourceV1 {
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
    async control(raw: unknown): Promise<M3AttachedAgentControlResultV1> {
      const request = closedMap(raw, CONTROL_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const kind = request.get("kind");
      if (typeof kind !== "string" || !(CONTROL_KINDS as readonly string[]).includes(kind)) return invalid();
      const runRef = copyRunRef(request.get("handle"));
      const idempotencyKey = asIdempotencyKey(request.get("idempotencyKey"));
      if (!runRef || !idempotencyKey) return invalid();
      let controlled: Awaited<ReturnType<typeof controlAgentRunV1>>;
      try {
        controlled = await controlAgentRunV1(Object.freeze({
          store: persistStore,
          clock,
          owner,
          command: Object.freeze({
            kind,
            runRef,
            idempotencyKey,
          }),
        }));
      } catch {
        return invalid();
      }
      if (controlled.status !== "applied") {
        return mappedError(readErrorCode(controlled.error));
      }
      const receipt = copyReceipt(controlled.receipt);
      if (!receipt) return invalid();
      return Object.freeze({ status: "ok" as const, receipt });
    },
  });
}
