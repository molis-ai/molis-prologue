import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateConfirmRewindInputV1 } from "../../../src/checkpoint/core/domain/confirm-input.js";
import { validatePreviewRewindInputV1 } from "../../../src/checkpoint/core/domain/preview-input.js";
import { validateRewindProposalCoreV1 } from "../../../src/checkpoint/core/domain/proposal-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  proposalId?: string;
  sessionId?: string;
  checkpointId?: string;
  revision?: number;
  expectedSessionRevision?: number;
  expiresAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/proposal-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/proposal-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-entries",
  "extra-hash",
  "missing-ref",
  "missing-expires",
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

describe("FX-ITEM-16-024 Rewind proposal core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateRewindProposalCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
    expect(Object.isFrozen(result.value.targetCheckpointRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "revision",
      "sessionRef",
      "targetCheckpointRef",
      "expectedSessionRevision",
      "expiresAt",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "rewind-proposal",
      id: row.expected.proposalId,
      revision: 1,
    });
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
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.expectedSessionRevision).toBe(row.expected.expectedSessionRevision);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "entries")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "proposalFingerprint")).toBe(false);
  });

  it("PREVIEW five-key and CONFIRM four-key envelopes are independently illegal here", () => {
    expect(validatePreviewRewindInputV1(LEGAL_PREVIEW).status).toBe("ok");
    expect(validateConfirmRewindInputV1(LEGAL_CONFIRM).status).toBe("ok");
    expect(validateRewindProposalCoreV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validateRewindProposalCoreV1(LEGAL_CONFIRM)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validatePreviewRewindInputV1(LEGAL_PROPOSAL)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    const result = validateRewindProposalCoreV1(LEGAL_PROPOSAL);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("prop.1");
    expect(result.value.expiresAt).toBe("exp.1");
    expect(result.value.schemaVersion).toBe(1);
  });

  it("revision=-0 is REWIND_INPUT_INVALID", () => {
    expect(
      validateRewindProposalCoreV1({
        ...LEGAL_PROPOSAL,
        revision: -0,
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
  });

  it("expiresAt with NUL is REWIND_INPUT_INVALID", () => {
    expect(
      validateRewindProposalCoreV1({
        ...LEGAL_PROPOSAL,
        expiresAt: "exp\0.1",
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
  });

  it("source does not call PREVIEW/CONFIRM/CREATE/SNAP or invent proposal codes", () => {
    expect(SOURCE).not.toContain("validatePreviewRewindInputV1");
    expect(SOURCE).not.toContain("validateConfirmRewindInputV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotTimeV1");
    expect(SOURCE).not.toContain("validateCheckpointSnapshotParentV1");
    expect(SOURCE).not.toContain("REWIND_PROPOSAL_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
