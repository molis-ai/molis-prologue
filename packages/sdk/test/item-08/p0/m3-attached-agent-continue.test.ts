import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AttachedAgentContinueSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-continue-source.js";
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
  readFileSync(new URL("../../fixtures/item-08/m3-attached-agent-continue.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-037"; cases: readonly { id: string }[] };
const CONTINUE_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-continue-source.ts", import.meta.url),
  "utf8",
);
const SETTLE_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-settle-source.ts", import.meta.url),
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
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const BUDGET = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const CEILING = Object.freeze({
  skillRefs: [SKILL_A],
  toolRefs: [TOOL_A],
  mcpServerRefs: [],
  contextSourceRefs: [],
  mode: "build",
});
const CONTINUATION = Object.freeze({ kind: "user-input" });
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

function independentContinueDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  turnRef: { kind: string; id: string; revision: number };
  turnIdempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-continue",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      turnRef: input.turnRef,
      turnIdempotencyKey: input.turnIdempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-continue-v1\0");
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
    snapshots: Object.freeze({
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
    }),
  }));
  const settle = createM3AttachedAgentSettleSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
  }));
  const cont = createM3AttachedAgentContinueSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
  }));
  return { startSource, attached, settle, cont, store, counts };
}

async function preparedBootstrap(startSource: ReturnType<typeof createM3StartSourceV1>, key: string) {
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

async function activateAttached(harness: ReturnType<typeof createHarness>, key: string) {
  const prepared = await preparedBootstrap(harness.startSource, key);
  if (prepared.status !== "prepared") throw new Error("prepare");
  const started = await harness.attached.start(Object.freeze({
    schemaVersion: 1,
    bootstrap: prepared.bootstrap,
    toolCallHandle: TOOL_CALL,
    candidateRef: CANDIDATE,
  }));
  expect(started.status).toBe("ok");
  if (started.status !== "ok") throw new Error("start");
  const activated = await harness.attached.activate(Object.freeze({
    schemaVersion: 1,
    handle: started.handle,
    idempotencyKey: `${key}-activate`,
  }));
  expect(activated.status).toBe("ok");
  if (activated.status !== "ok") throw new Error("activate");
  return activated.handle;
}

describe("WO-ITEM-08-020 M3 attached continue", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-037");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "settle-then-continue",
      "running-handle-invalid",
      "failed-settled",
      "continue-replay",
      "continue-extra-key",
      "source-scan",
    ]);
    expect(CONTINUE_SOURCE).toContain("continueAgentRunV1");
    expect(CONTINUE_SOURCE).not.toContain("continue-pending");
    expect(CONTINUE_SOURCE).not.toContain("scriptedAgentTurn");
    expect(CONTINUE_SOURCE).not.toContain("composition/");
    expect(CONTINUE_SOURCE).not.toContain("policy/");
    expect(CONTINUE_SOURCE).not.toContain("issue(");
    expect(SETTLE_SOURCE).not.toContain("createM3AttachedAgentContinueSourceV1");
    expect(DOMAIN).not.toContain("continueAgentRunV1");
    expect(DOMAIN).toContain("prologue-m3-agent-continue-v1");
  });

  it("settle completed then continue", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "cont-key-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-cont-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const continued = await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-1",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok") return;
    expect(continued.handle.kind).toBe("m3-agent-turn");
    expect(continued.handle.state).toBe("prepared");
    expect((continued.handle.turnRef as { id: string }).id).toBe("turn-2");
    expect(Object.keys(continued.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
      "turnRef",
    ]);
    expect(continued.handle.handleDigest).toBe(independentContinueDigest({
      runRef: continued.handle.runRef as { kind: string; id: string; revision: number },
      sessionRef: continued.handle.sessionRef as { kind: string; id: string; revision: number },
      operationRef: continued.handle.operationRef as { kind: string; id: string; revision: number },
      turnRef: continued.handle.turnRef as { kind: string; id: string; revision: number },
      turnIdempotencyKey: "continue-1",
    }));
    const row = await harness.store.get({
      owner: OWNER,
      kind: "agent-run",
      id: (continued.handle.runRef as { id: string }).id,
      codec: AGENT_RUN_STORE_CODEC,
    });
    expect(row).not.toBeNull();
    if (row === null) return;
    const decoded = decodeAgentRunRecordV1(row.value.run);
    expect(decoded.status).toBe("ok");
    if (decoded.status !== "ok") return;
    expect(decoded.value.state).toBe("running");
    expect(decoded.value.activeTurnId).toBeUndefined();
    const latest = decoded.value.turns[decoded.value.turns.length - 1];
    expect(latest?.id).toBe("turn-2");
    expect(latest?.state).toBe("prepared");
    const beforeReplay = harness.counts.commit;
    const replay = await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-1",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.handle.handleDigest).toBe(continued.handle.handleDigest);
    expect(replay.handle.turnRef).toEqual(continued.handle.turnRef);
    expect(harness.counts.commit).toBe(beforeReplay);
  });

  it("running handle continue is AGENT_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "run-invalid-1");
    const before = harness.counts.commit;
    expect(await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: running,
      turnIdempotencyKey: "continue-running",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("failed settled continue is CONTINUE_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "fail-cont-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-fail-cont",
      outcome: "failed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const before = harness.counts.commit;
    expect(await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-failed",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }))).toEqual({ status: "error", code: "CONTINUE_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("continue extra key is AGENT_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "extra-cont-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-extra-cont",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const before = harness.counts.commit;
    expect(await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-extra",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
      zzz: true,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3AttachedAgentContinueSourceV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
