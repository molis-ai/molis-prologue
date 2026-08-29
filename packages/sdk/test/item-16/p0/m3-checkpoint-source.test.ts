import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3CheckpointSourceV1 } from "../../../src/checkpoint/core/application/m3-checkpoint-source.js";
import { M3_CHECKPOINT_HASH_LIMITS_V1 } from "../../../src/checkpoint/core/domain/m3-checkpoint.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/m3-checkpoint-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-16-039"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/application/m3-checkpoint-source.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const CREATE = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root.1", revision: 1 }),
  reason: "before_mutation" as const,
  expectedSessionRevision: 1,
  idempotencyKey: "ckpt.m3",
});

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

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>, counts: { commit: number }) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

describe("WO-ITEM-16-013 M3 checkpoint source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-039");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-before-mutation",
      "prepare-replay",
      "manual-reason",
      "prepare-extra-key",
      "inspect-capturing",
      "inspect-absent",
      "factory-extra-key",
    ]);
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("capture_from_path");
    expect(SOURCE).not.toContain("finish-capture");
  });

  it("legal-before-mutation", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3CheckpointSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const result = await source.prepare({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    });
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
    expect(counts.commit).toBe(1);
  });

  it("prepare-replay", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3CheckpointSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const input = { schemaVersion: 1, create: CREATE, checkpointId: "cp.m3" };
    const first = await source.prepare(input);
    const second = await source.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(counts.commit).toBe(1);
  });

  it("manual-reason and extra-key persist=0", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3CheckpointSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const manual = await source.prepare({
      schemaVersion: 1,
      create: { ...CREATE, reason: "manual" },
      checkpointId: "cp.manual",
    });
    expect(manual).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
    const extra = await source.prepare({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.extra",
      zzz: true,
    });
    expect(extra).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
    expect(counts.commit).toBe(0);
  });

  it("inspect-capturing and inspect-absent", async () => {
    const counts = { commit: 0 };
    const store = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), counts);
    const source = createM3CheckpointSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    const prepared = await source.prepare({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    });
    expect(prepared.status).toBe("ok");
    const commits = counts.commit;
    if (prepared.status !== "ok") return;
    const hit = await source.inspect({
      schemaVersion: 1,
      checkpointRef: prepared.handle.checkpointRef,
    });
    expect(hit.status).toBe("ok");
    if (hit.status === "ok") expect(hit.value.record.state).toBe("capturing");
    expect(counts.commit).toBe(commits);
    const missing = await source.inspect({
      schemaVersion: 1,
      checkpointRef: Object.freeze({ kind: "checkpoint", id: "cp.missing", revision: 1 }),
    });
    expect(missing).toEqual({ status: "error", code: "CHECKPOINT_NOT_FOUND" });
  });

  it("factory-extra-key", () => {
    try {
      createM3CheckpointSourceV1({
        schemaVersion: 1,
        store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }), { commit: 0 }),
        runtimeOwner: OWNER,
        zzz: true,
      });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });

  it("post-factory store replacement is a no-op", async () => {
    const counts = { commit: 0 };
    const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const store = wrapStore(kernel, counts) as {
      get: typeof kernel.get;
      commit: typeof kernel.commit;
      list: typeof kernel.list;
    };
    const source = createM3CheckpointSourceV1({ schemaVersion: 1, store, runtimeOwner: OWNER });
    store.commit = async () => {
      throw new Error("replaced");
    };
    const result = await source.prepare({
      schemaVersion: 1,
      create: CREATE,
      checkpointId: "cp.m3",
    });
    expect(result.status).toBe("ok");
    expect(counts.commit).toBe(1);
  });
});
