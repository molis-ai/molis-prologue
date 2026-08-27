import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";
import { createToolAdminRegistration } from "../../../src/tool/adapters/admin-registration.js";
import { createToolAttachmentService } from "../../../src/tool/adapters/tool-attachment-service.js";
import { createToolCatalog } from "../../../src/tool/adapters/tool-catalog.js";
import {
  createToolRegistry,
  type ToolRegistry,
} from "../../../src/tool/adapters/tool-registry.js";
import type { ToolSnapshot } from "../../../src/tool/adapters/tool-admin.js";

type Expected = Readonly<{
  status: "ok" | "error";
  revision?: number;
  attachmentState?: "attached" | "missing" | "fingerprint-mismatch";
  code?: string;
  snapshotRevision?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type CompiledSchemaFixture = Readonly<{
  cases: readonly Readonly<{ caseId: string; input: unknown }>[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/tool-registry-catalog.v1.json", import.meta.url);
const FX001_URL = new URL("../../fixtures/item-14/manifest-attachment.v1.json", import.meta.url);
const COMPILED_SCHEMA_URL = new URL("../../fixtures/item-05/compiled-schema-v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const FX001 = JSON.parse(readFileSync(FX001_URL, "utf8")) as {
  cases: readonly Readonly<{ id: string; input: unknown }>[];
};
const COMPILED_SCHEMA_FIXTURE = JSON.parse(readFileSync(COMPILED_SCHEMA_URL, "utf8")) as CompiledSchemaFixture;

function compiledSchemaInput(caseId: string): unknown {
  const row = COMPILED_SCHEMA_FIXTURE.cases.find((entry) => entry.caseId === caseId);
  if (row === undefined) throw new Error(`missing compiled schema case ${caseId}`);
  return row.input;
}

const SCHEMA_NULL = compiledSchemaInput("valid-scalar-null");
const FP_A = "sha256:0000000000000000000000000000000000000000000000000000000000000001" as const;
const FP_B = "sha256:0000000000000000000000000000000000000000000000000000000000000002" as const;
const SECRET_TOKEN = "SECRET_TOOL_TITLE_TOKEN";
const TEXT_ENCODER = new TextEncoder();
const OWNER: OwnerScope = Object.freeze({
  appId: "prologue.test",
  ownerSubjectId: "owner.item14",
});
const STORE_EPOCH = sha256Digest(TEXT_ENCODER.encode("item-14-registry-catalog-store"));
const CLOCK_SEED = sha256Digest(TEXT_ENCODER.encode("item-14-registry-catalog-clock"));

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

const REQUIRED_IDS = Object.freeze([
  "register-get-attached",
  "catalog-list-filter",
  "unregister-not-found",
  "restart-missing-unavailable",
  "replay-same-key",
  "idempotency-conflict",
  "stale-update",
  "decode-forbidden-callback",
  "unknown-tool",
  "attach-mismatch",
  "catalog-limit",
  "empty-catalog",
]);

type Counters = { commit: number; resourceCommit: number; callback: number };

function wrapStore(inner: AtomicStorePort, counters: Counters): AtomicStorePort {
  return Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return inner.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return inner.list(input);
    },
    commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      counters.commit += 1;
      if (input.kind === "tool") counters.resourceCommit += 1;
      return inner.commit(input);
    },
  });
}

function createEnv(input?: Readonly<{
  store?: AtomicStorePort;
  runtimeInstanceId?: string;
  counters?: Counters;
  clock?: ClockPort;
}>) {
  const counters = input?.counters ?? { commit: 0, resourceCommit: 0, callback: 0 };
  const inner = input?.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const store = wrapStore(inner, counters);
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
    runtimeInstanceId: input?.runtimeInstanceId ?? "runtime.item14.001",
  });
  const registry = createToolRegistry({ admin, attachments });
  const catalog = createToolCatalog({ admin, attachments });
  return Object.freeze({
    inner,
    store,
    counters,
    admin,
    attachments,
    registry,
    catalog,
  });
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function manifestWithFingerprint(fingerprint: typeof FP_A | typeof FP_B) {
  return Object.freeze({
    ...MANIFEST_MIN,
    implementationFingerprint: fingerprint,
  });
}

function matchingAttachment(tag: "cb-a" | "cb-b", fingerprint: typeof FP_A | typeof FP_B = FP_A) {
  return Object.freeze({
    implementationKey: "tool-example",
    implementationFingerprint: fingerprint,
    callback: Object.freeze({ tag }),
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

async function registerMin(registry: ToolRegistry, idempotencyKey: string): Promise<ToolSnapshot> {
  return registry.register({
    manifest: cloneJson(MANIFEST_MIN),
    idempotencyKey,
    attachment: matchingAttachment("cb-a"),
  });
}

async function runCase(row: FixtureCase): Promise<void> {
  const expected = row.expected;
  if (row.operation === "register-get-attached") {
    const env = createEnv();
    const input = row.input as {
      manifest: unknown;
      idempotencyKey: string;
      attachment: unknown;
    };
    const registered = await env.registry.register({
      manifest: input.manifest,
      idempotencyKey: input.idempotencyKey,
      attachment: input.attachment,
    });
    const got = await env.registry.get(registered.ref);
    expect(registered.revision).toBe(expected.revision);
    expect(got.revision).toBe(expected.revision);
    expect(got.attachmentState).toBe(expected.attachmentState);
    expect(got.ref.id).toBe("tool.example");
    assertNoLeak(got);
    assertNoGetters(got);
    return;
  }

  if (row.operation === "catalog-list-filter") {
    const env = createEnv();
    await registerMin(env.registry, "idem.catalog.filter");
    const query = row.input as { effectClasses: readonly string[]; limit: number };
    const page = await env.catalog.list({
      effectClasses: query.effectClasses as typeof MANIFEST_MIN.effectClass[],
      limit: query.limit,
    });
    expect(page.items).toHaveLength(1);
    const first = page.items[0];
    expect(first?.ref.id).toBe("tool.example");
    expect(first?.attachmentState).toBe(expected.attachmentState);
    assertNoLeak(page);
    assertNoGetters(page);
    return;
  }

  if (row.operation === "unregister-not-found") {
    const env = createEnv();
    const registered = await registerMin(env.registry, "idem.unregister.setup");
    const input = row.input as { idempotencyKey: string };
    await env.registry.unregister({
      toolRef: registered.ref,
      expectedRevision: registered.revision,
      idempotencyKey: input.idempotencyKey,
    });
    try {
      await env.registry.get(registered.ref);
      throw new Error("expected TOOL_NOT_FOUND");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      assertNoLeak(error);
    }
    return;
  }

  if (row.operation === "restart-missing-unavailable") {
    const first = createEnv();
    const registered = await registerMin(first.registry, "idem.restart.1");
    const restarted = createEnv({
      store: first.inner,
      runtimeInstanceId: "runtime.item14.restart",
    });
    const got = await restarted.registry.get(registered.ref);
    expect(got.attachmentState).toBe(expected.attachmentState);
    expect(got.ref.id).toBe("tool.example");
    try {
      restarted.attachments.resolveLease(got.ref, got.manifest);
      throw new Error("expected TOOL_IMPLEMENTATION_UNAVAILABLE");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      assertNoLeak(error);
    }
    return;
  }

  if (row.operation === "replay-same-key") {
    const env = createEnv();
    const input = row.input as { idempotencyKey: string };
    const first = await env.registry.register({
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: input.idempotencyKey,
    });
    const commitsAfterCreate = env.counters.commit;
    const replayed = await env.registry.register({
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: input.idempotencyKey,
    });
    expect(first.revision).toBe(expected.revision);
    expect(replayed.revision).toBe(expected.revision);
    expect(replayed.ref).toEqual(first.ref);
    expect(env.counters.commit).toBe(commitsAfterCreate);
    return;
  }

  if (row.operation === "idempotency-conflict") {
    const env = createEnv();
    const input = row.input as { idempotencyKey: string };
    await env.registry.register({
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: input.idempotencyKey,
    });
    try {
      await env.registry.register({
        manifest: cloneJson(manifestWithFingerprint(FP_B)),
        idempotencyKey: input.idempotencyKey,
      });
      throw new Error("expected IDEMPOTENCY_CONFLICT");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
    }
    return;
  }

  if (row.operation === "stale-update") {
    const env = createEnv();
    const registered = await env.registry.register({
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: "idem.stale.setup",
    });
    const input = row.input as { expectedRevision: number };
    const results = await Promise.allSettled([
      env.registry.update({
        toolRef: registered.ref,
        expectedRevision: input.expectedRevision,
        manifest: cloneJson({ ...MANIFEST_MIN, timeoutMs: 2000 }),
        idempotencyKey: "idem.stale.a",
      }),
      env.registry.update({
        toolRef: registered.ref,
        expectedRevision: input.expectedRevision,
        manifest: cloneJson({ ...MANIFEST_MIN, timeoutMs: 3000 }),
        idempotencyKey: "idem.stale.b",
      }),
    ]);
    const fulfilled = results.filter((entry) => entry.status === "fulfilled");
    const rejected = results.filter((entry) => entry.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(errorCode(rejected[0].reason)).toBe(expected.code);
    }
    return;
  }

  if (row.operation === "decode-forbidden-callback") {
    const env = createEnv();
    try {
      await env.registry.register({
        manifest: row.input,
        idempotencyKey: "idem.decode.callback",
      });
      throw new Error("expected TOOL_INPUT_INVALID");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain(SECRET_TOKEN);
      expect(serialized).not.toContain("callback");
    }
    return;
  }

  if (row.operation === "unknown-tool") {
    const env = createEnv();
    try {
      await env.registry.get(row.input as ExactRef<"tool">);
      throw new Error("expected TOOL_NOT_FOUND");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
    }
    return;
  }

  if (row.operation === "attach-mismatch") {
    const env = createEnv();
    const registered = await env.registry.register({
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: "idem.attach.mismatch",
    });
    const callback = {
      tag: "cb-b" as const,
      execute() {
        env.counters.callback += 1;
      },
    };
    try {
      await env.registry.attach({
        toolRef: registered.ref,
        attachment: {
          ...(row.input as object),
          callback,
        },
      });
      throw new Error("expected TOOL_ATTACHMENT_MISMATCH");
    } catch (error) {
      expect(errorCode(error)).toBe(expected.code);
      expect(env.counters.callback).toBe(0);
      assertNoLeak(error);
    }
    return;
  }

  if (row.operation === "catalog-limit") {
    const env = createEnv();
    const input = row.input as { limits: readonly number[] };
    for (const limit of input.limits) {
      try {
        await env.catalog.list({ limit });
        throw new Error(`expected TOOL_INPUT_INVALID for limit ${limit}`);
      } catch (error) {
        expect(errorCode(error)).toBe(expected.code);
      }
    }
    return;
  }

  if (row.operation === "empty-catalog") {
    const env = createEnv();
    const input = row.input as { limit: number };
    const page = await env.catalog.list({ limit: input.limit });
    expect(page.items).toEqual([]);
    expect(page.snapshotRevision).toBe(expected.snapshotRevision);
    assertNoLeak(page);
    return;
  }

  throw new Error(`unhandled fixture operation ${row.operation}`);
}

describe("WO-ITEM-14-002 tool registry catalog fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual(["cases", "contractVersion", "fixtureId", "schemaVersion"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(JSON.stringify(row.expected)).not.toMatch(/sha256:[0-9a-f]{64}/i);
    }
  });

  it("copies SCHEMA_NULL / MANIFEST_MIN / FP_A / FP_B from FX-ITEM-14-001", () => {
    const fx001Min = FX001.cases.find((row) => row.id === "manifest-min");
    expect(fx001Min).toBeDefined();
    const minInput = fx001Min?.input as typeof MANIFEST_MIN;
    expect(minInput.inputSchema).toEqual(SCHEMA_NULL);
    expect(minInput.outputSchema).toEqual(SCHEMA_NULL);
    expect(minInput.implementationFingerprint).toBe(FP_A);
    const mismatch = FX001.cases.find((row) => row.id === "match-fingerprint-mismatch");
    const mismatchInput = mismatch?.input as { descriptor: { implementationFingerprint: string } };
    expect(mismatchInput.descriptor.implementationFingerprint).toBe(FP_B);
    const registerCase = FIXTURE.cases.find((row) => row.id === "register-get-attached");
    const registerInput = registerCase?.input as { manifest: typeof MANIFEST_MIN };
    expect(registerInput.manifest.inputSchema).toEqual(SCHEMA_NULL);
    expect(registerInput.manifest.implementationFingerprint).toBe(FP_A);
    expect(MANIFEST_MIN.inputSchema).toEqual(SCHEMA_NULL);
    expect(MANIFEST_MIN.implementationFingerprint).toBe(FP_A);
  });

  it("drives every fixture row through the production functions", async () => {
    for (const row of FIXTURE.cases) {
      expect(REQUIRED_IDS.includes(row.id as typeof REQUIRED_IDS[number])).toBe(true);
      await runCase(row);
    }
  });
});

describe("WO-ITEM-14-002 hostile and concurrent", () => {
  it("does not invoke getters on closed register input", async () => {
    const env = createEnv();
    let getterCalls = 0;
    const manifest = {
      ...cloneJson(MANIFEST_MIN),
      get extra() {
        getterCalls += 1;
        return true;
      },
    };
    try {
      await env.registry.register({
        manifest,
        idempotencyKey: "idem.getter",
      });
      throw new Error("expected TOOL_INPUT_INVALID");
    } catch (error) {
      expect(errorCode(error)).toBe("TOOL_INPUT_INVALID");
      expect(getterCalls).toBe(0);
    }
  });

  it("keeps catalog and errors free of callback/execute/title token", async () => {
    const env = createEnv();
    const registered = await registerMin(env.registry, "idem.scan");
    const page = await env.catalog.list({ limit: 10 });
    assertNoLeak(page);
    assertNoLeak(registered);
    try {
      await env.registry.register({
        manifest: {
          ...cloneJson(MANIFEST_MIN),
          title: SECRET_TOKEN,
          callback: true,
        },
        idempotencyKey: "idem.scan.invalid",
      });
    } catch (error) {
      assertNoLeak(error);
    }
  });

  it("registers the same input concurrently without creating an alias", async () => {
    const virtual = createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_700_000_000_000,
      monotonicMs: 1_000,
    });
    const frozenReading = virtual.now();
    const env = createEnv({
      clock: Object.freeze({
        now(): ClockReading {
          return frozenReading;
        },
      }),
    });
    const payload = {
      manifest: cloneJson(MANIFEST_MIN),
      idempotencyKey: "idem.concurrent",
    };
    const [left, right] = await Promise.all([
      env.registry.register({ ...payload, manifest: cloneJson(MANIFEST_MIN) }),
      env.registry.register({ ...payload, manifest: cloneJson(MANIFEST_MIN) }),
    ]);
    expect(left.ref).toEqual(right.ref);
    expect(left.revision).toBe(1);
    expect(right.revision).toBe(1);
    const page = await env.catalog.list({ limit: 10 });
    expect(page.items).toHaveLength(1);
  });
});
