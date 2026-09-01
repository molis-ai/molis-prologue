import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  M3_GATE_ROW_CATALOG,
  assembleM3GateReceiptV1,
  buildM3GateReceiptV1,
  canonicalM3GateJson,
  computeM3GateState,
  createM3GateRowV1,
  inspectM3Redlines,
  judgeM3GateReceiptV1,
} from "../../../../scripts/verify-m3-gate.mjs";

const REVISION = "6f1c1ce7aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_REVISION = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-24/m3-release-gate.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-24-018"; cases: readonly { id: string }[] };
const INSPECT_FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-24/m3-inspect-runtime-core.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-24-019"; cases: readonly { id: string }[] };
const COMPOSITION = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const M3_RUNTIME = readFileSync(new URL("../../src/composition/m3-runtime.ts", import.meta.url), "utf8");
const PACKAGE_INFO = readFileSync(new URL("../../src/package-info.ts", import.meta.url), "utf8");
const GATE_SOURCE = readFileSync(new URL("../../../../scripts/verify-m3-gate.mjs", import.meta.url), "utf8");

function commandPass() {
  return { result: "pass" as const, reasonCode: null };
}

function completePassRows() {
  const commandResults = Object.fromEntries(
    M3_GATE_ROW_CATALOG.filter((row) => row.argv !== null).map((row) => [row.id, commandPass()]),
  );
  return assembleM3GateReceiptV1(
    REVISION,
    { blocker: 0, p1: 0 },
    { facadeBound: true, deepImport: false, workspaceLink: false },
    commandResults,
  );
}

function cloneReceipt(receipt: ReturnType<typeof completePassRows>) {
  return JSON.parse(canonicalM3GateJson(receipt)) as ReturnType<typeof completePassRows>;
}

describe("WO-ITEM-24-016 M3 gate catalog", () => {
  it("freezes 21 closed rows in declaration order", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-24-018");
    expect(INSPECT_FIXTURE.fixtureId).toBe("FX-ITEM-24-019");
    expect(INSPECT_FIXTURE.cases.map((row) => row.id)).toEqual([
      "live-redlines",
      "start-source-required",
      "workspace-link-protocol",
    ]);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-pass",
      "missing-row",
      "failed-row",
      "stale-row",
      "wrong-revision",
      "mock-as-host",
      "deep-import",
      "workspace-link",
      "facade-unbound",
      "toolchain-not-run",
    ]);
    expect(M3_GATE_ROW_CATALOG.map((row) => row.id)).toEqual([
      "typecheck",
      "architecture",
      "write-owners",
      "docs",
      "composition",
      "loop",
      "start-source",
      "policy",
      "tool",
      "effect-chain",
      "root",
      "checkpoint",
      "invoke-skill",
      "facade-bound",
      "redline-deep-import",
      "redline-workspace-link",
      "review-blocker-p1",
      "rc-tarball",
      "clean-consumer",
      "host-tauri",
      "provider",
    ]);
    expect(M3_GATE_ROW_CATALOG.filter((row) => row.kind === "mandatory")).toHaveLength(19);
    expect(M3_GATE_ROW_CATALOG.filter((row) => row.kind === "optional").map((row) => row.id)).toEqual([
      "host-tauri",
      "provider",
    ]);
    for (const row of M3_GATE_ROW_CATALOG) {
      expect(row.contractId).toBe("CTR-ITEM-24-023");
      expect(row.command.includes("/Users/")).toBe(false);
      expect(row.command.includes("sk-")).toBe(false);
    }
    expect(GATE_SOURCE).toContain("prologue-m3-gate-receipt-v1");
    expect(GATE_SOURCE).not.toContain("buildM2GateReceiptV1");
    expect(GATE_SOURCE).not.toContain("M2_GATE_ROW_CATALOG");
  });

  it("inspects current M3 composition without redlines", () => {
    const redlines = inspectM3Redlines({
      compositionSource: COMPOSITION,
      m3RuntimeSource: M3_RUNTIME,
      packageInfoSource: PACKAGE_INFO,
    });
    expect(redlines).toEqual({ facadeBound: true, deepImport: false, workspaceLink: false });
    expect(COMPOSITION).toContain("createM3RuntimeAttachmentV1");
    expect(M3_RUNTIME).not.toContain("agent/core/index");
  });
});

describe("WO-ITEM-24-017 OBS-M3 inspect leftover-pin", () => {
  it("requires startSource and treats Profile colon as not file protocol", () => {
    expect(INSPECT_FIXTURE.fixtureId).toBe("FX-ITEM-24-019");
    const redlines = inspectM3Redlines({
      compositionSource: COMPOSITION,
      m3RuntimeSource: M3_RUNTIME,
      packageInfoSource: PACKAGE_INFO,
    });
    expect(redlines).toEqual({ facadeBound: true, deepImport: false, workspaceLink: false });
    expect(M3_RUNTIME).toContain("createM3StartSourceV1");
    expect(M3_RUNTIME).not.toContain("activateAgentTurnV1");
    expect(GATE_SOURCE).toContain("(?:^|[^A-Za-z])(?:file|workspace):");
    expect(GATE_SOURCE).not.toContain('joined.includes("file:")');
    expect(inspectM3Redlines({
      compositionSource: "permissionProfile:",
      m3RuntimeSource: "createM3StartSourceV1",
      packageInfoSource: "",
    }).workspaceLink).toBe(false);
    expect(inspectM3Redlines({
      compositionSource: COMPOSITION,
      m3RuntimeSource: `${M3_RUNTIME}\nfile:./vendor/pkg`,
      packageInfoSource: PACKAGE_INFO,
    }).workspaceLink).toBe(true);
    expect(inspectM3Redlines({
      compositionSource: COMPOSITION,
      m3RuntimeSource: `${M3_RUNTIME}\nworkspace:*`,
      packageInfoSource: PACKAGE_INFO,
    }).workspaceLink).toBe(true);
    expect(inspectM3Redlines({
      compositionSource: COMPOSITION,
      m3RuntimeSource: M3_RUNTIME.replaceAll("createM3StartSourceV1", "createM3AgentLoopSourceV1"),
      packageInfoSource: PACKAGE_INFO,
    }).facadeBound).toBe(false);
  });
});

describe("WO-ITEM-24-016 judge self-test", () => {
  it("accepts a complete current pass receipt", () => {
    const receipt = completePassRows();
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.revision).toBe(REVISION);
    expect(receipt.state).toBe("pass");
    expect(receipt.rows).toHaveLength(21);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(canonicalM3GateJson(receipt).includes("/Users/")).toBe(false);
    expect(judgeM3GateReceiptV1(receipt)).toEqual({ status: "ok", value: receipt });
    expect(receipt.rows.find((row) => row.id === "host-tauri")?.result).toBe("not_run");
    expect(receipt.rows.find((row) => row.id === "provider")?.result).toBe("not_run");
  });

  it("returns not_run when mandatory consumer rows are unavailable", () => {
    const commandResults = Object.fromEntries(
      M3_GATE_ROW_CATALOG.filter((row) => row.argv !== null).map((row) => [
        row.id,
        row.id === "rc-tarball" || row.id === "clean-consumer"
          ? {
              result: "not_run" as const,
              reasonCode: row.id === "rc-tarball" ? "TOOLCHAIN_UNAVAILABLE" : "CONSUMER_PREREQUISITE",
            }
          : commandPass(),
      ]),
    );
    const receipt = assembleM3GateReceiptV1(
      REVISION,
      { blocker: 0, p1: 0 },
      { facadeBound: true, deepImport: false, workspaceLink: false },
      commandResults,
    );
    expect(receipt.state).toBe("not_run");
    expect(judgeM3GateReceiptV1(receipt)).toEqual({ status: "ok", value: receipt });
  });

  it("rejects a missing row mutant", () => {
    const receipt = completePassRows();
    const mutant = cloneReceipt(receipt);
    (mutant as { rows: unknown[] }).rows = mutant.rows.slice(1);
    (mutant as { state: string }).state = "pass";
    expect(judgeM3GateReceiptV1(mutant)).toEqual({ status: "error", code: "M3_GATE_RECEIPT_INVALID" });
  });

  it("rejects a failed-row mutant that still claims pass", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "composition" ? { ...row, result: "fail" as const, reasonCode: "FAILED" } : row,
    );
    const mutant = {
      schemaVersion: 1 as const,
      revision: REVISION,
      state: "pass" as const,
      rows,
      receiptDigest: receipt.receiptDigest,
    };
    expect(computeM3GateState(rows)).toBe("fail");
    expect(judgeM3GateReceiptV1(mutant)).toEqual({ status: "error", code: "M3_GATE_RECEIPT_INVALID" });
    const honestFail = buildM3GateReceiptV1({ revision: REVISION, rows });
    expect(honestFail.state).toBe("fail");
    expect(judgeM3GateReceiptV1(honestFail)).toEqual({ status: "ok", value: honestFail });
  });

  it("rejects a stale mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "docs" ? { ...row, result: "pass" as const, reasonCode: "STALE" as const } : row,
    );
    expect(judgeM3GateReceiptV1({ ...buildM3GateReceiptV1({ revision: REVISION, rows: rows as typeof receipt.rows }), rows, state: "pass" })).toEqual({
      status: "error",
      code: "M3_GATE_RECEIPT_INVALID",
    });
  });

  it("rejects a wrong-revision mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "typecheck" ? { ...row, revision: OTHER_REVISION } : row,
    );
    const mutant = {
      schemaVersion: 1 as const,
      revision: REVISION,
      state: "pass" as const,
      rows,
      receiptDigest: receipt.receiptDigest,
    };
    expect(judgeM3GateReceiptV1(mutant)).toEqual({ status: "error", code: "M3_GATE_RECEIPT_INVALID" });
  });

  it("rejects a Mock-only Host pass mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "host-tauri" ? { ...row, result: "pass" as const, reasonCode: null } : row,
    );
    const mutant = buildM3GateReceiptV1({ revision: REVISION, rows });
    expect(judgeM3GateReceiptV1(mutant)).toEqual({ status: "error", code: "M3_GATE_RECEIPT_INVALID" });
  });

  it("rejects deep-import, workspace-link, and facade-unbound mutants", () => {
    const receipt = completePassRows();
    const cases = [
      { id: "redline-deep-import", reasonCode: "DEEP_IMPORT" as const },
      { id: "redline-workspace-link", reasonCode: "WORKSPACE_LINK" as const },
      { id: "facade-bound", reasonCode: "FACADE_UNBOUND" as const },
    ];
    for (const current of cases) {
      const rows = receipt.rows.map((row) =>
        row.id === current.id ? { ...row, result: "fail" as const, reasonCode: current.reasonCode } : row,
      );
      const honest = buildM3GateReceiptV1({ revision: REVISION, rows });
      expect(honest.state).toBe("fail");
      expect(judgeM3GateReceiptV1(honest)).toEqual({ status: "ok", value: honest });
      const forged = {
        schemaVersion: 1 as const,
        revision: REVISION,
        state: "pass" as const,
        rows,
        receiptDigest: receipt.receiptDigest,
      };
      expect(judgeM3GateReceiptV1(forged)).toEqual({ status: "error", code: "M3_GATE_RECEIPT_INVALID" });
    }
  });

  it("does not persist logs, secrets, or source hashes", () => {
    const encoded = canonicalM3GateJson(completePassRows());
    expect(encoded.includes("sourceHash")).toBe(false);
    expect(encoded.includes("sk-")).toBe(false);
    expect(createM3GateRowV1(M3_GATE_ROW_CATALOG[0]!, "pass", REVISION, null).reasonCode).toBeNull();
  });
});
