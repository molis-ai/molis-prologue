import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalExactRefBytes } from "../../src/admin/core/domain/exact-ref.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { projectFrozenModelToolsForCallV1 } from "../../src/model/core/domain/frozen-model-tools.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "project";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt";
    code?: string;
    count?: number;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-054";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/frozen-model-tools.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/frozen-model-tools.ts", import.meta.url),
  "utf8",
);

const CASE_IDS = [
  "project-ok",
  "extra-origin",
  "extra-execute",
  "extra-attachment",
  "schema-stale",
  "ref-stale",
  "missing-bundle",
  "empty-tools",
  "exact-tool-absent",
  "exact-tool-ok",
] as const;

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOOL_REF = Object.freeze({ kind: "tool" as const, id: "tool:search", revision: 1 });
const BUNDLE_REF = Object.freeze({
  kind: "frozen-resource-bundle" as const,
  id: "bundle:item03-tools",
  revision: 1,
});
const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "toolDefinitionsFingerprint",
  "bundleRef",
  "receiptDigest",
  "count",
] as const);

const TEXT_ENCODER = new TextEncoder();

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  output[0] = (value.byteLength >>> 24) & 0xff;
  output[1] = (value.byteLength >>> 16) & 0xff;
  output[2] = (value.byteLength >>> 8) & 0xff;
  output[3] = value.byteLength & 0xff;
  output.set(value, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function legalTool(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    ref: TOOL_REF,
    name: "search",
    description: "find files",
    inputSchemaFingerprint: DIGEST,
    outputSchemaFingerprint: OTHER,
    ...overrides,
  });
}

function legalEntry() {
  return Object.freeze({
    ref: TOOL_REF,
    revision: 1,
    name: "search",
    description: "find files",
    inputSchemaFingerprint: DIGEST,
    outputSchemaFingerprint: OTHER,
    snapshotDigest: DIGEST,
    useDigest: OTHER,
  });
}

function legalBundle() {
  return Object.freeze({
    schemaVersion: 1 as const,
    bundleRef: BUNDLE_REF,
    receiptDigest: DIGEST,
    capabilityContextDigest: OTHER,
    entries: Object.freeze([legalEntry()]),
  });
}

function expectedFingerprint(): `sha256:${string}` {
  return sha256Digest(concat([
    utf8("prologue-model-call-tools-v1\0"),
    frame(utf8("1")),
    frame(canonicalExactRefBytes(TOOL_REF, "tool")),
    frame(utf8("search")),
    frame(utf8("find files")),
    frame(utf8(DIGEST)),
  ]));
}

function buildInput(row: FixtureCase): unknown {
  if (row.input.kind === "missing-bundle") {
    return Object.freeze({ tools: Object.freeze([legalTool()]) });
  }
  if (row.input.kind === "empty-tools") {
    return Object.freeze({
      bundle: legalBundle(),
      tools: Object.freeze([]),
    });
  }
  const envelope: Record<string, unknown> = {
    bundle: legalBundle(),
    tools: Object.freeze([
      row.input.kind === "schema-stale"
        ? legalTool({ inputSchemaFingerprint: OTHER })
        : row.input.kind === "ref-stale"
        ? legalTool({ ref: Object.freeze({ kind: "tool" as const, id: "tool:other", revision: 1 }) })
        : legalTool(),
    ]),
  };
  if (row.input.origin === true) envelope.origin = true;
  if (row.input.execute === true) envelope.execute = true;
  if (row.input.attachment === true) envelope.attachment = true;
  if (row.input.exact === true) {
    envelope.toolChoice = Object.freeze({ kind: "exact_tool", toolRef: TOOL_REF });
  }
  if (row.input.exactMissing === true) {
    envelope.toolChoice = Object.freeze({
      kind: "exact_tool",
      toolRef: Object.freeze({ kind: "tool" as const, id: "tool:missing", revision: 1 }),
    });
  }
  return envelope;
}

describe("FX-ITEM-03-054 frozen model tool consume", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-054");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    try {
      const result = projectFrozenModelToolsForCallV1(buildInput(row));
      expect(row.expected.code).toBeUndefined();
      expect(Object.keys(result)).toEqual([...RECEIPT_KEYS]);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.schemaVersion).toBe(1);
      expect(result.count).toBe(row.expected.count);
      expect(result.bundleRef).toEqual(BUNDLE_REF);
      expect(result.receiptDigest).toBe(DIGEST);
      expect(result.toolDefinitionsFingerprint).toBe(expectedFingerprint());
      const encoded = JSON.stringify(result);
      expect(encoded).not.toContain("/Users/");
      expect(encoded).not.toContain("callback");
      expect(encoded).not.toContain("execute");
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String((error as { code?: unknown }).code)
          : "UNKNOWN";
      expect(code).toBe(row.expected.code);
    }
  });

  it("source stays a Domain consume adapter", () => {
    expect(SOURCE).toContain("projectFrozenModelToolsForCallV1");
    expect(SOURCE).toContain("prologue-model-call-tools-v1");
    expect(SOURCE).toContain("MODEL_TOOL_DEFINITION_STALE");
    expect(SOURCE).not.toContain("freezeModelToolBundleV1");
    expect(SOURCE).not.toContain("tool/application");
    expect(SOURCE).not.toContain("call-model");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("FX-ITEM-03-022");
    expect(SOURCE).not.toContain("010-H");
    expect(SOURCE).not.toContain("010-L");
  });
});
