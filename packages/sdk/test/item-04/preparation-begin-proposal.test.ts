import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { proposeProductFunctionPreparationBeginV1 } from "../../src/session/domain/preparation-begin-proposal.js";

type Expected = Readonly<{
  status: "ok" | "error";
  operationRef?: Readonly<{ kind: string; id: string; revision: number }>;
  attemptRef?: Readonly<{ kind: string; id: string; revision: number }>;
  sessionRef?: Readonly<{ kind: string; id: string; revision: number }>;
  operationState?: string;
  attemptState?: string;
  attemptOrdinal?: number;
  preparationStage?: string;
  inputFingerprint?: string;
  createdAtMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-begin-proposal";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-begin-proposal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/preparation-begin-proposal.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-begin", "invalid-now", "extra-key"]);

const LEGAL_INTENT = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});

describe("WO-ITEM-04-004-D proposeProductFunctionPreparationBeginV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-begin-proposal");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = proposeProductFunctionPreparationBeginV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        operationRef: row.expected.operationRef,
        attemptRef: row.expected.attemptRef,
        sessionRef: row.expected.sessionRef,
        operationState: row.expected.operationState,
        attemptState: row.expected.attemptState,
        attemptOrdinal: row.expected.attemptOrdinal,
        preparationStage: row.expected.preparationStage,
        inputFingerprint: row.expected.inputFingerprint,
        createdAtMs: row.expected.createdAtMs,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "operationRef",
      "attemptRef",
      "sessionRef",
      "operationState",
      "attemptState",
      "attemptOrdinal",
      "preparationStage",
      "inputFingerprint",
      "createdAtMs",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, invalid intent, negative zero now, and forbidden execute extra-key", () => {
    expect(proposeProductFunctionPreparationBeginV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      proposeProductFunctionPreparationBeginV1({
        intent: { ...LEGAL_INTENT, operationTotalMs: 0 },
        nowMs: 1000,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      proposeProductFunctionPreparationBeginV1({
        intent: LEGAL_INTENT,
        nowMs: -0,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      proposeProductFunctionPreparationBeginV1({
        intent: LEGAL_INTENT,
        nowMs: 1000,
        execute: true,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain after-record compose", () => {
    expect(SOURCE).toContain("proposeProductFunctionPreparationBeginV1");
    expect(SOURCE).toContain("createOperation");
    expect(SOURCE).toContain("prepare-attempt");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).toContain("product_function");
    expect(SOURCE).not.toContain("operation-service.ts");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
  });
});
