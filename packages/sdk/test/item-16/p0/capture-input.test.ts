import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateWritePathInputV1 } from "../../../src/agent/core/domain/write-path-input.js";
import { validateCheckpointCaptureInputV1 } from "../../../src/checkpoint/core/domain/capture-input.js";
import { validateCheckpointHostSnapshotV1 } from "../../../src/checkpoint/core/domain/host-snapshot.js";
import { validateCheckpointReadyFactV1 } from "../../../src/checkpoint/core/domain/ready-fact.js";

type Expected = Readonly<{
  status: "ok" | "error";
  checkpointId?: string;
  rootId?: string;
  pathId?: string;
  relativeSegments?: readonly string[];
  targetFingerprint?: string;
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
  fixtureId: "FX-ITEM-16-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/capture-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/capture-input.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-idempotency-key",
  "extra-lease-ref",
  "gate-ten-keys",
  "tread-nine-keys",
  "shot-nine-keys",
  "fact-four-keys",
  "relative-segments-dot",
  "schema-version-string",
  "root-revision-zero",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
]);
const DIGEST = `sha256:${"aa".repeat(32)}` as const;
const CAPABILITY_DIGEST = `sha256:${"bb".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    checkpointId: "cp.hello",
    rootRef: Object.freeze({
      kind: "authorized-root" as const,
      id: "root-1",
      revision: 1,
    }),
    pathRef: Object.freeze({
      kind: "opaque-path" as const,
      id: "path.hello",
      revision: 1,
    }),
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: DIGEST,
    idempotencyKey: "capture-1",
    ...overrides,
  });
}

function gateTen() {
  return Object.freeze({
    schemaVersion: 1 as const,
    checkpointId: "cp.hello",
    rootRef: Object.freeze({
      kind: "authorized-root" as const,
      id: "root-1",
      revision: 1,
    }),
    pathRef: Object.freeze({
      kind: "opaque-path" as const,
      id: "path.hello",
      revision: 1,
    }),
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: DIGEST,
    idempotencyKey: "capture-1",
    leaseRef: Object.freeze({
      kind: "sandbox-lease" as const,
      id: "lease-1",
      revision: 1,
    }),
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
  });
}

function treadNine() {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: Object.freeze({
      kind: "authorized-root" as const,
      id: "root-1",
      revision: 1,
    }),
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: DIGEST,
    leaseRef: Object.freeze({
      kind: "sandbox-lease" as const,
      id: "lease-1",
      revision: 1,
    }),
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
    kind: "file" as const,
    idempotencyKey: "path-1",
  });
}

function shotNine() {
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

function factFour() {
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

function rootKeysSource(): string {
  const match = SOURCE.match(/const ROOT_KEYS = Object\.freeze\(\[([\s\S]*?)\] as const\)/);
  if (match === null || match[1] === undefined) throw new Error("missing ROOT_KEYS");
  return match[1];
}

describe("FX-ITEM-16-033 Checkpoint capture input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    const gate = FIXTURE.cases.find((row) => row.id === "gate-ten-keys");
    expect(gate).toBeDefined();
    expect(Object.keys(gate?.input ?? {})).toEqual([
      "schemaVersion",
      "checkpointId",
      "rootRef",
      "pathRef",
      "relativeSegments",
      "targetFingerprint",
      "idempotencyKey",
      "leaseRef",
      "mode",
      "expectedCapabilityDigest",
    ]);
    const shot = FIXTURE.cases.find((row) => row.id === "shot-nine-keys");
    expect(Object.prototype.hasOwnProperty.call(shot?.input ?? {}, "snapshotVersion")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(shot?.input ?? {}, "ref")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(shot?.input ?? {}, "bytesHash")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(shot?.input ?? {}, "logicalSize")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(shot?.input ?? {}, "status")).toBe(true);
    const fact = FIXTURE.cases.find((row) => row.id === "fact-four-keys");
    expect(fact?.input).toEqual({
      schemaVersion: 1,
      snapshotVersion: "checkpoint-snapshot-v1",
      ref: { kind: "checkpoint-snapshot", id: "snapshot:abc1", revision: 1 },
      status: "ready",
    });
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointCaptureInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.rootRef)).toBe(true);
    expect(Object.isFrozen(result.value.pathRef)).toBe(true);
    expect(Object.isFrozen(result.value.relativeSegments)).toBe(true);
    expect(result.value).not.toBe(row.input);
    expect(result.value.relativeSegments).not.toBe(row.input.relativeSegments);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
    expect(result.value.schemaVersion).toBe(1);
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
    expect(result.value.relativeSegments).toEqual(row.expected.relativeSegments);
    expect(result.value.targetFingerprint).toBe(row.expected.targetFingerprint);
    expect(result.value.targetFingerprint).toBe(DIGEST);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "leaseRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "mode")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "expectedCapabilityDigest")).toBe(
      false,
    );
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "ref")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytesHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "logicalSize")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytes")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "path")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "lease")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "toolReceiptRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "effectRefs")).toBe(false);
  });

  it("GATE/TREAD/SHOT/FACT envelopes are independently illegal here", () => {
    expect(Object.keys(gateTen())).toHaveLength(10);
    expect(validateCheckpointCaptureInputV1(gateTen())).toEqual(INVALID);
    expect(validateWritePathInputV1(treadNine()).status).toBe("ok");
    expect(validateCheckpointCaptureInputV1(treadNine())).toEqual(INVALID);
    expect(validateCheckpointHostSnapshotV1(shotNine()).status).toBe("ok");
    expect(validateCheckpointCaptureInputV1(shotNine())).toEqual(INVALID);
    expect(validateCheckpointReadyFactV1(factFour()).status).toBe("ok");
    expect(validateCheckpointCaptureInputV1(factFour())).toEqual(INVALID);
    const result = validateCheckpointCaptureInputV1(legalMin());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.checkpointId).toBe("cp.hello");
    expect(result.value.relativeSegments).toEqual(["a"]);
  });

  it("relativeSegments=[] is CHECKPOINT_INPUT_INVALID", () => {
    expect(
      validateCheckpointCaptureInputV1(legalMin({ relativeSegments: Object.freeze([]) })),
    ).toEqual(INVALID);
  });

  it("leftover extra mode/kind/status/state/bytes/path/execute/touch are CHECKPOINT_INPUT_INVALID", () => {
    expect(validateCheckpointCaptureInputV1(legalMin({ mode: "write" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ kind: "file" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ status: "ready" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ state: "ready" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ bytes: "00" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateCheckpointCaptureInputV1(legalMin({ touch: true }))).toEqual(INVALID);
  });

  it("same input twice yields field-equal output", () => {
    const first = validateCheckpointCaptureInputV1(legalMin());
    const second = validateCheckpointCaptureInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") throw new Error("expected ok");
    expect(first.value).not.toBe(legalMin());
    expect(first.value.relativeSegments).not.toBe(legalMin().relativeSegments);
  });

  it("source does not call SHOT/CAPTURE/ExactRef digest helpers or leftover-pin state", () => {
    expect(SOURCE).toContain("validateCheckpointCaptureInputV1");
    expect(SOURCE).toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("opaque-path");
    expect(rootKeysSource()).toContain('"schemaVersion"');
    expect(rootKeysSource()).toContain('"checkpointId"');
    expect(rootKeysSource()).toContain('"rootRef"');
    expect(rootKeysSource()).toContain('"pathRef"');
    expect(rootKeysSource()).toContain('"relativeSegments"');
    expect(rootKeysSource()).toContain('"targetFingerprint"');
    expect(rootKeysSource()).toContain('"idempotencyKey"');
    expect(rootKeysSource()).not.toMatch(/["']state["']/);
    expect(rootKeysSource()).not.toContain('"leaseRef"');
    expect(rootKeysSource()).not.toContain('"snapshotVersion"');
    expect(rootKeysSource()).not.toContain('"ref"');
    expect(rootKeysSource()).not.toContain('"bytesHash"');
    expect(rootKeysSource()).not.toContain('"logicalSize"');
    expect(rootKeysSource()).not.toContain('"status"');
    expect(SOURCE).not.toContain("validateCheckpointHostSnapshotV1");
    expect(SOURCE).not.toContain("validateCheckpointReadyFactV1");
    expect(SOURCE).not.toContain("validateWritePathInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("assert_path");
    expect(SOURCE).not.toContain("capture_from_path");
    expect(SOURCE).not.toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("CAPTURE_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_HOST_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_SHOT_INVALID");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("2_147_483_647");
  });
});
