import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AgentLoopSourceV1 } from "../../../src/agent/adapters/m3-agent-loop-source.js";
import { createM3StartSourceV1 } from "../../../src/agent/adapters/m3-start-source.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/m3-agent-run-key.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-034"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-agent-loop-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN = readFileSync(
  new URL("../../../src/agent/core/domain/m3-agent-loop.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CONTEXT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const RAW_KEY = "run-key-1";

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

function independentRunKey(input: { idempotencyKey: string; bootstrapDigest: `sha256:${string}` }): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-run-idempotency",
      idempotencyKey: input.idempotencyKey,
      bootstrapDigest: input.bootstrapDigest,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-run-idempotency-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function independentHandleDigest(input: {
  runRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  toolCallRef: { kind: string; id: string; revision: number };
  bootstrapDigest: string;
  toolCallHandleDigest: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-loop",
      runRef: input.runRef,
      sessionRef: input.sessionRef,
      operationRef: input.operationRef,
      toolCallRef: input.toolCallRef,
      bootstrapDigest: input.bootstrapDigest,
      toolCallHandleDigest: input.toolCallHandleDigest,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = UTF8.encode("prologue-m3-agent-loop-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number; runKeys: string[] },
) {
  return {
    get: store.get.bind(store),
    list: store.list.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      if (request.kind === "agent-run" && typeof request.idempotencyKey === "string") {
        counts.runKeys.push(request.idempotencyKey);
      }
      return store.commit(request);
    },
  };
}

function createHarness() {
  const counts = { commit: 0, prepare: 0, runKeys: [] as string[] };
  const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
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
  const loop = createM3AgentLoopSourceV1(Object.freeze({
    schemaVersion: 1,
    store,
    clock,
    runtime,
    session,
    operations: Object.freeze({
      async prepare(input: { operationId: string; inputFingerprint: `sha256:${string}` }) {
        counts.prepare += 1;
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
    }),
  }));
  return { counts, startSource, loop };
}

describe("WO-ITEM-08-017 M3 Agent run-key namespace", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-034");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "prepare-then-start",
      "run-key-oracle",
      "handle-digest-original-key",
      "same-bootstrap-replay",
      "source-scan",
    ]);
    for (const text of [SOURCE, DOMAIN]) {
      expect(text).not.toContain("composition/");
      expect(text).not.toContain("host/");
      expect(text).not.toContain("scriptedAgentTurn");
      expect(text).not.toContain("activateAgentTurnV1");
    }
    expect(SOURCE).toContain("computeM3AgentRunIdempotencyKeyV1");
    expect(DOMAIN).toContain("prologue-m3-agent-run-idempotency-v1");
  });

  it("prepare then same-key start is ok", async () => {
    const { counts, startSource, loop } = createHarness();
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
    if (prepared.status !== "prepared") return;
    const commitsAfterPrepare = counts.commit;
    const started = await loop.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
    }));
    expect(started.status).toBe("ok");
    if (started.status !== "ok") return;
    expect(started.handle.kind).toBe("m3-agent-loop");
    expect(started.handle.state).toBe("prepared");
    expect(counts.commit).toBeGreaterThan(commitsAfterPrepare);
    const bootstrapDigest = prepared.bootstrap.bootstrapDigest;
    const expectedRunKey = independentRunKey({
      idempotencyKey: RAW_KEY,
      bootstrapDigest,
    });
    expect(expectedRunKey).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(counts.runKeys).toEqual([expectedRunKey]);
    expect(expectedRunKey).not.toBe(RAW_KEY);
    expect(started.handle.handleDigest).toBe(independentHandleDigest({
      runRef: started.handle.runRef,
      sessionRef: SESSION_REF,
      operationRef: started.handle.operationRef,
      toolCallRef: TOOL_CALL.callRef,
      bootstrapDigest,
      toolCallHandleDigest: TOOL_DIGEST,
      idempotencyKey: RAW_KEY,
    }));
    const commitsAfterStart = counts.commit;
    const replay = await loop.start(Object.freeze({
      schemaVersion: 1,
      bootstrap: prepared.bootstrap,
      toolCallHandle: TOOL_CALL,
    }));
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(replay.handle.handleDigest).toBe(started.handle.handleDigest);
    expect(replay.handle.runRef).toEqual(started.handle.runRef);
    expect(counts.commit).toBe(commitsAfterStart);
    expect(counts.runKeys).toEqual([expectedRunKey]);
  });
});
