import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createAdminError } from "../../../src/admin/core/domain/errors.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { canonicalizeAgentStartInput } from "../../../src/agent/core/domain/start-input.js";
import type { AgentResolutionReceiptV1, AgentResolveStartResultV1 } from "../../../src/agent/core/domain/resolution-receipt.js";
import { resolveStartInputV1 } from "../../../src/agent/adapters/resolve-start-input.js";

type Expected = Readonly<{
  status: "committed" | "rejected";
  executorKind?: "default" | "character";
  mode?: string;
  freezeCalls?: number;
  skillCount?: number;
  skillFreeze?: number;
  characterFreeze?: number;
  toolFreeze?: number;
  replay?: boolean;
  code?: string;
  reasonCode?: string;
  field?: string;
  forbidKeys?: readonly string[];
  secretAbsent?: boolean;
}>;

type CaseInput = Readonly<{
  variant: string;
  idempotencyKey: string;
  session?: string;
  skillUnavailable?: boolean;
  lookup?: string;
  freezeThrow?: string;
  aborted?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "resolve-start";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-001";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-07/start-resolution.v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const CHAR_REF = Object.freeze({ kind: "character" as const, id: "character.example", revision: 1 });
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const LAYER_EMPTY = Object.freeze({ schemaVersion: 1 as const });
const LAYER_CHAR = Object.freeze({ schemaVersion: 1 as const, ref: CHAR_REF });
const SECRET = "SECRET_PROMPT_BODY_TOKEN";
const CONTEXT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const UTF8 = new TextEncoder();

const REQUIRED_IDS = Object.freeze([
  "min-default",
  "replay-same",
  "conflict-different-prompt",
  "skill-freeze",
  "character-freeze",
  "empty-tool-skip",
  "session-stale",
  "unavailable-skill",
  "merge-escalate",
  "decode-invalid",
  "lookup-stale",
  "freeze-stale",
  "pre-abort",
  "no-snapshot-key",
  "prompt-not-in-error",
]);

function startCommand(input: CaseInput): Record<string, unknown> {
  const base: Record<string, unknown> = {
    schemaVersion: 1,
    sessionRef: SESSION_REF,
    idempotencyKey: input.idempotencyKey,
    prompt: { kind: "text", text: input.variant === "conflict-prompt" ? "other" : "ok" },
  };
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
  if (input.variant === "skills" || input.variant === "escalate-skill") {
    base.skillRefs = input.variant === "escalate-skill" ? [SKILL_B] : [SKILL_B, SKILL_A];
  }
  if (input.variant === "character") {
    base.characterRef = CHAR_REF;
  }
  return base;
}

function layersFor(input: CaseInput): Record<string, unknown> {
  if (input.variant === "escalate-skill") {
    return {
      runtime: { schemaVersion: 1, skillRefs: [SKILL_A] },
      host: LAYER_EMPTY,
    };
  }
  if (input.variant === "skills") {
    return {
      runtime: { schemaVersion: 1, skillRefs: [SKILL_A, SKILL_B] },
      host: LAYER_EMPTY,
    };
  }
  if (input.variant === "character") {
    return { runtime: LAYER_EMPTY, host: LAYER_EMPTY, character: LAYER_CHAR };
  }
  return { runtime: LAYER_EMPTY, host: LAYER_EMPTY };
}

function createPorts(input: CaseInput): { ports: object; calls: { capability: number } } {
  const calls = { capability: 0 };
  return {
    calls,
    ports: {
      capability: {
        async resolveAssembly(request: { requested: readonly string[] }) {
          calls.capability += 1;
          return {
            status: "ready",
            availability: request.requested.map((module) => ({
              module,
              state: input.skillUnavailable && module === "skill" ? "unavailable" : "assembled",
            })),
          };
        },
      },
      character: {
        async resolveSource(request: { characterRef: typeof CHAR_REF }) {
          return { status: "selected", ref: request.characterRef };
        },
      },
      policy: {
        async resolveSource(request: { permissionProfile: unknown }) {
          return { status: "selected", permissionProfile: request.permissionProfile };
        },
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

function createSnapshots(input: CaseInput) {
  return {
    async inspect(ref: { kind: string; id: string; revision: number }) {
      if (input.lookup === "stale") {
        return { status: "stale" as const };
      }
      const digest = sha256Digest(UTF8.encode(`${ref.kind}:${ref.id}:${ref.revision}`));
      return { status: "ok" as const, fingerprint: digest };
    },
  };
}

function createFreeze(input: CaseInput, counts: Record<string, number>) {
  const kinds = ["character", "skill", "tool", "mcp-server", "artifact", "context-source"] as const;
  const freezeByKind: Record<string, { freeze: (value: unknown) => Promise<unknown> }> = {};
  for (const kind of kinds) {
    freezeByKind[kind] = {
      async freeze() {
        counts[kind] = (counts[kind] ?? 0) + 1;
        if (input.freezeThrow) {
          throw createAdminError({ code: "REF_STALE" });
        }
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

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

function prefixedHash(prefix: string, bytes: Uint8Array, branded: true): `sha256:${string}`;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: false): string;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: boolean): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return branded ? sha256Digest(combined) : sha256Hex(combined);
}

function expectedFingerprint(command: object, executor: AgentResolutionReceiptV1["executor"], extras: {
  skillRefs?: AgentResolutionReceiptV1["skillRefs"];
  mode?: AgentResolutionReceiptV1["mode"];
}): `sha256:${string}` {
  const decoded = canonicalizeAgentStartInput(command, { schemaVersion: 1, owner: OWNER });
  if (decoded.status !== "valid") throw new Error("expected valid command");
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      sessionRef: SESSION_REF,
      state: "committed",
      executor,
      skillRefs: extras.skillRefs ?? [],
      toolRefs: [],
      mcpServerRefs: [],
      contextMountRefs: [],
      mode: extras.mode ?? "build",
      inputFingerprint: decoded.inputFingerprint,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected encode");
  return prefixedHash("prologue-agent-resolution-receipt-v1\0", encoded.bytes, true);
}

function expectedRowId(key: string): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      ownerNamespaceDigest: deriveOwnerNamespaceDigest(OWNER),
      sessionRef: { kind: SESSION_REF.kind, id: SESSION_REF.id, revision: SESSION_REF.revision },
      idempotencyKey: key,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected encode");
  return prefixedHash("prologue-agent-resolution-receipt-row-v1\0", encoded.bytes, false);
}

async function runCase(
  input: CaseInput,
  shared?: { store: ReturnType<typeof createAtomicStoreKernel> },
): Promise<{ result: AgentResolveStartResultV1; freeze: Record<string, number> }> {
  const store = shared?.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const freezeCounts: Record<string, number> = {};
  const ports = createPorts(input);
  const envelope: Record<string, unknown> = {
    schemaVersion: 1,
    startInput: startCommand(input),
    runtime: { schemaVersion: 1, owner: OWNER },
    ports: ports.ports,
    layers: layersFor(input),
    session: createSession(input.session),
    snapshots: createSnapshots(input),
    freezeByKind: createFreeze(input, freezeCounts),
    store: wrapStore(store),
    clock: clock(),
    capabilityContextDigest: CONTEXT_DIGEST,
  };
  if (input.aborted) {
    envelope.signal = AbortSignal.abort();
  }
  const result = await resolveStartInputV1(envelope);
  return { result, freeze: freezeCounts };
}

const sharedConflictStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });

describe("WO-ITEM-07-004 resolveStart", () => {
  it("fixture root and sorted ids", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect([...FIXTURE.cases.map((row) => row.id)].sort()).toEqual([...REQUIRED_IDS].sort());
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const shared = row.input.idempotencyKey === "start-res-a"
        ? { store: sharedConflictStore }
        : undefined;
      const { result, freeze } = await runCase(row.input, shared);
      const freezeTotal = Object.values(freeze).reduce((sum, value) => sum + value, 0);
      if (row.expected.freezeCalls === 0) {
        expect(freezeTotal).toBe(0);
      }
      if (row.expected.status === "rejected") {
        expect(result.status).toBe("rejected");
        if (result.status !== "rejected") return;
        expect(result.error.code).toBe(row.expected.code);
        if (row.expected.reasonCode) expect(result.error.safeContext.reasonCode).toBe(row.expected.reasonCode);
        if (row.expected.field) expect(result.error.safeContext.field).toBe(row.expected.field);
        if (row.expected.secretAbsent) {
          expect(JSON.stringify(result.error)).not.toContain(SECRET);
        }
        return;
      }
      expect(result.status).toBe("committed");
      if (result.status !== "committed") return;
      const receipt = result.receipt;
      expect(receipt.ref.kind).toBe("agent-resolution-receipt");
      expect(receipt.ref.revision).toBe(1);
      expect(receipt.ref.id).toBe(expectedRowId(row.input.idempotencyKey));
      expect(receipt.sessionRef).toEqual(SESSION_REF);
      expect(receipt.executor.kind).toBe(row.expected.executorKind ?? "default");
      expect(receipt.mode).toBe(row.expected.mode ?? "build");
      expect(receipt.toolRefs).toEqual([]);
      expect(receipt.mcpServerRefs).toEqual([]);
      expect(receipt.contextMountRefs).toEqual([]);
      if (row.expected.skillCount !== undefined) {
        expect(receipt.skillRefs).toHaveLength(row.expected.skillCount);
      } else {
        expect(receipt.skillRefs).toEqual([]);
      }
      const expectedSkills = row.expected.skillCount === 2 ? [SKILL_A, SKILL_B] : [];
      expect(receipt.skillRefs).toEqual(expectedSkills);
      expect(receipt.receiptFingerprint).toBe(expectedFingerprint(
        startCommand(row.input),
        row.expected.executorKind === "character"
          ? { kind: "character", ref: CHAR_REF }
          : { kind: "default" },
        { skillRefs: expectedSkills, mode: "build" },
      ));
      if (row.expected.skillFreeze !== undefined) expect(freeze.skill ?? 0).toBe(row.expected.skillFreeze);
      if (row.expected.characterFreeze !== undefined) expect(freeze.character ?? 0).toBe(row.expected.characterFreeze);
      if (row.expected.toolFreeze !== undefined) expect(freeze.tool ?? 0).toBe(row.expected.toolFreeze);
      if (row.expected.forbidKeys) {
        const keys = Object.keys(receipt);
        for (const key of row.expected.forbidKeys) {
          expect(keys).not.toContain(key);
        }
      }
    });
  }

  it("two-key-same-facts", async () => {
    const first = await runCase({ variant: "min", idempotencyKey: "key-one" });
    const second = await runCase({ variant: "min", idempotencyKey: "key-two" });
    expect(first.result.status).toBe("committed");
    expect(second.result.status).toBe("committed");
    if (first.result.status !== "committed" || second.result.status !== "committed") return;
    expect(first.result.receipt.executor).toEqual(second.result.receipt.executor);
    expect(first.result.receipt.skillRefs).toEqual(second.result.receipt.skillRefs);
    expect(first.result.receipt.ref.id).not.toBe(second.result.receipt.ref.id);
    expect(first.result.receipt.inputFingerprint).not.toBe(second.result.receipt.inputFingerprint);
    expect(first.result.receipt.receiptFingerprint).toBe(expectedFingerprint(
      startCommand({ variant: "min", idempotencyKey: "key-one" }),
      { kind: "default" },
      { skillRefs: [], mode: "build" },
    ));
  });

  it("two-pass-mixed-rev", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let inspects = 0;
    let freezeCalls = 0;
    const freezeByKind = {
      skill: {
        async freeze() {
          freezeCalls += 1;
          return {
            bundleRef: { kind: "frozen-resource-bundle", id: "bundle-skill", revision: 1 },
            receiptDigest: `sha256:${"22".repeat(32)}`,
          };
        },
      },
    };
    const snapshots = {
      async inspect(ref: { id: string }) {
        inspects += 1;
        const pass = inspects <= 2 ? "a" : "b";
        return {
          status: "ok" as const,
          fingerprint: sha256Digest(UTF8.encode(`${ref.id}:${pass}`)),
        };
      },
    };
    const ports = createPorts({ variant: "skills", idempotencyKey: "mix" });
    const result = await resolveStartInputV1({
      schemaVersion: 1,
      startInput: startCommand({ variant: "skills", idempotencyKey: "mix" }),
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: ports.ports,
      layers: layersFor({ variant: "skills", idempotencyKey: "mix" }),
      session: createSession("active"),
      snapshots,
      freezeByKind,
      store: wrapStore(store),
      clock: clock(),
      capabilityContextDigest: CONTEXT_DIGEST,
    });
    expect(result.status).toBe("rejected");
    if (result.status === "rejected") {
      expect(result.error.code).toBe("REF_STALE");
      expect(Reflect.ownKeys(result.error.safeContext)).toEqual([
        "field",
        "reasonCode",
        "capability",
        "refKind",
        "refId",
        "refRevision",
      ]);
      expect(result.error.safeContext).toStrictEqual({
        field: "/input",
        reasonCode: "ref_stale",
        capability: "skill",
        refKind: "skill",
        refId: "skill.a",
        refRevision: 1,
      });
    }
    expect(inspects).toBe(4);
    expect(freezeCalls).toBe(0);
  });

  it("replay-after-commit-loss", async () => {
    const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    let commits = 0;
    const store = {
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit(request: Parameters<typeof inner.commit>[0]) {
        commits += 1;
        const receipt = await inner.commit(request);
        if (commits === 1) {
          throw Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE" });
        }
        return receipt;
      },
    };
    const first = await resolveStartInputV1({
      schemaVersion: 1,
      startInput: startCommand({ variant: "min", idempotencyKey: "loss-key" }),
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: createPorts({ variant: "min", idempotencyKey: "loss-key" }).ports,
      layers: layersFor({ variant: "min", idempotencyKey: "loss-key" }),
      session: createSession("active"),
      snapshots: createSnapshots({ variant: "min", idempotencyKey: "loss-key" }),
      freezeByKind: createFreeze({ variant: "min", idempotencyKey: "loss-key" }, {}),
      store,
      clock: clock(),
      capabilityContextDigest: CONTEXT_DIGEST,
    }).catch((error: unknown) => error);
    expect(first).toEqual(expect.objectContaining({ code: "HOST_TRANSPORT_UNAVAILABLE" }));
    const second = await resolveStartInputV1({
      schemaVersion: 1,
      startInput: startCommand({ variant: "min", idempotencyKey: "loss-key" }),
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: createPorts({ variant: "min", idempotencyKey: "loss-key" }).ports,
      layers: layersFor({ variant: "min", idempotencyKey: "loss-key" }),
      session: createSession("active"),
      snapshots: createSnapshots({ variant: "min", idempotencyKey: "loss-key" }),
      freezeByKind: createFreeze({ variant: "min", idempotencyKey: "loss-key" }, {}),
      store,
      clock: clock(),
      capabilityContextDigest: CONTEXT_DIGEST,
    });
    expect(second.status).toBe("committed");
  });

  it("concurrent-min-default", async () => {
    const [left, right] = await Promise.all([
      runCase({ variant: "min", idempotencyKey: "conc-a" }),
      runCase({ variant: "min", idempotencyKey: "conc-b" }),
    ]);
    expect(left.result.status).toBe("committed");
    expect(right.result.status).toBe("committed");
    if (left.result.status === "committed" && right.result.status === "committed") {
      expect(left.result.receipt).not.toBe(right.result.receipt);
    }
  });

  it("hostile-getter-revoked-proxy", async () => {
    const getterHits: string[] = [];
    const startInput = new Proxy(startCommand({ variant: "min", idempotencyKey: "hostile" }), {
      get(target, key, receiver) {
        if (typeof key === "string") getterHits.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    const result = await resolveStartInputV1({
      schemaVersion: 1,
      startInput,
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: createPorts({ variant: "min", idempotencyKey: "hostile" }).ports,
      layers: layersFor({ variant: "min", idempotencyKey: "hostile" }),
      session: createSession("active"),
      snapshots: createSnapshots({ variant: "min", idempotencyKey: "hostile" }),
      freezeByKind: createFreeze({ variant: "min", idempotencyKey: "hostile" }, {}),
      store: wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH })),
      clock: clock(),
      capabilityContextDigest: CONTEXT_DIGEST,
    });
    expect(result.status === "rejected" || getterHits.length === 0).toBe(true);
    const revoked = Proxy.revocable({ schemaVersion: 1 }, {});
    revoked.revoke();
    await expect(resolveStartInputV1(revoked.proxy)).resolves.toMatchObject({ status: "rejected" });
  });
});
