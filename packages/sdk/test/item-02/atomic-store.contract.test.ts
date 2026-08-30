import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import { createRuntimeHostError } from "../../src/host/errors.js";
import type {
  CanonicalStoreCodec,
  OwnerScope,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import type { AtomicCommitFingerprintInput } from "../../src/storage/atomic-store.js";

type Digest = `sha256:${string}`;

type TestValue = Readonly<{
  label: string;
  rank: number;
}>;

type FixtureCommit = Readonly<{
  caseId: string;
  kind: string;
  id: string;
  expectedRevision: number;
  value: TestValue | null;
  valueBytesBase64: string | null;
  valueDigest: Digest | null;
  leaseKey: string | null;
  leaseFence: string | null;
  preimage: string;
  inputFingerprint: Digest;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  cursorEpoch: Digest;
  owners: Readonly<{ ownerA: OwnerScope; ownerB: OwnerScope }>;
  codec: Readonly<{ codecId: string; codecVersion: number }>;
  commitOracles: readonly FixtureCommit[];
  snapshotOracle: Readonly<{
    queryFingerprint: Digest;
    rows: readonly Readonly<{ id: string; revision: number; valueDigest: Digest }>[];
    preimage: string;
    snapshotDigest: Digest;
    firstCursorPreimage: string;
    firstCursor: string;
  }>;
  schedule: readonly Readonly<{
    stepId: string;
    operation: string;
    owner: string;
    commandRef: string;
    expected: string;
  }>[];
  negativeCases: readonly Readonly<{
    caseId: string;
    mutation: Readonly<{ type: string }>;
    expectedCode: string;
  }>[];
}>;

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/atomic-cas-v1.json", import.meta.url), "utf8"),
) as Fixture;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ALPHA: TestValue = Object.freeze({ label: "alpha", rank: 1 });
const BETA: TestValue = Object.freeze({ label: "beta", rank: 2 });
const FALLBACK_DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Digest;

function nodeHex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

function nodeDigest(input: string | Uint8Array): Digest {
  return `sha256:${nodeHex(input)}` as Digest;
}

const LARGE_BYTES = (() => {
  const bytes = new Uint8Array(1_048_576);
  bytes[0] = 0x41;
  return bytes;
})();
const LARGE_VALUE_DIGEST = nodeDigest(LARGE_BYTES);

function assertClosedTestValue(input: unknown): TestValue {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new TypeError("test-value");
  }
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== 2 || !ownKeys.includes("label") || !ownKeys.includes("rank")) {
    throw new TypeError("test-value");
  }
  const label = Object.getOwnPropertyDescriptor(input, "label");
  const rank = Object.getOwnPropertyDescriptor(input, "rank");
  if (
    !label ||
    !rank ||
    !("value" in label) ||
    !("value" in rank) ||
    label.enumerable !== true ||
    rank.enumerable !== true ||
    typeof label.value !== "string" ||
    !Number.isInteger(rank.value)
  ) {
    throw new TypeError("test-value");
  }
  return Object.freeze({ label: label.value, rank: rank.value });
}

function testValueBytes(input: TestValue): Uint8Array {
  const value = assertClosedTestValue(input);
  return encoder.encode(`{"label":${JSON.stringify(value.label)},"rank":${value.rank}}`);
}

type CodecMode = "good" | "throw" | "nondeterministic" | "not-bytes" | "oversize" | "bad-roundtrip" | "bad-decode" | "bad-reencode";

function makeCodec(mode: CodecMode = "good", version = fixture.codec.codecVersion): CanonicalStoreCodec<TestValue> {
  let encodeCount = 0;
  const codec = {
    codecId: fixture.codec.codecId,
    codecVersion: version,
    encode(value: Readonly<TestValue>): Uint8Array {
      encodeCount += 1;
      if (mode === "throw") {
        throw new Error("codec failure");
      }
      if (mode === "not-bytes") {
        return new Uint16Array([1]) as unknown as Uint8Array;
      }
      if (mode === "oversize") {
        return new Uint8Array(1_048_577);
      }
      if (mode === "nondeterministic") {
        return encoder.encode(encodeCount % 2 === 0 ? "second" : "first");
      }
      if (mode === "bad-reencode") {
        return encoder.encode("not-canonical");
      }
      return testValueBytes(assertClosedTestValue(value));
    },
    decode(bytes: Uint8Array): Readonly<TestValue> {
      if (mode === "bad-decode") {
        return null as unknown as TestValue;
      }
      const parsed: unknown = JSON.parse(decoder.decode(bytes));
      const value = assertClosedTestValue(parsed);
      if (mode === "bad-roundtrip") {
        return Object.freeze({ label: `${value.label}-changed`, rank: value.rank });
      }
      return value;
    },
  };
  return codec;
}

function makeLargeCodec(): CanonicalStoreCodec<TestValue> {
  return {
    codecId: fixture.codec.codecId,
    codecVersion: fixture.codec.codecVersion,
    encode: () => new Uint8Array(LARGE_BYTES),
    decode: () => ALPHA,
  };
}

function ownerDigest(owner: OwnerScope): Digest {
  const preimage = `prologue-owner-namespace-v1\0{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
  return nodeDigest(preimage);
}

type CommandInput = Readonly<{
  owner?: OwnerScope;
  kind?: string;
  id?: string;
  expectedRevision?: number;
  value?: TestValue | null;
  codec?: CanonicalStoreCodec<TestValue>;
  idempotencyKey: string;
  leaseKey?: string;
  leaseFence?: bigint;
  inputFingerprint?: Digest;
  oracleValueDigest?: Digest;
}>;

function fingerprintInput(input: CommandInput): AtomicCommitFingerprintInput<TestValue> {
  const base = {
    owner: input.owner ?? fixture.owners.ownerA,
    kind: input.kind ?? fixture.codec.codecId,
    id: input.id ?? "record-a",
    expectedRevision: input.expectedRevision ?? 0,
    value: input.value === undefined ? ALPHA : input.value,
    codec: input.codec ?? makeCodec(),
  };
  if (input.leaseKey !== undefined || input.leaseFence !== undefined) {
    return {
      ...base,
      leaseKey: input.leaseKey as string,
      leaseFence: input.leaseFence as bigint,
    } as AtomicCommitFingerprintInput<TestValue>;
  }
  return base as AtomicCommitFingerprintInput<TestValue>;
}

function oracleFingerprint(input: AtomicCommitFingerprintInput<TestValue>, explicitValueDigest?: Digest): Digest {
  const valueDigest = input.value === null
    ? null
    : explicitValueDigest ?? nodeDigest(testValueBytes(input.value as TestValue));
  const lease = input as AtomicCommitFingerprintInput<TestValue> & {
    leaseKey?: string;
    leaseFence?: bigint;
  };
  const leaseKey = lease.leaseKey === undefined ? "null" : JSON.stringify(lease.leaseKey);
  const leaseFence = lease.leaseFence === undefined ? "null" : JSON.stringify(lease.leaseFence.toString(10));
  const canonicalJson =
    `{"ownerDigest":${JSON.stringify(ownerDigest(input.owner))},` +
    `"kind":${JSON.stringify(input.kind)},` +
    `"id":${JSON.stringify(input.id)},` +
    `"expectedRevision":${input.expectedRevision},` +
    `"codecId":${JSON.stringify(input.codec.codecId)},` +
    `"codecVersion":${input.codec.codecVersion},` +
    `"valueDigest":${valueDigest === null ? "null" : JSON.stringify(valueDigest)},` +
    `"leaseKey":${leaseKey},` +
    `"leaseFence":${leaseFence}}`;
  return nodeDigest(`prologue-atomic-commit-v1\0${canonicalJson}`);
}

function makeCommand(input: CommandInput): StoreCommit<TestValue> {
  const commandInput = fingerprintInput(input);
  const inputFingerprint = input.inputFingerprint ?? oracleFingerprint(commandInput, input.oracleValueDigest);
  return Object.freeze({
    ...commandInput,
    idempotencyKey: input.idempotencyKey,
    inputFingerprint,
  }) as StoreCommit<TestValue>;
}

function fixtureCommand(caseId: string, idempotencyKey: string): StoreCommit<TestValue> {
  const oracle = fixture.commitOracles.find((candidate) => candidate.caseId === caseId);
  if (!oracle) {
    throw new Error("fixture command missing");
  }
  return makeCommand({
    kind: oracle.kind,
    id: oracle.id,
    expectedRevision: oracle.expectedRevision,
    value: oracle.value,
    idempotencyKey,
    inputFingerprint: oracle.inputFingerprint,
  });
}

function listInput(input: Readonly<{
  owner?: OwnerScope;
  kind?: string;
  queryFingerprint?: Digest;
  limit?: number;
  cursor?: string;
  codec?: CanonicalStoreCodec<TestValue>;
}> = {}): StoreList<TestValue> {
  const base = {
    owner: input.owner ?? fixture.owners.ownerA,
    kind: input.kind ?? fixture.codec.codecId,
    queryFingerprint: input.queryFingerprint ?? fixture.snapshotOracle.queryFingerprint,
    limit: input.limit ?? 200,
    codec: input.codec ?? makeCodec(),
  };
  return input.cursor === undefined ? base : { ...base, cursor: input.cursor };
}

function kernel(input: Readonly<{
  cursorEpoch?: Digest;
  assertCurrentFence?: (input: Readonly<{ owner: OwnerScope; key: string; fence: bigint }>) => void;
}> = {}) {
  return createAtomicStoreKernel({
    cursorEpoch: input.cursorEpoch ?? fixture.cursorEpoch,
    ...(input.assertCurrentFence === undefined ? {} : { assertCurrentFence: input.assertCurrentFence }),
  });
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<Readonly<{ code: string; currentRevision?: number }>> {
  try {
    await promise;
  } catch (error) {
    expect(error).toMatchObject({ code, message: code });
    expect(Object.isFrozen(error)).toBe(true);
    expect((error as { cause?: unknown }).cause).toBeUndefined();
    return error as Readonly<{ code: string; currentRevision?: number }>;
  }
  throw new Error(`expected ${code}`);
}

function expectFactoryCode(input: unknown, code = "RUNTIME_OPTIONS_INVALID"): void {
  try {
    createAtomicStoreKernel(input as Parameters<typeof createAtomicStoreKernel>[0]);
  } catch (error) {
    expect(error).toMatchObject({ code, message: code });
    expect(Object.isFrozen(error)).toBe(true);
    return;
  }
  throw new Error(`expected ${code}`);
}

function requireCursor(page: StablePage<StoredEnvelope<TestValue>>): string {
  expect(page.nextCursor).toMatch(/^atomic-cursor:[a-f0-9]{64}$/);
  return page.nextCursor as string;
}

function numberId(prefix: string, value: number): string {
  return `${prefix}-${String(value).padStart(4, "0")}`;
}

test("CASE-01 fixture create/get uses Node oracle and immutable envelopes", async () => {
  expect(Object.keys(fixture)).toEqual([
    "schemaVersion",
    "fixtureId",
    "cursorEpoch",
    "owners",
    "codec",
    "commitOracles",
    "snapshotOracle",
    "schedule",
    "negativeCases",
  ]);
  expect(fixture.schemaVersion).toBe(1);
  expect(fixture.fixtureId).toBe("FX-ITEM-02-003");
  expect(ownerDigest(fixture.owners.ownerA)).toBe("sha256:89bab4c7c04384715e4db07d5ab30538328f7cf632446b2a5c6e10b6c37b7e1d");
  for (const oracle of fixture.commitOracles) {
    expect(nodeDigest(oracle.preimage)).toBe(oracle.inputFingerprint);
    if (oracle.valueBytesBase64 !== null) {
      const bytes = new Uint8Array(Buffer.from(oracle.valueBytesBase64, "base64"));
      expect(nodeDigest(bytes)).toBe(oracle.valueDigest);
    }
  }
  expect(nodeDigest(fixture.snapshotOracle.preimage)).toBe(fixture.snapshotOracle.snapshotDigest);
  expect(`atomic-cursor:${nodeHex(fixture.snapshotOracle.firstCursorPreimage)}`).toBe(fixture.snapshotOracle.firstCursor);

  const store = kernel();
  const create = fixtureCommand("COMMIT-001", "case01-create");
  const withoutControls = (() => {
    const { idempotencyKey: _idempotencyKey, inputFingerprint: _inputFingerprint, ...rest } = create;
    return rest as AtomicCommitFingerprintInput<TestValue>;
  })();
  expect(oracleFingerprint(withoutControls)).toBe(create.inputFingerprint);
  expect(computeAtomicCommitFingerprint(withoutControls)).toBe(create.inputFingerprint);
  const receipt = await store.commit(create);
  expect(receipt).toEqual({
    ref: { kind: fixture.codec.codecId, id: "record-a", revision: 1 },
    previousRevision: 0,
    revision: 1,
    inputFingerprint: fixture.commitOracles[0]?.inputFingerprint,
    valueDigest: fixture.commitOracles[0]?.valueDigest,
  });
  const envelope = await store.get({
    owner: fixture.owners.ownerA,
    kind: fixture.codec.codecId,
    id: "record-a",
    codec: makeCodec(),
  });
  expect(envelope).not.toBeNull();
  expect(envelope).toMatchObject({
    ownerDigest: ownerDigest(fixture.owners.ownerA),
    codecVersion: 1,
    value: ALPHA,
    valueDigest: fixture.commitOracles[0]?.valueDigest,
    ref: { kind: fixture.codec.codecId, id: "record-a", revision: 1 },
  });
  expect(Object.isFrozen(envelope)).toBe(true);
  expect(Object.isFrozen(envelope?.ref)).toBe(true);
  expect(Object.isFrozen(envelope?.value)).toBe(true);
});

test("CASE-02 update, delete, get and recreate retain monotonic revisions", async () => {
  const store = kernel();
  await store.commit(fixtureCommand("COMMIT-001", "case02-create"));
  const update = await store.commit(fixtureCommand("COMMIT-002", "case02-update"));
  const deleted = await store.commit(fixtureCommand("COMMIT-003", "case02-delete"));
  expect(update.revision).toBe(2);
  expect(deleted).toMatchObject({ revision: 3, previousRevision: 2, valueDigest: null });
  expect(await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toBeNull();
  const recreate = await store.commit(makeCommand({
    idempotencyKey: "case02-recreate",
    expectedRevision: 3,
    value: ALPHA,
  }));
  expect(recreate).toMatchObject({ revision: 4, previousRevision: 3, valueDigest: fixture.commitOracles[0]?.valueDigest });
});

test("CASE-03 same expected revision has one FIFO CAS winner and one structured conflict", async () => {
  const store = kernel();
  await store.commit(fixtureCommand("COMMIT-001", "case03-create"));
  const alpha = makeCommand({ idempotencyKey: "case03-alpha", expectedRevision: 1, value: ALPHA });
  const beta = makeCommand({ idempotencyKey: "case03-beta", expectedRevision: 1, value: BETA });
  const results = await Promise.allSettled([store.commit(alpha), store.commit(beta)]);
  expect(results[0]).toMatchObject({ status: "fulfilled", value: { revision: 2, inputFingerprint: alpha.inputFingerprint } });
  expect(results[1]).toMatchObject({ status: "rejected", reason: { code: "REVISION_CONFLICT", currentRevision: 2 } });
  const current = await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() });
  expect(current).toMatchObject({ ref: { revision: 2 }, value: ALPHA });
  const betaRetry = makeCommand({
    idempotencyKey: beta.idempotencyKey,
    expectedRevision: 2,
    value: BETA,
  });
  const retry = await store.commit(betaRetry);
  expect(retry).toMatchObject({ revision: 3, inputFingerprint: betaRetry.inputFingerprint });
  expect(await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toMatchObject({ ref: { revision: 3 }, value: BETA });
});

test("CASE-04 full retained A-B-A replay returns A without a new fence or mutation", async () => {
  let acceptedFence = 7n;
  let fenceCalls = 0;
  const store = kernel({
    assertCurrentFence: ({ fence }) => {
      fenceCalls += 1;
      if (fence !== acceptedFence) {
        throw createRuntimeHostError("LEASE_LOST");
      }
    },
  });
  const first = makeCommand({ idempotencyKey: "case04-a", expectedRevision: 0, value: ALPHA, leaseKey: "lease-a", leaseFence: 7n });
  const firstReceipt = await store.commit(first);
  const second = makeCommand({ idempotencyKey: "case04-b", expectedRevision: 1, value: BETA, leaseKey: "lease-a", leaseFence: 7n });
  await store.commit(second);
  acceptedFence = 8n;
  const replay = await store.commit(first);
  expect(replay).toEqual(firstReceipt);
  expect(fenceCalls).toBe(2);
  const current = await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() });
  expect(current).toMatchObject({ ref: { revision: 2 }, value: BETA });
});

test("CASE-05 idempotency conflict follows a bad fingerprint safe-deny", async () => {
  const store = kernel();
  await store.commit(fixtureCommand("COMMIT-001", "case05-key"));
  await expectCode(store.commit(makeCommand({
    idempotencyKey: "case05-key",
    expectedRevision: 1,
    value: BETA,
  })), "IDEMPOTENCY_CONFLICT");
  await expectCode(store.commit(makeCommand({
    idempotencyKey: "case05-key",
    expectedRevision: 1,
    value: BETA,
    inputFingerprint: fixture.commitOracles[0]?.inputFingerprint as Digest,
  })), "RUNTIME_OPTIONS_INVALID");
  const current = await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() });
  expect(current).toMatchObject({ ref: { revision: 1 }, value: ALPHA });
});

test("CASE-06 source, codec and output mutation cannot alter stored facts", async () => {
  const store = kernel();
  const source = { label: "alpha", rank: 1 };
  const codec = makeCodec() as { codecId: string; codecVersion: number; encode: (value: Readonly<TestValue>) => Uint8Array; decode: (bytes: Uint8Array) => Readonly<TestValue> };
  const command = makeCommand({ idempotencyKey: "case06-create", value: source, codec });
  const pending = store.commit(command);
  source.label = "changed";
  codec.encode = () => encoder.encode("changed-codec");
  await pending;
  const envelope = await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() });
  expect(envelope?.value).toEqual(ALPHA);
  expect(() => {
    (envelope?.value as { label: string }).label = "forbidden";
  }).toThrow();
  expect(() => {
    (envelope?.ref as { revision: number }).revision = 99;
  }).toThrow();
  await store.commit(makeCommand({ idempotencyKey: "case06-second", id: "record-b", expectedRevision: 0, value: BETA }));
  const page = await store.list(listInput({ limit: 1 }));
  expect(() => {
    (page.items as StoredEnvelope<TestValue>[]).push(page.items[0] as StoredEnvelope<TestValue>);
  }).toThrow();
  expect(() => {
    (page.items[0]?.value as { label: string }).label = "forbidden-page-value";
  }).toThrow();
  expect(() => {
    (page.items[0]?.ref as { revision: number }).revision = 99;
  }).toThrow();
  const freshPage = await store.list(listInput({ limit: 200 }));
  expect(freshPage.items.map((item) => [item.ref.id, item.ref.revision, item.value])).toEqual([
    ["record-a", 1, ALPHA],
    ["record-b", 1, BETA],
  ]);
  const next = await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() });
  expect(next).toMatchObject({ value: ALPHA, ref: { revision: 1 } });

  let getterCalls = 0;
  const accessorValue = {};
  Object.defineProperty(accessorValue, "label", { enumerable: true, get: () => { getterCalls += 1; return "alpha"; } });
  Object.defineProperty(accessorValue, "rank", { enumerable: true, value: 1 });
  await expectCode(store.commit({
    owner: fixture.owners.ownerA,
    kind: fixture.codec.codecId,
    id: "accessor-value",
    expectedRevision: 0,
    value: accessorValue as unknown as TestValue,
    codec: makeCodec(),
    idempotencyKey: "case06-accessor",
    inputFingerprint: FALLBACK_DIGEST,
  }), "RUNTIME_OPTIONS_INVALID");
  expect(getterCalls).toBe(0);
});

test("CASE-07 owner isolation includes ledger and cursor binding", async () => {
  const store = kernel();
  await store.commit(fixtureCommand("COMMIT-001", "same-idempotency"));
  expect(await store.get({ owner: fixture.owners.ownerB, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toBeNull();
  const ownerBReceipt = await store.commit(makeCommand({
    owner: fixture.owners.ownerB,
    idempotencyKey: "same-idempotency",
    expectedRevision: 0,
    value: BETA,
  }));
  expect(ownerBReceipt.revision).toBe(1);
  await store.commit(makeCommand({ idempotencyKey: "case07-b", id: "record-b", expectedRevision: 0, value: BETA }));
  const first = await store.list(listInput({ limit: 1 }));
  const cursor = requireCursor(first);
  await expectCode(store.list(listInput({ owner: fixture.owners.ownerB, limit: 1, cursor })), "CURSOR_INVALID");
  const continuation = await store.list(listInput({ limit: 200, cursor }));
  expect(continuation.items.map((item) => item.ref.id)).toEqual(["record-b"]);
});

test("CASE-08 lease validation runs before publication and retained replay bypasses it", async () => {
  const fenced = makeCommand({
    idempotencyKey: "case08-fenced",
    expectedRevision: 0,
    value: ALPHA,
    leaseKey: "lease-a",
    leaseFence: 3n,
  });
  await expectCode(kernel().commit(fenced), "LEASE_LOST");

  const rawThrowStore = kernel({
    assertCurrentFence: () => { throw new Error("unclassified fence failure"); },
  });
  await expectCode(rawThrowStore.commit(fenced), "STORAGE_UNAVAILABLE");
  expect(await rawThrowStore.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toBeNull();

  const clockUnsafeStore = kernel({
    assertCurrentFence: () => { throw createRuntimeHostError("CLOCK_UNSAFE", { safeRef: "lease-a" }); },
  });
  const clockUnsafe = await expectCode(clockUnsafeStore.commit(fenced), "CLOCK_UNSAFE");
  expect((clockUnsafe as { safeRef?: string }).safeRef).toBe("lease-a");
  expect((clockUnsafe as { cause?: unknown }).cause).toBeUndefined();

  let calls = 0;
  let currentFence = 4n;
  const store = kernel({
    assertCurrentFence: ({ fence }) => {
      calls += 1;
      if (fence !== currentFence) {
        throw createRuntimeHostError("LEASE_LOST");
      }
    },
  });
  await expectCode(store.commit(fenced), "LEASE_LOST");
  currentFence = 3n;
  const accepted = await store.commit(fenced);
  expect(accepted).toMatchObject({ revision: 1, leaseFence: 3n });
  expect(calls).toBe(2);
  currentFence = 99n;
  expect(await store.commit(fenced)).toEqual(accepted);
  expect(calls).toBe(2);
});

test("CASE-09 fixed raw ordering ignores insertion order and accepts changed continuation limits", async () => {
  const store = kernel();
  for (let index = 400; index >= 0; index -= 1) {
    await store.commit(makeCommand({
      idempotencyKey: `case09-${index}`,
      id: numberId("row", index),
      expectedRevision: 0,
      value: Object.freeze({ label: `value-${index}`, rank: index }),
    }));
  }
  const first = await store.list(listInput({ limit: 137 }));
  const second = await store.list(listInput({ limit: 200, cursor: requireCursor(first) }));
  const third = await store.list(listInput({ limit: 200, cursor: requireCursor(second) }));
  expect([first.items.length, second.items.length, third.items.length]).toEqual([137, 200, 64]);
  expect(first.items[0]?.ref.id).toBe("row-0000");
  expect(first.items.at(-1)?.ref.id).toBe("row-0136");
  expect(second.items[0]?.ref.id).toBe("row-0137");
  expect(third.items.at(-1)?.ref.id).toBe("row-0400");
  expect(new Set([first.snapshotDigest, second.snapshotDigest, third.snapshotDigest]).size).toBe(1);
  expect(third.nextCursor).toBeUndefined();
});

test("CASE-10 frozen windows preserve old rows while live records mutate", async () => {
  const store = kernel();
  for (const [id, value] of [["record-a", ALPHA], ["record-b", BETA], ["record-c", ALPHA]] as const) {
    await store.commit(makeCommand({ idempotencyKey: `case10-${id}`, id, expectedRevision: 0, value }));
  }
  const first = await store.list(listInput({ limit: 1 }));
  const cursor = requireCursor(first);
  await store.commit(makeCommand({ idempotencyKey: "case10-update-before", id: "record-a", expectedRevision: 1, value: BETA }));
  await store.commit(makeCommand({ idempotencyKey: "case10-delete-at", id: "record-b", expectedRevision: 1, value: null }));
  await store.commit(makeCommand({ idempotencyKey: "case10-update-after", id: "record-c", expectedRevision: 1, value: BETA }));
  await store.commit(makeCommand({ idempotencyKey: "case10-insert-after", id: "record-d", expectedRevision: 0, value: ALPHA }));
  const oldContinuation = await store.list(listInput({ limit: 200, cursor }));
  expect(oldContinuation.snapshotDigest).toBe(first.snapshotDigest);
  expect(oldContinuation.items.map((item) => [item.ref.id, item.ref.revision, item.value])).toEqual([
    ["record-b", 1, BETA],
    ["record-c", 1, ALPHA],
  ]);
  const fresh = await store.list(listInput({ limit: 200 }));
  expect(fresh.items.map((item) => item.ref.id)).toEqual(["record-a", "record-c", "record-d"]);
  expect(fresh.items.map((item) => item.ref.revision)).toEqual([2, 2, 1]);
});

test("CASE-11 cursors are opaque, single-use, binding-aware, expiring and restart-local", async () => {
  const store = kernel();
  await store.commit(makeCommand({ idempotencyKey: "case11-a", id: "record-a", expectedRevision: 0, value: ALPHA }));
  await store.commit(makeCommand({ idempotencyKey: "case11-b", id: "record-b", expectedRevision: 0, value: BETA }));
  await store.commit(makeCommand({ idempotencyKey: "case11-c", id: "record-c", expectedRevision: 0, value: ALPHA }));
  const first = await store.list(listInput({ limit: 1 }));
  const cursor = requireCursor(first);
  await expectCode(store.list(listInput({ limit: 1, cursor: `${cursor}0` })), "CURSOR_INVALID");
  await expectCode(store.list(listInput({ owner: fixture.owners.ownerB, limit: 1, cursor })), "CURSOR_INVALID");
  await expectCode(store.list(listInput({ kind: "other.kind", limit: 1, cursor })), "CURSOR_INVALID");
  await expectCode(store.list(listInput({ queryFingerprint: FALLBACK_DIGEST, limit: 1, cursor })), "CURSOR_INVALID");
  await expectCode(store.list(listInput({ codec: makeCodec("good", 2), limit: 1, cursor })), "CURSOR_INVALID");
  const accepted = await store.list(listInput({ limit: 2, cursor }));
  expect(accepted.items.map((item) => item.ref.id)).toEqual(["record-b", "record-c"]);
  await expectCode(store.list(listInput({ limit: 1, cursor })), "CURSOR_INVALID");

  const concurrentFirst = await store.list(listInput({ limit: 1 }));
  const concurrentCursor = requireCursor(concurrentFirst);
  const concurrent = await Promise.allSettled([
    store.list(listInput({ limit: 200, cursor: concurrentCursor })),
    store.list(listInput({ limit: 200, cursor: concurrentCursor })),
  ]);
  expect(concurrent.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
  expect(concurrent.filter((entry) => entry.status === "rejected")).toHaveLength(1);

  const expiryFirst = await store.list(listInput({ limit: 1 }));
  const expiryCursor = requireCursor(expiryFirst);
  await store.commit(makeCommand({ idempotencyKey: "case11-expiry-row", kind: "test.expiry", id: "one", expectedRevision: 0, value: ALPHA }));
  for (let index = 0; index < 65; index += 1) {
    const page = await store.list(listInput({ kind: "test.expiry", limit: 200 }));
    expect(page.nextCursor).toBeUndefined();
  }
  await expectCode(store.list(listInput({ limit: 1, cursor: expiryCursor })), "CURSOR_INVALID");
  await expectCode(kernel({ cursorEpoch: FALLBACK_DIGEST }).list(listInput({ limit: 1, cursor: expiryCursor })), "CURSOR_INVALID");
});

test("CASE-12 upper layers can discard a raw page without changing the next raw tuple", async () => {
  const store = kernel();
  for (const [id, value] of [["record-a", ALPHA], ["record-b", BETA], ["record-c", ALPHA], ["record-d", BETA]] as const) {
    await store.commit(makeCommand({ idempotencyKey: `case12-${id}`, id, expectedRevision: 0, value }));
  }
  const pageDiscardedByUpperLayer = await store.list(listInput({ limit: 2 }));
  const cursor = requireCursor(pageDiscardedByUpperLayer);
  const nextRawPage = await store.list(listInput({ limit: 200, cursor }));
  expect(nextRawPage.items.map((item) => item.ref.id)).toEqual(["record-c", "record-d"]);
  expect(nextRawPage.nextCursor).toBeUndefined();
});

test("CASE-13 codec write failures safe-deny and read failures fail closed", async () => {
  const store = kernel();
  for (const mode of ["throw", "nondeterministic", "not-bytes", "oversize", "bad-roundtrip"] as const) {
    await expectCode(store.commit(makeCommand({
      idempotencyKey: `case13-${mode}`,
      id: `bad-${mode}`,
      expectedRevision: 0,
      value: ALPHA,
      codec: makeCodec(mode),
    })), "RUNTIME_OPTIONS_INVALID");
    expect(await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: `bad-${mode}`, codec: makeCodec() })).toBeNull();
  }
  await store.commit(makeCommand({ idempotencyKey: "case13-good", id: "record-a", expectedRevision: 0, value: ALPHA }));
  await expectCode(store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec("bad-decode") }), "STORAGE_CORRUPT");
  await expectCode(store.list(listInput({ limit: 1, codec: makeCodec("bad-reencode") })), "STORAGE_CORRUPT");
});

test("CASE-14 closed descriptors reject malformed inputs before callbacks or state", async () => {
  let fenceCalls = 0;
  const store = kernel({ assertCurrentFence: () => { fenceCalls += 1; } });
  const valid = makeCommand({
    idempotencyKey: "case14-valid",
    expectedRevision: 0,
    value: ALPHA,
    leaseKey: "lease-a",
    leaseFence: 1n,
  });
  const missing = { ...valid } as { id?: string } & Omit<StoreCommit<TestValue>, "id">;
  delete missing.id;
  await expectCode(store.commit(missing as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit({ ...valid, extra: true } as unknown as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  const symbolInput = { ...valid };
  Object.defineProperty(symbolInput, Symbol("extra"), { enumerable: true, value: true });
  await expectCode(store.commit(symbolInput as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(Object.create(valid) as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");

  let getterCalls = 0;
  const accessor = { ...valid };
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => { getterCalls += 1; return "record-a"; } });
  await expectCode(store.commit(accessor as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  expect(getterCalls).toBe(0);
  class CommandClass {
    readonly owner = fixture.owners.ownerA;
  }
  await expectCode(store.commit(new CommandClass() as unknown as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  const throwingProxy = new Proxy({ ...valid }, {
    getOwnPropertyDescriptor: () => { throw new Error("descriptor trap"); },
  });
  await expectCode(store.commit(throwingProxy as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");

  await expectCode(store.commit(makeCommand({
    owner: Object.freeze({ appId: "Invalid App", ownerSubjectId: "owner-a" }),
    idempotencyKey: "case14-owner",
    expectedRevision: 0,
    value: ALPHA,
  })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(makeCommand({ kind: "Invalid.Kind", idempotencyKey: "case14-kind", expectedRevision: 0, value: ALPHA })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(makeCommand({ id: "invalid id", idempotencyKey: "case14-id", expectedRevision: 0, value: ALPHA })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(makeCommand({ idempotencyKey: "case14-revision", expectedRevision: -1, value: ALPHA })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(makeCommand({ idempotencyKey: "case14-input-digest", expectedRevision: 0, value: ALPHA, inputFingerprint: "sha256:NOT-LOWERCASE" as Digest })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit({ ...valid, idempotencyKey: "case14-pair", leaseFence: undefined } as unknown as StoreCommit<TestValue>), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.commit(makeCommand({ idempotencyKey: "case14-fence-range", expectedRevision: 0, value: ALPHA, leaseKey: "lease-a", leaseFence: 18_446_744_073_709_551_616n })), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.list({ ...listInput(), limit: 0 }), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.list({ ...listInput(), limit: 201 }), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.list({ ...listInput(), queryFingerprint: "sha256:NOT-LOWERCASE" as Digest }), "RUNTIME_OPTIONS_INVALID");
  await expectCode(store.list({ ...listInput(), cursor: undefined } as unknown as StoreList<TestValue>), "CURSOR_INVALID");
  expectFactoryCode({ cursorEpoch: fixture.cursorEpoch, assertCurrentFence: undefined });
  expectFactoryCode({ cursorEpoch: fixture.cursorEpoch, unexpected: true });
  const factorySymbol = { cursorEpoch: fixture.cursorEpoch };
  Object.defineProperty(factorySymbol, Symbol("extra"), { enumerable: true, value: true });
  expectFactoryCode(factorySymbol);
  let factoryGetterCalls = 0;
  const factoryAccessor = { cursorEpoch: fixture.cursorEpoch };
  Object.defineProperty(factoryAccessor, "cursorEpoch", { enumerable: true, get: () => { factoryGetterCalls += 1; return fixture.cursorEpoch; } });
  expectFactoryCode(factoryAccessor);
  expect(factoryGetterCalls).toBe(0);
  expectFactoryCode({ cursorEpoch: fixture.cursorEpoch, assertCurrentFence: 1 });
  expect(fenceCalls).toBe(0);
  expect(await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toBeNull();

  let descriptorReads = 0;
  const snapshotTarget = { ...makeCommand({ idempotencyKey: "case14-snapshot", expectedRevision: 0, value: ALPHA }) };
  const snapshotProxy = new Proxy(snapshotTarget, {
    getOwnPropertyDescriptor(target, key) {
      descriptorReads += 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  await store.commit(snapshotProxy as StoreCommit<TestValue>);
  expect(descriptorReads).toBe(8);
});

test("CASE-15 fixed record, ledger and window capacities never evict retained state", async () => {
  const recordsStore = kernel();
  let firstRecord: StoreCommit<TestValue> | undefined;
  for (let index = 0; index < 4_096; index += 1) {
    const command = makeCommand({
      idempotencyKey: `case15-record-key-${index}`,
      id: numberId("record", index),
      expectedRevision: 0,
      value: ALPHA,
    });
    if (index === 0) {
      firstRecord = command;
    }
    await recordsStore.commit(command);
  }
  await expectCode(recordsStore.commit(makeCommand({
    idempotencyKey: "case15-record-overflow",
    id: "record-overflow",
    expectedRevision: 0,
    value: ALPHA,
  })), "STORAGE_UNAVAILABLE");
  expect(await recordsStore.commit(firstRecord as StoreCommit<TestValue>)).toMatchObject({ revision: 1 });
  expect(await recordsStore.commit(makeCommand({
    idempotencyKey: "case15-existing-update",
    id: "record-0000",
    expectedRevision: 1,
    value: BETA,
  }))).toMatchObject({ revision: 2, valueDigest: fixture.commitOracles[1]?.valueDigest });

  const ledgerStore = kernel();
  let firstLedger: StoreCommit<TestValue> | undefined;
  for (let index = 0; index < 8_192; index += 1) {
    const command = makeCommand({
      idempotencyKey: `case15-ledger-key-${index}`,
      id: "ledger-record",
      expectedRevision: index,
      value: index % 2 === 0 ? ALPHA : BETA,
    });
    if (index === 0) {
      firstLedger = command;
    }
    await ledgerStore.commit(command);
  }
  await expectCode(ledgerStore.commit(makeCommand({
    idempotencyKey: "case15-ledger-overflow",
    id: "ledger-record",
    expectedRevision: 8_192,
    value: ALPHA,
  })), "STORAGE_UNAVAILABLE");
  expect(await ledgerStore.commit(firstLedger as StoreCommit<TestValue>)).toMatchObject({ revision: 1 });

  const windowStore = kernel();
  await windowStore.commit(makeCommand({ idempotencyKey: "case15-window-a", id: "record-a", expectedRevision: 0, value: ALPHA }));
  await windowStore.commit(makeCommand({ idempotencyKey: "case15-window-b", id: "record-b", expectedRevision: 0, value: BETA }));
  const activeCursors: string[] = [];
  for (let index = 0; index < 32; index += 1) {
    activeCursors.push(requireCursor(await windowStore.list(listInput({ limit: 1 }))));
  }
  await expectCode(windowStore.list(listInput({ limit: 1 })), "STORAGE_UNAVAILABLE");
  await windowStore.list(listInput({ limit: 200, cursor: activeCursors[0] as string }));
  expect((await windowStore.list(listInput({ limit: 1 }))).items).toHaveLength(1);

  const largeStore = kernel();
  const largeCodec = makeLargeCodec();
  for (let index = 0; index < 9; index += 1) {
    await largeStore.commit(makeCommand({
      idempotencyKey: `case15-large-${index}`,
      id: numberId("large", index),
      expectedRevision: 0,
      value: ALPHA,
      codec: largeCodec,
      oracleValueDigest: LARGE_VALUE_DIGEST,
    }));
  }
  await expectCode(largeStore.list(listInput({ limit: 200, codec: largeCodec })), "STORAGE_UNAVAILABLE");
  expect(await largeStore.get({
    owner: fixture.owners.ownerA,
    kind: fixture.codec.codecId,
    id: "large-0000",
    codec: largeCodec,
  })).toMatchObject({ ref: { revision: 1 }, value: ALPHA });
}, 120_000);

test("CASE-16 a lost delete receipt replays exactly after unrelated mutations", async () => {
  const store = kernel();
  await store.commit(fixtureCommand("COMMIT-001", "case16-create"));
  const deleteCommand = fixtureCommand("COMMIT-002", "case16-update");
  await store.commit(deleteCommand);
  const deletion = await store.commit(fixtureCommand("COMMIT-003", "case16-delete"));
  await store.commit(makeCommand({ idempotencyKey: "case16-other", id: "record-b", expectedRevision: 0, value: BETA }));
  expect(await store.commit(fixtureCommand("COMMIT-003", "case16-delete"))).toEqual(deletion);
  expect(await store.get({ owner: fixture.owners.ownerA, kind: fixture.codec.codecId, id: "record-a", codec: makeCodec() })).toBeNull();
});

test("CASE-17 source surface has exactly four exports and no prohibited runtime authority", () => {
  const source = readFileSync(new URL("../../src/storage/atomic-store.ts", import.meta.url), "utf8");
  const exports = [...source.matchAll(/^export\s+(?:type|interface|function)\s+([A-Za-z0-9_]+)/gm)].map((match) => match[1]);
  expect(exports).toEqual([
    "AtomicStoreKernelOptions",
    "createAtomicStoreKernel",
  ]);
  expect(source).toContain("export { computeAtomicCommitFingerprint };");
  expect(source).toContain(
    "export type { AtomicCommitFingerprintInput } from \"../kernel/atomic-commit-fingerprint.js\";",
  );
  expect(source).not.toContain("export function computeAtomicCommitFingerprint");
  expect(source).toContain("assertLedgerBoundToCommand");
  for (const forbidden of ["node:crypto", "node:path", "crypto.subtle", "WebCrypto", "Date", "new Date", "performance", "process", "globalThis", "crypto", "path", "setTimeout", "setInterval", "Math.random", "localeCompare", "debug", "reset", "SELECT ", "INSERT ", "UPDATE ", "DELETE FROM "]) {
    expect(source).not.toContain(forbidden);
  }
  expect(Object.keys(fixture.owners)).toEqual(["ownerA", "ownerB"]);
  expect(Object.keys(fixture.owners.ownerA)).toEqual(["appId", "ownerSubjectId"]);
  expect(Object.keys(fixture.owners.ownerB)).toEqual(["appId", "ownerSubjectId"]);
  expect(Object.keys(fixture.codec)).toEqual(["codecId", "codecVersion"]);
  for (const entry of fixture.commitOracles) {
    expect(Object.keys(entry)).toEqual([
      "caseId",
      "kind",
      "id",
      "expectedRevision",
      "value",
      "valueBytesBase64",
      "valueDigest",
      "leaseKey",
      "leaseFence",
      "preimage",
      "inputFingerprint",
    ]);
  }
  expect(Object.keys(fixture.snapshotOracle)).toEqual([
    "queryFingerprint",
    "rows",
    "preimage",
    "snapshotDigest",
    "firstCursorPreimage",
    "firstCursor",
  ]);
  for (const row of fixture.snapshotOracle.rows) {
    expect(Object.keys(row)).toEqual(["id", "revision", "valueDigest"]);
  }
  for (const entry of fixture.schedule) {
    expect(Object.keys(entry)).toEqual(["stepId", "operation", "owner", "commandRef", "expected"]);
  }
  for (const entry of fixture.negativeCases) {
    expect(Object.keys(entry)).toEqual(["caseId", "mutation", "expectedCode"]);
    expect(Object.keys(entry.mutation)).toEqual(["type"]);
  }
  expect(fixture.commitOracles.map((entry) => entry.caseId)).toEqual([...fixture.commitOracles.map((entry) => entry.caseId)].sort());
  expect(fixture.schedule.map((entry) => entry.stepId)).toEqual([...fixture.schedule.map((entry) => entry.stepId)].sort());
  expect(fixture.negativeCases.map((entry) => entry.caseId)).toEqual([...fixture.negativeCases.map((entry) => entry.caseId)].sort());
});
