import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createEffectCurrentLineagePortV1,
  type EffectCurrentLineageSnapshotV1,
} from "../../../src/agent/core/index.js";
import type { EffectRecordV1 } from "../../../src/agent/core/domain/effect.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectRecordStoreEnvelopeV1,
} from "../../../src/agent/core/application/persist-effect.js";
import {
  deriveOwnerNamespaceDigest,
  type OwnerScope,
} from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import type {
  StoreGet,
  StoredEnvelope,
} from "../../../src/kernel/store.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../../src/storage/atomic-store.js";

type StateRow = Readonly<{
  readonly id: string;
  readonly record: EffectRecordV1;
  readonly expected: EffectCurrentLineageSnapshotV1;
}>;

type MissingPolicyRow = Readonly<{
  readonly id: string;
  readonly record: Record<string, unknown>;
}>;

type Fixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-10-044";
  readonly contractVersion: 1;
  readonly stateRows: readonly StateRow[];
  readonly missingPolicyRows: readonly MissingPolicyRow[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-10/effect-current-lineage.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;

const REQUIRED_STATE_IDS = Object.freeze([
  "prepared-no-lineage",
  "awaiting-approval-policy-lineage",
  "authorized-policy-lineage",
  "dispatching-policy-fence-lineage",
  "succeeded-policy-fence-terminal-lineage",
  "failed-policy-fence-terminal-lineage",
  "reconciliation-required-policy-fence-lineage",
  "cancelled-no-fence-terminal",
  "denied-no-fence-terminal",
] as const);
const REQUIRED_MISSING_POLICY_IDS = Object.freeze([
  "awaiting-approval-missing-policy",
  "authorized-missing-policy",
  "dispatching-missing-policy",
  "succeeded-missing-policy",
  "failed-missing-policy",
  "reconciliation-required-missing-policy",
] as const);
const OWNER = Object.freeze({
  appId: "app.example",
  ownerSubjectId: "owner.example",
});
const FOREIGN_OWNER = Object.freeze({
  appId: "app.foreign",
  ownerSubjectId: "owner.foreign",
});
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;
const ORIGINAL_REF = Object.freeze({
  kind: "effect" as const,
  id: "effect-lineage",
  revision: 1,
});
const INSPECTION = Object.freeze({
  schemaVersion: 1 as const,
  originalPreparedEffectRef: ORIGINAL_REF,
});

function makeStoreEnvelope(
  record: unknown,
  owner: OwnerScope = OWNER,
  effectId = ORIGINAL_REF.id,
): EffectRecordStoreEnvelopeV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    owner,
    effectId,
    record: record as EffectRecordV1,
    lastCommand: Object.freeze({ idempotencyKey: "lineage-seed" }),
  });
}

function makeStoredEnvelope(
  value: unknown,
  input: Readonly<{
    readonly ownerDigest?: `sha256:${string}`;
    readonly id?: string;
    readonly storeRevision?: number;
    readonly valueDigest?: `sha256:${string}`;
  }> = Object.freeze({}),
): StoredEnvelope<EffectRecordStoreEnvelopeV1> {
  let valueDigest: `sha256:${string}`;
  try {
    valueDigest = sha256Digest(EFFECT_RECORD_STORE_CODEC.encode(
      value as Readonly<EffectRecordStoreEnvelopeV1>,
    ));
  } catch {
    valueDigest = sha256Digest(new Uint8Array());
  }
  return Object.freeze({
    ref: Object.freeze({
      kind: EFFECT_RECORD_KIND,
      id: input.id ?? ORIGINAL_REF.id,
      revision: input.storeRevision ?? 1,
    }),
    ownerDigest: input.ownerDigest ?? deriveOwnerNamespaceDigest(OWNER),
    codecVersion: EFFECT_RECORD_STORE_CODEC.codecVersion,
    value: value as EffectRecordStoreEnvelopeV1,
    valueDigest: input.valueDigest ?? valueDigest,
  });
}

function fakeStore(
  get: (
    input: StoreGet<EffectRecordStoreEnvelopeV1>,
  ) => Promise<StoredEnvelope<EffectRecordStoreEnvelopeV1> | null>,
) {
  const base = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  return { ...base, get };
}

function bind(store: unknown, owner: OwnerScope = OWNER) {
  return createEffectCurrentLineagePortV1(Object.freeze({
    store,
    runtimeOwner: owner,
  }));
}

async function seedRecord(record: EffectRecordV1) {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const envelope = makeStoreEnvelope(record);
  const commitInput = Object.freeze({
    owner: OWNER,
    kind: EFFECT_RECORD_KIND,
    id: ORIGINAL_REF.id,
    expectedRevision: 0,
    value: envelope,
    codec: EFFECT_RECORD_STORE_CODEC,
  });
  await store.commit(Object.freeze({
    ...commitInput,
    idempotencyKey: `seed-${record.state}`,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  }));
  return store;
}

function expectRecursivelyFrozen(value: unknown, seen = new Set<object>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      expectRecursivelyFrozen(descriptor.value, seen);
    }
  }
}

function expectFactoryInvalid(input: unknown): void {
  let caught: unknown;
  try {
    createEffectCurrentLineagePortV1(input);
  } catch (error) {
    caught = error;
  }
  expect(caught).toEqual({ code: "EFFECT_INVALID" });
  expect(Object.isFrozen(caught)).toBe(true);
}

describe("WO-ITEM-10-011 Effect current lineage", () => {
  it("freezes the exact hand-authored fixture shape and state order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "stateRows",
      "missingPolicyRows",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-10-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.stateRows.map((row) => row.id)).toEqual([
      ...REQUIRED_STATE_IDS,
    ]);
    expect(FIXTURE.missingPolicyRows.map((row) => row.id)).toEqual([
      ...REQUIRED_MISSING_POLICY_IDS,
    ]);
    for (const row of FIXTURE.stateRows) {
      expect(Object.keys(row)).toEqual(["id", "record", "expected"]);
    }
    for (const row of FIXTURE.missingPolicyRows) {
      expect(Object.keys(row)).toEqual(["id", "record"]);
    }
  });

  it.each(FIXTURE.stateRows)("$id", async (row) => {
    const port = bind(await seedRecord(row.record));
    const result = await port.inspectCurrent(INSPECTION);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.value)).toEqual(Object.keys(row.expected));
    expect(result.value).toEqual(row.expected);
    expect(result.value.currentEffectRef.id).toBe(
      result.value.originalPreparedEffectRef.id,
    );
    expectRecursivelyFrozen(result);
    expect(result.value).not.toBe(row.expected);
    expect(result.value.currentEffectRef).not.toBe(row.record.ref);
    expect(result.value.sessionRef).not.toBe(row.record.sessionRef);
    expect(result.value.operationRef).not.toBe(row.record.operationRef);
    expect("approvalPendingRef" in result.value).toBe(false);
    expect("grantRef" in result.value).toBe(false);
    expect("denialReceiptRef" in result.value).toBe(false);
    expect("denialReasonCode" in result.value).toBe(false);
  });

  it.each(FIXTURE.missingPolicyRows)("$id", async (row) => {
    const store = fakeStore(async () =>
      makeStoredEnvelope(makeStoreEnvelope(row.record))
    );
    const result = await bind(store).inspectCurrent(INSPECTION);
    expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
  });

  it("reads exactly one owner/id row with the accepted codec", async () => {
    const record = FIXTURE.stateRows[3]?.record;
    expect(record).toBeTruthy();
    if (!record) return;
    const calls: StoreGet<EffectRecordStoreEnvelopeV1>[] = [];
    const store = fakeStore(async (request) => {
      calls.push(request);
      return makeStoredEnvelope(makeStoreEnvelope(record));
    });
    const result = await bind(store).inspectCurrent(INSPECTION);
    expect(result.status).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0] ?? {})).toEqual(["owner", "kind", "id", "codec"]);
    expect(calls[0]).toEqual({
      owner: OWNER,
      kind: EFFECT_RECORD_KIND,
      id: ORIGINAL_REF.id,
      codec: EFFECT_RECORD_STORE_CODEC,
    });
  });

  it("rejects an accepted row whose value digest does not match its encoded content", async () => {
    const record = FIXTURE.stateRows[0]?.record;
    expect(record).toBeTruthy();
    if (!record) return;
    const result = await bind(fakeStore(async () =>
      makeStoredEnvelope(makeStoreEnvelope(record), {
        valueDigest: sha256Digest(new TextEncoder().encode("different-row")),
      })
    )).inspectCurrent(INSPECTION);
    expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
  });

  it("returns only the two stable inspection errors", async () => {
    const missing = await bind(fakeStore(async () => null)).inspectCurrent(INSPECTION);
    const failed = await bind(fakeStore(async () => {
      throw Object.freeze({ code: "STORAGE_UNAVAILABLE", path: "/private/value" });
    })).inspectCurrent(INSPECTION);
    expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(failed).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(new Set([missing.code, failed.code])).toEqual(
      new Set(["EFFECT_NOT_FOUND", "EFFECT_INVALID"]),
    );
    expect(JSON.stringify(failed)).not.toContain("private");
  });

  it("rejects malformed original refs and closed inputs before store access", async () => {
    let calls = 0;
    const port = bind(fakeStore(async () => {
      calls += 1;
      return null;
    }));
    const invalidInputs: unknown[] = [
      Object.freeze({
        schemaVersion: 1,
        originalPreparedEffectRef: Object.freeze({
          kind: "effect",
          id: ORIGINAL_REF.id,
          revision: 2,
        }),
      }),
      Object.freeze({
        schemaVersion: 1,
        originalPreparedEffectRef: ORIGINAL_REF,
        currentRevision: 1,
      }),
      Object.freeze({
        schemaVersion: 1,
        originalPreparedEffectRef: Object.freeze({
          kind: "pending",
          id: ORIGINAL_REF.id,
          revision: 1,
        }),
      }),
      Object.create({
        schemaVersion: 1,
        originalPreparedEffectRef: ORIGINAL_REF,
      }),
      new Proxy({}, {
        ownKeys() {
          throw new Error("hostile");
        },
      }),
    ];
    let accessorReads = 0;
    const accessorInput = {};
    Object.defineProperties(accessorInput, {
      schemaVersion: {
        enumerable: true,
        get() {
          accessorReads += 1;
          return 1;
        },
      },
      originalPreparedEffectRef: {
        enumerable: true,
        get() {
          accessorReads += 1;
          return ORIGINAL_REF;
        },
      },
    });
    invalidInputs.push(accessorInput);
    for (const input of invalidInputs) {
      await expect(port.inspectCurrent(input)).resolves.toEqual({
        status: "error",
        code: "EFFECT_INVALID",
      });
    }
    expect(calls).toBe(0);
    expect(accessorReads).toBe(0);
  });

  it("fails closed on foreign owner, envelope id, record id, and optional presence", async () => {
    const prepared = FIXTURE.stateRows[0]?.record;
    expect(prepared).toBeTruthy();
    if (!prepared) return;
    const invalidValues = [
      makeStoreEnvelope(prepared, FOREIGN_OWNER),
      makeStoreEnvelope(prepared, OWNER, "effect-other"),
      makeStoreEnvelope(Object.freeze({
        ...prepared,
        ref: Object.freeze({ ...prepared.ref, id: "effect-other" }),
      })),
      makeStoreEnvelope(Object.freeze({
        ...prepared,
        fenceRef: Object.freeze({
          kind: "dispatch-fence",
          id: "fence-invalid",
          revision: 1,
        }),
      })),
    ];
    for (const value of invalidValues) {
      const result = await bind(fakeStore(async () =>
        makeStoredEnvelope(value)
      )).inspectCurrent(INSPECTION);
      expect(result).toEqual({ status: "error", code: "EFFECT_INVALID" });
    }
    const foreignOuter = await bind(fakeStore(async () =>
      makeStoredEnvelope(makeStoreEnvelope(prepared), {
        ownerDigest: deriveOwnerNamespaceDigest(FOREIGN_OWNER),
      })
    )).inspectCurrent(INSPECTION);
    const wrongOuterId = await bind(fakeStore(async () =>
      makeStoredEnvelope(makeStoreEnvelope(prepared), { id: "effect-other" })
    )).inspectCurrent(INSPECTION);
    const invalidStoreRevision = await bind(fakeStore(async () =>
      makeStoredEnvelope(makeStoreEnvelope(prepared), { storeRevision: 0 })
    )).inspectCurrent(INSPECTION);
    expect(foreignOuter).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(wrongOuterId).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(invalidStoreRevision).toEqual({ status: "error", code: "EFFECT_INVALID" });
  });

  it("retries response loss from the same row and captures the original get receiver", async () => {
    const record = FIXTURE.stateRows[4]?.record;
    expect(record).toBeTruthy();
    if (!record) return;
    const source = await seedRecord(record);
    let calls = 0;
    const rawStore = {
      ...source,
      async get(request: Parameters<typeof source.get>[0]) {
        calls += 1;
        return source.get(request);
      },
    };
    const port = bind(rawStore);
    rawStore.get = async () => {
      throw new Error("replacement must not run");
    };
    const first = await port.inspectCurrent(INSPECTION);
    const retry = await port.inspectCurrent(INSPECTION);
    expect(first.status).toBe("ok");
    expect(retry).toEqual(first);
    expect(retry).not.toBe(first);
    if (first.status === "ok" && retry.status === "ok") {
      expect(retry.value).not.toBe(first.value);
      expect(retry.value.currentEffectRef).not.toBe(first.value.currentEffectRef);
    }
    expect(calls).toBe(2);
  });

  it("returns one internally consistent committed snapshot to concurrent readers", async () => {
    const record = FIXTURE.stateRows[6]?.record;
    expect(record).toBeTruthy();
    if (!record) return;
    const port = bind(await seedRecord(record));
    const results = await Promise.all(
      Array.from({ length: 12 }, () => port.inspectCurrent(INSPECTION)),
    );
    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.currentEffectRef.revision).toBe(record.ref.revision);
        expect(result.value.storeRevision).toBe(1);
      }
    }
  });

  it("builds an exact frozen port and rejects hostile factory roots", () => {
    const source = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const port = bind(source);
    expect(Object.keys(port)).toEqual(["inspectCurrent"]);
    expect(Object.isFrozen(port)).toBe(true);
    expect(Object.isFrozen(port.inspectCurrent)).toBe(true);

    expectFactoryInvalid(Object.freeze({
      store: source,
      runtimeOwner: OWNER,
      schemaVersion: 1,
    }));
    expectFactoryInvalid(Object.assign(
      { store: source, runtimeOwner: OWNER },
      { [Symbol("extra")]: true },
    ));
    expectFactoryInvalid(Object.create(
      { store: source },
      { runtimeOwner: { value: OWNER, enumerable: true } },
    ));
    expectFactoryInvalid(new Proxy({}, {
      ownKeys() {
        throw new Error("hostile");
      },
    }));
    expectFactoryInvalid(Object.freeze({
      store: Object.create({ get: source.get }),
      runtimeOwner: OWNER,
    }));
    expectFactoryInvalid(Object.freeze({
      store: source,
      runtimeOwner: Object.freeze({
        ...OWNER,
        tenantId: "foreign",
      }),
    }));

    let accessorReads = 0;
    const accessorRoot = {};
    Object.defineProperties(accessorRoot, {
      store: {
        enumerable: true,
        get() {
          accessorReads += 1;
          return source;
        },
      },
      runtimeOwner: {
        enumerable: true,
        get() {
          accessorReads += 1;
          return OWNER;
        },
      },
    });
    expectFactoryInvalid(accessorRoot);
    expect(accessorReads).toBe(0);
  });
});
