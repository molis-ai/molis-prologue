import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionV1 } from "../../../src/ui-control/core/domain/action.js";
import { validateUiActionPrepareInputV1 } from "../../../src/ui-control/core/domain/prepare-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  targetId?: string;
  observationId?: string;
  actionKind?: "pointer" | "key" | "text" | "navigate";
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-31-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/prepare-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/prepare-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-bounds",
  "extra-abort",
  "missing-target",
  "missing-key",
  "wait-action",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_ACTION = Object.freeze({
  action: Object.freeze({ kind: "navigate", url: "https://example.invalid/page" }),
});

const LEGAL_PREPARE = Object.freeze({
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  observationRef: Object.freeze({ kind: "ui-observation", id: "ui.obs.1", revision: 1 }),
  action: Object.freeze({ kind: "navigate", url: "https://example.invalid/page" }),
  idempotencyKey: "prep.1",
});

describe("FX-ITEM-31-017 UI-control prepare envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionPrepareInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.targetRef)).toBe(true);
    expect(Object.isFrozen(result.value.observationRef)).toBe(true);
    expect(Object.isFrozen(result.value.action)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "targetRef",
      "observationRef",
      "action",
      "idempotencyKey",
    ]);
    expect(result.value.targetRef).toEqual({
      kind: "ui-target",
      id: row.expected.targetId,
      revision: 1,
    });
    expect(result.value.observationRef).toEqual({
      kind: "ui-observation",
      id: row.expected.observationId,
      revision: 1,
    });
    expect(result.value.action.kind).toBe(row.expected.actionKind);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
  });

  it("ACTION one-key envelope is independently illegal here", () => {
    expect(validateUiActionV1(LEGAL_ACTION).status).toBe("ok");
    expect(validateUiActionPrepareInputV1(LEGAL_ACTION)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionV1(LEGAL_PREPARE)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiActionPrepareInputV1(LEGAL_PREPARE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.action.kind).toBe("navigate");
  });

  it("targetRef.revision=-0 is UI_ACTION_INVALID", () => {
    expect(
      validateUiActionPrepareInputV1({
        ...LEGAL_PREPARE,
        targetRef: { kind: "ui-target", id: "ui.target.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source calls ACTION and does not call OBSERVE or invent prepare codes", () => {
    expect(SOURCE).toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("validateUiObserveInputV1");
    expect(SOURCE).not.toContain("UI_PREPARE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("artifact/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
