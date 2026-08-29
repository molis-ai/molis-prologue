import { createM3AgentLoopSourceV1 } from "../agent/adapters/m3-agent-loop-source.js";
import { createM3StartSourceV1 } from "../agent/adapters/m3-start-source.js";
import { createAgentResolutionError } from "../agent/adapters/resolve-start-input.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../agent/core/domain/resolution-receipt.js";
import type { M3AgentLoopSourceV1 } from "../agent/core/ports/m3-agent-loop.js";
import type { M3StartSourceV1 } from "../agent/core/ports/m3-start.js";
import { createM3PolicySourceV1 } from "../policy/core/index.js";
import type { M3PolicySourceV1 } from "../policy/core/index.js";
import { createM3ToolBrokerSourceV1 } from "../tool/core/index.js";
import type { M3ToolBrokerSourceV1 } from "../tool/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../kernel/canonical-json.js";
import type { OwnerScope } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import type { PrologueHost } from "../host/contract.js";

const UTF8 = new TextEncoder();

function factoryInvalid(): never {
  throw Object.freeze({ code: "RUNTIME_OPTIONS_INVALID" as const });
}

function isOrdinary(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function captureMethod(target: unknown, name: string): ((...args: readonly unknown[]) => unknown) | undefined {
  if (!isOrdinary(target)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  if (!descriptor || typeof descriptor.value !== "function" || descriptor.enumerable !== true) return undefined;
  const method = descriptor.value as (this: unknown, ...args: readonly unknown[]) => unknown;
  return (...args: readonly unknown[]) => Reflect.apply(method, target, args);
}

export type M3RuntimeFacadesV1 = Readonly<{
  agent: Readonly<{
    prepare(input: unknown): Promise<unknown>;
    start(input: unknown): Promise<unknown>;
  }>;
  tool: Readonly<{ prepare(input: unknown): Promise<unknown> }>;
  policy: Readonly<{ evaluate(input: unknown): Promise<unknown> }>;
}>;

function capabilityContextDigest(owner: OwnerScope): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-start-capability-context",
      preset: "local_agent",
      owner: Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId }),
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") factoryInvalid();
  const prefix = UTF8.encode("prologue-m3-start-capability-context-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function createStartPorts() {
  return Object.freeze({
    capability: Object.freeze({
      async resolveAssembly(input: unknown) {
        const requested = isOrdinary(input) && Array.isArray(input.requested) ? input.requested : [];
        const availability = requested.map((module) => Object.freeze({
          module,
          state: module === "permissions" || module === "tool" ? "assembled" : "unavailable",
        }));
        return Object.freeze({
          status: "ready",
          availability: Object.freeze(availability),
        });
      },
    }),
    character: Object.freeze({
      async resolveSource(input: unknown) {
        const ref = isOrdinary(input) ? input.characterRef : undefined;
        return Object.freeze({
          status: "stale",
          ref,
          reasonCode: "ref_not_found",
        });
      },
    }),
    policy: Object.freeze({
      async resolveSource(input: unknown) {
        return Object.freeze({
          status: "selected",
          permissionProfile: isOrdinary(input) ? input.permissionProfile : undefined,
        });
      },
    }),
  });
}

function createStartSnapshots() {
  return Object.freeze({
    async inspect() {
      return Object.freeze({ status: "not-found" as const });
    },
  });
}

function throwMappedPrepareError(): { status: "rejected"; error: ReturnType<typeof createAgentResolutionError> } {
  return Object.freeze({
    status: "rejected",
    error: createAgentResolutionError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    }),
  });
}

export function createM3RuntimeAttachmentV1(input: unknown): M3RuntimeFacadesV1 {
  if (!isOrdinary(input)) factoryInvalid();
  const keys = Reflect.ownKeys(input);
  const required = ["schemaVersion", "store", "clock", "runtime", "sessionGet", "operationsPrepare"];
  if (keys.length !== required.length || keys.some((key) => typeof key !== "string")) factoryInvalid();
  for (const name of required) {
    if (!keys.includes(name)) factoryInvalid();
  }
  const schemaVersion = Object.getOwnPropertyDescriptor(input, "schemaVersion");
  if (!schemaVersion || !("value" in schemaVersion) || schemaVersion.enumerable !== true || !Object.is(schemaVersion.value, 1)) {
    factoryInvalid();
  }
  const store = (input as { store: unknown }).store;
  const clock = (input as { clock: unknown }).clock;
  const runtimeRaw = (input as { runtime: unknown }).runtime;
  const sessionGet = (input as { sessionGet: unknown }).sessionGet;
  const operationsPrepare = (input as { operationsPrepare: unknown }).operationsPrepare;
  const capturedGet = captureMethod(store, "get");
  const capturedCommit = captureMethod(store, "commit");
  const capturedNow = captureMethod(clock, "now");
  if (
    !capturedGet ||
    !capturedCommit ||
    !capturedNow ||
    typeof sessionGet !== "function" ||
    typeof operationsPrepare !== "function" ||
    !isOrdinary(runtimeRaw)
  ) {
    factoryInvalid();
  }
  const runtimeKeys = Reflect.ownKeys(runtimeRaw);
  if (runtimeKeys.length !== 2 || !runtimeKeys.includes("schemaVersion") || !runtimeKeys.includes("owner")) factoryInvalid();
  if (!Object.is((runtimeRaw as { schemaVersion: unknown }).schemaVersion, 1)) factoryInvalid();
  const owner = (runtimeRaw as { owner: unknown }).owner;
  if (!isOrdinary(owner)) factoryInvalid();
  const ownerKeys = Reflect.ownKeys(owner);
  if (ownerKeys.length !== 2 || !ownerKeys.includes("appId") || !ownerKeys.includes("ownerSubjectId")) factoryInvalid();
  const appId = (owner as OwnerScope).appId;
  const ownerSubjectId = (owner as OwnerScope).ownerSubjectId;
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") factoryInvalid();
  const runtime = Object.freeze({
    schemaVersion: 1 as const,
    owner: Object.freeze({ appId, ownerSubjectId }),
  });
  const persistStore = Object.freeze({ get: capturedGet, commit: capturedCommit });
  const persistClock = Object.freeze({ now: capturedNow });
  const session = Object.freeze({ get: sessionGet as (...args: readonly unknown[]) => unknown });
  const operations = Object.freeze({ prepare: operationsPrepare as (...args: readonly unknown[]) => unknown });
  let loop: M3AgentLoopSourceV1;
  let tool: M3ToolBrokerSourceV1;
  let policy: M3PolicySourceV1;
  let startSource: M3StartSourceV1;
  try {
    loop = createM3AgentLoopSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      clock: persistClock,
      runtime,
      session,
      operations,
    }));
    tool = createM3ToolBrokerSourceV1(Object.freeze({ schemaVersion: 1 }));
    policy = createM3PolicySourceV1(Object.freeze({ schemaVersion: 1 }));
    startSource = createM3StartSourceV1(Object.freeze({
      schemaVersion: 1,
      runtime,
      ports: createStartPorts(),
      layers: Object.freeze({
        runtime: Object.freeze({ schemaVersion: 1 }),
        host: Object.freeze({ schemaVersion: 1 }),
      }),
      session,
      snapshots: createStartSnapshots(),
      freezeByKind: Object.freeze({}),
      store: persistStore,
      clock: persistClock,
      capabilityContextDigest: capabilityContextDigest(runtime.owner),
    }));
  } catch {
    factoryInvalid();
  }
  return Object.freeze({
    agent: Object.freeze({
      prepare(raw: unknown) {
        return startSource.prepare(raw).catch(() => throwMappedPrepareError());
      },
      start(raw: unknown) {
        return loop.start(raw);
      },
    }),
    tool: Object.freeze({
      prepare(raw: unknown) {
        return tool.prepare(raw);
      },
    }),
    policy: Object.freeze({
      evaluate(raw: unknown) {
        return policy.evaluate(raw);
      },
    }),
  });
}

export function wrapHostStoreClock(host: PrologueHost): Readonly<{ store: object; clock: object }> {
  const storePort = host.atomicStore as { get: (...args: never[]) => unknown; commit: (...args: never[]) => unknown };
  const clockPort = host.clock as { now: (...args: never[]) => unknown };
  return Object.freeze({
    store: Object.freeze({
      get: Function.prototype.bind.call(storePort.get, storePort),
      commit: Function.prototype.bind.call(storePort.commit, storePort),
    }),
    clock: Object.freeze({
      now: Function.prototype.bind.call(clockPort.now, clockPort),
    }),
  });
}
