import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { M3_CHECKPOINT_HASH_LIMITS_V1 } from "../../../src/checkpoint/core/domain/m3-checkpoint.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-checkpoint.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-039"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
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
const CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root.1", revision: 1 }),
  reason: "before_mutation" as const,
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.m3",
});

type CheckpointHandle = {
  schemaVersion: unknown;
  kind: unknown;
  checkpointRef: { kind: string; id: string; revision: number };
  state: unknown;
  reason: unknown;
  storeRevision: number;
  handleDigest: string;
};
type PrepareResult =
  | { status: "ok"; handle: CheckpointHandle }
  | { status: "error"; code: string };
type InspectResult =
  | { status: "ok"; value: { record: { state: unknown } } }
  | { status: "error"; code: string };
type CheckpointFacade = {
  inspect: (input: unknown) => Promise<InspectResult>;
  prepare: (input: unknown) => Promise<PrepareResult>;
};

function expectedDigest(input: {
  checkpointRef: { kind: string; id: string; revision: number };
  storeRevision: number;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-before-mutation-checkpoint",
      checkpointRef: {
        kind: input.checkpointRef.kind,
        id: input.checkpointRef.id,
        revision: input.checkpointRef.revision,
      },
      reason: "before_mutation",
      storeRevision: input.storeRevision,
      idempotencyKey: input.idempotencyKey,
    },
    limits: M3_CHECKPOINT_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-before-mutation-checkpoint-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapHostCommits(host: ReturnType<typeof createMemoryHost>) {
  const counts = { commit: 0 };
  const original = host.atomicStore;
  const atomicStore = Object.freeze({
    get: Function.prototype.bind.call(original.get, original),
    list: Function.prototype.bind.call(original.list, original),
    commit: async (input: Parameters<typeof original.commit>[0]) => {
      counts.commit += 1;
      return original.commit(input);
    },
  });
  const output: Record<PropertyKey, unknown> = {};
  for (const key of Reflect.ownKeys(host)) {
    if (key === "atomicStore") continue;
    const descriptor = Object.getOwnPropertyDescriptor(host, key);
    if (!descriptor) continue;
    Object.defineProperty(output, key, descriptor);
  }
  Object.defineProperty(output, "atomicStore", {
    configurable: false,
    enumerable: true,
    writable: false,
    value: atomicStore,
  });
  return { host: Object.freeze(output) as typeof host, counts };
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
  const wrapped = wrapHostCommits(createHost());
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host: wrapped.host,
    startup: Object.freeze({ deadlineMs: 5000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  return {
    runtime,
    counts: wrapped.counts,
    checkpoint: runtime.checkpoint as CheckpointFacade,
    agent: runtime.agent as Record<string, unknown>,
  };
}

describe("WO-ITEM-01-033 public before-mutation checkpoint", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-039");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-min-prepare",
      "prepare-replay",
      "manual-reason",
      "prepare-extra-key",
      "inspect-capturing",
      "inspect-absent",
      "factory-extra-key",
      "source-scan",
    ]);
    expect(M3_SOURCE).toContain("createM3CheckpointSourceV1");
    expect(M3_SOURCE).toContain("createM3PolicySourceV1");
    expect(M3_SOURCE).not.toContain("persistCheckpointV1");
    expect(M3_SOURCE).not.toContain("getCheckpointV1");
    expect(M3_SOURCE).not.toContain("finish-capture");
    expect(M3_SOURCE).not.toContain("capture_from_path");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("createM3AuthorizedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M3_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M2_SOURCE).not.toContain("createM3CheckpointSourceV1");
    expect(M2_SOURCE).toContain("get checkpoint()");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
    expect(M2_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedEffectSourceV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M2_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
  });

  it("own-keys inspect/prepare and agent own-keys stay control set", async () => {
    const { checkpoint, agent } = await readyLocalAgent();
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
  });

  it("legal-min prepare leftover-pin 16-013 seven-key capturing handle", async () => {
    const { checkpoint, counts } = await readyLocalAgent();
    const before = counts.commit;
    const result = await checkpoint.prepare(Object.freeze({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "checkpointRef",
      "handleDigest",
      "kind",
      "reason",
      "schemaVersion",
      "state",
      "storeRevision",
    ]);
    expect(result.handle.kind).toBe("m3-before-mutation-checkpoint");
    expect(result.handle.state).toBe("capturing");
    expect(result.handle.reason).toBe("before_mutation");
    expect(result.handle.handleDigest).toBe(expectedDigest({
      checkpointRef: result.handle.checkpointRef,
      storeRevision: result.handle.storeRevision,
      idempotencyKey: CREATE.idempotencyKey,
    }));
    expect(counts.commit).toBe(before + 1);
  });

  it("same prepare key replay digest is stable extra commit=0", async () => {
    const { checkpoint, counts } = await readyLocalAgent();
    const input = Object.freeze({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    });
    const first = await checkpoint.prepare(input);
    const afterFirst = counts.commit;
    const second = await checkpoint.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(counts.commit).toBe(afterFirst);
  });

  it("manual reason and prepare extra-key persist=0", async () => {
    const { checkpoint, counts } = await readyLocalAgent();
    const before = counts.commit;
    const manual = await checkpoint.prepare(Object.freeze({
      schemaVersion: 1,
      create: Object.freeze({ ...CREATE, reason: "manual" }),
      checkpointId: "cp.manual",
    }));
    expect(manual).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
    const extra = await checkpoint.prepare(Object.freeze({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.extra",
      zzz: true,
    }));
    expect(extra).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("inspect capturing leftover-pin 16-013 and absent CHECKPOINT_NOT_FOUND commit=0", async () => {
    const { checkpoint, counts } = await readyLocalAgent();
    const prepared = await checkpoint.prepare(Object.freeze({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    }));
    expect(prepared.status).toBe("ok");
    const commits = counts.commit;
    if (prepared.status !== "ok") return;
    const hit = await checkpoint.inspect(Object.freeze({
      schemaVersion: 1,
      checkpointRef: prepared.handle.checkpointRef,
    }));
    expect(hit.status).toBe("ok");
    if (hit.status === "ok") expect(hit.value.record.state).toBe("capturing");
    expect(counts.commit).toBe(commits);
    const missing = await checkpoint.inspect(Object.freeze({
      schemaVersion: 1,
      checkpointRef: Object.freeze({ kind: "checkpoint", id: "cp.missing", revision: 1 }),
    }));
    expect(missing).toEqual({ status: "error", code: "CHECKPOINT_NOT_FOUND" });
    expect(counts.commit).toBe(commits);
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
