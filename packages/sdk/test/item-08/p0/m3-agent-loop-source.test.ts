import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AgentLoopSourceV1 } from "../../../src/agent/adapters/m3-agent-loop-source.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/m3-agent-loop-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-08-033"; cases: readonly { id: string }[] };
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
const CLOCK_SEED = `sha256:${"11".repeat(32)}` as const;
const INPUT_FP = `sha256:${"ab".repeat(32)}` as const;
const RECEIPT_FP = `sha256:${"cd".repeat(32)}` as const;
const BOOTSTRAP_DIGEST = `sha256:${"11".repeat(32)}` as const;
const TOOL_DIGEST = `sha256:${"22".repeat(32)}` as const;

const RECEIPT = Object.freeze({
  ref: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.example", revision: 1 }),
  sessionRef: SESSION_REF,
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
});

const BOOTSTRAP = Object.freeze({
  schemaVersion: 1,
  kind: "m3-start-bootstrap",
  receipt: RECEIPT,
  sessionRef: SESSION_REF,
  idempotencyKey: "loop-1",
  compositionRef: Object.freeze({ kind: "agent-resolution-receipt" as const, id: "receipt.example", revision: 1 }),
  receiptFingerprint: RECEIPT_FP,
  bootstrapDigest: BOOTSTRAP_DIGEST,
});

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

function expectedDigest(input: {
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
  const prefix = new TextEncoder().encode("prologue-m3-agent-loop-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>, counts: { commit: number }) {
  return {
    get: store.get.bind(store),
    list: store.list.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

function createDeps(counts: { commit: number; prepare: number }) {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const inner = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1000,
    monotonicMs: 1000,
  });
  return {
    store: wrapStore(store, counts),
    clock: {
      now() {
        return inner.now();
      },
    },
    runtime: { schemaVersion: 1, owner: OWNER },
    session: {
      async get() {
        return Object.freeze({
          ref: SESSION_REF,
          state: "active",
          persistence: "ephemeral",
          tags: Object.freeze([]),
          favorite: false,
          metadataFingerprint: `sha256:${"22".repeat(32)}`,
          createdAtMs: 1,
          updatedAtMs: 1,
        });
      },
    },
    operations: {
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
    },
  };
}

describe("WO-ITEM-08-016 M3 production Agent loop source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-033");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-start",
      "start-replay",
      "start-extra-key",
      "bootstrap-kind-mismatch",
      "tool-call-state-mismatch",
      "factory-extra-key",
      "inner-throw",
    ]);
    for (const text of [SOURCE, DOMAIN]) {
      expect(text).not.toContain("composition/");
      expect(text).not.toContain("host/");
      expect(text).not.toContain("scriptedAgentTurn");
      expect(text).not.toContain("activateAgentTurnV1");
    }
    expect(SOURCE).toContain("Reflect.apply");
    expect(SOURCE).toContain("startAgentRunV1");
  });

  it("legal-start and independent digest", async () => {
    const counts = { commit: 0, prepare: 0 };
    const deps = createDeps(counts);
    const source = createM3AgentLoopSourceV1({ schemaVersion: 1, ...deps });
    const result = await source.start({
      schemaVersion: 1,
      bootstrap: BOOTSTRAP,
      toolCallHandle: TOOL_CALL,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "handleDigest",
      "kind",
      "operationRef",
      "runRef",
      "schemaVersion",
      "sessionRef",
      "state",
      "toolCallRef",
    ]);
    expect(result.handle.kind).toBe("m3-agent-loop");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.toolCallRef).toEqual(TOOL_CALL.callRef);
    expect(result.handle.sessionRef).toEqual(SESSION_REF);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      runRef: result.handle.runRef,
      sessionRef: SESSION_REF,
      operationRef: result.handle.operationRef,
      toolCallRef: TOOL_CALL.callRef,
      bootstrapDigest: BOOTSTRAP_DIGEST,
      toolCallHandleDigest: TOOL_DIGEST,
      idempotencyKey: "loop-1",
    }));
  });

  it("start-replay extra commit is 0", async () => {
    const counts = { commit: 0, prepare: 0 };
    const deps = createDeps(counts);
    const source = createM3AgentLoopSourceV1({ schemaVersion: 1, ...deps });
    const input = { schemaVersion: 1, bootstrap: BOOTSTRAP, toolCallHandle: TOOL_CALL };
    const first = await source.start(input);
    const commits = counts.commit;
    const second = await source.start(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(second.handle.runRef).toEqual(first.handle.runRef);
    expect(counts.commit).toBe(commits);
  });

  it("negatives persist 0", async () => {
    const counts = { commit: 0, prepare: 0 };
    const deps = createDeps(counts);
    const source = createM3AgentLoopSourceV1({ schemaVersion: 1, ...deps });
    const base = { schemaVersion: 1, bootstrap: BOOTSTRAP, toolCallHandle: TOOL_CALL };
    const before = counts.commit;
    expect(await source.start({ ...base, zzz: true })).toEqual({
      status: "error",
      code: "AGENT_INPUT_INVALID",
    });
    expect(await source.start({ ...base, bootstrap: { ...BOOTSTRAP, kind: "other" } })).toEqual({
      status: "error",
      code: "AGENT_INPUT_INVALID",
    });
    expect(await source.start({
      ...base,
      toolCallHandle: { ...TOOL_CALL, state: "authorized" },
    })).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("factory-extra-key", () => {
    const counts = { commit: 0, prepare: 0 };
    const deps = createDeps(counts);
    try {
      createM3AgentLoopSourceV1({ schemaVersion: 1, ...deps, zzz: true });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });

  it("inner-throw maps to AGENT_INPUT_INVALID", async () => {
    const counts = { commit: 0, prepare: 0 };
    const deps = createDeps(counts);
    const source = createM3AgentLoopSourceV1({
      schemaVersion: 1,
      ...deps,
      operations: {
        async prepare() {
          throw new Error("runtime");
        },
      },
    });
    expect(await source.start({
      schemaVersion: 1,
      bootstrap: BOOTSTRAP,
      toolCallHandle: TOOL_CALL,
    })).toEqual({ status: "error", code: "AGENT_INPUT_INVALID" });
  });
});
