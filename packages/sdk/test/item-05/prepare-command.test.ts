import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPrepareCommandV1 } from "../../src/function/core/domain/prepare-command.js";

type Expected = Readonly<{
  status: "ok" | "error";
  commandFingerprint?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-command";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-command.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-command.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-command",
  "invalid-digest",
  "invalid-ref-kind",
  "extra-key",
]);

describe("WO-ITEM-05-007-B digestProductFunctionPrepareCommandV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-command");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = digestProductFunctionPrepareCommandV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { commandFingerprint: row.expected.commandFingerprint },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["commandFingerprint"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty refs, and forbidden fingerprint extra-key", () => {
    expect(digestProductFunctionPrepareCommandV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPrepareCommandV1({
        ownerNamespaceDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        sessionRef: { kind: "session", id: "sess-1", revision: 1 },
        functionRef: { kind: "product-function", id: "fn-1", revision: 1 },
        inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        inputValidationReceiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPrepareCommandV1");
    expect(SOURCE).toContain("prologue-product-function-prepare-command-v1");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).not.toContain("FUNCTION_PREPARE_KEY_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("prepare-key.ts");
    expect(SOURCE).not.toContain("product-function.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
