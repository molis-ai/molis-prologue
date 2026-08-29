import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AgentLoopSourceV1 } from "../../../src/agent/adapters/m3-agent-loop-source.js";
import { createM3AttachedAgentLoopSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-loop-source.js";
import { createM3AttachedAgentSettleSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-settle-source.js";
import { createM3StartSourceV1 } from "../../../src/agent/adapters/m3-start-source.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { decodeAgentRunRecordV1 } from "../../../src/agent/core/domain/run.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/m3-attached-agent-settle.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-036"; cases: readonly { id: string }[] };
const SETTLE_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-settle-source.ts", import.meta.url),
  "utf8",
);
const SETTLE_APP = readFileSync(
  new URL("../../../src/agent/core/application/settle-agent-turn.ts", import.meta.url),
  "utf8",
);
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
const RAW_KEY = "settle-key-1";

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

function independentSettleDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  settledTurnRef: { kind: string; id: string; revision: number };
  outcome: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-turn-settle",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      settledTurnRef: input.settledTurnRef,
      outcome: input.outcome,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-turn-settle-v1\0");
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

function createSnapshots() {
  return Object.freeze({
    async get(input: { ref: { kind: string; id: string; revision: number } }) {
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

function createHarness() {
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
    snapshots: createSnapshots(),
  }));
  const unattached = createM3AgentLoopSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
    session,
    operations,
  }));
  const settle = createM3AttachedAgentSettleSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
  }));
  return { startSource, attached, unattached, settle, store, counts };
}

async function preparedBootstrap(startSource: ReturnType<typeof createM3StartSourceV1>, key = RAW_KEY) {
  const prepared = await startSource.prepare(Object.freeze({
    schemaVersion: 1,
    startInput: Object.freeze({
      schemaVersion: 1,
      sessionRef: SESSION_REF,
      idempotencyKey: key,
      prompt: Object.freeze({ kind: "text", text: "ok" }),
    }),
  }));
  expect(prepared.status).toBe("prepared");
  return prepared;
}

describe("WO-ITEM-08-019 M3 attached settle-turn", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-036");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "prepare-attach-activate-settle",
      "loop-handle-invalid",
      "settle-replay",
      "settle-failed",
      "source-scan",
      "settle-extra-key",
    ]);
    expect(SETTLE_SOURCE).toContain("settleAgentTurnV1");
    expect(SETTLE_SOURCE).not.toContain("scriptedAgentTurn");
    expect(SETTLE_SOURCE).not.toContain("continueAgentRunV1");
    expect(SETTLE_SOURCE).not.toContain("composition/");
    expect(SETTLE_SOURCE).not.toContain("policy/");
    expect(SETTLE_SOURCE).not.toContain("issue(");
    expect(SETTLE_APP).not.toContain("scriptedAgentTurn");
    expect(SETTLE_APP).not.toContain("continueAgentRunV1");
    expect(ATTACHED_SOURCE).not.toContain("settleAgentTurnV1");
    expect(LOOP_SOURCE).not.toContain("settleAgentTurnV1");
    expect(DOMAIN).not.toContain("settleAgentTurnV1");
    expect(DOMAIN).toContain("prologue-m3-agent-turn-settle-v1");
  });

  it("prepare then attach then activate then settle completed", async () => {
    const { startSource, attached, settle, store, counts } = createHarness();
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
    const activated = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-1",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok") return;
    const settled = await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: activated.handle,
      idempotencyKey: "settle-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    expect(settled.handle.kind).toBe("m3-agent-turn");
    expect(settled.handle.state).toBe("settled");
    expect(settled.handle.outcome).toBe("completed");
    expect(Object.keys(settled.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "outcome",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "settledTurnRef",
      "state",
    ]);
    expect(settled.handle.handleDigest).toBe(independentSettleDigest({
      runRef: settled.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef: settled.handle.sessionRef as { kind: string; id: string; revision: number },
      operationRef: settled.handle.operationRef as { kind: string; id: string; revision: number },
      settledTurnRef: settled.handle.settledTurnRef as { kind: string; id: string; revision: number },
      outcome: "completed",
      idempotencyKey: "settle-1",
    }));
    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: (settled.handle.runRef as { id: string }).id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(row).not.toBeNull();
    if (row === null) return;
    const decoded = decodeAgentRunRecordV1(row.value.run);
    expect(decoded.status).toBe("ok");
    if (decoded.status !== "ok") return;
    expect(decoded.value.state).toBe("running");
    expect(decoded.value.activeTurnId).toBeUndefined();
    const turn = decoded.value.turns.find((item) => item.id === (settled.handle.settledTurnRef as { id: string }).id);
    expect(turn?.state).toBe("completed");
    const commitsBeforeReplay = counts.commit;
    const replay = await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: activated.handle,
      idempotencyKey: "settle-1",
      outcome: "completed",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.handle.handleDigest).toBe(settled.handle.handleDigest);
    expect(replay.handle.settledTurnRef).toEqual(settled.handle.settledTurnRef);
    expect(replay.handle.outcome).toBe("completed");
    expect(counts.commit).toBe(commitsBeforeReplay);
  });

  it("prepared loop handle settle is AGENT_INPUT_INVALID", async () => {
    const { startSource, attached, unattached, settle, counts } = createHarness();
    const prepared = await preparedBootstrap(startSource, "loop-invalid-1");
    if (prepared.status !== "prepared") return;
    const attachedStart = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
      candidateRef: CANDIDATE,
    }));
    expect(attachedStart.status).toBe("ok");
    if (attachedStart.status !== "ok") return;
    const before = counts.commit;
    expect(await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: attachedStart.handle,
      idempotencyKey: "settle-loop",
      outcome: "completed",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(counts.commit).toBe(before);
    const preparedUnattached = await preparedBootstrap(startSource, "loop-invalid-2");
    if (preparedUnattached.status !== "prepared") return;
    const unattachedStart = await unattached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: preparedUnattached.bootstrap,
      toolCallHandle: TOOL_CALL,
    }));
    expect(unattachedStart.status).toBe("ok");
    if (unattachedStart.status !== "ok") return;
    const beforeUnattached = counts.commit;
    expect(await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: unattachedStart.handle,
      idempotencyKey: "settle-unattached-loop",
      outcome: "completed",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(counts.commit).toBe(beforeUnattached);
  });

  it("failed settle maps outcome and run failed", async () => {
    const { startSource, attached, settle, store } = createHarness();
    const prepared = await preparedBootstrap(startSource, "fail-key-1");
    if (prepared.status !== "prepared") return;
    const started = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
      candidateRef: CANDIDATE,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    const activated = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-fail",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok") return;
    const settled = await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: activated.handle,
      idempotencyKey: "settle-fail",
      outcome: "failed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    expect(settled.handle.state).toBe("settled");
    expect(settled.handle.outcome).toBe("failed");
    const row = await store.get({
      owner: OWNER,
      kind: "agent-run",
      id: (settled.handle.runRef as { id: string }).id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(row).not.toBeNull();
    if (row === null) return;
    const decoded = decodeAgentRunRecordV1(row.value.run);
    expect(decoded.status).toBe("ok");
    if (decoded.status !== "ok") return;
    expect(decoded.value.state).toBe("failed");
  });

  it("settle extra key is AGENT_INPUT_INVALID", async () => {
    const { startSource, attached, settle, counts } = createHarness();
    const prepared = await preparedBootstrap(startSource, "extra-key-1");
    if (prepared.status !== "prepared") return;
    const started = await attached.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
      candidateRef: CANDIDATE,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    const activated = await attached.activate(Object.freeze({
      schemaVersion: 1,
      handle: started.handle,
      idempotencyKey: "activate-extra",
    }));
    expect(activated.status).toBe("ok");
    if (activated.status !== "ok") return;
    const before = counts.commit;
    expect(await settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: activated.handle,
      idempotencyKey: "settle-extra",
      outcome: "completed",
      zzz: true,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3AttachedAgentSettleSourceV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
