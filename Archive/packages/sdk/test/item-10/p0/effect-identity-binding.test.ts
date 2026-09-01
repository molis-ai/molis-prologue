import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindVerifiedEffectIdentityV1 } from "../../../src/agent/core/application/effect-identity-binding.js";
import {
  computeEffectIdentityFingerprintV1,
  computeEffectRequestFingerprintV1,
} from "../../../src/kernel/effect-identity.js";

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
  fixtureId: "FX-ITEM-10-038";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-10/effect-identity-binding.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/effect-identity-binding.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-verified",
  "legal-with-expiry",
  "extra-caller-hash",
  "extra-publication",
  "revalidate-unattached",
  "revalidate-replaced",
  "revalidate-publication-shape",
  "handoff-hash-ne-ref",
  "context-kind-not-agent-run",
  "factory-extra-issue",
  "bind-capture",
]);
const HASH = `sha256:${"ab".repeat(32)}` as const;
const OTHER_HASH = `sha256:${"cd".repeat(32)}` as const;
const OWNER = Object.freeze({ appId: "app.demo", ownerSubjectId: "owner-1" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 });
const IMPLEMENTATION_REF = Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 });
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const CONTEXT_REF = Object.freeze({ kind: "agent-run" as const, id: "run-1", revision: 1 });
const SNAPSHOT_REF = Object.freeze({
  kind: "permission-snapshot" as const,
  id: HASH,
  revision: 1,
});
const OTHER_SNAPSHOT_REF = Object.freeze({
  kind: "permission-snapshot" as const,
  id: OTHER_HASH,
  revision: 1,
});
const CAPABILITY = Object.freeze({ kind: "path" as const, operation: "write" as const });
const CANONICAL_INPUT = Object.freeze({ text: "hello" });
const EXPIRES_AT = "2026-08-19T00:00:00.000Z";
const EFFECT_CLASS = "mutating_local";

function legalHand(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    ref: SNAPSHOT_REF,
    hash: HASH,
    ...overrides,
  });
}

function legalCompute(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    owner: OWNER,
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    capability: CAPABILITY,
    implementationRef: IMPLEMENTATION_REF,
    canonicalInput: CANONICAL_INPUT,
    contextRef: CONTEXT_REF,
    permissionSnapshotRef: SNAPSHOT_REF,
    effectRef: EFFECT_REF,
    effectClass: EFFECT_CLASS,
    ...overrides,
  });
}

function staleError() {
  return Object.freeze({ code: "PERMISSION_SNAPSHOT_SOURCE_STALE" });
}

function expectedIdentity(hash: `sha256:${string}`) {
  return computeEffectIdentityFingerprintV1(Object.freeze({
    schemaVersion: 1,
    owner: OWNER,
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    capability: CAPABILITY,
    implementationRef: IMPLEMENTATION_REF,
    canonicalInput: CANONICAL_INPUT,
    permissionSnapshotHash: hash,
  }));
}

function expectedRequest(identityFingerprint: `sha256:${string}`, expiresAt?: string) {
  return computeEffectRequestFingerprintV1(
    expiresAt === undefined
      ? Object.freeze({
          schemaVersion: 1,
          identityFingerprint,
          effectRef: EFFECT_REF,
          effectClass: EFFECT_CLASS,
        })
      : Object.freeze({
          schemaVersion: 1,
          identityFingerprint,
          effectRef: EFFECT_REF,
          effectClass: EFFECT_CLASS,
          expiresAt,
        }),
  );
}

function bindScript(
  revalidate: (input: unknown) => unknown,
  counter: { n: number },
) {
  return bindVerifiedEffectIdentityV1(Object.freeze({
    schemaVersion: 1,
    async revalidate(input: unknown) {
      counter.n += 1;
      return revalidate(input);
    },
  }));
}

describe("WO-ITEM-10-002 bindVerifiedEffectIdentityV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-038");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("computeEffectIdentityFingerprintV1");
    expect(SOURCE).toContain("computeEffectRequestFingerprintV1");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("computePermissionSnapshotContentHashV1");
    expect(SOURCE).not.toContain("PublishedPermissionSnapshotV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("validateVerifiedPermissionSnapshotV1");
    expect(SOURCE).not.toContain("FX-ITEM-10-002");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const counter = { n: 0 };
    if (row.operation === "factory-extra") {
      const result = bindVerifiedEffectIdentityV1(Object.freeze({
        schemaVersion: 1,
        revalidate: async () => legalHand(),
        issue: async () => undefined,
      }));
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(counter.n).toBe(0);
      return;
    }
    if (row.operation === "factory-capture") {
      const port = {
        schemaVersion: 1 as const,
        revalidate: async () => legalHand(),
      };
      const bound = bindVerifiedEffectIdentityV1(port);
      expect(bound.status).toBe("ok");
      if (bound.status !== "ok") return;
      port.revalidate = async () => {
        throw staleError();
      };
      const result = await bound.value.compute(legalCompute());
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.identity.permissionSnapshotHash).toBe(HASH);
      }
      return;
    }
    const revalidate = async (input: unknown) => {
      if (row.operation === "compute-stale") {
        throw staleError();
      }
      if (row.operation === "compute-replaced") {
        return legalHand({
          ref: OTHER_SNAPSHOT_REF,
          hash: OTHER_HASH,
        });
      }
      if (row.operation === "compute-publication-hand") {
        return Object.freeze({
          candidateRef: Object.freeze({ kind: "permission-snapshot-candidate", id: "c1", revision: 1 }),
          contentHash: HASH,
        });
      }
      if (row.operation === "compute-hash-ne-ref") {
        return legalHand({ hash: OTHER_HASH });
      }
      const closed = input as { schemaVersion: unknown; contextRef: unknown; ref: unknown };
      expect(Object.keys(closed as object).sort()).toEqual(["contextRef", "ref", "schemaVersion"]);
      expect(closed.schemaVersion).toBe(1);
      expect(closed.contextRef).toEqual(CONTEXT_REF);
      expect(closed.ref).toEqual(SNAPSHOT_REF);
      return legalHand();
    };
    const bound = bindScript(revalidate, counter);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    let input: unknown = legalCompute();
    if (row.operation === "compute-expiry") input = legalCompute({ expiresAt: EXPIRES_AT });
    if (row.operation === "compute-extra-hash") input = legalCompute({ permissionSnapshotHash: HASH });
    if (row.operation === "compute-extra-publication") {
      input = legalCompute({ publication: true, candidateRef: SNAPSHOT_REF, contentHash: HASH });
    }
    if (row.operation === "compute-bad-context") {
      input = legalCompute({
        contextRef: Object.freeze({ kind: "session", id: "run-1", revision: 1 }),
      });
    }
    const result = await bound.value.compute(input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      if (
        row.operation === "compute-extra-hash" ||
        row.operation === "compute-extra-publication" ||
        row.operation === "compute-bad-context"
      ) {
        expect(counter.n).toBe(0);
      } else {
        expect(counter.n).toBe(1);
      }
      return;
    }
    expect(counter.n).toBe(1);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.identity.permissionSnapshotHash).toBe(HASH);
    const identity = expectedIdentity(HASH);
    expect(identity.status).toBe("ok");
    if (identity.status !== "ok") return;
    expect(result.value.identity.fingerprint).toBe(identity.value.fingerprint);
    const request = expectedRequest(
      identity.value.fingerprint,
      row.operation === "compute-expiry" ? EXPIRES_AT : undefined,
    );
    expect(request.status).toBe("ok");
    if (request.status !== "ok") return;
    expect(result.value.request.fingerprint).toBe(request.value.fingerprint);
    if (row.operation === "compute-expiry") {
      const without = expectedRequest(identity.value.fingerprint);
      expect(without.status).toBe("ok");
      if (without.status === "ok") {
        expect(result.value.request.fingerprint).not.toBe(without.value.fingerprint);
      }
    }
  });
});
