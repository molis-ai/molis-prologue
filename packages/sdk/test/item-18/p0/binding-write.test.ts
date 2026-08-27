import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterBindingWriteV1 } from "../../../src/character/core/domain/binding-write.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/binding-write.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/binding-write.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "replace-available",
  "extra-key",
  "missing-target",
  "stale-target",
  "denied-target",
  "extra-resolved",
] as const;
const FINGERPRINT = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("FX-ITEM-18-025 replaceBindings persist-intent", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectAndPrepareCharacterBindingWriteV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "accepted") throw new Error("expected accepted");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
    expect(result.revision).toBe(row.expected.revision);
    expect(result.state).toBe("active");
    expect(result.persistIntent.command).toBe("replaceBindings");
    expect(result.persistIntent.revision).toBe(row.expected.revision);
  });

  it("disabled target maps to CHARACTER_BINDING_DENIED", () => {
    const result = intersectAndPrepareCharacterBindingWriteV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "replaceBindings",
      replaceBindings: {
        characterRef: { kind: "character", id: "c1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: "bind.1",
        bindings: {
          skillRefs: [{ kind: "skill", id: "sk.1", revision: 1 }],
          toolRefs: [],
          mcpServerRefs: [],
        },
      },
      current: {
        owner: { appId: "app.1", ownerSubjectId: "user.1" },
        revision: 1,
        state: "active",
      },
      resolvedTargets: [
        {
          ref: { kind: "skill", id: "sk.1", revision: 1 },
          availability: "disabled",
          fingerprint: FINGERPRINT,
        },
      ],
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_BINDING_DENIED" });
  });

  it("same key same fingerprint replays without bumping revision", () => {
    const seed = {
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "replaceBindings",
      replaceBindings: {
        characterRef: { kind: "character", id: "c1", revision: 1 },
        expectedRevision: 1,
        idempotencyKey: "bind.1",
        bindings: {
          skillRefs: [{ kind: "skill", id: "sk.1", revision: 1 }],
          toolRefs: [],
          mcpServerRefs: [],
        },
      },
      current: {
        owner: { appId: "app.1", ownerSubjectId: "user.1" },
        revision: 1,
        state: "active",
      },
      resolvedTargets: [
        {
          ref: { kind: "skill", id: "sk.1", revision: 1 },
          availability: "available",
          fingerprint: FINGERPRINT,
        },
      ],
    };
    const first = intersectAndPrepareCharacterBindingWriteV1(seed);
    expect(first.status).toBe("accepted");
    if (first.status !== "accepted") return;
    const replay = intersectAndPrepareCharacterBindingWriteV1({
      ...seed,
      replaceBindings: {
        ...seed.replaceBindings,
        expectedRevision: 2,
      },
      current: {
        ...seed.current,
        revision: 2,
        inputFingerprint: first.inputFingerprint,
        lastIdempotencyKey: "bind.1",
      },
    });
    expect(replay.status).toBe("accepted");
    if (replay.status !== "accepted") return;
    expect(replay.revision).toBe(2);
    expect(replay.persistIntent.revision).toBe(2);
    expect(replay.inputFingerprint).toBe(first.inputFingerprint);
  });

  it("expectedRevision mismatch is CHARACTER_STALE_REVISION", () => {
    const result = intersectAndPrepareCharacterBindingWriteV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "replaceBindings",
      replaceBindings: {
        characterRef: { kind: "character", id: "c1", revision: 1 },
        expectedRevision: 2,
        idempotencyKey: "bind.1",
        bindings: { skillRefs: [], toolRefs: [], mcpServerRefs: [] },
      },
      current: {
        owner: { appId: "app.1", ownerSubjectId: "user.1" },
        revision: 1,
        state: "active",
      },
      resolvedTargets: [],
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_STALE_REVISION" });
  });

  it("source calls 001-C and stays domain-only", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterBindingWriteV1");
    expect(SOURCE).toContain("classifyCharacterBindingAvailabilityV1");
    expect(SOURCE).toContain("classifyCharacterStateV1");
    expect(SOURCE).toContain("prologue.character.bindings.v1");
    expect(SOURCE).not.toContain("readFile");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain('from "../../memory');
    expect(SOURCE).not.toContain('from "../../skill');
    expect(SOURCE).not.toContain('from "../../tool');
    expect(SOURCE).not.toMatch(/_\d/);
  });
});
