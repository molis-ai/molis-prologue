import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMemoryContentV1 } from "../../../src/memory/core/domain/content.js";
import { validateMemorySnapshotContentV1 } from "../../../src/memory/core/domain/snapshot-content.js";
import { validateMemorySnapshotStampV1 } from "../../../src/memory/core/domain/snapshot-stamp.js";
import { validateMemorySnapshotTagsV1 } from "../../../src/memory/core/domain/snapshot-tags.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  state?: string;
  revision?: number;
  scopeKind?: string;
  createdAt?: string;
  updatedAt?: string;
  tags?: readonly string[];
  contentKind?: "inline" | "resource";
  contentText?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-19/memory-snapshot-content.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/snapshot-content.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-kind",
  "missing-content",
  "missing-tags",
  "extra-owner",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_SCOPE = Object.freeze({ kind: "owner" });
const LEGAL_STAMP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
  state: "active",
  revision: 1,
  scope: LEGAL_SCOPE,
  artifactRefs: Object.freeze([]),
  createdAt: "created.1",
  updatedAt: "updated.1",
});
const LEGAL_TAGS = Object.freeze({
  ...LEGAL_STAMP,
  tags: Object.freeze([]),
});
const LEGAL_INLINE = Object.freeze({ kind: "inline" as const, text: "" });
const LEGAL_RESOURCE = Object.freeze({
  kind: "resource" as const,
  ref: Object.freeze({ kind: "result-resource" as const, id: "res.1", revision: 1 }),
});
const LEGAL_BODY = Object.freeze({
  ...LEGAL_TAGS,
  content: LEGAL_INLINE,
});

describe("FX-ITEM-19-031 MemorySnapshot content envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemorySnapshotContentV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("MEMORY_BODY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_TAGS_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_STAMP_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.artifactRefs)).toBe(true);
    expect(Object.isFrozen(result.value.scope)).toBe(true);
    expect(Object.isFrozen(result.value.tags)).toBe(true);
    expect(Object.isFrozen(result.value.content)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "revision",
      "scope",
      "artifactRefs",
      "createdAt",
      "updatedAt",
      "tags",
      "content",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "memory",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.revision).toBe(row.expected.revision);
    expect(result.value.scope).toEqual({ kind: row.expected.scopeKind });
    expect(result.value.artifactRefs).toEqual([]);
    expect(result.value.createdAt).toBe(row.expected.createdAt);
    expect(result.value.updatedAt).toBe(row.expected.updatedAt);
    expect(result.value.tags).toEqual(row.expected.tags);
    expect(result.value.content).toEqual({ kind: "inline", text: row.expected.contentText });
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "owner")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "retention")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "inputFingerprint")).toBe(false);
  });

  it("TAGS nine-key, STAMP eight-key, and INPUT content envelopes are independently illegal across domains", () => {
    expect(validateMemorySnapshotTagsV1(LEGAL_TAGS).status).toBe("ok");
    expect(validateMemorySnapshotStampV1(LEGAL_STAMP).status).toBe("ok");
    expect(validateMemoryContentV1(LEGAL_INLINE).status).toBe("ok");
    expect(validateMemorySnapshotContentV1(LEGAL_TAGS)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotContentV1(LEGAL_STAMP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotContentV1(LEGAL_INLINE)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotTagsV1(LEGAL_BODY)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const result = validateMemorySnapshotContentV1(LEGAL_BODY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.content).toEqual({ kind: "inline", text: "" });
  });

  it("schemaVersion string 1 is MEMORY_INVALID_INPUT", () => {
    expect(
      validateMemorySnapshotContentV1({
        ...LEGAL_BODY,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("resource content variant is legal and oversized inline is MEMORY_CONTENT_TOO_LARGE", () => {
    const resource = validateMemorySnapshotContentV1({
      ...LEGAL_TAGS,
      content: LEGAL_RESOURCE,
    });
    expect(resource.status).toBe("ok");
    if (resource.status !== "ok") throw new Error("expected ok");
    expect(resource.value.content).toEqual(LEGAL_RESOURCE);
    expect(
      validateMemorySnapshotContentV1({
        ...LEGAL_TAGS,
        content: Object.freeze({ kind: "inline", text: "a".repeat(16385) }),
      }),
    ).toEqual({ status: "error", code: "MEMORY_CONTENT_TOO_LARGE" });
  });

  it("source extracts TAGS and INPUT content and does not invent body codes", () => {
    expect(SOURCE).toContain("validateMemorySnapshotTagsV1");
    expect(SOURCE).toContain("validateMemoryContentV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotStampV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotTimeV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotRefsV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotCoreV1");
    expect(SOURCE).not.toContain("computeMemoryInputFingerprintV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("MEMORY_BODY_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("MEMORY_TAGS_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
