import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateDataSourceDefinitionCoreV1 } from "../../../src/data-source/core/domain/definition-core.js";
import { validateDataSourceDefinitionPolicyV1 } from "../../../src/data-source/core/domain/definition-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  policyId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-28-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/definition-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/data-source/core/domain/definition-policy.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-limits",
  "extra-connection",
  "missing-policy",
  "missing-core",
  "extra-credential",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_CORE = Object.freeze({
  id: "ds.local",
  enabled: true,
  driverRef: Object.freeze({
    kind: "data-source-driver",
    id: "driver.sqlite",
    revision: 1,
  }),
});
const LEGAL_POLICY_REF = Object.freeze({
  kind: "permission-snapshot",
  id: "policy.ds",
  revision: 1,
});
const LEGAL_POLICY = Object.freeze({
  ...LEGAL_CORE,
  policyProfileRef: LEGAL_POLICY_REF,
});

describe("FX-ITEM-28-010 DataSource definition policy envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-28-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateDataSourceDefinitionPolicyV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.driverRef)).toBe(true);
    expect(Object.isFrozen(result.value.policyProfileRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["id", "enabled", "driverRef", "policyProfileRef"]);
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.enabled).toBe(true);
    expect(result.value.driverRef).toEqual({
      kind: "data-source-driver",
      id: "driver.sqlite",
      revision: 1,
    });
    expect(result.value.policyProfileRef).toEqual({
      kind: "permission-snapshot",
      id: row.expected.policyId,
      revision: 1,
    });
  });

  it("wrong policy kind and -0 revision are DATA_SOURCE_INVALID", () => {
    expect(
      validateDataSourceDefinitionPolicyV1({
        ...LEGAL_CORE,
        policyProfileRef: { kind: "permission", id: "policy.ds", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "DATA_SOURCE_INVALID" });
    expect(
      validateDataSourceDefinitionPolicyV1({
        ...LEGAL_CORE,
        policyProfileRef: { kind: "permission-snapshot", id: "policy.ds", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "DATA_SOURCE_INVALID" });
  });

  it("CORE rejects the four-key envelope that this Domain accepts", () => {
    expect(validateDataSourceDefinitionCoreV1(LEGAL_POLICY)).toEqual({
      status: "error",
      code: "DATA_SOURCE_INVALID",
    });
    const result = validateDataSourceDefinitionPolicyV1(LEGAL_POLICY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.id).toBe("ds.local");
    expect(result.value.policyProfileRef.id).toBe("policy.ds");
  });

  it("source calls CORE and does not wrap 001-A/B or invent policy codes", () => {
    expect(SOURCE).toContain("validateDataSourceDefinitionCoreV1");
    expect(SOURCE).not.toContain("classifyDataSourceStateV1");
    expect(SOURCE).not.toContain("classifyQueryStatementKindV1");
    expect(SOURCE).not.toContain("DATA_SOURCE_POLICY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
