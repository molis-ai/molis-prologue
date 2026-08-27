import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCreateCheckpointInputV1 } from "../../../src/checkpoint/core/domain/create-input.js";
import { validatePreviewRewindInputV1 } from "../../../src/checkpoint/core/domain/preview-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  checkpointId?: string;
  expectedSessionRevision?: number;
  conflictPolicy?: string;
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
  fixtureId: "FX-ITEM-16-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/preview-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/preview-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-reason",
  "extra-hash",
  "missing-target",
  "force-policy",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

const LEGAL_PREVIEW = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  targetCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  expectedSessionRevision: 1,
  conflictPolicy: "fail",
  idempotencyKey: "rw.1",
});

const LEGAL_CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root", id: "root.1", revision: 1 }),
  reason: "manual",
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.1",
});

describe("FX-ITEM-16-019 Checkpoint rewind preview input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePreviewRewindInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
    expect(Object.isFrozen(result.value.targetCheckpointRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "sessionRef",
      "targetCheckpointRef",
      "expectedSessionRevision",
      "conflictPolicy",
      "idempotencyKey",
    ]);
    expect(result.value.sessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.targetCheckpointRef).toEqual({
      kind: "checkpoint",
      id: row.expected.checkpointId,
      revision: 1,
    });
    expect(result.value.expectedSessionRevision).toBe(row.expected.expectedSessionRevision);
    expect(result.value.conflictPolicy).toBe(row.expected.conflictPolicy);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "reason")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "operationRef")).toBe(false);
  });

  it("CREATE six-key envelope is independently illegal here", () => {
    expect(validateCreateCheckpointInputV1(LEGAL_CREATE).status).toBe("ok");
    expect(validatePreviewRewindInputV1(LEGAL_CREATE)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validateCreateCheckpointInputV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    const result = validatePreviewRewindInputV1(LEGAL_PREVIEW);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.sessionRef.id).toBe("sess.1");
    expect(result.value.targetCheckpointRef.id).toBe("ckpt.1");
    expect(result.value.conflictPolicy).toBe("fail");
    expect(result.value.idempotencyKey).toBe("rw.1");
  });

  it("expectedSessionRevision=-0 and nested revision=-0 are REWIND_INPUT_INVALID", () => {
    expect(
      validatePreviewRewindInputV1({
        ...LEGAL_PREVIEW,
        expectedSessionRevision: -0,
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
    expect(
      validatePreviewRewindInputV1({
        ...LEGAL_PREVIEW,
        sessionRef: { kind: "session", id: "sess.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
    expect(
      validatePreviewRewindInputV1({
        ...LEGAL_PREVIEW,
        targetCheckpointRef: { kind: "checkpoint", id: "ckpt.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
  });

  it("source does not call CREATE/001-D or invent preview codes", () => {
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("classifyCheckpointReasonV1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("REWIND_PREVIEW_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).toContain("Object.is(conflictPolicy, CONFLICT_FAIL)");
  });
});
