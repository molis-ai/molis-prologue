import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  PREPARE_PATCH_TEXT_MAX_UTF8,
  compilePreparePatchIntentV1,
} from "../../../src/agent/core/domain/prepare-patch-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/prepare-patch-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/prepare-patch-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-file-empty",
  "legal-absent-leaf",
  "directory-kind",
  "bad-grammar",
  "nul-text",
  "lease-extra",
  "root-mismatch",
  "grant-mismatch",
  "bad-base-fingerprint",
]);
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "path-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 });

function targetRef(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: PATH_REF,
    rootRef: ROOT_REF,
    grantRevision: 1,
    kind: "file" as const,
    sizeClass: "empty" as const,
    mtimeMs: null,
    identityFingerprint: DIGEST,
    safeRelativeDisplay: "notes.txt",
    ...overrides,
  });
}

function patch(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    grammar: "replace-text-v1" as const,
    text: "",
    ...overrides,
  });
}

function legalInput(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: ROOT_REF,
    targetRef: targetRef(),
    baseFingerprint: OTHER_DIGEST,
    patch: patch(),
    operationRef: OPERATION_REF,
    idempotencyKey: "patch-1",
    ...overrides,
  });
}

describe("WO-ITEM-13-004-A compilePreparePatchIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(PREPARE_PATCH_TEXT_MAX_UTF8).toBe(1048576);
    expect(SOURCE).toContain("compilePreparePatchIntentV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).not.toContain("file-port");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    let input: unknown = legalInput();
    if (row.operation === "legal-absent") {
      input = legalInput({
        targetRef: targetRef({ kind: "absent-leaf", sizeClass: "empty" }),
      });
    } else if (row.operation === "directory") {
      input = legalInput({ targetRef: targetRef({ kind: "directory" }) });
    } else if (row.operation === "grammar") {
      input = legalInput({ patch: patch({ grammar: "unified-hunks-v1" }) });
    } else if (row.operation === "nul") {
      input = legalInput({ patch: patch({ text: "a\0b" }) });
    } else if (row.operation === "lease") {
      input = legalInput({ lease: "x" });
    } else if (row.operation === "root-mismatch") {
      input = legalInput({
        targetRef: targetRef({
          rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-2", revision: 1 }),
        }),
      });
    } else if (row.operation === "grant-mismatch") {
      input = legalInput({ targetRef: targetRef({ grantRevision: 2 }) });
    } else if (row.operation === "bad-digest") {
      input = legalInput({ baseFingerprint: "sha256:zz" });
    }
    const result = compilePreparePatchIntentV1(input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "PATCH_INVALID" });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.patch.grammar).toBe("replace-text-v1");
      expect(result.value.baseFingerprint).toBe(OTHER_DIGEST);
      expect(result.value.targetRef.identityFingerprint).toBe(DIGEST);
      expect(result.value.targetRef).not.toBe((input as { targetRef: unknown }).targetRef);
      expect(result.value.patch).not.toBe((input as { patch: unknown }).patch);
    }
  });

  it("accepts max utf8 text and rejects one more", () => {
    const maxText = "a".repeat(PREPARE_PATCH_TEXT_MAX_UTF8);
    const maxOk = compilePreparePatchIntentV1(legalInput({
      patch: patch({ text: maxText }),
    }));
    expect(maxOk.status).toBe("ok");
    if (maxOk.status === "ok") {
      expect(maxOk.value.patch.text.length).toBe(PREPARE_PATCH_TEXT_MAX_UTF8);
    }
    expect(compilePreparePatchIntentV1(legalInput({
      patch: patch({ text: `${maxText}a` }),
    }))).toEqual({ status: "error", code: "PATCH_INVALID" });
  });
});
