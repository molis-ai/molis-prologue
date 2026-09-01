import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileContractSemanticValidatorDescriptorV1 } from "../../src/function/core/domain/contract.js";
import type { ContractSchemaError } from "../../src/function/core/domain/contract.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "compile-semantic-validator-descriptor";
  input: Record<string, unknown>;
  expected: Readonly<{ code: "CONTRACT_INVALID"; issue: "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID" }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-066";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/semantic-validator-descriptor.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/contract.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  kind: "output_only_v1" as const,
  key: "invoice-v1",
  version: "1",
  fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
});

function capture(run: () => unknown): ContractSchemaError {
  try {
    run();
  } catch (error) {
    return error as ContractSchemaError;
  }
  throw new Error("expected CONTRACT_INVALID");
}

describe("WO-ITEM-05-001-C compileContractSemanticValidatorDescriptorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-066");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_INVALID", () => {
    const error = capture(() => compileContractSemanticValidatorDescriptorV1(FIXTURE.cases[0]?.input));
    expect(error.code).toBe("CONTRACT_INVALID");
    expect(error.issueRefs).toEqual([
      { code: "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", path: "/bindingKind" },
    ]);
  });

  it("accepts a four-key output_only descriptor", () => {
    const compiled = compileContractSemanticValidatorDescriptorV1(LEGAL);
    expect(compiled).toEqual(LEGAL);
    expect(Object.keys(compiled)).toEqual(["kind", "key", "version", "fingerprint"]);
    expect(Object.isFrozen(compiled)).toBe(true);
  });

  it("rejects an illegal kind as CONTRACT_INVALID", () => {
    const error = capture(() => compileContractSemanticValidatorDescriptorV1({
      ...LEGAL,
      kind: "prompt_builder_v1",
    }));
    expect(error.code).toBe("CONTRACT_INVALID");
    expect(error.issueRefs[0]?.code).toBe("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID");
    expect(error.issueRefs[0]?.path).toBe("/kind");
  });

  it("source exports the wrapper without a second parser", () => {
    const wrapper = SOURCE.slice(SOURCE.indexOf("export function compileContractSemanticValidatorDescriptorV1"));
    expect(wrapper).toContain("parseSemanticValidator(input, \"\")");
    expect(wrapper).toContain("mapCompileError");
    expect(wrapper).not.toContain("callContext");
    expect(wrapper).not.toContain("10_000");
    expect(wrapper).not.toContain("1_000");
    expect((SOURCE.match(/function parseSemanticValidator/g) ?? []).length).toBe(1);
  });
});
