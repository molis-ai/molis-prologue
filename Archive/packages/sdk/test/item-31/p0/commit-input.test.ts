import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateUiActionCommitInputV1 } from "../../../src/ui-control/core/domain/commit-input.js";
import { validateUiActionPrepareInputV1 } from "../../../src/ui-control/core/domain/prepare-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  grantId?: string;
  expectedTargetRevision?: number;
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
  fixtureId: "FX-ITEM-31-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/commit-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/ui-control/core/domain/commit-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-abort",
  "extra-action",
  "missing-intent",
  "missing-key",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_COMMIT = Object.freeze({
  intentRef: Object.freeze({
    kind: "ui-action-intent",
    id: "ui.intent.1",
    revision: 1,
  }),
  grantRef: Object.freeze({
    kind: "effect-grant",
    id: "grant.1",
    revision: 1,
  }),
  expectedTargetRevision: 1,
  idempotencyKey: "commit.1",
});

const LEGAL_PREPARE = Object.freeze({
  targetRef: Object.freeze({ kind: "ui-target", id: "ui.target.1", revision: 1 }),
  observationRef: Object.freeze({ kind: "ui-observation", id: "ui.obs.1", revision: 1 }),
  action: Object.freeze({ kind: "navigate", url: "https://example.invalid/page" }),
  idempotencyKey: "prep.1",
});

describe("FX-ITEM-31-018 UI-control commit envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-31-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateUiActionCommitInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.intentRef)).toBe(true);
    expect(Object.isFrozen(result.value.grantRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "intentRef",
      "grantRef",
      "expectedTargetRevision",
      "idempotencyKey",
    ]);
    expect(result.value.intentRef).toEqual({
      kind: "ui-action-intent",
      id: row.expected.intentId,
      revision: 1,
    });
    expect(result.value.grantRef).toEqual({
      kind: "effect-grant",
      id: row.expected.grantId,
      revision: 1,
    });
    expect(result.value.expectedTargetRevision).toBe(row.expected.expectedTargetRevision);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
  });

  it("PREPARE four-key envelope is independently illegal here", () => {
    expect(validateUiActionPrepareInputV1(LEGAL_PREPARE).status).toBe("ok");
    expect(validateUiActionCommitInputV1(LEGAL_PREPARE)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    expect(validateUiActionPrepareInputV1(LEGAL_COMMIT)).toEqual({
      status: "error",
      code: "UI_ACTION_INVALID",
    });
    const result = validateUiActionCommitInputV1(LEGAL_COMMIT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.intentRef.id).toBe("ui.intent.1");
    expect(result.value.grantRef.id).toBe("grant.1");
  });

  it("expectedTargetRevision=-0 and intentRef.revision=-0 are UI_ACTION_INVALID", () => {
    expect(
      validateUiActionCommitInputV1({
        ...LEGAL_COMMIT,
        expectedTargetRevision: -0,
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
    expect(
      validateUiActionCommitInputV1({
        ...LEGAL_COMMIT,
        intentRef: { kind: "ui-action-intent", id: "ui.intent.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "UI_ACTION_INVALID" });
  });

  it("source does not call PREPARE/ACTION/OBSERVE or invent commit codes", () => {
    expect(SOURCE).not.toContain("validateUiActionPrepareInputV1");
    expect(SOURCE).not.toContain("validateUiActionV1");
    expect(SOURCE).not.toContain("validateUiObserveInputV1");
    expect(SOURCE).not.toContain("UI_COMMIT_INVALID");
    expect(SOURCE).not.toContain("UI_ACTION_GRANT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
