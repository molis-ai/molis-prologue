import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  canonicalizeAdminQuery,
  createAdminQueryService,
} from "../../src/admin/core/application/queries.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import type {
  AdminQueryCodec,
  AdminQueryService,
} from "../../src/admin/core/application/queries.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  CanonicalStoreCodec,
  StablePage,
  StoreCommit,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import type { AdminSnapshot } from "../../src/admin/core/domain/snapshot.js";
import type { AdminStoredRecord } from "../../src/admin/core/domain/stored-record.js";

type ModelDefinition = Readonly<{
  readonly name: string;
  readonly enabled: boolean;
  readonly privateBody: string;
}>;

type ModelFilter = Readonly<{
  readonly enabled?: boolean;
  readonly idPrefix?: string;
}>;

type ModelSummary = Readonly<{
  readonly id: string;
  readonly revision: number;
  readonly name: string;
}>;

type FixtureRawLive = Readonly<{
  readonly recordType: "live";
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly enabled: boolean;
  readonly privateBody: string;
}>;

type FixtureRawTombstone = Readonly<{
  readonly recordType: "tombstone";
  readonly id: string;
  readonly revision: number;
  readonly previousRevision: number;
  readonly policy: "preserve_frozen_snapshot" | "revoke_on_next_use" | "deny_while_referenced";
}>;

type Fixture = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "model";
  readonly stableSortFields: readonly ["id", "revision"];
  readonly storedRecordCodec: Readonly<{ readonly codecId: "admin-stored-record-model"; readonly codecVersion: 1 }>;
  readonly owners: Readonly<{
    readonly ownerA: OwnerScope;
    readonly ownerB: OwnerScope;
  }>;
  readonly canonicalCases: readonly Readonly<{
    readonly caseId: string;
    readonly owner: "ownerA" | "ownerB";
    readonly filterSchemaVersion: "1" | "2";
    readonly summarySchemaVersion: "1" | "2";
    readonly filter: ModelFilter;
    readonly canonicalFilterHex: string;
    readonly expectedFilterDigest: string;
    readonly expectedSortDigest: string;
    readonly expectedQueryFingerprint: string;
  }>[];
  readonly windowCases: readonly Readonly<{
    readonly caseId: string;
    readonly owner: "ownerA" | "ownerB";
    readonly filter: ModelFilter;
    readonly limit: number;
    readonly rawPages: readonly (readonly (FixtureRawLive | FixtureRawTombstone)[])[];
    readonly expectedSummaryIdsByPage: readonly (readonly string[])[];
    readonly expectedNextCursorByPage: readonly boolean[];
    readonly mutationAfterPage: null | Readonly<{
      readonly afterPage: number;
      readonly operation: "create" | "update" | "delete";
      readonly id: string;
      readonly revision: number;
    }>;
  }>[];
  readonly invalidCases: readonly Readonly<{
    readonly caseId: string;
    readonly target: "filter" | "limit" | "cursor" | "codec" | "binding" | "replay" | "store-page";
    readonly variant: string;
    readonly expectedCode: "QUERY_INVALID" | "CONTRACT_MISMATCH" | "CURSOR_INVALID" | "STORAGE_CORRUPT";
    readonly expectedStoreCalls: number;
  }>[];
}>;

const fixture = JSON.parse(readFileSync(
  fileURLToPath(new URL("../fixtures/item-06/cursor-windows-v1.json", import.meta.url)),
  "utf8",
)) as Fixture;
const encoder = new TextEncoder();

function utf8(value: string): Uint8Array {
  return encoder.encode(value);
}

function toHex(bytes: Uint8Array): string {
  let result = "";
  for (const byte of bytes) {
    result += byte.toString(16).padStart(2, "0");
  }
  return result;
}

function freezeRef(id: string, revision: number): ExactRef<"model">;
function freezeRef(id: string, revision: number, kind: "admin-mutation-receipt"): ExactRef<"admin-mutation-receipt">;
function freezeRef(
  id: string,
  revision: number,
  kind: "model" | "admin-mutation-receipt" = "model",
): ExactRef<"model"> | ExactRef<"admin-mutation-receipt"> {
  return Object.freeze({ kind, id, revision }) as ExactRef<"model"> | ExactRef<"admin-mutation-receipt">;
}

function cloneOwner(owner: OwnerScope): OwnerScope {
  return Object.freeze({ appId: owner.appId, ownerSubjectId: owner.ownerSubjectId });
}

function makeSnapshot(
  owner: OwnerScope,
  id: string,
  revision: number,
  definition: ModelDefinition,
): AdminSnapshot<"model", ModelDefinition> {
  return Object.freeze({
    ref: freezeRef(id, revision),
    owner: cloneOwner(owner),
    state: "active" as const,
    fingerprint: sha256Digest(utf8(`snapshot:${id}:${revision}`)),
    value: Object.freeze({
      name: definition.name,
      enabled: definition.enabled,
      privateBody: definition.privateBody,
    }),
    createdAtMs: 1,
    updatedAtMs: 1,
  });
}

function makeLiveRecord(
  owner: OwnerScope,
  id: string,
  revision: number,
  definition: ModelDefinition,
): Readonly<{ readonly recordType: "live"; readonly snapshot: AdminSnapshot<"model", ModelDefinition> }> {
  return Object.freeze({
    recordType: "live" as const,
    snapshot: makeSnapshot(owner, id, revision, definition),
  });
}

function makeTombstoneRecord(
  id: string,
  revision: number,
  previousRevision: number,
  policy: FixtureRawTombstone["policy"],
): AdminStoredRecord<"model", ModelDefinition> {
  const digest = sha256Digest(utf8(`tombstone:${id}:${revision}`));
  return Object.freeze({
    recordType: "tombstone" as const,
    tombstone: Object.freeze({
      schemaVersion: 1 as const,
      ref: freezeRef(id, revision),
      previousRef: freezeRef(id, previousRevision),
      previousFingerprint: digest,
      policy,
      referenceCountAtCommit: 0,
      commandFingerprint: digest,
      mutationReceiptRef: freezeRef(`receipt-${id}`, 1, "admin-mutation-receipt"),
      tombstoneFingerprint: digest,
    }),
  });
}

function createStoredRecordCodec(): CanonicalStoreCodec<AdminStoredRecord<"model", ModelDefinition>> {
  const encode = (record: Readonly<AdminStoredRecord<"model", ModelDefinition>>): Uint8Array => utf8(JSON.stringify(record));
  const decode = (bytes: Uint8Array): Readonly<AdminStoredRecord<"model", ModelDefinition>> =>
    JSON.parse(new TextDecoder().decode(bytes)) as AdminStoredRecord<"model", ModelDefinition>;
  return Object.freeze({
    codecId: fixture.storedRecordCodec.codecId,
    codecVersion: fixture.storedRecordCodec.codecVersion,
    encode,
    decode,
  });
}

function makeEnvelope(
  owner: OwnerScope,
  codec: CanonicalStoreCodec<AdminStoredRecord<"model", ModelDefinition>>,
  value: AdminStoredRecord<"model", ModelDefinition>,
): StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>> {
  const ref = value.recordType === "live" ? value.snapshot.ref : value.tombstone.ref;
  return Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    ownerDigest: deriveOwnerNamespaceDigest(owner),
    codecVersion: codec.codecVersion,
    value,
    valueDigest: sha256Digest(codec.encode(value)),
  });
}

function makePage(
  owner: OwnerScope,
  codec: CanonicalStoreCodec<AdminStoredRecord<"model", ModelDefinition>>,
  values: readonly AdminStoredRecord<"model", ModelDefinition>[],
  snapshotLabel: string,
  nextCursor?: string,
): StablePage<StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>>> {
  const page: {
    items: readonly StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>>[];
    snapshotDigest: string;
    nextCursor?: string;
  } = {
    items: Object.freeze(values.map((value) => makeEnvelope(owner, codec, value))),
    snapshotDigest: sha256Digest(utf8(`page:${snapshotLabel}`)),
  };
  if (nextCursor !== undefined) {
    page.nextCursor = nextCursor;
  }
  return Object.freeze(page);
}

function parseModelFilter(input: unknown): ModelFilter {
  if (typeof input !== "object" || input === null) {
    throw new Error("invalid filter");
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      throw new Error("invalid filter");
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length > 2) {
      throw new Error("invalid filter");
    }
    for (const key of keys) {
      if (key !== "enabled" && key !== "idPrefix") {
        throw new Error("invalid filter");
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        throw new Error("invalid filter");
      }
    }
    const enabled = Object.getOwnPropertyDescriptor(input, "enabled")?.value;
    const idPrefix = Object.getOwnPropertyDescriptor(input, "idPrefix")?.value;
    if (enabled !== undefined && typeof enabled !== "boolean") {
      throw new Error("invalid filter");
    }
    if (idPrefix !== undefined && (typeof idPrefix !== "string" || idPrefix.length > 32)) {
      throw new Error("invalid filter");
    }
    const output: { enabled?: boolean; idPrefix?: string } = {};
    if (enabled !== undefined) {
      output.enabled = enabled;
    }
    if (idPrefix !== undefined) {
      output.idPrefix = idPrefix;
    }
    return Object.freeze(output);
  } catch {
    throw new Error("invalid filter");
  }
}

function canonicalFilterBytes(filter: Readonly<ModelFilter>): Uint8Array {
  const canonical: { enabled?: boolean; idPrefix?: string } = {};
  if (filter.enabled !== undefined) {
    canonical.enabled = filter.enabled;
  }
  if (filter.idPrefix !== undefined) {
    canonical.idPrefix = filter.idPrefix;
  }
  return utf8(JSON.stringify(canonical));
}

function canonicalSummaryBytes(summary: Readonly<ModelSummary>): Uint8Array {
  return utf8(JSON.stringify({ id: summary.id, revision: summary.revision, name: summary.name }));
}

type CodecOverrides = Readonly<Partial<AdminQueryCodec<"model", ModelDefinition, ModelFilter, ModelSummary>>>;

function makeQueryCodec(overrides: CodecOverrides = {}): AdminQueryCodec<"model", ModelDefinition, ModelFilter, ModelSummary> {
  const codec: AdminQueryCodec<"model", ModelDefinition, ModelFilter, ModelSummary> = {
    kind: overrides.kind ?? "model",
    filterSchemaVersion: overrides.filterSchemaVersion ?? "1",
    summarySchemaVersion: overrides.summarySchemaVersion ?? "1",
    maxCanonicalFilterBytes: overrides.maxCanonicalFilterBytes ?? 256,
    maxCanonicalSummaryBytes: overrides.maxCanonicalSummaryBytes ?? 256,
    stableSortFields: overrides.stableSortFields ?? Object.freeze(["id", "revision"]),
    parseFilter: overrides.parseFilter ?? parseModelFilter,
    canonicalFilterBytes: overrides.canonicalFilterBytes ?? canonicalFilterBytes,
    matches: overrides.matches ?? ((snapshot, filter) =>
      (filter.enabled === undefined || snapshot.value.enabled === filter.enabled) &&
      (filter.idPrefix === undefined || snapshot.ref.id.startsWith(filter.idPrefix))),
    projectSummary: overrides.projectSummary ?? ((snapshot) => Object.freeze({
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
      name: snapshot.value.name,
    })),
    canonicalSummaryBytes: overrides.canonicalSummaryBytes ?? canonicalSummaryBytes,
  };
  return Object.freeze(codec);
}

type StoreHarness = Readonly<{
  readonly store: AtomicStorePort;
  readonly getInputs: unknown[];
  readonly listInputs: unknown[];
}>;

function makeStore(
  getResponse: StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>> | null = null,
  listResponse: (input: unknown, call: number) => Promise<StablePage<StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>>>>,
): StoreHarness {
  const getInputs: unknown[] = [];
  const listInputs: unknown[] = [];
  const store = Object.freeze({
    get: async (input: unknown) => {
      getInputs.push(input);
      return getResponse;
    },
    list: async (input: unknown) => {
      listInputs.push(input);
      return listResponse(input, listInputs.length);
    },
    commit: async () => {
      throw new Error("query service must not commit");
    },
  }) as unknown as AtomicStorePort;
  return Object.freeze({ store, getInputs, listInputs });
}

function makeService(
  owner: OwnerScope,
  store: AtomicStorePort,
  codec: CanonicalStoreCodec<AdminStoredRecord<"model", ModelDefinition>>,
  queryCodec: AdminQueryCodec<"model", ModelDefinition, ModelFilter, ModelSummary> = makeQueryCodec(),
): AdminQueryService<"model", ModelDefinition, ModelFilter, ModelSummary> {
  return createAdminQueryService({ owner, store, storedRecordCodec: codec, queryCodec });
}

function recordFromFixture(
  row: FixtureRawLive | FixtureRawTombstone,
  owner: OwnerScope,
): AdminStoredRecord<"model", ModelDefinition> {
  if (row.recordType === "tombstone") {
    return makeTombstoneRecord(row.id, row.revision, row.previousRevision, row.policy);
  }
  return makeLiveRecord(owner, row.id, row.revision, Object.freeze({
    name: row.name,
    enabled: row.enabled,
    privateBody: row.privateBody,
  }));
}

async function commitToAtomicStore(
  store: AtomicStorePort,
  owner: OwnerScope,
  codec: CanonicalStoreCodec<AdminStoredRecord<"model", ModelDefinition>>,
  id: string,
  expectedRevision: number,
  value: AdminStoredRecord<"model", ModelDefinition>,
  idempotencyKey: string,
): Promise<void> {
  const core = Object.freeze({
    owner,
    kind: "model",
    id,
    expectedRevision,
    value,
    codec,
  });
  const inputFingerprint = computeAtomicCommitFingerprint(core);
  await store.commit(Object.freeze({ ...core, idempotencyKey, inputFingerprint }));
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

function invalidFixtureCase(variant: string): Fixture["invalidCases"][number] {
  const testCase = fixture.invalidCases.find((candidate) => candidate.variant === variant);
  if (!testCase) {
    throw new Error(`missing invalid fixture variant ${variant}`);
  }
  return testCase;
}

describe("WO-ITEM-06-003 query and opaque-cursor boundary", () => {
  it("uses fixture literal canonical vectors and detaches the parsed filter", () => {
    for (const testCase of fixture.canonicalCases) {
      const input = { ...testCase.filter };
      const codec = makeQueryCodec({
        filterSchemaVersion: testCase.filterSchemaVersion,
        summarySchemaVersion: testCase.summarySchemaVersion,
      });
      const result = canonicalizeAdminQuery({
        owner: fixture.owners[testCase.owner],
        filter: input,
        codec,
      });
      expect(toHex(canonicalFilterBytes(result.filter))).toBe(testCase.canonicalFilterHex);
      expect(result.filterDigest).toBe(testCase.expectedFilterDigest);
      expect(result.sortDigest).toBe(testCase.expectedSortDigest);
      expect(result.queryFingerprint).toBe(testCase.expectedQueryFingerprint);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.filter)).toBe(true);
      expect(Object.isFrozen(result.stableSortFields)).toBe(true);
      input.enabled = !input.enabled;
      expect(result.filter.enabled).toBe(testCase.filter.enabled);
    }
  });

  it("returns immutable live gets and keeps absent, stale, and foreign-shaped reads indistinguishable", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const live = makeLiveRecord(owner, "get-live", 2, Object.freeze({
      name: "Get Live",
      enabled: true,
      privateBody: "private:get-live",
    }));
    const harness = makeStore(makeEnvelope(owner, codec, live), async () => makePage(owner, codec, [], "unused"));
    const service = makeService(owner, harness.store, codec);
    const returned = await service.get(freezeRef("get-live", 2));
    expect(returned).not.toBe(live.snapshot);
    expect(returned.value).not.toBe(live.snapshot.value);
    expect(Object.isFrozen(returned)).toBe(true);
    expect(Object.isFrozen(returned.value)).toBe(true);
    expect(harness.getInputs).toHaveLength(1);

    const absent = makeStore(null, async () => makePage(owner, codec, [], "unused"));
    await expectCode(makeService(owner, absent.store, codec).get(freezeRef("absent", 1)), "RESOURCE_NOT_FOUND");

    await expectCode(service.get(freezeRef("get-live", 1)), "RESOURCE_NOT_FOUND");
    const foreignRecord = makeLiveRecord(fixture.owners.ownerB, "get-live", 2, Object.freeze({
      name: "Foreign",
      enabled: true,
      privateBody: "private:foreign",
    }));
    const foreign = makeStore(makeEnvelope(owner, codec, foreignRecord), async () => makePage(owner, codec, [], "unused"));
    await expectCode(makeService(owner, foreign.store, codec).get(freezeRef("get-live", 2)), "STORAGE_CORRUPT");
  });

  it("maps current and previous same-owner tombstone refs without exposing another revision", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const tombstone = makeTombstoneRecord("deleted", 4, 3, "preserve_frozen_snapshot");
    const envelope = makeEnvelope(owner, codec, tombstone);
    const harness = makeStore(envelope, async () => makePage(owner, codec, [], "unused"));
    const service = makeService(owner, harness.store, codec);
    await expectCode(service.get(freezeRef("deleted", 3)), "RESOURCE_TOMBSTONED");
    await expectCode(service.get(freezeRef("deleted", 4)), "RESOURCE_TOMBSTONED");
    await expectCode(service.get(freezeRef("deleted", 2)), "RESOURCE_NOT_FOUND");
  });

  it("turns malformed stored envelopes into storage corruption", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const record = makeLiveRecord(owner, "bad-envelope", 1, Object.freeze({
      name: "Bad",
      enabled: true,
      privateBody: "private:bad-envelope",
    }));
    const envelope = makeEnvelope(owner, codec, record);
    const malformed = Object.freeze({ ...envelope, ownerDigest: "sha256:" + "0".repeat(64) });
    const harness = makeStore(malformed, async () => makePage(owner, codec, [], "unused"));
    await expectCode(makeService(owner, harness.store, codec).get(freezeRef("bad-envelope", 1)), "STORAGE_CORRUPT");
  });

  it("projects each fixture raw page once, preserving sparse and empty Host windows", async () => {
    for (const windowCase of fixture.windowCases) {
      const owner = fixture.owners[windowCase.owner];
      const codec = createStoredRecordCodec();
      let pageIndex = 0;
      const harness = makeStore(null, async () => {
        const rows = windowCase.rawPages[pageIndex];
        const hasNext = windowCase.expectedNextCursorByPage[pageIndex];
        const cursor = hasNext ? `opaque:${windowCase.caseId}:${pageIndex}` : undefined;
        pageIndex += 1;
        return makePage(owner, codec, (rows ?? []).map((row) => recordFromFixture(row, owner)), "window-fixed", cursor);
      });
      let matches = 0;
      let projects = 0;
      const queryCodec = makeQueryCodec({
        matches: (snapshot, filter) => {
          matches += 1;
          return (filter.enabled === undefined || snapshot.value.enabled === filter.enabled) &&
            (filter.idPrefix === undefined || snapshot.ref.id.startsWith(filter.idPrefix));
        },
        projectSummary: (snapshot) => {
          projects += 1;
          return Object.freeze({ id: snapshot.ref.id, revision: snapshot.ref.revision, name: snapshot.value.name });
        },
      });
      const service = makeService(owner, harness.store, codec, queryCodec);
      let cursor: string | undefined;
      for (let index = 0; index < windowCase.rawPages.length; index += 1) {
        const result = await service.list(cursor === undefined
          ? { filter: windowCase.filter, limit: windowCase.limit }
          : { filter: windowCase.filter, limit: windowCase.limit, cursor });
        expect(result.items.map((item) => item.id)).toEqual(windowCase.expectedSummaryIdsByPage[index]);
        expect(result.nextCursor !== undefined).toBe(windowCase.expectedNextCursorByPage[index]);
        expect(result.snapshotDigest).toBe(sha256Digest(utf8("page:window-fixed")));
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.items)).toBe(true);
        expect(JSON.stringify(result)).not.toContain("private:");
        cursor = result.nextCursor;
      }
      expect(harness.listInputs).toHaveLength(windowCase.rawPages.length);
      const expectedLiveRows = windowCase.rawPages.flat().filter((row) => row.recordType === "live").length;
      expect(matches).toBe(expectedLiveRows);
      expect(projects).toBe(windowCase.expectedSummaryIdsByPage.flat().length);
      if (windowCase.rawPages.length > 1) {
        const firstContinuation = harness.listInputs[1] as Readonly<{ readonly cursor?: string }>;
        expect(firstContinuation.cursor).toBe(`opaque:${windowCase.caseId}:0`);
      }
    }

    const mutationCase = fixture.windowCases.find((candidate) => candidate.mutationAfterPage !== null);
    if (!mutationCase || !mutationCase.mutationAfterPage) {
      throw new Error("fixture must contain an immutable-window mutation case");
    }
    const mutation = mutationCase.mutationAfterPage;
    const mutationOwner = fixture.owners[mutationCase.owner];
    const mutationCodec = createStoredRecordCodec();
    const mutationAtomicStore = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("item-06-fixture-mutation-window")),
    });
    let mutationListCalls = 0;
    const mutationStore: AtomicStorePort = Object.freeze({
      get<T extends CanonicalStoreData>(input: StoreGet<T>) {
        return mutationAtomicStore.get(input);
      },
      list<T extends CanonicalStoreData>(input: StoreList<T>) {
        mutationListCalls += 1;
        return mutationAtomicStore.list(input);
      },
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
        return mutationAtomicStore.commit(input);
      },
    });
    for (const row of mutationCase.rawPages.flat()) {
      if (row.recordType !== "live") {
        throw new Error("fixture mutation window seed must be live before injection");
      }
      for (let revision = 1; revision < row.revision; revision += 1) {
        await commitToAtomicStore(
          mutationStore,
          mutationOwner,
          mutationCodec,
          row.id,
          revision - 1,
          makeLiveRecord(mutationOwner, row.id, revision, Object.freeze({
            name: `${row.name}-before-${revision}`,
            enabled: row.enabled,
            privateBody: `private:fixture-before-${row.id}-${revision}`,
          })),
          `idem-fixture-${row.id}-${revision}`,
        );
      }
      await commitToAtomicStore(
        mutationStore,
        mutationOwner,
        mutationCodec,
        row.id,
        row.revision - 1,
        recordFromFixture(row, mutationOwner),
        `idem-fixture-${row.id}-${row.revision}`,
      );
    }

    const mutationService = makeService(mutationOwner, mutationStore, mutationCodec);
    const oldWindowPages: StablePage<ModelSummary>[] = [];
    const firstOldPage = await mutationService.list({
      filter: mutationCase.filter,
      limit: mutationCase.limit,
    });
    oldWindowPages.push(firstOldPage);
    expect(firstOldPage.items.map((item) => item.id)).toEqual(mutationCase.expectedSummaryIdsByPage[0]);
    expect(mutation.afterPage).toBe(1);
    expect(mutation.operation).toBe("delete");
    await commitToAtomicStore(
      mutationStore,
      mutationOwner,
      mutationCodec,
      mutation.id,
      mutation.revision - 1,
      makeTombstoneRecord(mutation.id, mutation.revision, mutation.revision - 1, "preserve_frozen_snapshot"),
      `idem-fixture-${mutation.id}-${mutation.revision}`,
    );

    let oldWindowCursor = firstOldPage.nextCursor;
    for (let index = 1; index < mutationCase.rawPages.length; index += 1) {
      if (oldWindowCursor === undefined) {
        throw new Error("fixture old window ended before its recorded raw pages");
      }
      const continued = await mutationService.list({
        filter: mutationCase.filter,
        limit: mutationCase.limit,
        cursor: oldWindowCursor,
      });
      oldWindowPages.push(continued);
      expect(continued.items.map((item) => item.id)).toEqual(mutationCase.expectedSummaryIdsByPage[index]);
      oldWindowCursor = continued.nextCursor;
    }
    expect(oldWindowCursor).toBeUndefined();
    expect(oldWindowPages.map((page) => page.snapshotDigest)).toEqual(
      oldWindowPages.map(() => firstOldPage.snapshotDigest),
    );
    expect(oldWindowPages[1]?.items[0]).toMatchObject({
      id: mutation.id,
      revision: mutation.revision - 1,
    });

    const freshWindow = await mutationService.list({ filter: mutationCase.filter, limit: 200 });
    expect(freshWindow.items.map((item) => item.id)).toEqual(
      mutationCase.expectedSummaryIdsByPage.flat().filter((id) => id !== mutation.id),
    );
    expect(mutationListCalls).toBe(mutationCase.rawPages.length + 1);

    const querySource = readFileSync(
      fileURLToPath(new URL("../../src/admin/core/application/queries.ts", import.meta.url)),
      "utf8",
    );
    expect(querySource).not.toMatch(/from\s+["'][^"']*cursor\.js["']/);
    expect(querySource).not.toMatch(/\b(?:mintCursor|parseCursor|signCursor|mintToken|parseToken|signToken)\b/);
    expect(querySource).not.toMatch(/\bnew\s+Map\b|\bMap\s*</);
    expect(querySource).not.toMatch(/\b(?:cursorCache|cursorStore|cursorRow)\b/i);
    expect(querySource.match(/Reflect\.apply\(prepared\.storeList/g) ?? []).toHaveLength(1);
  });

  it("passes an opaque Host token through and maps only Host cursor failure to the Admin policy", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const token = "opaque-host-token:never-parse";
    const harness = makeStore(null, async () => {
      throw createRuntimeHostError("CURSOR_INVALID");
    });
    const service = makeService(owner, harness.store, codec);
    await expectCode(service.list({ filter: { enabled: true }, limit: 1, cursor: token }), "CURSOR_INVALID");
    expect(harness.listInputs).toHaveLength(1);
    expect((harness.listInputs[0] as Readonly<{ readonly cursor?: string }>).cursor).toBe(token);

    const bindingStore = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("item-06-binding-and-concurrency")),
    });
    for (const id of ["binding-a", "binding-b", "binding-c"]) {
      await commitToAtomicStore(bindingStore, owner, codec, id, 0, makeLiveRecord(owner, id, 1, Object.freeze({
        name: id,
        enabled: true,
        privateBody: `private:${id}`,
      })), `idem-${id}`);
    }
    const bindingService = makeService(owner, bindingStore, codec);
    const bindingFirst = await bindingService.list({ filter: {}, limit: 1 });
    const bindingCursor = bindingFirst.nextCursor;
    if (bindingCursor === undefined) {
      throw new Error("accepted AtomicStore binding case did not issue a cursor");
    }

    await expectCode(
      makeService(fixture.owners.ownerB, bindingStore, codec).list({ filter: {}, limit: 1, cursor: bindingCursor }),
      invalidFixtureCase("owner-mismatch").expectedCode,
    );
    await expectCode(
      bindingService.list({ filter: { enabled: true }, limit: 1, cursor: bindingCursor }),
      invalidFixtureCase("filter-mismatch").expectedCode,
    );

    const alternateStoredCodec = Object.freeze({
      codecId: "admin-stored-record-alternate",
      codecVersion: codec.codecVersion,
      encode: codec.encode,
      decode: codec.decode,
    }) as unknown as CanonicalStoreCodec<AdminStoredRecord<"alternate", ModelDefinition>>;
    const alternateQueryCodec = Object.freeze({
      ...makeQueryCodec(),
      kind: "alternate" as const,
    }) as unknown as AdminQueryCodec<"alternate", ModelDefinition, ModelFilter, ModelSummary>;
    const alternateService = createAdminQueryService({
      owner,
      store: bindingStore,
      storedRecordCodec: alternateStoredCodec,
      queryCodec: alternateQueryCodec,
    });
    await expectCode(
      alternateService.list({ filter: {}, limit: 1, cursor: bindingCursor }),
      invalidFixtureCase("kind-mismatch").expectedCode,
    );

    const codecVersionTwo = Object.freeze({
      codecId: codec.codecId,
      codecVersion: 2,
      encode: codec.encode,
      decode: codec.decode,
    });
    await expectCode(
      makeService(owner, bindingStore, codecVersionTwo).list({ filter: {}, limit: 1, cursor: bindingCursor }),
      invalidFixtureCase("store-codec-mismatch").expectedCode,
    );
    await expectCode(
      makeService(owner, bindingStore, codec, makeQueryCodec({ summarySchemaVersion: "2" })).list({
        filter: {},
        limit: 1,
        cursor: bindingCursor,
      }),
      invalidFixtureCase("summary-schema-mismatch").expectedCode,
    );

    const consumeBindingCursor = () => bindingService.list({ filter: {}, limit: 1, cursor: bindingCursor }).then(
      (page) => Object.freeze({ ok: true as const, page }),
      (error: unknown) => Object.freeze({ ok: false as const, error }),
    );
    const concurrentOutcomes = await Promise.all([
      consumeBindingCursor(),
      consumeBindingCursor(),
    ]);
    expect(concurrentOutcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
    const concurrentFailure = concurrentOutcomes.find((outcome) => !outcome.ok);
    if (!concurrentFailure || concurrentFailure.ok) {
      throw new Error("concurrent same-token consumption did not produce one failure");
    }
    expect(concurrentFailure.error).toMatchObject({
      code: invalidFixtureCase("concurrent-replay").expectedCode,
    });

    const lossAtomicStore = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("item-06-consumed-response-loss")),
    });
    for (const id of ["loss-a", "loss-b", "loss-c", "loss-d", "loss-e"]) {
      await commitToAtomicStore(lossAtomicStore, owner, codec, id, 0, makeLiveRecord(owner, id, 1, Object.freeze({
        name: id,
        enabled: true,
        privateBody: `private:${id}`,
      })), `idem-${id}`);
    }
    let lossListCalls = 0;
    const observedLossStore: AtomicStorePort = Object.freeze({
      get<T extends CanonicalStoreData>(input: StoreGet<T>) {
        return lossAtomicStore.get(input);
      },
      list<T extends CanonicalStoreData>(input: StoreList<T>) {
        lossListCalls += 1;
        return lossAtomicStore.list(input);
      },
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
        return lossAtomicStore.commit(input);
      },
    });
    const lossSourceService = makeService(owner, observedLossStore, codec);
    const lossFirst = await lossSourceService.list({ filter: {}, limit: 1 });
    const lossCursor = lossFirst.nextCursor;
    if (lossCursor === undefined) {
      throw new Error("accepted AtomicStore response-loss case did not issue a cursor");
    }
    let projectionCalls = 0;
    const projectionMarker = "private:projection-response-loss";
    const failingProjectionService = makeService(owner, observedLossStore, codec, makeQueryCodec({
      projectSummary: (snapshot) => {
        projectionCalls += 1;
        if (projectionCalls === 2) {
          throw new Error(projectionMarker);
        }
        return Object.freeze({ id: snapshot.ref.id, revision: snapshot.ref.revision, name: snapshot.value.name });
      },
    }));
    let projectionFailure: unknown;
    try {
      await failingProjectionService.list({ filter: {}, limit: 2, cursor: lossCursor });
    } catch (error) {
      projectionFailure = error;
    }
    expect(projectionFailure).toMatchObject({ code: "CONTRACT_MISMATCH" });
    expect(JSON.stringify(projectionFailure)).not.toContain(projectionMarker);
    expect(projectionCalls).toBe(2);
    expect(lossListCalls).toBe(2);
    await expectCode(
      lossSourceService.list({ filter: {}, limit: 2, cursor: lossCursor }),
      invalidFixtureCase("sequential-replay").expectedCode,
    );
    expect(lossListCalls).toBe(3);
    const restartedWithoutCursor = await lossSourceService.list({ filter: {}, limit: 200 });
    expect(restartedWithoutCursor.items.map((item) => item.id)).toEqual([
      "loss-a",
      "loss-b",
      "loss-c",
      "loss-d",
      "loss-e",
    ]);
    expect(lossListCalls).toBe(4);
  });

  it("uses the accepted AtomicStore Host window once per page without filling sparse results", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const store = createAtomicStoreKernel({ cursorEpoch: sha256Digest(utf8("item-06-query-window")) });
    await commitToAtomicStore(store, owner, codec, "a", 0, makeLiveRecord(owner, "a", 1, Object.freeze({
      name: "Zulu",
      enabled: true,
      privateBody: "private:atomic-a",
    })), "idem-a-1");
    await commitToAtomicStore(store, owner, codec, "b", 0, makeLiveRecord(owner, "b", 1, Object.freeze({
      name: "Alpha",
      enabled: true,
      privateBody: "private:atomic-b-live",
    })), "idem-b-1");
    await commitToAtomicStore(store, owner, codec, "b", 1, makeTombstoneRecord("b", 2, 1, "preserve_frozen_snapshot"), "idem-b-2");
    await commitToAtomicStore(store, owner, codec, "c", 0, makeLiveRecord(owner, "c", 1, Object.freeze({
      name: "Omega",
      enabled: false,
      privateBody: "private:atomic-c",
    })), "idem-c-1");
    await commitToAtomicStore(store, owner, codec, "d", 0, makeLiveRecord(owner, "d", 1, Object.freeze({
      name: "Beta",
      enabled: true,
      privateBody: "private:atomic-d",
    })), "idem-d-1");

    const service = makeService(owner, store, codec);
    const first = await service.list({ filter: { enabled: true }, limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(["a"]);
    expect(first.nextCursor).toBeDefined();
    const firstCursor = first.nextCursor;
    if (firstCursor === undefined) {
      throw new Error("accepted AtomicStore first page did not issue a cursor");
    }

    await commitToAtomicStore(store, owner, codec, "aa", 0, makeLiveRecord(owner, "aa", 1, Object.freeze({
      name: "Injected Later",
      enabled: true,
      privateBody: "private:atomic-later",
    })), "idem-aa-1");
    const second = await service.list({ filter: { enabled: true }, limit: 2, cursor: firstCursor });
    expect(second.items.map((item) => item.id)).toEqual(["d"]);
    expect(second.nextCursor).toBeUndefined();
    expect(second.snapshotDigest).toBe(first.snapshotDigest);
    expect(JSON.stringify([first, second])).not.toContain("private:");
    await expectCode(service.list({ filter: { enabled: true }, limit: 2, cursor: firstCursor }), "CURSOR_INVALID");

    const fixedOrderStore = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("item-06-fixed-order-401")),
    });
    const fixedOrderIds = Array.from({ length: 401 }, (_, index) => `ordered-${String(index).padStart(3, "0")}`);
    const reverseNames = Array.from(
      { length: 401 },
      (_, index) => `name-${String(400 - index).padStart(3, "0")}`,
    );
    await Promise.all(fixedOrderIds.map((id, index) => commitToAtomicStore(
      fixedOrderStore,
      owner,
      codec,
      id,
      0,
      makeLiveRecord(owner, id, 1, Object.freeze({
        name: reverseNames[index] ?? "missing-name",
        enabled: true,
        privateBody: `private:fixed-order-${id}`,
      })),
      `idem-${id}`,
    )));
    const fixedOrderService = makeService(owner, fixedOrderStore, codec);
    const fixedOrderPages: StablePage<ModelSummary>[] = [];
    let fixedOrderCursor: string | undefined;
    do {
      const page = await fixedOrderService.list(fixedOrderCursor === undefined
        ? { filter: {}, limit: 200 }
        : { filter: {}, limit: 200, cursor: fixedOrderCursor });
      fixedOrderPages.push(page);
      fixedOrderCursor = page.nextCursor;
    } while (fixedOrderCursor !== undefined);
    expect(fixedOrderPages.map((page) => page.items.length)).toEqual([200, 200, 1]);
    const fixedOrderItems = fixedOrderPages.flatMap((page) => page.items);
    expect(fixedOrderItems.map((item) => item.id)).toEqual(fixedOrderIds);
    expect(fixedOrderItems.map((item) => item.revision)).toEqual(fixedOrderIds.map(() => 1));
    expect(fixedOrderItems.map((item) => item.name)).toEqual(reverseNames);
    expect(fixedOrderItems.map((item) => item.name)).not.toEqual([...reverseNames].sort());
    expect(fixedOrderPages.map((page) => page.snapshotDigest)).toEqual(
      fixedOrderPages.map(() => fixedOrderPages[0]?.snapshotDigest),
    );
  });

  it("preserves accepted storage errors and safely normalizes unknown Store failures", async () => {
    const owner = fixture.owners.ownerA;
    const codec = createStoredRecordCodec();
    const corruptHarness = makeStore(null, async () => {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    });
    await expectCode(makeService(owner, corruptHarness.store, codec).list({ filter: {}, limit: 1 }), "STORAGE_CORRUPT");

    const rawMarker = "private:raw-store-cause";
    const unknownHarness = makeStore(null, async () => {
      throw new Error(rawMarker);
    });
    await expectCode(makeService(owner, unknownHarness.store, codec).list({ filter: {}, limit: 1 }), "STORAGE_UNAVAILABLE");
  });

  it("executes the fixture invalid oracle without issuing a second Store list", async () => {
    for (const invalidCase of fixture.invalidCases) {
      const owner = fixture.owners.ownerA;
      const codec = createStoredRecordCodec();
      const live = makeLiveRecord(owner, "valid", 1, Object.freeze({
        name: "Valid",
        enabled: true,
        privateBody: "private:invalid-oracle",
      }));
      let queryCodec = makeQueryCodec();
      let listInput: { filter: Readonly<ModelFilter>; limit: number; cursor?: string } = { filter: { enabled: true }, limit: 1 };
      let response: (
        input: unknown,
        call: number,
      ) => Promise<StablePage<StoredEnvelope<AdminStoredRecord<"model", ModelDefinition>>>> = () =>
        Promise.resolve(makePage(owner, codec, [live], "invalid"));

      switch (invalidCase.variant) {
        case "extra-key":
          listInput = { filter: { enabled: true, extra: true } as unknown as ModelFilter, limit: 1 };
          break;
        case "accessor": {
          const accessorFilter: object = {};
          Object.defineProperty(accessorFilter, "enabled", { enumerable: true, get: () => true });
          listInput = { filter: accessorFilter as ModelFilter, limit: 1 };
          break;
        }
        case "proxy-throw":
          listInput = { filter: new Proxy({}, { getPrototypeOf: () => { throw new Error("private:proxy"); } }) as ModelFilter, limit: 1 };
          break;
        case "cycle": {
          const cyclic: { self?: unknown } = {};
          cyclic.self = cyclic;
          queryCodec = makeQueryCodec({ parseFilter: () => cyclic as unknown as ModelFilter });
          break;
        }
        case "unsafe-value":
          queryCodec = makeQueryCodec({ parseFilter: () => new Date() as unknown as ModelFilter });
          break;
        case "limit-zero":
          listInput = { filter: {}, limit: 0 };
          break;
        case "limit-over-max":
          listInput = { filter: {}, limit: 201 };
          break;
        case "cursor-empty":
          listInput = { filter: {}, limit: 1, cursor: "" };
          break;
        case "cursor-control":
          listInput = { filter: {}, limit: 1, cursor: "opaque\u0000token" };
          break;
        case "cursor-over-max":
          listInput = { filter: {}, limit: 1, cursor: "x".repeat(4097) };
          break;
        case "filter-bytes-nondeterministic": {
          let calls = 0;
          queryCodec = makeQueryCodec({ canonicalFilterBytes: () => utf8(`filter-${calls++}`) });
          break;
        }
        case "filter-bytes-oversize":
          queryCodec = makeQueryCodec({ maxCanonicalFilterBytes: 2, canonicalFilterBytes: () => new Uint8Array(3).fill(1) });
          break;
        case "summary-bytes-nondeterministic": {
          let calls = 0;
          queryCodec = makeQueryCodec({ canonicalSummaryBytes: () => utf8(`summary-${calls++}`) });
          break;
        }
        case "summary-bytes-oversize":
          queryCodec = makeQueryCodec({ maxCanonicalSummaryBytes: 2, canonicalSummaryBytes: () => new Uint8Array(3).fill(1) });
          break;
        case "matches-non-boolean":
          queryCodec = makeQueryCodec({ matches: () => "true" as unknown as boolean });
          break;
        case "owner-mismatch":
        case "kind-mismatch":
        case "filter-mismatch":
        case "summary-schema-mismatch":
        case "store-codec-mismatch":
        case "window-mismatch":
        case "tamper":
        case "expired":
        case "restart":
        case "sequential-replay":
        case "concurrent-replay":
          listInput = { filter: {}, limit: 1, cursor: "opaque-invalid-binding" };
          response = () => Promise.reject(createRuntimeHostError("CURSOR_INVALID"));
          break;
        case "page-order-invalid": {
          const later = makeLiveRecord(owner, "z", 1, Object.freeze({ name: "Later", enabled: true, privateBody: "private:z" }));
          const earlier = makeLiveRecord(owner, "a", 1, Object.freeze({ name: "Earlier", enabled: true, privateBody: "private:a" }));
          response = () => Promise.resolve(makePage(owner, codec, [later, earlier], "bad-order"));
          break;
        }
        case "page-digest-invalid":
          response = () => Promise.resolve(Object.freeze({
            items: Object.freeze([makeEnvelope(owner, codec, live)]),
            snapshotDigest: "not-a-digest",
          }));
          break;
        case "snapshot-binding-invalid": {
          const foreign = makeLiveRecord(fixture.owners.ownerB, "foreign", 1, Object.freeze({
            name: "Foreign",
            enabled: true,
            privateBody: "private:foreign-snapshot",
          }));
          response = () => Promise.resolve(Object.freeze({
            items: Object.freeze([makeEnvelope(owner, codec, foreign)]),
            snapshotDigest: sha256Digest(utf8("page:bad-binding")),
          }));
          break;
        }
        default:
          throw new Error(`unhandled fixture variant ${invalidCase.variant}`);
      }

      const harness = makeStore(null, async (input, call) => response(input, call));
      const service = makeService(owner, harness.store, codec, queryCodec);
      await expectCode(service.list(listInput), invalidCase.expectedCode);
      expect(harness.listInputs).toHaveLength(invalidCase.expectedStoreCalls);
    }

    // ACT-ITEM-06-003-A: independent filter/summary registration ceilings
    {
      const owner = fixture.owners.ownerA;
      const codec = createStoredRecordCodec();
      const live = makeLiveRecord(owner, "bound-live", 1, Object.freeze({
        name: "Bound",
        enabled: true,
        privateBody: "private:summary-bound",
      }));
      const secondLive = makeLiveRecord(owner, "bound-live-2", 1, Object.freeze({
        name: "Bound Two",
        enabled: true,
        privateBody: "private:summary-bound-2",
      }));

      const acceptedCodec = makeQueryCodec({
        maxCanonicalFilterBytes: 65_536,
        maxCanonicalSummaryBytes: 524_288,
      });
      const acceptedHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-ok"));
      const acceptedService = makeService(owner, acceptedHarness.store, codec, acceptedCodec);
      const acceptedPage = await acceptedService.list({ filter: {}, limit: 1 });
      expect(acceptedPage.items.map((item) => item.id)).toEqual(["bound-live"]);
      expect(Object.isFrozen(acceptedPage)).toBe(true);
      expect(Object.isFrozen(acceptedPage.items)).toBe(true);
      expect(Object.isFrozen(acceptedPage.items[0])).toBe(true);
      expect(acceptedHarness.listInputs).toHaveLength(1);

      let exactSummaryCalls = 0;
      const exactBytes = new Uint8Array(524_288);
      exactBytes.fill(0x5a);
      const exactHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-exact"));
      const exactService = makeService(owner, exactHarness.store, codec, makeQueryCodec({
        maxCanonicalFilterBytes: 65_536,
        maxCanonicalSummaryBytes: 524_288,
        projectSummary: (snapshot) => Object.freeze({
          id: snapshot.ref.id,
          revision: snapshot.ref.revision,
          name: snapshot.value.name,
        }),
        canonicalSummaryBytes: () => {
          exactSummaryCalls += 1;
          const copy = new Uint8Array(exactBytes.byteLength);
          copy.set(exactBytes);
          return copy;
        },
      }));
      const exactPage = await exactService.list({ filter: {}, limit: 1 });
      expect(exactPage.items).toHaveLength(1);
      expect(exactPage.items[0]).toEqual({ id: "bound-live", revision: 1, name: "Bound" });
      expect(Object.isFrozen(exactPage)).toBe(true);
      expect(Object.isFrozen(exactPage.items)).toBe(true);
      expect(Object.isFrozen(exactPage.items[0])).toBe(true);
      expect(exactSummaryCalls).toBe(2);
      expect(exactHarness.listInputs).toHaveLength(1);

      const oversizeHarness = makeStore(null, async () => makePage(owner, codec, [live, secondLive], "summary-bound-oversize"));
      let oversizeProjects = 0;
      let oversizeCanonicalCalls = 0;
      const oversizeService = makeService(owner, oversizeHarness.store, codec, makeQueryCodec({
        maxCanonicalFilterBytes: 65_536,
        maxCanonicalSummaryBytes: 524_288,
        projectSummary: (snapshot) => {
          oversizeProjects += 1;
          return Object.freeze({
            id: snapshot.ref.id,
            revision: snapshot.ref.revision,
            name: snapshot.value.name,
          });
        },
        canonicalSummaryBytes: () => {
          oversizeCanonicalCalls += 1;
          return new Uint8Array(524_289).fill(1);
        },
      }));
      let oversizeFailure: unknown;
      try {
        await oversizeService.list({ filter: {}, limit: 2 });
      } catch (error) {
        oversizeFailure = error;
      }
      expect(oversizeFailure).toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(oversizeHarness.listInputs).toHaveLength(1);
      expect(oversizeProjects).toBe(1);
      expect(oversizeCanonicalCalls).toBe(2);

      const rejectSummaryHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-reject-summary"));
      expect(() => makeService(
        owner,
        rejectSummaryHarness.store,
        codec,
        makeQueryCodec({ maxCanonicalSummaryBytes: 524_289 }),
      )).toThrow(expect.objectContaining({ code: "CONTRACT_MISMATCH" }));
      expect(rejectSummaryHarness.listInputs).toHaveLength(0);

      const rejectFilterHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-reject-filter"));
      expect(() => makeService(
        owner,
        rejectFilterHarness.store,
        codec,
        makeQueryCodec({
          maxCanonicalFilterBytes: 65_537,
          maxCanonicalSummaryBytes: 524_288,
        }),
      )).toThrow(expect.objectContaining({ code: "CONTRACT_MISMATCH" }));
      expect(rejectFilterHarness.listInputs).toHaveLength(0);

      const filterCeilingHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-filter-ceiling"));
      const filterCeilingService = makeService(owner, filterCeilingHarness.store, codec, makeQueryCodec({
        maxCanonicalFilterBytes: 65_536,
        maxCanonicalSummaryBytes: 256,
      }));
      const filterCeilingPage = await filterCeilingService.list({ filter: {}, limit: 1 });
      expect(filterCeilingPage.items.map((item) => item.id)).toEqual(["bound-live"]);
      expect(filterCeilingHarness.listInputs).toHaveLength(1);

      const unsafeHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-unsafe"));
      await expectCode(
        makeService(owner, unsafeHarness.store, codec, makeQueryCodec({
          maxCanonicalFilterBytes: 65_536,
          maxCanonicalSummaryBytes: 524_288,
          projectSummary: () => new Date() as unknown as ModelSummary,
        })).list({ filter: {}, limit: 1 }),
        "CONTRACT_MISMATCH",
      );
      expect(unsafeHarness.listInputs).toHaveLength(1);

      const mismatchHarness = makeStore(null, async () => makePage(owner, codec, [live], "summary-bound-mismatch"));
      let mismatchCalls = 0;
      await expectCode(
        makeService(owner, mismatchHarness.store, codec, makeQueryCodec({
          maxCanonicalFilterBytes: 65_536,
          maxCanonicalSummaryBytes: 524_288,
          canonicalSummaryBytes: () => utf8(`summary-mismatch-${mismatchCalls++}`),
        })).list({ filter: {}, limit: 1 }),
        "CONTRACT_MISMATCH",
      );
      expect(mismatchHarness.listInputs).toHaveLength(1);
      expect(mismatchCalls).toBe(2);
    }
  });
});
