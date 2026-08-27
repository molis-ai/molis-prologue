import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getPermissionCompositionSlotsV1 } from "../../../src/agent/core/application/get-permission-composition-slots.js";
import { resolveStartInputV1 } from "../../../src/agent/adapters/resolve-start-input.js";
import {
  digestPermissionCompositionSlotsV1,
  projectPermissionCompositionSlotsV1,
  validatePermissionCompositionSlotsV1,
} from "../../../src/agent/core/domain/permission-composition-slots.js";
import {
  AGENT_RESOLUTION_RECEIPT_CODEC,
  type AgentResolutionDurableRecordV1,
} from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { computeAtomicCommitFingerprint } from "../../../src/kernel/atomic-commit-fingerprint.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/permission-composition-slots.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const DOMAIN_SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/permission-composition-slots.ts", import.meta.url),
  "utf8",
);
const GET_SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/get-permission-composition-slots.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-character",
  "character-absent",
  "skill-empty",
  "parent-permission-snapshot",
  "extra-permission-snapshot-ref",
  "extra-execution-permission-snapshot-ref",
  "extra-current",
  "runtime-null",
  "validate-runtime-nonsingleton",
  "validate-character-ref-project-null",
]);
const SLOT_KEYS = Object.freeze([
  "schemaVersion",
  "compositionRef",
  "runtime",
  "character",
  "start",
  "parent",
  "skill",
]);
const INVALID = Object.freeze({ status: "error", code: "RESOLUTION_RECEIPT_INVALID" });
const LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const DIGEST = `sha256:${"ab".repeat(32)}` as const;

function legalRef(revision = 1) {
  return Object.freeze({
    kind: "agent-resolution-receipt" as const,
    id: "arr_1",
    revision,
  });
}

function legalLocator(revision = 1) {
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: legalRef(revision),
  });
}

function runtimeRef(id = "runtime-other", revision = 2) {
  return Object.freeze({
    kind: "runtime-permission-source" as const,
    id,
    revision,
  });
}

function characterRef() {
  return Object.freeze({
    kind: "character" as const,
    id: "character.example",
    revision: 1,
  });
}

function sevenKeys(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: legalRef(),
    runtime: runtimeRef(),
    character: null,
    start: null,
    parent: null,
    skill: null,
    ...overrides,
  });
}

function omitKey(key: string) {
  const value: Record<string, unknown> = {
    schemaVersion: 1,
    compositionRef: legalRef(),
    runtime: runtimeRef(),
    character: null,
    start: null,
    parent: null,
    skill: null,
  };
  delete value[key];
  return Object.freeze(value);
}

function expectedRuntimeId(): string {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({ schemaVersion: 1, selected: "runtime-default" }),
    limits: LIMITS,
  }));
  if (encoded.status !== "valid") throw new Error("oracle encoder failed");
  const tag = Buffer.from("prologue-runtime-permission-source-v1\0", "utf8");
  return createHash("sha256").update(Buffer.concat([tag, Buffer.from(encoded.bytes)])).digest("hex");
}

function expectedSlotsDigest(slots: unknown): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: slots,
    limits: LIMITS,
  }));
  if (encoded.status !== "valid") throw new Error("oracle encoder failed");
  const tag = Buffer.from("prologue-permission-composition-slots-v1\0", "utf8");
  return `sha256:${createHash("sha256").update(Buffer.concat([tag, Buffer.from(encoded.bytes)])).digest("hex")}`;
}

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: store.commit.bind(store),
  };
}

function clock(nowCalls?: { count: number }) {
  return {
    now() {
      if (nowCalls) nowCalls.count += 1;
      return Object.freeze({ wallTimeMs: 1000, monotonicMs: 1000, clockFingerprint: "clk" });
    },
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

function createSession() {
  return {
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
  };
}

function createSnapshots() {
  return {
    async inspect() {
      return { status: "ok" as const, fingerprint: DIGEST };
    },
  };
}

function createFreeze() {
  const kinds = ["character", "skill", "tool", "mcp-server", "artifact", "context-source"] as const;
  const freezeByKind: Record<string, { freeze: (value: unknown) => Promise<unknown> }> = {};
  for (const kind of kinds) {
    freezeByKind[kind] = {
      async freeze() {
        return {
          bundleRef: { kind: "frozen-resource-bundle", id: `bundle-${kind}`, revision: 1 },
          receiptDigest: `sha256:${"22".repeat(32)}`,
        };
      },
    };
  }
  return freezeByKind;
}

function startCommand(idempotencyKey: string) {
  return Object.freeze({
    schemaVersion: 1,
    sessionRef: SESSION_REF,
    idempotencyKey,
    prompt: Object.freeze({ kind: "text", text: "ok" }),
  });
}

function minReceipt(id: string, revision: number) {
  return Object.freeze({
    ref: Object.freeze({ kind: "agent-resolution-receipt" as const, id, revision }),
    sessionRef: SESSION_REF,
    state: "committed" as const,
    executor: Object.freeze({ kind: "default" as const }),
    skillRefs: Object.freeze([]),
    toolRefs: Object.freeze([]),
    mcpServerRefs: Object.freeze([]),
    contextMountRefs: Object.freeze([]),
    mode: "build" as const,
    inputFingerprint: DIGEST,
    receiptFingerprint: DIGEST,
    schemaVersion: 1 as const,
  });
}

async function commitRecord(
  store: ReturnType<typeof createAtomicStoreKernel>,
  id: string,
  value: unknown,
  idempotencyKey: string,
) {
  const commitInput = Object.freeze({
    owner: OWNER,
    kind: "agent-resolution-receipt",
    id,
    expectedRevision: 0,
    value: value as AgentResolutionDurableRecordV1,
    codec: AGENT_RESOLUTION_RECEIPT_CODEC,
  });
  await store.commit({
    ...commitInput,
    idempotencyKey,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  });
}

describe("WO-ITEM-07-010 permission composition slots", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const source of [DOMAIN_SOURCE, GET_SOURCE]) {
      expect(source).not.toContain("validateExactRef");
      expect(source).not.toContain("issue(");
      expect(source).not.toContain("attach");
      expect(source).not.toContain("revalidate");
      expect(source).not.toContain("policy/");
      expect(source).not.toContain("new Date");
      expect(source).not.toContain("character/");
      expect(source).not.toContain("model/domain");
      expect(source).not.toContain("host/");
      expect(source).not.toContain("composition/");
      expect(source).not.toContain("2_147_483_647");
      expect(source).not.toContain("https://");
      expect(source).not.toContain("fetch(");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "project-legal") {
      const projected = projectPermissionCompositionSlotsV1(legalLocator());
      expect(projected.status).toBe("ok");
      if (projected.status !== "ok") return;
      expect(Object.keys(projected.value)).toEqual([...SLOT_KEYS]);
      expect(projected.value.schemaVersion).toBe(1);
      expect(projected.value.compositionRef).toEqual(legalRef());
      expect(projected.value.runtime).toEqual({
        kind: "runtime-permission-source",
        id: expectedRuntimeId(),
        revision: 1,
      });
      expect(projected.value.character).toBeNull();
      expect(projected.value.start).toBeNull();
      expect(projected.value.parent).toBeNull();
      expect(projected.value.skill).toBeNull();
      expect(projected.value.skill).not.toEqual([]);
      const validated = validatePermissionCompositionSlotsV1(projected.value);
      expect(validated).toEqual(projected);
      const digest = digestPermissionCompositionSlotsV1(projected.value);
      expect(digest.status).toBe("ok");
      if (digest.status !== "ok") return;
      expect(digest.value).toBe(expectedSlotsDigest(projected.value));
      expect(Object.isFrozen(projected)).toBe(true);
      expect(Object.isFrozen(projected.value)).toBe(true);
      expect(Object.isFrozen(projected.value.runtime)).toBe(true);
      expect(row.expected.status).toBe("ok");
      return;
    }
    if (row.operation === "validate-missing-character") {
      expect(validatePermissionCompositionSlotsV1(omitKey("character"))).toEqual(INVALID);
      expect(row.expected).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-character-absent") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({ character: "absent" }))).toEqual(INVALID);
      expect(validatePermissionCompositionSlotsV1(sevenKeys({
        character: Object.freeze({ kind: "absent" }),
      }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-skill-empty") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({ skill: Object.freeze([]) }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-parent-permission-snapshot") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({
        parent: Object.freeze({
          kind: "permission-snapshot",
          id: "snap_1",
          revision: 1,
        }),
      }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-extra-permission-snapshot-ref") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({
        permissionSnapshotRef: legalRef(),
      }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-extra-execution-permission-snapshot-ref") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({
        executionPermissionSnapshotRef: legalRef(),
      }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-extra-current") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({ current: true }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-runtime-null") {
      expect(validatePermissionCompositionSlotsV1(sevenKeys({ runtime: null }))).toEqual(INVALID);
      return;
    }
    if (row.operation === "validate-runtime-nonsingleton") {
      const result = validatePermissionCompositionSlotsV1(sevenKeys({
        runtime: runtimeRef("runtime-fill", 3),
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.runtime).toEqual({
        kind: "runtime-permission-source",
        id: "runtime-fill",
        revision: 3,
      });
      expect(result.value.runtime.id).not.toBe(expectedRuntimeId());
      expect(row.expected.status).toBe("ok");
      return;
    }
    if (row.operation === "validate-character-ref-project-null") {
      const filled = validatePermissionCompositionSlotsV1(sevenKeys({
        character: characterRef(),
      }));
      expect(filled.status).toBe("ok");
      if (filled.status !== "ok") return;
      expect(filled.value.character).toEqual(characterRef());
      const projected = projectPermissionCompositionSlotsV1(legalLocator());
      expect(projected.status).toBe("ok");
      if (projected.status !== "ok") return;
      expect(projected.value.character).toBeNull();
      expect(projected.value.start).toBeNull();
      expect(projected.value.parent).toBeNull();
      expect(projected.value.skill).toBeNull();
      expect(row.expected.status).toBe("ok");
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("repeats the same Domain input field-for-field", () => {
    const first = projectPermissionCompositionSlotsV1(legalLocator());
    const second = projectPermissionCompositionSlotsV1(legalLocator());
    expect(first).toEqual(second);
    const digestFirst = digestPermissionCompositionSlotsV1(
      first.status === "ok" ? first.value : INVALID,
    );
    const digestSecond = digestPermissionCompositionSlotsV1(
      second.status === "ok" ? second.value : INVALID,
    );
    expect(digestFirst).toEqual(digestSecond);
  });

  it("get reads committed slots and fail-closes missing or mismatched revision", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const projected = projectPermissionCompositionSlotsV1(legalLocator());
    expect(projected.status).toBe("ok");
    if (projected.status !== "ok") return;
    const durable = Object.freeze({
      schemaVersion: 1 as const,
      receipt: minReceipt("arr_1", 1),
      bundles: Object.freeze({}),
      artifactRefs: Object.freeze([]),
      collaboratorCharacterRefs: Object.freeze([]),
      permissionComposition: projected.value,
    });
    await commitRecord(store, "arr_1", durable, "slots-commit-a");
    const got = await getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: legalRef(),
      owner: OWNER,
      store: wrapStore(store),
    }));
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value).toEqual(projected.value);
    expect(Object.keys(got.value)).toEqual([...SLOT_KEYS]);
    expect(Object.isFrozen(got.value)).toBe(true);

    const missingStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const missingDurable = {
      schemaVersion: 1 as const,
      receipt: minReceipt("arr_1", 1),
      bundles: Object.freeze({}),
      artifactRefs: Object.freeze([]),
      collaboratorCharacterRefs: Object.freeze([]),
    };
    await commitRecord(missingStore, "arr_1", missingDurable, "slots-commit-missing");
    const missing = await getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: legalRef(),
      owner: OWNER,
      store: wrapStore(missingStore),
    }));
    expect(missing).toEqual(INVALID);

    const mismatchStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const mismatchDurable = Object.freeze({
      schemaVersion: 1 as const,
      receipt: minReceipt("arr_1", 2),
      bundles: Object.freeze({}),
      artifactRefs: Object.freeze([]),
      collaboratorCharacterRefs: Object.freeze([]),
      permissionComposition: projected.value,
    });
    await commitRecord(mismatchStore, "arr_1", mismatchDurable, "slots-commit-rev");
    const mismatched = await getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: legalRef(1),
      owner: OWNER,
      store: wrapStore(mismatchStore),
    }));
    expect(mismatched).toEqual(INVALID);
  });

  it("store throw keeps Runtime owner", async () => {
    await expect(getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: legalRef(),
      owner: OWNER,
      store: Object.freeze({
        get() {
          throw Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE" });
        },
      }),
    }))).rejects.toEqual({ code: "HOST_TRANSPORT_UNAVAILABLE" });
  });

  it("resolveStart writes seven-key slots; replay does not recompute; public receipt stays clean", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const wrapped = wrapStore(store);
    const nowCalls = { count: 0 };
    let commits = 0;
    const countingStore = {
      get: wrapped.get,
      list: wrapped.list,
      async commit(request: Parameters<typeof wrapped.commit>[0]) {
        commits += 1;
        return wrapped.commit(request);
      },
    };
    const envelope = {
      schemaVersion: 1,
      startInput: startCommand("slots-start-key"),
      runtime: { schemaVersion: 1, owner: OWNER },
      ports: createPorts(),
      layers: { runtime: { schemaVersion: 1 }, host: { schemaVersion: 1 } },
      session: createSession(),
      snapshots: createSnapshots(),
      freezeByKind: createFreeze(),
      store: countingStore,
      clock: clock(nowCalls),
      capabilityContextDigest: DIGEST,
    };
    const first = await resolveStartInputV1(envelope);
    expect(first.status).toBe("committed");
    if (first.status !== "committed") return;
    expect(Object.keys(first.receipt)).not.toContain("permissionComposition");
    expect(Object.keys(first.receipt)).not.toContain("permissionSnapshotRef");
    expect(Object.keys(first.receipt)).not.toContain("executionPermissionSnapshotRef");
    expect(nowCalls.count).toBe(1);
    expect(commits).toBe(1);
    const got = await getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: first.receipt.ref,
      owner: OWNER,
      store: wrapped,
    }));
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(Object.keys(got.value)).toEqual([...SLOT_KEYS]);
    expect(got.value.compositionRef).toEqual(first.receipt.ref);
    expect(got.value.runtime.id).toBe(expectedRuntimeId());
    expect(got.value.character).toBeNull();
    expect(got.value.start).toBeNull();
    expect(got.value.parent).toBeNull();
    expect(got.value.skill).toBeNull();
    const second = await resolveStartInputV1(envelope);
    expect(second.status).toBe("committed");
    expect(nowCalls.count).toBe(1);
    expect(commits).toBe(1);
    const replayed = await getPermissionCompositionSlotsV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: first.receipt.ref,
      owner: OWNER,
      store: wrapped,
    }));
    expect(replayed).toEqual(got);
  });
});
