import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMemorySnapshotContentV1 } from "../../../src/memory/core/domain/snapshot-content.js";
import { validateMemorySnapshotKeepV1 } from "../../../src/memory/core/domain/snapshot-keep.js";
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
  contentText?: string;
  retentionKind?: "keep";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-19/memory-snapshot-keep.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/snapshot-keep.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-kind",
  "missing-retention",
  "missing-content",
  "extra-owner",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_TAGS = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
  state: "active",
  revision: 1,
  scope: Object.freeze({ kind: "owner" }),
  artifactRefs: Object.freeze([]),
  createdAt: "created.1",
  updatedAt: "updated.1",
  tags: Object.freeze([]),
});
const LEGAL_BODY = Object.freeze({
  ...LEGAL_TAGS,
  content: Object.freeze({ kind: "inline" as const, text: "" }),
});
const LEGAL_KEEP_RETENTION = Object.freeze({ kind: "keep" as const });
const LEGAL_KEEP = Object.freeze({
  ...LEGAL_BODY,
  retention: LEGAL_KEEP_RETENTION,
});

describe("FX-ITEM-19-032 MemorySnapshot retention envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemorySnapshotKeepV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("MEMORY_KEEP_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_RETENTION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_BODY_INVALID");
      expect(result.status === "error" && result.code).not.toBe("MEMORY_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.retention)).toBe(true);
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
      "retention",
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
    expect(result.value.retention).toEqual({ kind: row.expected.retentionKind });
    expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "owner")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "inputFingerprint")).toBe(false);
  });

  it("BODY ten-key, KEEP eleven-key, and TAGS nine-key envelopes are independently illegal across domains", () => {
    expect(validateMemorySnapshotContentV1(LEGAL_BODY).status).toBe("ok");
    expect(validateMemorySnapshotTagsV1(LEGAL_TAGS).status).toBe("ok");
    expect(validateMemorySnapshotKeepV1(LEGAL_BODY)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotKeepV1(LEGAL_TAGS)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    expect(validateMemorySnapshotContentV1(LEGAL_KEEP)).toEqual({
      status: "error",
      code: "MEMORY_INVALID_INPUT",
    });
    const result = validateMemorySnapshotKeepV1(LEGAL_KEEP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.retention).toEqual(LEGAL_KEEP_RETENTION);
  });

  it("schemaVersion string 1 is MEMORY_INVALID_INPUT", () => {
    expect(
      validateMemorySnapshotKeepV1({
        ...LEGAL_KEEP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("expires-at identity, max-age-days zero, keep extra days, and unknown kind", () => {
    const expires = validateMemorySnapshotKeepV1({
      ...LEGAL_BODY,
      retention: Object.freeze({ kind: "expires-at", expiresAt: "exp.1" }),
    });
    expect(expires.status).toBe("ok");
    if (expires.status !== "ok") throw new Error("expected ok");
    expect(expires.value.retention).toEqual({ kind: "expires-at", expiresAt: "exp.1" });
    const zeroDays = validateMemorySnapshotKeepV1({
      ...LEGAL_BODY,
      retention: Object.freeze({ kind: "max-age-days", days: 0 }),
    });
    expect(zeroDays.status).toBe("ok");
    if (zeroDays.status !== "ok") throw new Error("expected ok");
    expect(zeroDays.value.retention).toEqual({ kind: "max-age-days", days: 0 });
    expect(
      validateMemorySnapshotKeepV1({
        ...LEGAL_BODY,
        retention: Object.freeze({ kind: "keep", days: 1 }),
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      validateMemorySnapshotKeepV1({
        ...LEGAL_BODY,
        retention: Object.freeze({ kind: "forever" }),
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source extracts BODY and does not invent keep codes", () => {
    expect(SOURCE).toContain("validateMemorySnapshotContentV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotTagsV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotStampV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotTimeV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotRefsV1");
    expect(SOURCE).not.toContain("validateMemorySnapshotCoreV1");
    expect(SOURCE).not.toContain("validateMemoryContentV1");
    expect(SOURCE).not.toContain("computeMemoryInputFingerprintV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("MEMORY_KEEP_INVALID");
    expect(SOURCE).not.toContain("MEMORY_BODY_INVALID");
    expect(SOURCE).not.toContain("MEMORY_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("agent/domain");
  });
});
