import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { computeMemoryInputFingerprintV1 } from "../../../src/memory/core/domain/input-fingerprint.js";
import { intersectAndPrepareMemoryWriteV1 } from "../../../src/memory/core/domain/owner-cas.js";
import { validateMemoryScopeV1 } from "../../../src/memory/core/domain/scope.js";

type Expected = Readonly<{
  status: "accepted" | "error";
  revision?: number;
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "owner-cas";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/owner-cas.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/owner-cas.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "create-owner",
  "create-character-match",
  "create-character-mismatch",
  "update-revision-conflict",
  "update-success",
  "extra-key-ownerFingerprint",
]);

describe("WO-ITEM-19-001-OWNER intersectAndPrepareMemoryWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("owner-cas");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectAndPrepareMemoryWriteV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(result.revision).toBe(row.expected.revision);
    expect(result.state).toBe("active");
    expect(result.persistIntent.revision).toBe(row.expected.revision);
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
    expect(Object.isFrozen(result.owner)).toBe(true);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
  });

  it("create fingerprint matches 001-INPUT and oversized content is MEMORY_CONTENT_TOO_LARGE", () => {
    const create = {
      kind: "note",
      content: { kind: "inline", text: "hello" },
      retention: { kind: "keep" },
      idempotencyKey: "mem:create:fp",
    };
    const scope = { kind: "owner" as const };
    const accepted = intersectAndPrepareMemoryWriteV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "create",
      scope,
      create,
    });
    expect(accepted.status).toBe("accepted");
    if (accepted.status !== "accepted") return;
    const hashed = computeMemoryInputFingerprintV1({
      command: "create",
      scope,
      kind: create.kind,
      content: create.content,
      retention: create.retention,
    });
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;
    expect(accepted.inputFingerprint).toBe(hashed.value.inputFingerprint);

    expect(
      intersectAndPrepareMemoryWriteV1({
        runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
        command: "create",
        scope,
        create: {
          ...create,
          content: { kind: "inline", text: "a".repeat(16385) },
        },
      }),
    ).toEqual({ status: "error", code: "MEMORY_CONTENT_TOO_LARGE" });
  });

  it("source stays in memory/domain and does not persist", () => {
    expect(SOURCE).toContain("intersectAndPrepareMemoryWriteV1");
    expect(SOURCE).toContain("computeMemoryInputFingerprintV1");
    expect(SOURCE).toContain("validateMemoryScopeV1");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(validateMemoryScopeV1({ kind: "owner" }).status).toBe("ok");
  });
});
