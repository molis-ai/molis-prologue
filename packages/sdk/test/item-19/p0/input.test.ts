import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { validateMemoryContentV1 } from "../../../src/memory/core/domain/content.js";
import { computeMemoryInputFingerprintV1 } from "../../../src/memory/core/domain/input-fingerprint.js";
import { validateMemoryScopeV1 } from "../../../src/memory/core/domain/scope.js";
import { validateMemoryTagsV1 } from "../../../src/memory/core/domain/tags.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: "inline" | "resource";
  text?: string;
  ref?: Readonly<{ kind: string; id: string; revision: number }>;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "content";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-19-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-19/input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const CONTENT_SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/content.ts", import.meta.url),
  "utf8",
);
const FINGERPRINT_SOURCE = readFileSync(
  new URL("../../../src/memory/core/domain/input-fingerprint.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "inline-empty",
  "inline-hello",
  "resource",
  "nul",
  "unknown-kind",
  "inline-with-ref",
  "resource-missing-ref",
  "extra-key-ownerFingerprint",
]);

const LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536,
});

function expectedContent(row: FixtureCase): Record<string, unknown> {
  if (row.expected.kind === "resource") {
    return { kind: "resource", ref: row.expected.ref };
  }
  return { kind: "inline", text: row.expected.text };
}

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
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
  const tag = Buffer.from("prologue.memory.input.v1\0", "utf8");
  const framed = Buffer.from(frame(encoded.bytes));
  return `sha256:${createHash("sha256").update(Buffer.concat([tag, framed])).digest("hex")}`;
}

describe("WO-ITEM-19-001-INPUT validateMemoryContentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-19-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("content");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMemoryContentV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedContent(row),
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("accepts 16384 bytes and rejects 16385", () => {
    const legal = "a".repeat(16384);
    const over = "a".repeat(16385);
    const ok = validateMemoryContentV1({ kind: "inline", text: legal });
    expect(ok).toEqual({
      status: "ok",
      value: { kind: "inline", text: legal },
    });
    expect(validateMemoryContentV1({ kind: "inline", text: over })).toEqual({
      status: "error",
      code: "MEMORY_CONTENT_TOO_LARGE",
    });
    expect(
      computeMemoryInputFingerprintV1({
        command: "create",
        scope: { kind: "owner" },
        kind: "note",
        content: { kind: "inline", text: over },
        retention: { kind: "keep" },
      }),
    ).toEqual({
      status: "error",
      code: "MEMORY_CONTENT_TOO_LARGE",
    });
  });
});

describe("WO-ITEM-19-001-INPUT computeMemoryInputFingerprintV1", () => {
  it("create and update yield sha256 fingerprints", () => {
    const createInput = Object.freeze({
      command: "create",
      scope: Object.freeze({ kind: "owner" }),
      kind: "note",
      content: Object.freeze({ kind: "inline", text: "hello" }),
      retention: Object.freeze({ kind: "keep" }),
    });
    const created = computeMemoryInputFingerprintV1(createInput);
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    expect(created.value.inputFingerprint).toBe(expectedFingerprint(Object.freeze({
      command: "create",
      scope: { kind: "owner" },
      kind: "note",
      content: { kind: "inline", text: "hello" },
      tags: [],
      artifactRefs: [],
      retention: { kind: "keep" },
    })));
    expect(computeMemoryInputFingerprintV1(createInput)).toEqual(created);

    const updateInput = Object.freeze({
      command: "update",
      memoryRef: Object.freeze({ kind: "memory", id: "mem.1", revision: 1 }),
      content: Object.freeze({ kind: "inline", text: "hello" }),
    });
    const updated = computeMemoryInputFingerprintV1(updateInput);
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    expect(updated.value.inputFingerprint).toBe(expectedFingerprint(Object.freeze({
      command: "update",
      memoryRef: { kind: "memory", id: "mem.1", revision: 1 },
      content: { kind: "inline", text: "hello" },
    })));
    expect(updated.value.inputFingerprint).not.toBe(created.value.inputFingerprint);
  });

  it("update absent tags is not empty tags", () => {
    const memoryRef = Object.freeze({ kind: "memory", id: "mem.1", revision: 1 });
    const absent = computeMemoryInputFingerprintV1(Object.freeze({
      command: "update",
      memoryRef,
    }));
    const empty = computeMemoryInputFingerprintV1(Object.freeze({
      command: "update",
      memoryRef,
      tags: Object.freeze([]),
    }));
    expect(absent.status).toBe("ok");
    expect(empty.status).toBe("ok");
    if (absent.status !== "ok" || empty.status !== "ok") return;
    expect(absent.value.inputFingerprint).not.toBe(empty.value.inputFingerprint);
  });

  it("nul and extra-key do not compute a fingerprint", () => {
    expect(
      computeMemoryInputFingerprintV1({
        command: "create",
        scope: { kind: "owner" },
        kind: "note",
        content: { kind: "inline", text: "a\u0000b" },
        retention: { kind: "keep" },
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
    expect(
      computeMemoryInputFingerprintV1({
        command: "create",
        scope: { kind: "owner" },
        kind: "note",
        content: { kind: "inline", text: "hello" },
        retention: { kind: "keep" },
        ownerFingerprint: "x",
      }),
    ).toEqual({ status: "error", code: "MEMORY_INVALID_INPUT" });
  });

  it("source stays in memory/domain and kernel", () => {
    expect(CONTENT_SOURCE).toContain("validateMemoryContentV1");
    expect(CONTENT_SOURCE).toContain("16384");
    expect(CONTENT_SOURCE).toContain("MEMORY_CONTENT_TOO_LARGE");
    expect(CONTENT_SOURCE).not.toContain("16_384");
    expect(CONTENT_SOURCE).not.toContain("validateExactRef");
    expect(CONTENT_SOURCE).not.toContain("Date");
    expect(CONTENT_SOURCE).not.toContain("host/");
    expect(FINGERPRINT_SOURCE).toContain("computeMemoryInputFingerprintV1");
    expect(FINGERPRINT_SOURCE).toContain("prologue.memory.input.v1");
    expect(FINGERPRINT_SOURCE).toContain("encodeCanonicalJsonValueV1");
    expect(FINGERPRINT_SOURCE).toContain("sha256Digest");
    expect(FINGERPRINT_SOURCE).not.toContain("16_384");
    expect(FINGERPRINT_SOURCE).not.toContain("validateExactRef");
    expect(FINGERPRINT_SOURCE).not.toContain("Date");
    expect(FINGERPRINT_SOURCE).not.toContain("host/");
    expect(FINGERPRINT_SOURCE).not.toContain("WO-ITEM-10-002");
    expect(validateMemoryScopeV1({ kind: "owner" }).status).toBe("ok");
    expect(validateMemoryTagsV1({ tags: [] }).status).toBe("ok");
  });
});
