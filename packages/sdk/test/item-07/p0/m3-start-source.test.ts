import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { createM3StartSourceV1 } from "../../../src/agent/adapters/m3-start-source.js";
import { resolveStartInputV1 } from "../../../src/agent/adapters/resolve-start-input.js";

type Expected = Readonly<{
  status: "prepared" | "rejected" | "throw";
  executorKind?: "default";
  replay?: boolean;
  freezeCalls?: number;
  code?: string;
  reasonCode?: string;
  field?: string;
  secretAbsent?: boolean;
  resolverCalls?: number;
}>;

type CaseInput = Readonly<{
  variant: string;
  idempotencyKey: string;
  extraPrepare?: boolean;
  extraFactory?: boolean;
  replay?: boolean;
  session?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "m3-start-prepare" | "m3-start-factory";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-07/m3-start-bootstrap.v1.json", import.meta.url), "utf8"),
) as Fixture;
const ADAPTER_SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-start-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN_SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/m3-start.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const SECRET = "SECRET_PROMPT_BODY_TOKEN";
const CONTEXT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const UTF8 = new TextEncoder();
const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "extra-prepare-key",
  "extra-factory-key",
  "replay-same",
  "conflict-different-prompt",
  "session-stale",
  "decode-invalid",
  "prompt-not-in-error",
]);

function startCommand(input: CaseInput): Record<string, unknown> {
  if (input.variant === "missing-session") {
    return {
      schemaVersion: 1,
      idempotencyKey: input.idempotencyKey,
      prompt: { kind: "text", text: "ok" },
    };
  }
  if (input.variant === "secret-prompt-bad-executor") {
    return {
      schemaVersion: 1,
      sessionRef: SESSION_REF,
      idempotencyKey: input.idempotencyKey,
      prompt: { kind: "text", text: SECRET },
      characterRef: "bad",
    };
  }
  return {
    schemaVersion: 1,
    sessionRef: SESSION_REF,
    idempotencyKey: input.idempotencyKey,
    prompt: { kind: "text", text: input.variant === "conflict-prompt" ? "other" : "ok" },
  };
}

function createPorts() {
  return {
    capability: {
      async resolveAssembly(request: { requested: readonly string[] }) {
        return {
          status: "ready",
          availability: request.requested.map((module) => ({ module, state: "assembled" })),
        };
      },
    },
    character: {
      async resolveSource(request: { characterRef: unknown }) {
        return { status: "selected", ref: request.characterRef };
      },
    },
    policy: {
      async resolveSource(request: { permissionProfile: unknown }) {
        return { status: "selected", permissionProfile: request.permissionProfile };
      },
    },
  };
}

function createSession(mode: string | undefined) {
  return {
    async get() {
      if (mode === "throw-not-found") {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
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
  };
}

function createSnapshots() {
  return {
    async inspect(ref: { kind: string; id: string; revision: number }) {
      const digest = sha256Digest(UTF8.encode(`${ref.kind}:${ref.id}:${ref.revision}`));
      return { status: "ok" as const, fingerprint: digest };
    },
  };
}

function createFreeze(counts: Record<string, number>) {
  const kinds = ["character", "skill", "tool", "mcp-server", "artifact", "context-source"] as const;
  const freezeByKind: Record<string, { freeze: () => Promise<unknown> }> = {};
  for (const kind of kinds) {
    freezeByKind[kind] = {
      async freeze() {
        counts[kind] = (counts[kind] ?? 0) + 1;
        return {
          bundleRef: { kind: "frozen-resource-bundle", id: `bundle-${kind}`, revision: 1 },
          receiptDigest: `sha256:${"22".repeat(32)}`,
        };
      },
    };
  }
  return freezeByKind;
}

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: store.commit.bind(store),
  };
}

function clock() {
  return {
    now() {
      return Object.freeze({ wallTimeMs: 1000, monotonicMs: 1000, clockFingerprint: "clk" });
    },
  };
}

function factoryDeps(input: CaseInput, store: ReturnType<typeof createAtomicStoreKernel>, freezeCounts: Record<string, number>) {
  const deps: Record<string, unknown> = {
    schemaVersion: 1,
    runtime: { schemaVersion: 1, owner: OWNER },
    ports: createPorts(),
    layers: { runtime: { schemaVersion: 1 }, host: { schemaVersion: 1 } },
    session: createSession(input.session),
    snapshots: createSnapshots(),
    freezeByKind: createFreeze(freezeCounts),
    store: wrapStore(store),
    clock: clock(),
    capabilityContextDigest: CONTEXT_DIGEST,
  };
  if (input.extraFactory) deps.zzz = true;
  return deps;
}

function independentDigest(input: {
  receiptRef: { kind: string; id: string; revision: number };
  sessionRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
  receiptFingerprint: `sha256:${string}`;
}): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-start-bootstrap",
      receiptRef: {
        kind: input.receiptRef.kind,
        id: input.receiptRef.id,
        revision: input.receiptRef.revision,
      },
      sessionRef: {
        kind: input.sessionRef.kind,
        id: input.sessionRef.id,
        revision: input.sessionRef.revision,
      },
      idempotencyKey: input.idempotencyKey,
      receiptFingerprint: input.receiptFingerprint,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected encode");
  const prefix = UTF8.encode("prologue-m3-start-bootstrap-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}` as `sha256:${string}`;
}

describe("WO-ITEM-07-011 M3 Start bootstrap source", () => {
  it("fixture root and sorted ids", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-016");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("adapter source does not own Run create or composition", () => {
    expect(ADAPTER_SOURCE).not.toContain("startAgentRunV1");
    expect(ADAPTER_SOURCE).not.toContain("composition/");
    expect(ADAPTER_SOURCE).not.toContain("issue(");
    expect(ADAPTER_SOURCE).not.toContain("attach(");
    expect(ADAPTER_SOURCE).not.toContain("store.commit");
    expect(DOMAIN_SOURCE).toContain("prologue-m3-start-bootstrap-v1");
  });

  const conflictStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const freezeCounts: Record<string, number> = {};
      const store = row.id === "conflict-different-prompt" || row.input.idempotencyKey === "m3-start-e"
        ? conflictStore
        : createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
      if (row.id === "conflict-different-prompt") {
        const seed = createM3StartSourceV1(factoryDeps({ variant: "min", idempotencyKey: "m3-start-e" }, store, {}));
        const seeded = await seed.prepare({
          schemaVersion: 1,
          startInput: startCommand({ variant: "min", idempotencyKey: "m3-start-e" }),
        });
        expect(seeded.status).toBe("prepared");
      }
      if (row.expected.status === "throw") {
        let thrown: unknown;
        try {
          createM3StartSourceV1(factoryDeps(row.input, store, freezeCounts));
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toEqual(expect.objectContaining({
          name: "AgentResolutionError",
          code: row.expected.code,
        }));
        expect(thrown instanceof Error).toBe(false);
        if (thrown && typeof thrown === "object" && "safeContext" in thrown) {
          const context = (thrown as { safeContext: { reasonCode: string; field: string } }).safeContext;
          expect(context.reasonCode).toBe(row.expected.reasonCode);
          expect(context.field).toBe(row.expected.field);
        }
        expect(Object.values(freezeCounts).reduce((sum, value) => sum + value, 0)).toBe(0);
        return;
      }
      const source = createM3StartSourceV1(factoryDeps(row.input, store, freezeCounts));
      if (row.input.replay) {
        const first = await source.prepare({
          schemaVersion: 1,
          startInput: startCommand(row.input),
        });
        expect(first.status).toBe("prepared");
        const afterFirst = Object.values(freezeCounts).reduce((sum, value) => sum + value, 0);
        const second = await source.prepare({
          schemaVersion: 1,
          startInput: startCommand(row.input),
        });
        expect(second.status).toBe("prepared");
        if (first.status !== "prepared" || second.status !== "prepared") return;
        expect(second.bootstrap.receipt.ref).toEqual(first.bootstrap.receipt.ref);
        expect(second.bootstrap.bootstrapDigest).toBe(first.bootstrap.bootstrapDigest);
        expect(Object.values(freezeCounts).reduce((sum, value) => sum + value, 0)).toBe(afterFirst);
        return;
      }
      const prepareInput: Record<string, unknown> = {
        schemaVersion: 1,
        startInput: startCommand(row.input),
      };
      if (row.input.extraPrepare) prepareInput.zzz = true;
      const result = await source.prepare(prepareInput);
      if (row.expected.status === "rejected") {
        expect(result.status).toBe("rejected");
        if (result.status !== "rejected") return;
        expect(result.error.code).toBe(row.expected.code);
        if (row.expected.reasonCode) expect(result.error.safeContext.reasonCode).toBe(row.expected.reasonCode);
        if (row.expected.field) expect(result.error.safeContext.field).toBe(row.expected.field);
        expect("bootstrap" in result).toBe(false);
        if (row.expected.secretAbsent) {
          expect(JSON.stringify(result.error)).not.toContain(SECRET);
        }
        return;
      }
      expect(result.status).toBe("prepared");
      if (result.status !== "prepared") return;
      const bootstrap = result.bootstrap;
      expect(Object.keys(bootstrap).sort()).toEqual([
        "bootstrapDigest",
        "compositionRef",
        "idempotencyKey",
        "kind",
        "receipt",
        "receiptFingerprint",
        "schemaVersion",
        "sessionRef",
      ]);
      expect(bootstrap.kind).toBe("m3-start-bootstrap");
      expect(bootstrap.compositionRef).toEqual(bootstrap.receipt.ref);
      expect(bootstrap.sessionRef).toEqual(bootstrap.receipt.sessionRef);
      expect(bootstrap.idempotencyKey).toBe(row.input.idempotencyKey);
      expect(bootstrap.receiptFingerprint).toBe(bootstrap.receipt.receiptFingerprint);
      expect(bootstrap.bootstrapDigest).toBe(independentDigest({
        receiptRef: bootstrap.receipt.ref,
        sessionRef: bootstrap.receipt.sessionRef,
        idempotencyKey: bootstrap.idempotencyKey,
        receiptFingerprint: bootstrap.receiptFingerprint,
      }));
      expect(JSON.stringify(bootstrap)).not.toContain(SECRET);
      expect(bootstrap.receipt.executor.kind).toBe(row.expected.executorKind ?? "default");
    });
  }

  it("delegates to shipped resolveStartInputV1", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const freezeCounts: Record<string, number> = {};
    const input = { variant: "min", idempotencyKey: "m3-start-direct" };
    const source = createM3StartSourceV1(factoryDeps(input, store, freezeCounts));
    const prepared = await source.prepare({ schemaVersion: 1, startInput: startCommand(input) });
    const direct = await resolveStartInputV1({
      schemaVersion: 1,
      startInput: startCommand(input),
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: createPorts(),
      layers: { runtime: { schemaVersion: 1 }, host: { schemaVersion: 1 } },
      session: createSession(undefined),
      snapshots: createSnapshots(),
      freezeByKind: createFreeze({}),
      store: wrapStore(store),
      clock: clock(),
      capabilityContextDigest: CONTEXT_DIGEST,
    });
    expect(prepared.status).toBe("prepared");
    expect(direct.status).toBe("committed");
    if (prepared.status !== "prepared" || direct.status !== "committed") return;
    expect(prepared.bootstrap.receipt.ref).toEqual(direct.receipt.ref);
  });
});
