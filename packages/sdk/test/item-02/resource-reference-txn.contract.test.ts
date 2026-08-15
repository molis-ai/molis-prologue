import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createResourceReferenceMemoryTxn,
  type ResourceReferenceTxnPort,
} from "../../src/storage/resource-reference-txn.js";

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  input: Readonly<Record<string, unknown>>;
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/resource-reference-txn-v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "fixture-owner" });
const SESSION = Object.freeze({ kind: "session" as const, id: "session-main", revision: 1 });
const REF = Object.freeze({ kind: "result-resource" as const, id: "resource-one", revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-one", revision: 1 });
const MANIFEST =
  "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332" as const;
const USE_GUARD =
  "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb" as const;
const BATCH =
  "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869" as const;
const FINGERPRINT =
  "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;

const REQUIRED_IDS = Object.freeze([
  "head-put-ok",
  "fence-one-ref",
  "fence-missing-head",
  "fence-expired",
  "fence-gate-closed",
  "purge-while-open",
  "purge-when-none",
  "close-then-purge",
  "idempotent-replay",
  "aggregate-cas-conflict",
  "invalid-extra-key",
]);

function clock(wallTimeMs = 1000) {
  return Object.freeze({
    wallTimeMs,
    monotonicMs: 1000,
    clockFingerprint: "clock-main",
  });
}

function binding() {
  return Object.freeze({
    ref: REF,
    sessionRef: SESSION,
    kind: "binary",
    mediaType: "application/octet-stream",
    byteLength: 1,
    contentDigest: MANIFEST,
    manifestDigest: MANIFEST,
    useGuardDigest: USE_GUARD,
  });
}

function aggregate(expectedRevision = 0) {
  return {
    id: "operation-one",
    expectedRevision,
    codecId: "prologue.operation.aggregate",
    codecVersion: 1,
    value: new TextEncoder().encode("aggregate-v1"),
  };
}

function headInput(overrides: Record<string, unknown> = {}) {
  return {
    ref: REF,
    sessionRef: SESSION,
    retention: { kind: "session" },
    manifestDigest: MANIFEST,
    expectedRevision: 0,
    idempotencyKey: "head-1",
    inputFingerprint: FINGERPRINT,
    acceptedClock: clock(),
    ...overrides,
  };
}

function fenceInput(overrides: Record<string, unknown> = {}) {
  return {
    aggregate: aggregate(0),
    attemptRef: ATTEMPT,
    sessionRef: SESSION,
    purpose: "model-input",
    bindings: [binding()],
    batchGuardDigest: BATCH,
    idempotencyKey: "fence-1",
    inputFingerprint: FINGERPRINT,
    acceptedClock: clock(),
    ...overrides,
  };
}

async function plantHead(
  port: ResourceReferenceTxnPort,
  retention: unknown = { kind: "session" },
): Promise<void> {
  const result = await port.putPublishedHead(headInput({
    retention,
    idempotencyKey: "head-plant",
    inputFingerprint: FINGERPRINT,
  }));
  expect(result.status).toBe("ok");
}

async function runCase(row: FixtureCase): Promise<void> {
  const port = createResourceReferenceMemoryTxn({ owner: OWNER });
  const input = row.input;
  if (row.operation === "put-head") {
    const payload = headInput({
      expectedRevision: input.expectedRevision,
      ...(input.extra === true ? { unexpected: true } : {}),
    });
    const result = await port.putPublishedHead(payload);
    if (row.expected.status === "ok") {
      expect(result).toMatchObject({ status: "ok", revision: row.expected.revision });
    } else {
      expect(result.status).toBe("error");
      if (result.status === "error") expect(result.error.code).toBe(row.expected.code);
    }
    return;
  }
  if (row.operation === "fence") {
    if (input.plantHead === true) {
      await plantHead(port, input.retention ?? { kind: "session" });
    }
    const result = await port.commitDispatchedWithUse(fenceInput({
      acceptedClock: clock(typeof input.clockWall === "number" ? input.clockWall : 1000),
      aggregate: aggregate(typeof input.aggregateExpected === "number" ? input.aggregateExpected : 0),
    }));
    if (row.expected.status === "ok") {
      expect(result.status).toBe("ok");
      if (result.status === "ok") expect(result.opened).toBe(row.expected.opened);
      const inspect = await port.inspectOpen({ ref: REF });
      expect(inspect).toMatchObject({ status: "ok", state: row.expected.inspect });
    } else {
      expect(result.status).toBe("error");
      if (result.status === "error") expect(result.error.code).toBe(row.expected.code);
      if (row.id === "aggregate-cas-conflict") {
        const inspect = await port.inspectOpen({ ref: REF });
        expect(inspect).toMatchObject({ status: "ok", state: "none" });
        const retry = await port.commitDispatchedWithUse(fenceInput());
        expect(retry.status).toBe("ok");
      }
    }
    return;
  }
  if (row.operation === "fence-after-purge") {
    await plantHead(port);
    const purge = await port.preparePublishedPurge({
      ref: REF,
      idempotencyKey: "purge-first",
      inputFingerprint: FINGERPRINT,
      acceptedClock: clock(),
    });
    expect(purge.status).toBe("ok");
    const result = await port.commitDispatchedWithUse(fenceInput());
    expect(result.status).toBe("error");
    if (result.status === "error") expect(result.error.code).toBe(row.expected.code);
    return;
  }
  if (row.operation === "purge-after-fence") {
    await plantHead(port);
    const fenced = await port.commitDispatchedWithUse(fenceInput());
    expect(fenced.status).toBe("ok");
    const purge = await port.preparePublishedPurge({
      ref: REF,
      idempotencyKey: "purge-open",
      inputFingerprint: FINGERPRINT,
      acceptedClock: clock(),
    });
    expect(purge.status).toBe("error");
    if (purge.status === "error") expect(purge.error.code).toBe(row.expected.code);
    return;
  }
  if (row.operation === "purge") {
    const purge = await port.preparePublishedPurge({
      ref: REF,
      idempotencyKey: "purge-none",
      inputFingerprint: FINGERPRINT,
      acceptedClock: clock(),
    });
    expect(purge).toMatchObject({ status: "ok", gate: "closed" });
    return;
  }
  if (row.operation === "close-then-purge") {
    await plantHead(port);
    expect((await port.commitDispatchedWithUse(fenceInput())).status).toBe("ok");
    const closed = await port.closeAttemptUses({
      attemptRef: ATTEMPT,
      idempotencyKey: "close-1",
      inputFingerprint: FINGERPRINT,
      acceptedClock: clock(),
    });
    expect(closed.status).toBe("ok");
    const inspect = await port.inspectOpen({ ref: REF });
    expect(inspect).toMatchObject({ status: "ok", state: "none" });
    const purge = await port.preparePublishedPurge({
      ref: REF,
      idempotencyKey: "purge-after-close",
      inputFingerprint: FINGERPRINT,
      acceptedClock: clock(),
    });
    expect(purge).toMatchObject({ status: "ok", gate: "closed" });
    return;
  }
  if (row.operation === "fence-replay") {
    await plantHead(port);
    const first = await port.commitDispatchedWithUse(fenceInput());
    const second = await port.commitDispatchedWithUse(fenceInput());
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(second.opened).toBe(first.opened);
    }
    return;
  }
  throw new Error(`unknown operation ${row.operation}`);
}

describe("WO-ITEM-02-013 resource-reference txn", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-02-014");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("drives every fixture row through the production Memory port", async () => {
    for (const row of FIXTURE.cases) {
      await runCase(row);
    }
  });
});
