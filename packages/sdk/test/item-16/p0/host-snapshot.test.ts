import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointHostSnapshotV1 } from "../../../src/checkpoint/core/domain/host-snapshot.js";
import { validateCheckpointSnapshotCoreV1 } from "../../../src/checkpoint/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  checkpointId?: string;
  rootId?: string;
  pathId?: string;
  bytesHash?: string;
  logicalSize?: number;
  hostStatus?: "ready" | "revoked";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/host-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/host-snapshot.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "extra-sessionRef",
  "extra-bytes",
  "snap-six-key",
  "wrong-kind",
  "status-invalid",
  "string-logical-size",
  "digest-not-sha256",
  "capture-seven-key",
]);
const DIGEST = `sha256:${"ab".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root", id: "root.1", revision: 1 }),
  revision: 1,
});

function legalMin() {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "checkpoint-snapshot-v1" as const,
    ref: Object.freeze({
      kind: "checkpoint-snapshot" as const,
      id: "snapshot:abc1",
      revision: 1,
    }),
    checkpointId: "ckpt.1",
    rootRef: Object.freeze({
      kind: "authorized-root" as const,
      id: "root.1",
      revision: 1,
    }),
    pathRef: Object.freeze({
      kind: "opaque-path" as const,
      id: "path.1",
      revision: 1,
    }),
    bytesHash: DIGEST,
    logicalSize: 1,
    status: "ready" as const,
  });
}

describe("FX-ITEM-16-031 Checkpoint host snapshot", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointHostSnapshotV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.rootRef)).toBe(true);
    expect(Object.isFrozen(result.value.pathRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "snapshotVersion",
      "ref",
      "checkpointId",
      "rootRef",
      "pathRef",
      "bytesHash",
      "logicalSize",
      "status",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.snapshotVersion).toBe("checkpoint-snapshot-v1");
    expect(result.value.ref).toEqual({
      kind: "checkpoint-snapshot",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.checkpointId).toBe(row.expected.checkpointId);
    expect(result.value.rootRef).toEqual({
      kind: "authorized-root",
      id: row.expected.rootId,
      revision: 1,
    });
    expect(result.value.pathRef).toEqual({
      kind: "opaque-path",
      id: row.expected.pathId,
      revision: 1,
    });
    expect(result.value.bytesHash).toBe(row.expected.bytesHash);
    expect(result.value.bytesHash).toBe(DIGEST);
    expect(result.value.logicalSize).toBe(row.expected.logicalSize);
    expect(result.value.status).toBe(row.expected.hostStatus);
    expect(Object.prototype.hasOwnProperty.call(result.value, "sessionRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytes")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "path")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "lease")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "toolReceiptRefs")).toBe(false);
  });

  it("SNAP six-key envelope is independently illegal here", () => {
    expect(validateCheckpointSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateCheckpointHostSnapshotV1(LEGAL_SNAP)).toEqual(INVALID);
    expect(validateCheckpointSnapshotCoreV1(legalMin())).toEqual(INVALID);
    const result = validateCheckpointHostSnapshotV1(legalMin());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("snapshot:abc1");
    expect(result.value.ref.revision).toBe(1);
    expect(result.value.schemaVersion).toBe(1);
  });

  it("legal-min ref.revision=2 is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointHostSnapshotV1(
        Object.freeze({
          ...legalMin(),
          ref: Object.freeze({
            kind: "checkpoint-snapshot",
            id: "snapshot:abc1",
            revision: 2,
          }),
        }),
      ),
    ).toEqual(INVALID);
  });

  it("logicalSize=0 is legal", () => {
    const result = validateCheckpointHostSnapshotV1(
      Object.freeze({
        ...legalMin(),
        logicalSize: 0,
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.logicalSize).toBe(0);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("status=revoked is legal", () => {
    const result = validateCheckpointHostSnapshotV1(
      Object.freeze({
        ...legalMin(),
        status: "revoked",
      }),
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.status).toBe("revoked");
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("same input twice yields field-equal output", () => {
    const first = validateCheckpointHostSnapshotV1(legalMin());
    const second = validateCheckpointHostSnapshotV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });

  it("source does not call SNAP/CAPTURE/ExactRef digest helpers or invent host codes", () => {
    expect(SOURCE).toContain("validateCheckpointHostSnapshotV1");
    expect(SOURCE).toContain("checkpoint-snapshot-v1");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_path");
    expect(SOURCE).not.toContain("capture_from_path");
    expect(SOURCE).not.toContain("CHECKPOINT_HOST_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_SHOT_INVALID");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("policy/");
  });
});
