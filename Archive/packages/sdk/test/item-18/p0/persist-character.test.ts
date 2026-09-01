import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistCharacterWriteV1 } from "../../../src/character/core/application/persist-character.js";
import { intersectAndPrepareCharacterWriteV1 } from "../../../src/character/core/domain/owner-cas.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  storeRevision?: number;
  intentRevision?: number;
  commitCalls?: number;
  code?: string;
}>;

type CaseInput = Readonly<{
  command: "create" | "update";
  create?: Record<string, unknown>;
  extra?: boolean;
  replay?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "persist-character";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/persist-character.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/application/persist-character.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "create-persist",
  "create-replay",
  "extra-key",
]);

const OWNER = Object.freeze({ appId: "app.1", ownerSubjectId: "user.1" });
const STORE_EPOCH = `sha256:${"ab".repeat(32)}` as const;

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

function persistInput(
  store: unknown,
  row: CaseInput,
): Record<string, unknown> {
  const envelope: Record<string, unknown> = {
    store,
    runtimeOwner: OWNER,
    command: row.command,
  };
  if (row.create) envelope.create = row.create;
  if (row.extra === true) envelope.ownerFingerprint = "x";
  return envelope;
}

describe("WO-ITEM-18-003-A persistCharacterWriteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("persist-character");
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const counts = { commit: 0 };
    const wrapped = wrapStore(store, counts);
    const first = persistInput(wrapped, row.input);
    const firstResult = await persistCharacterWriteV1(first);
    const result = row.input.replay === true
      ? await persistCharacterWriteV1(first)
      : firstResult;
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
    expect(result.value.characterRef.kind).toBe("character");
    expect(result.value.characterRef.revision).toBe(row.expected.intentRevision);
    if (row.expected.commitCalls !== undefined) {
      expect(counts.commit).toBe(row.expected.commitCalls);
    }
  });

  it("update after create increments store revision", async () => {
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
        idempotencyKey: "char:p:upd",
      },
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const updated = await persistCharacterWriteV1({
      store: wrapped,
      runtimeOwner: OWNER,
      command: "update",
      update: {
        characterRef: created.value.characterRef,
        expectedRevision: 1,
        name: "Guide",
        role: "helper",
        skillRefs: [],
        toolRefs: [],
        mcpServerRefs: [],
        idempotencyKey: "char:p:upd2",
      },
    });
    expect(updated.status).toBe("ok");
    if (updated.status !== "ok") return;
    expect(updated.value.storeRevision).toBe(2);
    expect(updated.value.persistIntent.revision).toBe(2);
    expect(updated.value.persistIntent.command).toBe("update");
    expect(counts.commit).toBe(2);
    expect(
      intersectAndPrepareCharacterWriteV1({
        runtimeOwner: OWNER,
        command: "create",
        create: {
          name: "Guide",
          skillRefs: [],
          toolRefs: [],
          mcpServerRefs: [],
          idempotencyKey: "char:p:upd",
        },
      }).status,
    ).toBe("accepted");
  });

  it("source stays in character/application and kernel", () => {
    expect(SOURCE).toContain("persistCharacterWriteV1");
    expect(SOURCE).toContain("intersectAndPrepareCharacterWriteV1");
    expect(SOURCE).toContain("computeAtomicCommitFingerprint");
    expect(SOURCE).toContain("character-entry-v1");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("storage/");
    expect(SOURCE).not.toContain("memory/");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("session/");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("policy/");
  });
});
