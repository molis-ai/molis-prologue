import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionReceiptViewV1 } from "../../../src/ui-control/core/domain/action-receipt-view.js";
import { validateUiActionReceiptEffectV1 } from "../../../src/ui-control/core/domain/action-receipt-effect.js";

type Expected = Readonly<{
  status: "ok" | "error";
  receiptId?: string;
  operationId?: string;
  attemptId?: string;
  targetId?: string;
  state?: string;
  safeSummary?: string;
  effectId?: string;
  observationId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-receipt-view.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-receipt-view.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-wait",
  "extra-fingerprint",
  "missing-observe",
  "missing-effect",
  "wrong-kind",
  "extra-root",
  "empty-summary",
] as const;

const LEGAL_EFFECT = Object.freeze({
  ref: Object.freeze({ kind: "ui-action-receipt", id: "ui.receipt.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt", id: "att.1", revision: 1 }),
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  state: "succeeded",
  safeSummary: "clicked",
  effectReceiptRef: Object.freeze({ kind: "effect-receipt", id: "fx.receipt.1", revision: 1 }),
});

const LEGAL_VIEW = Object.freeze({
  ...LEGAL_EFFECT,
  resultingObservationRef: Object.freeze({ kind: "ui-observation", id: "ui.obs.1", revision: 1 }),
});

describe("FX-ITEM-31-023 UI-control action receipt resultingObservationRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionReceiptViewV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.isFrozen(result.value.attemptRef)).toBe(true);
    expect(Object.isFrozen(result.value.targetRef)).toBe(true);
    expect(Object.isFrozen(result.value.effectReceiptRef)).toBe(true);
    expect(Object.isFrozen(result.value.resultingObservationRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "operationRef",
      "attemptRef",
      "targetRef",
      "state",
      "safeSummary",
      "effectReceiptRef",
      "resultingObservationRef",
    ]);
    expect(result.value.ref).toEqual({
      kind: "ui-action-receipt",
      id: row.expected.receiptId,
      revision: 1,
    });
    expect(result.value.operationRef).toEqual({
      kind: "operation",
      id: row.expected.operationId,
      revision: 1,
    });
    expect(result.value.attemptRef).toEqual({
      kind: "attempt",
      id: row.expected.attemptId,
      revision: 1,
    });
    expect(result.value.targetRef).toEqual({
      kind: "ui-target",
      id: row.expected.targetId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.safeSummary).toBe(row.expected.safeSummary);
    expect(result.value.effectReceiptRef).toEqual({
      kind: "effect-receipt",
      id: row.expected.effectId,
      revision: 1,
    });
    expect(result.value.resultingObservationRef).toEqual({
      kind: "ui-observation",
      id: row.expected.observationId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "wait")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bounds")).toBe(false);
  });

  it("EFFECT seven-key envelope is independently illegal here", () => {
    expect(validateUiActionReceiptEffectV1(LEGAL_EFFECT).status).toBe("ok");
    expect(validateUiActionReceiptViewV1(LEGAL_EFFECT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionReceiptEffectV1(LEGAL_VIEW)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiActionReceiptViewV1(LEGAL_VIEW);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.resultingObservationRef.id).toBe("ui.obs.1");
    expect(result.value.effectReceiptRef.id).toBe("fx.receipt.1");
  });

  it("resultingObservationRef.revision=-0 is UI_ACTION_INVALID", () => {
    expect(
      validateUiActionReceiptViewV1({
        ...LEGAL_VIEW,
        resultingObservationRef: { kind: "ui-observation", id: "ui.obs.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls EFFECT and does not call RECEIPT/COMMIT/PREPARE/ACTION/INTENT/EXPIRE", () => {
    expect(SOURCE).toContain("validateUiActionReceiptEffectV1");
    expect(SOURCE).not.toContain("validateUiActionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateUiActionCommitInputV1");
    expect(SOURCE).not.toContain("validateUiActionPrepareInputV1");
    expect(SOURCE).not.toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("validateUiActionIntentCoreV1");
    expect(SOURCE).not.toContain("validateUiActionIntentExpiryV1");
    expect(SOURCE).not.toContain("UI_VIEW_INVALID");
    expect(SOURCE).not.toContain("UI_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("UI_EFFECT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("artifact/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("plugin/domain");
  });
});
