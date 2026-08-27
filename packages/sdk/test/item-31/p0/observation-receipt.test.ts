import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiObservationReceiptCoreV1 } from "../../../src/ui-control/core/domain/observation-receipt.js";
import { validateUiActionReceiptViewV1 } from "../../../src/ui-control/core/domain/action-receipt-view.js";

type Expected = Readonly<{
  status: "ok" | "error";
  observationId?: string;
  targetId?: string;
  targetKind?: string;
  targetRevision?: number;
  capturedAt?: string;
  safeSummary?: string;
  redactionId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-31/observation-receipt.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/observation-receipt.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-refs",
  "missing-ref",
  "trusted-false",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

const LEGAL_SIGHT = Object.freeze({
  ref: Object.freeze({ kind: "ui-observation", id: "ui.obs.1", revision: 1 }),
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  targetKind: "browser",
  targetRevision: 1,
  capturedAt: "captured.1",
  safeSummary: "obs.1",
  untrusted: true,
  redactionReceiptRef: Object.freeze({ kind: "redaction-receipt", id: "redact.1", revision: 1 }),
});

const LEGAL_VIEW = Object.freeze({
  ref: Object.freeze({ kind: "ui-action-receipt", id: "ui.receipt.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt", id: "att.1", revision: 1 }),
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  state: "succeeded",
  safeSummary: "clicked",
  effectReceiptRef: Object.freeze({ kind: "effect-receipt", id: "fx.receipt.1", revision: 1 }),
  resultingObservationRef: Object.freeze({ kind: "ui-observation", id: "ui.obs.1", revision: 1 }),
});

describe("FX-ITEM-31-024 UI-control observation receipt core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiObservationReceiptCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.targetRef)).toBe(true);
    expect(Object.isFrozen(result.value.redactionReceiptRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "targetRef",
      "targetKind",
      "targetRevision",
      "capturedAt",
      "safeSummary",
      "untrusted",
      "redactionReceiptRef",
    ]);
    expect(result.value.ref).toEqual({
      kind: "ui-observation",
      id: row.expected.observationId,
      revision: 1,
    });
    expect(result.value.targetRef).toEqual({
      kind: "ui-target",
      id: row.expected.targetId,
      revision: 1,
    });
    expect(result.value.targetKind).toBe(row.expected.targetKind);
    expect(result.value.targetRevision).toBe(row.expected.targetRevision);
    expect(result.value.capturedAt).toBe(row.expected.capturedAt);
    expect(result.value.safeSummary).toBe(row.expected.safeSummary);
    expect(result.value.untrusted).toBe(true);
    expect(result.value.redactionReceiptRef).toEqual({
      kind: "redaction-receipt",
      id: row.expected.redactionId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "resourceRefs")).toBe(false);
  });

  it("VIEW eight-key envelope is independently illegal here", () => {
    expect(validateUiActionReceiptViewV1(LEGAL_VIEW).status).toBe("ok");
    expect(validateUiObservationReceiptCoreV1(LEGAL_VIEW)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionReceiptViewV1(LEGAL_SIGHT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiObservationReceiptCoreV1(LEGAL_SIGHT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ui.obs.1");
    expect(result.value.capturedAt).toBe("captured.1");
    expect(result.value.untrusted).toBe(true);
  });

  it("targetRevision=-0 is UI_ACTION_INVALID", () => {
    expect(
      validateUiObservationReceiptCoreV1({
        ...LEGAL_SIGHT,
        targetRevision: -0,
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source does not call VIEW/EFFECT/RECEIPT/OBSERVE", () => {
    expect(SOURCE).not.toContain("validateUiActionReceiptViewV1");
    expect(SOURCE).not.toContain("validateUiActionReceiptEffectV1");
    expect(SOURCE).not.toContain("validateUiActionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateUiObserveInputV1");
    expect(SOURCE).not.toContain("UI_SIGHT_INVALID");
    expect(SOURCE).not.toContain("UI_OBSERVATION_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
