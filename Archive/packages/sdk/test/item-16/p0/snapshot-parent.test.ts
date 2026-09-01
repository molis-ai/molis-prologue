import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointSnapshotTimeV1 } from "../../../src/checkpoint/core/domain/snapshot-time.js";
import { validateCheckpointSnapshotParentV1 } from "../../../src/checkpoint/core/domain/snapshot-parent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  checkpointId?: string;
  sessionId?: string;
  operationId?: string;
  rootId?: string;
  revision?: number;
  createdAt?: string;
  parentId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/snapshot-parent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/snapshot-parent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-state",
  "extra-hash",
  "missing-parent",
  "missing-created",
  "wrong-kind",
  "extra-root",
  "extra-snap",
] as const;

const LEGAL_TIME = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root", id: "root.1", revision: 1 }),
  revision: 1,
  createdAt: "created.1",
});

const LEGAL_PARENT = Object.freeze({
  ...LEGAL_TIME,
  parentCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.0", revision: 1 }),
});

describe("FX-ITEM-16-023 Checkpoint snapshot parentCheckpointRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointSnapshotParentV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.parentCheckpointRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "sessionRef",
      "operationRef",
      "rootRef",
      "revision",
      "createdAt",
      "parentCheckpointRef",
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
    expect(result.value.parentCheckpointRef).toEqual({
      kind: "checkpoint",
      id: row.expected.parentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("TIME seven-key envelope is independently illegal here", () => {
    expect(validateCheckpointSnapshotTimeV1(LEGAL_TIME).status).toBe("ok");
    expect(validateCheckpointSnapshotParentV1(LEGAL_TIME)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotTimeV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    const result = validateCheckpointSnapshotParentV1(LEGAL_PARENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ckpt.1");
    expect(result.value.parentCheckpointRef.id).toBe("ckpt.0");
    expect(result.value.createdAt).toBe("created.1");
  });

  it("parentCheckpointRef.revision=-0 is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointSnapshotParentV1({
        ...LEGAL_PARENT,
        parentCheckpointRef: { kind: "checkpoint", id: "ckpt.0", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("source calls TIME and does not call SNAP/CREATE or invent parent codes", () => {
    expect(SOURCE).toContain("validateCheckpointSnapshotTimeV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("classifyCheckpointReasonV1");
    expect(SOURCE).not.toContain("validatePreviewRewindInputV1");
    expect(SOURCE).not.toContain("validateConfirmRewindInputV1");
    expect(SOURCE).not.toContain("transitionCheckpointV1");
    expect(SOURCE).not.toContain("CHECKPOINT_PARENT_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_TIME_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
