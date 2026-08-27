import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalizeAgentStartInput } from "../../src/agent/core/domain/start-input.js";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { buildAgentStartInputV1 } from "../../src/testing/agent-input-builder.js";
import {
  loadResolutionFixtureV1,
  materializeResolutionCaseV1,
  RESOLUTION_FIXTURE_PATHS_V1,
  RESOLUTION_FIXTURE_REQUIRED_IDS_V1,
  runResolutionCaseV1,
  type ResolutionFixtureIdV1,
} from "../../src/testing/resolution-fixtures.js";

const FIXTURE_URLS = Object.freeze({
  "FX-ITEM-07-001-schema": new URL("../fixtures/item-07/start-input.v1.json", import.meta.url),
  "FX-ITEM-07-001-executor": new URL("../fixtures/item-07/default-executor.v1.json", import.meta.url),
  "FX-ITEM-07-001-merge": new URL("../fixtures/item-07/resolution-merge.v1.json", import.meta.url),
  "FX-ITEM-07-001": new URL("../fixtures/item-07/start-resolution.v1.json", import.meta.url),
  "FX-ITEM-07-002": new URL("../fixtures/item-07/intent-integrity.v1.json", import.meta.url),
  "FX-ITEM-07-003": new URL("../fixtures/item-07/continue-overrides.v1.json", import.meta.url),
  "FX-ITEM-07-001-explain": new URL("../fixtures/item-07/resolution-explanation.v1.json", import.meta.url),
  "FX-ITEM-07-004": new URL("../fixtures/item-07/freeze-races.v1.json", import.meta.url),
} as const);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const START_MIN = Object.freeze({
  schemaVersion: 1,
  sessionRef: SESSION_REF,
  idempotencyKey: "start-min-key",
  prompt: Object.freeze({ kind: "text" as const, text: "ok" }),
});
const CTX_MIN = Object.freeze({ schemaVersion: 1, owner: OWNER });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const SECRET_TOKENS = Object.freeze([
  "SECRET_PROMPT_BODY_TOKEN",
  "SECRET_ARGS_BODY_TOKEN",
  "SECRET",
]);
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const RUNTIME_CEILING_KEYS = Object.freeze([
  "skillRefs",
  "toolRefs",
  "toolDenylist",
  "unavailableToolRefs",
  "mcpServerRefs",
  "artifactRefs",
  "contextSourceRefs",
  "collaboratorCharacterRefs",
  "allowedModelRefs",
  "allowedPurposes",
  "memory",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);
const SOURCE_URLS = Object.freeze([
  new URL("../../src/testing/agent-input-builder.ts", import.meta.url),
  new URL("../../src/testing/resolution-fixtures.ts", import.meta.url),
  new URL("./resolution-conformance.test.ts", import.meta.url),
  new URL("./mock-parity.test.ts", import.meta.url),
  new URL("../fixtures/item-07/freeze-races.v1.json", import.meta.url),
]);

function prefixedHash(prefix: string, bytes: Uint8Array, branded: true): `sha256:${string}`;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: false): string;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: boolean): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return branded ? sha256Digest(combined) : sha256Hex(combined);
}

function independentStartFingerprint(command: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: command,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("start fingerprint encode");
  return prefixedHash("prologue-agent-start-input-v1\0", encoded.bytes, true);
}

function expectedRowId(idempotencyKey: string): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      ownerNamespaceDigest: deriveOwnerNamespaceDigest(OWNER),
      sessionRef: { kind: SESSION_REF.kind, id: SESSION_REF.id, revision: SESSION_REF.revision },
      idempotencyKey,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("row-id encode");
  return prefixedHash("prologue-agent-resolution-receipt-row-v1\0", encoded.bytes, false);
}

function expectedReceiptFingerprint(input: {
  sessionRef: unknown;
  executor: unknown;
  skillRefs: unknown;
  toolRefs: unknown;
  mcpServerRefs: unknown;
  contextMountRefs: unknown;
  mode: unknown;
  inputFingerprint: unknown;
  budget?: unknown;
}): `sha256:${string}` {
  const facts: Record<string, unknown> = {
    schemaVersion: 1,
    sessionRef: input.sessionRef,
    state: "committed",
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.budget !== undefined) facts.budget = input.budget;
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: facts,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("receipt fingerprint encode");
  return prefixedHash("prologue-agent-resolution-receipt-v1\0", encoded.bytes, true);
}

function expectedRuntimeCeilingHash(runtime: object): `sha256:${string}` {
  const present = new Set(
    Reflect.ownKeys(runtime).filter((key): key is string => typeof key === "string"),
  );
  const value: Record<string, unknown> = {};
  for (const key of RUNTIME_CEILING_KEYS) {
    if (!present.has(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(runtime, key);
    if (descriptor === undefined || !("value" in descriptor)) continue;
    value[key] = descriptor.value;
  }
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("ceiling encode");
  return prefixedHash("prologue-agent-runtime-ceiling-v1\0", encoded.bytes, true);
}

function loadFixture(fixtureId: ResolutionFixtureIdV1) {
  const loaded = loadResolutionFixtureV1({ fixtureId, url: FIXTURE_URLS[fixtureId] });
  expect(loaded.status).toBe("loaded");
  if (loaded.status !== "loaded") throw new Error(`load ${fixtureId}`);
  return loaded.fixture;
}

function findCase(fixtureId: ResolutionFixtureIdV1, id: string) {
  const fixture = loadFixture(fixtureId);
  const row = fixture.cases.find((item) => item.id === id);
  expect(row).toBeDefined();
  if (row === undefined) throw new Error(`missing ${id}`);
  return { fixture, row };
}

function materialize(
  fixtureId: ResolutionFixtureIdV1,
  row: unknown,
  store?: object,
) {
  const fixture = loadFixture(fixtureId);
  const request: Record<string, unknown> = {
    fixtureId,
    loaded: fixture,
    row,
  };
  if (store !== undefined) request.store = store;
  const materialized = materializeResolutionCaseV1(request);
  expect(materialized.status).toBe("ready");
  if (materialized.status !== "ready") throw new Error("materialize");
  return materialized;
}

function expectedObject(expected: unknown): Record<string, unknown> {
  return typeof expected === "object" && expected !== null ? expected as Record<string, unknown> : {};
}

function collectOwnKeys(value: unknown, keys: string[]): void {
  if (value === null || typeof value !== "object") return;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string") keys.push(key);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor)) continue;
    collectOwnKeys(descriptor.value, keys);
  }
}

function assertNoSecrets(value: unknown): void {
  const serialized = JSON.stringify(value);
  for (const token of SECRET_TOKENS) {
    expect(serialized).not.toContain(token);
  }
}

function assertNoSnapshotKeys(value: unknown): void {
  const keys: string[] = [];
  collectOwnKeys(value, keys);
  expect(keys).not.toContain("permission-snapshot");
  expect(keys).not.toContain("permissionSnapshot");
  expect(keys).not.toContain("current");
  expect(keys).not.toContain("operationRef");
}

function freezeTotal(freezeCalls: Record<string, number>): number {
  return Object.values(freezeCalls).reduce((sum, value) => sum + value, 0);
}

async function runNamed(fixtureId: ResolutionFixtureIdV1, id: string, store?: object) {
  const { row } = findCase(fixtureId, id);
  const materialized = materialize(fixtureId, row, store);
  return { row, materialized, actual: await runResolutionCaseV1(materialized) };
}

describe("WO-ITEM-07-008 catalog-explicit-paths", () => {
  it("loads each fixtureId only from its exact path suffix", () => {
    const ids = Object.keys(RESOLUTION_FIXTURE_PATHS_V1) as ResolutionFixtureIdV1[];
    expect(ids).toHaveLength(8);
    for (const fixtureId of ids) {
      const loaded = loadResolutionFixtureV1({ fixtureId, url: FIXTURE_URLS[fixtureId] });
      expect(loaded.status).toBe("loaded");
      if (loaded.status !== "loaded") continue;
      expect(loaded.fixture.fixtureId).toBe(fixtureId);
      expect(loaded.fixture.cases.map((row) => row.id)).toEqual([
        ...RESOLUTION_FIXTURE_REQUIRED_IDS_V1[fixtureId],
      ]);
    }
  });

  it("rejects a url whose pathname is not the registered suffix", () => {
    const wrong = loadResolutionFixtureV1({
      fixtureId: "FX-ITEM-07-001-schema",
      url: FIXTURE_URLS["FX-ITEM-07-002"],
    });
    expect(wrong.status).toBe("invalid");
    if (wrong.status === "invalid") {
      expect(wrong.reasonCode).toBe("invalid_shape");
    }
    const mismatched = loadResolutionFixtureV1({
      fixtureId: "FX-ITEM-07-004",
      url: FIXTURE_URLS["FX-ITEM-07-001"],
    });
    expect(mismatched.status).toBe("invalid");
  });
});

describe("WO-ITEM-07-008 catalog production", () => {
  it("drives every owner fixture row through production by operation", async () => {
    const shared = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    for (const fixtureId of Object.keys(FIXTURE_URLS) as ResolutionFixtureIdV1[]) {
      const fixture = loadFixture(fixtureId);
      for (const row of fixture.cases) {
        const store = fixtureId === "FX-ITEM-07-001" &&
            typeof row.input === "object" &&
            row.input !== null &&
            "idempotencyKey" in row.input &&
            (row.input as { idempotencyKey?: unknown }).idempotencyKey === "start-res-a"
          ? shared
          : undefined;
        const materialized = materialize(fixtureId, row, store);
        expect(materialized.operation).toBe(row.operation);
        const actual = await runResolutionCaseV1(materialized);
        const expected = expectedObject(row.expected);
        if (row.operation === "resolve-start" || row.operation === "freeze-race") {
          const packed = actual as { result: { status: string; error?: { code?: string; safeContext?: { reasonCode?: string; field?: string } }; receipt?: object }; observers: { freezeCalls: Record<string, number> } };
          expect(packed.result.status).toBe(expected.status);
          if (expected.status === "rejected" && packed.result.status === "rejected") {
            if (typeof expected.code === "string") expect(packed.result.error?.code).toBe(expected.code);
            if (typeof expected.reasonCode === "string") {
              expect(packed.result.error?.safeContext?.reasonCode).toBe(expected.reasonCode);
            }
            if (typeof expected.field === "string") {
              expect(packed.result.error?.safeContext?.field).toBe(expected.field);
            }
            assertNoSecrets(packed.result.error);
          }
          if (expected.freezeCalls === 0) {
            expect(freezeTotal(packed.observers.freezeCalls)).toBe(0);
          }
          if (typeof expected.skillFreeze === "number") {
            expect(packed.observers.freezeCalls.skill ?? 0).toBe(expected.skillFreeze);
          }
          continue;
        }
        const result = actual as { status: string; error?: { code?: string; safeContext?: { reasonCode?: string; field?: string; capability?: string } } };
        expect(result.status).toBe(expected.status);
        if (expected.status === "rejected" || expected.status === "invalid") {
          if (typeof expected.code === "string") expect(result.error?.code).toBe(expected.code);
          if (typeof expected.reasonCode === "string") {
            expect(result.error?.safeContext?.reasonCode).toBe(expected.reasonCode);
          }
          if (typeof expected.field === "string") {
            expect(result.error?.safeContext?.field).toBe(expected.field);
          }
          if (typeof expected.capability === "string") {
            expect(result.error?.safeContext?.capability).toBe(expected.capability);
          }
          assertNoSecrets(result.error ?? result);
        }
      }
    }
  });
});

describe("WO-ITEM-07-008 acceptance slices", () => {
  it("start-min-fingerprint", () => {
    const built = buildAgentStartInputV1(START_MIN);
    expect(built.status).toBe("ready");
    if (built.status !== "ready") return;
    const fromBuilder = canonicalizeAgentStartInput(built.value, CTX_MIN);
    const direct = canonicalizeAgentStartInput(START_MIN, CTX_MIN);
    expect(fromBuilder.status).toBe("valid");
    expect(direct.status).toBe("valid");
    if (fromBuilder.status !== "valid" || direct.status !== "valid") return;
    expect(fromBuilder.inputFingerprint).toBe(direct.inputFingerprint);
    expect(fromBuilder.inputFingerprint).toBe(independentStartFingerprint(START_MIN));
  });

  it("merge-min-default", async () => {
    const { actual } = await runNamed("FX-ITEM-07-001-merge", "merge-min-default");
    const merged = actual as {
      status: string;
      skillRefs: unknown[];
      toolRefs: unknown[];
      mcpServerRefs: unknown[];
      artifactRefs: unknown[];
      contextSourceRefs: unknown[];
      mode: string;
    };
    expect(merged.status).toBe("merged");
    expect(merged.skillRefs).toEqual([]);
    expect(merged.toolRefs).toEqual([]);
    expect(merged.mcpServerRefs).toEqual([]);
    expect(merged.artifactRefs).toEqual([]);
    expect(merged.contextSourceRefs).toEqual([]);
    expect(merged.mode).toBe("build");
    expect("error" in merged).toBe(false);
  });

  it("resolve-min-default", async () => {
    const { actual } = await runNamed("FX-ITEM-07-001", "min-default");
    const packed = actual as {
      result: {
        status: string;
        receipt: {
          ref: { id: string };
          executor: { kind: string };
          skillRefs: unknown[];
          toolRefs: unknown[];
          mcpServerRefs: unknown[];
          contextMountRefs: unknown[];
          mode: string;
          inputFingerprint: `sha256:${string}`;
          receiptFingerprint: `sha256:${string}`;
          sessionRef: unknown;
        };
      };
      observers: { freezeCalls: Record<string, number> };
    };
    expect(packed.result.status).toBe("committed");
    expect(packed.result.receipt.executor.kind).toBe("default");
    expect(freezeTotal(packed.observers.freezeCalls)).toBe(0);
    expect(packed.result.receipt.ref.id).toBe(expectedRowId("start-res-a"));
    expect(packed.result.receipt.receiptFingerprint).toBe(expectedReceiptFingerprint({
      sessionRef: packed.result.receipt.sessionRef,
      executor: packed.result.receipt.executor,
      skillRefs: packed.result.receipt.skillRefs,
      toolRefs: packed.result.receipt.toolRefs,
      mcpServerRefs: packed.result.receipt.mcpServerRefs,
      contextMountRefs: packed.result.receipt.contextMountRefs,
      mode: packed.result.receipt.mode,
      inputFingerprint: packed.result.receipt.inputFingerprint,
    }));
  });

  it("explain-min-reasons", async () => {
    const { actual, row } = await runNamed("FX-ITEM-07-001-explain", "explain-min");
    const explained = actual as {
      status: string;
      explanation: {
        selected: unknown[];
        removed: unknown[];
        runtimeCeilingHash: `sha256:${string}`;
        truncated: boolean;
      };
    };
    expect(explained.status).toBe("explained");
    expect(explained.explanation.selected).toEqual([
      { field: "/executor", reasonCode: "default_executor" },
      { field: "/mode", reasonCode: "default_mode_build" },
    ]);
    expect(explained.explanation.removed).toEqual([]);
    const layers = (row.input as { layers: { runtime: object } }).layers;
    expect(explained.explanation.runtimeCeilingHash).toBe(expectedRuntimeCeilingHash(layers.runtime));
    assertNoSnapshotKeys(explained.explanation);
  });

  it("continue-min", async () => {
    const { actual, row } = await runNamed("FX-ITEM-07-003", "continue-min");
    const merged = actual as {
      status: string;
      effectiveSkillRefs: unknown[];
      effectiveToolRefs: unknown[];
      effectiveMcpServerRefs: unknown[];
      effectiveContextSourceRefs: unknown[];
      effectiveMode: string;
    };
    const ceiling = (row.input as {
      ceiling: {
        skillRefs: unknown[];
        toolRefs: unknown[];
        mcpServerRefs: unknown[];
        contextSourceRefs: unknown[];
        mode: string;
      };
    }).ceiling;
    expect(merged.status).toBe("merged");
    expect(merged.effectiveSkillRefs).toEqual(ceiling.skillRefs);
    expect(merged.effectiveToolRefs).toEqual(ceiling.toolRefs);
    expect(merged.effectiveMcpServerRefs).toEqual(ceiling.mcpServerRefs);
    expect(merged.effectiveContextSourceRefs).toEqual(ceiling.contextSourceRefs);
    expect(merged.effectiveMode).toBe("plan");
  });

  it("same-revision-set", async () => {
    const { actual } = await runNamed("FX-ITEM-07-004", "same-revision-set");
    const packed = actual as {
      result: { status: string; receipt: { skillRefs: unknown[] } };
      observers: { freezeCalls: Record<string, number> };
    };
    expect(packed.result.status).toBe("committed");
    expect(packed.observers.freezeCalls.skill).toBe(1);
    expect(packed.observers.freezeCalls.character ?? 0).toBe(0);
    expect(packed.observers.freezeCalls.tool ?? 0).toBe(0);
    expect(packed.result.receipt.skillRefs).toEqual([
      { kind: "skill", id: "skill.a", revision: 1 },
      { kind: "skill", id: "skill.b", revision: 1 },
    ]);
  });

  it("mixed-revision", async () => {
    const { actual } = await runNamed("FX-ITEM-07-004", "mixed-revision");
    const packed = actual as {
      result: { status: string; error?: { code?: string; safeContext?: { reasonCode?: string } }; receipt?: unknown };
      observers: { freezeCalls: Record<string, number> };
    };
    expect(packed.result.status).toBe("rejected");
    expect(packed.result.error?.code).toBe("REF_STALE");
    expect(packed.result.error?.safeContext?.reasonCode).toBe("ref_stale");
    expect(freezeTotal(packed.observers.freezeCalls)).toBe(0);
    expect("receipt" in packed.result).toBe(false);
  });

  it("skill-expand", async () => {
    const { actual } = await runNamed("FX-ITEM-07-003", "skill-expand");
    const rejected = actual as {
      status: string;
      error: { code: string; safeContext: { capability?: string } };
    };
    expect(rejected.status).toBe("rejected");
    expect(rejected.error.code).toBe("OVERRIDE_NOT_ALLOWED");
    expect(rejected.error.safeContext.capability).toBe("skill");
  });

  it("start-skill-outside-runtime", async () => {
    const { actual } = await runNamed("FX-ITEM-07-001-merge", "start-skill-outside-runtime");
    const rejected = actual as { status: string; error: { code: string } };
    expect(rejected.status).toBe("rejected");
    expect(rejected.error.code).toBe("POLICY_ESCALATION_DENIED");
  });

  it("hash-mismatch", async () => {
    const { actual } = await runNamed("FX-ITEM-07-002", "hash-mismatch");
    const rejected = actual as { status: string; error: { code: string } };
    expect(rejected.status).toBe("rejected");
    expect(rejected.error.code).toBe("INTENT_HASH_MISMATCH");
  });

  it("owner-mismatch", async () => {
    const { actual } = await runNamed("FX-ITEM-07-001-explain", "owner-mismatch");
    const rejected = actual as { status: string; error: { code: string } };
    expect(rejected.status).toBe("rejected");
    expect(rejected.error.code).toBe("EXPLANATION_NOT_AUTHORIZED");
  });

  it("prompt-not-in-error", async () => {
    const secretRows: ReadonlyArray<readonly [ResolutionFixtureIdV1, string]> = [
      ["FX-ITEM-07-001-schema", "start-prompt-not-in-error"],
      ["FX-ITEM-07-001", "prompt-not-in-error"],
      ["FX-ITEM-07-002", "args-not-in-error"],
      ["FX-ITEM-07-003", "prompt-not-in-error"],
      ["FX-ITEM-07-001-explain", "prompt-not-in-error"],
    ];
    for (const [fixtureId, id] of secretRows) {
      const { actual } = await runNamed(fixtureId, id);
      if (fixtureId === "FX-ITEM-07-001") {
        const packed = actual as { result: { error?: unknown } };
        assertNoSecrets(packed.result.error);
      } else {
        const rejected = actual as { error?: unknown };
        assertNoSecrets(rejected.error ?? rejected);
      }
    }
  });

  it("no-snapshot-key", async () => {
    const resolve = await runNamed("FX-ITEM-07-001", "no-snapshot-key");
    const packed = resolve.actual as { result: { receipt: object } };
    assertNoSnapshotKeys(packed.result.receipt);
    const explain = await runNamed("FX-ITEM-07-001-explain", "explain-min");
    const explained = explain.actual as { explanation: object };
    assertNoSnapshotKeys(explained.explanation);
  });

  it("forbids directory scans in allowlist sources", () => {
    const needles = Object.freeze([
      "read" + "dir",
      "read" + "dirSync",
      "gl" + "ob",
      "**/*." + "json",
    ]);
    for (const url of SOURCE_URLS) {
      const text = readFileSync(url, "utf8");
      for (const needle of needles) {
        expect(text).not.toContain(needle);
      }
    }
  });
});
