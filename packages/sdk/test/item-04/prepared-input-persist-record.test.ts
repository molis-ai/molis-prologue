import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compilePreparedInputResourcePersistRecordV1 } from "../../src/session/domain/prepared-input-persist-record.js";

type Expected = Readonly<{
  status: "ok" | "error";
  resourceId?: string;
  role?: string;
  kind?: string;
  mediaType?: string;
  byteLength?: number;
  contentDigest?: string;
  valueFingerprint?: string;
  lineage?: readonly unknown[];
  producedByAttemptRef?: Readonly<{ kind: string; id: string; revision: number }>;
  retention?: Readonly<{ kind: string }>;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepared-input-persist-record";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/prepared-input-persist-record.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/prepared-input-persist-record.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-persist", "length-mismatch", "extra-key"]);

const LEGAL = Object.freeze({
  resourceId: "pfin:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  sourceHex: "7b7d",
  attemptRef: Object.freeze({ kind: "attempt", id: "att-1", revision: 1 }),
});

describe("WO-ITEM-04-007-G compilePreparedInputResourcePersistRecordV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepared-input-persist-record");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compilePreparedInputResourcePersistRecordV1(row.input);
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
        kind: row.expected.kind,
        mediaType: row.expected.mediaType,
        byteLength: row.expected.byteLength,
        contentDigest: row.expected.contentDigest,
        valueFingerprint: row.expected.valueFingerprint,
        lineage: row.expected.lineage,
        producedByAttemptRef: row.expected.producedByAttemptRef,
        retention: row.expected.retention,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "resourceId",
      "role",
      "kind",
      "mediaType",
      "byteLength",
      "contentDigest",
      "valueFingerprint",
      "lineage",
      "producedByAttemptRef",
      "retention",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.lineage)).toBe(true);
    expect(Object.isFrozen(result.value.producedByAttemptRef)).toBe(true);
    expect(Object.isFrozen(result.value.retention)).toBe(true);
  });

  it("rejects missing field, uppercase hex, zero bytes, and forbidden source extra-key", () => {
    expect(compilePreparedInputResourcePersistRecordV1({})).toEqual({
      status: "error",
      code: "RESOURCE_INVALID",
    });
    expect(
      compilePreparedInputResourcePersistRecordV1({
        ...LEGAL,
        sourceHex: "7B7D",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
    expect(
      compilePreparedInputResourcePersistRecordV1({
        ...LEGAL,
        canonicalJsonUtf8Bytes: 0,
        sourceHex: "",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
    expect(
      compilePreparedInputResourcePersistRecordV1({
        ...LEGAL,
        source: "body",
      }),
    ).toEqual({ status: "error", code: "RESOURCE_INVALID" });
  });

  it("source stays a pure domain persist record", () => {
    expect(SOURCE).toContain("compilePreparedInputResourcePersistRecordV1");
    expect(SOURCE).toContain("RESOURCE_INVALID");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("16777216");
    expect(SOURCE).toContain("preparation_input");
    expect(SOURCE).not.toContain("result-resource.ts");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("16_777_216");
  });
});
