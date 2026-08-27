import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateConfirmRewindInputV1 } from "../../../src/checkpoint/core/domain/confirm-input.js";
import { validatePreviewRewindInputV1 } from "../../../src/checkpoint/core/domain/preview-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  proposalId?: string;
  grantId?: string;
  expectedRevision?: number;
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
  fixtureId: "FX-ITEM-16-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/confirm-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/confirm-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-abort",
  "extra-hash",
  "missing-proposal",
  "missing-grant",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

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

const LEGAL_PREVIEW = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess.1", revision: 1 }),
  targetCheckpointRef: Object.freeze({ kind: "checkpoint", id: "ckpt.1", revision: 1 }),
  expectedSessionRevision: 1,
  conflictPolicy: "fail",
  idempotencyKey: "rw.1",
});

describe("FX-ITEM-16-020 Checkpoint rewind confirm input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateConfirmRewindInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
    expect(Object.isFrozen(result.value.authorizationGrantRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "proposalRef",
      "expectedRevision",
      "authorizationGrantRef",
      "idempotencyKey",
    ]);
    expect(result.value.proposalRef).toEqual({
      kind: "rewind-proposal",
      id: row.expected.proposalId,
      revision: 1,
    });
    expect(result.value.authorizationGrantRef).toEqual({
      kind: "authorization-grant",
      id: row.expected.grantId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "abortSignal")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "sessionRef")).toBe(false);
  });

  it("PREVIEW five-key envelope is independently illegal here", () => {
    expect(validatePreviewRewindInputV1(LEGAL_PREVIEW).status).toBe("ok");
    expect(validateConfirmRewindInputV1(LEGAL_PREVIEW)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    expect(validatePreviewRewindInputV1(LEGAL_CONFIRM)).toEqual({
      status: "error",
      code: "REWIND_INPUT_INVALID",
    });
    const result = validateConfirmRewindInputV1(LEGAL_CONFIRM);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.proposalRef.id).toBe("prop.1");
    expect(result.value.authorizationGrantRef.id).toBe("grant.1");
    expect(result.value.idempotencyKey).toBe("rw.confirm.1");
  });

  it("expectedRevision=-0 and nested revision=-0 are REWIND_INPUT_INVALID", () => {
    expect(
      validateConfirmRewindInputV1({
        ...LEGAL_CONFIRM,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
    expect(
      validateConfirmRewindInputV1({
        ...LEGAL_CONFIRM,
        proposalRef: { kind: "rewind-proposal", id: "prop.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
    expect(
      validateConfirmRewindInputV1({
        ...LEGAL_CONFIRM,
        authorizationGrantRef: { kind: "authorization-grant", id: "grant.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "REWIND_INPUT_INVALID" });
  });

  it("source does not call PREVIEW/CREATE or invent confirm codes", () => {
    expect(SOURCE).not.toContain("validatePreviewRewindInputV1");
    expect(SOURCE).not.toContain("validateCreateCheckpointInputV1");
    expect(SOURCE).not.toContain("classifyCheckpointReasonV1");
    expect(SOURCE).not.toContain("persistCheckpointV1");
    expect(SOURCE).not.toContain("persistRewindV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("REWIND_CONFIRM_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
