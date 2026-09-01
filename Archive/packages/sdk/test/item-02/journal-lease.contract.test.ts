import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../src/host/errors.js";
import type { ClockPort, ClockReading, OwnerScope } from "../../src/host/contract.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";
import type { LeaseStoreKernel } from "../../src/storage/lease-store.js";

type Owner = Readonly<{ appId: string; ownerSubjectId: string }>;

type SnapshotExpectation = Readonly<{
  kind: "snapshot";
  holder: string;
  fence: string;
  expiresAtMs: number;
  expiresAtMonotonicMs: number;
  clockFingerprint: string;
}>;

type ReleasedExpectation = Readonly<{
  kind: "released";
  holder: string;
  fence: string;
}>;

type AssertedExpectation = Readonly<{ kind: "asserted" }>;
type ErrorExpectation = Readonly<{ kind: "error"; code: string }>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  owners: Readonly<{ ownerA: Owner; ownerB: Owner }>;
  journalOracles: readonly Readonly<{
    caseId: string;
    streamKey: string;
    physicalOffset: string;
    bytesBase64: string;
    digest: string;
  }>[];
  leaseSchedule: readonly Readonly<{
    stepId: string;
    key: string;
    operation: "acquire" | "renew" | "release" | "assert";
    holder: string | null;
    fence: string | null;
    ttlMs: number | null;
    reading: Readonly<{
      wallTimeMs: number;
      monotonicMs: number;
      clockFingerprint: string;
    }>;
    expected: SnapshotExpectation | ReleasedExpectation | AssertedExpectation | ErrorExpectation;
  }>[];
  negativeCases: readonly Readonly<{
    caseId: string;
    mutation: string;
    expectedCode: string;
  }>[];
}>;

const fixtureRaw: unknown = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/lease-race-v1.json", import.meta.url), "utf8"),
);
const fixture = fixtureRaw as Fixture;
const U64_MAX = 18_446_744_073_709_551_615n;
const ownerA = fixture.owners.ownerA;
const ownerB = fixture.owners.ownerB;

interface ControlledClock {
  readonly port: ClockPort;
  readonly calls: () => number;
  set(value: unknown): void;
  throwOnce(value: unknown): void;
}

function createClock(initial: unknown): ControlledClock {
  const noThrow = Symbol("no-throw");
  let current: unknown = initial;
  let nextThrow: unknown | typeof noThrow = noThrow;
  let invocationCount = 0;
  const port: ClockPort = {
    now(): ClockReading {
      invocationCount += 1;
      if (nextThrow !== noThrow) {
        const thrown = nextThrow;
        nextThrow = noThrow;
        throw thrown;
      }
      return current as ClockReading;
    },
  };
  return {
    port,
    calls: () => invocationCount,
    set(value: unknown): void {
      current = value;
    },
    throwOnce(value: unknown): void {
      nextThrow = value;
    },
  };
}

function reading(
  wallTimeMs: number,
  monotonicMs: number,
  clockFingerprint = "clock-test-01",
): ClockReading {
  return { wallTimeMs, monotonicMs, clockFingerprint };
}

function owner(value: Owner): OwnerScope {
  return { appId: value.appId, ownerSubjectId: value.ownerSubjectId };
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(Buffer.from(value, "base64"));
}

function nodeDigest(value: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function parseCanonicalUnsigned(value: string): bigint {
  expect(value).toMatch(/^(?:0|[1-9][0-9]*)$/);
  return BigInt(value);
}

function exactFixtureObject(
  input: unknown,
  expectedKeys: readonly string[],
): Readonly<Record<string, unknown>> {
  expect(typeof input).toBe("object");
  expect(input).not.toBeNull();
  if (typeof input !== "object" || input === null) {
    throw new Error("fixture object required");
  }
  expect(Object.getPrototypeOf(input)).toBe(Object.prototype);
  const ownKeys = Reflect.ownKeys(input);
  expect(ownKeys).toHaveLength(expectedKeys.length);
  expect(ownKeys.every((key) => typeof key === "string")).toBe(true);
  expect([...ownKeys] as string[]).toEqual([...expectedKeys]);

  const values: Record<string, unknown> = {};
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error(`fixture data property required: ${key}`);
    }
    values[key] = descriptor.value;
  }
  return Object.freeze(values);
}

function fixtureString(value: unknown, label: string): string {
  expect(typeof value, label).toBe("string");
  if (typeof value !== "string") {
    throw new Error(`fixture string required: ${label}`);
  }
  return value;
}

function fixtureInteger(value: unknown, label: string): number {
  expect(typeof value, label).toBe("number");
  expect(Number.isInteger(value), label).toBe(true);
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`fixture integer required: ${label}`);
  }
  return value;
}

function fixtureNullableString(value: unknown, label: string): string | null {
  if (value === null) {
    return null;
  }
  return fixtureString(value, label);
}

function fixtureNullableInteger(value: unknown, label: string): number | null {
  if (value === null) {
    return null;
  }
  return fixtureInteger(value, label);
}

function fixtureDataValue(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error(`fixture object required before reading ${key}`);
  }
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
    throw new Error(`fixture data property required: ${key}`);
  }
  return descriptor.value;
}

function validateFixtureExpected(input: unknown): void {
  const kind = fixtureString(fixtureDataValue(input, "kind"), "expected.kind");
  if (kind === "snapshot") {
    const expected = exactFixtureObject(input, [
      "kind", "holder", "fence", "expiresAtMs", "expiresAtMonotonicMs", "clockFingerprint",
    ]);
    fixtureString(expected.holder, "expected.holder");
    parseCanonicalUnsigned(fixtureString(expected.fence, "expected.fence"));
    fixtureInteger(expected.expiresAtMs, "expected.expiresAtMs");
    fixtureInteger(expected.expiresAtMonotonicMs, "expected.expiresAtMonotonicMs");
    fixtureString(expected.clockFingerprint, "expected.clockFingerprint");
    return;
  }
  if (kind === "released") {
    const expected = exactFixtureObject(input, ["kind", "holder", "fence"]);
    fixtureString(expected.holder, "expected.holder");
    parseCanonicalUnsigned(fixtureString(expected.fence, "expected.fence"));
    return;
  }
  if (kind === "asserted") {
    exactFixtureObject(input, ["kind"]);
    return;
  }
  if (kind === "error") {
    const expected = exactFixtureObject(input, ["kind", "code"]);
    fixtureString(expected.code, "expected.code");
    return;
  }
  throw new Error(`unknown fixture expectation kind: ${kind}`);
}

function validateFixtureSchema(input: unknown): void {
  const top = exactFixtureObject(input, [
    "schemaVersion", "fixtureId", "owners", "journalOracles", "leaseSchedule", "negativeCases",
  ]);
  expect(top.schemaVersion).toBe(1);
  expect(top.fixtureId).toBe("FX-ITEM-02-007");

  const owners = exactFixtureObject(top.owners, ["ownerA", "ownerB"]);
  const rawOwnerA = exactFixtureObject(owners.ownerA, ["appId", "ownerSubjectId"]);
  const rawOwnerB = exactFixtureObject(owners.ownerB, ["appId", "ownerSubjectId"]);
  expect(rawOwnerA).toEqual({ appId: "test.prologue", ownerSubjectId: "owner-a" });
  expect(rawOwnerB).toEqual({ appId: "test.prologue", ownerSubjectId: "owner-b" });

  expect(Array.isArray(top.journalOracles)).toBe(true);
  if (!Array.isArray(top.journalOracles)) {
    throw new Error("journalOracles must be an array");
  }
  for (const row of top.journalOracles) {
    const oracle = exactFixtureObject(row, ["caseId", "streamKey", "physicalOffset", "bytesBase64", "digest"]);
    fixtureString(oracle.caseId, "journal.caseId");
    fixtureString(oracle.streamKey, "journal.streamKey");
    parseCanonicalUnsigned(fixtureString(oracle.physicalOffset, "journal.physicalOffset"));
    fixtureString(oracle.bytesBase64, "journal.bytesBase64");
    fixtureString(oracle.digest, "journal.digest");
  }

  expect(Array.isArray(top.leaseSchedule)).toBe(true);
  if (!Array.isArray(top.leaseSchedule)) {
    throw new Error("leaseSchedule must be an array");
  }
  for (const row of top.leaseSchedule) {
    const step = exactFixtureObject(row, [
      "stepId", "key", "operation", "holder", "fence", "ttlMs", "reading", "expected",
    ]);
    fixtureString(step.stepId, "lease.stepId");
    fixtureString(step.key, "lease.key");
    const operation = fixtureString(step.operation, "lease.operation");
    expect(["acquire", "renew", "release", "assert"]).toContain(operation);
    const holder = fixtureNullableString(step.holder, "lease.holder");
    const fence = fixtureNullableString(step.fence, "lease.fence");
    if (fence !== null) {
      parseCanonicalUnsigned(fence);
    }
    const ttlMs = fixtureNullableInteger(step.ttlMs, "lease.ttlMs");
    const clock = exactFixtureObject(step.reading, ["wallTimeMs", "monotonicMs", "clockFingerprint"]);
    fixtureInteger(clock.wallTimeMs, "reading.wallTimeMs");
    fixtureInteger(clock.monotonicMs, "reading.monotonicMs");
    fixtureString(clock.clockFingerprint, "reading.clockFingerprint");
    validateFixtureExpected(step.expected);

    if (operation === "acquire") {
      expect(typeof holder).toBe("string");
      expect(fence).toBeNull();
      expect(typeof ttlMs).toBe("number");
    } else if (operation === "renew") {
      expect(typeof holder).toBe("string");
      expect(typeof fence).toBe("string");
      expect(typeof ttlMs).toBe("number");
    } else if (operation === "release") {
      expect(typeof holder).toBe("string");
      expect(typeof fence).toBe("string");
      expect(ttlMs).toBeNull();
    } else {
      expect(holder).toBeNull();
      expect(typeof fence).toBe("string");
      expect(ttlMs).toBeNull();
    }
  }

  expect(Array.isArray(top.negativeCases)).toBe(true);
  if (!Array.isArray(top.negativeCases)) {
    throw new Error("negativeCases must be an array");
  }
  for (const row of top.negativeCases) {
    const negative = exactFixtureObject(row, ["caseId", "mutation", "expectedCode"]);
    fixtureString(negative.caseId, "negative.caseId");
    fixtureString(negative.mutation, "negative.mutation");
    fixtureString(negative.expectedCode, "negative.expectedCode");
  }
}

function expectHostError(value: unknown, code: string): void {
  expect(typeof value).toBe("object");
  expect(value).not.toBeNull();
  const error = value as Error & { code?: unknown; retry?: unknown; recovery?: unknown };
  expect(error.code).toBe(code);
  expect(error.message).toBe(code);
  expect("currentRevision" in (error as object)).toBe(false);
  expect(Object.keys(error)).not.toContain("currentRevision");
}

async function expectRejected<T>(promise: Promise<T>, code: string): Promise<void> {
  let failure: unknown;
  try {
    await promise;
  } catch (error) {
    failure = error;
  }
  expect(failure).not.toBeUndefined();
  expectHostError(failure, code);
}

function expectThrown(operation: () => void, code: string): void {
  let failure: unknown;
  try {
    operation();
  } catch (error) {
    failure = error;
  }
  expect(failure).not.toBeUndefined();
  expectHostError(failure, code);
}

function makeLease(clock: ControlledClock): LeaseStoreKernel {
  return createLeaseStoreKernel({ clock: clock.port });
}

function journalBytes(caseId: string): Uint8Array {
  const oracle = fixture.journalOracles.find((entry) => entry.caseId === caseId);
  if (!oracle) {
    throw new Error(`missing journal oracle ${caseId}`);
  }
  return decodeBase64(oracle.bytesBase64);
}

function journalOracle(caseId: string): Fixture["journalOracles"][number] {
  const oracle = fixture.journalOracles.find((entry) => entry.caseId === caseId);
  if (!oracle) {
    throw new Error(`missing journal oracle ${caseId}`);
  }
  return oracle;
}

function expectSnapshot(
  value: Readonly<{
    key: string;
    holder: string;
    fence: bigint;
    expiresAtMs: number;
    expiresAtMonotonicMs: number;
    clockFingerprint: string;
  }>,
  key: string,
  expected: SnapshotExpectation,
): void {
  expect(value).toEqual({
    key,
    holder: expected.holder,
    fence: parseCanonicalUnsigned(expected.fence),
    expiresAtMs: expected.expiresAtMs,
    expiresAtMonotonicMs: expected.expiresAtMonotonicMs,
    clockFingerprint: expected.clockFingerprint,
  });
  expect(Object.isFrozen(value)).toBe(true);
}

async function runFixtureSchedule(): Promise<void> {
  const clock = createClock(reading(0, 0, "clock-fixture-01"));
  const lease = makeLease(clock);
  for (const step of fixture.leaseSchedule) {
    clock.set(step.reading);
    const scope = owner(ownerA);
    const fence = step.fence === null ? null : parseCanonicalUnsigned(step.fence);
    if (step.operation === "acquire") {
      if (step.holder === null || step.ttlMs === null) {
        throw new Error(`invalid acquire step ${step.stepId}`);
      }
      const promise = lease.acquire({ owner: scope, key: step.key, holder: step.holder, ttlMs: step.ttlMs });
      if (step.expected.kind === "error") {
        await expectRejected(promise, step.expected.code);
      } else {
        expect(step.expected.kind).toBe("snapshot");
        expectSnapshot(await promise, step.key, step.expected as SnapshotExpectation);
      }
      continue;
    }
    if (step.operation === "renew") {
      if (step.holder === null || step.ttlMs === null || fence === null) {
        throw new Error(`invalid renew step ${step.stepId}`);
      }
      const promise = lease.renew({
        owner: scope,
        key: step.key,
        holder: step.holder,
        fence,
        ttlMs: step.ttlMs,
      });
      if (step.expected.kind === "error") {
        await expectRejected(promise, step.expected.code);
      } else {
        expect(step.expected.kind).toBe("snapshot");
        expectSnapshot(await promise, step.key, step.expected as SnapshotExpectation);
      }
      continue;
    }
    if (step.operation === "release") {
      if (step.holder === null || fence === null) {
        throw new Error(`invalid release step ${step.stepId}`);
      }
      const promise = lease.release({ owner: scope, key: step.key, holder: step.holder, fence });
      if (step.expected.kind === "error") {
        await expectRejected(promise, step.expected.code);
      } else {
        if (step.expected.kind !== "released") {
          throw new Error(`invalid release expectation ${step.stepId}`);
        }
        expect(await promise).toEqual({
          key: step.key,
          holder: step.expected.holder,
          fence: parseCanonicalUnsigned(step.expected.fence),
          released: true,
        });
      }
      continue;
    }

    if (fence === null) {
      throw new Error(`invalid assertion step ${step.stepId}`);
    }
    if (step.expected.kind === "error") {
      expectThrown(() => lease.assertCurrentFence({ owner: scope, key: step.key, fence }), step.expected.code);
    } else {
      expect(step.expected.kind).toBe("asserted");
      expect(lease.assertCurrentFence({ owner: scope, key: step.key, fence })).toBeUndefined();
    }
  }
  expect(clock.calls()).toBe(fixture.leaseSchedule.length);
}

describe("CTR-ITEM-02-004 JournalStore and LeaseStore kernels", () => {
  it("CASE-01 appends fixture bytes, uses independent Node SHA oracle, and returns frozen copied pages", async () => {
    const journal = createJournalStoreKernel({});
    const first = journalOracle("J01");
    const second = journalOracle("J02");
    const firstBytes = journalBytes("J01");
    const secondBytes = journalBytes("J02");

    const firstReceipt = await journal.append({
      owner: owner(ownerA),
      streamKey: first.streamKey,
      expectedPhysicalOffset: 0n,
      bytes: firstBytes,
    });
    const secondReceipt = await journal.append({
      owner: owner(ownerA),
      streamKey: second.streamKey,
      expectedPhysicalOffset: 1n,
      bytes: secondBytes,
    });

    expect(firstReceipt).toEqual({ streamKey: first.streamKey, physicalOffset: 0n, digest: first.digest });
    expect(secondReceipt).toEqual({ streamKey: second.streamKey, physicalOffset: 1n, digest: second.digest });
    expect(firstReceipt.digest).toBe(nodeDigest(journalBytes("J01")));
    expect(secondReceipt.digest).toBe(nodeDigest(journalBytes("J02")));
    expect(Object.isFrozen(firstReceipt)).toBe(true);

    const page = await journal.read({ owner: owner(ownerA), streamKey: first.streamKey, limit: 200 });
    expect(page.entries.map((entry) => entry.physicalOffset)).toEqual([0n, 1n]);
    expect(page.entries.map((entry) => entry.digest)).toEqual([first.digest, second.digest]);
    expect(Array.from(page.entries[0]?.bytes ?? [])).toEqual(Array.from(journalBytes("J01")));
    expect(Array.from(page.entries[1]?.bytes ?? [])).toEqual(Array.from(journalBytes("J02")));
    expect(page.end).toBe(true);
    expect(Object.isFrozen(page)).toBe(true);
    expect(Object.isFrozen(page.entries)).toBe(true);
    expect(Object.isFrozen(page.entries[0])).toBe(true);
  });

  it("CASE-02 serializes same-offset appends in invocation order without overwrite or gaps", async () => {
    const journal = createJournalStoreKernel({});
    const one = journal.append({
      owner: owner(ownerA),
      streamKey: "physical-events",
      expectedPhysicalOffset: 0n,
      bytes: Uint8Array.from([1]),
    });
    const two = journal.append({
      owner: owner(ownerA),
      streamKey: "physical-events",
      expectedPhysicalOffset: 0n,
      bytes: Uint8Array.from([2]),
    });

    expect((await one).physicalOffset).toBe(0n);
    await expectRejected(two, "SEQUENCE_CONFLICT");
    const page = await journal.read({ owner: owner(ownerA), streamKey: "physical-events", limit: 2 });
    expect(page.entries).toHaveLength(1);
    expect(Array.from(page.entries[0]?.bytes ?? [])).toEqual([1]);
    expect(page.entries[0]?.physicalOffset).toBe(0n);
  });

  it("CASE-03 copies append and read bytes, receipts, entries, and wrappers", async () => {
    const journal = createJournalStoreKernel({});
    const source = Uint8Array.from([7, 8, 9]);
    const receipt = await journal.append({
      owner: owner(ownerA),
      streamKey: "copy-check",
      expectedPhysicalOffset: 0n,
      bytes: source,
    });
    source[0] = 99;
    const first = await journal.read({ owner: owner(ownerA), streamKey: "copy-check", limit: 1 });
    const returned = first.entries[0]?.bytes;
    if (!returned) {
      throw new Error("expected returned bytes");
    }
    returned[1] = 99;
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(Object.isFrozen(first.entries)).toBe(true);
    expect(Object.isFrozen(first.entries[0] as object)).toBe(true);
    const second = await journal.read({ owner: owner(ownerA), streamKey: "copy-check", limit: 1 });
    expect(Array.from(second.entries[0]?.bytes ?? [])).toEqual([7, 8, 9]);
    expect(second.entries[0]?.digest).toBe(nodeDigest(Uint8Array.from([7, 8, 9])));
  });

  it("CASE-04 isolates same stream keys by owner namespace", async () => {
    const journal = createJournalStoreKernel({});
    await journal.append({
      owner: owner(ownerA),
      streamKey: "physical-events",
      expectedPhysicalOffset: 0n,
      bytes: Uint8Array.from([1]),
    });
    const ownerBEmpty = await journal.read({ owner: owner(ownerB), streamKey: "physical-events", limit: 1 });
    expect(ownerBEmpty).toEqual({ entries: [], end: true });
    const ownerBReceipt = await journal.append({
      owner: owner(ownerB),
      streamKey: "physical-events",
      expectedPhysicalOffset: 0n,
      bytes: Uint8Array.from([2]),
    });
    expect(ownerBReceipt.physicalOffset).toBe(0n);
    const ownerAPage = await journal.read({ owner: owner(ownerA), streamKey: "physical-events", limit: 2 });
    expect(Array.from(ownerAPage.entries[0]?.bytes ?? [])).toEqual([1]);
    expect(ownerAPage.entries).toHaveLength(1);
  });

  it("CASE-05 reads exclusive bounded pages with numeric ordering and keeps invalid reads side-effect free", async () => {
    const journal = createJournalStoreKernel({});
    const byte = new Uint8Array(1_048_576);
    for (let index = 0; index < 9; index += 1) {
      byte[0] = index;
      await journal.append({
        owner: owner(ownerA),
        streamKey: "page-limit",
        expectedPhysicalOffset: BigInt(index),
        bytes: byte,
      });
    }
    const firstPage = await journal.read({ owner: owner(ownerA), streamKey: "page-limit", limit: 200 });
    expect(firstPage.entries).toHaveLength(8);
    expect(firstPage.end).toBe(false);
    expect(firstPage.entries.map((entry) => entry.physicalOffset)).toEqual([0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n]);
    const exclusive = await journal.read({
      owner: owner(ownerA),
      streamKey: "page-limit",
      afterPhysicalOffset: 0n,
      limit: 1,
    });
    expect(exclusive.entries.map((entry) => entry.physicalOffset)).toEqual([1n]);
    const secondPage = await journal.read({
      owner: owner(ownerA),
      streamKey: "page-limit",
      afterPhysicalOffset: 7n,
      limit: 200,
    });
    expect(secondPage.entries).toHaveLength(1);
    expect(secondPage.entries[0]?.physicalOffset).toBe(8n);
    expect(secondPage.end).toBe(true);
    await expectRejected((journal.read as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA),
      streamKey: "page-limit",
      limit: 0,
    }), "RUNTIME_OPTIONS_INVALID");
    expect((await journal.read({ owner: owner(ownerA), streamKey: "page-limit", limit: 200 })).entries).toHaveLength(8);
  });

  it("CASE-06 treats receipt loss as exact offset-plus-digest recovery, never append idempotency", async () => {
    const journal = createJournalStoreKernel({});
    const oracle = journalOracle("J01");
    const bytes = journalBytes("J01");
    await journal.append({
      owner: owner(ownerA),
      streamKey: oracle.streamKey,
      expectedPhysicalOffset: 0n,
      bytes,
    });
    await expectRejected(journal.append({
      owner: owner(ownerA),
      streamKey: oracle.streamKey,
      expectedPhysicalOffset: 0n,
      bytes: journalBytes("J01"),
    }), "SEQUENCE_CONFLICT");
    const page = await journal.read({ owner: owner(ownerA), streamKey: oracle.streamKey, limit: 1 });
    expect(page.entries).toHaveLength(1);
    const recovered = {
      streamKey: oracle.streamKey,
      physicalOffset: page.entries[0]?.physicalOffset,
      digest: page.entries[0]?.digest,
    };
    expect(recovered).toEqual({ streamKey: oracle.streamKey, physicalOffset: 0n, digest: oracle.digest });
  });

  it("CASE-07 acquires first fence and makes same-holder reacquire a one-reading non-extension", async () => {
    const clock = createClock(reading(10_000, 5_000));
    const lease = makeLease(clock);
    const first = await lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-a", ttlMs: 1_000 });
    clock.set(reading(10_010, 5_010));
    const second = await lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-a", ttlMs: 2_000 });
    expect(first).toEqual({
      key: "physical-events",
      holder: "runtime-a",
      fence: 1n,
      expiresAtMs: 11_000,
      expiresAtMonotonicMs: 6_000,
      clockFingerprint: "clock-test-01",
    });
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(clock.calls()).toBe(2);
  });

  it("CASE-08 returns LEASE_HELD without holder leakage and serializes fresh-key contention", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    await lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-a", ttlMs: 1_000 });
    clock.set(reading(1, 1));
    const held = lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-b", ttlMs: 1_000 });
    let heldError: unknown;
    try {
      await held;
    } catch (error) {
      heldError = error;
    }
    expectHostError(heldError, "LEASE_HELD");
    expect(JSON.stringify(heldError)).not.toContain("runtime-a");

    clock.set(reading(2, 2));
    const race = await Promise.allSettled([
      lease.acquire({ owner: owner(ownerA), key: "fresh-race", holder: "runtime-a", ttlMs: 1_000 }),
      lease.acquire({ owner: owner(ownerA), key: "fresh-race", holder: "runtime-b", ttlMs: 1_000 }),
    ]);
    expect(race.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(race.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = race.find((result) => result.status === "rejected");
    if (!rejected || rejected.status !== "rejected") {
      throw new Error("expected held contender");
    }
    expectHostError(rejected.reason, "LEASE_HELD");
  });

  it("CASE-09 renews in place, preserves historical fencing on release, and increments after reacquire", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    const first = await lease.acquire({ owner: owner(ownerA), key: "renew-release", holder: "runtime-a", ttlMs: 1_000 });
    clock.set(reading(10, 10));
    const renewed = await lease.renew({
      owner: owner(ownerA),
      key: "renew-release",
      holder: "runtime-a",
      fence: first.fence,
      ttlMs: 2_000,
    });
    expect(renewed.fence).toBe(first.fence);
    expect(renewed.expiresAtMs).toBe(2_010);
    clock.set(reading(20, 20));
    expect(await lease.release({
      owner: owner(ownerA),
      key: "renew-release",
      holder: "runtime-a",
      fence: first.fence,
    })).toEqual({ key: "renew-release", holder: "runtime-a", fence: 1n, released: true });
    clock.set(reading(30, 30));
    const reacquired = await lease.acquire({ owner: owner(ownerA), key: "renew-release", holder: "runtime-a", ttlMs: 1_000 });
    expect(reacquired.fence).toBe(2n);
  });

  it("CASE-10 takes over at exact expiry and fences old renew, release, and assertion", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    const first = await lease.acquire({ owner: owner(ownerA), key: "expiry", holder: "runtime-a", ttlMs: 1_000 });
    clock.set(reading(1_000, 999));
    const takeover = await lease.acquire({ owner: owner(ownerA), key: "expiry", holder: "runtime-b", ttlMs: 1_000 });
    expect(takeover.fence).toBe(2n);
    clock.set(reading(1_001, 1_001));
    await expectRejected(lease.renew({
      owner: owner(ownerA), key: "expiry", holder: "runtime-a", fence: first.fence, ttlMs: 1_000,
    }), "LEASE_LOST");
    clock.set(reading(1_002, 1_002));
    await expectRejected(lease.release({
      owner: owner(ownerA), key: "expiry", holder: "runtime-a", fence: first.fence,
    }), "LEASE_LOST");
    clock.set(reading(1_003, 1_003));
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "expiry", fence: first.fence }), "LEASE_LOST");
    clock.set(reading(1_004, 1_004));
    expect((await lease.renew({
      owner: owner(ownerA), key: "expiry", holder: "runtime-b", fence: takeover.fence, ttlMs: 1_000,
    })).fence).toBe(2n);
  });

  it("CASE-11 uses streamKey as lease key and rejects an old fence before journal publish", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    const first = await lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-a", ttlMs: 1_000 });
    let validatorCalls = 0;
    let assertedKey: string | undefined;
    let assertedOwner: OwnerScope | undefined;
    const journal = createJournalStoreKernel({
      assertCurrentFence(input): void {
        validatorCalls += 1;
        assertedKey = input.key;
        assertedOwner = input.owner;
        lease.assertCurrentFence(input);
      },
    });
    clock.set(reading(1_000, 1_000));
    const current = await lease.acquire({ owner: owner(ownerA), key: "physical-events", holder: "runtime-b", ttlMs: 1_000 });
    clock.set(reading(1_001, 1_001));
    await expectRejected(journal.append({
      owner: owner(ownerA), streamKey: "physical-events", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), leaseFence: first.fence,
    }), "LEASE_LOST");
    clock.set(reading(1_002, 1_002));
    const receipt = await journal.append({
      owner: owner(ownerA), streamKey: "physical-events", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([2]), leaseFence: current.fence,
    });
    expect(receipt.physicalOffset).toBe(0n);
    expect(validatorCalls).toBe(2);
    expect(assertedKey).toBe("physical-events");
    expect(assertedOwner).toEqual(owner(ownerA));
  });

  it("CASE-12 fails closed on clock anomalies without changing usable authority or journal facts", async () => {
    const clock = createClock(reading(100, 100));
    const lease = makeLease(clock);
    const first = await lease.acquire({ owner: owner(ownerA), key: "clock-check", holder: "runtime-a", ttlMs: 1_000 });
    const journal = createJournalStoreKernel({ assertCurrentFence: lease.assertCurrentFence });
    clock.set(reading(101, 101));
    await journal.append({
      owner: owner(ownerA), streamKey: "clock-check", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([4]), leaseFence: first.fence,
    });
    const goodCalls = clock.calls();

    clock.set(reading(100, 102));
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence }), "CLOCK_UNSAFE");
    clock.set(reading(102, 100));
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence }), "CLOCK_UNSAFE");
    clock.set(reading(102, 102, "clock-test-02"));
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence }), "CLOCK_UNSAFE");
    clock.throwOnce(new Error("raw-clock"));
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence }), "CLOCK_UNSAFE");
    clock.set({});
    expectThrown(() => lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence }), "CLOCK_UNSAFE");
    clock.set(reading(Number.MAX_SAFE_INTEGER - 499, Number.MAX_SAFE_INTEGER - 499));
    await expectRejected(lease.acquire({ owner: owner(ownerA), key: "overflow", holder: "runtime-a", ttlMs: 1_000 }), "CLOCK_UNSAFE");
    expect(clock.calls() - goodCalls).toBe(6);

    clock.set(reading(102, 102));
    expect(lease.assertCurrentFence({ owner: owner(ownerA), key: "clock-check", fence: first.fence })).toBeUndefined();
    clock.set(reading(1, 1));
    expect((await lease.acquire({ owner: owner(ownerA), key: "overflow", holder: "runtime-a", ttlMs: 1_000 })).fence).toBe(1n);
    expect((await journal.read({ owner: owner(ownerA), streamKey: "clock-check", limit: 1 })).entries).toHaveLength(1);

    const restartedClock = createClock(reading(1, 1, "clock-test-02"));
    const newKernel = makeLease(restartedClock);
    expect((await newKernel.acquire({ owner: owner(ownerA), key: "clock-check", holder: "runtime-a", ttlMs: 1_000 })).fence).toBe(1n);
  });

  it("CASE-13 prevents owner B from asserting or appending with owner A authority", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    const acquired = await lease.acquire({ owner: owner(ownerA), key: "owner-fence", holder: "runtime-a", ttlMs: 1_000 });
    const journal = createJournalStoreKernel({ assertCurrentFence: lease.assertCurrentFence });
    clock.set(reading(1, 1));
    let assertionFailure: unknown;
    try {
      lease.assertCurrentFence({ owner: owner(ownerB), key: "owner-fence", fence: acquired.fence });
    } catch (error) {
      assertionFailure = error;
    }
    expectHostError(assertionFailure, "LEASE_LOST");
    expect(Object.prototype.hasOwnProperty.call(assertionFailure as object, "safeRef")).toBe(false);
    clock.set(reading(2, 2));
    await expectRejected(journal.append({
      owner: owner(ownerB), streamKey: "owner-fence", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), leaseFence: acquired.fence,
    }), "LEASE_LOST");
    clock.set(reading(3, 3));
    expect((await journal.append({
      owner: owner(ownerA), streamKey: "owner-fence", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([2]), leaseFence: acquired.fence,
    })).physicalOffset).toBe(0n);
  });

  it("CASE-14 rejects malformed objects and factory shapes safely, normalizes validator failures, and denies reentrancy", async () => {
    const preflightClock = createClock(reading(0, 0));
    const preflightLease = makeLease(preflightClock);
    let validatorCount = 0;
    const preflightJournal = createJournalStoreKernel({
      assertCurrentFence(): void {
        validatorCount += 1;
      },
    });
    await expectRejected((preflightJournal.append as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA), streamKey: "bad", expectedPhysicalOffset: 0n, bytes: new Uint8Array(), leaseFence: 1n,
    }), "RUNTIME_OPTIONS_INVALID");
    await expectRejected((preflightLease.acquire as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA), key: "bad", holder: "runtime-a", ttlMs: 999,
    }), "RUNTIME_OPTIONS_INVALID");
    expect(validatorCount).toBe(0);
    expect(preflightClock.calls()).toBe(0);

    const uncheckedJournalFactory = createJournalStoreKernel as (input: unknown) => unknown;
    expectThrown(() => { uncheckedJournalFactory({ assertCurrentFence: undefined }); }, "RUNTIME_OPTIONS_INVALID");
    expectThrown(() => { uncheckedJournalFactory({ extra: true }); }, "RUNTIME_OPTIONS_INVALID");
    const symbolJournalOptions = {};
    Object.defineProperty(symbolJournalOptions, Symbol("journal-option"), { enumerable: true, value: true });
    expectThrown(() => { uncheckedJournalFactory(symbolJournalOptions); }, "RUNTIME_OPTIONS_INVALID");
    const accessorJournalOptions = {};
    Object.defineProperty(accessorJournalOptions, "assertCurrentFence", {
      enumerable: true,
      get: () => () => undefined,
    });
    expectThrown(() => { uncheckedJournalFactory(accessorJournalOptions); }, "RUNTIME_OPTIONS_INVALID");

    let factoryClockCalls = 0;
    const validFactoryClock: ClockPort = {
      now(): ClockReading {
        factoryClockCalls += 1;
        return reading(0, 0);
      },
    };
    const uncheckedLeaseFactory = createLeaseStoreKernel as (input: unknown) => LeaseStoreKernel;
    expectThrown(() => { uncheckedLeaseFactory({ clock: validFactoryClock, extra: true }); }, "RUNTIME_OPTIONS_INVALID");
    const symbolLeaseOptions = { clock: validFactoryClock };
    Object.defineProperty(symbolLeaseOptions, Symbol("lease-option"), { enumerable: true, value: true });
    expectThrown(() => { uncheckedLeaseFactory(symbolLeaseOptions); }, "RUNTIME_OPTIONS_INVALID");
    const accessorLeaseOptions = {};
    Object.defineProperty(accessorLeaseOptions, "clock", {
      enumerable: true,
      get: () => validFactoryClock,
    });
    expectThrown(() => { uncheckedLeaseFactory(accessorLeaseOptions); }, "RUNTIME_OPTIONS_INVALID");
    const accessorNowClock = {};
    Object.defineProperty(accessorNowClock, "now", {
      enumerable: true,
      get: () => validFactoryClock.now,
    });
    expectThrown(() => { uncheckedLeaseFactory({ clock: accessorNowClock }); }, "RUNTIME_OPTIONS_INVALID");
    const inheritedNowClock = Object.create({
      now(): ClockReading {
        return reading(0, 0);
      },
    });
    expectThrown(() => { uncheckedLeaseFactory({ clock: inheritedNowClock }); }, "RUNTIME_OPTIONS_INVALID");
    expect(factoryClockCalls).toBe(0);

    let virtualReading = reading(0, 0);
    const virtualClock = {
      now(): ClockReading {
        return virtualReading;
      },
      set(next: ClockReading): void {
        virtualReading = next;
      },
    };
    const virtualLease = uncheckedLeaseFactory({ clock: virtualClock });
    expect((await virtualLease.acquire({
      owner: owner(ownerA), key: "virtual-clock", holder: "runtime-a", ttlMs: 1_000,
    })).fence).toBe(1n);
    virtualClock.set(reading(1, 1));
    expect((await virtualLease.renew({
      owner: owner(ownerA), key: "virtual-clock", holder: "runtime-a", fence: 1n, ttlMs: 1_000,
    })).fence).toBe(1n);

    const extra = { owner: owner(ownerA), streamKey: "bad", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), extra: true };
    await expectRejected((preflightJournal.append as (input: unknown) => Promise<unknown>)(extra), "RUNTIME_OPTIONS_INVALID");
    const accessor = { owner: owner(ownerA), streamKey: "bad", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]) };
    Object.defineProperty(accessor, "bytes", { enumerable: true, get: () => Uint8Array.from([1]) });
    await expectRejected((preflightJournal.append as (input: unknown) => Promise<unknown>)(accessor), "RUNTIME_OPTIONS_INVALID");
    const symbolCommand = { owner: owner(ownerA), streamKey: "bad", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]) };
    Object.defineProperty(symbolCommand, Symbol("unexpected"), { enumerable: true, value: true });
    await expectRejected((preflightJournal.append as (input: unknown) => Promise<unknown>)(symbolCommand), "RUNTIME_OPTIONS_INVALID");

    const validatorFailures: readonly unknown[] = [
      new Error("raw"),
      Object.freeze({ code: "LEASE_LOST" }),
      Object.defineProperty({}, "code", { enumerable: true, get: () => "LEASE_LOST" }),
      new Proxy({}, { getOwnPropertyDescriptor: () => { throw new Error("trap"); } }),
      createRuntimeHostError("REVISION_CONFLICT", { currentRevision: 0 }),
    ];
    for (const failure of validatorFailures) {
      const journal = createJournalStoreKernel({ assertCurrentFence: () => { throw failure; } });
      await expectRejected(journal.append({
        owner: owner(ownerA), streamKey: "validator-failure", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), leaseFence: 1n,
      }), "STORAGE_UNAVAILABLE");
      expect((await journal.append({
        owner: owner(ownerA), streamKey: "validator-failure", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([2]),
      })).physicalOffset).toBe(0n);
    }

    let reentrantLease: LeaseStoreKernel;
    const reentryClock: ClockPort = {
      now(): ClockReading {
        expectThrown(() => reentrantLease.assertCurrentFence({ owner: owner(ownerA), key: "reentry", fence: 1n }), "STORAGE_UNAVAILABLE");
        return reading(0, 0);
      },
    };
    reentrantLease = createLeaseStoreKernel({ clock: reentryClock });
    expect((await reentrantLease.acquire({ owner: owner(ownerA), key: "reentry", holder: "runtime-a", ttlMs: 1_000 })).fence).toBe(1n);

    let reentrantJournal = createJournalStoreKernel({});
    let nestedAppend: Promise<unknown> | undefined;
    reentrantJournal = createJournalStoreKernel({
      assertCurrentFence(): void {
        nestedAppend = reentrantJournal.append({
          owner: owner(ownerA), streamKey: "journal-reentry", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([2]),
        });
      },
    });
    await reentrantJournal.append({
      owner: owner(ownerA), streamKey: "journal-reentry", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), leaseFence: 1n,
    });
    if (!nestedAppend) {
      throw new Error("expected nested append");
    }
    await expectRejected(nestedAppend, "STORAGE_UNAVAILABLE");
    expect((await reentrantJournal.read({ owner: owner(ownerA), streamKey: "journal-reentry", limit: 2 })).entries).toHaveLength(1);
  });

  it("CASE-15 enforces fixed capacities while retaining existing state and static u64 guards", async () => {
    const streamCapacity = createJournalStoreKernel({});
    for (let index = 0; index < 4_096; index += 1) {
      await streamCapacity.append({
        owner: owner(ownerA), streamKey: `stream-${index}`, expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]),
      });
    }
    await expectRejected(streamCapacity.append({
      owner: owner(ownerA), streamKey: "stream-overflow", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]),
    }), "STORAGE_UNAVAILABLE");
    expect((await streamCapacity.read({ owner: owner(ownerA), streamKey: "stream-0", limit: 1 })).entries).toHaveLength(1);

    const entryCapacity = createJournalStoreKernel({});
    for (let index = 0; index < 8_192; index += 1) {
      await entryCapacity.append({
        owner: owner(ownerA), streamKey: "entry-capacity", expectedPhysicalOffset: BigInt(index), bytes: Uint8Array.from([1]),
      });
    }
    await expectRejected(entryCapacity.append({
      owner: owner(ownerA), streamKey: "entry-capacity", expectedPhysicalOffset: 8_192n, bytes: Uint8Array.from([1]),
    }), "STORAGE_UNAVAILABLE");
    expect((await entryCapacity.read({ owner: owner(ownerA), streamKey: "entry-capacity", limit: 1 })).entries[0]?.physicalOffset).toBe(0n);

    const byteCapacity = createJournalStoreKernel({});
    const oneMiB = new Uint8Array(1_048_576);
    for (let index = 0; index < 64; index += 1) {
      await byteCapacity.append({
        owner: owner(ownerA), streamKey: "byte-capacity", expectedPhysicalOffset: BigInt(index), bytes: oneMiB,
      });
    }
    await expectRejected(byteCapacity.append({
      owner: owner(ownerA), streamKey: "byte-capacity", expectedPhysicalOffset: 64n, bytes: Uint8Array.from([1]),
    }), "STORAGE_UNAVAILABLE");
    expect((await byteCapacity.read({ owner: owner(ownerA), streamKey: "byte-capacity", limit: 1 })).entries).toHaveLength(1);

    const leaseClock = createClock(reading(0, 0));
    const lease = makeLease(leaseClock);
    for (let index = 0; index < 4_096; index += 1) {
      await lease.acquire({ owner: owner(ownerA), key: `lease-${index}`, holder: "runtime-a", ttlMs: 1_000 });
    }
    await expectRejected(lease.acquire({ owner: owner(ownerA), key: "lease-overflow", holder: "runtime-a", ttlMs: 1_000 }), "STORAGE_UNAVAILABLE");
    clockAdvance(leaseClock, 1_000, 1_000);
    const secondFence = await lease.acquire({ owner: owner(ownerA), key: "lease-0", holder: "runtime-b", ttlMs: 1_000 });
    expect(secondFence.fence).toBe(2n);
    clockAdvance(leaseClock, 1_001, 1_001);
    expect(await lease.release({ owner: owner(ownerA), key: "lease-0", holder: "runtime-b", fence: 2n })).toEqual({
      key: "lease-0", holder: "runtime-b", fence: 2n, released: true,
    });
    clockAdvance(leaseClock, 1_002, 1_002);
    expect((await lease.acquire({ owner: owner(ownerA), key: "lease-0", holder: "runtime-a", ttlMs: 1_000 })).fence).toBe(3n);

    await expectRejected((entryCapacity.append as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA), streamKey: "entry-capacity", expectedPhysicalOffset: -1n, bytes: Uint8Array.from([1]),
    }), "RUNTIME_OPTIONS_INVALID");
    await expectRejected((entryCapacity.append as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA), streamKey: "entry-capacity", expectedPhysicalOffset: U64_MAX + 1n, bytes: Uint8Array.from([1]),
    }), "RUNTIME_OPTIONS_INVALID");
  }, 30_000);

  it("CASE-17 retains append identity for replay, inspection, isolation, and stale-fence recovery", async () => {
    const clock = createClock(reading(0, 0));
    const lease = makeLease(clock);
    const firstLease = await lease.acquire({ owner: owner(ownerA), key: "retained", holder: "runtime-a", ttlMs: 1_000 });
    let fenceCalls = 0;
    const journal = createJournalStoreKernel({
      assertCurrentFence(input): void {
        fenceCalls += 1;
        lease.assertCurrentFence(input);
      },
    });
    const bytes = Uint8Array.from([4, 5, 6]);
    const identity = { idempotencyKey: "command-1", inputFingerprint: nodeDigest(Uint8Array.from([1])) } as const;
    const first = await journal.append({
      owner: owner(ownerA), streamKey: "retained", expectedPhysicalOffset: 0n, bytes,
      leaseFence: firstLease.fence, identity,
    });
    expect(first).toEqual({ streamKey: "retained", physicalOffset: 0n, digest: nodeDigest(bytes), leaseFence: 1n });
    bytes[0] = 99;
    await journal.append({
      owner: owner(ownerA), streamKey: "retained", expectedPhysicalOffset: 1n, bytes: Uint8Array.from([7]),
    });
    expect(await journal.inspectAppend({ owner: owner(ownerA), streamKey: "retained", identity })).toEqual({ kind: "committed", receipt: first });
    expect(await journal.inspectAppend({ owner: owner(ownerA), streamKey: "retained", identity: { ...identity, inputFingerprint: nodeDigest(Uint8Array.from([2])) } })).toEqual({ kind: "conflict" });
    expect(await journal.inspectAppend({ owner: owner(ownerB), streamKey: "retained", identity })).toEqual({ kind: "absent" });
    expect(await journal.inspectAppend({ owner: owner(ownerA), streamKey: "other", identity })).toEqual({ kind: "absent" });

    clock.set(reading(1_001, 1_001));
    expect((await lease.acquire({ owner: owner(ownerA), key: "retained", holder: "runtime-b", ttlMs: 1_000 })).fence).toBe(2n);
    const replay = await journal.append({
      owner: owner(ownerA), streamKey: "retained", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([4, 5, 6]),
      leaseFence: firstLease.fence, identity,
    });
    expect(replay).toEqual(first);
    expect(replay).not.toBe(first);
    expect(fenceCalls).toBe(1);
    await expectRejected(journal.append({
      owner: owner(ownerA), streamKey: "retained", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([4, 5, 6]),
      identity: { ...identity, inputFingerprint: nodeDigest(Uint8Array.from([3])) },
    }), "IDEMPOTENCY_CONFLICT");
    await expectRejected(journal.append({
      owner: owner(ownerA), streamKey: "retained", expectedPhysicalOffset: 1n, bytes: Uint8Array.from([4, 5, 6]), identity,
    }), "STORAGE_CORRUPT");

    const hostileIdentity = new Proxy(identity, { getPrototypeOf() { throw new Error("revoked"); } });
    await expectRejected((journal.inspectAppend as (input: unknown) => Promise<unknown>)({
      owner: owner(ownerA), streamKey: "retained", identity: hostileIdentity,
    }), "RUNTIME_OPTIONS_INVALID");
    expect((await journal.read({ owner: owner(ownerA), streamKey: "retained", limit: 10 })).entries).toHaveLength(2);
  });

  it("CASE-16 validates fixture schema, source seams, no forbidden exports, and all negative mutations", async () => {
    validateFixtureSchema(fixtureRaw);
    expect(Object.keys(fixture).sort()).toEqual([
      "fixtureId", "journalOracles", "leaseSchedule", "negativeCases", "owners", "schemaVersion",
    ]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-02-007");
    expect(Object.keys(fixture.owners).sort()).toEqual(["ownerA", "ownerB"]);
    expect(fixture.journalOracles.map((entry) => entry.caseId)).toEqual(["J01", "J02", "J03"]);
    for (const entry of fixture.journalOracles) {
      expect(Object.keys(entry).sort()).toEqual(["bytesBase64", "caseId", "digest", "physicalOffset", "streamKey"]);
      expect(parseCanonicalUnsigned(entry.physicalOffset)).toBeGreaterThanOrEqual(0n);
      expect(nodeDigest(decodeBase64(entry.bytesBase64))).toBe(entry.digest);
    }
    expect(fixture.leaseSchedule.map((entry) => entry.stepId)).toEqual(Array.from({ length: 16 }, (_, index) => `L${String(index + 1).padStart(2, "0")}`));
    expect(fixture.negativeCases.map((entry) => ({
      caseId: entry.caseId,
      mutation: entry.mutation,
      expectedCode: entry.expectedCode,
    }))).toEqual([
      { caseId: "N01", mutation: "journal_extra_key", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N02", mutation: "journal_accessor", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N03", mutation: "journal_symbol", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N04", mutation: "invalid_owner", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N05", mutation: "invalid_key", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N06", mutation: "invalid_holder", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N07", mutation: "empty_bytes", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N08", mutation: "oversize_bytes", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N09", mutation: "wrong_typed_bytes", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N10", mutation: "negative_offset", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N11", mutation: "number_offset", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N12", mutation: "overflow_offset", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N13", mutation: "negative_fence", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N14", mutation: "number_fence", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N15", mutation: "overflow_fence", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N16", mutation: "ttl_low", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N17", mutation: "ttl_high", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N18", mutation: "limit_low", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N19", mutation: "limit_high", expectedCode: "RUNTIME_OPTIONS_INVALID" },
      { caseId: "N20", mutation: "invalid_clock", expectedCode: "CLOCK_UNSAFE" },
      { caseId: "N21", mutation: "missing_validator", expectedCode: "LEASE_LOST" },
      { caseId: "N22", mutation: "owner_crossing_read", expectedCode: "LEASE_LOST" },
      { caseId: "N23", mutation: "owner_crossing_assert", expectedCode: "LEASE_LOST" },
    ]);
    await runFixtureSchedule();

    const mutationClock = createClock(reading(0, 0));
    const mutationLease = makeLease(mutationClock);
    const mutationJournal = createJournalStoreKernel({});
    for (const negative of fixture.negativeCases) {
      if (negative.mutation === "journal_extra_key") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), extra: true,
        }), negative.expectedCode);
      } else if (negative.mutation === "journal_accessor") {
        const command = { owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]) };
        Object.defineProperty(command, "streamKey", { enumerable: true, get: () => "negative" });
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)(command), negative.expectedCode);
      } else if (negative.mutation === "journal_symbol") {
        const command = { owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]) };
        Object.defineProperty(command, Symbol("negative"), { enumerable: true, value: true });
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)(command), negative.expectedCode);
      } else if (negative.mutation === "invalid_owner") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: { appId: "BAD APP", ownerSubjectId: "owner-a" }, streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]),
        }), negative.expectedCode);
      } else if (negative.mutation === "invalid_key") {
        await expectRejected((mutationLease.acquire as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "", holder: "runtime-a", ttlMs: 1_000,
        }), negative.expectedCode);
      } else if (negative.mutation === "invalid_holder") {
        await expectRejected((mutationLease.acquire as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "bad holder", ttlMs: 1_000,
        }), negative.expectedCode);
      } else if (negative.mutation === "empty_bytes") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: new Uint8Array(),
        }), negative.expectedCode);
      } else if (negative.mutation === "oversize_bytes") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: new Uint8Array(1_048_577),
        }), negative.expectedCode);
      } else if (negative.mutation === "wrong_typed_bytes") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: new Uint16Array([1]),
        }), negative.expectedCode);
      } else if (negative.mutation === "negative_offset") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: -1n, bytes: Uint8Array.from([1]),
        }), negative.expectedCode);
      } else if (negative.mutation === "number_offset") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0, bytes: Uint8Array.from([1]),
        }), negative.expectedCode);
      } else if (negative.mutation === "overflow_offset") {
        await expectRejected((mutationJournal.append as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: U64_MAX + 1n, bytes: Uint8Array.from([1]),
        }), negative.expectedCode);
      } else if (negative.mutation === "negative_fence") {
        await expectRejected((mutationLease.renew as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "runtime-a", fence: -1n, ttlMs: 1_000,
        }), negative.expectedCode);
      } else if (negative.mutation === "number_fence") {
        await expectRejected((mutationLease.renew as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "runtime-a", fence: 1, ttlMs: 1_000,
        }), negative.expectedCode);
      } else if (negative.mutation === "overflow_fence") {
        await expectRejected((mutationLease.renew as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "runtime-a", fence: U64_MAX + 1n, ttlMs: 1_000,
        }), negative.expectedCode);
      } else if (negative.mutation === "ttl_low") {
        await expectRejected((mutationLease.acquire as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "runtime-a", ttlMs: 999,
        }), negative.expectedCode);
      } else if (negative.mutation === "ttl_high") {
        await expectRejected((mutationLease.acquire as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), key: "negative", holder: "runtime-a", ttlMs: 300_001,
        }), negative.expectedCode);
      } else if (negative.mutation === "limit_low") {
        await expectRejected((mutationJournal.read as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", limit: 0,
        }), negative.expectedCode);
      } else if (negative.mutation === "limit_high") {
        await expectRejected((mutationJournal.read as (input: unknown) => Promise<unknown>)({
          owner: owner(ownerA), streamKey: "negative", limit: 201,
        }), negative.expectedCode);
      } else if (negative.mutation === "invalid_clock") {
        mutationClock.set({});
        await expectRejected(mutationLease.acquire({ owner: owner(ownerA), key: "clock-invalid", holder: "runtime-a", ttlMs: 1_000 }), negative.expectedCode);
        mutationClock.set(reading(0, 0));
      } else if (negative.mutation === "missing_validator") {
        await expectRejected(mutationJournal.append({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]), leaseFence: 1n,
        }), negative.expectedCode);
      } else if (negative.mutation === "owner_crossing_read") {
        const isolatedJournal = createJournalStoreKernel({});
        await isolatedJournal.append({
          owner: owner(ownerA), streamKey: "negative", expectedPhysicalOffset: 0n, bytes: Uint8Array.from([1]),
        });
        expect(await isolatedJournal.read({ owner: owner(ownerB), streamKey: "negative", limit: 1 })).toEqual({
          entries: [], end: true,
        });
      } else if (negative.mutation === "owner_crossing_assert") {
        expectThrown(() => mutationLease.assertCurrentFence({ owner: owner(ownerB), key: "negative", fence: 1n }), negative.expectedCode);
      } else {
        throw new Error(`unknown closed mutation ${negative.mutation}`);
      }
    }

    const leaseSource = readFileSync(new URL("../../src/storage/lease-store.ts", import.meta.url), "utf8");
    const journalSource = readFileSync(new URL("../../src/storage/journal-store.ts", import.meta.url), "utf8");
    expect((leaseSource.match(/^export /gm) ?? []).length).toBe(4);
    expect((journalSource.match(/^export /gm) ?? []).length).toBe(2);
    expect(leaseSource).toContain("export type LeaseFenceValidator");
    expect(journalSource).toContain("import type { LeaseFenceValidator }");
    const forbiddenIdentifierPatterns = [
      "Da" + "te",
      "set" + "Timeout",
      "set" + "Interval",
      "locale" + "Compare",
      "perfor" + "mance",
      "pro" + "cess",
      "environ" + "ment",
      "pa" + "th",
      "f" + "s",
      "Atomic" + "Store",
    ].map((token) => new RegExp(`\\b${token}\\b`));
    const forbiddenExactPatterns = [
      new RegExp("Math" + "\\." + "random"),
      new RegExp("node" + ":" + "crypto"),
    ];
    for (const source of [leaseSource, journalSource]) {
      for (const pattern of [...forbiddenIdentifierPatterns, ...forbiddenExactPatterns]) {
        expect(source).not.toMatch(pattern);
      }
      expect(source).toContain("function runGate");
      expect(source).toContain("createRuntimeHostError");
    }
  });
});

function clockAdvance(clock: ControlledClock, wallTimeMs: number, monotonicMs: number): void {
  clock.set(reading(wallTimeMs, monotonicMs));
}
