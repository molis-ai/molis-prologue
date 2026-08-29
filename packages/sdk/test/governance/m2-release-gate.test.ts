import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  M2_GATE_ROW_CATALOG,
  PINNED_NODE,
  assembleM2GateReceiptV1,
  buildM2GateReceiptV1,
  canonicalM2GateJson,
  computeM2GateState,
  createM2GateRowV1,
  inspectM2Redlines,
  judgeM2GateReceiptV1,
  parseRcCandidateLocatorV1,
  planM2ConsumerLaunchV1,
} from "../../../../scripts/verify-m2-gate.mjs";

const REVISION = "b210b4d87e3261fde3e849830560602cd520f80b";
const OTHER_REVISION = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const COMPOSITION = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const PACKAGE_INFO = readFileSync(new URL("../../src/package-info.ts", import.meta.url), "utf8");
const CREATE_RUNTIME = readFileSync(new URL("../../src/composition/create-runtime.ts", import.meta.url), "utf8");
const GATE_SOURCE = readFileSync(new URL("../../../../scripts/verify-m2-gate.mjs", import.meta.url), "utf8");

function commandPass() {
  return { result: "pass" as const, reasonCode: null };
}

function completePassRows() {
  const commandResults = Object.fromEntries(
    M2_GATE_ROW_CATALOG.filter((row) => row.argv !== null).map((row) => [row.id, commandPass()]),
  );
  return assembleM2GateReceiptV1(
    REVISION,
    { blocker: 0, p1: 0 },
    { facadeBound: true, deepImport: false, workspaceLink: false },
    commandResults,
  );
}

function cloneReceipt(receipt: ReturnType<typeof completePassRows>) {
  return JSON.parse(canonicalM2GateJson(receipt)) as ReturnType<typeof completePassRows>;
}

describe("WO-ITEM-24-015 M2 gate catalog", () => {
  it("freezes 18 closed rows in declaration order", () => {
    expect(M2_GATE_ROW_CATALOG.map((row) => row.id)).toEqual([
      "typecheck",
      "architecture",
      "write-owners",
      "docs",
      "composition",
      "model",
      "session",
      "function",
      "app-data",
      "installed-consumer",
      "facade-bound",
      "redline-deep-import",
      "redline-workspace-link",
      "review-blocker-p1",
      "rc-tarball",
      "clean-consumer",
      "host-tauri",
      "provider",
    ]);
    expect(M2_GATE_ROW_CATALOG.filter((row) => row.kind === "mandatory")).toHaveLength(16);
    expect(M2_GATE_ROW_CATALOG.filter((row) => row.kind === "optional").map((row) => row.id)).toEqual([
      "host-tauri",
      "provider",
    ]);
    for (const row of M2_GATE_ROW_CATALOG) {
      expect(row.contractId).toBe("CTR-ITEM-24-022");
      expect(row.command.includes("/Users/")).toBe(false);
      expect(row.command.includes("sk-")).toBe(false);
    }
  });

  it("inspects current M2 composition without redlines", () => {
    const redlines = inspectM2Redlines({
      compositionSource: COMPOSITION,
      packageInfoSource: PACKAGE_INFO,
      createRuntimeSource: CREATE_RUNTIME,
    });
    expect(redlines).toEqual({ facadeBound: true, deepImport: false, workspaceLink: false });
    expect(COMPOSITION).toContain("facadeBound: true");
    expect(COMPOSITION).not.toContain("agent/core/application");
    expect(PACKAGE_INFO).toContain("export async function createRuntime");
  });
});

describe("WO-ITEM-24-015 judge self-test", () => {
  it("accepts a complete current pass receipt", () => {
    const receipt = completePassRows();
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.revision).toBe(REVISION);
    expect(receipt.state).toBe("pass");
    expect(receipt.rows).toHaveLength(18);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(canonicalM2GateJson(receipt).includes("/Users/")).toBe(false);
    expect(canonicalM2GateJson(receipt).includes("sk-")).toBe(false);
    const judged = judgeM2GateReceiptV1(receipt);
    expect(judged).toEqual({ status: "ok", value: receipt });
    expect(receipt.rows.find((row) => row.id === "host-tauri")?.result).toBe("not_run");
    expect(receipt.rows.find((row) => row.id === "provider")?.result).toBe("not_run");
    expect(receipt.rows.find((row) => row.id === "clean-consumer")?.result).toBe("pass");
    expect(receipt.rows.find((row) => row.id === "review-blocker-p1")?.reasonCode).toBeNull();
  });

  it("returns not_run when mandatory consumer rows are unavailable", () => {
    const commandResults = Object.fromEntries(
      M2_GATE_ROW_CATALOG.filter((row) => row.argv !== null).map((row) => [
        row.id,
        row.id === "rc-tarball" || row.id === "clean-consumer"
          ? {
              result: "not_run" as const,
              reasonCode: row.id === "rc-tarball" ? "TOOLCHAIN_UNAVAILABLE" : "CONSUMER_PREREQUISITE",
            }
          : commandPass(),
      ]),
    );
    const receipt = assembleM2GateReceiptV1(
      REVISION,
      { blocker: 0, p1: 0 },
      { facadeBound: true, deepImport: false, workspaceLink: false },
      commandResults,
    );
    expect(receipt.state).toBe("not_run");
    expect(judgeM2GateReceiptV1(receipt)).toEqual({ status: "ok", value: receipt });
  });

  it("rejects a missing row mutant", () => {
    const receipt = completePassRows();
    const mutant = cloneReceipt(receipt);
    (mutant as { rows: unknown[] }).rows = mutant.rows.slice(1);
    (mutant as { state: string }).state = "pass";
    expect(judgeM2GateReceiptV1(mutant)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
  });

  it("rejects a failed-row mutant that still claims pass", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "composition" ? { ...row, result: "fail" as const, reasonCode: "FAILED" } : row,
    );
    const forged = {
      schemaVersion: 1 as const,
      revision: REVISION,
      state: "pass" as const,
      rows,
    };
    const mutant = {
      ...forged,
      receiptDigest: receipt.receiptDigest,
    };
    expect(computeM2GateState(rows)).toBe("fail");
    expect(judgeM2GateReceiptV1(mutant)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
    const honestFail = buildM2GateReceiptV1({ revision: REVISION, rows });
    expect(honestFail.state).toBe("fail");
    expect(judgeM2GateReceiptV1(honestFail)).toEqual({ status: "ok", value: honestFail });
  });

  it("rejects a stale mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "docs" ? { ...row, result: "pass" as const, reasonCode: "STALE" as const } : row,
    );
    const mutant = buildM2GateReceiptV1({ revision: REVISION, rows: rows as typeof receipt.rows });
    expect(judgeM2GateReceiptV1({ ...mutant, rows, state: "pass" })).toEqual({
      status: "error",
      code: "M2_GATE_RECEIPT_INVALID",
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
    expect(judgeM2GateReceiptV1(mutant)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
  });

  it("rejects a Mock-only Host pass mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "host-tauri" ? { ...row, result: "pass" as const, reasonCode: null } : row,
    );
    const mutant = buildM2GateReceiptV1({ revision: REVISION, rows });
    expect(mutant.state).toBe("pass");
    expect(judgeM2GateReceiptV1(mutant)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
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
      const honest = buildM2GateReceiptV1({ revision: REVISION, rows });
      expect(honest.state).toBe("fail");
      expect(judgeM2GateReceiptV1(honest)).toEqual({ status: "ok", value: honest });
      const forged = {
        schemaVersion: 1 as const,
        revision: REVISION,
        state: "pass" as const,
        rows,
        receiptDigest: receipt.receiptDigest,
      };
      expect(judgeM2GateReceiptV1(forged)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
    }
  });

  it("rejects extra keys, digest drift, and forbidden receipt content", () => {
    const receipt = completePassRows();
    expect(judgeM2GateReceiptV1({ ...receipt, extra: true })).toEqual({
      status: "error",
      code: "M2_GATE_RECEIPT_INVALID",
    });
    expect(judgeM2GateReceiptV1({ ...receipt, receiptDigest: `sha256:${"0".repeat(64)}` })).toEqual({
      status: "error",
      code: "M2_GATE_RECEIPT_INVALID",
    });
    expect(judgeM2GateReceiptV1(null)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
  });

  it("does not persist logs, secrets, or source hashes in the receipt", () => {
    const encoded = canonicalM2GateJson(completePassRows());
    expect(GATE_SOURCE).toContain("prologue-m2-gate-receipt-v1");
    expect(GATE_SOURCE).toContain("M2_GATE_RECEIPT_INVALID");
    expect(encoded.includes("sourceHash")).toBe(false);
    expect(encoded.includes("sk-")).toBe(false);
    expect(createM2GateRowV1(M2_GATE_ROW_CATALOG[0], "pass", REVISION, null).reasonCode).toBeNull();
  });

  it("rejects a Mock-only Provider pass mutant", () => {
    const receipt = completePassRows();
    const rows = receipt.rows.map((row) =>
      row.id === "provider" ? { ...row, result: "pass" as const, reasonCode: null } : row,
    );
    const mutant = buildM2GateReceiptV1({ revision: REVISION, rows });
    expect(judgeM2GateReceiptV1(mutant)).toEqual({ status: "error", code: "M2_GATE_RECEIPT_INVALID" });
  });

  it("detects inspect redline mutants in source text", () => {
    expect(
      inspectM2Redlines({
        compositionSource: "facadeBound: false",
        packageInfoSource: PACKAGE_INFO,
        createRuntimeSource: CREATE_RUNTIME,
      }).facadeBound,
    ).toBe(false);
    expect(
      inspectM2Redlines({
        compositionSource: `${COMPOSITION}\nfrom "../agent/core/application/persist-effect.js"`,
        packageInfoSource: PACKAGE_INFO,
        createRuntimeSource: CREATE_RUNTIME,
      }).deepImport,
    ).toBe(true);
    expect(
      inspectM2Redlines({
        compositionSource: COMPOSITION,
        packageInfoSource: `${PACKAGE_INFO}\nfile:../adeptify`,
        createRuntimeSource: CREATE_RUNTIME,
      }).workspaceLink,
    ).toBe(true);
  });
});

describe("WO-ITEM-24-015 consumer launch plan", () => {
  it("skips RC and consumer when the Node pin does not match", () => {
    const plan = planM2ConsumerLaunchV1({ nodeVersion: "25.9.0" });
    expect(plan).toEqual({
      rc: { action: "skip", reasonCode: "TOOLCHAIN_UNAVAILABLE" },
      consumer: { action: "skip", reasonCode: "CONSUMER_PREREQUISITE" },
    });
  });

  it("launches RC then clean-consumer with extra argv kept off the receipt", () => {
    const plan = planM2ConsumerLaunchV1({ nodeVersion: PINNED_NODE });
    expect(plan.rc.action).toBe("run");
    expect(plan.consumer.action).toBe("run");
    if (plan.rc.action !== "run" || plan.consumer.action !== "run") throw new Error("expected run");
    expect(plan.rc.catalogCommand).toBe("node scripts/build-sdk-rc.mjs");
    expect(plan.consumer.catalogCommand).toBe("node scripts/test-clean-consumer.mjs");
    expect(plan.rc.extraFlags).toEqual(["--scratch", "--build-id"]);
    expect(plan.consumer.extraFlags).toEqual([
      "--candidate-root",
      "--candidate-build-id",
      "--candidate-locator-ref",
    ]);
    expect(GATE_SOURCE).toContain("scripts/test-clean-consumer.mjs");
    expect(GATE_SOURCE).toContain("--candidate-root");
    expect(GATE_SOURCE).toContain("--scratch");
    expect(GATE_SOURCE.includes("rc?.result === \"pass\" ? fail()")).toBe(false);
    const locator = parseRcCandidateLocatorV1(
      `{"buildId":"obs-m2","rcCandidateLocatorRef":"sha256:${"a".repeat(64)}","status":"verified"}\n`,
    );
    expect(locator).toBe(`sha256:${"a".repeat(64)}`);
    expect(parseRcCandidateLocatorV1("not-json")).toBeNull();
  });
});
