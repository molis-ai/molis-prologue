import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-tool.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-044"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const INTENT_DIGEST = `sha256:${"ab".repeat(32)}`;
const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);
const AGENT_KEYS = Object.freeze(["activate", "continue", "control", "prepare", "settle", "start"]);
const CHECKPOINT_KEYS = Object.freeze(["inspect", "prepare"]);
const EFFECT_KEYS = Object.freeze(["authorize", "inspect", "prepare"]);
const ROOT_KEYS = Object.freeze(["prepare"]);
const SKILL_KEYS = Object.freeze(["invoke"]);
const TOOL_KEYS = Object.freeze(["prepare"]);
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });
const TOOL_REF = Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 });
const LEGAL_PREPARE = Object.freeze({
  schemaVersion: 1,
  prepare: Object.freeze({
    schemaVersion: 1,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
    capability: Object.freeze({ kind: "tool", operation: "invoke" }),
    implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
    effectClass: "safe_read",
    canonicalInput: Object.freeze({ k: "v" }),
    permissionSnapshotRef: Object.freeze({ kind: "permission-snapshot" as const, id: "snap-1", revision: 1 }),
    idempotencyKey: "prepare-1",
  }),
  effectRef: EFFECT_REF,
  idempotencyKey: "persist-1",
});
const CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root.1", revision: 1 }),
  reason: "before_mutation" as const,
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.m3",
});

type EffectHandle = {
  schemaVersion: unknown;
  kind: unknown;
  effectRef: { kind: string; id: string; revision: number };
  state: unknown;
  inputHash: string;
  storeRevision: number;
  handleDigest: string;
};
type CheckpointHandle = {
  schemaVersion: unknown;
  kind: unknown;
  checkpointRef: { kind: string; id: string; revision: number };
  state: unknown;
  reason: unknown;
  storeRevision: number;
  handleDigest: string;
};
type RootHandle = {
  schemaVersion: unknown;
  kind: unknown;
  effectRef: { kind: string; id: string; revision: number };
  checkpointRef: unknown;
  rootRef: unknown;
  state: unknown;
  commandKind: unknown;
  handleDigest: string;
};
type ToolHandle = {
  schemaVersion: unknown;
  kind: unknown;
  callRef: { kind: string; id: string; revision: number };
  effectRef: unknown;
  toolRef: unknown;
  state: unknown;
  commandKind: unknown;
  handleDigest: string;
};
type Envelope<T> = { status: "ok"; handle: T } | { status: "error"; code: string };
type EffectFacade = {
  authorize: (input: unknown) => Promise<Envelope<EffectHandle>>;
  prepare: (input: unknown) => Promise<Envelope<EffectHandle>>;
};
type CheckpointFacade = {
  prepare: (input: unknown) => Promise<Envelope<CheckpointHandle>>;
};
type RootFacade = {
  prepare: (input: unknown) => Promise<Envelope<RootHandle>>;
};
type ToolFacade = {
  prepare: (input: unknown) => Promise<Envelope<ToolHandle>>;
};

function policyHandle(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    kind: "m3-policy-decision",
    effectRef: EFFECT_REF,
    inputHash: `sha256:${"ab".repeat(32)}`,
    decision: "allow",
    reasonCode: "POLICY_RULE_ALLOW",
    hard: false,
    targetFingerprint: `sha256:${"ef".repeat(32)}`,
    handleDigest: `sha256:${"cd".repeat(32)}`,
  };
}

function commandIntent() {
  return {
    kind: "execute-program",
    spec: {
      executable: { basename: "node" },
      argv: ["--version"],
      cwdRef: {
        schemaVersion: 1,
        ref: PATH_REF,
        rootRef: ROOT_REF,
        grantRevision: 1,
        kind: "directory",
        sizeClass: "empty",
        mtimeMs: null,
        identityFingerprint: INTENT_DIGEST,
        safeRelativeDisplay: "workspace",
      },
      env: {},
      timeoutMs: 1000,
      outputLimitBytes: 1024,
    },
  };
}

function expectedDigest(input: {
  callRef: { kind: string; id: string; revision: number };
  effectRef: { kind: string; id: string; revision: number };
  toolRef: { kind: string; id: string; revision: number };
  authorizedHandleDigest: string;
  commandHandleDigest: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-tool-call",
      callRef: input.callRef,
      effectRef: input.effectRef,
      toolRef: input.toolRef,
      commandKind: "execute-program",
      authorizedHandleDigest: input.authorizedHandleDigest,
      commandHandleDigest: input.commandHandleDigest,
      idempotencyKey: input.idempotencyKey,
    },
    limits: {
      maxDepth: 8,
      maxNodes: 4096,
      maxObjectProperties: 32,
      maxArrayItems: 64,
      maxStringUtf8Bytes: 65536,
      maxCanonicalBytes: 262144,
    },
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-tool-call-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function createHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: DIGEST,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: HOST_CAPS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10000, monotonicMs: 5000, clockFingerprint: "clock-test" }),
    }),
  }));
}

async function readyLocalAgent() {
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host: createHost(),
    startup: Object.freeze({ deadlineMs: 5000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  return {
    runtime,
    effect: runtime.effect as EffectFacade,
    checkpoint: runtime.checkpoint as CheckpointFacade,
    root: runtime.root as RootFacade,
    tool: runtime.tool as ToolFacade,
    skill: runtime.skill as Record<string, unknown>,
    agent: runtime.agent as Record<string, unknown>,
  };
}

async function seedCommand(effect: EffectFacade, checkpoint: CheckpointFacade, root: RootFacade) {
  const prepared = await effect.prepare(LEGAL_PREPARE);
  expect(prepared.status).toBe("ok");
  const authorized = await effect.authorize(Object.freeze({
    schemaVersion: 1,
    policyHandle: Object.freeze(policyHandle()),
    policyReceiptRef: RECEIPT_REF,
    idempotencyKey: "auth-1",
  }));
  expect(authorized.status).toBe("ok");
  const capturing = await checkpoint.prepare(Object.freeze({
    schemaVersion: 1,
    create: CREATE,
    checkpointId: "cp.m3",
  }));
  expect(capturing.status).toBe("ok");
  if (authorized.status !== "ok" || capturing.status !== "ok") throw new Error("seed");
  const command = await root.prepare(Object.freeze({
    schemaVersion: 1,
    authorizedHandle: authorized.handle,
    checkpointHandle: capturing.handle,
    commandIntent: Object.freeze(commandIntent()),
    idempotencyKey: "cmd-1",
  }));
  expect(command.status).toBe("ok");
  if (command.status !== "ok") throw new Error("command");
  return { authorized: authorized.handle, command: command.handle };
}

describe("WO-ITEM-01-038 public tool-call prepare", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-044");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-prepare",
      "prepare-replay",
      "prepare-extra-key",
      "authorized-state-mismatch",
      "effect-ref-mismatch",
      "source-scan",
    ]);
    const factoryHits = M3_SOURCE.split("createM3ToolBrokerSourceV1").length - 1;
    expect(factoryHits).toBe(2);
    expect(M3_SOURCE).not.toContain("deriveM3ToolCallIdV1");
    expect(M3_SOURCE).not.toContain("execute(");
    expect(M3_SOURCE).not.toContain("spawn");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M2_SOURCE).not.toContain("createM3ToolBrokerSourceV1");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
  });

  it("own-keys prepare and prior facades stay prior set", async () => {
    const { tool, agent, effect, checkpoint, root, skill } = await readyLocalAgent();
    expect(Object.keys(tool).sort()).toEqual([...TOOL_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
    expect(Object.keys(skill).sort()).toEqual([...SKILL_KEYS]);
  });

  it("legal-min public chain leftover-pin 14-013 eight-key handle", async () => {
    const { effect, checkpoint, root, tool } = await readyLocalAgent();
    const seeded = await seedCommand(effect, checkpoint, root);
    const result = await tool.prepare(Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      commandHandle: seeded.command,
      toolRef: TOOL_REF,
      idempotencyKey: "tcall-1",
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "callRef",
      "commandKind",
      "effectRef",
      "handleDigest",
      "kind",
      "schemaVersion",
      "state",
      "toolRef",
    ]);
    expect(result.handle.kind).toBe("m3-tool-call");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.commandKind).toBe("execute-program");
    expect(result.handle.effectRef).toEqual(seeded.authorized.effectRef);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      callRef: result.handle.callRef,
      effectRef: seeded.authorized.effectRef,
      toolRef: TOOL_REF,
      authorizedHandleDigest: seeded.authorized.handleDigest,
      commandHandleDigest: seeded.command.handleDigest,
      idempotencyKey: "tcall-1",
    }));
  });

  it("same prepare input replay digest is stable", async () => {
    const { effect, checkpoint, root, tool } = await readyLocalAgent();
    const seeded = await seedCommand(effect, checkpoint, root);
    const input = Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      commandHandle: seeded.command,
      toolRef: TOOL_REF,
      idempotencyKey: "tcall-1",
    });
    const first = await tool.prepare(input);
    const second = await tool.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("extra-key, authorized state mismatch, and effectRef mismatch TOOL_INPUT_INVALID", async () => {
    const { effect, checkpoint, root, tool } = await readyLocalAgent();
    const seeded = await seedCommand(effect, checkpoint, root);
    const base = Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      commandHandle: seeded.command,
      toolRef: TOOL_REF,
      idempotencyKey: "tcall-1",
    });
    expect(await tool.prepare(Object.freeze({ ...base, zzz: true }))).toEqual({
      status: "error",
      code: "TOOL_INPUT_INVALID",
    });
    expect(await tool.prepare(Object.freeze({
      ...base,
      authorizedHandle: Object.freeze({ ...seeded.authorized, state: "prepared" }),
    }))).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
    expect(await tool.prepare(Object.freeze({
      ...base,
      commandHandle: Object.freeze({
        ...seeded.command,
        effectRef: Object.freeze({ kind: "effect", id: "effect-other", revision: 1 }),
      }),
    }))).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
  });
});
