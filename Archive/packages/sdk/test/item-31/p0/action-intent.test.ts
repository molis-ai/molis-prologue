import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionCommitInputV1 } from "../../../src/ui-control/core/domain/commit-input.js";
import { validateUiActionIntentCoreV1 } from "../../../src/ui-control/core/domain/action-intent.js";
import { validateUiActionReceiptCoreV1 } from "../../../src/ui-control/core/domain/action-receipt.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  effectClass?: string;
  permissionId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/action-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/action-intent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-preview",
  "missing-ref",
  "missing-class",
  "wrong-kind",
  "extra-root",
  "unknown-class",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "ui-action-intent", id: "ui.intent.1", revision: 1 }),
  effectClass: "safe_read",
  permissionInputRef: Object.freeze({
    kind: "permission-input",
    id: "perm.in.1",
    revision: 1,
  }),
});

const LEGAL_RECEIPT = Object.freeze({
  ref: Object.freeze({ kind: "ui-action-receipt", id: "ui.receipt.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt", id: "att.1", revision: 1 }),
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  state: "succeeded",
  safeSummary: "clicked",
});

const LEGAL_COMMIT = Object.freeze({
  intentRef: Object.freeze({ kind: "ui-action-intent", id: "ui.intent.1", revision: 1 }),
  grantRef: Object.freeze({ kind: "effect-grant", id: "grant.1", revision: 1 }),
  expectedTargetRevision: 1,
  idempotencyKey: "commit.1",
});

describe("FX-ITEM-31-020 UI-control action intent core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionIntentCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.permissionInputRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ref", "effectClass", "permissionInputRef"]);
    expect(result.value.ref).toEqual({
      kind: "ui-action-intent",
      id: row.expected.intentId,
      revision: 1,
    });
    expect(result.value.effectClass).toBe(row.expected.effectClass);
    expect(result.value.permissionInputRef).toEqual({
      kind: "permission-input",
      id: row.expected.permissionId,
      revision: 1,
    });
  });

  it("RECEIPT and COMMIT envelopes are independently illegal here", () => {
    expect(validateUiActionReceiptCoreV1(LEGAL_RECEIPT).status).toBe("ok");
    expect(validateUiActionCommitInputV1(LEGAL_COMMIT).status).toBe("ok");
    expect(validateUiActionIntentCoreV1(LEGAL_RECEIPT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionIntentCoreV1(LEGAL_COMMIT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionReceiptCoreV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiActionIntentCoreV1(LEGAL_INTENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ui.intent.1");
    expect(result.value.effectClass).toBe("safe_read");
  });

  it("ref.revision=-0 is UI_ACTION_INVALID", () => {
    expect(
      validateUiActionIntentCoreV1({
        ...LEGAL_INTENT,
        ref: { kind: "ui-action-intent", id: "ui.intent.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source does not call RECEIPT/COMMIT/PREPARE or invent classify/intent codes", () => {
    expect(SOURCE).not.toContain("validateUiActionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateUiActionCommitInputV1");
    expect(SOURCE).not.toContain("validateUiActionPrepareInputV1");
    expect(SOURCE).not.toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("classifyUiActionEffectClassV1");
    expect(SOURCE).not.toContain("UI_INTENT_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_GRANT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
