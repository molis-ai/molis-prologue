import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointReadyFactV1 } from "../../../src/checkpoint/core/domain/ready-fact.js";
import { validateCheckpointSnapshotCoreV1 } from "../../../src/checkpoint/core/domain/snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/ready-fact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/ready-fact.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-snapshot-version",
  "status-revoked",
  "extra-checkpointId",
  "extra-bytesHash",
  "shot-nine-key",
  "snap-six-key",
  "wrong-kind",
  "string-schema-version",
  "ref-revision-2",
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
    status: "ready" as const,
  });
}

function legalShot() {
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

describe("FX-ITEM-16-032 Checkpoint ready fact", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointReadyFactV1(row.input);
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
      "snapshotVersion",
      "ref",
      "status",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.snapshotVersion).toBe("checkpoint-snapshot-v1");
    expect(result.value.ref).toEqual({
      kind: "checkpoint-snapshot",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.status).toBe("ready");
    expect(Object.prototype.hasOwnProperty.call(result.value, "checkpointId")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "pathRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytesHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "logicalSize")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "sessionRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytes")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "path")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "lease")).toBe(false);
  });

  it("SNAP six-key envelope is independently illegal here", () => {
    expect(validateCheckpointSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(validateCheckpointReadyFactV1(LEGAL_SNAP)).toEqual(INVALID);
    expect(validateCheckpointSnapshotCoreV1(legalMin())).toEqual(INVALID);
    const result = validateCheckpointReadyFactV1(legalMin());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("snapshot:abc1");
    expect(result.value.ref.revision).toBe(1);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.status).toBe("ready");
  });

  it("SHOT nine-key envelope is independently illegal here", () => {
    expect(validateCheckpointReadyFactV1(legalShot())).toEqual(INVALID);
    expect(validateCheckpointReadyFactV1(legalMin()).status).toBe("ok");
  });

  it("leftover extra sessionRef/bytes/path/lease are CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointReadyFactV1(
        Object.freeze({
          ...legalMin(),
          sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateCheckpointReadyFactV1(
        Object.freeze({
          ...legalMin(),
          bytes: "00",
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateCheckpointReadyFactV1(
        Object.freeze({
          ...legalMin(),
          path: "x",
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateCheckpointReadyFactV1(
        Object.freeze({
          ...legalMin(),
          lease: "x",
        }),
      ),
    ).toEqual(INVALID);
  });

  it("same input twice yields field-equal output", () => {
    const first = validateCheckpointReadyFactV1(legalMin());
    const second = validateCheckpointReadyFactV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });

  it("source does not call SHOT/SNAP/ExactRef digest helpers or invent fact codes", () => {
    expect(SOURCE).toContain("validateCheckpointReadyFactV1");
    expect(SOURCE).toContain("checkpoint-snapshot-v1");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).not.toContain("validateCheckpointHostSnapshotV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_path");
    expect(SOURCE).not.toContain("capture_from_path");
    expect(SOURCE).not.toContain("CHECKPOINT_FACT_INVALID");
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
