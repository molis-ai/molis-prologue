import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointSnapshotCoverV1 } from "../../../src/checkpoint/core/domain/snapshot-cover.js";
import { validateCheckpointSnapshotJoinV1 } from "../../../src/checkpoint/core/domain/snapshot-join.js";
import { validateCheckpointSnapshotLineV1 } from "../../../src/checkpoint/core/domain/snapshot-line.js";
import { validateCheckpointSnapshotParentV1 } from "../../../src/checkpoint/core/domain/snapshot-parent.js";
import { validateCheckpointSnapshotSkipV1 } from "../../../src/checkpoint/core/domain/snapshot-skip.js";

type Expected = Readonly<{
  status: "ok" | "error";
  checkpointId?: string;
  sessionId?: string;
  operationId?: string;
  rootId?: string;
  revision?: number;
  createdAt?: string;
  coveredCount?: number;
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
  fixtureId: "FX-ITEM-16-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/snapshot-join.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/snapshot-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-refs",
  "extra-hash",
  "missing-parent",
  "missing-count",
  "wrong-kind",
  "extra-root",
  "extra-excluded",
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

const LEGAL_COVER = Object.freeze({
  ...LEGAL_TIME,
  coveredCount: 0,
});

const LEGAL_SKIP = Object.freeze({
  ...LEGAL_COVER,
  excludedCount: 0,
});

const LEGAL_PARENT = Object.freeze({
  ...LEGAL_TIME,
  parentCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.0", revision: 1 }),
});

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_COVER,
  parentCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.0", revision: 1 }),
});

const LEGAL_LINE = Object.freeze({
  ...LEGAL_SKIP,
  parentCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.p", revision: 1 }),
});

describe("FX-ITEM-16-029 Checkpoint snapshot COVER+parentCheckpointRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointSnapshotJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHECKPOINT_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHECKPOINT_PARENT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHECKPOINT_COVER_INVALID");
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
      "coveredCount",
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
    expect(result.value.coveredCount).toBe(row.expected.coveredCount);
    expect(result.value.parentCheckpointRef).toEqual({
      kind: "checkpoint",
      id: row.expected.parentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "excludedCount")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "toolReceiptRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "effectRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("COVER eight-key, PARENT eight-key, SKIP nine-key and LINE ten-key envelopes are independently illegal here", () => {
    expect(validateCheckpointSnapshotCoverV1(LEGAL_COVER).status).toBe("ok");
    expect(validateCheckpointSnapshotParentV1(LEGAL_PARENT).status).toBe("ok");
    expect(validateCheckpointSnapshotSkipV1(LEGAL_SKIP).status).toBe("ok");
    expect(validateCheckpointSnapshotLineV1(LEGAL_LINE).status).toBe("ok");
    expect(validateCheckpointSnapshotJoinV1(LEGAL_COVER)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotJoinV1(LEGAL_PARENT)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotJoinV1(LEGAL_SKIP)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotJoinV1(LEGAL_LINE)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(validateCheckpointSnapshotCoverV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    const result = validateCheckpointSnapshotJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("ckpt.1");
    expect(result.value.parentCheckpointRef.id).toBe("ckpt.0");
    expect(result.value.coveredCount).toBe(0);
    expect(result.value.schemaVersion).toBe(1);
  });

  it("parentCheckpointRef.revision=-0 is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointSnapshotJoinV1({
        ...LEGAL_JOIN,
        parentCheckpointRef: { kind: "checkpoint", id: "ckpt.0", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("source extracts COVER and does not invent join codes", () => {
    expect(SOURCE).toContain("validateCheckpointSnapshotCoverV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotParentV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotSkipV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotLineV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotTimeV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("classifyCheckpointReasonV1");
    expect(SOURCE).not.toContain("validatePreviewRewindInputV1");
    expect(SOURCE).not.toContain("validateConfirmRewindInputV1");
    expect(SOURCE).not.toContain("validateRewindSnapshotCoreV1");
    expect(SOURCE).not.toContain("transitionCheckpointV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("CHECKPOINT_JOIN_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_PARENT_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_COVER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
