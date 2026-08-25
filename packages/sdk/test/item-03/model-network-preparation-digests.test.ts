import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { computeNetworkRequestDigestV1 } from "../../src/model/core/domain/network-request-digest.js";
import { computeModelNetworkGuardDigestV1 } from "../../src/model/core/domain/network-guard-digest.js";
import { computeModelNetworkPreparationReceiptDigestV1 } from "../../src/model/core/domain/network-preparation-receipt-digest.js";
import { computeModelNetworkPreparationDigestsV1 } from "../../src/model/core/domain/network-preparation-digests.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-preparation-digests";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-preparation-digests.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-preparation-digests.ts", import.meta.url),
  "utf8",
);
const RECEIPT_SOURCE = readFileSync(
  new URL("../../src/model/core/domain/network-preparation-receipt-digest.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-compose",
  "extra-key",
  "origin-forbidden",
]);

function expectedFromParts(input: Record<string, unknown>) {
  const request = computeNetworkRequestDigestV1({
    schemaVersion: 1,
    runtimeInstanceRef: input.runtimeInstanceRef,
    operationRef: input.operationRef,
    attemptRef: input.attemptRef,
    resolutionUseReceiptDigest: input.resolutionUseReceiptDigest,
    adapterRef: input.adapterRef,
    routeProfileRef: input.routeProfileRef,
    routeKey: input.routeKey,
    headerName: input.headerName,
    headerValue: input.headerValue,
    requestBodyDigest: input.requestBodyDigest,
    connectTimeoutMs: input.connectTimeoutMs,
    idleTimeoutMs: input.idleTimeoutMs,
    totalTimeoutMs: input.totalTimeoutMs,
  });
  if (request.status !== "ok") throw new Error("request");
  const guard = computeModelNetworkGuardDigestV1({
    schemaVersion: 1,
    networkRequestDigest: request.value.networkRequestDigest,
    credentialUseTokenRef: input.credentialUseTokenRef,
    credentialAuthorizationReceiptDigest: input.credentialAuthorizationReceiptDigest,
    enforcementLeaseRef: input.enforcementLeaseRef,
    policyReceiptRef: input.policyReceiptRef,
    effectRef: input.effectRef,
    targetFingerprint: input.targetFingerprint,
    hostCapabilityDigest: input.hostCapabilityDigest,
    expiresAtMs: input.expiresAtMs,
  });
  if (guard.status !== "ok") throw new Error("guard");
  const receipt = computeModelNetworkPreparationReceiptDigestV1({
    schemaVersion: 1,
    runtimeInstanceRef: input.runtimeInstanceRef,
    operationRef: input.operationRef,
    attemptRef: input.attemptRef,
    adapterRef: input.adapterRef,
    routeProfileRef: input.routeProfileRef,
    credentialUseTokenRef: input.credentialUseTokenRef,
    credentialAuthorizationReceiptDigest: input.credentialAuthorizationReceiptDigest,
    enforcementLeaseRef: input.enforcementLeaseRef,
    policyReceiptRef: input.policyReceiptRef,
    effectRef: input.effectRef,
    targetFingerprint: input.targetFingerprint,
    hostCapabilityDigest: input.hostCapabilityDigest,
    requestBodyDigest: input.requestBodyDigest,
    networkRequestDigest: request.value.networkRequestDigest,
    expiresAtMs: input.expiresAtMs,
    guardDigest: guard.value.guardDigest,
  });
  if (receipt.status !== "ok") throw new Error("receipt");
  return {
    schemaVersion: 1 as const,
    networkRequestDigest: request.value.networkRequestDigest,
    guardDigest: guard.value.guardDigest,
    receiptDigest: receipt.value.receiptDigest,
  };
}

describe("WO-ITEM-03-012-O computeModelNetworkPreparationDigestsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("network-preparation-digests");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = computeModelNetworkPreparationDigestsV1(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: expectedFromParts(row.input),
    });
  });

  it("timeout failure stays invalid and does not invent a receipt", () => {
    const legal = FIXTURE.cases[0]?.input;
    expect(legal).toBeTruthy();
    if (!legal) return;
    expect(computeModelNetworkPreparationDigestsV1({
      ...legal,
      connectTimeoutMs: 1,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("source composes the three Domain seams and stays off Host", () => {
    expect(SOURCE).toContain("computeModelNetworkPreparationDigestsV1");
    expect(SOURCE).toContain("computeNetworkRequestDigestV1");
    expect(SOURCE).toContain("computeModelNetworkGuardDigestV1");
    expect(SOURCE).toContain("computeModelNetworkPreparationReceiptDigestV1");
    expect(SOURCE).not.toContain("prologue-model-network-request-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(RECEIPT_SOURCE).not.toContain("computeModelNetworkPreparationDigestsV1");
  });
});
