import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PermissionRuleSnapshot } from "../../../src/policy/core/domain/rule.js";
import {
  canonicalPermissionRuleSetDefinitionBytes,
  digestPermissionRuleSetDefinition,
  type PermissionRuleSetDefinitionV1,
} from "../../../src/policy/core/domain/rule-set.js";

type RuleFact = Readonly<{
  id: string;
  revision: number;
  setId: string;
  setRevision: number;
  enabled: boolean;
}>;

const TEXT_ENCODER = new TextEncoder();
const DEFINITION_PREFIX = "prologue-permission-rule-set-definition-v1\0";
const RULE_PREFIX = "prologue-permission-rule-v1\0";
const SET_ID = "set.base";
const SET_REVISION = 1;
const MAX_DEFINITION_BYTES = 262_144;
const DOMAIN_SOURCE_URL = new URL("../../../src/policy/core/domain/rule-set.ts", import.meta.url);
const ADMIN_SOURCE_URL = new URL("../../../src/policy/adapters/admin-registration.ts", import.meta.url);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function nodeDigest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.byteLength;
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function lengthPrefixed(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function independentRuleBody(fact: RuleFact): string {
  return `{"schemaVersion":1,"ref":{"kind":"permission-rule","id":${JSON.stringify(fact.id)},"revision":${fact.revision}},"ruleSetRef":{"kind":"permission-rule-set","id":${JSON.stringify(fact.setId)},"revision":${fact.setRevision}},"action":"ask","source":"user","capability":{"kind":"tool","operation":"invoke"},"targetPattern":{"kind":"tool","tool":{"kind":"any"}},"hard":false,"enabled":${fact.enabled ? "true" : "false"}}`;
}

function independentRuleFingerprint(fact: RuleFact): `sha256:${string}` {
  return nodeDigest(TEXT_ENCODER.encode(RULE_PREFIX + independentRuleBody(fact)));
}

function independentRuleJson(fact: RuleFact): string {
  return independentRuleBody(fact).slice(0, -1) + `,"fingerprint":${JSON.stringify(independentRuleFingerprint(fact))}}`;
}

function independentDefinitionBytes(
  setId: string,
  revision: number,
  facts: readonly RuleFact[],
): Uint8Array {
  const rulesJson = facts.map((fact) => independentRuleJson(fact)).join(",");
  return TEXT_ENCODER.encode(
    DEFINITION_PREFIX +
      `{"schemaVersion":1,"ref":{"kind":"permission-rule-set","id":${JSON.stringify(setId)},"revision":${revision}},"rules":[${rulesJson}]}`,
  );
}

function independentContentDigest(
  setId: string,
  revision: number,
  facts: readonly RuleFact[],
): `sha256:${string}` {
  return nodeDigest(independentDefinitionBytes(setId, revision, facts));
}

function independentAdminDefinitionFingerprint(definitionBytes: Uint8Array): `sha256:${string}` {
  return nodeDigest(concatBytes([
    TEXT_ENCODER.encode("prologue-admin-definition-v1\0"),
    lengthPrefixed(TEXT_ENCODER.encode("permission-rule-set")),
    lengthPrefixed(TEXT_ENCODER.encode("permission-rule-set-definition-v1")),
    lengthPrefixed(definitionBytes),
  ]));
}

function independentSnapshotFingerprint(input: Readonly<{
  id: string;
  revision: number;
  appId: string;
  ownerSubjectId: string;
  createdAtMs: number;
  updatedAtMs: number;
  definitionFingerprint: `sha256:${string}`;
}>): `sha256:${string}` {
  const refBytes = TEXT_ENCODER.encode(
    `prologue-exact-ref-v1\0{"kind":"permission-rule-set","id":${JSON.stringify(input.id)},"revision":${input.revision}}`,
  );
  const ownerJson = `{"appId":${JSON.stringify(input.appId)},"ownerSubjectId":${JSON.stringify(input.ownerSubjectId)}}`;
  const factsJson = `{"state":"active","schemaVersion":"permission-rule-set-definition-v1","createdAtMs":${input.createdAtMs},"updatedAtMs":${input.updatedAtMs}}`;
  return nodeDigest(concatBytes([
    TEXT_ENCODER.encode("prologue-admin-snapshot-v1\0"),
    lengthPrefixed(refBytes),
    lengthPrefixed(TEXT_ENCODER.encode(ownerJson)),
    lengthPrefixed(TEXT_ENCODER.encode(factsJson)),
    lengthPrefixed(TEXT_ENCODER.encode(input.definitionFingerprint)),
  ]));
}

function independentOperationDigest(prefix: string, definitionBytes: Uint8Array): `sha256:${string}` {
  return nodeDigest(concatBytes([TEXT_ENCODER.encode(prefix), definitionBytes]));
}

function fact(id: string, enabled = true, setId = SET_ID, revision = SET_REVISION): RuleFact {
  return Object.freeze({ id, revision, setId, setRevision: revision, enabled });
}

function ruleFromFact(value: RuleFact): PermissionRuleSnapshot {
  return {
    schemaVersion: 1,
    ref: { kind: "permission-rule", id: value.id, revision: value.revision },
    ruleSetRef: { kind: "permission-rule-set", id: value.setId, revision: value.setRevision },
    action: "ask",
    source: "user",
    capability: { kind: "tool", operation: "invoke" },
    targetPattern: { kind: "tool", tool: { kind: "any" } },
    hard: false,
    enabled: value.enabled,
    fingerprint: independentRuleFingerprint(value),
  };
}

function definitionFromFacts(
  facts: readonly RuleFact[],
  setId = SET_ID,
  revision = SET_REVISION,
): PermissionRuleSetDefinitionV1 {
  return {
    schemaVersion: 1,
    ref: { kind: "permission-rule-set", id: setId, revision },
    rules: facts.map(ruleFromFact),
  };
}

function errorField(error: unknown, key: string): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(error, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function assertAdminInputInvalid(error: unknown): void {
  expect(errorField(error, "code")).toBe("ADMIN_INPUT_INVALID");
  expect(errorField(error, "retry")).toBe("never");
  expect(errorField(error, "recovery")).toBe("fix_input");
  expect(error instanceof Error ? error.message : "NO_ERROR").toBe("ADMIN_INPUT_INVALID");
  const serialized = JSON.stringify(error);
  expect(serialized).not.toContain("argv");
  expect(serialized).not.toContain("origin");
  expect(serialized).not.toContain("HOSTILE_CHILD_READ");
  expect(serialized).not.toContain("/Users/");
}

function expectRejectedInvalid(action: () => unknown): unknown {
  try {
    action();
    throw new Error("NO_ERROR");
  } catch (error) {
    if (error instanceof Error && error.message === "NO_ERROR") throw error;
    assertAdminInputInvalid(error);
    return error;
  }
}

function expectSameBytes(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.byteLength).toBe(expected.byteLength);
  expect(actual).toEqual(expected);
}

describe("permission-rule-set definition content digest", () => {
  it("matches the independent empty oracle and stays fresh under mutation and concurrency", async () => {
    const emptyFacts: readonly RuleFact[] = Object.freeze([]);
    const expectedBytes = independentDefinitionBytes(SET_ID, SET_REVISION, emptyFacts);
    const expectedDigest = independentContentDigest(SET_ID, SET_REVISION, emptyFacts);
    const input = {
      schemaVersion: 1 as const,
      ref: { kind: "permission-rule-set" as const, id: SET_ID, revision: SET_REVISION },
      rules: [] as PermissionRuleSnapshot[],
    };

    const firstBytes = canonicalPermissionRuleSetDefinitionBytes(input);
    const secondBytes = canonicalPermissionRuleSetDefinitionBytes(input);
    expect(firstBytes).not.toBe(secondBytes);
    expect(firstBytes.buffer).not.toBe(secondBytes.buffer);
    expectSameBytes(firstBytes, expectedBytes);
    expectSameBytes(secondBytes, expectedBytes);
    expect(digestPermissionRuleSetDefinition(input)).toBe(expectedDigest);
    expect(digestPermissionRuleSetDefinition(input)).toBe(expectedDigest);
    expect(expectedDigest).toMatch(DIGEST_PATTERN);

    const mutated = firstBytes;
    mutated.fill(0);
    input.rules = [ruleFromFact(fact("rule.injected"))];
    const afterMutation = canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts(emptyFacts));
    expectSameBytes(afterMutation, expectedBytes);
    expect(digestPermissionRuleSetDefinition(definitionFromFacts(emptyFacts))).toBe(expectedDigest);

    const concurrent = await Promise.all([
      Promise.resolve(canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts(emptyFacts))),
      Promise.resolve(canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts(emptyFacts))),
      Promise.resolve(digestPermissionRuleSetDefinition(definitionFromFacts(emptyFacts))),
      Promise.resolve(digestPermissionRuleSetDefinition(definitionFromFacts(emptyFacts))),
    ]);
    expectSameBytes(concurrent[0] ?? new Uint8Array(), expectedBytes);
    expectSameBytes(concurrent[1] ?? new Uint8Array(), expectedBytes);
    expect(concurrent[0]).not.toBe(concurrent[1]);
    expect(concurrent[2]).toBe(expectedDigest);
    expect(concurrent[3]).toBe(expectedDigest);
  });

  it("collapses 1024 same-exact rules to the single-rule identity", () => {
    const single = fact("rule.same");
    const expectedBytes = independentDefinitionBytes(SET_ID, SET_REVISION, [single]);
    const expectedDigest = independentContentDigest(SET_ID, SET_REVISION, [single]);
    const duplicates = Array.from({ length: 1_024 }, () => single);
    const collapsedBytes = canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts(duplicates));
    const singleBytes = canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts([single]));
    expectSameBytes(collapsedBytes, expectedBytes);
    expectSameBytes(singleBytes, expectedBytes);
    expect(digestPermissionRuleSetDefinition(definitionFromFacts(duplicates))).toBe(expectedDigest);
    expect(digestPermissionRuleSetDefinition(definitionFromFacts([single]))).toBe(expectedDigest);
    expect(collapsedBytes).not.toBe(singleBytes);
  });

  it("sorts a small unique set identically from original and reverse input", () => {
    const left = fact("rule.a");
    const right = fact("rule.z");
    const expectedBytes = independentDefinitionBytes(SET_ID, SET_REVISION, [left, right]);
    const expectedDigest = independentContentDigest(SET_ID, SET_REVISION, [left, right]);
    const original = definitionFromFacts([left, right]);
    const reversed = definitionFromFacts([right, left]);
    expectSameBytes(canonicalPermissionRuleSetDefinitionBytes(original), expectedBytes);
    expectSameBytes(canonicalPermissionRuleSetDefinitionBytes(reversed), expectedBytes);
    expect(digestPermissionRuleSetDefinition(original)).toBe(expectedDigest);
    expect(digestPermissionRuleSetDefinition(reversed)).toBe(expectedDigest);
  });

  it("rejects same-id collision without returning bytes or digest", () => {
    const colliding = definitionFromFacts([fact("rule.same", true), fact("rule.same", false)]);
    expectRejectedInvalid(() => canonicalPermissionRuleSetDefinitionBytes(colliding));
    expectRejectedInvalid(() => digestPermissionRuleSetDefinition(colliding));
  });

  it("rejects 1025 rules before any hostile child read", () => {
    let childReads = 0;
    const hostile = Array.from({ length: 1_025 }, () => Object.defineProperty({}, "schemaVersion", {
      enumerable: true,
      get() {
        childReads += 1;
        throw new Error("HOSTILE_CHILD_READ");
      },
    }));
    const input = {
      schemaVersion: 1 as const,
      ref: { kind: "permission-rule-set" as const, id: SET_ID, revision: SET_REVISION },
      rules: hostile,
    };
    expectRejectedInvalid(() => canonicalPermissionRuleSetDefinitionBytes(input));
    expectRejectedInvalid(() => digestPermissionRuleSetDefinition(input));
    expect(childReads).toBe(0);
  });

  it("rejects 1024 long unique rules over 262144 bytes before hashing", () => {
    const longFacts = Array.from({ length: 1_024 }, (_, index) =>
      fact(`r${String(index).padStart(4, "0")}.${"x".repeat(245)}`),
    );
    const encoded = independentDefinitionBytes(SET_ID, SET_REVISION, longFacts);
    expect(encoded.byteLength).toBeGreaterThan(MAX_DEFINITION_BYTES);
    const input = definitionFromFacts(longFacts);
    expectRejectedInvalid(() => canonicalPermissionRuleSetDefinitionBytes(input));
    expectRejectedInvalid(() => digestPermissionRuleSetDefinition(input));
    const domainSource = readFileSync(DOMAIN_SOURCE_URL, "utf8");
    const bytesStart = domainSource.indexOf("export function canonicalPermissionRuleSetDefinitionBytes");
    const digestStart = domainSource.indexOf("export function digestPermissionRuleSetDefinition");
    expect(bytesStart).toBeGreaterThan(-1);
    expect(digestStart).toBeGreaterThan(bytesStart);
    const bytesBody = domainSource.slice(bytesStart, digestStart);
    const digestBody = domainSource.slice(digestStart);
    expect(domainSource).toMatch(/MAX_DEFINITION_BYTES = 262_144/);
    expect(bytesBody).toContain("MAX_DEFINITION_BYTES");
    expect(bytesBody).not.toContain("sha256Digest");
    expect(digestBody).toMatch(/sha256Digest\(\s*canonicalPermissionRuleSetDefinitionBytes/);
  });

  it("distinguishes content digest from admin definition, snapshot, and operation digests", () => {
    const representative = fact("rule.a");
    const expectedBytes = independentDefinitionBytes(SET_ID, SET_REVISION, [representative]);
    const contentDigest = independentContentDigest(SET_ID, SET_REVISION, [representative]);
    const definitionFingerprint = independentAdminDefinitionFingerprint(expectedBytes);
    const snapshotFingerprint = independentSnapshotFingerprint({
      id: SET_ID,
      revision: SET_REVISION,
      appId: "prologue.test",
      ownerSubjectId: "owner.item12",
      createdAtMs: 1_700_000_000_001,
      updatedAtMs: 1_700_000_000_001,
      definitionFingerprint,
    });
    const createFields = independentOperationDigest(
      "prologue-permission-rule-set-create-fields-v1\0",
      expectedBytes,
    );
    const replacePayload = independentOperationDigest(
      "prologue-permission-rule-set-replace-payload-v1\0",
      expectedBytes,
    );
    const replaceFields = independentOperationDigest(
      "prologue-permission-rule-set-replace-fields-v1\0",
      expectedBytes,
    );
    const actual = digestPermissionRuleSetDefinition(definitionFromFacts([representative]));
    expect(actual).toBe(contentDigest);
    expect(actual).not.toBe(definitionFingerprint);
    expect(actual).not.toBe(snapshotFingerprint);
    expect(actual).not.toBe(createFields);
    expect(actual).not.toBe(replacePayload);
    expect(actual).not.toBe(replaceFields);
    expect(new Set([
      contentDigest,
      definitionFingerprint,
      snapshotFingerprint,
      createFields,
      replacePayload,
      replaceFields,
    ]).size).toBe(6);
  });

  it("keeps domain as the sole serializer owner consumed by admin", () => {
    const domainSource = readFileSync(DOMAIN_SOURCE_URL, "utf8");
    const adminSource = readFileSync(ADMIN_SOURCE_URL, "utf8");
    expect(domainSource).toContain("export function canonicalPermissionRuleSetDefinitionBytes");
    expect(domainSource).toContain("export function digestPermissionRuleSetDefinition");
    expect(domainSource).toContain("prologue-permission-rule-set-definition-v1\\0");
    expect(adminSource).not.toContain("function definitionBytes(");
    expect(adminSource).not.toContain("const DEFINITION_PREFIX");
    expect(adminSource).not.toContain("prologue-permission-rule-set-definition-v1");
    expect((adminSource.match(/canonicalPermissionRuleSetDefinitionBytes/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(adminSource).not.toContain("digestPermissionRuleSetDefinition");
  });

  it("recovers the original empty identity after closed failures", () => {
    const emptyBytes = independentDefinitionBytes(SET_ID, SET_REVISION, []);
    const emptyDigest = independentContentDigest(SET_ID, SET_REVISION, []);
    expectRejectedInvalid(() => digestPermissionRuleSetDefinition(
      definitionFromFacts([fact("rule.same", true), fact("rule.same", false)]),
    ));
    expectRejectedInvalid(() => canonicalPermissionRuleSetDefinitionBytes({
      schemaVersion: 1,
      ref: { kind: "permission-rule-set", id: SET_ID, revision: SET_REVISION },
      rules: Array.from({ length: 1_025 }, () => ({})),
    }));
    expectSameBytes(
      canonicalPermissionRuleSetDefinitionBytes(definitionFromFacts([])),
      emptyBytes,
    );
    expect(digestPermissionRuleSetDefinition(definitionFromFacts([]))).toBe(emptyDigest);
  });
});
