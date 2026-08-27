import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCheckpointApplyInputV1 } from "../../../src/checkpoint/core/domain/apply-input.js";
import { validateCheckpointHostSnapshotV1 } from "../../../src/checkpoint/core/domain/host-snapshot.js";
import { validateCheckpointInspectInputV1 } from "../../../src/checkpoint/core/domain/inspect-input.js";
import { validateCheckpointReadyFactV1 } from "../../../src/checkpoint/core/domain/ready-fact.js";
import { validateCheckpointRevokeInputV1 } from "../../../src/checkpoint/core/domain/revoke-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/inspect-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/inspect-input.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-ref",
  "extra-idempotency-key",
  "reef-three-keys",
  "seek-two-keys",
  "shot-nine-keys",
  "pack-seven-keys",
  "id-not-snapshot-prefix",
  "schema-version-string",
  "revision-not-one",
]);
const VALUE_KEYS = Object.freeze(["schemaVersion", "ref"]);
const DIGEST = `sha256:${"aa".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: "checkpoint-snapshot" as const,
      id: "snapshot:abc1",
      revision: 1,
    }),
    ...overrides,
  });
}

function reefThree() {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: "checkpoint-snapshot" as const,
      id: "snapshot:abc1",
      revision: 1,
    }),
    idempotencyKey: "revoke-1",
  });
}

function seekTwo() {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: "file-mutation-queue-item" as const,
      id: "qitem:abc1",
      revision: 1,
    }),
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

function packSeven() {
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
    bytesHash: DIGEST,
    logicalSize: 0,
    idempotencyKey: "apply-1",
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

describe("FX-ITEM-16-036 Checkpoint inspect input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    const legal = FIXTURE.cases.find((row) => row.id === "legal-min");
    expect(Object.keys(legal?.input ?? {})).toEqual(["schemaVersion", "ref"]);
    expect(legal?.input).toEqual({
      schemaVersion: 1,
      ref: { kind: "checkpoint-snapshot", id: "snapshot:abc1", revision: 1 },
    });
    expect(Object.prototype.hasOwnProperty.call(legal?.input ?? {}, "idempotencyKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(legal?.input ?? {}, "state")).toBe(false);
    const extra = FIXTURE.cases.find((row) => row.id === "extra-idempotency-key");
    expect(Object.keys(extra?.input ?? {})).toEqual(["schemaVersion", "ref", "idempotencyKey"]);
    const reef = FIXTURE.cases.find((row) => row.id === "reef-three-keys");
    expect(Object.keys(reef?.input ?? {})).toEqual(["schemaVersion", "ref", "idempotencyKey"]);
    expect((reef?.input.ref as { kind?: string; id?: string } | undefined)?.kind).toBe(
      "checkpoint-snapshot",
    );
    expect((reef?.input.ref as { id?: string } | undefined)?.id?.startsWith("snapshot:")).toBe(true);
    const seek = FIXTURE.cases.find((row) => row.id === "seek-two-keys");
    expect(Object.keys(seek?.input ?? {})).toEqual(["schemaVersion", "ref"]);
    expect((seek?.input.ref as { kind?: string } | undefined)?.kind).toBe("file-mutation-queue-item");
    expect((seek?.input.ref as { id?: string } | undefined)?.id?.startsWith("qitem:")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(seek?.input ?? {}, "idempotencyKey")).toBe(false);
    const shot = FIXTURE.cases.find((row) => row.id === "shot-nine-keys");
    expect(Object.keys(shot?.input ?? {})).toEqual([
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
    const pack = FIXTURE.cases.find((row) => row.id === "pack-seven-keys");
    expect(Object.keys(pack?.input ?? {})).toEqual([
      "schemaVersion",
      "checkpointId",
      "rootRef",
      "pathRef",
      "bytesHash",
      "logicalSize",
      "idempotencyKey",
    ]);
    expect(Object.prototype.hasOwnProperty.call(pack?.input ?? {}, "ref")).toBe(false);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCheckpointInspectInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(result.value).not.toBe(row.input);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "checkpoint-snapshot",
      id: row.expected.id,
      revision: 1,
    });
    expect(Object.is(result.value.ref.revision, 1)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value, "idempotencyKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "checkpointId")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "rootRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "pathRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "bytesHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "logicalSize")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "queueVersion")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "toolReceiptRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "effectRefs")).toBe(false);
  });

  it("REEF/SEEK/SHOT/PACK/FACT envelopes are independently illegal here", () => {
    expect(Object.keys(reefThree())).toHaveLength(3);
    expect(validateCheckpointRevokeInputV1(reefThree()).status).toBe("ok");
    expect(validateCheckpointInspectInputV1(reefThree())).toEqual(INVALID);
    expect(Object.keys(seekTwo())).toHaveLength(2);
    expect(validateCheckpointInspectInputV1(seekTwo())).toEqual(INVALID);
    expect(Object.keys(shotNine())).toHaveLength(9);
    expect(validateCheckpointHostSnapshotV1(shotNine()).status).toBe("ok");
    expect(validateCheckpointInspectInputV1(shotNine())).toEqual(INVALID);
    expect(Object.keys(packSeven())).toHaveLength(7);
    expect(validateCheckpointApplyInputV1(packSeven()).status).toBe("ok");
    expect(validateCheckpointInspectInputV1(packSeven())).toEqual(INVALID);
    expect(Object.keys(factFour())).toHaveLength(4);
    expect(validateCheckpointReadyFactV1(factFour()).status).toBe("ok");
    expect(validateCheckpointInspectInputV1(factFour())).toEqual(INVALID);
    const result = validateCheckpointInspectInputV1(legalMin());
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("snapshot:abc1");
    expect(Object.keys(result.value)).toHaveLength(2);
    expect(validateCheckpointRevokeInputV1(legalMin()).status).toBe("error");
  });

  it("leftover extra idempotencyKey/status/bytesHash/logicalSize/checkpointId/rootRef/pathRef/state are CHECKPOINT_INPUT_INVALID", () => {
    expect(validateCheckpointInspectInputV1(legalMin({ idempotencyKey: "revoke-1" }))).toEqual(
      INVALID,
    );
    expect(validateCheckpointInspectInputV1(legalMin({ status: "ready" }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ bytesHash: DIGEST }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ logicalSize: 1 }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ checkpointId: "ckpt.1" }))).toEqual(INVALID);
    expect(
      validateCheckpointInspectInputV1(
        legalMin({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateCheckpointInspectInputV1(
        legalMin({
          pathRef: Object.freeze({ kind: "opaque-path", id: "path.1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ state: "ready" }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ queueVersion: 1 }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ durable: true }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ lease: true }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateCheckpointInspectInputV1(legalMin({ bytes: "00" }))).toEqual(INVALID);
    expect(
      validateCheckpointInspectInputV1(legalMin({ snapshotVersion: "checkpoint-snapshot-v1" })),
    ).toEqual(INVALID);
  });

  it("same input twice yields field-equal output", () => {
    const first = validateCheckpointInspectInputV1(legalMin());
    const second = validateCheckpointInspectInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    if (first.status !== "ok") throw new Error("expected ok");
    expect(first.value).not.toBe(legalMin());
  });

  it("source does not call REEF/SEEK/SHOT/PACK/ExactRef digest helpers or leftover-pin state", () => {
    expect(SOURCE).toContain("validateCheckpointInspectInputV1");
    expect(SOURCE).toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).toContain("checkpoint-snapshot");
    expect(SOURCE).toContain("snapshot:");
    expect(rootKeysSource()).toContain('"schemaVersion"');
    expect(rootKeysSource()).toContain('"ref"');
    expect(rootKeysSource()).not.toContain('"idempotencyKey"');
    expect(rootKeysSource()).not.toMatch(/["']state["']/);
    expect(rootKeysSource()).not.toContain('"status"');
    expect(rootKeysSource()).not.toContain('"bytesHash"');
    expect(rootKeysSource()).not.toContain('"logicalSize"');
    expect(rootKeysSource()).not.toContain('"checkpointId"');
    expect(rootKeysSource()).not.toContain('"rootRef"');
    expect(rootKeysSource()).not.toContain('"pathRef"');
    expect(rootKeysSource()).not.toContain('"snapshotVersion"');
    expect(rootKeysSource()).not.toContain('"queueVersion"');
    expect(SOURCE).not.toContain("validateCheckpointRevokeInputV1");
    expect(SOURCE).not.toContain("validateFileMutationQueueInspectInputV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("ID_PATTERN");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_PEER_INVALID");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("16_777_216");
  });
});
