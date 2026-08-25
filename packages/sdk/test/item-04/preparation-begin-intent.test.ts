import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileProductFunctionPreparationBeginIntentV1 } from "../../src/session/core/domain/operation-preparation.js";

type Expected = Readonly<{
  status: "ok" | "error";
  schemaVersion?: number;
  kind?: string;
  sessionRef?: Readonly<{ kind: string; id: string; revision: number }>;
  operationId?: string;
  attemptId?: string;
  commandFingerprint?: string;
  inputValueFingerprint?: string;
  operationTotalMs?: number;
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-begin-intent";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-begin-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-preparation.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-begin", "invalid-total", "extra-key"]);

const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session", id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});

describe("WO-ITEM-04-004-C compileProductFunctionPreparationBeginIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-begin-intent");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileProductFunctionPreparationBeginIntentV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: row.expected.schemaVersion,
        kind: row.expected.kind,
        sessionRef: row.expected.sessionRef,
        operationId: row.expected.operationId,
        attemptId: row.expected.attemptId,
        commandFingerprint: row.expected.commandFingerprint,
        inputValueFingerprint: row.expected.inputValueFingerprint,
        operationTotalMs: row.expected.operationTotalMs,
        idempotencyKey: row.expected.idempotencyKey,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "kind",
      "sessionRef",
      "operationId",
      "attemptId",
      "commandFingerprint",
      "inputValueFingerprint",
      "operationTotalMs",
      "idempotencyKey",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
  });

  it("rejects missing field, wrong ref kind, overflow total, and forbidden execute extra-key", () => {
    expect(compileProductFunctionPreparationBeginIntentV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      compileProductFunctionPreparationBeginIntentV1({
        ...LEGAL,
        sessionRef: { kind: "operation", id: "sess-1", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      compileProductFunctionPreparationBeginIntentV1({
        ...LEGAL,
        operationTotalMs: 900001,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      compileProductFunctionPreparationBeginIntentV1({
        ...LEGAL,
        execute: true,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain begin intent", () => {
    expect(SOURCE).toContain("compileProductFunctionPreparationBeginIntentV1");
    expect(SOURCE).toContain("product_function");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).toContain("canonicalExactRefBytes");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).toContain("900000");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("operation-service.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("900_000");
  });
});
