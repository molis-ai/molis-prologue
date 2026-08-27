import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import {
  parseIsoUtcMs,
  verifyPreparedIntentV1,
} from "../../../src/agent/core/application/verify-prepared-intent.js";

type CaseInput = Readonly<{
  variant: string;
}>;

type Expected = Readonly<{
  status: "verified" | "rejected";
  kind?: "skill" | "tool";
  code?: string;
  reasonCode?: string;
  field?: string;
  secretAbsent?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "verify-intent";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-002";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-07/intent-integrity.v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const OTHER_OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.other" });
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const INTENT_REF = Object.freeze({ kind: "skill-intent" as const, id: "intent.a", revision: 1 });
const RUN_A = Object.freeze({ kind: "agent-run" as const, id: "run.a", revision: 1 });
const RUN_B = Object.freeze({ kind: "agent-run" as const, id: "run.b", revision: 1 });
const ARGS_OK = Object.freeze({ n: 1 });
const ARGS_BAD = Object.freeze({ n: 2 });
const SECRET = "SECRET_ARGS_BODY_TOKEN";
const EXP_FUTURE = "2099-01-01T00:00:00.000Z";
const EXP_PAST = "2000-01-01T00:00:00.000Z";
const NOW_MS = 1_577_836_800_000;
const UTF8 = new TextEncoder();
const LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const REQUIRED_IDS = Object.freeze([
  "verify-min",
  "hash-mismatch",
  "expired",
  "ref-stale",
  "owner-mismatch",
  "run-mismatch",
  "run-absent-ok",
  "args-not-in-error",
]);

function independentArgsHash(args: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: args,
    limits: LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("args encode");
  const prefix = UTF8.encode("prologue-agent-prepared-intent-args-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function independentIntentFingerprint(input: Readonly<{
  kind: "skill" | "tool";
  implementationRef: { kind: string; id: string; revision: number };
  canonicalArgsHash: `sha256:${string}`;
  expiresAt: string;
  owner: { appId: string; ownerSubjectId: string };
}>): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      kind: input.kind,
      implementationRef: {
        kind: input.implementationRef.kind,
        id: input.implementationRef.id,
        revision: input.implementationRef.revision,
      },
      canonicalArgsHash: input.canonicalArgsHash,
      expiresAt: input.expiresAt,
      owner: {
        appId: input.owner.appId,
        ownerSubjectId: input.owner.ownerSubjectId,
      },
    },
    limits: LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("intent encode");
  const prefix = UTF8.encode("prologue-agent-verified-intent-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

const HASH_OK = independentArgsHash(ARGS_OK);

function clock(nowMs: number = NOW_MS) {
  return {
    now() {
      return Object.freeze({
        wallTimeMs: nowMs,
        monotonicMs: nowMs,
        clockFingerprint: "clk",
      });
    },
  };
}

function buildEnvelope(variant: string): Record<string, unknown> {
  const expiresAt = variant === "expired" ? EXP_PAST : EXP_FUTURE;
  const implementationRef = variant === "ref-stale" ? SKILL_B : SKILL_A;
  const args = variant === "hash-mismatch" || variant === "secret-args"
    ? (variant === "secret-args" ? Object.freeze({ n: 2, secret: SECRET }) : ARGS_BAD)
    : ARGS_OK;
  const owner = variant === "owner-mismatch" ? OTHER_OWNER : OWNER;
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    kind: "skill",
    intent: {
      schemaVersion: 1,
      kind: "skill",
      intentRef: INTENT_REF,
      implementationRef,
      canonicalArgsHash: HASH_OK,
      expiresAt,
    },
    args,
    frozenRefs: [SKILL_A],
    expectedOwner: OWNER,
    owner,
    clock: clock(),
  };
  if (variant === "run-mismatch") {
    envelope.expectedRunRef = RUN_A;
    envelope.runRef = RUN_B;
  }
  return envelope;
}

describe("WO-ITEM-07-005 verifyPreparedIntent", () => {
  it("fixture root and ids", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(parseIsoUtcMs("2020-01-01T00:00:00.000Z")).toBe(NOW_MS);
    expect(parseIsoUtcMs("2020-02-30T00:00:00.000Z")).toBeNull();
  });

  for (const row of FIXTURE.cases) {
    it(row.id, () => {
      const result = verifyPreparedIntentV1(buildEnvelope(row.input.variant));
      if (row.expected.status === "rejected") {
        expect(result.status).toBe("rejected");
        if (result.status !== "rejected") return;
        expect(result.error.name).toBe("AgentIntentError");
        expect(result.error.code).toBe(row.expected.code);
        if (row.expected.reasonCode) expect(result.error.safeContext.reasonCode).toBe(row.expected.reasonCode);
        if (row.expected.field) expect(result.error.safeContext.field).toBe(row.expected.field);
        expect("intent" in result).toBe(false);
        if (row.expected.secretAbsent) {
          expect(JSON.stringify(result.error)).not.toContain(SECRET);
        }
        return;
      }
      expect(result.status).toBe("verified");
      if (result.status !== "verified") return;
      expect("error" in result).toBe(false);
      expect(result.intent.kind).toBe("skill");
      expect(result.intent.implementationRef).toEqual(SKILL_A);
      expect(result.intent.canonicalArgsHash).toBe(HASH_OK);
      expect(result.intent.preparedIntentFingerprint).toBe(independentIntentFingerprint({
        kind: "skill",
        implementationRef: SKILL_A,
        canonicalArgsHash: HASH_OK,
        expiresAt: EXP_FUTURE,
        owner: OWNER,
      }));
      expect("intentRef" in result.intent).toBe(false);
    });
  }

  it("replay-byte-equivalent", () => {
    const envelope = buildEnvelope("min");
    const first = verifyPreparedIntentV1(envelope);
    const second = verifyPreparedIntentV1(envelope);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    if (first.status === "verified" && second.status === "verified") {
      expect(first.intent).not.toBe(second.intent);
    }
  });

  it("concurrent-no-alias", () => {
    const left = verifyPreparedIntentV1(buildEnvelope("min"));
    const right = verifyPreparedIntentV1(buildEnvelope("min"));
    expect(left).toEqual(right);
    expect(left).not.toBe(right);
  });

  it("hostile-getter-revoked-proxy", () => {
    const hits: string[] = [];
    const intent = new Proxy({
      schemaVersion: 1,
      kind: "skill",
      intentRef: INTENT_REF,
      implementationRef: SKILL_A,
      canonicalArgsHash: HASH_OK,
      expiresAt: EXP_FUTURE,
    }, {
      get(target, key, receiver) {
        if (typeof key === "string") hits.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    const result = verifyPreparedIntentV1({
      schemaVersion: 1,
      kind: "skill",
      intent,
      args: ARGS_OK,
      frozenRefs: [SKILL_A],
      expectedOwner: OWNER,
      owner: OWNER,
      clock: clock(),
    });
    expect(result.status === "rejected" || hits.length === 0).toBe(true);
    const revoked = Proxy.revocable({ schemaVersion: 1 }, {});
    revoked.revoke();
    expect(verifyPreparedIntentV1(revoked.proxy).status).toBe("rejected");
  });

  it("expiry-boundary-equal-is-expired", () => {
    const expiresAt = "2020-01-01T00:00:00.000Z";
    const result = verifyPreparedIntentV1({
      schemaVersion: 1,
      kind: "skill",
      intent: {
        schemaVersion: 1,
        kind: "skill",
        intentRef: INTENT_REF,
        implementationRef: SKILL_A,
        canonicalArgsHash: HASH_OK,
        expiresAt,
      },
      args: ARGS_OK,
      frozenRefs: [SKILL_A],
      expectedOwner: OWNER,
      owner: OWNER,
      clock: clock(parseIsoUtcMs(expiresAt) ?? 0),
    });
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") {
      expect(result.error.code).toBe("INTENT_EXPIRED");
    }
  });
});
