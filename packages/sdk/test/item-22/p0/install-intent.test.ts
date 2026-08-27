import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePluginInstallIntentCoreV1 } from "../../../src/plugin/core/domain/install-intent.js";
import { validatePluginManifestIdentityV1 } from "../../../src/plugin/core/domain/manifest-identity.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  policyRevision?: string;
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
  fixtureId: "FX-ITEM-22-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-22/install-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/plugin/core/domain/install-intent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-diff",
  "missing-ref",
  "missing-expiry",
  "wrong-kind",
  "extra-root",
  "empty-expiry",
] as const;

const LEGAL_ID = Object.freeze({
  schemaVersion: "1",
  id: "plugin.local",
  version: "1.0.0",
});

const LEGAL_TICKET = Object.freeze({
  ref: Object.freeze({
    kind: "plugin-install-intent",
    id: "plug.intent.1",
    revision: 1,
  }),
  policyRevision: "pol.1",
  expiresAt: "exp.1",
});

describe("FX-ITEM-22-014 Plugin install intent core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-22-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validatePluginInstallIntentCoreV1(row.input);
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
    expect(Object.keys(result.value)).toEqual(["ref", "policyRevision", "expiresAt"]);
    expect(result.value.ref).toEqual({
      kind: "plugin-install-intent",
      id: row.expected.intentId,
      revision: 1,
    });
    expect(result.value.policyRevision).toBe(row.expected.policyRevision);
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
  });

  it("ID three-key envelope is independently illegal here", () => {
    expect(validatePluginManifestIdentityV1(LEGAL_ID).status).toBe("ok");
    expect(validatePluginInstallIntentCoreV1(LEGAL_ID)).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    expect(validatePluginManifestIdentityV1(LEGAL_TICKET)).toEqual({
      status: "error",
      code: "PLUGIN_INVALID_MANIFEST",
    });
    const result = validatePluginInstallIntentCoreV1(LEGAL_TICKET);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("plug.intent.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("ref.revision=-0 is PLUGIN_INVALID_MANIFEST", () => {
    expect(
      validatePluginInstallIntentCoreV1({
        ...LEGAL_TICKET,
        ref: { kind: "plugin-install-intent", id: "plug.intent.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "PLUGIN_INVALID_MANIFEST" });
  });

  it("source does not call ID/REQ or invent intent codes", () => {
    expect(SOURCE).not.toContain("validatePluginManifestIdentityV1");
    expect(SOURCE).not.toContain("validatePluginSecretRequirementV1");
    expect(SOURCE).not.toContain("classifyPluginSecretKindV1");
    expect(SOURCE).not.toContain("PLUGIN_INTENT_INVALID");
    expect(SOURCE).not.toContain("PLUGIN_INTENT_EXPIRED");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
