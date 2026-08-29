import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-skill.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-043"; cases: readonly { id: string }[] };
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
const EFFECT_KEYS = Object.freeze(["authorize", "inspect", "prepare"]);
const ROOT_KEYS = Object.freeze(["prepare"]);
const SKILL_KEYS = Object.freeze(["invoke"]);
const INVOKE = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  runRef: Object.freeze({ kind: "agent-run" as const, id: "run.1", revision: 1 }),
  turnRef: Object.freeze({ kind: "turn" as const, id: "turn.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  target: Object.freeze({
    kind: "skill-ref" as const,
    skillRef: Object.freeze({ kind: "skill" as const, id: "skill.1", revision: 1 }),
  }),
  args: Object.freeze({}),
  idempotencyKey: "invoke.1",
});

type SkillHandle = {
  schemaVersion: unknown;
  kind: unknown;
  invocationRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  state: unknown;
  mode: unknown;
  replayed: unknown;
  handleDigest: string;
};
type InvokeResult =
  | { status: "ok"; handle: SkillHandle }
  | { status: "error"; code: string };
type SkillFacade = {
  invoke: (input: unknown) => Promise<InvokeResult>;
};

function expectedDigest(input: {
  invocationRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-invoke-skill",
      invocationRef: {
        kind: input.invocationRef.kind,
        id: input.invocationRef.id,
        revision: input.invocationRef.revision,
      },
      operationRef: {
        kind: input.operationRef.kind,
        id: input.operationRef.id,
        revision: input.operationRef.revision,
      },
      mode: "finite",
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
  const prefix = new TextEncoder().encode("prologue-m3-invoke-skill-v1\0");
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
    skill: runtime.skill as SkillFacade,
    agent: runtime.agent as Record<string, unknown>,
    checkpoint: runtime.checkpoint as Record<string, unknown>,
    effect: runtime.effect as Record<string, unknown>,
    root: runtime.root as Record<string, unknown>,
  };
}

describe("WO-ITEM-01-037 public invoke-skill", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-043");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-invoke",
      "invoke-replay",
      "invoke-extra-key",
      "empty-skill-id",
      "factory-extra-key",
      "source-scan",
    ]);
    expect(M3_SOURCE).toContain("createM3InvokeSkillTargetV1");
    expect(M3_SOURCE).toContain('executionMode: "full"');
    expect(M3_SOURCE).not.toContain("validateSkillInvocationHandleCoreV1");
    expect(M3_SOURCE).not.toContain("execute(");
    expect(M3_SOURCE).not.toContain("spawn");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M2_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M2_SOURCE).toContain("get skill()");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
  });

  it("own-keys invoke and prior facades stay prior set", async () => {
    const { skill, agent, checkpoint, effect, root } = await readyLocalAgent();
    expect(Object.keys(skill).sort()).toEqual([...SKILL_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(root).sort()).toEqual([...ROOT_KEYS]);
  });

  it("legal-min skill-ref invoke leftover-pin 20-011 eight-key handle", async () => {
    const { skill } = await readyLocalAgent();
    const result = await skill.invoke(INVOKE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "handleDigest",
      "invocationRef",
      "kind",
      "mode",
      "operationRef",
      "replayed",
      "schemaVersion",
      "state",
    ]);
    expect(result.handle.kind).toBe("m3-invoke-skill");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.mode).toBe("finite");
    expect(result.handle.replayed).toBe(false);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      invocationRef: result.handle.invocationRef,
      operationRef: result.handle.operationRef,
      idempotencyKey: INVOKE.idempotencyKey,
    }));
  });

  it("same invoke key replay digest is stable and replayed true", async () => {
    const { skill } = await readyLocalAgent();
    const first = await skill.invoke(INVOKE);
    const second = await skill.invoke(INVOKE);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(first.handle.replayed).toBe(false);
    expect(second.handle.replayed).toBe(true);
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("extra-key and empty skill id SKILL_INVALID_MANIFEST", async () => {
    const { skill } = await readyLocalAgent();
    expect(await skill.invoke(Object.freeze({ ...INVOKE, zzz: true }))).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(await skill.invoke(Object.freeze({
      ...INVOKE,
      target: Object.freeze({
        kind: "skill-ref",
        skillRef: Object.freeze({ kind: "skill", id: "", revision: 1 }),
      }),
    }))).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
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
