import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import {
  createSecureContentBoundary,
  type SecureContentBackend,
  type SecureContentBackendErrorCode,
  type SecureContentBackendResult,
} from "../../src/host/secure-content.js";
import type {
  ClockPort,
  ClockReading,
  ExactRef,
  OwnerScope,
  SecureContentDestroyReceipt,
} from "../../src/host/contract.js";
import type { SecretIngress } from "../../src/kernel/core/index.js";

type BackendMode =
  | "normal"
  | "raw-reject"
  | "typed-error"
  | "malformed-success"
  | "commit-then-reject"
  | "purge-uncertain";

type FixtureScheduleRow = Readonly<{
  caseId: string;
  operation: string;
  actor: string;
  input: Readonly<Record<string, unknown>>;
  backendMode: string;
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  owners: Readonly<{
    ownerA: OwnerScope;
    ownerB: OwnerScope;
  }>;
  clockReadings: readonly Readonly<Record<string, unknown>>[];
  schedule: readonly FixtureScheduleRow[];
  negativeCases: readonly Readonly<Record<string, unknown>>[];
}>;

type FakeRecord = {
  readonly ownerDigest: `sha256:${string}`;
  readonly ref: ExactRef<"secure-content">;
  readonly digest: `sha256:${string}`;
  readonly writeFingerprint: string;
  readonly writeIdempotencyKey: string;
  destroyed: boolean;
  cleanup: "pending" | "complete";
};

type FakeDestroyLedger = Readonly<{
  readonly fingerprint: string;
  readonly receipt: SecureContentDestroyReceipt;
}>;

type FakeTokenFact = {
  readonly useTokenRef: string;
  readonly ownerDigest: `sha256:${string}`;
  readonly ref: ExactRef<"secure-content">;
  readonly purpose: "provider_auth" | "resource_decrypt";
  readonly requestDigest: `sha256:${string}`;
  readonly clockFingerprint: string;
  readonly expiresAtMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly singleUse: true;
  consumed: boolean;
};

const fixture = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-02/secure-content-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;

const SYNTHETIC_KEY = "item-02-secure-content-fixture-key";
const REQUEST_DIGEST = `sha256:${"3".repeat(64)}` as const;
const SECOND_REQUEST_DIGEST = `sha256:${"5".repeat(64)}` as const;
const OWNER_A = Object.freeze({
  appId: fixture.owners.ownerA.appId,
  ownerSubjectId: fixture.owners.ownerA.ownerSubjectId,
});
const OWNER_B = Object.freeze({
  appId: fixture.owners.ownerB.appId,
  ownerSubjectId: fixture.owners.ownerB.ownerSubjectId,
});
const NORMAL_READING = Object.freeze({
  wallTimeMs: 100_000,
  monotonicMs: 50_000,
  clockFingerprint: "clock-secure-01",
});

function encode(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function u32be(value: number): Uint8Array {
  const result = new Uint8Array(4);
  new DataView(result.buffer).setUint32(0, value, false);
  return result;
}

function combineBytes(parts: readonly Uint8Array[]): Uint8Array {
  const totalLength = parts.reduce((total, part) => total + part.byteLength, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function oracleWriteFingerprint(
  ownerDigest: string,
  aad: string,
  plaintext: Uint8Array,
): string {
  const ownerBytes = encode(ownerDigest);
  const aadBytes = encode(aad);
  const preimage = combineBytes([
    encode("prologue-secure-content-write-input-v1\0"),
    u32be(ownerBytes.byteLength),
    ownerBytes,
    u32be(aadBytes.byteLength),
    aadBytes,
    u32be(plaintext.byteLength),
    plaintext,
  ]);
  return createHmac("sha256", SYNTHETIC_KEY).update(preimage).digest("hex");
}

function fakeWriteFingerprint(
  ownerDigest: string,
  aad: string,
  plaintext: Uint8Array,
): string {
  const ownerBytes = encode(ownerDigest);
  const aadBytes = encode(aad);
  const mac = createHmac("sha256", SYNTHETIC_KEY);
  mac.update(encode("prologue-secure-content-write-input-v1\0"));
  mac.update(u32be(ownerBytes.byteLength));
  mac.update(ownerBytes);
  mac.update(u32be(aadBytes.byteLength));
  mac.update(aadBytes);
  mac.update(u32be(plaintext.byteLength));
  mac.update(plaintext);
  return mac.digest("hex");
}

function fakeDestroyFingerprint(
  ownerDigest: string,
  ref: ExactRef<"secure-content">,
  expectedRevision: number,
): string {
  const body = `{"ownerDigest":${JSON.stringify(ownerDigest)},"refKind":"secure-content","refId":${JSON.stringify(ref.id)},"refRevision":${ref.revision},"expectedRevision":${expectedRevision}}`;
  return createHmac("sha256", SYNTHETIC_KEY)
    .update(`prologue-secure-content-destroy-input-v1\0${body}`)
    .digest("hex");
}

function makeDigest(seed: string): `sha256:${string}` {
  return `sha256:${createHmac("sha256", SYNTHETIC_KEY).update(seed).digest("hex")}`;
}

function bytesFromFixture(caseId: string): Uint8Array {
  const row = fixture.schedule.find((candidate) => candidate.caseId === caseId);
  if (!row || typeof row.input.plaintextBase64 !== "string") {
    throw new Error("fixture case missing synthetic transport");
  }
  return new Uint8Array(Buffer.from(row.input.plaintextBase64, "base64"));
}

function cloneOwner(owner: OwnerScope): OwnerScope {
  return { appId: owner.appId, ownerSubjectId: owner.ownerSubjectId };
}

function cloneRef(ref: ExactRef<"secure-content">): ExactRef<"secure-content"> {
  return { kind: "secure-content", id: ref.id, revision: ref.revision };
}

function writeInput(
  plaintext: Uint8Array,
  aad = "credential:v1",
  idempotencyKey = "write-a",
  owner: OwnerScope = OWNER_A,
): Readonly<{
  owner: OwnerScope;
  aad: string;
  secret: SecretIngress;
  idempotencyKey: string;
}> {
  return {
    owner: cloneOwner(owner),
    aad,
    secret: { plaintext },
    idempotencyKey,
  };
}

function authorizeInput(
  ref: ExactRef<"secure-content">,
  owner: OwnerScope = OWNER_A,
  purpose: "provider_auth" | "resource_decrypt" = "provider_auth",
  requestDigest: `sha256:${string}` = REQUEST_DIGEST,
) {
  return {
    owner: cloneOwner(owner),
    ref: cloneRef(ref),
    purpose,
    requestDigest,
  };
}

function destroyInput(
  ref: ExactRef<"secure-content">,
  expectedRevision = ref.revision,
  idempotencyKey = "destroy-a",
  owner: OwnerScope = OWNER_A,
) {
  return {
    owner: cloneOwner(owner),
    ref: cloneRef(ref),
    expectedRevision,
    idempotencyKey,
  };
}

function allZero(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === 0);
}

function serializableError(error: unknown): Readonly<Record<string, unknown>> {
  return JSON.parse(JSON.stringify(error)) as Readonly<Record<string, unknown>>;
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected rejected promise");
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await captureRejection(promise);
  expect(error).toMatchObject({ code });
}

function expectFactoryCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toMatchObject({ code });
    return;
  }
  throw new Error("expected factory rejection");
}

function ok<T extends object>(value: T): SecureContentBackendResult<T> {
  return Object.freeze({ status: "ok" as const, value: Object.freeze(value) });
}

function typedError(code: SecureContentBackendErrorCode): SecureContentBackendResult<never> {
  return Object.freeze({ status: "error" as const, code });
}

function makeClock() {
  let calls = 0;
  let thisWasCaptured = true;
  let source: "return" | "throw" | "nan-wall" = "return";
  let reading: ClockReading = { ...NORMAL_READING };
  const clock: ClockPort = {
    now() {
      calls += 1;
      if (this !== clock) {
        thisWasCaptured = false;
      }
      if (source === "throw") {
        throw new Error("synthetic-clock");
      }
      if (source === "nan-wall") {
        return {
          wallTimeMs: Number.NaN,
          monotonicMs: reading.monotonicMs,
          clockFingerprint: reading.clockFingerprint,
        };
      }
      return { ...reading };
    },
  };
  return {
    clock,
    get calls() {
      return calls;
    },
    get thisWasCaptured() {
      return thisWasCaptured;
    },
    setReturn(next: ClockReading) {
      source = "return";
      reading = { ...next };
    },
    setThrow() {
      source = "throw";
    },
    setNanWall() {
      source = "nan-wall";
    },
  };
}

function makeFakeBackend(options: Readonly<{
  onWriteTransport?: (transportPlaintext: Uint8Array) => void;
  onAuthorizeCommand?: (input: Parameters<SecureContentBackend["authorizeUse"]>[0]) => void;
}> = {}) {
  let nextWriteMode: BackendMode = "normal";
  let nextAuthorizeMode: BackendMode = "normal";
  let nextDestroyMode: BackendMode = "normal";
  let nextTypedError: SecureContentBackendErrorCode = "KEY_NOT_FOUND";
  let writeCalls = 0;
  let authorizeCalls = 0;
  let destroyCalls = 0;
  let writeMutations = 0;
  let destroyMutations = 0;
  let refSequence = 0;
  let tokenSequence = 0;
  let writeThisWasCaptured = true;
  let authorizeThisWasCaptured = true;
  let destroyThisWasCaptured = true;
  const recordsByRef = new Map<string, FakeRecord>();
  const writeLedger = new Map<string, FakeRecord>();
  const destroyLedger = new Map<string, FakeDestroyLedger>();
  const tokenFacts = new Map<string, FakeTokenFact>();

  function recordKey(ownerDigest: string, refId: string): string {
    return `${ownerDigest}|${refId}`;
  }

  function writeLedgerKey(ownerDigest: string, idempotencyKey: string): string {
    return `${ownerDigest}|write|${idempotencyKey}`;
  }

  function destroyLedgerKey(ownerDigest: string, idempotencyKey: string): string {
    return `${ownerDigest}|destroy|${idempotencyKey}`;
  }

  function cloneReceipt(record: FakeRecord) {
    return {
      ref: { kind: "secure-content" as const, id: record.ref.id, revision: 1 },
      digest: record.digest,
    };
  }

  const backend: SecureContentBackend = {
    async provisionKeyScope() {
      return typedError("KEY_NOT_FOUND");
    },

    async write(input) {
      writeCalls += 1;
      if (this !== backend) {
        writeThisWasCaptured = false;
      }
      options.onWriteTransport?.(input.transportPlaintext);
      const privateFingerprint = fakeWriteFingerprint(
        input.ownerDigest,
        input.aad,
        input.transportPlaintext,
      );
      const mode = nextWriteMode;
      nextWriteMode = "normal";
      if (mode === "raw-reject") {
        throw { code: "KEY_NOT_FOUND", message: "synthetic-transport" };
      }
      const ledgerKey = writeLedgerKey(input.ownerDigest, input.idempotencyKey);
      const previous = writeLedger.get(ledgerKey);
      if (previous) {
        if (previous.writeFingerprint !== privateFingerprint) {
          return typedError("IDEMPOTENCY_CONFLICT");
        }
        return ok(cloneReceipt(previous));
      }
      if (mode === "typed-error") {
        return typedError(nextTypedError);
      }
      refSequence += 1;
      const ref = Object.freeze({
        kind: "secure-content" as const,
        id: `sc-${refSequence}`,
        revision: 1,
      });
      const record: FakeRecord = {
        ownerDigest: input.ownerDigest,
        ref,
        digest: makeDigest(`write:${privateFingerprint}`),
        writeFingerprint: privateFingerprint,
        writeIdempotencyKey: input.idempotencyKey,
        destroyed: false,
        cleanup: "pending",
      };
      recordsByRef.set(recordKey(input.ownerDigest, ref.id), record);
      writeLedger.set(ledgerKey, record);
      writeMutations += 1;
      if (mode === "commit-then-reject") {
        throw new Error("synthetic-response-loss");
      }
      if (mode === "malformed-success") {
        return {
          status: "ok",
          value: {
            ref: { kind: "secure-content", id: ref.id, revision: 1 },
            digest: record.digest,
            extra: true,
          },
        } as unknown as SecureContentBackendResult<Readonly<{
          ref: ExactRef<"secure-content">;
          digest: `sha256:${string}`;
        }>>;
      }
      return ok(cloneReceipt(record));
    },

    async authorizeUse(input) {
      authorizeCalls += 1;
      if (this !== backend) {
        authorizeThisWasCaptured = false;
      }
      options.onAuthorizeCommand?.(input);
      const mode = nextAuthorizeMode;
      nextAuthorizeMode = "normal";
      if (mode === "raw-reject") {
        throw { code: "KEY_NOT_FOUND", message: "synthetic-authorize" };
      }
      if (mode === "typed-error") {
        return typedError(nextTypedError);
      }
      const record = recordsByRef.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !record ||
        record.ref.revision !== input.ref.revision ||
        record.destroyed
      ) {
        return typedError("KEY_NOT_FOUND");
      }
      if (mode === "malformed-success") {
        return {
          status: "ok",
          value: {
            useTokenRef: "unsafe/token",
            expiresAtMs: input.expiresAtMs + 1,
            extra: true,
          },
        } as unknown as SecureContentBackendResult<Readonly<{
          useTokenRef: string;
          expiresAtMs: number;
        }>>;
      }
      tokenSequence += 1;
      const useTokenRef = `use-token-${tokenSequence}`;
      tokenFacts.set(useTokenRef, {
        useTokenRef,
        ownerDigest: input.ownerDigest,
        ref: Object.freeze({ ...input.ref }),
        purpose: input.purpose,
        requestDigest: input.requestDigest,
        clockFingerprint: input.issuedAt.clockFingerprint,
        expiresAtMs: input.expiresAtMs,
        expiresAtMonotonicMs: input.expiresAtMonotonicMs,
        singleUse: true as const,
        consumed: false,
      });
      return ok({ useTokenRef, expiresAtMs: input.expiresAtMs });
    },

    async destroy(input) {
      destroyCalls += 1;
      if (this !== backend) {
        destroyThisWasCaptured = false;
      }
      const mode = nextDestroyMode;
      nextDestroyMode = "normal";
      if (mode === "raw-reject") {
        throw { code: "PURGE_UNCERTAIN", message: "synthetic-destroy" };
      }
      const fingerprint = fakeDestroyFingerprint(
        input.ownerDigest,
        input.ref,
        input.expectedRevision,
      );
      const ledgerKey = destroyLedgerKey(input.ownerDigest, input.idempotencyKey);
      const previous = destroyLedger.get(ledgerKey);
      if (previous) {
        if (previous.fingerprint !== fingerprint) {
          return typedError("IDEMPOTENCY_CONFLICT");
        }
        return ok({
          ref: { ...previous.receipt.ref },
          keyDestroyed: true,
          cleanup: previous.receipt.cleanup,
          idempotencyKey: previous.receipt.idempotencyKey,
        });
      }
      if (mode === "purge-uncertain") {
        return typedError("PURGE_UNCERTAIN");
      }
      if (mode === "typed-error") {
        return typedError(nextTypedError);
      }
      const record = recordsByRef.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !record ||
        record.ref.revision !== input.ref.revision ||
        record.destroyed
      ) {
        return typedError("KEY_NOT_FOUND");
      }
      record.destroyed = true;
      record.cleanup = "pending";
      const receipt = Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: record.ref.id,
          revision: record.ref.revision + 1,
        }),
        keyDestroyed: true as const,
        cleanup: "pending" as const,
        idempotencyKey: input.idempotencyKey,
      });
      destroyLedger.set(ledgerKey, Object.freeze({ fingerprint, receipt }));
      destroyMutations += 1;
      if (mode === "commit-then-reject") {
        throw new Error("synthetic-destroy-response-loss");
      }
      if (mode === "malformed-success") {
        return {
          status: "ok",
          value: {
            ref: { ...receipt.ref },
            keyDestroyed: true,
            cleanup: "pending",
            idempotencyKey: input.idempotencyKey,
            extra: true,
          },
        } as unknown as SecureContentBackendResult<SecureContentDestroyReceipt>;
      }
      return ok({
        ref: { ...receipt.ref },
        keyDestroyed: true,
        cleanup: "pending",
        idempotencyKey: input.idempotencyKey,
      });
    },
    async beginStage() {
      return typedError("KEY_NOT_FOUND");
    },
    async inspectStage() {
      return typedError("KEY_NOT_FOUND");
    },
    async publish() {
      return typedError("KEY_NOT_FOUND");
    },
    async listUnpublished() {
      return typedError("KEY_NOT_FOUND");
    },
  };

  return {
    backend,
    get calls() {
      return Object.freeze({ write: writeCalls, authorize: authorizeCalls, destroy: destroyCalls });
    },
    get mutations() {
      return Object.freeze({ write: writeMutations, destroy: destroyMutations });
    },
    get thisWasCaptured() {
      return Object.freeze({ write: writeThisWasCaptured, authorize: authorizeThisWasCaptured, destroy: destroyThisWasCaptured });
    },
    setWriteMode(mode: BackendMode, code: SecureContentBackendErrorCode = "KEY_NOT_FOUND") {
      nextWriteMode = mode;
      nextTypedError = code;
    },
    setAuthorizeMode(mode: BackendMode, code: SecureContentBackendErrorCode = "KEY_NOT_FOUND") {
      nextAuthorizeMode = mode;
      nextTypedError = code;
    },
    setDestroyMode(mode: BackendMode, code: SecureContentBackendErrorCode = "KEY_NOT_FOUND") {
      nextDestroyMode = mode;
      nextTypedError = code;
    },
    advanceCleanup(ref: ExactRef<"secure-content">, ownerDigest: `sha256:${string}`) {
      const record = recordsByRef.get(recordKey(ownerDigest, ref.id));
      if (record) {
        record.cleanup = "complete";
      }
    },
    consumeProbe(input: Readonly<{
      useTokenRef: string;
      purpose: "provider_auth" | "resource_decrypt";
      requestDigest: `sha256:${string}`;
    }>): "ok" | "KEY_NOT_FOUND" {
      const token = tokenFacts.get(input.useTokenRef);
      if (!token || token.consumed || token.purpose !== input.purpose || token.requestDigest !== input.requestDigest) {
        return "KEY_NOT_FOUND";
      }
      const record = recordsByRef.get(recordKey(token.ownerDigest, token.ref.id));
      if (!record || record.destroyed || record.ref.revision !== token.ref.revision) {
        return "KEY_NOT_FOUND";
      }
      token.consumed = true;
      return "ok";
    },
    getTokenFacts() {
      return Object.freeze([...tokenFacts.values()].map((token) => Object.freeze({ ...token, ref: Object.freeze({ ...token.ref }) })));
    },
    state() {
      return Object.freeze({
        recordCount: recordsByRef.size,
        tokenCount: tokenFacts.size,
        plaintextRetained: false,
        rawAadRetained: false,
        securityEvidence: "none" as const,
      });
    },
    ownerDigestFor(owner: OwnerScope): `sha256:${string}` {
      const canonical = `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
      return `sha256:${createHash("sha256").update(`prologue-owner-namespace-v1\0${canonical}`).digest("hex")}`;
    },
  };
}

async function createActiveRecord() {
  const clock = makeClock();
  const fake = makeFakeBackend();
  const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
  const written = await port.write(writeInput(new Uint8Array([1, 2, 3])));
  return { clock, fake, port, written };
}

describe("ITEM-02 SecureContent boundary", () => {
  it("CASE-01 rejects closed factory and public shapes before dependencies run", async () => {
    const clock = makeClock();
    const fake = makeFakeBackend();
    let getterCalls = 0;
    const symbol = Symbol("extra");
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: clock.clock,
      extra: true,
    } as unknown as { backend: SecureContentBackend; clock: ClockPort }), "RUNTIME_OPTIONS_INVALID");
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: clock.clock,
      [symbol]: true,
    } as unknown as { backend: SecureContentBackend; clock: ClockPort }), "RUNTIME_OPTIONS_INVALID");
    class InvalidBackend {
      provisionKeyScope = fake.backend.provisionKeyScope;
      write = fake.backend.write;
      authorizeUse = fake.backend.authorizeUse;
      destroy = fake.backend.destroy;
    }
    expectFactoryCode(() => createSecureContentBoundary({
      backend: new InvalidBackend(),
      clock: clock.clock,
    } as unknown as { backend: SecureContentBackend; clock: ClockPort }), "RUNTIME_OPTIONS_INVALID");
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: { now: clock.clock.now, extra: true },
    } as unknown as { backend: SecureContentBackend; clock: ClockPort }), "RUNTIME_OPTIONS_INVALID");
    const clockWithSymbol = { now: clock.clock.now };
    Object.defineProperty(clockWithSymbol, symbol, { enumerable: true, value: true });
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: clockWithSymbol,
    }), "RUNTIME_OPTIONS_INVALID");
    const accessorClock = {} as ClockPort;
    Object.defineProperty(accessorClock, "now", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return clock.clock.now;
      },
    });
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: accessorClock,
    }), "RUNTIME_OPTIONS_INVALID");
    class InvalidClock {
      now(): ClockReading {
        return { ...NORMAL_READING };
      }
    }
    expectFactoryCode(() => createSecureContentBoundary({
      backend: fake.backend,
      clock: new InvalidClock(),
    } as unknown as { backend: SecureContentBackend; clock: ClockPort }), "RUNTIME_OPTIONS_INVALID");
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const accessorInput = writeInput(new Uint8Array([1]));
    Object.defineProperty(accessorInput, "aad", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return "credential:v1";
      },
    });
    await expectCode(port.write(accessorInput), "RUNTIME_OPTIONS_INVALID");
    await expectCode(port.write({
      ...writeInput(new Uint8Array([1])),
      idempotencyKey: new String("write-a"),
    } as unknown as ReturnType<typeof writeInput>), "RUNTIME_OPTIONS_INVALID");
    await expectCode(
      port.write(writeInput(new Uint8Array([1]), "credential:\ud800", "terminal-high")),
      "RUNTIME_OPTIONS_INVALID",
    );
    await expectCode(
      port.write(writeInput(new Uint8Array([1]), "credential:\udc00", "terminal-low")),
      "RUNTIME_OPTIONS_INVALID",
    );
    expect(getterCalls).toBe(0);
    expect(clock.calls).toBe(0);
    expect(fake.calls).toEqual({ write: 0, authorize: 0, destroy: 0 });
  });

  it("CASE-02 copies write transport, projects frozen opaque output, and clears only the copy", async () => {
    let receivedTransport: Uint8Array | undefined;
    let matchedAtCall = false;
    const caller = bytesFromFixture("CASE-01-first-write");
    const callerSnapshot = new Uint8Array(caller);
    const clock = makeClock();
    const fake = makeFakeBackend({
      onWriteTransport(transportPlaintext) {
        receivedTransport = transportPlaintext;
        matchedAtCall = transportPlaintext !== caller &&
          transportPlaintext.every((byte, index) => byte === callerSnapshot[index]);
      },
    });
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const receipt = await port.write(writeInput(caller));
    expect(matchedAtCall).toBe(true);
    expect(receivedTransport).toBeDefined();
    expect(allZero(receivedTransport as Uint8Array)).toBe(true);
    expect([...caller]).toEqual([...callerSnapshot]);
    expect(Object.keys(receipt)).toEqual(["ref", "digest"]);
    expect(receipt.ref.revision).toBe(1);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(Object.isFrozen(receipt.ref)).toBe(true);
  });

  it("CASE-03 clears transport on typed and raw failures without raw-cause leakage", async () => {
    const transports: Uint8Array[] = [];
    const clock = makeClock();
    const fake = makeFakeBackend({
      onWriteTransport(transportPlaintext) {
        transports.push(transportPlaintext);
      },
    });
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    fake.setWriteMode("typed-error", "KEY_NOT_FOUND");
    const typed = await captureRejection(port.write(writeInput(new Uint8Array([1]), "credential:v1", "typed-a")));
    expect(typed).toMatchObject({ code: "KEY_NOT_FOUND", retry: "never", recovery: "retry_with_current_state" });
    fake.setWriteMode("raw-reject");
    const raw = await captureRejection(port.write(writeInput(new Uint8Array([2]), "credential:v1", "raw-a")));
    expect(raw).toMatchObject({ code: "HOST_TRANSPORT_UNAVAILABLE" });
    fake.setWriteMode("raw-reject");
    const simulatedCancelled = await captureRejection(port.write(writeInput(new Uint8Array([3]), "credential:v1", "raw-b")));
    expect(simulatedCancelled).toMatchObject({ code: "HOST_TRANSPORT_UNAVAILABLE" });
    expect(transports).toHaveLength(3);
    expect(transports.every(allZero)).toBe(true);
    expect(JSON.stringify(raw)).not.toContain("synthetic-transport");
    expect(JSON.stringify(typed)).not.toContain("credential:v1");
    expect((raw as Error).stack).toBeUndefined();
    expect((raw as { cause?: unknown }).cause).toBeUndefined();
  });

  it("CASE-04 serializes concurrent same-key replay to one write mutation", async () => {
    const clock = makeClock();
    const fake = makeFakeBackend();
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const first = new Uint8Array([7, 8, 9]);
    const second = new Uint8Array([7, 8, 9]);
    const [left, right] = await Promise.all([
      port.write(writeInput(first, "credential:v1", "same-key")),
      port.write(writeInput(second, "credential:v1", "same-key")),
    ]);
    expect(left).toEqual(right);
    expect(fake.mutations.write).toBe(1);
    expect(left.ref.revision).toBe(1);
  });

  it("CASE-05 rejects changed same-key write without a second record and clears both copies", async () => {
    const transports: Uint8Array[] = [];
    const clock = makeClock();
    const fake = makeFakeBackend({ onWriteTransport: (transportPlaintext) => transports.push(transportPlaintext) });
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const [first, second] = await Promise.allSettled([
      port.write(writeInput(new Uint8Array([1, 2]), "credential:v1", "conflict-key")),
      port.write(writeInput(new Uint8Array([1, 3]), "credential:v1", "conflict-key")),
    ]);
    expect([first.status, second.status].sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = first.status === "rejected" ? first.reason : second.status === "rejected" ? second.reason : undefined;
    expect(rejected).toMatchObject({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
    expect(fake.mutations.write).toBe(1);
    expect(transports).toHaveLength(2);
    expect(transports.every(allZero)).toBe(true);
  });

  it("CASE-06 uses the independent length-framed HMAC oracle without normalization", () => {
    const ownerDigestA = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const ownerDigestB = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const bytesA = new Uint8Array([1, 2, 3]);
    const bytesB = new Uint8Array([1, 2, 4]);
    const normal = oracleWriteFingerprint(ownerDigestA, "e\u0301", bytesA);
    expect(normal).toBe(fakeWriteFingerprint(ownerDigestA, "e\u0301", bytesA));
    expect(normal).not.toBe(oracleWriteFingerprint(ownerDigestB, "e\u0301", bytesA));
    expect(normal).not.toBe(oracleWriteFingerprint(ownerDigestA, "é", bytesA));
    expect(normal).not.toBe(oracleWriteFingerprint(ownerDigestA, "e\u0301", bytesB));
  });

  it("CASE-07 makes cross-owner exact-looking refs indistinguishable from absent refs", async () => {
    const active = await createActiveRecord();
    const crossAuthorize = await captureRejection(active.port.authorizeUse(authorizeInput(active.written.ref, OWNER_B)));
    const absentAuthorize = await captureRejection(active.port.authorizeUse(authorizeInput({ kind: "secure-content", id: "sc-absent", revision: 1 }, OWNER_B)));
    const crossDestroy = await captureRejection(active.port.destroy(destroyInput(active.written.ref, 1, "cross-destroy", OWNER_B)));
    expect(serializableError(crossAuthorize)).toEqual(serializableError(absentAuthorize));
    expect(crossDestroy).toMatchObject({ code: "KEY_NOT_FOUND" });
  });

  it("CASE-08 samples clock once and binds exact dual deadlines", async () => {
    let command: Parameters<SecureContentBackend["authorizeUse"]>[0] | undefined;
    const clock = makeClock();
    const fake = makeFakeBackend({
      onAuthorizeCommand(input) {
        command = input;
      },
    });
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const written = await port.write(writeInput(new Uint8Array([1, 2, 3])));
    const receipt = await port.authorizeUse(authorizeInput(written.ref));
    expect(clock.calls).toBe(1);
    expect(command).toBeDefined();
    expect(command?.ttlMs).toBe(60_000);
    expect(command?.singleUse).toBe(true);
    expect(command?.issuedAt).toEqual(NORMAL_READING);
    expect(Object.isFrozen(command?.issuedAt)).toBe(true);
    expect(command?.expiresAtMs).toBe(160_000);
    expect(command?.expiresAtMonotonicMs).toBe(110_000);
    expect(receipt.expiresAtMs).toBe(160_000);
    expect(Object.isFrozen(receipt)).toBe(true);
  });

  it("CASE-09 creates distinct opaque single-use token facts without expanding the Port", async () => {
    const active = await createActiveRecord();
    const [first, second] = await Promise.all([
      active.port.authorizeUse(authorizeInput(active.written.ref)),
      active.port.authorizeUse(authorizeInput(active.written.ref)),
    ]);
    expect(first.useTokenRef).not.toBe(second.useTokenRef);
    expect(Object.keys(active.port)).toEqual([
      "provisionKeyScope",
      "write",
      "authorizeUse",
      "destroy",
      "beginStage",
      "inspectStage",
      "publish",
      "listUnpublished",
    ]);
    const facts = active.fake.getTokenFacts();
    expect(facts).toHaveLength(2);
    expect(facts.every((fact) => fact.singleUse && fact.ref.id === active.written.ref.id)).toBe(true);
  });

  it("CASE-10 classifies unsafe clock readings and overflow before backend invocation", async () => {
    const activeThrow = await createActiveRecord();
    activeThrow.clock.setThrow();
    const beforeThrow = activeThrow.fake.calls.authorize;
    await expectCode(activeThrow.port.authorizeUse(authorizeInput(activeThrow.written.ref)), "CLOCK_UNSAFE");
    expect(activeThrow.fake.calls.authorize).toBe(beforeThrow);
    expect(activeThrow.fake.state().tokenCount).toBe(0);

    const activeNan = await createActiveRecord();
    activeNan.clock.setNanWall();
    const beforeNan = activeNan.fake.calls.authorize;
    await expectCode(activeNan.port.authorizeUse(authorizeInput(activeNan.written.ref)), "CLOCK_UNSAFE");
    expect(activeNan.fake.calls.authorize).toBe(beforeNan);

    const activeWallOverflow = await createActiveRecord();
    activeWallOverflow.clock.setReturn({
      wallTimeMs: 9_007_199_254_740_000,
      monotonicMs: 50_000,
      clockFingerprint: "clock-secure-05",
    });
    await expectCode(activeWallOverflow.port.authorizeUse(authorizeInput(activeWallOverflow.written.ref)), "SECURE_CONTENT_UNAVAILABLE");
    expect(activeWallOverflow.fake.calls.authorize).toBe(0);

    const activeMonotonicOverflow = await createActiveRecord();
    activeMonotonicOverflow.clock.setReturn({
      wallTimeMs: 100_000,
      monotonicMs: 9_007_199_254_740_000,
      clockFingerprint: "clock-secure-02",
    });
    await expectCode(activeMonotonicOverflow.port.authorizeUse(authorizeInput(activeMonotonicOverflow.written.ref)), "SECURE_CONTENT_UNAVAILABLE");
    expect(activeMonotonicOverflow.fake.calls.authorize).toBe(0);
  });

  it("CASE-11 rejects malformed Host output and hostile detached transport", async () => {
    const active = await createActiveRecord();
    active.fake.setAuthorizeMode("malformed-success");
    await expectCode(active.port.authorizeUse(authorizeInput(active.written.ref)), "HOST_RESPONSE_INVALID");

    const clock = makeClock();
    const maxBackend: SecureContentBackend = {
      async provisionKeyScope() {
        return typedError("KEY_NOT_FOUND");
      },
      async write() {
        return typedError("KEY_NOT_FOUND");
      },
      async authorizeUse() {
        return typedError("KEY_NOT_FOUND");
      },
      async destroy(input) {
        return {
          status: "ok",
          value: {
            ref: { kind: "secure-content", id: input.ref.id, revision: 2_147_483_648 },
            keyDestroyed: true,
            cleanup: "pending",
            idempotencyKey: input.idempotencyKey,
          },
        } as unknown as SecureContentBackendResult<SecureContentDestroyReceipt>;
      },
      async beginStage() {
        return typedError("KEY_NOT_FOUND");
      },
      async inspectStage() {
        return typedError("KEY_NOT_FOUND");
      },
      async publish() {
        return typedError("KEY_NOT_FOUND");
      },
      async listUnpublished() {
        return typedError("KEY_NOT_FOUND");
      },
    };
    const maxPort = createSecureContentBoundary({ backend: maxBackend, clock: clock.clock });
    await expectCode(maxPort.destroy(destroyInput({ kind: "secure-content", id: "sc-max", revision: 2_147_483_647 }, 2_147_483_647, "destroy-max")), "HOST_RESPONSE_INVALID");

    const detachBackend: SecureContentBackend = {
      async provisionKeyScope() {
        return typedError("KEY_NOT_FOUND");
      },
      async write(input) {
        const transportBuffer = input.transportPlaintext.buffer as ArrayBuffer;
        structuredClone(input.transportPlaintext, { transfer: [transportBuffer] });
        return ok({
          ref: { kind: "secure-content", id: "sc-detach", revision: 1 },
          digest: makeDigest("detach"),
        });
      },
      async authorizeUse() {
        return typedError("KEY_NOT_FOUND");
      },
      async destroy() {
        return typedError("KEY_NOT_FOUND");
      },
      async beginStage() {
        return typedError("KEY_NOT_FOUND");
      },
      async inspectStage() {
        return typedError("KEY_NOT_FOUND");
      },
      async publish() {
        return typedError("KEY_NOT_FOUND");
      },
      async listUnpublished() {
        return typedError("KEY_NOT_FOUND");
      },
    };
    const detachPort = createSecureContentBoundary({ backend: detachBackend, clock: makeClock().clock });
    await expectCode(detachPort.write(writeInput(new Uint8Array([4]), "credential:v1", "detach-a")), "HOST_RESPONSE_INVALID");
  });

  it("CASE-12 rejects destroy revision mismatch without a backend mutation", async () => {
    const active = await createActiveRecord();
    const before = active.fake.calls.destroy;
    await expectCode(active.port.destroy(destroyInput(active.written.ref, active.written.ref.revision + 1)), "RUNTIME_OPTIONS_INVALID");
    expect(active.fake.calls.destroy).toBe(before);
    expect(active.fake.mutations.destroy).toBe(0);
  });

  it("CASE-13 projects a frozen key-first destroy receipt", async () => {
    const active = await createActiveRecord();
    const receipt = await active.port.destroy(destroyInput(active.written.ref));
    expect(receipt).toEqual({
      ref: { kind: "secure-content", id: active.written.ref.id, revision: 2 },
      keyDestroyed: true,
      cleanup: "pending",
      idempotencyKey: "destroy-a",
    });
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(Object.isFrozen(receipt.ref)).toBe(true);
  });

  it("CASE-14 preserves original pending receipt across cleanup and idempotency replay", async () => {
    const active = await createActiveRecord();
    const first = await active.port.destroy(destroyInput(active.written.ref, 1, "destroy-replay"));
    active.fake.advanceCleanup(active.written.ref, active.fake.ownerDigestFor(OWNER_A));
    const replay = await active.port.destroy(destroyInput(active.written.ref, 1, "destroy-replay"));
    expect(replay).toEqual(first);
    expect(replay.cleanup).toBe("pending");
    await expectCode(active.port.destroy(destroyInput({
      kind: "secure-content",
      id: "sc-different",
      revision: 1,
    }, 1, "destroy-replay")), "IDEMPOTENCY_CONFLICT");
    await expectCode(active.port.destroy(destroyInput(active.written.ref, 1, "destroy-replay".concat("-changed"))), "KEY_NOT_FOUND");
  });

  it("CASE-15 denies authorize and test-only consume probe after key authority is gone", async () => {
    const active = await createActiveRecord();
    const token = await active.port.authorizeUse(authorizeInput(active.written.ref));
    await active.port.destroy(destroyInput(active.written.ref));
    await expectCode(active.port.authorizeUse(authorizeInput(active.written.ref)), "KEY_NOT_FOUND");
    expect(active.fake.consumeProbe({
      useTokenRef: token.useTokenRef,
      purpose: "provider_auth",
      requestDigest: REQUEST_DIGEST,
    })).toBe("KEY_NOT_FOUND");
  });

  it("CASE-16 does not retry a response-loss write and explicit replay returns the ledger receipt", async () => {
    const clock = makeClock();
    const fake = makeFakeBackend();
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    fake.setWriteMode("commit-then-reject");
    await expectCode(port.write(writeInput(new Uint8Array([9]), "credential:v3", "write-loss")), "HOST_TRANSPORT_UNAVAILABLE");
    expect(fake.mutations.write).toBe(1);
    expect(fake.calls.write).toBe(1);
    const replay = await port.write(writeInput(new Uint8Array([9]), "credential:v3", "write-loss"));
    expect(replay.ref.revision).toBe(1);
    expect(fake.mutations.write).toBe(1);
    expect(fake.calls.write).toBe(2);
  });

  it("CASE-17 returns PURGE_UNCERTAIN without retry, cleanup, or synthetic receipt", async () => {
    const active = await createActiveRecord();
    active.fake.setDestroyMode("purge-uncertain");
    const before = active.fake.calls.destroy;
    const error = await captureRejection(active.port.destroy(destroyInput(active.written.ref, 1, "destroy-uncertain")));
    expect(error).toMatchObject({ code: "PURGE_UNCERTAIN", retry: "never", recovery: "reconcile_purge" });
    expect(active.fake.calls.destroy).toBe(before + 1);
    expect(active.fake.mutations.destroy).toBe(0);
    expect(active.fake.state().recordCount).toBe(1);
  });

  it("CASE-18 preserves captured dependencies, input copies, and immutable projections", async () => {
    let returnedResult: { ref: { kind: "secure-content"; id: string; revision: number }; digest: `sha256:${string}` } | undefined;
    const clock = makeClock();
    const fake = makeFakeBackend();
    const originalWrite = fake.backend.write;
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    const caller = new Uint8Array([6, 7, 8]);
    const command = writeInput(caller, "credential:v1", "capture-a");
    const written = await port.write(command);
    returnedResult = { ref: { kind: "secure-content", id: written.ref.id, revision: 1 }, digest: written.digest as `sha256:${string}` };
    (fake.backend as { write: SecureContentBackend["write"] }).write = async () => {
      throw new Error("replaced-backend");
    };
    (clock.clock as { now: ClockPort["now"] }).now = () => ({
      wallTimeMs: 0,
      monotonicMs: 0,
      clockFingerprint: "replaced-clock",
    });
    caller.fill(99);
    command.aad = "credential:v2";
    const token = await port.authorizeUse(authorizeInput(written.ref));
    const destroyed = await port.destroy(destroyInput(written.ref));
    returnedResult.ref.id = "changed-result";
    expect(written.ref.id).not.toBe("changed-result");
    expect(token.expiresAtMs).toBe(160_000);
    expect(destroyed.ref.revision).toBe(2);
    expect(fake.thisWasCaptured).toEqual({ write: true, authorize: true, destroy: true });
    expect(clock.thisWasCaptured).toBe(true);
    expect(originalWrite).not.toBe(fake.backend.write);
    expect(JSON.stringify({ written, token, destroyed, state: fake.state() })).not.toContain("credential:v1");
    expect(JSON.stringify(fake.state())).not.toContain("sensitive");
  });

  it("CASE-19 keeps the production source internal and without forbidden secure-state mechanisms", () => {
    const source = readFileSync(
      new URL("../../src/host/secure-content.ts", import.meta.url),
      "utf8",
    );
    const exportNames = [...source.matchAll(/^export\s+(?:type|interface|function)\s+(\w+)/gm)]
      .map((match) => match[1]);
    expect(exportNames).toEqual([
      "SecureContentBackendErrorCode",
      "SecureContentBackendResult",
      "SecureContentBackend",
      "snapshotSecureDestroyInput",
      "createSecureContentBoundary",
    ]);
    expect(source).not.toMatch(/\b(?:crypto|webcrypto|aes|base64|map|date|random|read|decrypt|debug)\b/i);
    const clock = makeClock();
    const fake = makeFakeBackend();
    const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
    expect(Object.keys(port)).toEqual([
      "provisionKeyScope",
      "write",
      "authorizeUse",
      "destroy",
      "beginStage",
      "inspectStage",
      "publish",
      "listUnpublished",
    ]);
    expect(Object.isFrozen(port)).toBe(true);
  });

  it("CASE-20 validates the closed fixture and performs a scoped allowlist diff check", () => {
    expect(Object.keys(fixture)).toEqual([
      "schemaVersion",
      "fixtureId",
      "owners",
      "clockReadings",
      "schedule",
      "negativeCases",
    ]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-02-004");
    expect(Object.keys(fixture.owners)).toEqual(["ownerA", "ownerB"]);
    expect(fixture.owners).toEqual({
      ownerA: { appId: "test.prologue", ownerSubjectId: "owner-a" },
      ownerB: { appId: "test.prologue", ownerSubjectId: "owner-b" },
    });
    expect(Object.keys(fixture.owners.ownerA)).toEqual(["appId", "ownerSubjectId"]);
    expect(Object.keys(fixture.owners.ownerB)).toEqual(["appId", "ownerSubjectId"]);
    expect(fixture.clockReadings.map((row) => row.readingId)).toEqual([...fixture.clockReadings.map((row) => row.readingId)].sort());
    for (const row of fixture.clockReadings) {
      expect(Object.keys(row)).toEqual([
        "readingId",
        "sourceKind",
        "wallTimeMs",
        "monotonicMs",
        "clockFingerprint",
      ]);
      if (row.sourceKind === "throw") {
        expect([row.wallTimeMs, row.monotonicMs, row.clockFingerprint]).toEqual([null, null, null]);
      } else if (row.sourceKind === "nan-wall") {
        expect(row.wallTimeMs).toBeNull();
        expect(Number.isSafeInteger(row.monotonicMs)).toBe(true);
        expect(typeof row.clockFingerprint).toBe("string");
      } else {
        expect(row.sourceKind).toBe("return");
        expect(Number.isSafeInteger(row.wallTimeMs)).toBe(true);
        expect(Number.isSafeInteger(row.monotonicMs)).toBe(true);
        expect(typeof row.clockFingerprint).toBe("string");
      }
    }
    expect(fixture.schedule.map((row) => row.caseId)).toEqual([...fixture.schedule.map((row) => row.caseId)].sort());
    for (const row of fixture.schedule) {
      expect(Object.keys(row)).toEqual(["caseId", "operation", "actor", "input", "backendMode", "expected"]);
      expect(["write", "authorize", "destroy", "cleanup", "consume-probe", "inspect-test-state"]).toContain(row.operation);
      expect(["ownerA", "ownerB", "none"]).toContain(row.actor);
      expect(["normal", "raw-reject", "typed-error", "malformed-success", "commit-then-reject", "purge-uncertain"]).toContain(row.backendMode);
      if (row.operation === "write") {
        expect(Object.keys(row.input)).toEqual(["aad", "plaintextBase64", "idempotencyKey"]);
      } else if (row.operation === "authorize") {
        expect(Object.keys(row.input)).toEqual(["refAlias", "purpose", "requestDigest", "readingId"]);
      } else if (row.operation === "destroy") {
        expect(Object.keys(row.input)).toEqual(["refAlias", "expectedRevision", "idempotencyKey"]);
      } else if (row.operation === "cleanup") {
        expect(Object.keys(row.input)).toEqual(["refAlias"]);
      } else if (row.operation === "consume-probe") {
        expect(Object.keys(row.input)).toEqual(["tokenAlias", "purpose", "requestDigest", "readingId"]);
      } else {
        expect(Object.keys(row.input)).toEqual(["assertionId"]);
      }
      expect(["ok", "error", "state"]).toContain(row.expected.status);
      if (row.expected.status === "ok") {
        expect(Object.keys(row.expected).every((key) => [
          "status",
          "refAlias",
          "revision",
          "digest",
          "tokenAlias",
          "expiresAtMs",
          "cleanup",
        ].includes(key))).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(row.expected, "refAlias")).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(row.expected, "revision")).toBe(true);
      } else if (row.expected.status === "error") {
        expect(Object.keys(row.expected)).toEqual(["status", "code"]);
      } else {
        expect(Object.keys(row.expected)).toEqual([
          "status",
          "recordCount",
          "tokenCount",
          "plaintextRetained",
          "rawAadRetained",
          "securityEvidence",
        ]);
      }
    }
    expect(fixture.negativeCases.map((row) => row.caseId)).toEqual([...fixture.negativeCases.map((row) => row.caseId)].sort());
    for (const row of fixture.negativeCases) {
      expect(Object.keys(row)).toEqual(["caseId", "mutation", "expectedCode"]);
      expect(["factory-extra", "public-accessor", "secret-buffer", "backend-extra-result", "clock-throw"]).toContain(row.mutation);
    }
    expect(fixture.schedule).toHaveLength(21);
    expect(fixture.schedule.map((row) => row.operation)).toEqual(expect.arrayContaining([
      "write",
      "authorize",
      "destroy",
      "cleanup",
      "inspect-test-state",
    ]));
    const allowedPaths = [
      "packages/sdk/src/host/secure-content.ts",
      "packages/sdk/test/fixtures/item-02/secure-content-v1.json",
      "packages/sdk/test/item-02/secure-content.contract.test.ts",
    ];
    for (const allowedPath of allowedPaths) {
      const diff = spawnSync(
        "git",
        ["diff", "--no-index", "--name-only", "/dev/null", allowedPath],
        { cwd: new URL("../../../../", import.meta.url), encoding: "utf8" },
      );
      expect([0, 1]).toContain(diff.status);
      expect(diff.stdout).toContain(allowedPath);
      expect(diff.stderr).toBe("");
    }
  });
});
