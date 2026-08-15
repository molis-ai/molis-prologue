import { describe, expect, it } from "vitest";

import { resolveStartInputV1 } from "../../src/agent/application/resolve-start-input.js";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { buildScriptedResolveStartHarnessV1 } from "../../src/testing/agent-input-builder.js";
import {
  loadResolutionFixtureV1,
  materializeResolutionCaseV1,
  runResolutionCaseV1,
} from "../../src/testing/resolution-fixtures.js";

const FIXTURE_URL = new URL("../fixtures/item-07/start-resolution.v1.json", import.meta.url);
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function prefixedHash(prefix: string, bytes: Uint8Array, branded: true): `sha256:${string}`;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: false): string;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: boolean): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return branded ? sha256Digest(combined) : sha256Hex(combined);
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

function expectedReceiptFingerprint(receipt: {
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
    sessionRef: receipt.sessionRef,
    state: "committed",
    executor: receipt.executor,
    skillRefs: receipt.skillRefs,
    toolRefs: receipt.toolRefs,
    mcpServerRefs: receipt.mcpServerRefs,
    contextMountRefs: receipt.contextMountRefs,
    mode: receipt.mode,
    inputFingerprint: receipt.inputFingerprint,
  };
  if (receipt.budget !== undefined) facts.budget = receipt.budget;
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: facts,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("receipt fingerprint encode");
  return prefixedHash("prologue-agent-resolution-receipt-v1\0", encoded.bytes, true);
}

function loadStartFixture() {
  const loaded = loadResolutionFixtureV1({ fixtureId: "FX-ITEM-07-001", url: FIXTURE_URL });
  expect(loaded.status).toBe("loaded");
  if (loaded.status !== "loaded") throw new Error("load");
  return loaded.fixture;
}

function materializeRow(row: unknown, store?: object) {
  const fixture = loadStartFixture();
  const request: Record<string, unknown> = {
    fixtureId: "FX-ITEM-07-001",
    loaded: fixture,
    row,
  };
  if (store !== undefined) request.store = store;
  const materialized = materializeResolutionCaseV1(request);
  expect(materialized.status).toBe("ready");
  if (materialized.status !== "ready") throw new Error("materialize");
  return materialized;
}

type Packed = {
  result: {
    status: string;
    receipt: {
      ref: { id: string };
      executor: unknown;
      skillRefs: unknown[];
      toolRefs: unknown[];
      mcpServerRefs: unknown[];
      contextMountRefs: unknown[];
      mode: string;
      inputFingerprint: `sha256:${string}`;
      receiptFingerprint: `sha256:${string}`;
      sessionRef: unknown;
      budget?: unknown;
    };
  };
  observers: { freezeCalls: Record<string, number> };
};

function assertCommittedParity(left: Packed, right: Packed): void {
  expect(left.result.status).toBe("committed");
  expect(right.result.status).toBe("committed");
  expect(JSON.stringify(left.result.receipt.executor)).toBe(JSON.stringify(right.result.receipt.executor));
  expect(JSON.stringify(left.result.receipt.skillRefs)).toBe(JSON.stringify(right.result.receipt.skillRefs));
  expect(JSON.stringify(left.result.receipt.toolRefs)).toBe(JSON.stringify(right.result.receipt.toolRefs));
  expect(JSON.stringify(left.result.receipt.mcpServerRefs)).toBe(JSON.stringify(right.result.receipt.mcpServerRefs));
  expect(JSON.stringify(left.result.receipt.contextMountRefs)).toBe(JSON.stringify(right.result.receipt.contextMountRefs));
  expect(left.result.receipt.mode).toBe(right.result.receipt.mode);
  expect(left.result.receipt.inputFingerprint).toBe(right.result.receipt.inputFingerprint);
  expect(left.result.receipt.receiptFingerprint).toBe(right.result.receipt.receiptFingerprint);
  expect(left.result.receipt.ref.id).toBe(right.result.receipt.ref.id);
  expect(left.result.receipt).not.toBe(right.result.receipt);
  expect(left.result.receipt.skillRefs).not.toBe(right.result.receipt.skillRefs);
  expect(left.result.receipt.receiptFingerprint).toBe(expectedReceiptFingerprint(left.result.receipt));
  expect(left.result.receipt.ref.id).toBe(expectedRowId("start-res-a"));
}

describe("WO-ITEM-07-008 mock parity", () => {
  it("twin-min-default uses two independent harnesses with byte-equivalent receipts", async () => {
    const fixture = loadStartFixture();
    const row = fixture.cases.find((item) => item.id === "min-default");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const catalog = materializeRow(row);
    const catalogActual = await runResolutionCaseV1(catalog) as Packed;
    const twin = materializeRow(row);
    const twinActual = await runResolutionCaseV1(twin) as Packed;
    assertCommittedParity(catalogActual, twinActual);
    expect(catalog.productionArgs).not.toBe(twin.productionArgs);
    if (catalog.productionArgs.kind === "resolve-start" && twin.productionArgs.kind === "resolve-start") {
      expect(catalog.productionArgs.envelope).not.toBe(twin.productionArgs.envelope);
      expect(catalog.productionArgs.observers).not.toBe(twin.productionArgs.observers);
    }
  });

  it("twin-min-default rebuilt through the harness builder matches catalog", async () => {
    const fixture = loadStartFixture();
    const row = fixture.cases.find((item) => item.id === "min-default");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const catalog = materializeRow(row);
    const catalogActual = await runResolutionCaseV1(catalog) as unknown as Packed;
    const rebuilt = buildScriptedResolveStartHarnessV1({
      schemaVersion: 1,
      startInput: {
        schemaVersion: 1,
        sessionRef: SESSION_REF,
        idempotencyKey: "start-res-a",
        prompt: { kind: "text", text: "ok" },
      },
      runtime: { schemaVersion: 1, owner: OWNER },
      layers: { runtime: { schemaVersion: 1 }, host: { schemaVersion: 1 } },
    });
    expect(rebuilt.status).toBe("ready");
    if (rebuilt.status !== "ready") return;
    const twinResult = await resolveStartInputV1(rebuilt.value.envelope);
    const twinActual = { result: twinResult, observers: rebuilt.value.observers } as unknown as Packed;
    assertCommittedParity(catalogActual, twinActual);
  });

  it("replay-same on a shared store keeps ref.id and freeze delta 0", async () => {
    const fixture = loadStartFixture();
    const firstRow = fixture.cases.find((item) => item.id === "min-default");
    const replayRow = fixture.cases.find((item) => item.id === "replay-same");
    expect(firstRow).toBeDefined();
    expect(replayRow).toBeDefined();
    if (firstRow === undefined || replayRow === undefined) return;
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const first = await runResolutionCaseV1(materializeRow(firstRow, store)) as Packed;
    expect(first.result.status).toBe("committed");
    const firstFreeze = { ...first.observers.freezeCalls };
    const replay = await runResolutionCaseV1(materializeRow(replayRow, store)) as Packed;
    expect(replay.result.status).toBe("committed");
    expect(replay.result.receipt.ref.id).toBe(first.result.receipt.ref.id);
    expect(replay.result.receipt.receiptFingerprint).toBe(first.result.receipt.receiptFingerprint);
    expect(replay.result.receipt.ref.id).toBe(expectedRowId("start-res-a"));
    expect(Object.values(replay.observers.freezeCalls).reduce((sum, value) => sum + value, 0)).toBe(0);
    expect(Object.values(firstFreeze).reduce((sum, value) => sum + value, 0)).toBe(0);
    expect(replay.result.receipt).not.toBe(first.result.receipt);
  });
});
