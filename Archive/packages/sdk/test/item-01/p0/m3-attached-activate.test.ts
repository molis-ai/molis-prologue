import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-activate.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-036"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;
const CANDIDATE = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.a", revision: 1 });
const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);
const UTF8 = new TextEncoder();

type PrepareResult =
  | { status: "prepared"; bootstrap: Record<string, unknown> }
  | { status: "rejected"; error: { code?: string } };
type StartResult = { status: string; handle?: Record<string, unknown>; code?: string };
type ActivateResult = { status: string; handle?: Record<string, unknown>; code?: string };
type AgentFacade = {
  activate: (input: unknown) => Promise<ActivateResult>;
  prepare: (input: unknown) => Promise<PrepareResult>;
  start: (input: unknown) => Promise<StartResult>;
};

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

function independentTurnDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  activeTurnRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-turn",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      activeTurnRef: input.activeTurnRef,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-turn-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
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
    sessionId: "session.m3-attach",
    persistence: "ephemeral",
    idempotencyKey: "session-m3-attach-1",
  }));
  return { runtime, sessionRef: created.ref, agent: runtime.agent as AgentFacade };
}

describe("WO-ITEM-01-030 public attached start and activate", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-036");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "prepare-attach-activate",
      "unattached-activate",
      "start-extra-key",
      "activate-replay",
      "agent-own-keys",
      "source-scan",
    ]);
    expect(M3_SOURCE).not.toContain("activateAgentTurnV1");
    expect(M3_SOURCE).not.toContain("scriptedAgentTurn");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).toContain("createM3AttachedAgentLoopSourceV1");
    expect(M3_SOURCE).toContain("createM3PolicySourceV1");
    expect(M2_SOURCE).not.toContain("createM3AttachedAgentLoopSourceV1");
    expect(M2_SOURCE).not.toContain("activateAgentTurnV1");
  });

  it("prepare then attached start then activate", async () => {
    const { agent, sessionRef } = await readyLocalAgent();
    expect(Object.keys(agent).sort()).toEqual(["activate", "continue", "control", "prepare", "settle", "start"]);
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "attach-key-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(prepared.status).toBe("prepared");
    if (prepared.status !== "prepared") return;
    const started = await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: toolCallHandle(),
      candidateRef: CANDIDATE,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok" || !started.handle) return;
    expect(started.handle.kind).toBe("m3-agent-loop");
    expect(started.handle.state).toBe("prepared");
    expect(Object.keys(started.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
      "toolCallRef",
    ]);
    const activated = await agent.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-1",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok" || !activated.handle) return;
    expect(activated.handle.kind).toBe("m3-agent-turn");
    expect(activated.handle.state).toBe("running");
    expect(Object.keys(activated.handle).sort()).toEqual([
      "activeTurnRef",
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
    ]);
    expect(activated.handle.handleDigest).toBe(independentTurnDigest({
      runRef: activated.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef: activated.handle.sessionRef as { kind: string; id: string; revision: number },
      operationRef: activated.handle.operationRef as { kind: string; id: string; revision: number },
      activeTurnRef: activated.handle.activeTurnRef as { kind: string; id: string; revision: number },
      idempotencyKey: "activate-1",
    }));
    const replay = await agent.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-1",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok" || !replay.handle) return;
    expect(replay.handle.handleDigest).toBe(activated.handle.handleDigest);
    expect(replay.handle.activeTurnRef).toEqual(activated.handle.activeTurnRef);
  });

  it("unattached handle activate is PERMISSION_CURRENT_NOT_FOUND", async () => {
    const { agent, sessionRef } = await readyLocalAgent();
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "unattached-key-1",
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
    if (started.status !== "ok") return;
    const activated = await agent.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-unattached",
    }));
    expect(activated).toEqual({ status: "error", code: "PERMISSION_CURRENT_NOT_FOUND" });
  });

  it("start extra-key is AGENT_INPUT_INVALID", async () => {
    const { agent, sessionRef } = await readyLocalAgent();
    const prepared = await agent.prepare(Object.freeze({
      schemaVersion: 1,
      startInput: Object.freeze({
        schemaVersion: 1,
        sessionRef,
        idempotencyKey: "extra-key-1",
        prompt: Object.freeze({ kind: "text", text: "ok" }),
      }),
    }));
    expect(prepared.status).toBe("prepared");
    if (prepared.status !== "prepared") return;
    expect(await agent.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: toolCallHandle(),
      zzz: true,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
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
