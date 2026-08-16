import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compilePreparedInputResourceWriteIntentV1 } from "../../src/session/domain/prepared-input-write-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  resourceId?: string;
  role?: string;
  mediaType?: string;
  canonicalJsonUtf8Bytes?: number;
  valueFingerprint?: string;
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepared-input-write-intent";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/prepared-input-write-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/prepared-input-write-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-write", "invalid-bytes", "extra-key"]);

const LEGAL = Object.freeze({
  resourceId: "pfin:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  canonicalJsonUtf8Bytes: 12,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  idempotencyKey: "pfp:input:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});

describe("WO-ITEM-04-007-F compilePreparedInputResourceWriteIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepared-input-write-intent");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compilePreparedInputResourceWriteIntentV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        resourceId: row.expected.resourceId,
        role: row.expected.role,
        mediaType: row.expected.mediaType,
        canonicalJsonUtf8Bytes: row.expected.canonicalJsonUtf8Bytes,
        valueFingerprint: row.expected.valueFingerprint,
        idempotencyKey: row.expected.idempotencyKey,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "resourceId",
      "role",
      "mediaType",
      "canonicalJsonUtf8Bytes",
      "valueFingerprint",
      "idempotencyKey",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, invalid digest, negative zero, and forbidden role extra-key", () => {
    expect(compilePreparedInputResourceWriteIntentV1({})).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(
      compilePreparedInputResourceWriteIntentV1({
        ...LEGAL,
        valueFingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
    expect(
      compilePreparedInputResourceWriteIntentV1({
        ...LEGAL,
        canonicalJsonUtf8Bytes: -0,
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
    expect(
      compilePreparedInputResourceWriteIntentV1({
        ...LEGAL,
        role: "preparation_input",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
  });

  it("source stays a pure domain write intent", () => {
    expect(SOURCE).toContain("compilePreparedInputResourceWriteIntentV1");
    expect(SOURCE).toContain("preparation_input");
    expect(SOURCE).toContain("application/json");
    expect(SOURCE).toContain("RESOURCE_INVALID");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("result-resource.ts");
    expect(SOURCE).not.toContain("prepare-input-receipt.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
  });
});
