import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AgentLoopSourceV1 } from "../../../src/agent/adapters/m3-agent-loop-source.js";
import { createM3AttachedAgentLoopSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-loop-source.js";
import { createM3StartSourceV1 } from "../../../src/agent/adapters/m3-start-source.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/m3-attached-agent-loop.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-035"; cases: readonly { id: string }[] };
const ATTACHED_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-loop-source.ts", import.meta.url),
  "utf8",
);
const LOOP_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-agent-loop-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN = readFileSync(
  new URL("../../../src/agent/core/domain/m3-agent-loop.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const CANDIDATE = Object.freeze({ kind: "permission-snapshot" as const, id: "snap.a", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CONTEXT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const RAW_KEY = "attach-key-1";

const TOOL_CALL = Object.freeze({
  schemaVersion: 1,
  kind: "m3-tool-call",
  callRef: Object.freeze({ kind: "tool-call" as const, id: "tcall.1", revision: 1 }),
  effectRef: Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 }),
  toolRef: Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 }),
  state: "prepared",
  commandKind: "execute-program",
  handleDigest: TOOL_DIGEST,
});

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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  const counts = { commit: 0 };
  return {
    counts,
    get: store.get.bind(store),
    list: store.list.bind(store),
    async commit(input: unknown) {
      counts.commit += 1;
      return store.commit(input as never);
    },
  };
}

function createSnapshots(mode: "ok" | "throw") {
  return Object.freeze({
    async get(input: { ref: { kind: string; id: string; revision: number } }) {
      if (mode === "throw") throw Object.freeze({ code: "NOT_PUBLISHED" });
      return Object.freeze({
        schemaVersion: 1,
        candidateRef: Object.freeze({
          kind: input.ref.kind,
          id: input.ref.id,
          revision: input.ref.revision,
        }),
        parent: null,
      });
    },
  });
}

function createHarness(mode: "ok" | "throw" = "ok") {
  const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
  const counts = store.counts;
  const session = Object.freeze({
    async get() {
      return Object.freeze({
        ref: SESSION_REF,
        state: "active",
        persistence: "ephemeral",
        tags: Object.freeze([]),
        favorite: false,
        metadataFingerprint: `sha256:${"11".repeat(32)}`,
        createdAtMs: 1,
        updatedAtMs: 1,
      });
    },
  });
  const clock = Object.freeze({
    now() {
      return Object.freeze({ wallTimeMs: 1000, monotonicMs: 1000, clockFingerprint: "clk" });
    },
  });
  const runtime = Object.freeze({ schemaVersion: 1 as const, owner: OWNER });
  const operations = Object.freeze({
    async prepare(input: { operationId: string; inputFingerprint: `sha256:${string}` }) {
      return Object.freeze({
        disposition: "applied" as const,
        commandKind: "prepare-operation" as const,
        commandFingerprint: input.inputFingerprint,
        committedOperationRef: Object.freeze({
          kind: "operation" as const,
          id: input.operationId,
          revision: 1,
        }),
        operation: Object.freeze({
          ref: Object.freeze({ kind: "operation" as const, id: input.operationId, revision: 1 }),
          state: "prepared",
        }),
      });
    },
  });
  const startSource = createM3StartSourceV1(Object.freeze({
    schemaVersion: 1,
    runtime,
    ports: Object.freeze({
      capability: Object.freeze({
        async resolveAssembly(request: { requested: readonly string[] }) {
          return Object.freeze({
            status: "ready",
            availability: Object.freeze(request.requested.map((module) => Object.freeze({
              module,
              state: "assembled",
            }))),
          });
        },
      }),
      character: Object.freeze({
        async resolveSource(request: { characterRef: unknown }) {
          return Object.freeze({ status: "selected", ref: request.characterRef });
        },
      }),
      policy: Object.freeze({
        async resolveSource(request: { permissionProfile: unknown }) {
          return Object.freeze({ status: "selected", permissionProfile: request.permissionProfile });
        },
      }),
    }),
    layers: Object.freeze({
      runtime: Object.freeze({ schemaVersion: 1 }),
      host: Object.freeze({ schemaVersion: 1 }),
    }),
    session,
    snapshots: Object.freeze({
      async inspect(ref: { kind: string; id: string; revision: number }) {
        return Object.freeze({
          status: "ok" as const,
          fingerprint: sha256Digest(UTF8.encode(`${ref.kind}:${ref.id}:${ref.revision}`)),
        });
      },
    }),
    freezeByKind: Object.freeze({}),
    store,
    clock,
    capabilityContextDigest: CONTEXT_DIGEST,
  }));
  const attached = createM3AttachedAgentLoopSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
    session,
    operations,
    snapshots: createSnapshots(mode),
  }));
  const unattached = createM3AgentLoopSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
    session,
    operations,
  }));
  return { startSource, attached, unattached, counts };
}

async function preparedBootstrap(startSource: ReturnType<typeof createM3StartSourceV1>) {
  const prepared = await startSource.prepare(Object.freeze({
    schemaVersion: 1,
    startInput: Object.freeze({
      schemaVersion: 1,
      sessionRef: SESSION_REF,
      idempotencyKey: RAW_KEY,
      prompt: Object.freeze({ kind: "text", text: "ok" }),
    }),
  }));
  expect(prepared.status).toBe("prepared");
  return prepared;
}

describe("WO-ITEM-08-018 M3 attached loop start and activate-turn", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-035");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "prepare-attach-activate",
      "missing-candidate",
      "unattached-activate",
      "unpublished-candidate",
      "activate-replay",
      "source-scan",
    ]);
    expect(ATTACHED_SOURCE).toContain("activateAgentTurnV1");
    expect(ATTACHED_SOURCE).toContain("startAgentRunWithPermissionCurrentV1");
    expect(ATTACHED_SOURCE).not.toContain("composition/");
    expect(ATTACHED_SOURCE).not.toContain("policy/");
    expect(ATTACHED_SOURCE).not.toContain("issue(");
    expect(ATTACHED_SOURCE).not.toContain("scriptedAgentTurn");
    expect(LOOP_SOURCE).not.toContain("activateAgentTurnV1");
    expect(LOOP_SOURCE).not.toContain("createM3AttachedAgentLoopSourceV1");
    expect(DOMAIN).not.toContain("activateAgentTurnV1");
    expect(DOMAIN).toContain("prologue-m3-agent-turn-v1");
  });

  it("prepare then attached start then activate", async () => {
    const { startSource, attached } = createHarness();
    const prepared = await preparedBootstrap(startSource);
    if (prepared.status !== "prepared") return;
    const started = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
      candidateRef: CANDIDATE,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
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
    const activated = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-1",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok") return;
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
    const replay = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-1",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.handle.handleDigest).toBe(activated.handle.handleDigest);
    expect(replay.handle.activeTurnRef).toEqual(activated.handle.activeTurnRef);
  });

  it("missing candidateRef is AGENT_INPUT_INVALID", async () => {
    const { startSource, attached } = createHarness();
    const prepared = await preparedBootstrap(startSource);
    if (prepared.status !== "prepared") return;
    const started = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
    }));
    expect(started).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });

  it("unattached handle activate is PERMISSION_CURRENT_NOT_FOUND", async () => {
    const { startSource, attached, unattached, counts } = createHarness();
    const prepared = await preparedBootstrap(startSource);
    if (prepared.status !== "prepared") return;
    const started = await unattached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    const commitsBeforeActivate = counts.commit;
    const activated = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-unattached",
    }));
    expect(activated).toEqual({ status: "error", code: "PERMISSION_CURRENT_NOT_FOUND" });
    expect(counts.commit).toBe(commitsBeforeActivate);
  });

  it("unpublished candidate is PERMISSION_CURRENT_UNPUBLISHED", async () => {
    const { startSource, attached, counts } = createHarness("throw");
    const prepared = await preparedBootstrap(startSource);
    if (prepared.status !== "prepared") return;
    const commitsBeforeStart = counts.commit;
    const started = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
      candidateRef: CANDIDATE,
    }));
    expect(started).toEqual({ status: "error", code: "PERMISSION_CURRENT_UNPUBLISHED" });
    expect(counts.commit).toBe(commitsBeforeStart);
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3AttachedAgentLoopSourceV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
