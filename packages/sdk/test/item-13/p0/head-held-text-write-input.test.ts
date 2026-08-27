import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHeadHeldTextWriteInputV1 } from "../../../src/agent/core/domain/head-held-text-write-input.js";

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
  fixtureId: "FX-ITEM-13-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/head-held-text-write-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/head-held-text-write-input.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-queue-ref",
  "extra-result-idempotency-key",
  "bolt-twelve-keys",
  "bind-twelve-keys",
  "hatch-ten-keys",
  "seal-thirteen-keys",
  "write-key-equals-scan-key",
  "queue-revision-not-one",
  "id-not-qitem-prefix",
]);
const VALUE_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "proposalRef",
  "writeIdempotencyKey",
  "queueRef",
]);
const INVALID = Object.freeze({ status: "error", code: "PATCH_INVALID" });
const ROOT_REF = Object.freeze({
  kind: "authorized-root" as const,
  id: "root-1",
  revision: 1,
});
const PATH_REF = Object.freeze({
  kind: "opaque-path" as const,
  id: "path.hello",
  revision: 1,
});
const LEASE_REF = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease-1",
  revision: 1,
});
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:p1",
  revision: 1,
});
const QUEUE_REF = Object.freeze({
  kind: "file-mutation-queue-item" as const,
  id: "qitem:abc1",
  revision: 1,
});
const SNAPSHOT_REF = Object.freeze({
  kind: "checkpoint-snapshot" as const,
  id: "snapshot:abc1",
  revision: 1,
});
const TARGET_FINGERPRINT = `sha256:${"aa".repeat(32)}`;
const CAPABILITY_DIGEST = `sha256:${"bb".repeat(32)}`;

function legalMin(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    checkpointId: "cp.hello",
    rootRef: ROOT_REF,
    pathRef: PATH_REF,
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: TARGET_FINGERPRINT,
    idempotencyKey: "scan.hello",
    leaseRef: LEASE_REF,
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
    proposalRef: PROPOSAL_REF,
    writeIdempotencyKey: "write.hello",
    queueRef: QUEUE_REF,
    ...overrides,
  });
}

function boltTwelve() {
  return Object.freeze({
    schemaVersion: 1 as const,
    checkpointId: "cp.hello",
    rootRef: ROOT_REF,
    pathRef: PATH_REF,
    relativeSegments: Object.freeze(["a"]),
    targetFingerprint: TARGET_FINGERPRINT,
    idempotencyKey: "scan.hello",
    leaseRef: LEASE_REF,
    mode: "write",
    expectedCapabilityDigest: CAPABILITY_DIGEST,
    proposalRef: PROPOSAL_REF,
    writeIdempotencyKey: "write.hello",
  });
}

function expectOkInput(
  result: ReturnType<typeof validateHeadHeldTextWriteInputV1>,
  input: unknown,
  rootRef: Readonly<{ kind: "authorized-root"; id: string; revision: number }> = ROOT_REF,
  extra?: Readonly<{
    checkpointId?: string;
    idempotencyKey?: string;
    mode?: string;
    writeIdempotencyKey?: string;
  }>,
): void {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(Object.keys(result)).toEqual(["status", "value"]);
  expect(Object.keys(result.value)).toEqual([...VALUE_KEYS]);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.value)).toBe(true);
  expect(Object.isFrozen(result.value.rootRef)).toBe(true);
  expect(Object.isFrozen(result.value.pathRef)).toBe(true);
  expect(Object.isFrozen(result.value.leaseRef)).toBe(true);
  expect(Object.isFrozen(result.value.proposalRef)).toBe(true);
  expect(Object.isFrozen(result.value.queueRef)).toBe(true);
  expect(Object.isFrozen(result.value.relativeSegments)).toBe(true);
  expect(result.value).not.toBe(input);
  expect(result.value.schemaVersion).toBe(1);
  expect(result.value.checkpointId).toBe(extra?.checkpointId ?? "cp.hello");
  expect(result.value.rootRef).toEqual(rootRef);
  expect(result.value.pathRef).toEqual(PATH_REF);
  expect(result.value.relativeSegments).toEqual(["a"]);
  expect(result.value.targetFingerprint).toBe(TARGET_FINGERPRINT);
  expect(result.value.idempotencyKey).toBe(extra?.idempotencyKey ?? "scan.hello");
  expect(result.value.leaseRef).toEqual(LEASE_REF);
  expect(result.value.mode).toBe(extra?.mode ?? "write");
  expect(result.value.expectedCapabilityDigest).toBe(CAPABILITY_DIGEST);
  expect(result.value.proposalRef).toEqual(PROPOSAL_REF);
  expect(result.value.writeIdempotencyKey).toBe(extra?.writeIdempotencyKey ?? "write.hello");
  expect(result.value.queueRef).toEqual(QUEUE_REF);
  expect(result.value.writeIdempotencyKey).not.toBe(result.value.idempotencyKey);
  expect(result.value.targetFingerprint).not.toBe(result.value.expectedCapabilityDigest);
  expect(Object.prototype.hasOwnProperty.call(result.value, "kind")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "status")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "snapshotVersion")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "resultIdempotencyKey")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(result.value, "started")).toBe(false);
  if (
    typeof input === "object" &&
    input !== null &&
    "relativeSegments" in input &&
    Array.isArray(input.relativeSegments)
  ) {
    expect(result.value.relativeSegments).not.toBe(input.relativeSegments);
  }
}

function expectCase(
  result: ReturnType<typeof validateHeadHeldTextWriteInputV1>,
  expected: Expected,
  input: unknown,
): void {
  expect(result.status).toBe(expected.status);
  if (expected.status === "ok") {
    expectOkInput(result, input);
    return;
  }
  expect(result).toEqual({ status: "error", code: expected.code });
  expect(Object.keys(result)).toEqual(["status", "code"]);
}

describe("WO-ITEM-13-005-TOW validateHeadHeldTextWriteInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(TARGET_FINGERPRINT).not.toBe(CAPABILITY_DIGEST);
    expect(SOURCE).toContain("validateHeadHeldTextWriteInputV1");
    expect(SOURCE).toContain("authorized-root");
    expect(SOURCE).toContain("opaque-path");
    expect(SOURCE).toContain("sandbox-lease");
    expect(SOURCE).toContain("patch-proposal");
    expect(SOURCE).toContain("proposal:");
    expect(SOURCE).toContain("file-mutation-queue-item");
    expect(SOURCE).toContain("qitem:");
    expect(SOURCE).toContain("writeIdempotencyKey");
    expect(SOURCE).toContain("queueRef");
    expect(SOURCE).toContain("PATCH_INVALID");
    expect(SOURCE).toContain("Object.freeze([])");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("validateHeldTextWriteInputV1");
    expect(SOURCE).not.toContain("assert_head_then_swap");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("apply_held_text_atomically");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).not.toContain("QUEUE_INPUT_INVALID");
    expect(SOURCE).not.toContain("PATCH_TOW_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("checkpoint/");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("observability/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "tow-legal-min") {
      const input = legalMin();
      expect(Object.keys(input)).toHaveLength(13);
      expect(Object.prototype.hasOwnProperty.call(input, "kind")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "resultIdempotencyKey")).toBe(false);
      expect(input.writeIdempotencyKey).not.toBe(input.idempotencyKey);
      expect(input.relativeSegments).toEqual(["a"]);
      expect(input.proposalRef.id).toBe("proposal:p1");
      expect(input.queueRef.id).toBe("qitem:abc1");
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-missing-queue-ref") {
      const input = boltTwelve();
      expect(Object.prototype.hasOwnProperty.call(input, "queueRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(12);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-extra-result-idempotency-key") {
      const input = legalMin({ resultIdempotencyKey: "result.hello" });
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-bolt-twelve") {
      const input = boltTwelve();
      expect(Object.prototype.hasOwnProperty.call(input, "writeIdempotencyKey")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "queueRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(12);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-bind-twelve") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "scan.hello",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        proposalRef: PROPOSAL_REF,
        queueRef: QUEUE_REF,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "queueRef")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "writeIdempotencyKey")).toBe(false);
      expect(Object.keys(input)).toHaveLength(12);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-hatch-ten") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "scan.hello",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "proposalRef")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "writeIdempotencyKey")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(input, "queueRef")).toBe(false);
      expect(Object.keys(input)).toHaveLength(10);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-seal-thirteen") {
      const input = Object.freeze({
        schemaVersion: 1,
        checkpointId: "cp.hello",
        rootRef: ROOT_REF,
        pathRef: PATH_REF,
        relativeSegments: Object.freeze(["a"]),
        targetFingerprint: TARGET_FINGERPRINT,
        idempotencyKey: "scan.hello",
        leaseRef: LEASE_REF,
        mode: "write",
        expectedCapabilityDigest: CAPABILITY_DIGEST,
        proposalRef: PROPOSAL_REF,
        resultIdempotencyKey: "result.hello",
        queueRef: QUEUE_REF,
      });
      expect(Object.prototype.hasOwnProperty.call(input, "resultIdempotencyKey")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "queueRef")).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(input, "writeIdempotencyKey")).toBe(false);
      expect(Object.keys(input)).toHaveLength(13);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-write-key-equals-scan-key") {
      const input = legalMin({ writeIdempotencyKey: "scan.hello" });
      expect(input.writeIdempotencyKey).toBe(input.idempotencyKey);
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-queue-revision-not-one") {
      const input = legalMin({
        queueRef: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "qitem:abc1",
          revision: 2,
        }),
      });
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    if (row.operation === "tow-id-not-qitem") {
      const input = legalMin({
        queueRef: Object.freeze({
          kind: "file-mutation-queue-item",
          id: "abc1",
          revision: 1,
        }),
      });
      expectCase(validateHeadHeldTextWriteInputV1(input), row.expected, input);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover extras and repeats the same input", () => {
    expect(validateHeadHeldTextWriteInputV1(legalMin({ kind: "file" }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ status: "written" }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ text: "x" }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ bytes: true }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ path: "x" }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ execute: true }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ touch: true }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ started: true }))).toEqual(INVALID);
    expect(
      validateHeadHeldTextWriteInputV1(legalMin({ snapshotVersion: "held-text-write-v1" })),
    ).toEqual(INVALID);
    expect(
      validateHeadHeldTextWriteInputV1(
        Object.freeze({
          schemaVersion: 1,
          snapshotVersion: "held-text-write-v1",
          proposalRef: PROPOSAL_REF,
          snapshotRef: SNAPSHOT_REF,
          status: "written",
        }),
      ),
    ).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1([])).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ schemaVersion: -0 }))).toEqual(INVALID);
    expect(validateHeadHeldTextWriteInputV1(legalMin({ relativeSegments: Object.freeze([]) }))).toEqual(
      INVALID,
    );
    expect(validateHeadHeldTextWriteInputV1(legalMin({ relativeSegments: Object.freeze(["."]) }))).toEqual(
      INVALID,
    );
    expect(validateHeadHeldTextWriteInputV1(legalMin({ relativeSegments: Object.freeze([".."]) }))).toEqual(
      INVALID,
    );
    expect(validateHeadHeldTextWriteInputV1(legalMin({ writeIdempotencyKey: "write hello" }))).toEqual(
      INVALID,
    );
    expect(
      validateHeadHeldTextWriteInputV1(
        Object.freeze({
          schemaVersion: 1,
          rootRef: ROOT_REF,
          relativeSegments: Object.freeze(["a"]),
          targetFingerprint: TARGET_FINGERPRINT,
          leaseRef: LEASE_REF,
          mode: "write",
          expectedCapabilityDigest: CAPABILITY_DIGEST,
          kind: "file" as const,
          idempotencyKey: "path-1",
        }),
      ),
    ).toEqual(INVALID);
    expect(
      validateHeadHeldTextWriteInputV1(
        legalMin({
          rootRef: Object.freeze({ kind: "authorized-root", id: "root\0-1", revision: 1 }),
        }),
      ),
    ).toEqual(INVALID);
    const slashRoot = Object.freeze({ kind: "authorized-root" as const, id: "root/1", revision: 1 });
    const slashInput = legalMin({ rootRef: slashRoot });
    expectOkInput(validateHeadHeldTextWriteInputV1(slashInput), slashInput, slashRoot);
    const spaceKey = legalMin({ idempotencyKey: "scan hello" });
    expectOkInput(validateHeadHeldTextWriteInputV1(spaceKey), spaceKey, ROOT_REF, {
      idempotencyKey: "scan hello",
    });
    const first = validateHeadHeldTextWriteInputV1(legalMin());
    const second = validateHeadHeldTextWriteInputV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
  });
});
