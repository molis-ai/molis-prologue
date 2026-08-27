import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCreateCheckpointInputV1 } from "../../../src/checkpoint/core/domain/create-input.js";
import { classifyCheckpointReasonV1 } from "../../../src/checkpoint/core/domain/reason.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  operationId?: string;
  rootId?: string;
  reason?: string;
  expectedSessionRevision?: number;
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
  fixtureId: "FX-ITEM-16-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/create-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/create-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-targets",
  "extra-hash",
  "missing-reason",
  "missing-session",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

const LEGAL_REASON = Object.freeze({ reason: "manual" });

const LEGAL_CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root", id: "root.1", revision: 1 }),
  reason: "manual",
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.1",
});

describe("FX-ITEM-16-018 Checkpoint create input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCreateCheckpointInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
    expect(Object.isFrozen(result.value.operationRef)).toBe(true);
    expect(Object.isFrozen(result.value.rootRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "sessionRef",
      "operationRef",
      "rootRef",
      "reason",
      "expectedSessionRevision",
      "idempotencyKey",
    ]);
    expect(result.value.sessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.operationRef).toEqual({
      kind: "operation",
      id: row.expected.operationId,
      revision: 1,
    });
    expect(result.value.rootRef).toEqual({
      kind: "authorized-root",
      id: row.expected.rootId,
      revision: 1,
    });
    expect(result.value.reason).toBe(row.expected.reason);
    expect(result.value.expectedSessionRevision).toBe(row.expected.expectedSessionRevision);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "targetRefs")).toBe(false);
  });

  it("001-D one-key envelope is independently illegal here", () => {
    expect(classifyCheckpointReasonV1(LEGAL_REASON).status).toBe("ok");
    expect(validateCreateCheckpointInputV1(LEGAL_REASON)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(classifyCheckpointReasonV1(LEGAL_CREATE)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    const result = validateCreateCheckpointInputV1(LEGAL_CREATE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.reason).toBe("manual");
    expect(result.value.sessionRef.id).toBe("sess.1");
  });

  it("expectedSessionRevision=-0 is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCreateCheckpointInputV1({
        ...LEGAL_CREATE,
        expectedSessionRevision: -0,
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("source calls 001-D and does not call persist/Host", () => {
    expect(SOURCE).toContain("classifyCheckpointReasonV1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("CHECKPOINT_CREATE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("artifact/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
  });
});
