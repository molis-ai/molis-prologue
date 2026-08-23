import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStructuredOutputServiceV1 } from "../../src/model/application/structured-output-service.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "finalize" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    status?: "valid";
    code?: string;
    validateCount: number;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-062";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/structured-output-validate.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/application/structured-output-service.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = [
  "validate-once",
  "factory-missing-contracts",
  "extra-value",
  "validate-throw",
] as const;
const RESOURCE = Object.freeze({
  kind: "result-resource" as const,
  id: "res:item03-output",
  revision: 1,
});

function createScripted(options: { validateThrows?: boolean } = {}): {
  contracts: { validate(input: unknown): Promise<unknown> };
  snapshot: () => Readonly<{ validate: number; validated: unknown }>;
} {
  const counts = { validate: 0 };
  let validated: unknown;
  return {
    contracts: {
      async validate(input: unknown) {
        counts.validate += 1;
        validated = input;
        if (options.validateThrows) throw new Error("contracts");
        return Object.freeze({ schemaVersion: 1 as const });
      },
    },
    snapshot: () => Object.freeze({ validate: counts.validate, validated }),
  };
}

function factoryInput(
  row: FixtureCase,
  scripted: ReturnType<typeof createScripted>,
): unknown {
  if (row.input.missingContracts === true) {
    return Object.freeze({});
  }
  return Object.freeze({ contracts: scripted.contracts });
}

function finalizeInput(row: FixtureCase): unknown {
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    resultRef: RESOURCE,
  };
  if (row.input.value === true) envelope.value = true;
  return envelope;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  validate: number;
  validated: unknown;
}> {
  const scripted = createScripted({
    validateThrows: row.input.validateThrows === true,
  });
  try {
    if (row.operation === "factory") {
      createStructuredOutputServiceV1(factoryInput(row, scripted));
      return { validate: scripted.snapshot().validate, validated: scripted.snapshot().validated };
    }
    const service = createStructuredOutputServiceV1({
      contracts: scripted.contracts,
    });
    const result = await service.finalize(finalizeInput(row));
    const snap = scripted.snapshot();
    return { result, validate: snap.validate, validated: snap.validated };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    const snap = scripted.snapshot();
    return { error: { code }, validate: snap.validate, validated: snap.validated };
  }
}

describe("FX-ITEM-03-062 leftover contracts.validate", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-062");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.validate).toBe(row.expected.validateCount);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.result).toBeUndefined();
      return;
    }
    expect(observed.error).toBeUndefined();
    expect(Object.isFrozen(observed.result)).toBe(true);
    expect(observed.result).toEqual(Object.freeze({
      schemaVersion: 1,
      status: "valid",
    }));
    expect(observed.validated).toEqual(Object.freeze({
      schemaVersion: 1,
      kind: "output-contract",
      resultRef: RESOURCE,
    }));
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("authorization");
    expect(encoded).not.toContain("callback");
  });

  it("source stays a ModelCall output adapter", () => {
    expect(SOURCE).toContain("createStructuredOutputServiceV1");
    expect(SOURCE).toContain("validate");
    expect(SOURCE).toContain("resultRef");
    expect(SOURCE).not.toContain("schema-validation");
    expect(SOURCE).not.toContain("compiled-schema-validation");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("011-A");
    expect(SOURCE).not.toContain("FX-ITEM-03-007");
    expect(SOURCE).not.toContain("FX-ITEM-03-022");
  });
});
