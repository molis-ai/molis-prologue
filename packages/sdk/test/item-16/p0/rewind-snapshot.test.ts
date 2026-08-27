import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateConfirmRewindInputV1 } from "../../../src/checkpoint/core/domain/confirm-input.js";
import { validatePreviewRewindInputV1 } from "../../../src/checkpoint/core/domain/preview-input.js";
import { validateRewindProposalCoreV1 } from "../../../src/checkpoint/core/domain/proposal-core.js";
import { validateRewindSnapshotCoreV1 } from "../../../src/checkpoint/core/domain/rewind-snapshot.js";

type Expected = Readonly<{
  status: "ok" | "error";
  rewindId?: string;
  proposalId?: string;
  effectId?: string;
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
  fixtureId: "FX-ITEM-16-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/rewind-snapshot.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/rewind-snapshot.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-state",
  "extra-files",
  "missing-ref",
  "missing-effect",
  "wrong-kind",
  "extra-root",
  "string-version",
] as const;

const LEGAL_PREVIEW = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  targetCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  expectedSessionRevision: 1,
  conflictPolicy: "fail",
  idempotencyKey: "rw.1",
});

const LEGAL_CONFIRM = Object.freeze({
  proposalRef: Object.freeze({ kind: "rewind-proposal", id: "prop.1", revision: 1 }),
  expectedRevision: 1,
  authorizationGrantRef: Object.freeze({
    kind: "authorization-grant",
    id: "grant.1",
    revision: 1,
  }),
  idempotencyKey: "rw.confirm.1",
});

const LEGAL_PROPOSAL = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "rewind-proposal", id: "prop.1", revision: 1 }),
  revision: 1,
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  targetCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  expectedSessionRevision: 1,
  expiresAt: "exp.1",
});

const LEGAL_TRACE = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "rewind", id: "rw.1", revision: 1 }),
  revision: 1,
  proposalRef: Object.freeze({ kind: "rewind-proposal", id: "prop.1", revision: 1 }),
  effectRef: Object.freeze({ kind: "effect", id: "fx.1", revision: 1 }),
});

describe("FX-ITEM-16-025 Rewind snapshot core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateRewindSnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
    expect(Object.isFrozen(result.value.effectRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "revision",
      "proposalRef",
      "effectRef",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "rewind",
      id: row.expected.rewindId,
      revision: 1,
    });
    expect(result.value.proposalRef).toEqual({
      kind: "rewind-proposal",
      id: row.expected.proposalId,
      revision: 1,
    });
    expect(result.value.effectRef).toEqual({
      kind: "effect",
      id: row.expected.effectId,
      revision: 1,
    });
    expect(result.value.revision).toBe(row.expected.revision);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fileReceipts")).toBe(false);
  });

  it("PROPOSAL seven-key and CONFIRM four-key envelopes are independently illegal here", () => {
    expect(validateRewindProposalCoreV1(LEGAL_PROPOSAL).status).toBe("ok");
    expect(validatePreviewRewindInputV1(LEGAL_PREVIEW).status).toBe("ok");
    expect(validateConfirmRewindInputV1(LEGAL_CONFIRM).status).toBe("ok");
    expect(validateRewindSnapshotCoreV1(LEGAL_PROPOSAL)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validateRewindSnapshotCoreV1(LEGAL_CONFIRM)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validateRewindSnapshotCoreV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validateRewindProposalCoreV1(LEGAL_TRACE)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    const result = validateRewindSnapshotCoreV1(LEGAL_TRACE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("rw.1");
    expect(result.value.effectRef.id).toBe("fx.1");
    expect(result.value.schemaVersion).toBe(1);
  });

  it("revision=-0 is REWIND_INPUT_INVALID", () => {
    expect(
      validateRewindSnapshotCoreV1({
        ...LEGAL_TRACE,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
  });

  it("source does not call PROPOSAL/PREVIEW/CONFIRM/CREATE/SNAP or invent snapshot codes", () => {
    expect(SOURCE).not.toContain("validateRewindProposalCoreV1");
    expect(SOURCE).not.toContain("validatePreviewRewindInputV1");
    expect(SOURCE).not.toContain("validateConfirmRewindInputV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("transitionRewindV1");
    expect(SOURCE).not.toContain("REWIND_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
