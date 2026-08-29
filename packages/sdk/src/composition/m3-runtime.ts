import { createM3AgentLoopSourceV1 } from "../agent/adapters/m3-agent-loop-source.js";
import {
  createM3AttachedAgentContinueSourceV1,
  type M3AttachedAgentContinueSourceV1,
} from "../agent/adapters/m3-attached-agent-continue-source.js";
import {
  createM3AttachedAgentControlSourceV1,
  type M3AttachedAgentControlSourceV1,
} from "../agent/adapters/m3-attached-agent-control-source.js";
import {
  createM3AttachedAgentLoopSourceV1,
  type M3AttachedAgentLoopSourceV1,
} from "../agent/adapters/m3-attached-agent-loop-source.js";
import {
  createM3AttachedAgentSettleSourceV1,
  type M3AttachedAgentSettleSourceV1,
} from "../agent/adapters/m3-attached-agent-settle-source.js";
import { createM3AuthorizedEffectSourceV1 } from "../agent/adapters/m3-authorized-effect-source.js";
import { createM3AuthorizedRootSourceV1 } from "../agent/adapters/m3-authorized-root-source.js";
import { createM3PreparedEffectSourceV1 } from "../agent/adapters/m3-prepared-effect-source.js";
import { createM3StartSourceV1 } from "../agent/adapters/m3-start-source.js";
import { createAgentResolutionError } from "../agent/adapters/resolve-start-input.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../agent/core/domain/resolution-receipt.js";
import type { M3AgentLoopSourceV1 } from "../agent/core/ports/m3-agent-loop.js";
import type { M3AuthorizedEffectSourceV1 } from "../agent/core/ports/m3-authorized-effect.js";
import type { M3AuthorizedRootSourceV1 } from "../agent/core/ports/m3-authorized-root.js";
import type { M3PreparedEffectSourceV1 } from "../agent/core/ports/m3-prepared-effect.js";
import type { M3StartSourceV1 } from "../agent/core/ports/m3-start.js";
import { createM3CheckpointSourceV1 } from "../checkpoint/core/index.js";
import type { M3CheckpointSourceV1 } from "../checkpoint/core/index.js";
import { createM3PolicySourceV1 } from "../policy/core/index.js";
import type { M3PolicySourceV1 } from "../policy/core/index.js";
import { createM3InvokeSkillTargetV1 } from "../skill/core/index.js";
import type { M3InvokeSkillTargetV1 } from "../skill/core/index.js";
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
    activate(input: unknown): Promise<unknown>;
    continue(input: unknown): Promise<unknown>;
    control(input: unknown): Promise<unknown>;
    prepare(input: unknown): Promise<unknown>;
    settle(input: unknown): Promise<unknown>;
    start(input: unknown): Promise<unknown>;
  }>;
  checkpoint: Readonly<{
    inspect(input: unknown): Promise<unknown>;
    prepare(input: unknown): Promise<unknown>;
  }>;
  effect: Readonly<{
    authorize(input: unknown): Promise<unknown>;
    inspect(input: unknown): Promise<unknown>;
    prepare(input: unknown): Promise<unknown>;
  }>;
  root: Readonly<{
    prepare(input: unknown): Promise<unknown>;
  }>;
  skill: Readonly<{
    invoke(input: unknown): Promise<unknown>;
  }>;
  tool: Readonly<{ prepare(input: unknown): Promise<unknown> }>;
  policy: Readonly<{ evaluate(input: unknown): Promise<unknown> }>;
}>;

const ATTACHED_START_KEYS = Object.freeze(["schemaVersion", "bootstrap", "toolCallHandle", "candidateRef"]);
const SNAPSHOT_GET_KEYS = Object.freeze(["schemaVersion", "ref"]);
const REF_KEYS = Object.freeze(["kind", "id", "revision"]);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const UTF8_ID = new TextEncoder();

function exactClosedKeys(value: unknown, required: readonly string[]): value is Record<string, unknown> {
  if (!isOrdinary(value)) return false;
  const allowed = new Set(required);
  const keys = Reflect.ownKeys(value);
  if (keys.length !== required.length || keys.some((key) => typeof key !== "string")) return false;
  for (const key of keys as string[]) {
    if (!allowed.has(key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return false;
    }
  }
  return true;
}

function copySnapshotRef(value: unknown): Readonly<{ kind: "permission-snapshot"; id: string; revision: number }> | undefined {
  if (!exactClosedKeys(value, REF_KEYS) || value.kind !== "permission-snapshot") return undefined;
  const id = value.id;
  const revision = value.revision;
  if (typeof id !== "string" || !ID_PATTERN.test(id) || UTF8_ID.encode(id).byteLength > 256) return undefined;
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
  return Object.freeze({ kind: "permission-snapshot" as const, id, revision });
}

function createAttachedSnapshots() {
  return Object.freeze({
    async get(raw: unknown) {
      if (!exactClosedKeys(raw, SNAPSHOT_GET_KEYS) || !Object.is(raw.schemaVersion, 1)) {
        throw Object.freeze({ code: "NOT_PUBLISHED" as const });
      }
      const candidateRef = copySnapshotRef(raw.ref);
      if (!candidateRef) throw Object.freeze({ code: "NOT_PUBLISHED" as const });
      return Object.freeze({
        schemaVersion: 1 as const,
        candidateRef,
        parent: null,
      });
    },
  });
}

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
  let attached: M3AttachedAgentLoopSourceV1;
  let settleSource: M3AttachedAgentSettleSourceV1;
  let continueSource: M3AttachedAgentContinueSourceV1;
  let controlSource: M3AttachedAgentControlSourceV1;
  let checkpointSource: M3CheckpointSourceV1;
  let effectSource: M3PreparedEffectSourceV1;
  let authorizeSource: M3AuthorizedEffectSourceV1;
  let rootSource: M3AuthorizedRootSourceV1;
  let skillSource: M3InvokeSkillTargetV1;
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
    attached = createM3AttachedAgentLoopSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      clock: persistClock,
      runtime,
      session,
      operations,
      snapshots: createAttachedSnapshots(),
    }));
    settleSource = createM3AttachedAgentSettleSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      clock: persistClock,
      runtime,
    }));
    continueSource = createM3AttachedAgentContinueSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      clock: persistClock,
      runtime,
    }));
    controlSource = createM3AttachedAgentControlSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      clock: persistClock,
      runtime,
    }));
    checkpointSource = createM3CheckpointSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      runtimeOwner: runtime.owner,
    }));
    effectSource = createM3PreparedEffectSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      runtimeOwner: runtime.owner,
    }));
    authorizeSource = createM3AuthorizedEffectSourceV1(Object.freeze({
      schemaVersion: 1,
      store: persistStore,
      runtimeOwner: runtime.owner,
    }));
    rootSource = createM3AuthorizedRootSourceV1(Object.freeze({
      schemaVersion: 1,
    }));
    skillSource = createM3InvokeSkillTargetV1(Object.freeze({
      schemaVersion: 1,
      executionMode: "full",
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
      activate(raw: unknown) {
        return attached.activate(raw);
      },
      continue(raw: unknown) {
        return continueSource.continue(raw);
      },
      control(raw: unknown) {
        return controlSource.control(raw);
      },
      prepare(raw: unknown) {
        return startSource.prepare(raw).catch(() => throwMappedPrepareError());
      },
      settle(raw: unknown) {
        return settleSource.settle(raw);
      },
      start(raw: unknown) {
        if (exactClosedKeys(raw, ATTACHED_START_KEYS)) {
          return attached.start(raw);
        }
        return loop.start(raw);
      },
    }),
    checkpoint: Object.freeze({
      inspect(raw: unknown) {
        return checkpointSource.inspect(raw);
      },
      prepare(raw: unknown) {
        return checkpointSource.prepare(raw);
      },
    }),
    effect: Object.freeze({
      authorize(raw: unknown) {
        return authorizeSource.authorize(raw);
      },
      inspect(raw: unknown) {
        return effectSource.inspect(raw);
      },
      prepare(raw: unknown) {
        return effectSource.prepare(raw);
      },
    }),
    root: Object.freeze({
      prepare(raw: unknown) {
        return rootSource.prepare(raw);
      },
    }),
    skill: Object.freeze({
      invoke(raw: unknown) {
        return skillSource.invoke(raw);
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
