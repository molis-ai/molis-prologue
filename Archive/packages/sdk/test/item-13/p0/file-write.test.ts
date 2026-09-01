import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../../src/host/errors.js";
import {
  createTauriFileWritePort,
  decodeFileWriteTransport,
} from "../../../src/host/tauri/file-write.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparePatch" | "commitPatch";
  input?: Record<string, unknown>;
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-13/file-write.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/host/tauri/file-write.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/ports/file-port.ts", import.meta.url),
  "utf8",
);
const CONTRACT_SOURCE = readFileSync(
  new URL("../../../src/host/contract.ts", import.meta.url),
  "utf8",
);
const HOST_TAURI_SOURCE = readFileSync(
  new URL("../../../src/host/tauri.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-prepare",
  "prepare-extra-key",
  "prepare-directory",
  "commit-extra-key",
  "commit-malformed-keys",
  "file-policy-denied-wire",
  "secret-scan-required-wire",
  "checkpoint-required-wire",
]);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "path-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 });
const PROPOSAL_REF = Object.freeze({ kind: "patch-proposal" as const, id: "proposal:held", revision: 1 });

const SNAPSHOT = Object.freeze({
  schemaVersion: 1 as const,
  snapshotVersion: "patch-proposal-v1" as const,
  ref: PROPOSAL_REF,
  rootRef: ROOT_REF,
  operationRef: OPERATION_REF,
  baseFingerprint: OTHER,
  textHash: DIGEST,
  textLength: 4,
  status: "held" as const,
});

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "rootRef",
  "operationRef",
  "baseFingerprint",
  "textHash",
  "textLength",
  "status",
]);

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

function legalPrepare(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: ROOT_REF,
    targetRef: targetRef(),
    baseFingerprint: OTHER,
    patch: Object.freeze({
      schemaVersion: 1 as const,
      grammar: "replace-text-v1" as const,
      text: "next",
    }),
    operationRef: OPERATION_REF,
    idempotencyKey: "patch-1",
    ...overrides,
  });
}

function legalCommit(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    proposalRef: PROPOSAL_REF,
    expectedProposalRevision: 1,
    expectedTargetFingerprint: DIGEST,
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    authorizationGrantRef: Object.freeze({ kind: "authorization-grant" as const, id: "grant-1", revision: 1 }),
    policyReceiptRef: Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 }),
    sandboxLeaseRef: Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 }),
    dispatchFenceRef: Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 }),
    checkpointRef: Object.freeze({ kind: "checkpoint" as const, id: "checkpoint-1", revision: 1 }),
    secretScanDecisionRef: Object.freeze({ kind: "secret-scan-decision" as const, id: "secret-1", revision: 1 }),
    ...overrides,
  });
}

function inputFor(row: FixtureCase): unknown {
  if (row.id === "prepare-extra-key") return legalPrepare({ lease: "x" });
  if (row.id === "prepare-directory") return legalPrepare({ targetRef: targetRef({ kind: "directory" }) });
  if (row.id === "commit-extra-key") return legalCommit({ path: "x" });
  if (row.id === "commit-malformed-keys") return Object.freeze({ schemaVersion: 1, proposalRef: PROPOSAL_REF });
  if (row.operation === "commitPatch") return legalCommit();
  return legalPrepare();
}

function wireError(row: FixtureCase): object | undefined {
  if (!row.wire || !row.wire.error) return undefined;
  return row.wire.error as object;
}

describe("WO-ITEM-13-004 Host file-write Port", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("createTauriFileWritePort");
    expect(SOURCE).toContain("compilePreparePatchIntentV1");
    expect(SOURCE).toContain("compileCommitPatchIntentV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("FX-ITEM-13-003");
    expect(SOURCE).not.toContain("FX-ITEM-13-005");
    expect(SOURCE).not.toContain("FX-ITEM-13-008");
    expect(SOURCE).not.toContain("FX-ITEM-13-009");
    expect(PORT_SOURCE).toContain("export type FileWritePort");
    expect(CONTRACT_SOURCE).not.toContain("FileWritePort");
    expect(CONTRACT_SOURCE).not.toContain("fileWrite:");
    expect(CONTRACT_SOURCE).not.toContain("files:");
    expect(HOST_TAURI_SOURCE).not.toContain("createTauriFileWritePort");
    expect(FIXTURE as object).not.toHaveProperty("text");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriFileWritePort(Object.freeze({
      getBridge: () => Object.freeze({
        async filePreparePatch(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return SNAPSHOT;
        },
        async fileCommitPatch(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return Object.freeze({
            schemaVersion: 1 as const,
            classification: "failed" as const,
            proposalRef: PROPOSAL_REF,
            snapshotRef: null,
            writeCount: 0 as const,
          });
        },
      }),
    }));
    try {
      const value = await port[row.operation](inputFor(row) as never);
      expect(row.expected.status).toBe("ok");
      expect(JSON.stringify(value)).not.toContain("\"text\"");
      expect(JSON.stringify(value)).not.toContain("/Users/");
      if (row.operation === "preparePatch") {
        const snapshot = value as typeof SNAPSHOT;
        expect(Object.keys(snapshot)).toEqual([...SNAPSHOT_KEYS]);
        expect(snapshot.schemaVersion).toBe(1);
        expect(snapshot.snapshotVersion).toBe("patch-proposal-v1");
        expect(snapshot.status).toBe("held");
        expect("text" in snapshot).toBe(false);
      }
      expect(calls).toHaveLength(1);
    } catch (error) {
      expect(row.expected.status).toBe("error");
      expect(error).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
      });
      if (row.expected.code?.startsWith("PATCH_") || row.expected.code === "FILE_POLICY_DENIED" || row.expected.code === "SECRET_SCAN_REQUIRED" || row.expected.code === "CHECKPOINT_REQUIRED") {
        expect(error).toMatchObject({ operation: row.operation });
      }
      if (row.id === "prepare-extra-key" || row.id === "prepare-directory" || row.id === "commit-extra-key" || row.id === "commit-malformed-keys") {
        expect(calls).toHaveLength(0);
      }
      expect(JSON.stringify(error)).not.toContain("/Users/");
      expect(JSON.stringify(error)).not.toContain("secret-value");
    }
  });

  it("decodeFileWriteTransport projects grant/secret/checkpoint adapters", async () => {
    await expect(decodeFileWriteTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "FILE_POLICY_DENIED", retry: "never", recovery: "none" }),
    })), "commitPatch")).rejects.toMatchObject({ code: "FILE_POLICY_DENIED", operation: "commitPatch" });
    await expect(decodeFileWriteTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "SECRET_SCAN_REQUIRED", retry: "never", recovery: "none" }),
    })), "commitPatch")).rejects.toMatchObject({ code: "SECRET_SCAN_REQUIRED" });
    await expect(decodeFileWriteTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "CHECKPOINT_REQUIRED", retry: "never", recovery: "none" }),
    })), "commitPatch")).rejects.toMatchObject({ code: "CHECKPOINT_REQUIRED" });
    await expect(decodeFileWriteTransport(Promise.reject(createRuntimeHostError("HOST_CAPABILITY_MISSING")), "preparePatch")).rejects.toMatchObject({
      code: "HOST_CAPABILITY_MISSING",
    });
  });
});
