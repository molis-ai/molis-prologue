import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createResultResourceApplicationService,
  type ResultResourceApi,
} from "../../src/session/application/resource-service.js";
import {
  computeResultResourceManifestDigest,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetentionControlV1,
  type Sha256Digest,
} from "../../src/session/domain/result-resource.js";
import type {
  ResultResourceUseBinding,
  ResultResourceUseBindingPort,
} from "../../src/session/ports/resource-prerequisites.js";
import type { ResultResourceStorePort } from "../../src/session/ports/resource-store.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/result-resource-use-binding-v1.json", import.meta.url);
const ROOT_KEYS = ["schemaVersion", "fixtureId", "sourceContractVersion", "constants", "cases"] as const;
const CONSTANT_KEYS = [
  "maxBindRefs", "maxDepth", "maxNodes", "maxObjectProperties",
  "maxArrayItems", "maxStringUtf8Bytes", "maxCanonicalBytes",
] as const;
const CALL_KEYS = [
  "sessionBind", "clockSample", "getPublished", "openVerifiedRead", "listPublished",
  "beginStage", "publish", "attemptBind", "operationWrite", "eventWrite", "usageWrite",
  "retentionWrite", "bodyReadsDuringBind",
] as const;
const CASE_IDS = [
  "U-001", "U-002", "U-003", "U-004", "U-005", "U-006", "U-007", "U-008",
  "U-009", "U-010", "U-011", "U-012", "U-013", "U-014", "U-015", "U-016",
  "U-017", "U-018", "U-019", "U-020", "U-021", "U-022", "U-023", "U-024",
] as const;
const PURPOSES = ["model-input", "function-input", "tool-input", "artifact-read", "export"] as const;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const FIXTURE_OWNER_SCOPE: OwnerScope = Object.freeze({
  appId: "prologue.fixture",
  ownerSubjectId: "fixture-owner",
});
const FROZEN_OWNER_SCOPE_DIGEST = "sha256:d2128b661a37215b0087900c9639449e6226850e24b395624222f5df171d0b4d";
const FROZEN_U001_USE = "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb";
const FROZEN_U001_BATCH = "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869";
const FROZEN_U004_BATCH = "sha256:d2e75efdac7726376cea97cfb4f2659973ebf8999adf61eece73075ccb103116";
const FROZEN_U002_BATCH = "sha256:4a02c4f53fbc0419a5f196332b502b9a311ce77d40a5c3d3fe0bb95219dd861d";
const RESOURCE_ONE_MANIFEST = "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332";
const RESOURCE_TWO_MANIFEST = "sha256:0c6d971266521fb45f10dda3ee28dff047bb38cd28c17a251e3cabd35c66c044";
const SESSION_FENCE = "sha256:cdc49177c8597d781c5e0d9327f48831685fbd2adf247f34bd9efa8813fde1a4";

type JsonObject = { readonly [key: string]: unknown };
type Purpose = (typeof PURPOSES)[number];
type CallCounters = { [K in (typeof CALL_KEYS)[number]]: number };

type FixtureGiven = Readonly<{
  acceptedClock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
  sessionBinding: "active" | "archived" | "missing" | "foreign" | "purging";
  published: readonly ResultResourcePublishedManifestV1[];
  presence: "published" | "absent" | "purged";
  storeFault: "none" | "definite-unavailable" | "unknown-throw" | "hostile-throw";
  inputKind: "plain" | "extra-key" | "accessor";
  repeat: number;
  mutateAfterStart: boolean;
  parallel: boolean;
  assertSafeError: boolean;
  purposes?: readonly Purpose[];
}>;

type FixtureCase = Readonly<{
  caseId: string;
  given: FixtureGiven;
  input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: string;
  }>;
  expected: Readonly<{
    result: "ok" | "error";
    code?: string;
    bindings?: readonly ResultResourceUseBinding[];
    batchGuardDigest?: Sha256Digest;
    batchGuardDigests?: Readonly<Record<Purpose, Sha256Digest>>;
    errorKeys?: readonly string[];
    expectedGetterCalls?: number;
  }>;
  expectedPortCalls: CallCounters;
}>;

const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as JsonObject;
const cases = fixture.cases as readonly FixtureCase[];

function expectKeys(input: unknown, allowed: readonly string[], required: readonly string[], label: string): JsonObject {
  expect(input, label).not.toBeNull();
  expect(typeof input, label).toBe("object");
  const value = input as JsonObject;
  const keys = Object.keys(value);
  expect(keys, `${label}: key order`).toEqual(allowed.filter((key) => keys.includes(key) || required.includes(key)));
  expect(required.every((key) => keys.includes(key)), `${label}: missing`).toBe(true);
  expect(keys.every((key) => allowed.includes(key)), `${label}: extra`).toBe(true);
  return value;
}

function independentDigest(value: unknown): Sha256Digest {
  const limits = Object.freeze({
    maxDepth: Number((fixture.constants as JsonObject).maxDepth),
    maxNodes: Number((fixture.constants as JsonObject).maxNodes),
    maxObjectProperties: Number((fixture.constants as JsonObject).maxObjectProperties),
    maxArrayItems: Number((fixture.constants as JsonObject).maxArrayItems),
    maxStringUtf8Bytes: Number((fixture.constants as JsonObject).maxStringUtf8Bytes),
    maxCanonicalBytes: Number((fixture.constants as JsonObject).maxCanonicalBytes),
  });
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({ schemaVersion: 1, value, limits }));
  if (encoded.status !== "valid") throw new Error(`independent oracle invalid: ${encoded.issue.code}`);
  return sha256Digest(encoded.bytes);
}

function zeroCalls(): CallCounters {
  return {
    sessionBind: 0, clockSample: 0, getPublished: 0, openVerifiedRead: 0, listPublished: 0,
    beginStage: 0, publish: 0, attemptBind: 0, operationWrite: 0, eventWrite: 0,
    usageWrite: 0, retentionWrite: 0, bodyReadsDuringBind: 0,
  };
}

function copyPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function errorCode(input: unknown): string | undefined {
  if (typeof input === "object" && input !== null && "code" in input && typeof input.code === "string") return input.code;
  return undefined;
}

function enumerableKeys(input: object): string[] {
  return Object.keys(input).sort();
}

function createHarness(given: FixtureGiven): Readonly<{
  api: ResultResourceApi & ResultResourceUseBindingPort;
  calls: CallCounters;
}> {
  const calls = zeroCalls();
  const published = new Map<string, ResultResourcePublishedManifestV1>();
  const controls = new Map<string, ResultResourceRetentionControlV1>();
  for (const manifest of given.published) {
    const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
    published.set(key, manifest);
    controls.set(key, Object.freeze({
      schemaVersion: 1 as const,
      ref: manifest.ref,
      sessionRef: manifest.sessionRef,
      manifestDigest: manifest.manifestDigest,
      retentionRevision: 1,
      retention: manifest.retention,
      updatedAtMs: manifest.updatedAtMs,
      state: "available" as const,
    }));
  }

  const store = {
    async capabilities() { throw new Error("capabilities"); },
    async inspectWrite() { throw new Error("inspect"); },
    async beginStage() { calls.beginStage += 1; throw new Error("beginStage"); },
    async appendChunk() { throw new Error("appendChunk"); },
    async finalizeIndex() { throw new Error("finalizeIndex"); },
    async publish() { calls.publish += 1; throw new Error("publish"); },
    async getPublished(ref: ExactRef<"result-resource">) {
      calls.getPublished += 1;
      if (given.storeFault === "definite-unavailable") {
        throw Object.freeze({ code: "RESOURCE_UNAVAILABLE", retry: "same_input", recovery: "repair_storage" });
      }
      if (given.storeFault === "unknown-throw") throw new Error("unknown-store");
      if (given.storeFault === "hostile-throw") {
        throw new Error("secret=fixture-secret path=/tmp/prologue-secret digest=sha256:deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
      }
      if (given.presence === "purged") return null;
      return published.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async getControl(ref: ExactRef<"result-resource">) {
      return controls.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async listPublished() { calls.listPublished += 1; throw new Error("listPublished"); },
    openVerifiedRead() {
      calls.openVerifiedRead += 1;
      throw new Error("openVerifiedRead");
    },
  } as ResultResourceStorePort;

  const openVerifiedRead = store.openVerifiedRead.bind(store);
  store.openVerifiedRead = ((...args: Parameters<ResultResourceStorePort["openVerifiedRead"]>) => {
    calls.bodyReadsDuringBind += 1;
    return openVerifiedRead(...args);
  }) as ResultResourceStorePort["openVerifiedRead"];

  const api = createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        calls.sessionBind += 1;
        if (given.sessionBinding === "missing" || given.sessionBinding === "foreign" || given.sessionBinding === "purging") {
          throw new Error("missing");
        }
        return Object.freeze({
          sessionRef: Object.freeze({ ...input.sessionRef }),
          stateAtFence: given.sessionBinding === "archived" ? "archived" as const : "active" as const,
          resourceFenceDigest: SESSION_FENCE,
        });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt() {
        calls.attemptBind += 1;
        throw new Error("attempt");
      },
    },
    clock: {
      sampleClock() {
        calls.clockSample += 1;
        return Object.freeze({ ...given.acceptedClock });
      },
    },
    ownerScope: FIXTURE_OWNER_SCOPE,
  });

  return Object.freeze({ api, calls });
}

function buildInput(row: FixtureCase, getterCalls: { value: number }): unknown {
  const plain = copyPlain(row.input);
  if (row.given.inputKind === "extra-key") return Object.assign(plain, { unexpected: true });
  if (row.given.inputKind === "accessor") {
    const input: Record<string, unknown> = {};
    for (const key of ["sessionRef", "refs", "purpose"] as const) {
      Object.defineProperty(input, key, {
        configurable: true,
        enumerable: true,
        get() {
          getterCalls.value += 1;
          return plain[key];
        },
      });
    }
    return input;
  }
  return plain;
}

async function invokeBind(
  api: ResultResourceUseBindingPort,
  row: FixtureCase,
  getterCalls: { value: number },
): Promise<unknown> {
  const input = buildInput(row, getterCalls);
  if (row.given.mutateAfterStart && input && typeof input === "object" && "refs" in input && Array.isArray(input.refs)) {
    const pending = api.bindForUse(input as Parameters<ResultResourceUseBindingPort["bindForUse"]>[0]);
    input.refs.push({ kind: "result-resource", id: "mutated-after-copy", revision: 1 });
    (input as unknown as { purpose: string }).purpose = "export";
    return pending;
  }
  return api.bindForUse(input as Parameters<ResultResourceUseBindingPort["bindForUse"]>[0]);
}

describe("FX-ITEM-04-023 ResultResource bindForUse", () => {
  it("loads the hand-authored exact24 closed fixture", () => {
    expect(Object.keys(fixture)).toEqual([...ROOT_KEYS]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-04-023");
    expect(fixture.sourceContractVersion).toBe("1.0.0-rc.14+use-guard.1");
    expectKeys(fixture.constants, CONSTANT_KEYS, CONSTANT_KEYS, "constants");
    expect((fixture.constants as JsonObject).maxBindRefs).toBe(32);
    expect(Array.isArray(cases)).toBe(true);
    expect(cases).toHaveLength(24);
    expect(cases.map((row) => row.caseId)).toEqual([...CASE_IDS]);
    for (const row of cases) {
      expectKeys(row.expectedPortCalls, CALL_KEYS, CALL_KEYS, `${row.caseId}.expectedPortCalls`);
      for (const key of CALL_KEYS.slice(3, 12)) expect(row.expectedPortCalls[key], `${row.caseId}.${key}`).toBe(0);
      expect(row.expectedPortCalls.bodyReadsDuringBind).toBe(0);
    }
  });

  it("verifies frozen §5.2 hexes with an independent kernel oracle", () => {
    const ownerScopeDigest = deriveOwnerNamespaceDigest(FIXTURE_OWNER_SCOPE);
    expect(ownerScopeDigest).toBe(FROZEN_OWNER_SCOPE_DIGEST);
    const sessionRef = Object.freeze({ kind: "session" as const, id: "session-main", revision: 1 });
    const useOne = independentDigest(Object.freeze({
      domain: "prologue.result-resource.use-guard.v1",
      manifestDigest: RESOURCE_ONE_MANIFEST,
      ownerScopeDigest,
      ref: Object.freeze({ kind: "result-resource" as const, id: "resource-one", revision: 1 }),
      retention: Object.freeze({ kind: "session" as const }),
      schemaVersion: 1,
      sessionRef,
    }));
    expect(useOne).toBe(FROZEN_U001_USE);
    expect(independentDigest(Object.freeze({
      domain: "prologue.result-resource.use-batch.v1",
      ownerScopeDigest,
      purpose: "model-input",
      schemaVersion: 1,
      sessionRef,
      useGuardDigests: Object.freeze([useOne]),
    }))).toBe(FROZEN_U001_BATCH);
    expect(independentDigest(Object.freeze({
      domain: "prologue.result-resource.use-batch.v1",
      ownerScopeDigest,
      purpose: "export",
      schemaVersion: 1,
      sessionRef,
      useGuardDigests: Object.freeze([useOne]),
    }))).toBe(FROZEN_U004_BATCH);
    const useTwo = independentDigest(Object.freeze({
      domain: "prologue.result-resource.use-guard.v1",
      manifestDigest: RESOURCE_TWO_MANIFEST,
      ownerScopeDigest,
      ref: Object.freeze({ kind: "result-resource" as const, id: "resource-two-chunks", revision: 1 }),
      retention: Object.freeze({ kind: "session" as const }),
      schemaVersion: 1,
      sessionRef,
    }));
    expect(independentDigest(Object.freeze({
      domain: "prologue.result-resource.use-batch.v1",
      ownerScopeDigest,
      purpose: "model-input",
      schemaVersion: 1,
      sessionRef,
      useGuardDigests: Object.freeze([useOne, useTwo]),
    }))).toBe(FROZEN_U002_BATCH);
    expect(FROZEN_U004_BATCH).not.toBe(FROZEN_U001_BATCH);
  });

  it("keeps ResultResourceApi at five methods while factory exposes bindForUse", () => {
    const { api } = createHarness((cases[0] as FixtureCase).given);
    expect(typeof api.create).toBe("function");
    expect(typeof api.regenerate).toBe("function");
    expect(typeof api.get).toBe("function");
    expect(typeof api.list).toBe("function");
    expect(typeof api.read).toBe("function");
    expect(typeof api.bindForUse).toBe("function");
    expect(Object.keys(api).sort()).toEqual(["bindForUse", "create", "get", "list", "read", "regenerate"]);
  });

  it("authors U-003 empty-byte manifestDigest literals with accepted 007 digest", () => {
    const row = cases.find((item) => item.caseId === "U-003");
    if (!row) throw new Error("U-003");
    expect(row.given.published).toHaveLength(32);
    for (const manifest of row.given.published) {
      const { manifestDigest, ...body } = manifest;
      expect(computeResultResourceManifestDigest(body)).toBe(manifestDigest);
      expect(manifest.byteLength).toBe(0);
      expect(manifest.chunkCount).toBe(0);
    }
  });

  it.each(cases)("$caseId", async (row) => {
    const { api, calls } = createHarness(row.given);
    const getterCalls = { value: 0 };
    let observed: unknown;
    let parallelTwin: unknown;
    try {
      if (row.given.parallel) {
        const [left, right] = await Promise.all([
          invokeBind(api, row, getterCalls),
          invokeBind(api, row, getterCalls),
        ]);
        observed = left;
        parallelTwin = right;
      } else if (row.given.repeat > 1) {
        const first = await invokeBind(api, row, getterCalls);
        const second = await invokeBind(api, row, getterCalls);
        expect(first).toEqual(second);
        observed = first;
      } else if (row.given.purposes) {
        const useGuards = new Set<string>();
        const batches = new Set<string>();
        for (const purpose of row.given.purposes) {
          const result = await api.bindForUse({
            sessionRef: copyPlain(row.input.sessionRef),
            refs: copyPlain(row.input.refs),
            purpose,
          });
          expect(result.bindings).toEqual(row.expected.bindings);
          expect(result.batchGuardDigest).toBe(row.expected.batchGuardDigests?.[purpose]);
          useGuards.add(result.bindings[0]!.useGuardDigest);
          batches.add(result.batchGuardDigest);
        }
        expect(useGuards.size).toBe(1);
        expect(batches.size).toBe(5);
        observed = { kind: "multi-purpose" };
      } else {
        observed = await invokeBind(api, row, getterCalls);
      }
    } catch (error) {
      observed = error;
    }

    expect(calls).toEqual(row.expectedPortCalls);
    expect(calls.bodyReadsDuringBind).toBe(0);
    expect(calls.openVerifiedRead).toBe(0);
    if (row.expected.expectedGetterCalls !== undefined) expect(getterCalls.value).toBe(row.expected.expectedGetterCalls);

    if (row.expected.result === "error") {
      expect(errorCode(observed), row.caseId).toBe(row.expected.code);
      expect((observed as Error).message).toBe(row.expected.code);
      if (row.expected.errorKeys) {
        expect(enumerableKeys(observed as object)).toEqual([...row.expected.errorKeys].sort());
      }
      if (row.caseId === "U-011" || row.caseId === "U-012" || row.caseId === "U-013") {
        const sibling = cases.find((item) => item.caseId === "U-011");
        expect(enumerableKeys(observed as object)).toEqual([...(sibling?.expected.errorKeys ?? [])].sort());
      }
      if (row.given.assertSafeError) {
        const text = `${JSON.stringify(observed)}:${String(observed)}:${(observed as Error).stack ?? ""}`;
        expect(text).not.toContain("/tmp/");
        expect(text).not.toContain("fixture-secret");
        expect(text).not.toContain("sha256:deadbeef");
        expect(text).not.toMatch(/application\/octet-stream/);
      }
      return;
    }

    if (row.given.purposes) return;
    expect(Object.isFrozen(observed), row.caseId).toBe(true);
    const result = observed as Readonly<{ bindings: readonly ResultResourceUseBinding[]; batchGuardDigest: Sha256Digest }>;
    expect(result.bindings).toEqual(row.expected.bindings);
    expect(result.bindings).toHaveLength(row.expected.bindings?.length ?? 0);
    expect(result.batchGuardDigest).toBe(row.expected.batchGuardDigest);
    expect(Object.isFrozen(result.bindings)).toBe(true);
    for (const binding of result.bindings) {
      expect(Object.isFrozen(binding)).toBe(true);
      expect(Object.keys(binding).sort()).toEqual([
        "byteLength", "contentDigest", "kind", "manifestDigest", "mediaType", "ref", "sessionRef", "useGuardDigest",
      ]);
    }
    if (row.given.parallel) {
      expect(parallelTwin).not.toBe(observed);
      expect((parallelTwin as { bindings: unknown }).bindings).not.toBe(result.bindings);
      expect(parallelTwin).toEqual(observed);
    }
  });
});
