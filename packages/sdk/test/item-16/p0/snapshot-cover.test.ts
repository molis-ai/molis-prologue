import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointSnapshotCoreV1 } from "../../../src/checkpoint/core/domain/snapshot-core.js";
import { validateCheckpointSnapshotCoverV1 } from "../../../src/checkpoint/core/domain/snapshot-cover.js";
import { validateCheckpointSnapshotParentV1 } from "../../../src/checkpoint/core/domain/snapshot-parent.js";
import { validateCheckpointSnapshotTimeV1 } from "../../../src/checkpoint/core/domain/snapshot-time.js";

type Expected = Readonly<{
  status: "ok" | "error";
  checkpointId?: string;
  sessionId?: string;
  operationId?: string;
  rootId?: string;
  revision?: number;
  createdAt?: string;
  coveredCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/snapshot-cover.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/snapshot-cover.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-parent",
  "extra-hash",
  "missing-count",
  "missing-created",
  "extra-excluded",
  "extra-root",
  "string-count",
] as const;

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root", id: "root.1", revision: 1 }),
  revision: 1,
});

const LEGAL_TIME = Object.freeze({
  ...LEGAL_SNAP,
  createdAt: "created.1",
});

const LEGAL_PARENT = Object.freeze({
  ...LEGAL_TIME,
  parentCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.0", revision: 1 }),
});

const LEGAL_COVER = Object.freeze({
  ...LEGAL_TIME,
  coveredCount: 0,
});

describe("FX-ITEM-16-026 Checkpoint snapshot coveredCount", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointSnapshotCoverV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "sessionRef",
      "operationRef",
      "rootRef",
      "revision",
      "createdAt",
      "coveredCount",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "checkpoint",
      id: row.expected.checkpointId,
      revision: 1,
    });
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
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.coveredCount).toBe(row.expected.coveredCount);
    expect(Object.prototype.hasOwnProperty.call(result.value, "parentCheckpointRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "excludedCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("TIME seven-key, PARENT eight-key, and SNAP six-key envelopes are independently illegal here", () => {
    expect(validateCheckpointSnapshotTimeV1(LEGAL_TIME).status).toBe("ok");
    expect(validateCheckpointSnapshotParentV1(LEGAL_PARENT).status).toBe("ok");
    expect(validateCheckpointSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateCheckpointSnapshotCoverV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotCoverV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotCoverV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotTimeV1(LEGAL_COVER)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    const result = validateCheckpointSnapshotCoverV1(LEGAL_COVER);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ckpt.1");
    expect(result.value.coveredCount).toBe(0);
    expect(result.value.schemaVersion).toBe(1);
  });

  it("coveredCount=-0 is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointSnapshotCoverV1({
        ...LEGAL_COVER,
        coveredCount: -0,
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("coveredCount=1 is ok", () => {
    const result = validateCheckpointSnapshotCoverV1({
      ...LEGAL_COVER,
      coveredCount: 1,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.coveredCount).toBe(1);
  });

  it("source calls TIME and does not call PARENT/SNAP/CREATE or invent cover codes", () => {
    expect(SOURCE).toContain("validateCheckpointSnapshotTimeV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotParentV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("CHECKPOINT_COVER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
