import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistCharacterBindingWriteV1 } from "../../../src/character/core/application/persist-bindings.js";
import { persistCharacterWriteV1 } from "../../../src/character/core/application/persist-character.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  intentRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  create: Record<string, unknown>;
  bindKey: string;
  extra?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-character-bindings";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/persist-bindings.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/application/persist-bindings.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["bindings-persist", "extra-key"] as const);
const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;
const SKILL_REF = Object.freeze({ kind: "skill" as const, id: "sk.1", revision: 1 });
const TARGET = Object.freeze({
  ref: SKILL_REF,
  availability: "available" as const,
  fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
});

function wrapStore(
  store: ReturnType<typeof createAtomicStoreKernel>,
  counts: { commit: number },
) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    async commit(request: Parameters<typeof store.commit>[0]) {
      counts.commit += 1;
      return store.commit(request);
    },
  };
}

describe("WO-ITEM-18-003-G persistCharacterBindingWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: row.input.create,
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const payload: Record<string, unknown> = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "replaceBindings",
      replaceBindings: {
        characterRef: created.value.characterRef,
        expectedRevision: created.value.persistIntent.revision,
        idempotencyKey: row.input.bindKey,
        bindings: {
          skillRefs: [SKILL_REF],
          toolRefs: [],
          mcpServerRefs: [],
        },
      },
      resolvedTargets: [TARGET],
    };
    if (row.input.extra === true) payload.ownerFingerprint = "x";
    const result = await persistCharacterBindingWriteV1(payload);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      if (row.expected.commitCalls !== undefined) {
        expect(counts.commit).toBe(row.expected.commitCalls);
      }
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.storeRevision).toBe(row.expected.storeRevision);
    expect(result.value.persistIntent.revision).toBe(row.expected.intentRevision);
    expect(result.value.persistIntent.command).toBe("replaceBindings");
    expect(result.value.characterRef.revision).toBe(row.expected.intentRevision);
  });

  it("missing target writes zero", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:pb:m",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const commitsAfterCreate = counts.commit;
    const result = await persistCharacterBindingWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "replaceBindings",
      replaceBindings: {
        characterRef: created.value.characterRef,
        expectedRevision: created.value.persistIntent.revision,
        idempotencyKey: "char:pb:mm",
        bindings: {
          skillRefs: [SKILL_REF],
          toolRefs: [],
          mcpServerRefs: [],
        },
      },
      resolvedTargets: [
        {
          ref: SKILL_REF,
          availability: "missing",
          fingerprint: TARGET.fingerprint,
        },
      ],
    });
    expect(result).toEqual({ status: "error", code: "CHARACTER_BINDING_NOT_FOUND" });
    expect(counts.commit).toBe(commitsAfterCreate);
  });

  it("replay writes zero", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const created = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "create",
      create: {
        name: "Guide",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:pb:r",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const first = {
      store: wrapped,
      runtimeOwner: OWNER,
      command: "replaceBindings" as const,
      replaceBindings: {
        characterRef: created.value.characterRef,
        expectedRevision: created.value.persistIntent.revision,
        idempotencyKey: "char:pb:rr",
        bindings: {
          skillRefs: [SKILL_REF],
          toolRefs: [],
          mcpServerRefs: [],
        },
      },
      resolvedTargets: [TARGET],
    };
    const bound = await persistCharacterBindingWriteV1(first);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const commitsAfterBind = counts.commit;
    const replay = await persistCharacterBindingWriteV1({
      ...first,
      replaceBindings: {
        ...first.replaceBindings,
        expectedRevision: bound.value.persistIntent.revision,
      },
    });
    expect(replay.status).toBe("ok");
    if (replay.status !== "ok") return;
    expect(counts.commit).toBe(commitsAfterBind);
    expect(replay.value.persistIntent).toEqual(bound.value.persistIntent);
  });

  it("source stays in character/application and kernel", () => {
    expect(SOURCE).toContain("persistCharacterBindingWriteV1");
    expect(SOURCE).toContain("intersectAndPrepareCharacterBindingWriteV1");
    expect(SOURCE).toContain("CHARACTER_ENTRY_STORE_CODEC");
    expect(SOURCE).not.toContain("persistCharacterWriteV1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("skill/");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
  });
});
