import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AttachedAgentContinueSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-continue-source.js";
import { createM3AttachedAgentControlSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-control-source.js";
import { createM3AttachedAgentLoopSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-loop-source.js";
import { createM3AttachedAgentSettleSourceV1 } from "../../../src/agent/adapters/m3-attached-agent-settle-source.js";
import { createM3StartSourceV1 } from "../../../src/agent/adapters/m3-start-source.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { decodeAgentRunRecordV1 } from "../../../src/agent/core/domain/run.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/m3-attached-agent-control.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-038"; cases: readonly { id: string }[] };
const CONTROL_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-control-source.ts", import.meta.url),
  "utf8",
);
const SETTLE_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-settle-source.ts", import.meta.url),
  "utf8",
);
const CONTINUE_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-attached-agent-continue-source.ts", import.meta.url),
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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  const counts = { commit: 0, clock: 0 };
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
      counts.clock += 1;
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
  const control = createM3AttachedAgentControlSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
  }));
  return { startSource, attached, settle, cont, control, store, counts };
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

async function loadRun(harness: ReturnType<typeof createHarness>, runId: string) {
  const row = await harness.store.get({
    owner: OWNER,
    kind: "agent-run",
    id: runId,
    codec: AGENT_RUN_STORE_CODEC,
  });
  expect(row).not.toBeNull();
  if (row === null) throw new Error("row");
  const decoded = decodeAgentRunRecordV1(row.value.run);
  expect(decoded.status).toBe("ok");
  if (decoded.status !== "ok") throw new Error("decode");
  return decoded.value;
}

describe("WO-ITEM-08-021 M3 attached control", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-038");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "running-stop",
      "settled-stop",
      "pause-resume",
      "prepared-turn-invalid",
      "retry-invalid",
      "failed-settled-stop",
      "stop-replay",
      "extra-key",
      "source-scan",
    ]);
    expect(CONTROL_SOURCE).toContain("controlAgentRunV1");
    expect(CONTROL_SOURCE).not.toContain("scriptedAgentTurn");
    expect(CONTROL_SOURCE).not.toContain("continue-pending");
    expect(CONTROL_SOURCE).not.toContain("composition/");
    expect(CONTROL_SOURCE).not.toContain("policy/");
    expect(CONTROL_SOURCE).not.toContain("issue(");
    expect(SETTLE_SOURCE).not.toContain("createM3AttachedAgentControlSourceV1");
    expect(CONTINUE_SOURCE).not.toContain("createM3AttachedAgentControlSourceV1");
  });

  it("running handle stop cancels the run", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-run-1");
    const beforeCommit = harness.counts.commit;
    const stopped = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-1",
      kind: "stop",
    }));
    expect(stopped.status).toBe("ok");
    if (stopped.status !== "ok") return;
    expect(stopped.receipt).toEqual({
      previousState: "running",
      state: "cancelled",
      runRevision: stopped.receipt.runRevision,
    });
    expect(typeof stopped.receipt.runRevision).toBe("number");
    expect(harness.counts.commit).toBeGreaterThan(beforeCommit);
    const record = await loadRun(harness, (running.runRef as { id: string }).id);
    expect(record.state).toBe("cancelled");
    expect(record.activeTurnId).toBeUndefined();
  });

  it("settled completed handle stop cancels the run", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-set-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-ctl-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const stopped = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "stop-settled-1",
      kind: "stop",
    }));
    expect(stopped.status).toBe("ok");
    if (stopped.status !== "ok") return;
    expect(stopped.receipt.state).toBe("cancelled");
    expect(stopped.receipt.previousState).toBe("running");
  });

  it("settled completed pause then resume", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-pr-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-pr-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const paused = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "pause-1",
      kind: "pause",
    }));
    expect(paused.status).toBe("ok");
    if (paused.status !== "ok") return;
    expect(paused.receipt.state).toBe("paused");
    const resumed = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "resume-1",
      kind: "resume",
    }));
    expect(resumed.status).toBe("ok");
    if (resumed.status !== "ok") return;
    expect(resumed.receipt.state).toBe("running");
    expect(resumed.receipt.previousState).toBe("paused");
  });

  it("prepared turn handle control is AGENT_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-prep-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-prep-1",
      outcome: "completed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const continued = await harness.cont.continue(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      turnIdempotencyKey: "continue-ctl-1",
      continuation: CONTINUATION,
      ceiling: CEILING,
      remainingBudget: BUDGET,
    }));
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok") return;
    const before = harness.counts.commit;
    expect(await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: continued.handle,
      idempotencyKey: "stop-prepared",
      kind: "stop",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("retry kind is AGENT_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-retry-1");
    const before = harness.counts.commit;
    expect(await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "retry-1",
      kind: "retry",
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("failed settled stop is no_change with clock=1 persist=0", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-fail-1");
    const settled = await harness.settle.settle(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "settle-fail-1",
      outcome: "failed",
    }));
    expect(settled.status).toBe("ok");
    if (settled.status !== "ok") return;
    const beforeCommit = harness.counts.commit;
    const beforeClock = harness.counts.clock;
    const stopped = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: settled.handle,
      idempotencyKey: "stop-failed",
      kind: "stop",
    }));
    expect(stopped).toEqual({
      status: "ok",
      receipt: { previousState: "failed", state: "failed", runRevision: (stopped as { receipt: { runRevision: number } }).receipt.runRevision },
    });
    expect(harness.counts.commit).toBe(beforeCommit);
    expect(harness.counts.clock).toBe(beforeClock + 1);
  });

  it("same stop key replay keeps state and runRevision", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-replay-1");
    const first = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-replay",
      kind: "stop",
    }));
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.receipt.previousState).toBe("running");
    expect(first.receipt.state).toBe("cancelled");
    const beforeCommit = harness.counts.commit;
    const beforeClock = harness.counts.clock;
    const replay = await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-replay",
      kind: "stop",
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.receipt.state).toBe(first.receipt.state);
    expect(replay.receipt.runRevision).toBe(first.receipt.runRevision);
    expect(replay.receipt.previousState).toBe("cancelled");
    expect(harness.counts.commit).toBe(beforeCommit);
    expect(harness.counts.clock).toBe(beforeClock);
  });

  it("extra key is AGENT_INPUT_INVALID", async () => {
    const harness = createHarness();
    const running = await activateAttached(harness, "ctl-extra-1");
    const before = harness.counts.commit;
    expect(await harness.control.control(Object.freeze({
      schemaVersion: 1,
      handle: running,
      idempotencyKey: "stop-extra",
      kind: "stop",
      zzz: true,
    }))).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(harness.counts.commit).toBe(before);
  });

  it("factory extra key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3AttachedAgentControlSourceV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
