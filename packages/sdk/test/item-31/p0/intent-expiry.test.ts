import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionIntentCoreV1 } from "../../../src/ui-control/core/domain/action-intent.js";
import { validateUiActionIntentExpiryV1 } from "../../../src/ui-control/core/domain/intent-expiry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  effectClass?: string;
  permissionId?: string;
  expiresAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/intent-expiry.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/intent-expiry.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-preview",
  "missing-expiry",
  "missing-ref",
  "wrong-kind",
  "extra-root",
  "empty-expiry",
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

const LEGAL_EXPIRE = Object.freeze({
  ...LEGAL_INTENT,
  expiresAt: "exp.1",
});

describe("FX-ITEM-31-021 UI-control action intent expiry", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionIntentExpiryV1(row.input);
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
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "effectClass",
      "permissionInputRef",
      "expiresAt",
    ]);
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
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
  });

  it("INTENT three-key envelope is independently illegal here", () => {
    expect(validateUiActionIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateUiActionIntentExpiryV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionIntentCoreV1(LEGAL_EXPIRE)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiActionIntentExpiryV1(LEGAL_EXPIRE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ui.intent.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("expiresAt with NUL is UI_ACTION_INVALID", () => {
    expect(
      validateUiActionIntentExpiryV1({
        ...LEGAL_EXPIRE,
        expiresAt: "exp\0.1",
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls INTENT and does not call RECEIPT/COMMIT or invent Date/expiry codes", () => {
    expect(SOURCE).toContain("validateUiActionIntentCoreV1");
    expect(SOURCE).not.toContain("validateUiActionReceiptCoreV1");
    expect(SOURCE).not.toContain("validateUiActionCommitInputV1");
    expect(SOURCE).not.toContain("validateUiActionPrepareInputV1");
    expect(SOURCE).not.toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("classifyUiActionEffectClassV1");
    expect(SOURCE).not.toContain("UI_EXPIRY_INVALID");
    expect(SOURCE).not.toContain("UI_INTENT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
