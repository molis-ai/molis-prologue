import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateCharacterSnapshotInstrV1 } from "../../../src/character/core/domain/snapshot-instr.js";
import { validateCharacterSnapshotJoinV1 } from "../../../src/character/core/domain/snapshot-join.js";
import { validateCharacterSnapshotMpolV1 } from "../../../src/character/core/domain/snapshot-mpol.js";
import { validateCharacterSnapshotPermV1 } from "../../../src/character/core/domain/snapshot-perm.js";
import { validateCharacterSnapshotPromptV1 } from "../../../src/character/core/domain/snapshot-prompt.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  name?: string;
  createdAt?: string;
  updatedAt?: string;
  promptId?: string;
  instrId?: string;
  mpolId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-18/character-snapshot-join.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/snapshot-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-perm",
  "extra-hash",
  "missing-mpol",
  "missing-instr",
  "wrong-kind",
  "extra-root",
  "extra-persist",
] as const;

const LEGAL_STAMP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "character" as const, id: "char.1", revision: 1 }),
  state: "active",
  revision: 1,
  metadata: Object.freeze({ name: "Ada" }),
  skillRefs: Object.freeze([]),
  toolRefs: Object.freeze([]),
  mcpServerRefs: Object.freeze([]),
  createdAt: "created.1",
  updatedAt: "updated.1",
});
const LEGAL_PROMPT = Object.freeze({
  ...LEGAL_STAMP,
  promptRef: Object.freeze({ kind: "prompt-template" as const, id: "pt.1", revision: 1 }),
});
const LEGAL_INSTR = Object.freeze({
  ...LEGAL_PROMPT,
  developerInstructionsRef: Object.freeze({
    kind: "result-resource" as const,
    id: "ri.1",
    revision: 1,
  }),
});
const LEGAL_PERM = Object.freeze({
  ...LEGAL_INSTR,
  permissionProfileRef: Object.freeze({
    kind: "permission-profile" as const,
    id: "pp.1",
    revision: 1,
  }),
});
const LEGAL_MPOL_REF = Object.freeze({
  kind: "memory-policy" as const,
  id: "mp.1",
  revision: 1,
});
const LEGAL_JOIN = Object.freeze({
  ...LEGAL_INSTR,
  memoryPolicyRef: LEGAL_MPOL_REF,
});
const LEGAL_MPOL = Object.freeze({
  ...LEGAL_PERM,
  memoryPolicyRef: LEGAL_MPOL_REF,
});

describe("FX-ITEM-18-037 CharacterSnapshot INSTR+memoryPolicyRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateCharacterSnapshotJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_MPOL_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_PERM_INVALID");
      expect(result.status === "error" && result.code).not.toBe("CHARACTER_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.memoryPolicyRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "metadata",
      "skillRefs",
      "toolRefs",
      "mcpServerRefs",
      "createdAt",
      "updatedAt",
      "promptRef",
      "developerInstructionsRef",
      "memoryPolicyRef",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "character",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.metadata).toEqual({ name: row.expected.name });
    expect(result.value.skillRefs).toEqual([]);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
    expect(result.value.promptRef).toEqual({
      kind: "prompt-template",
      id: row.expected.promptId,
      revision: 1,
    });
    expect(result.value.developerInstructionsRef).toEqual({
      kind: "result-resource",
      id: row.expected.instrId,
      revision: 1,
    });
    expect(result.value.memoryPolicyRef).toEqual({
      kind: "memory-policy",
      id: row.expected.mpolId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "permissionProfileRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "integrityFingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("INSTR twelve-key, PERM thirteen-key, MPOL fourteen-key and PROMPT eleven-key envelopes are independently illegal here", () => {
    expect(validateCharacterSnapshotPromptV1(LEGAL_PROMPT).status).toBe("ok");
    expect(validateCharacterSnapshotInstrV1(LEGAL_INSTR).status).toBe("ok");
    expect(validateCharacterSnapshotPermV1(LEGAL_PERM).status).toBe("ok");
    expect(validateCharacterSnapshotMpolV1(LEGAL_MPOL).status).toBe("ok");
    expect(validateCharacterSnapshotJoinV1(LEGAL_PROMPT)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotJoinV1(LEGAL_INSTR)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotJoinV1(LEGAL_PERM)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotJoinV1(LEGAL_MPOL)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(validateCharacterSnapshotInstrV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    const result = validateCharacterSnapshotJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.memoryPolicyRef).toEqual(LEGAL_MPOL_REF);
    expect(result.value.developerInstructionsRef.id).toBe("ri.1");
  });

  it("memoryPolicyRef.revision=-0 is CHARACTER_INPUT_INVALID", () => {
    expect(
      validateCharacterSnapshotJoinV1({
        ...LEGAL_JOIN,
        memoryPolicyRef: { kind: "memory-policy", id: "mp.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source extracts INSTR and does not invent join codes", () => {
    expect(SOURCE).toContain("validateCharacterSnapshotInstrV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotPermV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotMpolV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotPromptV1");
    expect(SOURCE).not.toContain("validateCharacterSnapshotStampV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("classifySandboxModeV1");
    expect(SOURCE).not.toContain("CHARACTER_JOIN_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_MPOL_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_PERM_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("memory/domain");
    expect(SOURCE).not.toContain("policy/domain");
  });
});
