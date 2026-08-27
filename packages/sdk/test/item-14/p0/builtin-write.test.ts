import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  FileCommitReceiptV1,
  FileWriteError,
  FileWriteErrorCode,
  FileWriteOperation,
  FileWritePort,
  OpaquePathRef,
  PatchProposal,
} from "../../../src/agent/core/ports/file-port.js";
import { createWriteFileBuiltin } from "../../../src/tool/adapters/builtin/write-file.js";

type Calls = Readonly<{
  preparePatch: number;
  commitPatch: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "write-file" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/builtin-write.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/write-file.ts", import.meta.url),
  "utf8",
);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ROOT = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:item14-write",
  revision: 1,
});
const PATH_REF = Object.freeze({
  kind: "opaque-path" as const,
  id: "path:notes.txt",
  revision: 1,
});
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "op:item14-write",
  revision: 1,
});
const PROPOSAL_REF = Object.freeze({
  kind: "patch-proposal" as const,
  id: "proposal:item14-write",
  revision: 1,
});

const CASE_IDS = [
  "write-ok",
  "extra-key",
  "origin-forbidden",
  "hunk-forbidden",
  "edit-file-blocked",
  "run-command-blocked",
  "checkpoint-required",
  "file-policy-denied",
  "factory-missing-files",
  "factory-missing-commit",
] as const;

const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "classification",
  "proposalRef",
  "snapshotRef",
  "writeCount",
] as const);

function assertDeepFrozen(value: unknown): void {
  expect(Object.isFrozen(value)).toBe(true);
  if (typeof value !== "object" || value === null) return;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function targetRef(): OpaquePathRef {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: PATH_REF,
    rootRef: ROOT,
    grantRevision: 1,
    kind: "file" as const,
    sizeClass: "empty" as const,
    mtimeMs: null,
    identityFingerprint: DIGEST,
    safeRelativeDisplay: "notes.txt",
  });
}

function legalPrepare(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    rootRef: ROOT,
    targetRef: targetRef(),
    baseFingerprint: OTHER,
    patch: Object.freeze({
      schemaVersion: 1 as const,
      grammar: "replace-text-v1" as const,
      text: "next",
    }),
    operationRef: OPERATION_REF,
    idempotencyKey: "patch-item14-write",
  };
}

function legalCommit(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    proposalRef: PROPOSAL_REF,
    expectedProposalRevision: 1,
    expectedTargetFingerprint: DIGEST,
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect:item14-write", revision: 1 }),
    authorizationGrantRef: Object.freeze({
      kind: "authorization-grant" as const,
      id: "grant:item14-write",
      revision: 1,
    }),
    policyReceiptRef: Object.freeze({
      kind: "policy-receipt" as const,
      id: "policy:item14-write",
      revision: 1,
    }),
    sandboxLeaseRef: Object.freeze({
      kind: "sandbox-lease" as const,
      id: "lease:item14-write",
      revision: 1,
    }),
    dispatchFenceRef: Object.freeze({
      kind: "dispatch-fence" as const,
      id: "fence:item14-write",
      revision: 1,
    }),
    checkpointRef: Object.freeze({
      kind: "checkpoint" as const,
      id: "checkpoint:item14-write",
      revision: 1,
    }),
    secretScanDecisionRef: Object.freeze({
      kind: "secret-scan-decision" as const,
      id: "secret:item14-write",
      revision: 1,
    }),
  };
}

function writeError(code: FileWriteErrorCode, operation: FileWriteOperation): FileWriteError {
  return Object.assign(new Error(code), {
    name: "FileWriteError",
    code,
    retry: "never" as const,
    recovery: "none" as const,
    operation,
  });
}

function createScriptedPort(options: {
  throwCode?: string | undefined;
} = {}): { port: FileWritePort; snapshot: () => Calls; order: () => readonly string[] } {
  const counts = { preparePatch: 0, commitPatch: 0 };
  const order: string[] = [];
  const port: FileWritePort = {
    async preparePatch() {
      counts.preparePatch += 1;
      order.push("preparePatch");
      const snapshot: PatchProposal = Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: "patch-proposal-v1" as const,
        ref: PROPOSAL_REF,
        rootRef: ROOT,
        operationRef: OPERATION_REF,
        baseFingerprint: OTHER,
        textHash: DIGEST,
        textLength: 4,
        status: "held" as const,
      });
      return snapshot;
    },
    async commitPatch() {
      counts.commitPatch += 1;
      order.push("commitPatch");
      if (options.throwCode === "CHECKPOINT_REQUIRED") {
        throw writeError("CHECKPOINT_REQUIRED", "commitPatch");
      }
      if (options.throwCode === "FILE_POLICY_DENIED") {
        throw writeError("FILE_POLICY_DENIED", "commitPatch");
      }
      if (options.throwCode === "SECRET_SCAN_REQUIRED") {
        throw writeError("SECRET_SCAN_REQUIRED", "commitPatch");
      }
      if (options.throwCode === "SANDBOX_LEASE_EXPIRED") {
        throw writeError("SANDBOX_LEASE_EXPIRED", "commitPatch");
      }
      const receipt: FileCommitReceiptV1 = Object.freeze({
        schemaVersion: 1 as const,
        classification: "succeeded" as const,
        proposalRef: PROPOSAL_REF,
        snapshotRef: null,
        writeCount: 1 as const,
      });
      return receipt;
    },
  };
  return {
    port,
    snapshot: () => ({ ...counts }),
    order: () => [...order],
  };
}

function buildInvokeInput(row: FixtureCase): unknown {
  const envelope: Record<string, unknown> = {};
  if (typeof row.input.kind === "string") envelope.kind = row.input.kind;
  if (row.input.kind === "write-file" || row.input.kind === undefined) {
    envelope.prepare = legalPrepare();
    envelope.commit = legalCommit();
  }
  if (row.input.extra === true) envelope.extra = true;
  if (typeof row.input.origin === "string") envelope.origin = row.input.origin;
  if (row.input.hunk !== undefined) envelope.hunk = row.input.hunk;
  if (typeof row.input.path === "string") envelope.path = row.input.path;
  if (row.input.fetch !== undefined) envelope.fetch = row.input.fetch;
  return envelope;
}

function factoryInput(row: FixtureCase, port: FileWritePort): unknown {
  if (row.input.missingCommit === true) {
    return Object.freeze({
      files: Object.freeze({
        preparePatch: port.preparePatch.bind(port),
      }),
    });
  }
  return row.input;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
  order: readonly string[];
}> {
  const throwCode = typeof row.input.portError === "string" ? row.input.portError : undefined;
  const scripted = createScriptedPort(throwCode === undefined ? {} : { throwCode });
  try {
    if (row.operation === "factory") {
      createWriteFileBuiltin(factoryInput(row, scripted.port));
      return { calls: scripted.snapshot(), order: scripted.order() };
    }
    const builtin = createWriteFileBuiltin({ files: scripted.port });
    const result = await builtin.invoke(buildInvokeInput(row));
    return { result, calls: scripted.snapshot(), order: scripted.order() };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: scripted.snapshot(), order: scripted.order() };
  }
}

describe("FX-ITEM-14-017 write-file builtin", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.result).toBeUndefined();
      return;
    }
    expect(observed.error).toBeUndefined();
    assertDeepFrozen(observed.result);
    expect(observed.order).toEqual(["preparePatch", "commitPatch"]);
    const receipt = observed.result as FileCommitReceiptV1;
    expect(Object.keys(receipt)).toEqual([...RECEIPT_KEYS]);
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.classification).toBe("succeeded");
    expect(receipt.writeCount).toBe(1);
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("callback");
    expect(encoded).not.toContain("execute");
    expect(encoded).not.toContain("\"text\"");
  });

  it("does not touch object getters while reading invoke input", async () => {
    const scripted = createScriptedPort({});
    const builtin = createWriteFileBuiltin({ files: scripted.port });
    let gets = 0;
    const input = new Proxy(
      {
        prepare: legalPrepare(),
        commit: legalCommit(),
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const result = await builtin.invoke(input);
    expect(gets).toBe(0);
    expect((result as FileCommitReceiptV1).classification).toBe("succeeded");
    expect(scripted.snapshot()).toEqual({ preparePatch: 1, commitPatch: 1 });
  });

  it("repeats invoke without memoizing Port calls", async () => {
    const scripted = createScriptedPort({});
    const builtin = createWriteFileBuiltin({ files: scripted.port });
    const input = buildInvokeInput(FIXTURE.cases[0]!);
    await builtin.invoke(input);
    await builtin.invoke(input);
    expect(scripted.snapshot()).toEqual({ preparePatch: 2, commitPatch: 2 });
  });

  it("blocks script and web-fetch without touching Port", async () => {
    const scripted = createScriptedPort({});
    const builtin = createWriteFileBuiltin({ files: scripted.port });
    for (const kind of ["script", "web-fetch"] as const) {
      await expect(builtin.invoke({ kind })).rejects.toMatchObject({
        code: "TOOL_DISPATCH_UNAVAILABLE",
      });
    }
    expect(scripted.snapshot()).toEqual({ preparePatch: 0, commitPatch: 0 });
  });

  it("rethrows secret-scan and sandbox-lease Host codes", async () => {
    for (const code of ["SECRET_SCAN_REQUIRED", "SANDBOX_LEASE_EXPIRED"] as const) {
      const scripted = createScriptedPort({ throwCode: code });
      const builtin = createWriteFileBuiltin({ files: scripted.port });
      await expect(builtin.invoke({
        prepare: legalPrepare(),
        commit: legalCommit(),
      })).rejects.toMatchObject({ code, operation: "commitPatch" });
      expect(scripted.snapshot()).toEqual({ preparePatch: 1, commitPatch: 1 });
    }
  });

  it("source stays a write-file Port adapter", () => {
    expect(SOURCE).toContain("createWriteFileBuiltin");
    expect(SOURCE).toContain("preparePatch");
    expect(SOURCE).toContain("commitPatch");
    expect(SOURCE).toContain("mutating_local");
    expect(SOURCE).not.toContain("compilePreparePatchIntent");
    expect(SOURCE).not.toContain("compileCommitPatchIntent");
    expect(SOURCE).not.toContain("agent/domain");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("node:fs");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("createEditFile");
    expect(SOURCE).not.toContain("createRunCommand");
    expect(SOURCE).not.toContain("createScriptBuiltin");
    expect(SOURCE).not.toContain("FX-ITEM-14-003");
    expect(SOURCE).not.toContain("FX-ITEM-14-005");
  });
});
