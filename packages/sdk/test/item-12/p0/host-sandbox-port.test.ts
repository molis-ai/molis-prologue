import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../../src/host/errors.js";
import {
  createTauriHostSandboxPort,
  decodeHostSandboxTransport,
} from "../../../src/host/tauri/host-sandbox.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "capabilities" | "apply" | "assert" | "revoke";
  input: Record<string, unknown>;
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-12/host-sandbox-port.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/host/tauri/host-sandbox.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/policy/core/ports/host-sandbox-port.ts", import.meta.url),
  "utf8",
);
const CONTRACT_SOURCE = readFileSync(
  new URL("../../../src/host/contract.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-apply",
  "apply-extra-key",
  "legal-revoke",
  "legal-assert",
  "revoked-assert-wire",
  "assert-005-b-keys",
  "assert-executor-ref",
  "legal-capabilities",
  "host-capability-missing-wire",
]);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const SNAPSHOT = Object.freeze({
  schemaVersion: 1 as const,
  leaseVersion: "sandbox-lease-v1" as const,
  ref: Object.freeze({ kind: "sandbox-lease" as const, id: "lease:issued", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
  mode: "workspace_write" as const,
  expectedCapabilityDigest: DIGEST,
  issuedAtMonotonicMs: 10,
  expiresAtMonotonicMs: 1010,
  status: "active" as const,
});

const FACT = Object.freeze({
  schemaVersion: 1 as const,
  leaseVersion: "sandbox-lease-v1" as const,
  ref: Object.freeze({ kind: "sandbox-lease" as const, id: "lease:issued", revision: 1 }),
  status: "active" as const,
});

const CAPABILITIES = Object.freeze({
  schemaVersion: 1 as const,
  hostSandboxVersion: "host-sandbox-v1" as const,
  osAdapter: "none" as const,
  provenBoundaries: Object.freeze([]),
});

function wireError(row: FixtureCase): object | undefined {
  if (!row.wire || !row.wire.error) return undefined;
  return row.wire.error as object;
}

describe("WO-ITEM-12-005-D host sandbox Port", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "wire")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
    expect(SOURCE).toContain("createTauriHostSandboxPort");
    expect(SOURCE).toContain("compileApplySandboxIntentV1");
    expect(SOURCE).toContain("compileRevokeSandboxLeaseInputV1");
    expect(SOURCE).not.toContain("compileAssertSandboxBindingV1");
    expect(SOURCE).not.toContain("new Date");
    expect(PORT_SOURCE).not.toContain("inspect(");
    expect(CONTRACT_SOURCE).not.toContain("sandbox:");
    expect(CONTRACT_SOURCE).not.toContain("hostSandbox:");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriHostSandboxPort(Object.freeze({
      getBridge: () => Object.freeze({
        async hostSandboxCapabilities(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return CAPABILITIES;
        },
        async hostSandboxApply(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return SNAPSHOT;
        },
        async hostSandboxAssert(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error, operation: "assert" });
          return FACT;
        },
        async hostSandboxRevoke(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error, operation: "revoke" });
          return Object.freeze({ ...SNAPSHOT, status: "revoked" as const });
        },
      }),
    }));
    try {
      const value = await port[row.operation](row.input);
      expect(row.expected.status).toBe("ok");
      expect(JSON.stringify(value)).not.toContain("path");
      expect(JSON.stringify(value)).not.toContain("origin");
      if (row.operation === "apply" || row.operation === "revoke") {
        expect(Object.keys(value)).toEqual([...SNAPSHOT_KEYS_FOR_TEST]);
        expect(value.schemaVersion).toBe(1);
        expect(value.leaseVersion).toBe("sandbox-lease-v1");
        expect(value.ref.kind).toBe("sandbox-lease");
      } else if (row.operation === "assert") {
        expect(Object.keys(value)).toEqual(["schemaVersion", "leaseVersion", "ref", "status"]);
        expect(value.status).toBe("active");
      } else {
        expect(value).toEqual(CAPABILITIES);
        expect(value.osAdapter).toBe("none");
        expect(value.provenBoundaries).toEqual([]);
      }
      expect(calls).toHaveLength(1);
    } catch (error) {
      expect(row.expected.status).toBe("error");
      expect(error).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
      });
      if (row.expected.code?.startsWith("SANDBOX_")) {
        expect(error).toMatchObject({ operation: row.operation });
      } else {
        expect(error).not.toHaveProperty("operation");
      }
      if (
        row.id === "apply-extra-key"
        || row.id === "assert-005-b-keys"
        || row.id === "assert-executor-ref"
      ) {
        expect(calls).toHaveLength(0);
      }
    }
  });

  it("does not expose inspect on the Port", () => {
    const port = createTauriHostSandboxPort(Object.freeze({
      getBridge: () => Object.freeze({
        async hostSandboxCapabilities() { return CAPABILITIES; },
        async hostSandboxApply() { return SNAPSHOT; },
        async hostSandboxAssert() { return FACT; },
        async hostSandboxRevoke() { return SNAPSHOT; },
      }),
    }));
    expect(Object.keys(port).sort()).toEqual(["apply", "assert", "capabilities", "revoke"]);
    expect(port).not.toHaveProperty("inspect");
    expect(port).not.toHaveProperty("inspectActive");
  });

  it("revoke then assert is SANDBOX_LEASE_REVOKED and never/fix_input", async () => {
    const calls: string[] = [];
    const port = createTauriHostSandboxPort(Object.freeze({
      getBridge: () => Object.freeze({
        async hostSandboxCapabilities() { return CAPABILITIES; },
        async hostSandboxApply() {
          calls.push("apply");
          return SNAPSHOT;
        },
        async hostSandboxAssert() {
          calls.push("assert");
          throw Object.freeze({
            code: "SANDBOX_LEASE_REVOKED",
            retry: "never",
            recovery: "fix_input",
            operation: "assert",
          });
        },
        async hostSandboxRevoke() {
          calls.push("revoke");
          return Object.freeze({ ...SNAPSHOT, status: "revoked" as const });
        },
      }),
    }));
    await port.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: DIGEST,
      ttlMs: 1000,
      idempotencyKey: "lease-1",
    });
    await port.revoke({
      schemaVersion: 1,
      ref: { kind: "sandbox-lease", id: "lease:issued", revision: 1 },
      idempotencyKey: "revoke-1",
    });
    await expect(port.assert({
      schemaVersion: 1,
      ref: { kind: "sandbox-lease", id: "lease:issued", revision: 1 },
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: DIGEST,
    })).rejects.toMatchObject({
      code: "SANDBOX_LEASE_REVOKED",
      retry: "never",
      recovery: "fix_input",
      operation: "assert",
    });
    expect(calls).toEqual(["apply", "revoke", "assert"]);
  });

  it("passes HOST_CAPABILITY_MISSING through unchanged", async () => {
    const port = createTauriHostSandboxPort(Object.freeze({
      getBridge: () => Object.freeze({
        async hostSandboxCapabilities() { return CAPABILITIES; },
        async hostSandboxApply() {
          throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
        },
        async hostSandboxAssert() { return FACT; },
        async hostSandboxRevoke() { return SNAPSHOT; },
      }),
    }));
    const expected = createRuntimeHostError("HOST_CAPABILITY_MISSING");
    await expect(port.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: DIGEST,
      ttlMs: 1000,
      idempotencyKey: "lease-1",
    })).rejects.toMatchObject({
      code: expected.code,
      retry: expected.retry,
      recovery: expected.recovery,
    });
  });

  it("decodeHostSandboxTransport maps revoked and capability-missing envelopes", async () => {
    await expect(
      decodeHostSandboxTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "SANDBOX_LEASE_REVOKED", retry: "never", recovery: "fix_input" },
        }),
        "assert",
      ),
    ).rejects.toMatchObject({
      code: "SANDBOX_LEASE_REVOKED",
      retry: "never",
      recovery: "fix_input",
      operation: "assert",
    });
    await expect(
      decodeHostSandboxTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: {
            code: "HOST_CAPABILITY_MISSING",
            retry: "after_capability_change",
            recovery: "upgrade_host",
          },
        }),
        "apply",
      ),
    ).rejects.toMatchObject({
      code: "HOST_CAPABILITY_MISSING",
      retry: "after_capability_change",
      recovery: "upgrade_host",
    });
  });
});

const SNAPSHOT_KEYS_FOR_TEST = Object.freeze([
  "schemaVersion",
  "leaseVersion",
  "ref",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
]);
