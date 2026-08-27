import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { computeExecutionProfileFingerprintV1 } from "../../../src/agent/core/domain/execution-profile-resolution.js";

type Expected = Readonly<{
  status: "ok" | "error";
  hasStrategy?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "profile-fingerprint";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-006";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/execution-profile-fingerprint.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execution-profile-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "default-medium-read-on",
  "default-medium-read-off",
  "worker-low-workspace-on",
  "unknown-preset",
  "extra-key-permissionSnapshot",
  "forbidden-strategy-key",
]);

const LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function canonicalFromInput(input: Record<string, unknown>): Record<string, unknown> {
  if (input.refinement === "on") {
    return {
      preset: input.preset,
      effort: input.effort,
      sandboxMode: input.sandboxMode,
      refinement: "on",
      strategy: "standard",
    };
  }
  return {
    preset: input.preset,
    effort: input.effort,
    sandboxMode: input.sandboxMode,
    refinement: "off",
  };
}

function expectedFingerprint(value: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: LIMITS,
  }));
  if (encoded.status !== "valid") {
    throw new Error("oracle encoder failed");
  }
  const tag = Buffer.from("prologue-agent-execution-profile-v1\0", "utf8");
  return `sha256:${createHash("sha256").update(Buffer.concat([tag, Buffer.from(encoded.bytes)])).digest("hex")}`;
}

describe("WO-ITEM-07-009-A computeExecutionProfileFingerprintV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-006");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("profile-fingerprint");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeExecutionProfileFingerprintV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    const canonical = canonicalFromInput(row.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.profile).toEqual(canonical);
    expect(result.value.profileFingerprint).toBe(expectedFingerprint(canonical));
    expect("strategy" in result.value.profile).toBe(row.expected.hasStrategy === true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.profile)).toBe(true);
  });

  it("on and off fingerprints differ; default and worker differ", () => {
    const base = {
      effort: "medium",
      sandboxMode: "read_only",
    };
    const on = computeExecutionProfileFingerprintV1({
      ...base,
      preset: "default",
      refinement: "on",
    });
    const off = computeExecutionProfileFingerprintV1({
      ...base,
      preset: "default",
      refinement: "off",
    });
    const worker = computeExecutionProfileFingerprintV1({
      ...base,
      preset: "worker",
      refinement: "on",
    });
    expect(on.status).toBe("ok");
    expect(off.status).toBe("ok");
    expect(worker.status).toBe("ok");
    if (on.status !== "ok" || off.status !== "ok" || worker.status !== "ok") return;
    expect(on.value.profileFingerprint).not.toBe(off.value.profileFingerprint);
    expect(on.value.profileFingerprint).not.toBe(worker.value.profileFingerprint);
    expect(computeExecutionProfileFingerprintV1({
      ...base,
      preset: "default",
      refinement: "on",
    })).toEqual(on);
  });

  it("source stays in agent/domain and kernel", () => {
    expect(SOURCE).toContain("computeExecutionProfileFingerprintV1");
    expect(SOURCE).toContain("prologue-agent-execution-profile-v1");
    expect(SOURCE).toContain("encodeCanonicalJsonValueV1");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("65536");
    expect(SOURCE).toContain("262144");
    expect(SOURCE).not.toContain("65_536");
    expect(SOURCE).not.toContain("262_144");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("FRAME");
  });
});
