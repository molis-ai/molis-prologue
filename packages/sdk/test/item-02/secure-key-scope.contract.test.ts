import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type {
  ClockPort,
  ExactRef,
  OwnerScope,
  SecureContentDestroyReceipt,
} from "../../src/host/contract.js";
import {
  createSecureContentBoundary,
} from "../../src/host/secure-content.js";
import type {
  SecureContentBackend,
  SecureContentBackendErrorCode,
  SecureContentBackendResult,
} from "../../src/host/secure-content.js";

type Digest = `sha256:${string}`;

type ScopeRef = Readonly<{
  kind: "secure-content";
  id: string;
  revision: number;
}>;

type ScopeReceipt = Readonly<{
  ref: ScopeRef;
  digest: Digest;
}>;

type InvalidMarker = Readonly<{
  invalidKind: string;
  value: unknown;
}>;

type ProvisionFixtureInput = Readonly<{
  aad: string | InvalidMarker;
  purpose: string;
  idempotencyKey: string | InvalidMarker;
}>;

type DestroyFixtureInput = Readonly<{
  ref: ScopeRef;
  expectedRevision: number;
  idempotencyKey: string;
}>;

type AuthorizeFixtureInput = Readonly<{
  ref: ScopeRef;
  purpose: "provider_auth" | "resource_decrypt";
  requestDigest: Digest;
}>;

type ExpectedSuccessFact = Readonly<{
  kind: "success";
  ref: ScopeRef;
  digest: Digest;
}>;

type CommittedResponseLostFact = Readonly<{
  kind: "committed-response-lost";
  ref: ScopeRef;
  digest: Digest;
}>;

type SuccessFact = ExpectedSuccessFact | CommittedResponseLostFact;

type ErrorFact = Readonly<{
  kind: "error";
  code: string;
}>;

type MalformedFact = Readonly<{
  kind: "malformed";
  malformation: string;
}>;

type FixtureCase = Readonly<{
  caseId: string;
  operation: "provision" | "authorize" | "destroy" | "response-loss";
  ownerId: string;
  input: ProvisionFixtureInput | DestroyFixtureInput | AuthorizeFixtureInput;
  backendOutcome: SuccessFact | ErrorFact | MalformedFact;
  expected: ExpectedSuccessFact | ErrorFact;
  counters: Readonly<{
    backendCalls: number;
    keyGenerations: number;
    durableRecords: number;
    destroyedRecords: number;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-011";
  owners: readonly Readonly<{
    ownerId: string;
    owner: OwnerScope;
    ownerDigest: Digest;
  }>[];
  cases: readonly FixtureCase[];
}>;

type SafeRuntimeHostError = Error & Readonly<{
  code: string;
  retry: string;
  recovery: string;
  safeRef?: string;
  causeRef?: string;
}>;

type ProvisionMode =
  | "normal"
  | "sync-throw"
  | "raw-reject"
  | "typed-error"
  | "malformed-success"
  | "malformed-error";

type DestroyMode = "normal" | "commit-response-loss" | "purge-uncertain";

type MutableReceiptSource = {
  ref: { kind: "secure-content"; id: string; revision: number };
  digest: Digest;
  extra?: boolean;
};

type FakeRecord = {
  ownerDigest: Digest;
  ref: ExactRef<"secure-content">;
  digest: Digest;
  contentKind: "key_scope";
  destroyed: boolean;
};

const FIXTURE_URL = new URL("../fixtures/item-02/secure-key-scope-v1.json", import.meta.url);
const fixtureSource = readFileSync(FIXTURE_URL, "utf8");
const fixture = JSON.parse(fixtureSource) as Fixture;
const IDENTIFIER_ORACLE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_ORACLE = /^sha256:[a-f0-9]{64}$/;
const AAD_INVALID_KINDS = new Set([
  "aad-empty",
  "aad-utf8-overflow",
  "aad-c0",
  "aad-c1",
  "aad-unpaired-surrogate",
]);
const IDENTIFIER_INVALID_KINDS = new Set([
  "idempotency-empty",
  "idempotency-257-ascii",
  "idempotency-non-ascii",
  "idempotency-leading-punctuation",
  "idempotency-whitespace",
  "idempotency-slash",
  "idempotency-backslash",
]);

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function sha256Text(preimage: string): Digest {
  return `sha256:${createHash("sha256").update(preimage, "utf8").digest("hex")}`;
}

function ownerDigestOracle(owner: OwnerScope): Digest {
  const canonical = `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
  return sha256Text(`prologue-owner-namespace-v1\0${canonical}`);
}

function provisionPreimageOracle(ownerDigest: Digest, aad: string): string {
  return "prologue-secure-content-provision-key-scope-v1\0" +
    `{"aad":${JSON.stringify(aad)},"ownerDigest":${JSON.stringify(ownerDigest)},"purpose":"session"}`;
}

function provisionFingerprintOracle(ownerDigest: Digest, aad: string): Digest {
  return sha256Text(provisionPreimageOracle(ownerDigest, aad));
}

function destroyFingerprintOracle(
  ownerDigest: Digest,
  ref: ExactRef<"secure-content">,
  expectedRevision: number,
): Digest {
  const preimage = "prologue-secure-content-destroy-v1\0" +
    `{"expectedRevision":${expectedRevision},"ownerDigest":${JSON.stringify(ownerDigest)},` +
    `"ref":{"id":${JSON.stringify(ref.id)},"kind":"secure-content","revision":${ref.revision}}}`;
  return sha256Text(preimage);
}

function receiptDigestOracle(ownerDigest: Digest, aad: string, ref: ScopeRef): Digest {
  const aadDigest = sha256Text(aad);
  const preimage = "prologue-secure-content-key-scope-receipt-v1\0" +
    `{"aadDigest":${JSON.stringify(aadDigest)},"contentKind":"key_scope",` +
    `"ownerDigest":${JSON.stringify(ownerDigest)},"protocol":{"major":1,"minor":0},` +
    `"purpose":"session","ref":{"id":${JSON.stringify(ref.id)},"kind":"secure-content","revision":${ref.revision}}}`;
  return sha256Text(preimage);
}

function makeReceipt(owner: OwnerScope, aad: string, id: string): ScopeReceipt {
  const ref = Object.freeze({ kind: "secure-content" as const, id, revision: 1 });
  return Object.freeze({
    ref,
    digest: receiptDigestOracle(ownerDigestOracle(owner), aad, ref),
  });
}

function cloneReceipt(receipt: ScopeReceipt): MutableReceiptSource {
  return {
    ref: {
      kind: "secure-content",
      id: receipt.ref.id,
      revision: receipt.ref.revision,
    },
    digest: receipt.digest,
  };
}

function row(caseId: string): FixtureCase {
  const selected = fixture.cases.find((candidate) => candidate.caseId === caseId);
  if (!selected) {
    throw new Error(`missing fixture case ${caseId}`);
  }
  return selected;
}

function owner(ownerId: string): Fixture["owners"][number] {
  const selected = fixture.owners.find((candidate) => candidate.ownerId === ownerId);
  if (!selected) {
    throw new Error(`missing fixture owner ${ownerId}`);
  }
  return selected;
}

function provisionInput(selected: FixtureCase): ProvisionFixtureInput {
  if (selected.operation !== "provision" && selected.operation !== "response-loss") {
    throw new Error(`case ${selected.caseId} is not provision input`);
  }
  return selected.input as ProvisionFixtureInput;
}

function destroyInput(selected: FixtureCase): DestroyFixtureInput {
  if (selected.operation !== "destroy") {
    throw new Error(`case ${selected.caseId} is not destroy input`);
  }
  return selected.input as DestroyFixtureInput;
}

function authorizeInput(selected: FixtureCase): AuthorizeFixtureInput {
  if (selected.operation !== "authorize") {
    throw new Error(`case ${selected.caseId} is not authorize input`);
  }
  return selected.input as AuthorizeFixtureInput;
}

function successFact(selected: FixtureCase): SuccessFact {
  if (selected.backendOutcome.kind !== "success" && selected.backendOutcome.kind !== "committed-response-lost") {
    throw new Error(`case ${selected.caseId} does not have a receipt fact`);
  }
  return selected.backendOutcome;
}

function expectedSuccessFact(selected: FixtureCase): ExpectedSuccessFact {
  if (selected.expected.kind !== "success") {
    throw new Error(`case ${selected.caseId} does not expect a receipt`);
  }
  return selected.expected;
}

function receiptFromFact(fact: SuccessFact): ScopeReceipt {
  return Object.freeze({
    ref: Object.freeze({ ...fact.ref }),
    digest: fact.digest,
  });
}

function localSuccessFact(receipt: ScopeReceipt): ExpectedSuccessFact {
  return Object.freeze({
    kind: "success" as const,
    ref: Object.freeze({ ...receipt.ref }),
    digest: receipt.digest,
  });
}

function publicProvisionInput(
  selected: FixtureCase,
  ownerOverride: OwnerScope = owner(selected.ownerId).owner,
) {
  const input = provisionInput(selected);
  if (
    typeof input.aad !== "string" ||
    input.purpose !== "session" ||
    typeof input.idempotencyKey !== "string"
  ) {
    throw new Error(`case ${selected.caseId} is not a valid provision input`);
  }
  return {
    owner: { ...ownerOverride },
    aad: input.aad,
    purpose: "session" as const,
    idempotencyKey: input.idempotencyKey,
  };
}

function makeClock() {
  let calls = 0;
  const clock: ClockPort = {
    now() {
      calls += 1;
      return {
        wallTimeMs: 100_000,
        monotonicMs: 50_000,
        clockFingerprint: "clock-key-scope-fixture",
      };
    },
  };
  return {
    clock,
    get calls() {
      return calls;
    },
  };
}

function makeScriptedBackend(initialOutcomes: readonly SuccessFact[]) {
  let backendCalls = 0;
  let keyGenerations = 0;
  let destroyMutations = 0;
  let provisionThisWasCaptured = true;
  let typedErrorCode: SecureContentBackendErrorCode = "SECURE_CONTENT_UNAVAILABLE";
  const modes: ProvisionMode[] = [];
  const destroyModes: DestroyMode[] = [];
  const outcomeQueue = initialOutcomes.map((outcome) => Object.freeze({
    kind: outcome.kind,
    receipt: Object.freeze({
      ref: Object.freeze({ ...outcome.ref }),
      digest: outcome.digest,
    }),
  }));
  const ledger = new Map<string, Readonly<{
    fingerprint: Digest;
    receipt: ScopeReceipt;
    recordKey: string;
  }>>();
  const records = new Map<string, FakeRecord>();
  const destroyLedger = new Map<string, Readonly<{
    fingerprint: Digest;
    receipt: SecureContentDestroyReceipt;
  }>>();
  const capturedProvisionCommands: Parameters<SecureContentBackend["provisionKeyScope"]>[0][] = [];
  const returnedSources: MutableReceiptSource[] = [];

  function recordKey(ownerDigest: string, refId: string): string {
    return `${ownerDigest}|${refId}`;
  }

  function ledgerKey(ownerDigest: string, idempotencyKey: string): string {
    return `${ownerDigest}|provision-key-scope|${idempotencyKey}`;
  }

  function destroyLedgerKey(ownerDigest: string, idempotencyKey: string): string {
    return `${ownerDigest}|destroy|${idempotencyKey}`;
  }

  function takeMode(): ProvisionMode {
    return modes.shift() ?? "normal";
  }

  function takeDestroyMode(): DestroyMode {
    return destroyModes.shift() ?? "normal";
  }

  function cloneDestroyReceipt(receipt: SecureContentDestroyReceipt): SecureContentDestroyReceipt {
    return {
      ref: { ...receipt.ref },
      keyDestroyed: receipt.keyDestroyed,
      cleanup: receipt.cleanup,
      idempotencyKey: receipt.idempotencyKey,
    };
  }

  const backend: SecureContentBackend = {
    provisionKeyScope(input): Promise<SecureContentBackendResult<ScopeReceipt>> {
      backendCalls += 1;
      if (this !== backend) {
        provisionThisWasCaptured = false;
      }
      capturedProvisionCommands.push(input);
      const mode = takeMode();
      if (mode === "sync-throw") {
        throw new Error("raw-sync-backend-cause");
      }
      if (mode === "raw-reject") {
        return Promise.reject(new Error("raw-rejected-backend-cause"));
      }
      if (mode === "typed-error") {
        return Promise.resolve({ status: "error", code: typedErrorCode });
      }
      if (mode === "malformed-error") {
        return Promise.resolve({
          status: "error",
          code: "UNTRUSTED_CODE",
          raw: "raw-malformed-context",
        } as unknown as SecureContentBackendResult<ScopeReceipt>);
      }

      const fingerprint = provisionFingerprintOracle(input.ownerDigest, input.aad);
      const scopeLedgerKey = ledgerKey(input.ownerDigest, input.idempotencyKey);
      const prior = ledger.get(scopeLedgerKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          return Promise.resolve({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
        }
        const replaySource = cloneReceipt(prior.receipt);
        returnedSources.push(replaySource);
        return Promise.resolve({ status: "ok", value: replaySource });
      }

      const scriptedOutcome = outcomeQueue.shift();
      if (!scriptedOutcome) {
        throw new Error("missing scripted receipt fact");
      }
      const scriptedReceipt = scriptedOutcome.receipt;
      const nextRecordKey = recordKey(input.ownerDigest, scriptedReceipt.ref.id);
      const record: FakeRecord = {
        ownerDigest: input.ownerDigest,
        ref: Object.freeze({ ...scriptedReceipt.ref }),
        digest: scriptedReceipt.digest,
        contentKind: "key_scope",
        destroyed: false,
      };
      records.set(nextRecordKey, record);
      ledger.set(scopeLedgerKey, Object.freeze({
        fingerprint,
        receipt: scriptedReceipt,
        recordKey: nextRecordKey,
      }));
      keyGenerations += 1;
      const source = cloneReceipt(scriptedReceipt);
      returnedSources.push(source);
      if (scriptedOutcome.kind === "committed-response-lost") {
        return Promise.reject(new Error("raw-committed-response-loss"));
      }
      if (mode === "malformed-success") {
        source.extra = true;
        return Promise.resolve({ status: "ok", value: source } as unknown as SecureContentBackendResult<ScopeReceipt>);
      }
      return Promise.resolve({ status: "ok", value: source });
    },

    write(): Promise<SecureContentBackendResult<ScopeReceipt>> {
      backendCalls += 1;
      return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
    },

    authorizeUse(input) {
      backendCalls += 1;
      const record = records.get(recordKey(input.ownerDigest, input.ref.id));
      void record;
      return Promise.resolve({ status: "error" as const, code: "KEY_NOT_FOUND" as const });
    },

    destroy(input): Promise<SecureContentBackendResult<SecureContentDestroyReceipt>> {
      backendCalls += 1;
      const fingerprint = destroyFingerprintOracle(
        input.ownerDigest,
        input.ref,
        input.expectedRevision,
      );
      const scopeDestroyLedgerKey = destroyLedgerKey(
        input.ownerDigest,
        input.idempotencyKey,
      );
      const prior = destroyLedger.get(scopeDestroyLedgerKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          return Promise.resolve({ status: "error", code: "IDEMPOTENCY_CONFLICT" });
        }
        return Promise.resolve({
          status: "ok",
          value: cloneDestroyReceipt(prior.receipt),
        });
      }

      const mode = takeDestroyMode();
      if (mode === "purge-uncertain") {
        return Promise.resolve({ status: "error", code: "PURGE_UNCERTAIN" });
      }
      const record = records.get(recordKey(input.ownerDigest, input.ref.id));
      if (
        !record ||
        record.destroyed ||
        record.ref.revision !== input.ref.revision ||
        input.expectedRevision !== input.ref.revision
      ) {
        return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
      }
      record.destroyed = true;
      const receipt = Object.freeze({
        ref: Object.freeze({
          kind: "secure-content" as const,
          id: record.ref.id,
          revision: record.ref.revision + 1,
        }),
        keyDestroyed: true,
        cleanup: "pending" as const,
        idempotencyKey: input.idempotencyKey,
      });
      destroyLedger.set(scopeDestroyLedgerKey, Object.freeze({ fingerprint, receipt }));
      destroyMutations += 1;
      if (mode === "commit-response-loss") {
        return Promise.reject(new Error("raw-destroy-committed-response-loss"));
      }
      return Promise.resolve({ status: "ok", value: cloneDestroyReceipt(receipt) });
    },

    beginStage() {
      backendCalls += 1;
      return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
    },
    inspectStage() {
      backendCalls += 1;
      return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
    },
    publish() {
      backendCalls += 1;
      return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
    },
    listUnpublished() {
      backendCalls += 1;
      return Promise.resolve({ status: "error", code: "KEY_NOT_FOUND" });
    },
  };

  return {
    backend,
    capturedProvisionCommands,
    returnedSources,
    get provisionThisWasCaptured() {
      return provisionThisWasCaptured;
    },
    setModes(...nextModes: ProvisionMode[]) {
      modes.push(...nextModes);
    },
    setTypedError(code: SecureContentBackendErrorCode) {
      typedErrorCode = code;
    },
    setDestroyModes(...nextModes: DestroyMode[]) {
      destroyModes.push(...nextModes);
    },
    destroySnapshot() {
      return Object.freeze({
        destroyMutations,
        durableDestroyReceipts: destroyLedger.size,
      });
    },
    snapshot() {
      return Object.freeze({
        backendCalls,
        keyGenerations,
        durableRecords: records.size,
        destroyedRecords: [...records.values()].filter((record) => record.destroyed).length,
      });
    },
  };
}

function createHarness(outcomes: readonly SuccessFact[]) {
  const fake = makeScriptedBackend(outcomes);
  const clock = makeClock();
  const port = createSecureContentBoundary({ backend: fake.backend, clock: clock.clock });
  return { fake, clock, port };
}

async function captureRejection(action: Promise<unknown>): Promise<SafeRuntimeHostError> {
  try {
    await action;
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected rejection");
}

function captureThrow(action: () => unknown): SafeRuntimeHostError {
  try {
    action();
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected throw");
}

function errorPolicy(code: string): Readonly<{ retry: string; recovery: string }> {
  switch (code) {
    case "RUNTIME_OPTIONS_INVALID":
    case "IDEMPOTENCY_CONFLICT":
      return { retry: "never", recovery: "fix_input" };
    case "KEY_NOT_FOUND":
      return { retry: "never", recovery: "retry_with_current_state" };
    case "PURGE_UNCERTAIN":
      return { retry: "never", recovery: "reconcile_purge" };
    case "SECURE_CONTENT_UNAVAILABLE":
      return { retry: "after_capability_change", recovery: "upgrade_host" };
    case "HOST_TRANSPORT_UNAVAILABLE":
    case "HOST_RESPONSE_INVALID":
      return { retry: "after_restart", recovery: "reopen_runtime" };
    default:
      throw new Error(`missing expected policy ${code}`);
  }
}

function expectSafeError(error: SafeRuntimeHostError, code: string): void {
  const policy = errorPolicy(code);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe(code);
  expect(error.code).toBe(code);
  expect(error.retry).toBe(policy.retry);
  expect(error.recovery).toBe(policy.recovery);
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  expect(Object.isFrozen(error)).toBe(true);
}

async function expectCode(action: Promise<unknown>, code: string): Promise<SafeRuntimeHostError> {
  const error = await captureRejection(action);
  expectSafeError(error, code);
  return error;
}

function expectFixtureCounters(fake: ReturnType<typeof makeScriptedBackend>, selected: FixtureCase): void {
  expect(fake.snapshot()).toEqual(selected.counters);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function validateMarker(value: unknown, allowedKinds: ReadonlySet<string>): void {
  expect(isPlainRecord(value)).toBe(true);
  if (!isPlainRecord(value)) {
    return;
  }
  expect(Object.keys(value)).toEqual(["invalidKind", "value"]);
  expect(typeof value.invalidKind).toBe("string");
  expect(allowedKinds.has(value.invalidKind as string)).toBe(true);
}

function validateFact(value: SuccessFact | ErrorFact | MalformedFact): void {
  if (value.kind === "success" || value.kind === "committed-response-lost") {
    expect(Object.keys(value)).toEqual(["kind", "ref", "digest"]);
    expect(Object.keys(value.ref)).toEqual(["kind", "id", "revision"]);
    expect(value.ref).toMatchObject({ kind: "secure-content", revision: 1 });
    expect(IDENTIFIER_ORACLE.test(value.ref.id)).toBe(true);
    expect(DIGEST_ORACLE.test(value.digest)).toBe(true);
    return;
  }
  if (value.kind === "error") {
    expect(Object.keys(value)).toEqual(["kind", "code"]);
    expect(IDENTIFIER_ORACLE.test(value.code)).toBe(true);
    return;
  }
  const malformed = value as MalformedFact;
  expect(Object.keys(malformed)).toEqual(["kind", "malformation"]);
  expect(typeof malformed.malformation).toBe("string");
}

function expectedReceiptAad(caseRow: FixtureCase): string {
  if (caseRow.operation === "destroy") {
    return "session:destroy";
  }
  const input = provisionInput(caseRow);
  if (typeof input.aad !== "string") {
    throw new Error(`case ${caseRow.caseId} expected receipt has invalid AAD fixture`);
  }
  return input.aad;
}

function validateFixture(): void {
  expect(fixtureSource.charCodeAt(0)).not.toBe(0xfeff);
  expect(fixtureSource.endsWith("\n")).toBe(true);
  expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "owners", "cases"]);
  expect(fixture.schemaVersion).toBe(1);
  expect(fixture.fixtureId).toBe("FX-ITEM-02-011");
  expect(fixture.owners).toHaveLength(2);
  expect(fixture.owners.map(({ ownerId }) => ownerId)).toEqual(
    [...fixture.owners.map(({ ownerId }) => ownerId)].sort(compareCodeUnits),
  );
  for (const ownerRow of fixture.owners) {
    expect(Object.keys(ownerRow)).toEqual(["ownerId", "owner", "ownerDigest"]);
    expect(Object.keys(ownerRow.owner)).toEqual(["appId", "ownerSubjectId"]);
    expect(ownerRow.ownerDigest).toBe(ownerDigestOracle(ownerRow.owner));
  }
  expect(fixture.cases).toHaveLength(18);
  expect(fixture.cases.map(({ caseId }) => caseId)).toEqual(
    [...fixture.cases.map(({ caseId }) => caseId)].sort(compareCodeUnits),
  );
  for (const caseRow of fixture.cases) {
    expect(Object.keys(caseRow)).toEqual([
      "caseId",
      "operation",
      "ownerId",
      "input",
      "backendOutcome",
      "expected",
      "counters",
    ]);
    expect(["provision", "authorize", "destroy", "response-loss"]).toContain(caseRow.operation);
    expect(fixture.owners.some(({ ownerId }) => ownerId === caseRow.ownerId)).toBe(true);
    if (caseRow.operation === "provision" || caseRow.operation === "response-loss") {
      const input = caseRow.input as ProvisionFixtureInput;
      expect(Object.keys(input)).toEqual(["aad", "purpose", "idempotencyKey"]);
      if (typeof input.aad !== "string") {
        validateMarker(input.aad, AAD_INVALID_KINDS);
      }
      if (typeof input.idempotencyKey !== "string") {
        validateMarker(input.idempotencyKey, IDENTIFIER_INVALID_KINDS);
      }
    } else if (caseRow.operation === "destroy") {
      expect(Object.keys(caseRow.input)).toEqual(["ref", "expectedRevision", "idempotencyKey"]);
    } else {
      expect(Object.keys(caseRow.input)).toEqual(["ref", "purpose", "requestDigest"]);
    }
    validateFact(caseRow.backendOutcome);
    validateFact(caseRow.expected);
    if (caseRow.expected.kind === "success") {
      const ownerRow = owner(caseRow.ownerId);
      expect(caseRow.expected.digest).toBe(receiptDigestOracle(
        ownerDigestOracle(ownerRow.owner),
        expectedReceiptAad(caseRow),
        caseRow.expected.ref,
      ));
    }
    expect(Object.keys(caseRow.counters)).toEqual([
      "backendCalls",
      "keyGenerations",
      "durableRecords",
      "destroyedRecords",
    ]);
    for (const count of Object.values(caseRow.counters)) {
      expect(Number.isSafeInteger(count) && count >= 0).toBe(true);
    }
  }
}

describe("ITEM-02 SecureContent Host-internal Session key scope", () => {
  it("CASE-01 provisions at exact byte boundaries with copied, frozen, opaque facts", async () => {
    validateFixture();
    const selected = row("CASE-01");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    const originalProvision = harness.fake.backend.provisionKeyScope;
    harness.fake.backend.provisionKeyScope = () => Promise.reject(new Error("replaced method"));
    const callerInput = publicProvisionInput(selected);
    const originalOwner = { ...callerInput.owner };
    const action = harness.port.provisionKeyScope(callerInput);
    callerInput.owner.ownerSubjectId = "mutated-after-call";
    callerInput.aad = "mutated-after-call";
    const receipt = await action;

    expect(originalProvision).not.toBe(harness.fake.backend.provisionKeyScope);
    expect(harness.fake.provisionThisWasCaptured).toBe(true);
    expect(new TextEncoder().encode(provisionInput(selected).aad as string).byteLength).toBe(1_024);
    expect(new TextEncoder().encode(provisionInput(selected).idempotencyKey as string).byteLength).toBe(256);
    expect(IDENTIFIER_ORACLE.test(provisionInput(selected).idempotencyKey as string)).toBe(true);
    expect(receipt).toEqual(expectedReceipt);
    expect(receipt.digest).toBe(receiptDigestOracle(
      ownerDigestOracle(originalOwner),
      provisionInput(selected).aad as string,
      receipt.ref,
    ));
    expect(Object.keys(receipt)).toEqual(["ref", "digest"]);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(Object.isFrozen(receipt.ref)).toBe(true);
    expect(Object.keys(harness.port)).toEqual([
      "provisionKeyScope",
      "write",
      "authorizeUse",
      "destroy",
      "beginStage",
      "inspectStage",
      "publish",
      "listUnpublished",
    ]);
    expect(Object.isFrozen(harness.port)).toBe(true);

    const command = harness.fake.capturedProvisionCommands[0]!;
    expect(command).not.toBe(callerInput);
    expect(command.owner).not.toBe(callerInput.owner);
    expect(command.owner).toEqual(originalOwner);
    expect(Object.keys(command)).toEqual(["owner", "ownerDigest", "aad", "purpose", "idempotencyKey"]);
    expect(Object.isFrozen(command)).toBe(true);
    expect(Object.isFrozen(command.owner)).toBe(true);
    expect(command.ownerDigest).toBe(ownerDigestOracle(originalOwner));
    expect(JSON.stringify(command)).not.toMatch(/secret|plaintext|ciphertext|wrapped/i);

    harness.fake.returnedSources[0]!.ref.id = "mutated-backend-source";
    harness.fake.returnedSources[0]!.digest = `sha256:${"f".repeat(64)}`;
    expect(receipt).toEqual(expectedReceipt);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-02 replays the byte-equivalent receipt without a second generation", async () => {
    const selected = row("CASE-02");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    const input = publicProvisionInput(selected);
    const first = await harness.port.provisionKeyScope(input);
    const replay = await harness.port.provisionKeyScope(publicProvisionInput(selected));
    expect(first).toEqual(expectedReceipt);
    expect(replay).toEqual(first);
    expect(JSON.stringify(replay)).toBe(JSON.stringify(first));
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-03 conflicts on changed AAD and rejects changed purpose before backend", async () => {
    const selected = row("CASE-03");
    const baseInput = publicProvisionInput(selected);
    const initialReceipt = makeReceipt(baseInput.owner, baseInput.aad, "scope-conflict");
    const harness = createHarness([localSuccessFact(initialReceipt)]);
    await harness.port.provisionKeyScope(baseInput);
    const changedAad = { ...publicProvisionInput(selected), aad: `${baseInput.aad}:changed` };
    const conflict = await expectCode(
      harness.port.provisionKeyScope(changedAad),
      (selected.expected as ErrorFact).code,
    );
    expect(JSON.stringify(conflict)).not.toContain(changedAad.aad);
    expect(provisionFingerprintOracle(ownerDigestOracle(baseInput.owner), baseInput.aad)).not.toBe(
      provisionFingerprintOracle(ownerDigestOracle(baseInput.owner), changedAad.aad),
    );
    const preimage = provisionPreimageOracle(ownerDigestOracle(baseInput.owner), baseInput.aad);
    expect(preimage.endsWith("}")).toBe(true);
    expect(preimage.endsWith("}\n")).toBe(false);

    const beforePurpose = harness.fake.snapshot();
    await expectCode(harness.port.provisionKeyScope({
      ...publicProvisionInput(selected),
      purpose: "resource_decrypt",
    } as never), "RUNTIME_OPTIONS_INVALID");
    expect(harness.fake.snapshot()).toEqual(beforePurpose);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-04 isolates same-key ledgers and cross-owner ref operations", async () => {
    const selected = row("CASE-04");
    const ownerA = owner("ownerA").owner;
    const ownerB = owner("ownerB").owner;
    const expectedReceiptA = receiptFromFact(expectedSuccessFact(selected));
    const receiptB = makeReceipt(ownerB, provisionInput(selected).aad as string, "scope-owner-b");
    const harness = createHarness([successFact(selected), localSuccessFact(receiptB)]);
    const resultA = await harness.port.provisionKeyScope(publicProvisionInput(selected, ownerA));
    const resultB = await harness.port.provisionKeyScope(publicProvisionInput(selected, ownerB));
    expect(resultA).toEqual(expectedReceiptA);
    expect(resultA.ref).not.toEqual(resultB.ref);
    expect(resultA.digest).not.toBe(resultB.digest);
    expect(harness.fake.capturedProvisionCommands.map(({ ownerDigest }) => ownerDigest)).toEqual([
      ownerDigestOracle(ownerA),
      ownerDigestOracle(ownerB),
    ]);

    const crossAuthorize = await expectCode(harness.port.authorizeUse({
      owner: { ...ownerB },
      ref: resultA.ref,
      purpose: "provider_auth",
      requestDigest: `sha256:${"a".repeat(64)}`,
    }), "KEY_NOT_FOUND");
    const crossDestroy = await expectCode(harness.port.destroy({
      owner: { ...ownerB },
      ref: resultA.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-cross-owner",
    }), "KEY_NOT_FOUND");
    expect(JSON.stringify(crossAuthorize)).toBe(JSON.stringify(crossDestroy));
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-05 gives concurrent identical requests one durable winner", async () => {
    const selected = row("CASE-05");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    const [left, right] = await Promise.all([
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
    ]);
    expect(left).toEqual(expectedReceipt);
    expect(right).toEqual(left);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-06 serializes concurrent different fingerprints without last-writer-wins", async () => {
    const selected = row("CASE-06");
    const input = publicProvisionInput(selected);
    const winnerReceipt = makeReceipt(input.owner, input.aad, "scope-concurrent-race");
    const harness = createHarness([localSuccessFact(winnerReceipt)]);
    const settled = await Promise.allSettled([
      harness.port.provisionKeyScope(input),
      harness.port.provisionKeyScope({ ...publicProvisionInput(selected), aad: `${input.aad}:b` }),
    ]);
    expect(settled.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = settled.find((result) => result.status === "rejected");
    expectSafeError(rejected!.reason as SafeRuntimeHostError, (selected.expected as ErrorFact).code);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-07 closes factory backend and public input descriptor shapes", async () => {
    const selected = row("CASE-07");
    const harness = createHarness([]);
    const missingBackend = {
      write: harness.fake.backend.write,
      authorizeUse: harness.fake.backend.authorizeUse,
      destroy: harness.fake.backend.destroy,
    } as unknown as SecureContentBackend;
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: missingBackend,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: { ...harness.fake.backend, extra: true } as unknown as SecureContentBackend,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");
    let backendGetterCalls = 0;
    const accessorBackend = {
      write: harness.fake.backend.write,
      authorizeUse: harness.fake.backend.authorizeUse,
      destroy: harness.fake.backend.destroy,
    } as unknown as SecureContentBackend;
    Object.defineProperty(accessorBackend, "provisionKeyScope", {
      enumerable: true,
      get() {
        backendGetterCalls += 1;
        return harness.fake.backend.provisionKeyScope;
      },
    });
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: accessorBackend,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");
    expect(backendGetterCalls).toBe(0);
    const backendWithSymbol = { ...harness.fake.backend };
    Object.defineProperty(backendWithSymbol, Symbol("backend-extra"), {
      enumerable: true,
      value: true,
    });
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: backendWithSymbol,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");
    const inheritedBackend = Object.create(harness.fake.backend) as SecureContentBackend;
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: inheritedBackend,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");
    let backendProxyTrapCalls = 0;
    const throwingBackendProxy = new Proxy({ ...harness.fake.backend }, {
      ownKeys() {
        backendProxyTrapCalls += 1;
        throw new Error("raw-backend-proxy-cause");
      },
    });
    const throwingBackendError = captureThrow(() => createSecureContentBoundary({
      backend: throwingBackendProxy,
      clock: harness.clock.clock,
    }));
    expectSafeError(throwingBackendError, "RUNTIME_OPTIONS_INVALID");
    expect(JSON.stringify(throwingBackendError)).not.toContain("raw-backend-proxy-cause");
    expect(backendProxyTrapCalls).toBe(1);
    const revokedBackend = Proxy.revocable({ ...harness.fake.backend }, {});
    revokedBackend.revoke();
    expectSafeError(captureThrow(() => createSecureContentBoundary({
      backend: revokedBackend.proxy,
      clock: harness.clock.clock,
    })), "RUNTIME_OPTIONS_INVALID");

    const valid = publicProvisionInput(selected);
    const extra = { ...valid, extra: true };
    const missing = { ...valid } as Partial<typeof valid>;
    delete missing.aad;
    const withSymbol = { ...valid };
    Object.defineProperty(withSymbol, Symbol("extra"), { enumerable: true, value: true });
    let inputGetterCalls = 0;
    const withAccessor = { ...valid };
    Object.defineProperty(withAccessor, "aad", {
      enumerable: true,
      get() {
        inputGetterCalls += 1;
        return valid.aad;
      },
    });
    const inherited = Object.create(valid) as typeof valid;
    let inputProxyTrapCalls = 0;
    const throwingInputProxy = new Proxy({ ...valid }, {
      ownKeys() {
        inputProxyTrapCalls += 1;
        throw new Error("raw-input-proxy-cause");
      },
    });
    const revokedInput = Proxy.revocable({ ...valid }, {});
    revokedInput.revoke();
    for (const candidate of [
      extra,
      missing,
      withSymbol,
      withAccessor,
      inherited,
      throwingInputProxy,
      revokedInput.proxy,
    ]) {
      await expectCode(harness.port.provisionKeyScope(candidate as never), "RUNTIME_OPTIONS_INVALID");
    }
    const ownerExtra = publicProvisionInput(selected);
    (ownerExtra.owner as OwnerScope & { extra?: boolean }).extra = true;
    await expectCode(harness.port.provisionKeyScope(ownerExtra), "RUNTIME_OPTIONS_INVALID");
    expect(inputGetterCalls).toBe(0);
    expect(inputProxyTrapCalls).toBe(1);
    expectFixtureCounters(harness.fake, selected);
    expect(harness.fake.destroySnapshot()).toEqual({
      destroyMutations: 0,
      durableDestroyReceipts: 0,
    });
  });

  it("CASE-08 enforces UTF-8 AAD bytes, controls, and scalar well-formedness", async () => {
    const selected = row("CASE-08");
    const input = provisionInput(selected);
    const marker = input.aad as InvalidMarker;
    expect(marker).toEqual({ invalidKind: "aad-empty", value: "" });
    const aadVariants: readonly InvalidMarker[] = [
      marker,
      { invalidKind: "aad-utf8-overflow", value: "é".repeat(513) },
      { invalidKind: "aad-c0", value: "session:\u0000bad" },
      { invalidKind: "aad-c1", value: "session:\u0085bad" },
      { invalidKind: "aad-unpaired-surrogate", value: "session:\ud800" },
      { invalidKind: "aad-unpaired-surrogate", value: "session:\udc00" },
    ];
    expect((aadVariants[1]!.value as string).length).toBeLessThanOrEqual(1_024);
    expect(new TextEncoder().encode(aadVariants[1]!.value as string).byteLength).toBeGreaterThan(1_024);
    const invalidHarness = createHarness([]);
    for (const variant of aadVariants) {
      validateMarker(variant, AAD_INVALID_KINDS);
      await expectCode(invalidHarness.port.provisionKeyScope({
        owner: { ...owner(selected.ownerId).owner },
        aad: variant.value,
        purpose: "session",
        idempotencyKey: "idem-aad-invalid",
      } as never), "RUNTIME_OPTIONS_INVALID");
    }
    expectFixtureCounters(invalidHarness.fake, selected);

    const exactMultibyteAad = "é".repeat(512);
    expect(exactMultibyteAad.length).toBe(512);
    expect(new TextEncoder().encode(exactMultibyteAad).byteLength).toBe(1_024);
    const exactReceipt = makeReceipt(owner(selected.ownerId).owner, exactMultibyteAad, "scope-aad-multibyte-max");
    const exactHarness = createHarness([localSuccessFact(exactReceipt)]);
    await expect(exactHarness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: exactMultibyteAad,
      purpose: "session",
      idempotencyKey: "idem-aad-multibyte-max",
    })).resolves.toEqual(exactReceipt);
    expect(exactHarness.fake.snapshot()).toEqual({
      backendCalls: 1,
      keyGenerations: 1,
      durableRecords: 1,
      destroyedRecords: 0,
    });

    const minimumAad = "a";
    const minimumIdempotencyKey = "k";
    expect(new TextEncoder().encode(minimumAad).byteLength).toBe(1);
    expect(new TextEncoder().encode(minimumIdempotencyKey).byteLength).toBe(1);
    expect(IDENTIFIER_ORACLE.test(minimumIdempotencyKey)).toBe(true);
    const minimumReceipt = makeReceipt(
      owner(selected.ownerId).owner,
      minimumAad,
      "scope-minimum-boundaries",
    );
    const minimumHarness = createHarness([localSuccessFact(minimumReceipt)]);
    const minimumActual = await minimumHarness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: minimumAad,
      purpose: "session",
      idempotencyKey: minimumIdempotencyKey,
    });
    expect(minimumActual).toEqual(minimumReceipt);
    expect(minimumActual.digest).toBe(receiptDigestOracle(
      ownerDigestOracle(owner(selected.ownerId).owner),
      minimumAad,
      minimumActual.ref,
    ));
    expect(minimumHarness.fake.snapshot()).toEqual({
      backendCalls: 1,
      keyGenerations: 1,
      durableRecords: 1,
      destroyedRecords: 0,
    });
  });

  it("CASE-09 reuses the exact safe-ASCII identifier grammar", async () => {
    const selected = row("CASE-09");
    const input = provisionInput(selected);
    const marker = input.idempotencyKey as InvalidMarker;
    expect(marker).toEqual({ invalidKind: "idempotency-empty", value: "" });
    const identifierVariants: readonly InvalidMarker[] = [
      marker,
      { invalidKind: "idempotency-257-ascii", value: "k".repeat(257) },
      { invalidKind: "idempotency-non-ascii", value: "ké" },
      { invalidKind: "idempotency-leading-punctuation", value: ".leading" },
      { invalidKind: "idempotency-leading-punctuation", value: "_leading" },
      { invalidKind: "idempotency-leading-punctuation", value: ":leading" },
      { invalidKind: "idempotency-leading-punctuation", value: "@leading" },
      { invalidKind: "idempotency-leading-punctuation", value: "-leading" },
      { invalidKind: "idempotency-whitespace", value: "has space" },
      { invalidKind: "idempotency-slash", value: "has/slash" },
      { invalidKind: "idempotency-backslash", value: "has\\backslash" },
    ];
    const harness = createHarness([]);
    for (const variant of identifierVariants) {
      validateMarker(variant, IDENTIFIER_INVALID_KINDS);
      const idempotencyKey = variant.value;
      if (typeof idempotencyKey === "string") {
        expect(
          new TextEncoder().encode(idempotencyKey).byteLength > 256 || !IDENTIFIER_ORACLE.test(idempotencyKey),
        ).toBe(true);
      }
      await expectCode(harness.port.provisionKeyScope({
        owner: { ...owner(selected.ownerId).owner },
        aad: input.aad,
        purpose: "session",
        idempotencyKey,
      } as never), "RUNTIME_OPTIONS_INVALID");
    }
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-10 maps a synchronous backend throw to transport unavailable", async () => {
    const selected = row("CASE-10");
    const harness = createHarness([]);
    harness.fake.setModes("sync-throw");
    const error = await expectCode(
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
      (selected.expected as ErrorFact).code,
    );
    expect(JSON.stringify(error)).not.toContain("raw-sync-backend-cause");
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-11 maps a rejected backend promise to transport unavailable", async () => {
    const selected = row("CASE-11");
    const harness = createHarness([]);
    harness.fake.setModes("raw-reject");
    const error = await expectCode(
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
      (selected.expected as ErrorFact).code,
    );
    expect(JSON.stringify(error)).not.toContain("raw-rejected-backend-cause");
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-12 rejects malformed success and malformed error shapes", async () => {
    const selected = row("CASE-12");
    const input = publicProvisionInput(selected);
    const scriptedReceipt = makeReceipt(input.owner, input.aad, "scope-malformed");
    const harness = createHarness([localSuccessFact(scriptedReceipt)]);
    harness.fake.setModes("malformed-success", "malformed-error");
    await expectCode(harness.port.provisionKeyScope(input), (selected.expected as ErrorFact).code);
    await expectCode(harness.port.provisionKeyScope({
      ...publicProvisionInput(selected),
      aad: `${input.aad}:error`,
      idempotencyKey: `${input.idempotencyKey}-error`,
    }), (selected.expected as ErrorFact).code);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-13 returns transport error after a committed response is lost without retry", async () => {
    const selected = row("CASE-13");
    const harness = createHarness([successFact(selected)]);
    await expectCode(
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
      (selected.expected as ErrorFact).code,
    );
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-14 explicit same-key replay recovers the original committed receipt", async () => {
    const selected = row("CASE-14");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    await expectCode(harness.port.provisionKeyScope(publicProvisionInput(selected)), "HOST_TRANSPORT_UNAVAILABLE");
    const replay = await harness.port.provisionKeyScope(publicProvisionInput(selected));
    expect(replay).toEqual(expectedReceipt);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-15 destroys a provisioned ref through the existing key-first receipt", async () => {
    const selected = row("CASE-15");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    const provisioned = await harness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: "session:destroy",
      purpose: "session",
      idempotencyKey: "idem-destroy-setup",
    });
    expect(provisioned).toEqual(expectedReceipt);
    const input = destroyInput(selected);
    const destroyed = await harness.port.destroy({
      owner: { ...owner(selected.ownerId).owner },
      ref: { ...input.ref },
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
    });
    expect(destroyed).toEqual({
      ref: { kind: "secure-content", id: input.ref.id, revision: 2 },
      keyDestroyed: true,
      cleanup: "pending",
      idempotencyKey: input.idempotencyKey,
    });
    expect(Object.isFrozen(destroyed)).toBe(true);
    expect(Object.isFrozen(destroyed.ref)).toBe(true);
    const replay = await harness.port.destroy({
      owner: { ...owner(selected.ownerId).owner },
      ref: { ...input.ref },
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
    });
    expect(replay).toEqual(destroyed);
    expect(JSON.stringify(replay)).toBe(JSON.stringify(destroyed));
    const afterReplay = harness.fake.destroySnapshot();
    expect(afterReplay).toEqual({
      destroyMutations: 1,
      durableDestroyReceipts: 1,
    });
    await expectCode(harness.port.destroy({
      owner: { ...owner(selected.ownerId).owner },
      ref: {
        kind: "secure-content",
        id: "scope-destroy-changed-fingerprint",
        revision: input.ref.revision,
      },
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
    }), "IDEMPOTENCY_CONFLICT");
    expect(harness.fake.destroySnapshot()).toEqual(afterReplay);
    expectFixtureCounters(harness.fake, selected);

    const responseLossHarness = createHarness([successFact(selected)]);
    const responseLossProvisioned = await responseLossHarness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: "session:destroy",
      purpose: "session",
      idempotencyKey: "idem-destroy-response-loss-setup",
    });
    expect(responseLossProvisioned).toEqual(expectedReceipt);
    responseLossHarness.fake.setDestroyModes("commit-response-loss");
    const responseLossInput = {
      owner: { ...owner(selected.ownerId).owner },
      ref: responseLossProvisioned.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-response-loss",
    } as const;
    await expectCode(
      responseLossHarness.port.destroy(responseLossInput),
      "HOST_TRANSPORT_UNAVAILABLE",
    );
    expect(responseLossHarness.fake.snapshot()).toEqual({
      backendCalls: 2,
      keyGenerations: 1,
      durableRecords: 1,
      destroyedRecords: 1,
    });
    expect(responseLossHarness.fake.destroySnapshot()).toEqual({
      destroyMutations: 1,
      durableDestroyReceipts: 1,
    });
    const responseLossReplay = await responseLossHarness.port.destroy(responseLossInput);
    const expectedResponseLossDestroy = {
      ref: { kind: "secure-content", id: input.ref.id, revision: 2 },
      keyDestroyed: true,
      cleanup: "pending",
      idempotencyKey: responseLossInput.idempotencyKey,
    } as const;
    expect(responseLossReplay).toEqual(expectedResponseLossDestroy);
    expect(JSON.stringify(responseLossReplay)).toBe(JSON.stringify(expectedResponseLossDestroy));
    expect(responseLossHarness.fake.snapshot()).toEqual({
      backendCalls: 3,
      keyGenerations: 1,
      durableRecords: 1,
      destroyedRecords: 1,
    });
    expect(responseLossHarness.fake.destroySnapshot()).toEqual({
      destroyMutations: 1,
      durableDestroyReceipts: 1,
    });

    const purgeHarness = createHarness([successFact(selected)]);
    await purgeHarness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: "session:destroy",
      purpose: "session",
      idempotencyKey: "idem-destroy-purge-setup",
    });
    purgeHarness.fake.setDestroyModes("purge-uncertain");
    await expectCode(purgeHarness.port.destroy({
      owner: { ...owner(selected.ownerId).owner },
      ref: expectedReceipt.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-purge-uncertain",
    }), "PURGE_UNCERTAIN");
    expect(purgeHarness.fake.snapshot()).toEqual({
      backendCalls: 2,
      keyGenerations: 1,
      durableRecords: 1,
      destroyedRecords: 0,
    });
    expect(purgeHarness.fake.destroySnapshot()).toEqual({
      destroyMutations: 0,
      durableDestroyReceipts: 0,
    });
  });

  it("CASE-16 replays the original provision receipt after destroy without revival", async () => {
    const selected = row("CASE-16");
    const expectedReceipt = receiptFromFact(expectedSuccessFact(selected));
    const harness = createHarness([successFact(selected)]);
    const input = publicProvisionInput(selected);
    const first = await harness.port.provisionKeyScope(input);
    expect(first).toEqual(expectedReceipt);
    await harness.port.destroy({
      owner: { ...input.owner },
      ref: first.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-post-provision",
    });
    const replay = await harness.port.provisionKeyScope(publicProvisionInput(selected));
    expect(replay).toEqual(first);
    expect(replay.ref.revision).toBe(1);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-17 denies existing authorize purposes for key-scope refs without a token fact", async () => {
    const selected = row("CASE-17");
    const input = authorizeInput(selected);
    const setupReceipt = makeReceipt(owner(selected.ownerId).owner, "session:authorize", input.ref.id);
    const harness = createHarness([localSuccessFact(setupReceipt)]);
    await harness.port.provisionKeyScope({
      owner: { ...owner(selected.ownerId).owner },
      aad: "session:authorize",
      purpose: "session",
      idempotencyKey: "idem-authorize-setup",
    });
    const error = await expectCode(harness.port.authorizeUse({
      owner: { ...owner(selected.ownerId).owner },
      ref: { ...input.ref },
      purpose: input.purpose,
      requestDigest: input.requestDigest,
    }), (selected.expected as ErrorFact).code);
    expect(JSON.stringify(error)).not.toContain(input.ref.id);
    expect(harness.clock.calls).toBe(1);
    expectFixtureCounters(harness.fake, selected);
  });

  it("CASE-18 preserves typed errors and contains no JS key-generation path", async () => {
    const selected = row("CASE-18");
    const harness = createHarness([]);
    harness.fake.setTypedError((selected.backendOutcome as ErrorFact).code as SecureContentBackendErrorCode);
    harness.fake.setModes("typed-error");
    await expectCode(
      harness.port.provisionKeyScope(publicProvisionInput(selected)),
      (selected.expected as ErrorFact).code,
    );
    expectFixtureCounters(harness.fake, selected);

    const productionSource = readFileSync(
      new URL("../../src/host/secure-content.ts", import.meta.url),
      "utf8",
    );
    const testSource = readFileSync(new URL(import.meta.url), "utf8");
    const provisionStart = productionSource.indexOf("async function provisionSecureContentKeyScope");
    const provisionEnd = productionSource.indexOf("async function writeSecureContent", provisionStart);
    const provisionSource = productionSource.slice(provisionStart, provisionEnd);
    expect(provisionStart).toBeGreaterThanOrEqual(0);
    expect(provisionEnd).toBeGreaterThan(provisionStart);
    for (const forbidden of [
      ["key", "Bytes"].join(""),
      ["plain", "text"].join(""),
      ["wrapped", "Key"].join(""),
      ["cipher", "text"].join(""),
      ["use", "TokenRef"].join(""),
      "Uint8" + "Array",
    ]) {
      expect(provisionSource).not.toContain(forbidden);
    }
    const dedicatedValidatorPattern = new RegExp(
      ["isValid", "Provision", "(?:Aad|IdempotencyKey)"].join(""),
    );
    expect(productionSource).not.toMatch(dedicatedValidatorPattern);
    const preflightStart = productionSource.indexOf("function inspectProvisionPreflight");
    const preflightEnd = productionSource.indexOf("function inspectWritePreflight", preflightStart);
    const preflightSource = productionSource.slice(preflightStart, preflightEnd);
    expect(preflightSource).toContain("isValidAad(values[1])");
    expect(preflightSource).toContain("isValidIdentifier(values[3])");

    for (const forbiddenCall of [
      ["Math", ".random("].join(""),
      ["crypto", ".subtle"].join(""),
      ["generate", "Key("].join(""),
      ["Buffer", ".alloc("].join(""),
      ["console", "."].join(""),
      ["invoke", "("].join(""),
    ]) {
      expect(testSource).not.toContain(forbiddenCall);
      expect(provisionSource).not.toContain(forbiddenCall);
    }
    for (const forbiddenFixtureField of [
      ["key", "Bytes"].join(""),
      ["plain", "text"].join(""),
      ["wrapped", "Key"].join(""),
      ["use", "TokenRef"].join(""),
      ["absolute", "Path"].join(""),
    ]) {
      expect(fixtureSource).not.toContain(forbiddenFixtureField);
    }
  });
});
