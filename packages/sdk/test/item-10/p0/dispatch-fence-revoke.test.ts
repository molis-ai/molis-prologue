import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { assertDispatchFenceActiveV1 } from "../../../src/agent/core/domain/dispatch-fence-intent.js";
import {
  compileInspectDispatchFenceInputV1,
  compileRevokeDispatchFenceInputV1,
  revokeDispatchFenceSnapshotV1,
} from "../../../src/agent/core/domain/dispatch-fence-revoke.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "compile-inspect" | "compile-revoke" | "revoke-snapshot";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/dispatch-fence-revoke.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/dispatch-fence-revoke.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-inspect",
  "inspect-extra-key",
  "legal-revoke-input",
  "revoke-active",
  "revoke-already-revoked",
]);

function expectedInspect(input: Record<string, unknown>) {
  return {
    schemaVersion: 1 as const,
    ref: input.ref,
  };
}

function expectedRevokeInput(input: Record<string, unknown>) {
  return {
    schemaVersion: 1 as const,
    ref: input.ref,
    idempotencyKey: input.idempotencyKey,
  };
}

function expectedRevokedSnapshot(input: Record<string, unknown>) {
  const snapshot = input.snapshot as Record<string, unknown>;
  return {
    schemaVersion: 1 as const,
    fenceVersion: "dispatch-fence-v1" as const,
    ref: snapshot.ref,
    effectRef: snapshot.effectRef,
    effectRevision: snapshot.effectRevision,
    inputHash: snapshot.inputHash,
    status: "revoked" as const,
  };
}

describe("WO-ITEM-10-003-A-C inspect/revoke Domain", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "compile-inspect") {
      const result = compileInspectDispatchFenceInputV1(row.input);
      if (row.expected.status === "error") {
        expect(result).toEqual({ status: "error", code: "FENCE_INPUT_INVALID" });
        return;
      }
      expect(result).toEqual({ status: "ok", value: expectedInspect(row.input) });
      return;
    }
    if (row.operation === "compile-revoke") {
      const result = compileRevokeDispatchFenceInputV1(row.input);
      if (row.expected.status === "error") {
        expect(result).toEqual({ status: "error", code: "FENCE_INPUT_INVALID" });
        return;
      }
      expect(result).toEqual({ status: "ok", value: expectedRevokeInput(row.input) });
      return;
    }
    const result = revokeDispatchFenceSnapshotV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedRevokedSnapshot(row.input),
    });
  });

  it("revoked snapshot makes A-A assert return FENCE_REVOKED", () => {
    const row = FIXTURE.cases.find((item) => item.id === "revoke-active");
    expect(row).toBeTruthy();
    if (!row) return;
    const revoked = revokeDispatchFenceSnapshotV1(row.input);
    expect(revoked.status).toBe("ok");
    if (revoked.status !== "ok") return;
    const snapshot = row.input.snapshot as Record<string, unknown>;
    expect(assertDispatchFenceActiveV1({
      schemaVersion: 1,
      snapshot: revoked.value,
      effectRef: snapshot.effectRef,
      effectRevision: snapshot.effectRevision,
      inputHash: snapshot.inputHash,
    })).toEqual({
      status: "error",
      code: "FENCE_REVOKED",
    });
  });

  it("revision 2 and ref mismatch stay invalid", () => {
    expect(compileInspectDispatchFenceInputV1({
      schemaVersion: 1,
      ref: { kind: "dispatch-fence", id: "fence-1", revision: 2 },
    })).toEqual({
      status: "error",
      code: "FENCE_INPUT_INVALID",
    });
    const row = FIXTURE.cases.find((item) => item.id === "revoke-active");
    expect(row).toBeTruthy();
    if (!row) return;
    expect(revokeDispatchFenceSnapshotV1({
      ...row.input,
      ref: { kind: "dispatch-fence", id: "fence-other", revision: 1 },
    })).toEqual({
      status: "error",
      code: "FENCE_MISMATCH",
    });
  });

  it("source stays off Host mint and identity tags", () => {
    expect(SOURCE).toContain("compileInspectDispatchFenceInputV1");
    expect(SOURCE).toContain("compileRevokeDispatchFenceInputV1");
    expect(SOURCE).toContain("revokeDispatchFenceSnapshotV1");
    expect(SOURCE).not.toContain("prologue-effect-identity-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("createTauriDispatchFencePort");
  });
});
