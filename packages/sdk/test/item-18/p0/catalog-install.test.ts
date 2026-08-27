import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { intersectAndPrepareCharacterCatalogInstallV1 } from "../../../src/character/core/domain/catalog-install.js";
import { intersectAndPrepareCharacterWriteV1 } from "../../../src/character/core/domain/owner-cas.js";

type Expected = Readonly<{
  status: "accepted" | "error";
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
  fixtureId: "FX-ITEM-18-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/catalog-install.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/catalog-install.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-install",
  "extra-key",
  "digest-mismatch",
  "latest-id",
  "missing-draft",
  "extra-callback",
] as const;
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("FX-ITEM-18-027 catalog install persist-intent", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = intersectAndPrepareCharacterCatalogInstallV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "accepted") throw new Error("expected accepted");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.persistIntent)).toBe(true);
    expect(result.revision).toBe(1);
    expect(result.state).toBe("active");
    expect(result.persistIntent.command).toBe("create");
    expect(result.persistIntent.revision).toBe(1);
    expect(result.contentDigest).toBe(DIGEST);
    expect(result.catalogEntryRef).toEqual({
      kind: "character-catalog-entry",
      id: "guide.1",
      revision: 1,
    });
    expect(result.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.persistIntent.inputFingerprint).toBe(result.inputFingerprint);
  });

  it("safeMetadata.name mismatch is CHARACTER_CATALOG_ENTRY_INVALID", () => {
    const result = intersectAndPrepareCharacterCatalogInstallV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "install",
      install: {
        catalogEntryRef: { kind: "character-catalog-entry", id: "guide.1", revision: 1 },
        expectedDigest: DIGEST,
        idempotencyKey: "catalog:i:1",
      },
      catalogEntry: {
        ref: { kind: "character-catalog-entry", id: "guide.1", revision: 1 },
        semanticVersion: "1.0.0",
        safeMetadata: { name: "Guide" },
        draft: {
          name: "Other",
          skillRefs: [],
          toolRefs: [],
          mcpServerRefs: [],
        },
        contentDigest: DIGEST,
        provenance: "prologue-house",
        licenseId: "Apache-2.0",
      },
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_CATALOG_ENTRY_INVALID" });
  });

  it("delegates fingerprint to 001-OWNER create", () => {
    const accepted = intersectAndPrepareCharacterCatalogInstallV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "install",
      install: {
        catalogEntryRef: { kind: "character-catalog-entry", id: "guide.1", revision: 1 },
        expectedDigest: DIGEST,
        idempotencyKey: "catalog:i:1",
      },
      catalogEntry: {
        ref: { kind: "character-catalog-entry", id: "guide.1", revision: 1 },
        semanticVersion: "1.0.0",
        safeMetadata: { name: "Guide" },
        draft: {
          name: "Guide",
          skillRefs: [],
          toolRefs: [],
          mcpServerRefs: [],
        },
        contentDigest: DIGEST,
        provenance: "prologue-house",
        licenseId: "Apache-2.0",
      },
    });
    expect(accepted.status).toBe("accepted");
    if (accepted.status !== "accepted") return;
    const owner = intersectAndPrepareCharacterWriteV1({
      runtimeOwner: { appId: "app.1", ownerSubjectId: "user.1" },
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "catalog:i:1",
      },
    });
    expect(owner.status).toBe("accepted");
    if (owner.status !== "accepted") return;
    expect(accepted.inputFingerprint).toBe(owner.inputFingerprint);
    expect(accepted.persistIntent).toEqual(owner.persistIntent);
  });

  it("source calls 001-OWNER and does not invent digest or I/O", () => {
    expect(SOURCE).toContain("intersectAndPrepareCharacterWriteV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("readFile");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../memory");
    expect(SOURCE).not.toContain("from \"../../skill");
  });
});
