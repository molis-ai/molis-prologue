import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createTauriCommandPort,
} from "../../../src/host/tauri/command.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
  spawnCount?: number;
  classification?: string;
  exitCode?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "execute" | "cancel";
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-053";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-13/execute-program-spawn.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/host/tauri/command.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../../src/agent/core/ports/command-port.ts", import.meta.url),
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
  "legal-true-receipt",
  "execute-extra-key",
  "execute-shell-extra",
  "secret-injection-plan",
  "unknown-basename",
  "cancel-not-found",
  "cancel-extra-key",
]);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });

function cwdRef() {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: PATH_REF,
    rootRef: ROOT_REF,
    grantRevision: 1,
    kind: "directory" as const,
    sizeClass: "empty" as const,
    mtimeMs: null,
    identityFingerprint: DIGEST,
    safeRelativeDisplay: "workspace",
  });
}

function intent(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    kind: "execute-program" as const,
    spec: Object.freeze({
      executable: Object.freeze({ basename: "true" }),
      argv: Object.freeze([]),
      cwdRef: cwdRef(),
      env: Object.freeze({}),
      timeoutMs: 1000,
      outputLimitBytes: 1024,
    }),
    ...overrides,
  });
}

function legalExecute(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
    rootRef: ROOT_REF,
    intent: intent(),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    policyReceiptRef: Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 }),
    sandboxLeaseRef: Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 }),
    dispatchFenceRef: Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 }),
    canonicalInputHash: DIGEST,
    idempotencyKey: "cmd-1",
    ...overrides,
  });
}

function legalCancel(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    executionRef: Object.freeze({ kind: "host-execution" as const, id: "exec-1", revision: 1 }),
    expectedRevision: 1,
    operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
    idempotencyKey: "cancel-1",
    ...overrides,
  });
}

function inputFor(row: FixtureCase): unknown {
  if (row.id === "execute-extra-key") return legalExecute({ shell: "x" });
  if (row.id === "execute-shell-extra") return legalExecute({ intent: intent({ shell: "bash -c" }) });
  if (row.id === "unknown-basename") {
    return legalExecute({
      intent: Object.freeze({
        kind: "execute-program" as const,
        spec: Object.freeze({
          executable: Object.freeze({ basename: "node" }),
          argv: Object.freeze(["--version"]),
          cwdRef: cwdRef(),
          env: Object.freeze({}),
          timeoutMs: 1000,
          outputLimitBytes: 1024,
        }),
      }),
    });
  }
  if (row.id === "secret-injection-plan") {
    return legalExecute({
      secretInjectionPlan: Object.freeze({
        consumerRef: Object.freeze({ kind: "skill" as const, id: "skill-1", revision: 1 }),
        requirementsFingerprint: DIGEST,
        bindings: Object.freeze([]),
      }),
    });
  }
  if (row.id === "cancel-extra-key") return legalCancel({ path: "x" });
  if (row.operation === "cancel") return legalCancel();
  return legalExecute();
}

function wireError(row: FixtureCase): object | undefined {
  if (!row.wire || !row.wire.error) return undefined;
  return row.wire.error as object;
}

describe("WO-ITEM-13-006 leftover Host CommandPort", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-053");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("createTauriCommandPort");
    expect(SOURCE).toContain("compileExecuteProgramIntentV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("FX-ITEM-13-003");
    expect(SOURCE).not.toContain("FX-ITEM-13-005");
    expect(SOURCE).not.toContain("FX-ITEM-13-008");
    expect(SOURCE).not.toContain("FX-ITEM-13-009");
    expect(SOURCE).not.toContain("FX-ITEM-13-049");
    expect(SOURCE).not.toContain("FX-ITEM-13-052");
    expect(PORT_SOURCE).toContain("export interface CommandPort");
    expect(CONTRACT_SOURCE).not.toContain("CommandPort");
    expect(CONTRACT_SOURCE).not.toContain("command:");
    expect(HOST_TAURI_SOURCE).not.toContain("createTauriCommandPort");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriCommandPort(Object.freeze({
      getBridge: () => Object.freeze({
        async executeProgram(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return Object.freeze({
            schemaVersion: 1 as const,
            classification: "succeeded" as const,
            exitCode: 0,
            spawnCount: 1 as const,
            observedBytes: 0,
            retainedBytes: 0,
          });
        },
        async cancelProgram(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return Object.freeze({ schemaVersion: 1, status: "ok", value: {} });
        },
      }),
    }));
    try {
      const value = await port[row.operation](inputFor(row) as never);
      expect(row.expected.status).toBe("ok");
      expect(value).toMatchObject({
        schemaVersion: 1,
        classification: row.expected.classification,
        exitCode: row.expected.exitCode,
        spawnCount: row.expected.spawnCount,
      });
      expect(calls).toHaveLength(1);
    } catch (error) {
      expect(row.expected.status).toBe("error");
      expect(error).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
      });
      expect(error).toMatchObject({ operation: row.operation });
      expect(JSON.stringify(error)).not.toContain("/Users/");
      const invoked = row.id === "execute-extra-key" || row.id === "execute-shell-extra" || row.id === "cancel-extra-key"
        ? 0
        : 1;
      expect(calls).toHaveLength(invoked);
    }
  });
});
