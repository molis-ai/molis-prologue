import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-root.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-042"; cases: readonly { id: string }[] };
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
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });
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
  effectRef: unknown;
  checkpointRef: unknown;
  rootRef: unknown;
  state: unknown;
  commandKind: unknown;
  handleDigest: string;
};
type Envelope<T> = { status: "ok"; handle: T } | { status: "error"; code: string };
type EffectFacade = {
  authorize: (input: unknown) => Promise<Envelope<EffectHandle>>;
  inspect: (input: unknown) => Promise<unknown>;
  prepare: (input: unknown) => Promise<Envelope<EffectHandle>>;
};
type CheckpointFacade = {
  inspect: (input: unknown) => Promise<unknown>;
  prepare: (input: unknown) => Promise<Envelope<CheckpointHandle>>;
};
type RootFacade = {
  prepare: (input: unknown) => Promise<Envelope<RootHandle>>;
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

function commandIntent(extra: Record<string, unknown> = {}) {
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
    ...extra,
  };
}

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  checkpointRef: { kind: string; id: string; revision: number };
  rootRef: { kind: string; id: string; revision: number };
  executableBasename: string;
  argv: readonly string[];
  cwdRef: { kind: string; id: string; revision: number };
  timeoutMs: number;
  outputLimitBytes: number;
  inputHash: string;
  authorizedHandleDigest: string;
  checkpointHandleDigest: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-root-command",
      effectRef: input.effectRef,
      checkpointRef: input.checkpointRef,
      rootRef: input.rootRef,
      commandKind: "execute-program",
      executableBasename: input.executableBasename,
      argv: input.argv,
      cwdRef: { ref: input.cwdRef, rootRef: input.rootRef },
      timeoutMs: input.timeoutMs,
      outputLimitBytes: input.outputLimitBytes,
      inputHash: input.inputHash,
      authorizedHandleDigest: input.authorizedHandleDigest,
      checkpointHandleDigest: input.checkpointHandleDigest,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-authorized-root-command-v1\0");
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
    agent: runtime.agent as Record<string, unknown>,
  };
}

async function seedHandles(effect: EffectFacade, checkpoint: CheckpointFacade) {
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
  if (authorized.status !== "ok" || capturing.status !== "ok") {
    throw new Error("seed");
  }
  return { authorized: authorized.handle, capturing: capturing.handle };
}

describe("WO-ITEM-01-036 public authorized-root command", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-042");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-prepare",
      "prepare-replay",
      "prepare-extra-key",
      "authorized-state-mismatch",
      "checkpoint-reason-mismatch",
      "shell-extra",
      "factory-extra-key",
      "source-scan",
    ]);
    expect(M3_SOURCE).toContain("createM3AuthorizedRootSourceV1");
    expect(M3_SOURCE).toContain("createM3AuthorizedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("compileExecuteProgramIntentV1");
    expect(M3_SOURCE).not.toContain("spawn");
    expect(M3_SOURCE).not.toContain("child_process");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M2_SOURCE).toContain("get root()");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
    expect(M2_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
  });

  it("own-keys prepare and prior facades stay prior set", async () => {
    const { root, effect, checkpoint, agent } = await readyLocalAgent();
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
  });

  it("legal-min public chain leftover-pin 13-012 eight-key handle", async () => {
    const { effect, checkpoint, root } = await readyLocalAgent();
    const seeded = await seedHandles(effect, checkpoint);
    const result = await root.prepare(Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      checkpointHandle: seeded.capturing,
      commandIntent: Object.freeze(commandIntent()),
      idempotencyKey: "cmd-1",
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "checkpointRef",
      "commandKind",
      "effectRef",
      "handleDigest",
      "kind",
      "rootRef",
      "schemaVersion",
      "state",
    ]);
    expect(result.handle.kind).toBe("m3-authorized-root-command");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.commandKind).toBe("execute-program");
    expect(result.handle.effectRef).toEqual(seeded.authorized.effectRef);
    expect(result.handle.checkpointRef).toEqual(seeded.capturing.checkpointRef);
    expect(result.handle.rootRef).toEqual(ROOT_REF);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: seeded.authorized.effectRef,
      checkpointRef: seeded.capturing.checkpointRef,
      rootRef: ROOT_REF,
      executableBasename: "node",
      argv: ["--version"],
      cwdRef: PATH_REF,
      timeoutMs: 1000,
      outputLimitBytes: 1024,
      inputHash: seeded.authorized.inputHash,
      authorizedHandleDigest: seeded.authorized.handleDigest,
      checkpointHandleDigest: seeded.capturing.handleDigest,
      idempotencyKey: "cmd-1",
    }));
  });

  it("same prepare input replay digest is stable", async () => {
    const { effect, checkpoint, root } = await readyLocalAgent();
    const seeded = await seedHandles(effect, checkpoint);
    const input = Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      checkpointHandle: seeded.capturing,
      commandIntent: Object.freeze(commandIntent()),
      idempotencyKey: "cmd-1",
    });
    const first = await root.prepare(input);
    const second = await root.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("extra-key and leftover-pin mismatches ROOT_INPUT_INVALID; shell COMMAND_INTENT_INVALID", async () => {
    const { effect, checkpoint, root } = await readyLocalAgent();
    const seeded = await seedHandles(effect, checkpoint);
    const base = Object.freeze({
      schemaVersion: 1,
      authorizedHandle: seeded.authorized,
      checkpointHandle: seeded.capturing,
      commandIntent: Object.freeze(commandIntent()),
      idempotencyKey: "cmd-1",
    });
    expect(await root.prepare(Object.freeze({ ...base, zzz: true }))).toEqual({
      status: "error",
      code: "ROOT_INPUT_INVALID",
    });
    expect(await root.prepare(Object.freeze({
      ...base,
      authorizedHandle: Object.freeze({ ...seeded.authorized, state: "prepared" }),
    }))).toEqual({ status: "error", code: "ROOT_INPUT_INVALID" });
    expect(await root.prepare(Object.freeze({
      ...base,
      checkpointHandle: Object.freeze({ ...seeded.capturing, reason: "manual" }),
    }))).toEqual({ status: "error", code: "ROOT_INPUT_INVALID" });
    expect(await root.prepare(Object.freeze({
      ...base,
      commandIntent: Object.freeze(commandIntent({ shell: true })),
    }))).toEqual({ status: "error", code: "COMMAND_INTENT_INVALID" });
  });

  it("factory extra-key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
