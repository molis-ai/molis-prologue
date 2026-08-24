import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  APPLY_SANDBOX_TTL_MS_MAX,
  APPLY_SANDBOX_TTL_MS_MIN,
  compileApplySandboxIntentV1,
} from "../../../src/policy/core/domain/apply-sandbox-intent.js";
import { classifySandboxModeV1 } from "../../../src/policy/core/domain/sandbox-mode.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "apply-sandbox-intent";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-12/apply-sandbox-intent.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/apply-sandbox-intent.ts", import.meta.url),
  "utf8",
);
const MODE_SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/sandbox-mode.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-workspace-write",
  "ttl-max",
  "ttl-over",
  "extra-key",
  "origin-forbidden",
]);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function expectedValue(input: Record<string, unknown>) {
  const mode = classifySandboxModeV1({ sandboxMode: input.mode });
  if (mode.status !== "ok") throw new Error("mode");
  return {
    schemaVersion: 1 as const,
    rootRef: input.rootRef,
    mode: mode.value.sandboxMode,
    expectedCapabilityDigest: input.expectedCapabilityDigest,
    ttlMs: input.ttlMs,
    idempotencyKey: input.idempotencyKey,
  };
}

describe("WO-ITEM-12-005-A compileApplySandboxIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(APPLY_SANDBOX_TTL_MS_MIN).toBe(1);
    expect(APPLY_SANDBOX_TTL_MS_MAX).toBe(300000);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("apply-sandbox-intent");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileApplySandboxIntentV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "SANDBOX_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedValue(row.input),
    });
  });

  it("hyphen mode, zero ttl, and lease extra-key stay invalid", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(compileApplySandboxIntentV1({
      ...legal,
      mode: "read-only",
    })).toEqual({
      status: "error",
      code: "SANDBOX_INPUT_INVALID",
    });
    expect(compileApplySandboxIntentV1({
      ...legal,
      ttlMs: 0,
    })).toEqual({
      status: "error",
      code: "SANDBOX_INPUT_INVALID",
    });
    expect(compileApplySandboxIntentV1({
      ...legal,
      expectedCapabilityDigest: DIGEST,
      lease: "x",
    })).toEqual({
      status: "error",
      code: "SANDBOX_INPUT_INVALID",
    });
  });

  it("source composes 001-A and stays off Host", () => {
    expect(SOURCE).toContain("compileApplySandboxIntentV1");
    expect(SOURCE).toContain("classifySandboxModeV1");
    expect(SOURCE).toContain("validateExactRef");
    expect(SOURCE).toContain("SANDBOX_INPUT_INVALID");
    expect(SOURCE).not.toContain("SANDBOX_MODE_UNSUPPORTED");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(MODE_SOURCE).not.toContain("compileApplySandboxIntentV1");
  });
});
