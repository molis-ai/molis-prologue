import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  decodeEffectRecordV1,
  proposeEffectTransitionV1,
} from "../../../src/agent/core/domain/effect.js";
import { proposePendingTransitionV1 } from "../../../src/agent/core/domain/pending.js";
import { validateJsonValueAgainstCompiledSchemaV1 } from "../../../src/function/core/application/compiled-schema-validation.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  ClockReading,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
  StablePage,
} from "../../../src/host/contract.js";
import type { ExactRef, OwnerScope } from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { evaluatePolicy } from "../../../src/policy/core/index.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";
import { createToolAdminRegistration } from "../../../src/tool/adapters/admin-registration.js";
import { createToolAttachmentService } from "../../../src/tool/adapters/tool-attachment-service.js";
import {
  createToolBroker,
  type BrokerApprovalPolicy,
  type ToolBroker,
  type ToolBrokerCollaborators,
} from "../../../src/tool/adapters/tool-broker.js";
import {
  createToolRegistry,
  type ToolRegistry,
} from "../../../src/tool/adapters/tool-registry.js";
import { TOOL_CALL_INPUT_LIMITS } from "../../../src/tool/core/domain/tool-call.js";
import type { ToolCallHandle } from "../../../src/tool/core/domain/tool-call.js";
import type { ToolSnapshot } from "../../../src/tool/adapters/tool-admin.js";

type Expected = Readonly<{
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-003-A";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type CompiledSchemaFixture = Readonly<{
  cases: readonly Readonly<{ caseId: string; input: unknown }>[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/tool-broker-prepare.v1.json", import.meta.url);
const FX001_URL = new URL("../../fixtures/item-14/manifest-attachment.v1.json", import.meta.url);
const FX010_URL = new URL("../../fixtures/item-10/state-transitions.v2.json", import.meta.url);
const FX012_URL = new URL("../../fixtures/item-12/policy-matrix.v1.json", import.meta.url);
const COMPILED_SCHEMA_URL = new URL("../../fixtures/item-05/compiled-schema-v1.json", import.meta.url);

const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const FX001 = JSON.parse(readFileSync(FX001_URL, "utf8")) as {
  cases: readonly Readonly<{ id: string; input: unknown }>[];
};
const FX010 = JSON.parse(readFileSync(FX010_URL, "utf8")) as {
  cases: readonly Readonly<{ id: string; input: unknown }>[];
};
const FX012 = JSON.parse(readFileSync(FX012_URL, "utf8")) as {
  cases: readonly Readonly<{ caseId: string; input: { rules?: unknown } }>[];
};
const COMPILED_SCHEMA_FIXTURE = JSON.parse(readFileSync(COMPILED_SCHEMA_URL, "utf8")) as CompiledSchemaFixture;

function compiledSchemaInput(caseId: string): unknown {
  const row = COMPILED_SCHEMA_FIXTURE.cases.find((entry) => entry.caseId === caseId);
  if (row === undefined) throw new Error(`missing compiled schema case ${caseId}`);
  return row.input;
}

const SCHEMA_NULL = compiledSchemaInput("valid-scalar-null");
const FP_A = "sha256:0000000000000000000000000000000000000000000000000000000000000001" as const;
const SECRET_TOKEN = "SECRET_TOOL_TITLE_TOKEN";
const TEXT_ENCODER = new TextEncoder();
const OWNER: OwnerScope = Object.freeze({
  appId: "prologue.test",
  ownerSubjectId: "owner.item14",
});
const STORE_EPOCH = sha256Digest(TEXT_ENCODER.encode("item-14-broker-prepare-store"));
const CLOCK_SEED = sha256Digest(TEXT_ENCODER.encode("item-14-broker-prepare-clock"));

const MANIFEST_MIN = Object.freeze({
  schemaVersion: 1 as const,
  id: "tool.example",
  semanticVersion: "1.0.0",
  title: "Example",
  inputSchema: SCHEMA_NULL,
  outputSchema: SCHEMA_NULL,
  effectClass: "safe_read" as const,
  timeoutMs: 1000,
  concurrency: Object.freeze({ kind: "parallel" as const }),
  requiredCapabilities: Object.freeze([] as const),
  implementationKey: "tool-example",
  implementationFingerprint: FP_A,
});

const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const PERMISSION_SNAPSHOT_REF = Object.freeze({
  kind: "permission-snapshot" as const,
  id: "perm-1",
  revision: 1,
});
const POLICY_RECEIPT_REF = Object.freeze({
  kind: "policy-receipt" as const,
  id: "policy-1",
  revision: 1,
});

const PREPARED_EFFECT = (FX010.cases.find((row) => row.id === "project-effect-omits-expires-at") as {
  input: unknown;
}).input;
const PAIR_OPEN = FX010.cases.find((row) => row.id === "pair-open-effect-approval-from-prepared") as {
  input: { pendingCreate: unknown };
};
const PENDING_CREATE = PAIR_OPEN.input.pendingCreate;

const REQUIRED_IDS = Object.freeze([
  "prepare-allow-authorized",
  "prepare-default-deny",
  "prepare-never-ask-denied",
  "prepare-ask-awaiting",
  "confirm-authorized",
  "confirm-policy-drift",
  "confirm-tool-stale",
  "missing-attachment",
  "unknown-tool",
  "schema-invalid-input",
  "replay-same-key",
  "idempotency-conflict",
  "cancel-authorized",
]);

type Counters = {
  callback: number;
  execute: number;
  write: number;
  command: number;
  policy: number;
  effect: number;
};

function wrapStore(inner: AtomicStorePort): AtomicStorePort {
  return Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return inner.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return inner.list(input);
    },
    commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      return inner.commit(input);
    },
  });
}

function createCollaborators(counters: Counters): ToolBrokerCollaborators {
  return Object.freeze({
    validateInput(input: { value: unknown; schema: unknown }) {
      try {
        const result = validateJsonValueAgainstCompiledSchemaV1({
          value: input.value,
          schema: input.schema,
          limits: TOOL_CALL_INPUT_LIMITS,
        });
        return result.status === "valid"
          ? { status: "valid" as const }
          : { status: "invalid" as const };
      } catch {
        return { status: "invalid" as const };
      }
    },
    evaluateInvoke(input: {
      schemaVersion: 1;
      approvalPolicy: BrokerApprovalPolicy;
      toolRef: ExactRef<"tool">;
      rules: unknown;
    }) {
      counters.policy += 1;
      const result = evaluatePolicy({
        schemaVersion: 1,
        approvalPolicy: input.approvalPolicy,
        capability: { kind: "tool", operation: "invoke" },
        target: {
          kind: "tool",
          toolRef: {
            kind: input.toolRef.kind,
            id: input.toolRef.id,
            revision: input.toolRef.revision,
          },
        },
        rules: Array.isArray(input.rules) ? [...input.rules] : input.rules,
      });
      return Object.freeze({
        decision: result.decision,
        reasonCode: result.reasonCode,
        hard: result.hard,
        targetFingerprint: result.targetFingerprint,
      });
    },
    proposeEffect(input: {
      preparedEffect: unknown;
      command:
        | { kind: "authorize-by-policy"; policyReceiptRef: ExactRef<"policy-receipt"> }
        | { kind: "deny"; reasonCode: string }
        | {
            kind: "request-approval";
            policyReceiptRef: ExactRef<"policy-receipt">;
            pendingCreate: unknown;
          }
        | { kind: "cancel"; reasonCode?: string };
    }) {
      counters.effect += 1;
      if (input.command.kind === "request-approval") {
        const proposed = proposePendingTransitionV1({
          pendingCreate: input.command.pendingCreate,
          command: {
            kind: "open-effect-approval",
            policyReceiptRef: {
              kind: input.command.policyReceiptRef.kind,
              id: input.command.policyReceiptRef.id,
              revision: input.command.policyReceiptRef.revision,
            },
          },
          boundEffect: input.preparedEffect,
        });
        if (proposed.status !== "ok") {
          return { status: "error" as const, code: proposed.code };
        }
        if (!("afterEffect" in proposed.value)) {
          return { status: "error" as const, code: "PENDING_EFFECT_MISMATCH" };
        }
        return {
          status: "ok" as const,
          effectRef: proposed.value.afterEffect.ref,
          afterState: proposed.value.afterEffect.state,
        };
      }
      const decoded = decodeEffectRecordV1(input.preparedEffect);
      if (decoded.status !== "ok") {
        return { status: "error" as const, code: decoded.code };
      }
      const command: {
        kind: string;
        effectRef: ExactRef<"effect">;
        policyReceiptRef?: ExactRef<"policy-receipt">;
        reasonCode?: string;
      } = {
        kind: input.command.kind,
        effectRef: {
          kind: decoded.value.ref.kind,
          id: decoded.value.ref.id,
          revision: decoded.value.ref.revision,
        },
      };
      if (input.command.kind === "authorize-by-policy") {
        command.policyReceiptRef = {
          kind: input.command.policyReceiptRef.kind,
          id: input.command.policyReceiptRef.id,
          revision: input.command.policyReceiptRef.revision,
        };
      }
      if (input.command.kind === "deny") {
        command.reasonCode = input.command.reasonCode;
      }
      if (input.command.kind === "cancel" && input.command.reasonCode !== undefined) {
        command.reasonCode = input.command.reasonCode;
      }
      const proposed = proposeEffectTransitionV1({
        record: input.preparedEffect,
        command,
      });
      if (proposed.status !== "ok") {
        return { status: "error" as const, code: proposed.code };
      }
      return {
        status: "ok" as const,
        effectRef: proposed.value.afterEffect.ref,
        afterState: proposed.value.afterEffect.state,
      };
    },
  });
}

function createEnv(input?: Readonly<{
  store?: AtomicStorePort;
  runtimeInstanceId?: string;
  clock?: ClockPort;
}>) {
  const counters: Counters = {
    callback: 0,
    execute: 0,
    write: 0,
    command: 0,
    policy: 0,
    effect: 0,
  };
  const inner = input?.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const store = wrapStore(inner);
  const virtual = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1_700_000_000_000,
    monotonicMs: 1_000,
  });
  const clock: ClockPort = input?.clock ?? Object.freeze({
    now(): ClockReading {
      virtual.advanceBy(1);
      return virtual.now();
    },
  });
  const admin = createToolAdminRegistration({ owner: OWNER, store, clock });
  const attachments = createToolAttachmentService({
    runtimeInstanceId: input?.runtimeInstanceId ?? "runtime.item14.003",
  });
  const registry = createToolRegistry({ admin, attachments });
  const broker = createToolBroker({
    registry,
    attachments,
    collaborators: createCollaborators(counters),
  });
  return Object.freeze({
    inner,
    store,
    counters,
    admin,
    attachments,
    registry,
    broker,
  });
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function matchingAttachment() {
  return Object.freeze({
    implementationKey: "tool-example",
    implementationFingerprint: FP_A,
    callback: Object.freeze({
      tag: "cb-a",
      execute() {
        throw new Error("attachment execute must not run");
      },
    }),
  });
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  if (!descriptor || typeof descriptor.value !== "string") return undefined;
  return descriptor.value;
}

function assertNoLeak(value: unknown): void {
  const serialized = JSON.stringify(value);
  expect(serialized).not.toContain("callback");
  expect(serialized).not.toContain("execute");
  expect(serialized).not.toContain(SECRET_TOKEN);
}

function assertNoGetters(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    expect(descriptor?.get).toBeUndefined();
    if (descriptor && "value" in descriptor) assertNoGetters(descriptor.value);
  }
}

function assertHandle(handle: ToolCallHandle): void {
  expect(Object.keys(handle).sort()).toEqual([
    "callRef",
    "effectRef",
    "operationRef",
    "revision",
    "state",
    "toolRef",
  ]);
  expect(handle.callRef.kind).toBe("tool-call");
  expect(handle.operationRef.kind).toBe("operation");
  expect(handle.toolRef.kind).toBe("tool");
  expect(handle.effectRef.kind).toBe("effect");
  expect("observationRef" in handle).toBe(false);
  expect("receiptRef" in handle).toBe(false);
  assertNoLeak(handle);
  assertNoGetters(handle);
}

async function registerTool(
  registry: ToolRegistry,
  input: Readonly<{ attach: boolean; idempotencyKey: string; manifest?: typeof MANIFEST_MIN }>,
): Promise<ToolSnapshot> {
  const payload: {
    manifest: unknown;
    idempotencyKey: string;
    attachment?: unknown;
  } = {
    manifest: cloneJson(input.manifest ?? MANIFEST_MIN),
    idempotencyKey: input.idempotencyKey,
  };
  if (input.attach) payload.attachment = matchingAttachment();
  return registry.register(payload);
}

function preparePayload(
  toolRef: ExactRef<"tool">,
  rowInput: Record<string, unknown>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    sessionRef: cloneJson(SESSION_REF),
    operationRef: cloneJson(OPERATION_REF),
    toolRef: cloneJson(toolRef),
    input: rowInput.input,
    permissionSnapshotRef: cloneJson(PERMISSION_SNAPSHOT_REF),
    idempotencyKey: rowInput.idempotencyKey,
    approvalPolicy: rowInput.approvalPolicy,
    rules: cloneJson(rowInput.rules),
    preparedEffect: cloneJson(PREPARED_EFFECT),
    policyReceiptRef: cloneJson(POLICY_RECEIPT_REF),
  };
  if (rowInput.usePendingCreate === true) {
    payload.pendingCreate = cloneJson(PENDING_CREATE);
  }
  return payload;
}

async function runPrepare(
  broker: ToolBroker,
  toolRef: ExactRef<"tool">,
  rowInput: Record<string, unknown>,
): Promise<ToolCallHandle> {
  return broker.prepare(preparePayload(toolRef, rowInput));
}

async function runCase(row: FixtureCase): Promise<void> {
  const expected = row.expected;
  const env = createEnv();

  if (row.operation === "unknown-tool") {
    try {
      await env.broker.prepare(preparePayload(row.input.toolRef as ExactRef<"tool">, row.input));
      throw new Error("expected TOOL_NOT_FOUND");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      expect(env.counters.policy).toBe(0);
      expect(env.counters.effect).toBe(0);
      expect(env.counters.execute).toBe(0);
      expect(env.counters.callback).toBe(0);
      assertNoLeak(error);
    }
    return;
  }

  const registered = await registerTool(env.registry, {
    attach: row.input.attach !== false,
    idempotencyKey: `reg.${row.id}`,
  });

  if (row.operation === "prepare") {
    try {
      const handle = await runPrepare(env.broker, registered.ref, row.input);
      expect(expected.code).toBeUndefined();
      expect(handle.state).toBe(expected.state);
      if (expected.revision !== undefined) expect(handle.revision).toBe(expected.revision);
      expect(handle.toolRef.id).toBe("tool.example");
      assertHandle(handle);
      expect(env.counters.callback).toBe(0);
      expect(env.counters.execute).toBe(0);
      expect(env.counters.write).toBe(0);
      expect(env.counters.command).toBe(0);
      if (row.input.attach === false) {
        expect(env.counters.policy).toBe(0);
        expect(env.counters.effect).toBe(0);
      }
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      assertNoLeak(error);
      expect(env.counters.callback).toBe(0);
      expect(env.counters.execute).toBe(0);
      expect(env.counters.write).toBe(0);
      expect(env.counters.command).toBe(0);
      if (row.id === "missing-attachment") {
        expect(env.counters.policy).toBe(0);
        expect(env.counters.effect).toBe(0);
      }
      if (row.id === "prepare-default-deny" || row.id === "prepare-never-ask-denied") {
        expect(env.counters.effect).toBe(1);
      }
    }
    return;
  }

  if (row.operation === "confirm") {
    const prepared = await runPrepare(env.broker, registered.ref, row.input);
    const confirmed = await env.broker.confirm({
      callRef: prepared.callRef,
      expectedRevision: prepared.revision,
      approvalPolicy: row.input.approvalPolicy,
      rules: cloneJson(row.input.rules),
    });
    expect(confirmed.state).toBe(expected.state);
    expect(confirmed.revision).toBe(expected.revision);
    expect(confirmed.callRef.id).toBe(prepared.callRef.id);
    assertHandle(confirmed);
    expect(env.counters.execute).toBe(0);
    return;
  }

  if (row.operation === "confirm-policy-drift") {
    const prepared = await runPrepare(env.broker, registered.ref, row.input);
    try {
      await env.broker.confirm({
        callRef: prepared.callRef,
        expectedRevision: prepared.revision,
        approvalPolicy: "on_request",
        rules: cloneJson(row.input.confirmRules),
      });
      throw new Error("expected TOOL_CONFIRMATION_REQUIRED");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      expect(prepared.revision).toBe(expected.revision);
      expect(env.counters.execute).toBe(0);
      assertNoLeak(error);
    }
    return;
  }

  if (row.operation === "confirm-tool-stale") {
    const prepared = await runPrepare(env.broker, registered.ref, row.input);
    await env.registry.update({
      toolRef: registered.ref,
      expectedRevision: registered.revision,
      manifest: cloneJson({ ...MANIFEST_MIN, timeoutMs: 2000 }),
      idempotencyKey: "idem.update.stale",
    });
    try {
      await env.broker.confirm({
        callRef: prepared.callRef,
        expectedRevision: prepared.revision,
        approvalPolicy: row.input.approvalPolicy,
        rules: cloneJson(row.input.rules),
      });
      throw new Error("expected TOOL_CONFIRMATION_REQUIRED");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      expect(prepared.revision).toBe(expected.revision);
      expect(env.counters.execute).toBe(0);
      assertNoLeak(error);
    }
    return;
  }

  if (row.operation === "replay-same-key") {
    const first = await runPrepare(env.broker, registered.ref, row.input);
    const second = await runPrepare(env.broker, registered.ref, row.input);
    expect(first.state).toBe(expected.state);
    expect(first.revision).toBe(expected.revision);
    expect(second.callRef).toEqual(first.callRef);
    expect(second.revision).toBe(first.revision);
    expect(second.state).toBe(first.state);
    expect(second).not.toBe(first);
    assertHandle(first);
    assertHandle(second);
    return;
  }

  if (row.operation === "idempotency-conflict") {
    await runPrepare(env.broker, registered.ref, row.input);
    const other = await registerTool(env.registry, {
      attach: true,
      idempotencyKey: "reg.conflict.other",
      manifest: Object.freeze({ ...MANIFEST_MIN, id: "tool.other" }),
    });
    try {
      await runPrepare(env.broker, other.ref, row.input);
      throw new Error("expected IDEMPOTENCY_CONFLICT");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
    }
    return;
  }

  if (row.operation === "cancel") {
    const prepared = await runPrepare(env.broker, registered.ref, row.input);
    const cancelled = await env.broker.cancel({ callRef: prepared.callRef });
    expect(cancelled.state).toBe(expected.state);
    expect(env.counters.effect).toBeGreaterThanOrEqual(2);
    expect(env.counters.execute).toBe(0);
    assertHandle(cancelled);
    return;
  }

  throw new Error(`unhandled fixture operation ${row.operation}`);
}

describe("WO-ITEM-14-003-A tool broker prepare fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual([
      "cases",
      "contractVersion",
      "fixtureId",
      "schemaVersion",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-003-A");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(JSON.stringify(row.expected)).not.toMatch(/sha256:[0-9a-f]{64}/i);
    }
  });

  it("copies SCHEMA_NULL / MANIFEST_MIN / FP_A and policy/effect oracles", () => {
    const fx001Min = FX001.cases.find((row) => row.id === "manifest-min");
    expect(fx001Min).toBeDefined();
    const minInput = fx001Min?.input as typeof MANIFEST_MIN;
    expect(minInput.inputSchema).toEqual(SCHEMA_NULL);
    expect(minInput.implementationFingerprint).toBe(FP_A);
    expect(MANIFEST_MIN.inputSchema).toEqual(SCHEMA_NULL);
    expect(MANIFEST_MIN.implementationFingerprint).toBe(FP_A);

    const allow = FX012.cases.find((row) => row.caseId === "EVAL-ALLOW");
    const deny = FX012.cases.find((row) => row.caseId === "EVAL-DEFAULT-DENY");
    const neverAsk = FX012.cases.find((row) => row.caseId === "EVAL-NEVER-ASK-DENY");
    const allowCase = FIXTURE.cases.find((row) => row.id === "prepare-allow-authorized");
    const denyCase = FIXTURE.cases.find((row) => row.id === "prepare-default-deny");
    const neverCase = FIXTURE.cases.find((row) => row.id === "prepare-never-ask-denied");
    const firstRule = (value: unknown): unknown => Array.isArray(value) ? value[0] : undefined;
    expect(firstRule(allowCase?.input.rules)).toEqual(firstRule(allow?.input.rules));
    expect(denyCase?.input.rules).toEqual(deny?.input.rules);
    expect(firstRule(neverCase?.input.rules)).toEqual(firstRule(neverAsk?.input.rules));
    expect(PREPARED_EFFECT).toBeDefined();
    expect(PENDING_CREATE).toBeDefined();
  });

  it("drives every fixture row through the production broker", async () => {
    for (const row of FIXTURE.cases) {
      expect(REQUIRED_IDS.includes(row.id as typeof REQUIRED_IDS[number])).toBe(true);
      await runCase(row);
    }
  });
});

describe("WO-ITEM-14-003-A hostile and concurrent", () => {
  it("does not invoke getters on closed prepare input", async () => {
    const env = createEnv();
    const registered = await registerTool(env.registry, {
      attach: true,
      idempotencyKey: "reg.getter",
    });
    let getterCalls = 0;
    const payload = {
      ...preparePayload(registered.ref, {
        approvalPolicy: "untrusted",
        rules: [],
        input: null,
        idempotencyKey: "idem.getter",
      }),
      get extra() {
        getterCalls += 1;
        return true;
      },
    };
    try {
      await env.broker.prepare(payload);
      throw new Error("expected TOOL_INPUT_INVALID");
    } catch (error) {
      expect(errorCode(error)).toBe("TOOL_INPUT_INVALID");
      expect(getterCalls).toBe(0);
    }
  });

  it("keeps handle and errors free of callback/execute/title token", async () => {
    const env = createEnv();
    const registered = await registerTool(env.registry, {
      attach: true,
      idempotencyKey: "reg.scan",
    });
    const allow = FIXTURE.cases.find((row) => row.id === "prepare-allow-authorized");
    if (allow === undefined) throw new Error("missing allow case");
    const handle = await runPrepare(env.broker, registered.ref, allow.input);
    assertNoLeak(handle);
    try {
      await env.broker.prepare({
        ...preparePayload(registered.ref, {
          approvalPolicy: "untrusted",
          rules: [],
          input: null,
          idempotencyKey: "idem.scan.invalid",
        }),
        callback: true,
        title: SECRET_TOKEN,
      });
    } catch (error) {
      assertNoLeak(error);
    }
    expect(env.counters.callback).toBe(0);
    expect(env.counters.execute).toBe(0);
  });

  it("replays the same literal prepare without changing handle fields", async () => {
    const env = createEnv();
    const registered = await registerTool(env.registry, {
      attach: true,
      idempotencyKey: "reg.replay.literal",
    });
    const allow = FIXTURE.cases.find((row) => row.id === "prepare-allow-authorized");
    if (allow === undefined) throw new Error("missing allow case");
    const first = await runPrepare(env.broker, registered.ref, allow.input);
    const second = await runPrepare(env.broker, registered.ref, allow.input);
    expect(second).toEqual(first);
  });

  it("prepares the same input concurrently without creating an alias", async () => {
    const env = createEnv();
    const registered = await registerTool(env.registry, {
      attach: true,
      idempotencyKey: "reg.concurrent",
    });
    const allow = FIXTURE.cases.find((row) => row.id === "prepare-allow-authorized");
    if (allow === undefined) throw new Error("missing allow case");
    const payload = {
      ...allow.input,
      idempotencyKey: "idem.concurrent",
    };
    const [left, right] = await Promise.all([
      runPrepare(env.broker, registered.ref, payload),
      runPrepare(env.broker, registered.ref, payload),
    ]);
    expect(left.callRef).toEqual(right.callRef);
    expect(left.revision).toBe(1);
    expect(right.revision).toBe(1);
    expect(left).not.toBe(right);
  });
});
