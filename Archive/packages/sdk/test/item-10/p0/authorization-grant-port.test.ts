import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createTauriAuthorizationGrantPort,
  decodeAuthorizationGrantTransport,
} from "../../../src/host/tauri/authorization-grant.js";
import { compileIssueAuthorizationGrantIntentV1 } from "../../../src/agent/core/domain/authorization-grant-intent.js";

const SOURCE = readFileSync(
  new URL("../../../src/host/tauri/authorization-grant.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/ports/authorization-grant-port.ts", import.meta.url),
  "utf8",
);
const CONTRACT_SOURCE = readFileSync(
  new URL("../../../src/host/contract.ts", import.meta.url),
  "utf8",
);
const HASH = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EXPIRES = "2020-01-01T00:00:00.000Z";

const LEGAL_ISSUE = Object.freeze({
  schemaVersion: 1 as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
  effectClass: "mutating_local" as const,
  capability: Object.freeze({ kind: "path" as const, operation: "write" as const }),
  implementationRef: Object.freeze({ kind: "tool" as const, id: "tool-1", revision: 1 }),
  inputHash: HASH,
  permissionSnapshotHash: HASH,
  pendingIssuanceRef: Object.freeze({ kind: "pending" as const, id: "pending-1", revision: 1 }),
  respondedPendingRevision: 1,
  expiresAt: EXPIRES,
  idempotencyKey: "grant-1",
});

const SNAPSHOT = Object.freeze({
  schemaVersion: 1 as const,
  grantVersion: "authorization-grant-v1" as const,
  ref: Object.freeze({ kind: "authorization-grant" as const, id: "grant:issued", revision: 1 }),
  ownerNamespaceDigest: HASH,
  sessionRef: LEGAL_ISSUE.sessionRef,
  operationRef: LEGAL_ISSUE.operationRef,
  effectRef: LEGAL_ISSUE.effectRef,
  effectClass: LEGAL_ISSUE.effectClass,
  capability: LEGAL_ISSUE.capability,
  implementationRef: LEGAL_ISSUE.implementationRef,
  inputHash: HASH,
  permissionSnapshotHash: HASH,
  pendingIssuanceRef: LEGAL_ISSUE.pendingIssuanceRef,
  respondedPendingRevision: 1,
  expiresAt: EXPIRES,
  channelProofDigest: HASH,
  nonceConsumed: false,
  status: "active" as const,
});

describe("WO-ITEM-10-003 AuthorizationGrant Port", () => {
  it("factory and closed Port surface", () => {
    expect(SOURCE).toContain("createTauriAuthorizationGrantPort");
    expect(SOURCE).not.toContain("new Date");
    expect(PORT_SOURCE).not.toContain("consume");
    expect(PORT_SOURCE).not.toContain("lookup");
    expect(CONTRACT_SOURCE).not.toContain("authorizationGrant:");
    const port = createTauriAuthorizationGrantPort(Object.freeze({
      getBridge: () => Object.freeze({
        async authorizationGrantIssue() { return SNAPSHOT; },
        async authorizationGrantInspect() { return SNAPSHOT; },
        async authorizationGrantRevoke() { return Object.freeze({ ...SNAPSHOT, status: "revoked" as const }); },
      }),
    }));
    expect(Object.keys(port).sort()).toEqual(["inspect", "issue", "revoke"]);
    expect(port).not.toHaveProperty("consume");
    expect(port).not.toHaveProperty("lookup");
  });

  it("legal issue compiles and returns snapshot", async () => {
    const compiled = compileIssueAuthorizationGrantIntentV1(LEGAL_ISSUE);
    expect(compiled.status).toBe("ok");
    const calls: unknown[] = [];
    const port = createTauriAuthorizationGrantPort(Object.freeze({
      getBridge: () => Object.freeze({
        async authorizationGrantIssue(input: unknown) {
          calls.push(input);
          return SNAPSHOT;
        },
        async authorizationGrantInspect() { return SNAPSHOT; },
        async authorizationGrantRevoke() { return SNAPSHOT; },
      }),
    }));
    const value = await port.issue(LEGAL_ISSUE);
    expect(value.grantVersion).toBe("authorization-grant-v1");
    expect(value.ref.kind).toBe("authorization-grant");
    expect(value.nonceConsumed).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("issue extra key is GRANT_INPUT_INVALID before transport", async () => {
    const calls: unknown[] = [];
    const port = createTauriAuthorizationGrantPort(Object.freeze({
      getBridge: () => Object.freeze({
        async authorizationGrantIssue(input: unknown) { calls.push(input); return SNAPSHOT; },
        async authorizationGrantInspect() { return SNAPSHOT; },
        async authorizationGrantRevoke() { return SNAPSHOT; },
      }),
    }));
    await expect(port.issue(Object.freeze({ ...LEGAL_ISSUE, owner: "x" }))).rejects.toMatchObject({
      code: "GRANT_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "issue",
    });
    expect(calls).toHaveLength(0);
  });

  it("inspect and revoke compile closed envelopes", async () => {
    const port = createTauriAuthorizationGrantPort(Object.freeze({
      getBridge: () => Object.freeze({
        async authorizationGrantIssue() { return SNAPSHOT; },
        async authorizationGrantInspect() { return SNAPSHOT; },
        async authorizationGrantRevoke() {
          return Object.freeze({ ...SNAPSHOT, status: "revoked" as const, nonceConsumed: false });
        },
      }),
    }));
    const inspected = await port.inspect(Object.freeze({
      schemaVersion: 1,
      ref: SNAPSHOT.ref,
    }));
    expect(inspected.status).toBe("active");
    const revoked = await port.revoke(Object.freeze({
      schemaVersion: 1,
      ref: SNAPSHOT.ref,
      idempotencyKey: "revoke-1",
    }));
    expect(revoked.status).toBe("revoked");
  });

  it("decodeAuthorizationGrantTransport maps revoked and unavailable", async () => {
    await expect(
      decodeAuthorizationGrantTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "GRANT_REVOKED", retry: "never", recovery: "fix_input" },
        }),
        "inspect",
      ),
    ).rejects.toMatchObject({
      code: "GRANT_REVOKED",
      retry: "never",
      recovery: "fix_input",
      operation: "inspect",
    });
    await expect(
      decodeAuthorizationGrantTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "GRANT_UNAVAILABLE", retry: "after_restart", recovery: "reopen_runtime" },
        }),
        "issue",
      ),
    ).rejects.toMatchObject({
      code: "GRANT_UNAVAILABLE",
      retry: "after_restart",
      recovery: "reopen_runtime",
      operation: "issue",
    });
  });
});
