import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  CommandError,
  CommandErrorCode,
  CommandPort,
  HostExecuteReceiptV1,
} from "../../../src/agent/core/ports/command-port.js";
import { createRunCommandBuiltin } from "../../../src/tool/adapters/builtin/run-command.js";

type Calls = Readonly<{
  execute: number;
  cancel: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "run-command" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "receipt";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/builtin-run-command.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/run-command.ts", import.meta.url),
  "utf8",
);

const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ROOT = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:item14-run",
  revision: 1,
});

const CASE_IDS = [
  "execute-ok",
  "extra-key",
  "origin-forbidden",
  "shell-forbidden",
  "write-file-blocked",
  "edit-file-blocked",
  "command-denied",
  "factory-missing-commands",
  "factory-missing-execute",
  "factory-missing-cancel",
] as const;

const RECEIPT_KEYS = Object.freeze([
  "schemaVersion",
  "classification",
  "exitCode",
  "spawnCount",
  "observedBytes",
  "retainedBytes",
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

function legalExecute(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session:item14-run", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "op:item14-run", revision: 1 }),
    rootRef: ROOT,
    intent: Object.freeze({
      kind: "execute-program" as const,
      spec: Object.freeze({
        executable: Object.freeze({ basename: "true" }),
        argv: Object.freeze([]),
        cwdRef: Object.freeze({
          schemaVersion: 1 as const,
          ref: Object.freeze({ kind: "opaque-path" as const, id: "path:workspace", revision: 1 }),
          rootRef: ROOT,
          grantRevision: 1,
          kind: "directory" as const,
          sizeClass: "empty" as const,
          mtimeMs: null,
          identityFingerprint: DIGEST,
          safeRelativeDisplay: "workspace",
        }),
        env: Object.freeze({}),
        timeoutMs: 1000,
        outputLimitBytes: 1024,
      }),
    }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect:item14-run", revision: 1 }),
    policyReceiptRef: Object.freeze({
      kind: "policy-receipt" as const,
      id: "policy:item14-run",
      revision: 1,
    }),
    sandboxLeaseRef: Object.freeze({
      kind: "sandbox-lease" as const,
      id: "lease:item14-run",
      revision: 1,
    }),
    dispatchFenceRef: Object.freeze({
      kind: "dispatch-fence" as const,
      id: "fence:item14-run",
      revision: 1,
    }),
    canonicalInputHash: DIGEST,
    idempotencyKey: "cmd-item14-run",
  };
}

function commandError(code: CommandErrorCode): CommandError {
  return Object.assign(new Error(code), {
    name: "CommandError" as const,
    code,
    retry: "never" as const,
    recovery: "none" as const,
    operation: "execute" as const,
  });
}

function createScriptedPort(options: {
  throwCode?: string | undefined;
} = {}): { port: CommandPort; snapshot: () => Calls } {
  const counts = { execute: 0, cancel: 0 };
  const port: CommandPort = {
    async execute() {
      counts.execute += 1;
      if (options.throwCode === "COMMAND_DENIED") {
        throw commandError("COMMAND_DENIED");
      }
      if (options.throwCode === "COMMAND_EXECUTION_UNAVAILABLE") {
        throw commandError("COMMAND_EXECUTION_UNAVAILABLE");
      }
      if (options.throwCode === "PATH_STALE") {
        throw commandError("PATH_STALE");
      }
      const receipt: HostExecuteReceiptV1 = Object.freeze({
        schemaVersion: 1 as const,
        classification: "succeeded" as const,
        exitCode: 0,
        spawnCount: 1 as const,
        observedBytes: 0,
        retainedBytes: 0,
      });
      return receipt;
    },
    async cancel(): Promise<never> {
      counts.cancel += 1;
      throw commandError("COMMAND_NOT_FOUND");
    },
  };
  return {
    port,
    snapshot: () => ({ ...counts }),
  };
}

function buildInvokeInput(row: FixtureCase): unknown {
  const envelope: Record<string, unknown> = {};
  if (typeof row.input.kind === "string") envelope.kind = row.input.kind;
  if (row.input.kind === "run-command" || row.input.kind === undefined) {
    envelope.execute = legalExecute();
  }
  if (row.input.extra === true) envelope.extra = true;
  if (typeof row.input.origin === "string") envelope.origin = row.input.origin;
  if (typeof row.input.shell === "string") envelope.shell = row.input.shell;
  if (typeof row.input.path === "string") envelope.path = row.input.path;
  if (row.input.fetch !== undefined) envelope.fetch = row.input.fetch;
  if (row.input.cancel !== undefined) envelope.cancel = row.input.cancel;
  if (row.input.hunk !== undefined) envelope.hunk = row.input.hunk;
  return envelope;
}

function factoryInput(row: FixtureCase, port: CommandPort): unknown {
  if (row.input.missingExecute === true) {
    return Object.freeze({
      commands: Object.freeze({
        cancel: port.cancel.bind(port),
      }),
    });
  }
  if (row.input.missingCancel === true) {
    return Object.freeze({
      commands: Object.freeze({
        execute: port.execute.bind(port),
      }),
    });
  }
  return row.input;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
}> {
  const throwCode = typeof row.input.portError === "string" ? row.input.portError : undefined;
  const scripted = createScriptedPort(throwCode === undefined ? {} : { throwCode });
  try {
    if (row.operation === "factory") {
      createRunCommandBuiltin(factoryInput(row, scripted.port));
      return { calls: scripted.snapshot() };
    }
    const builtin = createRunCommandBuiltin({ commands: scripted.port });
    const result = await builtin.invoke(buildInvokeInput(row));
    return { result, calls: scripted.snapshot() };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: scripted.snapshot() };
  }
}

describe("FX-ITEM-14-022 run-command builtin", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-022");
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
    const receipt = observed.result as HostExecuteReceiptV1;
    expect(Object.keys(receipt)).toEqual([...RECEIPT_KEYS]);
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.classification).toBe("succeeded");
    expect(receipt.spawnCount).toBe(1);
    expect(receipt.exitCode).toBe(0);
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("/usr/bin");
    expect(encoded).not.toContain("callback");
    expect(encoded).not.toContain("shell");
  });

  it("does not touch object getters while reading invoke input", async () => {
    const scripted = createScriptedPort({});
    const builtin = createRunCommandBuiltin({ commands: scripted.port });
    let gets = 0;
    const input = new Proxy(
      {
        execute: legalExecute(),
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
    expect((result as HostExecuteReceiptV1).classification).toBe("succeeded");
    expect(scripted.snapshot()).toEqual({ execute: 1, cancel: 0 });
  });

  it("repeats invoke without memoizing Port calls", async () => {
    const scripted = createScriptedPort({});
    const builtin = createRunCommandBuiltin({ commands: scripted.port });
    const input = buildInvokeInput(FIXTURE.cases[0]!);
    await builtin.invoke(input);
    await builtin.invoke(input);
    expect(scripted.snapshot()).toEqual({ execute: 2, cancel: 0 });
  });

  it("blocks script, web-fetch and ask-user without touching Port", async () => {
    const scripted = createScriptedPort({});
    const builtin = createRunCommandBuiltin({ commands: scripted.port });
    for (const kind of ["script", "web-fetch", "ask-user"] as const) {
      await expect(builtin.invoke({ kind })).rejects.toMatchObject({
        code: "TOOL_DISPATCH_UNAVAILABLE",
      });
    }
    expect(scripted.snapshot()).toEqual({ execute: 0, cancel: 0 });
  });

  it("rejects extra path, fetch, cancel and hunk without touching Port", async () => {
    const scripted = createScriptedPort({});
    const builtin = createRunCommandBuiltin({ commands: scripted.port });
    const extras = [
      { execute: legalExecute(), path: "workspace" },
      { execute: legalExecute(), fetch: true },
      { execute: legalExecute(), cancel: { schemaVersion: 1 } },
      { execute: legalExecute(), hunk: { grammar: "hunk-v1" } },
    ];
    for (const input of extras) {
      await expect(builtin.invoke(input)).rejects.toMatchObject({
        code: "TOOL_INPUT_INVALID",
      });
    }
    expect(scripted.snapshot()).toEqual({ execute: 0, cancel: 0 });
  });

  it("rethrows Host command codes", async () => {
    for (const code of ["COMMAND_EXECUTION_UNAVAILABLE", "PATH_STALE"] as const) {
      const scripted = createScriptedPort({ throwCode: code });
      const builtin = createRunCommandBuiltin({ commands: scripted.port });
      await expect(builtin.invoke({
        execute: legalExecute(),
      })).rejects.toMatchObject({ code, operation: "execute" });
      expect(scripted.snapshot()).toEqual({ execute: 1, cancel: 0 });
    }
  });

  it("source stays a run-command Port adapter", () => {
    expect(SOURCE).toContain("createRunCommandBuiltin");
    expect(SOURCE).toContain("commands");
    expect(SOURCE).toContain("execute");
    expect(SOURCE).toContain("cancel");
    expect(SOURCE).toContain("unknown");
    expect(SOURCE).toContain("agent/core/ports/command-port");
    expect(SOURCE).not.toContain("compileExecuteProgramIntent");
    expect(SOURCE).not.toContain("agent/domain");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("node:fs");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toContain("Command::new");
    expect(SOURCE).not.toContain("createWriteFileBuiltin");
    expect(SOURCE).not.toContain("createEditFile");
    expect(SOURCE).not.toContain("createScriptBuiltin");
    expect(SOURCE).not.toContain("FX-ITEM-14-001");
    expect(SOURCE).not.toContain("FX-ITEM-14-003");
    expect(SOURCE).not.toContain("FX-ITEM-14-004");
    expect(SOURCE).not.toContain("FX-ITEM-14-005");
  });
});
