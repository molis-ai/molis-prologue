import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyModelAvailabilityV1 } from "../../src/model/extensions/availability/domain/availability.js";

type Expected = Readonly<{
  state?: string;
  reasonCode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/availability-classify-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/extensions/availability/domain/availability.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "eligible",
  "model_revision_missing",
  "credential_missing",
  "adapter_not_attached",
  "model_disabled",
  "provider_binding_invalid",
  "credential_reauth_required",
  "credential_unavailable",
  "credential_provider_mismatch",
  "adapter_descriptor_mismatch",
  "source_contract_violation",
  "model_source_unavailable",
  "credential_source_unavailable",
  "attachment_source_unavailable",
  "unknown-outcome",
  "extra-key",
] as const;

describe("FX-ITEM-03-010 availability classify", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.code) {
      expect(() => classifyModelAvailabilityV1(row.input)).toThrowError(
        expect.objectContaining({
          name: "ModelDomainError",
          code: "MODEL_INPUT_INVALID",
          message: "MODEL_INPUT_INVALID",
        }),
      );
      return;
    }
    const classified = classifyModelAvailabilityV1(row.input);
    expect(Object.isFrozen(classified)).toBe(true);
    expect(classified.state).toBe(row.expected.state);
    expect(classified.reasonCode).toBe(row.expected.reasonCode);
    if (classified.state === "ready") {
      expect(classified.reasonCode).toBe("configuration_ready");
    }
  });

  it("does not read object getters", () => {
    let gets = 0;
    const input = new Proxy(
      { outcome: "eligible" },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const classified = classifyModelAvailabilityV1(input);
    expect(gets).toBe(0);
    expect(classified.state).toBe("ready");
  });

  it("source stays domain-only", () => {
    expect(SOURCE).toContain("classifyModelAvailabilityV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("ClockPort");
    expect(SOURCE).not.toContain("inspect(");
    expect(SOURCE).not.toContain("createModelAvailabilityService");
    expect(SOURCE).not.toContain("resolveUseLease");
    expect(SOURCE).not.toContain("runtime.models");
  });
});
