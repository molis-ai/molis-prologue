import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createAgentResolverError,
  resolveDefaultExecutorV1,
  type AgentDefaultExecutorResolutionV1,
  type AgentResolverErrorCode,
} from "../../../src/agent/core/application/default-executor-resolver.js";

type Operation = "resolve-default-executor";

type PortCalls = Readonly<{
  capability: number;
  character: number;
  policy: number;
}>;

type ResolvedExpected = Readonly<{
  status: "resolved";
  executor: Readonly<{ kind: "default" }> | Readonly<{
    kind: "character";
    ref: Readonly<{ kind: "character"; id: string; revision: number }>;
  }>;
  requestedModules: readonly string[];
  policySource: Readonly<{ kind: "absent" }> | Readonly<{
    kind: "selected";
    permissionProfile: unknown;
  }>;
  calls: PortCalls;
}>;

type RejectedExpected = Readonly<{
  status: "rejected";
  code: string;
  reasonCode: string;
  field: string;
  capability?: string;
  refKind?: string;
  refId?: string;
  refRevision?: number;
  calls: PortCalls;
}>;

type FixturePorts = Readonly<{
  capability?: Readonly<{
    availability?: Readonly<Record<string, string>>;
    outcome?: string;
  }>;
  character?: Readonly<{
    outcome?: string;
    reasonCode?: string;
    revision?: number;
  }>;
  policy?: Readonly<{
    outcome?: string;
  }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: unknown;
  ports: FixturePorts;
  expected: ResolvedExpected | RejectedExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-001-executor";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-07/default-executor.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

const OWNER_MIN = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const START_MIN = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session", id: "session.example", revision: 1 }),
  idempotencyKey: "start-min-key",
  prompt: Object.freeze({ kind: "text", text: "ok" }),
});
const CHAR_REF = Object.freeze({ kind: "character" as const, id: "character.example", revision: 1 });
const PORTS_ALL_ON = Object.freeze({
  capability: Object.freeze({ availability: Object.freeze({}) }),
  character: Object.freeze({ outcome: "selected" }),
  policy: Object.freeze({ outcome: "selected" }),
});

const SECRET_TOKEN = "SECRET_PROMPT_BODY_TOKEN";
const SECRET_CAUSE = "SECRET_CAUSE";

const REQUIRED_IDS = Object.freeze([
  "default-min-all-off",
  "default-min-all-on",
  "character-selected",
  "collaborators-only",
  "policy-selected",
  "unrequested-skill-off",
  "character-ref-module-off",
  "collaborators-module-off",
  "skill-refs-module-off",
  "memory-module-off",
  "mcp-module-off",
  "tool-allowlist-module-off",
  "artifact-refs-module-off",
  "permissions-module-off",
  "multi-unavailable-first-error",
  "character-stale",
  "character-not-found",
  "character-disabled",
  "character-silent-latest",
  "capability-timeout",
  "policy-cancelled",
  "envelope-unknown-key",
  "command-forbidden-snapshot-key",
  "command-prompt-not-in-error",
]);

const TEST_LOCAL_IDS = Object.freeze([
  "signal-preabort-cancelled",
  "signal-preabort-timeout",
  "character-port-throws",
  "replay-default-min",
  "concurrent-character-selected",
]);

const CATEGORY_BY_CODE: Readonly<Record<string, string>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  CAPABILITY_UNAVAILABLE: "unavailable",
  REF_STALE: "conflict",
  RESOLUTION_TIMEOUT: "timeout",
});

type ScriptedPorts = Readonly<{
  ports: {
    capability: { resolveAssembly: (input: { requested: readonly string[] }) => Promise<unknown> };
    character: { resolveSource: (input: { characterRef: { kind: string; id: string; revision: number } }) => Promise<unknown> };
    policy: { resolveSource: (input: { permissionProfile: unknown }) => Promise<unknown> };
  };
  calls: { capability: number; character: number; policy: number };
  creates: number;
  writes: number;
}>;

function createScriptedPorts(spec: FixturePorts): ScriptedPorts {
  const calls = { capability: 0, character: 0, policy: 0 };
  const availability = spec.capability?.availability ?? {};
  const ports = {
    capability: {
      async resolveAssembly(input: { requested: readonly string[] }): Promise<unknown> {
        calls.capability += 1;
        const outcome = spec.capability?.outcome;
        if (outcome === "timeout") return { status: "timeout" };
        if (outcome === "cancelled") return { status: "cancelled" };
        return {
          status: "ready",
          availability: input.requested.map((module) => ({
            module,
            state: availability[module] === "unavailable" ? "unavailable" : "assembled",
          })),
        };
      },
    },
    character: {
      async resolveSource(input: {
        characterRef: { kind: string; id: string; revision: number };
      }): Promise<unknown> {
        calls.character += 1;
        const outcome = spec.character?.outcome ?? "selected";
        if (outcome === "throw") throw new Error(SECRET_CAUSE);
        if (outcome === "timeout") return { status: "timeout" };
        if (outcome === "cancelled") return { status: "cancelled" };
        if (outcome === "stale") {
          return {
            status: "stale",
            ref: {
              kind: input.characterRef.kind,
              id: input.characterRef.id,
              revision: input.characterRef.revision,
            },
            reasonCode: spec.character?.reasonCode,
          };
        }
        if (outcome === "rewrite-revision") {
          return {
            status: "selected",
            ref: {
              kind: input.characterRef.kind,
              id: input.characterRef.id,
              revision: spec.character?.revision ?? 2,
            },
          };
        }
        return {
          status: "selected",
          ref: {
            kind: input.characterRef.kind,
            id: input.characterRef.id,
            revision: input.characterRef.revision,
          },
        };
      },
    },
    policy: {
      async resolveSource(input: { permissionProfile: unknown }): Promise<unknown> {
        calls.policy += 1;
        const outcome = spec.policy?.outcome ?? "selected";
        if (outcome === "timeout") return { status: "timeout" };
        if (outcome === "cancelled") return { status: "cancelled" };
        return { status: "selected", permissionProfile: input.permissionProfile };
      },
    },
  };
  return { ports, calls, creates: 0, writes: 0 };
}

function envelope(command: unknown, extras?: Record<string, unknown>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    command,
    owner: OWNER_MIN,
    ...extras,
  };
}

function assertDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function assertRejected(
  actual: AgentDefaultExecutorResolutionV1,
  expected: Omit<RejectedExpected, "calls">,
): void {
  expect(actual.status).toBe("rejected");
  if (actual.status !== "rejected") return;
  expect("executor" in actual).toBe(false);
  expect("requestedModules" in actual).toBe(false);
  expect("policySource" in actual).toBe(false);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("AgentResolverError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe(CATEGORY_BY_CODE[expected.code]);
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.field).toBe(expected.field);
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  expect("stack" in error).toBe(false);
  if (expected.capability !== undefined) {
    expect(error.safeContext.capability).toBe(expected.capability);
  } else {
    expect("capability" in error.safeContext).toBe(false);
  }
  expect("limit" in error.safeContext).toBe(false);
  if (expected.refKind !== undefined) {
    expect(error.safeContext.refKind).toBe(expected.refKind);
    expect(error.safeContext.refId).toBe(expected.refId);
    expect(error.safeContext.refRevision).toBe(expected.refRevision);
  } else {
    expect("refKind" in error.safeContext).toBe(false);
    expect("refId" in error.safeContext).toBe(false);
    expect("refRevision" in error.safeContext).toBe(false);
  }
  assertDeepFrozen(actual);
  const serialized = JSON.stringify(error);
  expect(serialized).not.toContain(SECRET_TOKEN);
  expect(serialized).not.toContain(SECRET_CAUSE);
  expect(serialized).not.toContain("\u0000");
}

function assertResolved(
  actual: AgentDefaultExecutorResolutionV1,
  expected: Omit<ResolvedExpected, "calls">,
): void {
  expect(actual.status).toBe("resolved");
  if (actual.status !== "resolved") return;
  expect("error" in actual).toBe(false);
  expect(Object.keys(actual).sort()).toEqual(["executor", "policySource", "requestedModules", "status"]);
  expect(actual.executor).toEqual(expected.executor);
  if (expected.executor.kind === "default") {
    expect("ref" in actual.executor).toBe(false);
  }
  expect(actual.requestedModules).toEqual(expected.requestedModules);
  expect(actual.policySource).toEqual(expected.policySource);
  if (expected.policySource.kind === "absent") {
    expect("permissionProfile" in actual.policySource).toBe(false);
  }
  assertDeepFrozen(actual);
}

async function runCase(
  input: unknown,
  spec: FixturePorts,
): Promise<{ actual: AgentDefaultExecutorResolutionV1; scripted: ScriptedPorts }> {
  const scripted = createScriptedPorts(spec);
  const actual = await resolveDefaultExecutorV1(input, scripted.ports);
  expect(scripted.creates).toBe(0);
  expect(scripted.writes).toBe(0);
  return { actual, scripted };
}

describe("WO-ITEM-07-002 default-executor fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual(["cases", "contractVersion", "fixtureId", "schemaVersion"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-001-executor");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((row) => row.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    for (const localId of TEST_LOCAL_IDS) {
      expect(ids).not.toContain(localId);
    }
  });

  it("drives every fixture row through the production function", async () => {
    for (const row of FIXTURE.cases) {
      expect(row.operation).toBe("resolve-default-executor");
      const { actual, scripted } = await runCase(row.input, row.ports);
      expect(scripted.calls).toEqual(row.expected.calls);
      if (row.expected.status === "resolved") {
        assertResolved(actual, row.expected);
      } else {
        assertRejected(actual, row.expected);
      }
    }
  });
});

describe("WO-ITEM-07-002 test-local and hostile inputs", () => {
  it("rejects a pre-aborted cancelled signal before any port call", async () => {
    const { actual, scripted } = await runCase(
      envelope(START_MIN, { signal: AbortSignal.abort("cancelled") }),
      PORTS_ALL_ON,
    );
    expect(scripted.calls).toEqual({ capability: 0, character: 0, policy: 0 });
    assertRejected(actual, {
      status: "rejected",
      code: "RESOLUTION_TIMEOUT",
      reasonCode: "cancelled",
      field: "/input/signal",
    });
  });

  it("rejects a pre-aborted timeout signal before any port call", async () => {
    const { actual, scripted } = await runCase(
      envelope(START_MIN, { signal: AbortSignal.abort("timeout") }),
      PORTS_ALL_ON,
    );
    expect(scripted.calls).toEqual({ capability: 0, character: 0, policy: 0 });
    assertRejected(actual, {
      status: "rejected",
      code: "RESOLUTION_TIMEOUT",
      reasonCode: "timeout",
      field: "/input/signal",
    });
  });

  it("maps a throwing Character port to invalid_shape without leaking the cause", async () => {
    const { actual, scripted } = await runCase(
      envelope({ ...START_MIN, characterRef: CHAR_REF }),
      { ...PORTS_ALL_ON, character: { outcome: "throw" } },
    );
    expect(scripted.calls).toEqual({ capability: 1, character: 1, policy: 0 });
    assertRejected(actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports/character",
    });
    expect(JSON.stringify(actual)).not.toContain(SECRET_CAUSE);
  });

  it("replays the same default-min envelope as byte-equivalent detached results", async () => {
    const row = FIXTURE.cases.find((item) => item.id === "default-min-all-on");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const first = await runCase(row.input, row.ports);
    const second = await runCase(row.input, row.ports);
    expect(first.actual.status).toBe("resolved");
    expect(second.actual.status).toBe("resolved");
    expect(JSON.stringify(first.actual)).toBe(JSON.stringify(second.actual));
    expect(first.actual).not.toBe(second.actual);
    if (first.actual.status === "resolved" && second.actual.status === "resolved") {
      expect(first.actual.executor).not.toBe(second.actual.executor);
      expect(first.actual.requestedModules).not.toBe(second.actual.requestedModules);
      expect(first.actual.policySource).not.toBe(second.actual.policySource);
    }
  });

  it("resolves concurrent character-selected calls without aliasing", async () => {
    const row = FIXTURE.cases.find((item) => item.id === "character-selected");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const [first, second] = await Promise.all([
      runCase(row.input, row.ports),
      runCase(row.input, row.ports),
    ]);
    expect(first.scripted.calls.character).toBe(1);
    expect(second.scripted.calls.character).toBe(1);
    assertResolved(first.actual, {
      status: "resolved",
      executor: { kind: "character", ref: CHAR_REF },
      requestedModules: ["character"],
      policySource: { kind: "absent" },
    });
    assertResolved(second.actual, {
      status: "resolved",
      executor: { kind: "character", ref: CHAR_REF },
      requestedModules: ["character"],
      policySource: { kind: "absent" },
    });
    expect(first.actual).not.toBe(second.actual);
    if (first.actual.status === "resolved" && second.actual.status === "resolved") {
      expect(first.actual.executor).not.toBe(second.actual.executor);
    }
  });

  it("does not invoke getters and rejects accessor, symbol, inherited, and null-prototype command or ports", async () => {
    let commandGets = 0;
    const commandWithGetter = {
      schemaVersion: 1,
      sessionRef: START_MIN.sessionRef,
      idempotencyKey: "start-min-key",
      prompt: START_MIN.prompt,
      get characterRef() {
        commandGets += 1;
        return CHAR_REF;
      },
    };
    const commandResult = await runCase(envelope(commandWithGetter), PORTS_ALL_ON);
    expect(commandGets).toBe(0);
    assertRejected(commandResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
    expect(commandResult.scripted.calls).toEqual({ capability: 0, character: 0, policy: 0 });

    const commandWithSymbol = { ...START_MIN, [Symbol("extra")]: 1 };
    const symbolResult = await runCase(envelope(commandWithSymbol), PORTS_ALL_ON);
    assertRejected(symbolResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const inheritedCommand = Object.assign(Object.create({ inherited: 1 }), START_MIN);
    const inheritedResult = await runCase(envelope(inheritedCommand), PORTS_ALL_ON);
    assertRejected(inheritedResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const nullProtoCommand = Object.assign(Object.create(null), START_MIN);
    const nullProtoResult = await runCase(envelope(nullProtoCommand), PORTS_ALL_ON);
    assertRejected(nullProtoResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    let portGets = 0;
    const scripted = createScriptedPorts(PORTS_ALL_ON);
    const portsWithGetter = {
      capability: scripted.ports.capability,
      character: scripted.ports.character,
      get policy() {
        portGets += 1;
        return scripted.ports.policy;
      },
    };
    const portsResult = await resolveDefaultExecutorV1(envelope(START_MIN), portsWithGetter);
    expect(portGets).toBe(0);
    assertRejected(portsResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports",
    });
    expect(scripted.calls).toEqual({ capability: 0, character: 0, policy: 0 });

    const inheritedPorts = Object.assign(Object.create({ extra: 1 }), scripted.ports);
    const inheritedPortsResult = await resolveDefaultExecutorV1(envelope(START_MIN), inheritedPorts);
    assertRejected(inheritedPortsResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports",
    });

    const nullProtoPorts = Object.assign(Object.create(null), scripted.ports);
    const nullProtoPortsResult = await resolveDefaultExecutorV1(envelope(START_MIN), nullProtoPorts);
    assertRejected(nullProtoPortsResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports",
    });
  });

  it("does not throw on throwing or revoked proxies for command or ports", async () => {
    const throwingCommand = new Proxy(START_MIN, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revokedCommand = Proxy.revocable({ ...START_MIN }, {});
    revokedCommand.revoke();
    const throwingCommandResult = await runCase(envelope(throwingCommand), PORTS_ALL_ON);
    const revokedCommandResult = await runCase(envelope(revokedCommand.proxy), PORTS_ALL_ON);
    assertRejected(throwingCommandResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
    assertRejected(revokedCommandResult.actual, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
    expect(JSON.stringify(throwingCommandResult.actual)).not.toContain("/Users/secret/path");

    const scripted = createScriptedPorts(PORTS_ALL_ON);
    const throwingPorts = new Proxy(scripted.ports, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revokedPorts = Proxy.revocable({ ...scripted.ports }, {});
    revokedPorts.revoke();
    const throwingPortsResult = await resolveDefaultExecutorV1(envelope(START_MIN), throwingPorts);
    const revokedPortsResult = await resolveDefaultExecutorV1(envelope(START_MIN), revokedPorts.proxy);
    assertRejected(throwingPortsResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports",
    });
    assertRejected(revokedPortsResult, {
      status: "rejected",
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/ports",
    });
    expect(JSON.stringify(throwingPortsResult)).not.toContain("/Users/secret/path");
    expect(scripted.calls).toEqual({ capability: 0, character: 0, policy: 0 });
  });
});

describe("WO-ITEM-07-002 error factory", () => {
  it("returns a frozen POJO and falls back on illegal factory input", () => {
    const legal = createAgentResolverError({
      code: "CAPABILITY_UNAVAILABLE",
      reasonCode: "capability_unavailable",
      field: "/ports/capability/availability/character",
      capability: "character",
    });
    expect(legal).not.toBeInstanceOf(Error);
    expect(legal.name).toBe("AgentResolverError");
    expect(legal.code).toBe("CAPABILITY_UNAVAILABLE");
    expect(legal.category).toBe("unavailable");
    expect(legal.safeContext.reasonCode).toBe("capability_unavailable");
    expect(legal.safeContext.capability).toBe("character");
    expect("stack" in legal).toBe(false);
    assertDeepFrozen(legal);

    const stale = createAgentResolverError({
      code: "REF_STALE",
      reasonCode: "ref_stale",
      field: "/ports/character",
      refKind: "character",
      refId: "character.example",
      refRevision: 1,
    });
    expect(stale.code).toBe("REF_STALE");
    expect(stale.category).toBe("conflict");

    const fallbacks = [
      createAgentResolverError(undefined),
      createAgentResolverError({ code: "AGENT_INPUT_INVALID" }),
      createAgentResolverError(new Error("nope")),
      createAgentResolverError({
        code: "CAPABILITY_UNAVAILABLE",
        reasonCode: "capability_unavailable",
        field: "/ports/capability/availability/character",
      }),
      createAgentResolverError({
        code: "REF_STALE",
        reasonCode: "ref_stale",
        field: "/ports/character",
      }),
      createAgentResolverError({
        code: "RESOLUTION_TIMEOUT" as AgentResolverErrorCode,
        reasonCode: "invalid_shape",
        field: "/input/signal",
      }),
    ];
    for (const error of fallbacks) {
      expect(error).toEqual({
        name: "AgentResolverError",
        code: "AGENT_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        safeContext: { field: "/input", reasonCode: "invalid_shape" },
      });
    }
  });
});
