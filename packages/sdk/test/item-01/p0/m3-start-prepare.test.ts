import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-start-prepare.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-035"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const SECRET = "SECRET_PROMPT_BODY_TOKEN";
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;
const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);

type PrepareResult =
  | { status: "prepared"; bootstrap: Record<string, unknown> }
  | { status: "rejected"; error: { code?: string; safeContext?: { field?: string; reasonCode?: string } } };

type StartResult = { status: string; handle?: Record<string, unknown>; code?: string };

function createHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: DIGEST,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: HOST_CAPS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
    }),
  }));
}

function independentBootstrapDigest(input: {
  receiptRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
  receiptFingerprint: `sha256:${string}`;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-start-bootstrap",
      receiptRef: input.receiptRef,
      sessionRef: input.sessionRef,
      idempotencyKey: input.idempotencyKey,
      receiptFingerprint: input.receiptFingerprint,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-start-bootstrap-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function toolCallHandle() {
  return Object.freeze({
    schemaVersion: 1,
    kind: "m3-tool-call",
    callRef: Object.freeze({ kind: "tool-call" as const, id: "tcall.1", revision: 1 }),
    effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
    toolRef: Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 }),
    state: "prepared",
    commandKind: "execute-program",
    handleDigest: TOOL_DIGEST,
  });
}

async function readyLocalAgent() {
  const host = createHost();
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host,
    startup: Object.freeze({ deadlineMs: 5_000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  const created = await (runtime.session as {
    createSession: (input: unknown) => Promise<{ ref: { kind: "session"; id: string; revision: number } }>;
  }).createSession(Object.freeze({
    sessionId: "session.m3-prepare",
    persistence: "ephemeral",
    idempotencyKey: "session-m3-prepare-1",
  }));
  return { runtime, sessionRef: created.ref };
}

describe("WO-ITEM-01-029 public 07-011 prepare", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-035");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-min-prepare",
      "prepare-then-start",
      "same-key-production-start-ok",
      "prepare-extra-key",
      "session-stale",
      "character-ref-unavailable",
      "agent-own-keys",
      "factory-extra-key",
      "prompt-absent",
    ]);
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M3_SOURCE).not.toContain("createM3PreparedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M3_SOURCE).toContain("createM3StartSourceV1");
    expect(M3_SOURCE).toContain("createAgentResolutionError");
    expect(M2_SOURCE).not.toContain("createM3StartSourceV1");
    expect(M2_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M2_SOURCE).not.toContain("scriptedAgentTurn");
  });

  it("legal-min prepare bootstrap digest", async () => {
    const { runtime, sessionRef } = await readyLocalAgent();
    const agent = runtime.agent as {
      prepare: (input: unknown) => Promise<PrepareResult>;
      start: (input: unknown) => Promise<StartResult>;
    };
    expect(Object.keys(agent).sort()).toEqual(["activate", "continue", "control", "prepare", "settle", "start"]);
    const result = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "prepare-legal-1",
        prompt: Object.freeze({ kind: "text", text: SECRET }),
      }),
    }));
    expect(result.status).toBe("prepared");
    if (result.status !== "prepared") return;
    expect(Object.keys(result.bootstrap).sort()).toEqual([
      "bootstrapDigest",
      "compositionRef",
      "idempotencyKey",
      "kind",
      "receipt",
      "receiptFingerprint",
      "schemaVersion",
      "sessionRef",
    ]);
    expect(result.bootstrap.kind).toBe("m3-start-bootstrap");
    expect(result.bootstrap.sessionRef).toEqual(sessionRef);
    expect(result.bootstrap.compositionRef).toEqual(
      (result.bootstrap.receipt as { ref: unknown }).ref,
    );
    const receipt = result.bootstrap.receipt as {
      ref: { kind: string; id: string; revision: number };
    };
    expect(result.bootstrap.bootstrapDigest).toBe(independentBootstrapDigest({
      receiptRef: receipt.ref,
      sessionRef,
      idempotencyKey: "prepare-legal-1",
      receiptFingerprint: result.bootstrap.receiptFingerprint as `sha256:${string}`,
    }));
    expect(JSON.stringify(result.bootstrap)).not.toContain(SECRET);
  });

  it("prepare then leftover-pin different-key start", async () => {
    const { runtime, sessionRef } = await readyLocalAgent();
    const agent = runtime.agent as {
      prepare: (input: unknown) => Promise<PrepareResult>;
      start: (input: unknown) => Promise<StartResult>;
    };
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "prepare-start-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(prepared.status).toBe("prepared");
    const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;
    const RECEIPT_FP = `sha256:${"cd".repeat(32)}` as const;
    const BOOTSTRAP_DIGEST = `sha256:${"11".repeat(32)}` as const;
    const started = await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: Object.freeze({
        schemaVersion: 1,
        kind: "m3-start-bootstrap",
        receipt: Object.freeze({
          ref: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.other", revision: 1 }),
          sessionRef,
          state: "committed",
          executor: Object.freeze({ kind: "default" }),
          skillRefs: Object.freeze([]),
          toolRefs: Object.freeze([]),
          mcpServerRefs: Object.freeze([]),
          contextMountRefs: Object.freeze([]),
          mode: "build",
          inputFingerprint: INPUT_FP,
          receiptFingerprint: RECEIPT_FP,
          schemaVersion: 1,
        }),
        sessionRef,
        idempotencyKey: "loop-other-1",
        compositionRef: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.other", revision: 1 }),
        receiptFingerprint: RECEIPT_FP,
        bootstrapDigest: BOOTSTRAP_DIGEST,
      }),
      toolCallHandle: toolCallHandle(),
    }));
    expect(started.status).toBe("ok");
    expect(started.handle?.kind).toBe("m3-agent-loop");
    expect(started.handle?.state).toBe("prepared");
  });

  it("same-key production bootstrap start is ok", async () => {
    const { runtime, sessionRef } = await readyLocalAgent();
    const agent = runtime.agent as {
      prepare: (input: unknown) => Promise<PrepareResult>;
      start: (input: unknown) => Promise<StartResult>;
    };
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "prepare-same-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(prepared.status).toBe("prepared");
    if (prepared.status !== "prepared") return;
    const started = await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: toolCallHandle(),
    }));
    expect(started.status).toBe("ok");
    expect(started.handle?.kind).toBe("m3-agent-loop");
    expect(started.handle?.state).toBe("prepared");
  });

  it("prepare extra-key rejects without run", async () => {
    const { runtime, sessionRef } = await readyLocalAgent();
    const agent = runtime.agent as { prepare: (input: unknown) => Promise<PrepareResult> };
    const result = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "prepare-extra-1",
        prompt: Object.freeze({ kind: "text", text: SECRET }),
      }),
      zzz: true,
    }));
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") return;
    expect(result.error.code).toBe("AGENT_INPUT_INVALID");
    expect(JSON.stringify(result.error)).not.toContain(SECRET);
  });

  it("stale session rejects without bootstrap", async () => {
    const { runtime } = await readyLocalAgent();
    const agent = runtime.agent as { prepare: (input: unknown) => Promise<PrepareResult> };
    const result = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef: Object.freeze({ kind: "session", id: "session.missing", revision: 1 }),
        idempotencyKey: "prepare-stale-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") return;
    expect(result.error.code).toBe("SESSION_REF_STALE");
    expect(result).not.toHaveProperty("bootstrap");
  });

  it("characterRef is CAPABILITY_UNAVAILABLE", async () => {
    const { runtime, sessionRef } = await readyLocalAgent();
    const agent = runtime.agent as { prepare: (input: unknown) => Promise<PrepareResult> };
    const result = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "prepare-character-1",
        prompt: Object.freeze({ kind: "text", text: SECRET }),
        characterRef: Object.freeze({ kind: "character", id: "character.example", revision: 1 }),
      }),
    }));
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") return;
    expect(result.error.code).toBe("CAPABILITY_UNAVAILABLE");
    expect(result).not.toHaveProperty("bootstrap");
    expect(JSON.stringify(result.error)).not.toContain(SECRET);
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
