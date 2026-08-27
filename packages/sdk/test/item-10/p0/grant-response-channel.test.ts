import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { canonicalExactRefBytes } from "../../../src/admin/core/domain/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../src/kernel/canonical-integer.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import {
  checkGrantResponseChannelProofV1,
  computeGrantResponseChannelProofV1,
} from "../../../src/agent/core/domain/grant-response-channel.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "compute" | "check";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-10-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/grant-response-channel.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/grant-response-channel.ts", import.meta.url),
  "utf8",
);
const TEXT_ENCODER = new TextEncoder();
const TAG = "prologue-grant-response-channel-v1\0";
const REQUIRED_IDS = Object.freeze([
  "legal-allow-channel",
  "pending-revision-not-one",
  "extra-callback",
  "extra-receipt",
  "extra-event",
  "caller-digest-extra",
  "check-session-mismatch",
  "five-key-receipt-illegal",
]);

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, bytes.byteLength, false);
  out.set(bytes, 4);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function independentDigest(input: {
  ownerNamespaceDigest: `sha256:${string}`;
  sessionRef: { kind: "session"; id: string; revision: number };
  operationRef: { kind: "operation"; id: string; revision: number };
  pendingIssuanceRef: { kind: "pending"; id: string; revision: number };
  respondedPendingRevision: number;
}): `sha256:${string}` {
  const revisionBytes = canonicalSafeIntegerDecimalBytes(input.respondedPendingRevision);
  if (revisionBytes === undefined) throw new Error("revision");
  return sha256Digest(
    concat([
      TEXT_ENCODER.encode(TAG),
      frame(TEXT_ENCODER.encode(input.ownerNamespaceDigest)),
      frame(canonicalExactRefBytes(input.sessionRef, "session")),
      frame(canonicalExactRefBytes(input.operationRef, "operation")),
      frame(canonicalExactRefBytes(input.pendingIssuanceRef, "pending")),
      frame(revisionBytes),
      frame(TEXT_ENCODER.encode("allow")),
    ]),
  );
}

const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  ownerNamespaceDigest:
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  pendingIssuanceRef: Object.freeze({ kind: "pending" as const, id: "pending-1", revision: 1 }),
  respondedPendingRevision: 1,
});

describe("WO-ITEM-10-003 grant response-channel proof", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(JSON.stringify(FIXTURE)).not.toMatch(/sha256:[0-9a-f]{64}"\s*,\s*"digest"/);
    expect(SOURCE).toContain("computeGrantResponseChannelProofV1");
    expect(SOURCE).toContain("checkGrantResponseChannelProofV1");
    expect(SOURCE).toContain("prologue-grant-response-channel-v1");
    expect(SOURCE).not.toContain('ExactRef<"response-channel">');
    expect(SOURCE).not.toContain("new Date");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "compute") {
      const result = computeGrantResponseChannelProofV1(row.input);
      expect(result.status).toBe(row.expected.status);
      if (result.status === "error") {
        expect(result.code).toBe(row.expected.code);
        return;
      }
      expect(row.expected.status).toBe("ok");
      const expectedDigest = independentDigest({
        ownerNamespaceDigest: row.input.ownerNamespaceDigest as `sha256:${string}`,
        sessionRef: row.input.sessionRef as { kind: "session"; id: string; revision: number },
        operationRef: row.input.operationRef as { kind: "operation"; id: string; revision: number },
        pendingIssuanceRef: row.input.pendingIssuanceRef as {
          kind: "pending";
          id: string;
          revision: number;
        },
        respondedPendingRevision: row.input.respondedPendingRevision as number,
      });
      expect(result.value.digest).toBe(expectedDigest);
      expect(result.value.proofVersion).toBe("grant-response-channel-v1");
      expect(Object.isFrozen(result.value)).toBe(true);
      return;
    }
    const computed = computeGrantResponseChannelProofV1(LEGAL);
    if (computed.status !== "ok") throw new Error("legal compute");
    const mutatedSession = Object.freeze({
      kind: "session" as const,
      id: String(row.input.mutatedSessionId),
      revision: 1,
    });
    const result = checkGrantResponseChannelProofV1(Object.freeze({
      schemaVersion: 1,
      proof: computed.value,
      expected: Object.freeze({
        ownerNamespaceDigest: LEGAL.ownerNamespaceDigest,
        sessionRef: mutatedSession,
        operationRef: LEGAL.operationRef,
        pendingIssuanceRef: LEGAL.pendingIssuanceRef,
        respondedPendingRevision: LEGAL.respondedPendingRevision,
      }),
    }));
    expect(result.status).toBe(row.expected.status);
    if (result.status === "error") expect(result.code).toBe(row.expected.code);
  });

  it("check accepts matching expected constituents", () => {
    const computed = computeGrantResponseChannelProofV1(LEGAL);
    if (computed.status !== "ok") throw new Error("legal compute");
    const result = checkGrantResponseChannelProofV1(Object.freeze({
      schemaVersion: 1,
      proof: computed.value,
      expected: Object.freeze({
        ownerNamespaceDigest: LEGAL.ownerNamespaceDigest,
        sessionRef: LEGAL.sessionRef,
        operationRef: LEGAL.operationRef,
        pendingIssuanceRef: LEGAL.pendingIssuanceRef,
        respondedPendingRevision: LEGAL.respondedPendingRevision,
      }),
    }));
    expect(result).toEqual({ status: "ok" });
  });
});
