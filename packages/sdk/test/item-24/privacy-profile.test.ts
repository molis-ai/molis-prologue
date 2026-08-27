import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyPrivacyProfileV1 } from "../../src/observability/core/domain/privacy-profile.js";

type Expected = Readonly<{
  status: "ok" | "error";
  privacy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "privacy-profile";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-24-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/privacy-profile.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/observability/core/domain/privacy-profile.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["standard", "private", "unknown-literal", "extra-key"]);

describe("WO-ITEM-24-001-C classifyPrivacyProfileV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-24-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("privacy-profile");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyPrivacyProfileV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { privacy: row.expected.privacy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["privacy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden event extra-key", () => {
    expect(classifyPrivacyProfileV1({})).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(classifyPrivacyProfileV1({ privacy: "" })).toEqual({
      status: "error",
      code: "OBS_EVENT_INVALID",
    });
    expect(
      classifyPrivacyProfileV1({
        privacy: "private",
        event: {},
      }),
    ).toEqual({ status: "error", code: "OBS_EVENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyPrivacyProfileV1");
    expect(SOURCE).toContain("standard");
    expect(SOURCE).toContain("private");
    expect(SOURCE).toContain("OBS_EVENT_INVALID");
    expect(SOURCE).not.toContain("OBS_PRIVACY_INVALID");
    expect(SOURCE).not.toContain("OBS_PAYLOAD_REDACTED");
    expect(SOURCE).not.toContain("schemas");
    expect(SOURCE).not.toContain("secret-scan");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
