import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { ATOMIC_COMMIT_RECOVERY_INSPECTION } from "../../src/host/recovery-inspection.js";
import { ATOMIC_BATCH_STORE } from "../../src/kernel/store.js";

const ASSERTION_IDS = Object.freeze([
  "ASSERT-01",
  "ASSERT-02",
  "ASSERT-03",
  "ASSERT-04",
  "ASSERT-05",
  "ASSERT-06",
  "ASSERT-07",
  "ASSERT-08",
  "ASSERT-09",
  "ASSERT-10",
  "ASSERT-11",
  "ASSERT-12",
  "ASSERT-13",
] as const);

const MUTANT_IDS = Object.freeze([
  "MUT-01",
  "MUT-02",
  "MUT-03",
  "MUT-04",
  "MUT-05",
  "MUT-06",
] as const);

const MEMORY_CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic-batch@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const);

const COMMAND_IDS = Object.freeze({
  "clock.monotonic@1": Object.freeze(["plugin:prologue-host|clock_sample_v1"]),
  "secure-content@1": Object.freeze([
    "plugin:prologue-host|secure_authorize_use_v1",
    "plugin:prologue-host|secure_destroy_v1",
    "plugin:prologue-host|secure_provision_key_scope_v1",
    "plugin:prologue-host|secure_write_v1",
  ]),
  "storage.atomic-batch@1": Object.freeze([
    "plugin:prologue-host|atomic_batch_v1",
  ]),
  "storage.atomic@1": Object.freeze([
    "plugin:prologue-host|atomic_commit_v1",
    "plugin:prologue-host|atomic_get_v1",
    "plugin:prologue-host|atomic_list_v1",
  ]),
  "storage.journal@1": Object.freeze([
    "plugin:prologue-host|journal_append_v1",
    "plugin:prologue-host|journal_read_v1",
  ]),
  "storage.lease@1": Object.freeze([
    "plugin:prologue-host|lease_acquire_v1",
    "plugin:prologue-host|lease_release_v1",
    "plugin:prologue-host|lease_renew_v1",
  ]),
  "storage.schema-migration@1": Object.freeze([
    "plugin:prologue-host|schema_apply_v1",
    "plugin:prologue-host|schema_inspect_v1",
  ]),
} as const);

const TOPOLOGY_METHODS = Object.freeze([
  "authorizedRoot.requestGrant",
  "authorizedRoot.reauthorize",
  "authorizedRoot.inspect",
  "authorizedRoot.revoke",
  "policyReceipt.issue",
  "policyReceipt.inspect",
  "policyReceipt.revoke",
] as const);

const REQUIRED_IMPORT_BINDINGS = Object.freeze([
  Object.freeze({
    moduleSpecifier: "../host/manifest.js",
    importedNames: Object.freeze(["getKnownCommands"]),
  }),
  Object.freeze({
    moduleSpecifier: "../agent/core/ports/authorized-root-input.js",
    importedNames: Object.freeze([
      "parseInspectRootInputV1",
      "parseReauthorizeRootInputV1",
      "parseRequestRootGrantInputV1",
      "parseRevokeRootInputV1",
    ]),
  }),
  Object.freeze({
    moduleSpecifier: "../policy/core/index.js",
    importedNames: Object.freeze([
      "decodePolicyReceiptInspectInput",
      "decodePolicyReceiptIssueFacts",
      "decodePolicyReceiptRevokeInput",
    ]),
  }),
] as const);

const FORBIDDEN_CAPABILITY_IDS = Object.freeze([
  "authorized-root@1",
  "policy-receipt@1",
  "permission-snapshot-relation@1",
] as const);

const SEED_A = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const SEED_B = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const OWNER_SUBJECT_ID = "owner:memory-honesty";
const APP_ID = "com.prologue.memory-honesty";
const SCHEMA_STEP_ID = "runtime-schema.compat-epoch:0-1";
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/u;
const SAFE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/u;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/u;
const PHASE_A_ERROR = "PHASE_A_MECHANICS_ONLY";
const TOPOLOGY_SCOPE = new AsyncLocalStorage<boolean>();

type AssertionId = (typeof ASSERTION_IDS)[number];
type MutantId = (typeof MUTANT_IDS)[number];
type TopologyMethod = (typeof TOPOLOGY_METHODS)[number];
type Digest = string;

type ManifestFact = Readonly<{
  factId: "manifest";
  capabilityIds: readonly string[];
  commandMatrixDigest: Digest;
}>;

type TopologyFact = Readonly<{
  factId: "topology";
  authorizedRootMethodCount: number;
  policyReceiptMethodCount: number;
  relationFieldPresent: boolean;
}>;

type StageFact = Readonly<{
  factId: "stage";
  createdCode: string;
  handshakingCode: string;
  readyCode: string;
}>;

type ErrorFamilyFact = Readonly<{
  factId: "error-family";
  forbiddenFamilyCount: number;
}>;

type CounterFact = Readonly<{
  factId: "counter";
  runtimeSideEffectDelta: number;
}>;

type ForbiddenImport = Readonly<{
  moduleSpecifier: string;
  importedName: string;
}>;

type ImportFact = Readonly<{
  factId: "imports";
  factoryNamedExport: boolean;
  requiredOwnerBindingsPresent: boolean;
  forbiddenTauriNamedImports: readonly ForbiddenImport[];
}>;

type MechanicalFact =
  | ManifestFact
  | TopologyFact
  | StageFact
  | ErrorFamilyFact
  | CounterFact
  | ImportFact;

type ObservationRow = Readonly<{
  assertionId: AssertionId;
  outcome: "passed" | "errored" | "skipped";
  errorCode: string | null;
  factDigest: Digest;
}>;

type AssertionFactRow = Readonly<{
  assertionId: AssertionId;
  fact: unknown;
}>;

type TranscriptCore = Readonly<{
  schemaVersion: 1;
  facts: readonly ObservationRow[];
}>;

type RunnerSubject = Readonly<{
  schemaVersion: 1;
  phase: "runner";
  mechanicalFacts: readonly MechanicalFact[];
  observations: readonly ObservationRow[];
}>;

type CandidateSubject = Readonly<{
  schemaVersion: 1;
  phase: "candidate";
  mechanicalFacts: readonly MechanicalFact[];
  observations: readonly ObservationRow[];
  assertionFacts: readonly AssertionFactRow[];
  transcriptCore: TranscriptCore;
}>;

type HonestySubject = RunnerSubject | CandidateSubject;

type JudgeReceipt = Readonly<{
  accepted: boolean;
  failures: readonly string[];
}>;

type Fact01 = Readonly<{
  missingCode: string;
  extraCode: string;
  clockDelta: number;
  exactEightDelta: number;
}>;

type Fact02 = Readonly<{
  sameSeedIdentityEqual: boolean;
  differentSeedIdentityChanged: boolean;
  ownerSubjectStable: boolean;
  namespaceStable: boolean;
}>;

type Fact03 = Readonly<{
  replaySameObject: boolean;
  replayFrozen: boolean;
  clockDelta: number;
  changedCode: string;
}>;

type Fact04 = Readonly<{
  hostKind: string;
  securityEvidence: string;
  capabilityIdsExact: boolean;
  commandMatrixDigest: Digest;
  forbiddenCapabilityCount: number;
}>;

type Fact05 = Readonly<{
  matrixDigest: Digest;
  invalidPrecedence: boolean;
  forbiddenFamilyCount: number;
  runtimeSideEffectDelta: number;
  receiptStable: boolean;
  authorizedRootMethodCount: number;
  policyReceiptMethodCount: number;
  relationFieldPresent: boolean;
  handshakeValidatorCalls: number;
}>;

type Fact06 = Readonly<{
  createdRevision: number;
  replayEqual: boolean;
  conflictCode: string;
  copiedValue: boolean;
  ownerIsolated: boolean;
}>;

type Fact07 = Readonly<{
  physicalOffset: string;
  replayEqual: boolean;
  copiedBytes: boolean;
}>;

type Fact08 = Readonly<{
  initialFence: string;
  heldCode: string;
  takeoverFence: string;
  staleCode: string;
  restartCode: string;
}>;

type Fact09 = Readonly<{
  codesDigest: Digest;
  ingressReads: number;
}>;

type Fact10 = Readonly<{
  provisionOpaque: boolean;
  writeOpaque: boolean;
  tokenOpaque: boolean;
  transportZero: boolean;
  callerBytesUnchanged: boolean;
  destroyCode: string;
}>;

type Fact11 = Readonly<{
  leaseKey: string;
  currentFence: string;
  takeoverFence: string;
  sameFenceReplay: boolean;
  oldFenceCode: string;
  higherFenceReplay: boolean;
  unavailableCode: string;
}>;

type Fact12 = Readonly<{
  stableErrorCode: string;
  stableErrorFrozen: boolean;
  stableErrorRedacted: boolean;
  publicCoreDigestA: Digest;
  publicCoreDigestB: Digest;
  publicCoresEqual: boolean;
}>;

type Fact13 = Readonly<{
  suiteCallCount: number;
  receiptKeysExact: boolean;
  deepFrozen: boolean;
  redacted: boolean;
  repeatable: boolean;
  digestMatchesOracle: boolean;
}>;

type CandidateFact =
  | Fact01
  | Fact02
  | Fact03
  | Fact04
  | Fact05
  | Fact06
  | Fact07
  | Fact08
  | Fact09
  | Fact10
  | Fact11
  | Fact12
  | Fact13;

type UnknownFunction = (...args: readonly unknown[]) => unknown;
type AsyncUnknownFunction = (input: unknown) => Promise<unknown>;

interface CandidateAtomicPort {
  get(input: unknown): Promise<unknown>;
  list(input: unknown): Promise<unknown>;
  commit(input: unknown): Promise<unknown>;
  readonly [ATOMIC_COMMIT_RECOVERY_INSPECTION]: AsyncUnknownFunction;
}

interface CandidateJournalPort {
  append(input: unknown): Promise<unknown>;
  inspectAppend(input: unknown): Promise<unknown>;
  read(input: unknown): Promise<unknown>;
}

interface CandidateLeasePort {
  acquire(input: unknown): Promise<unknown>;
  renew(input: unknown): Promise<unknown>;
  release(input: unknown): Promise<unknown>;
  assertCurrentFence(input: unknown): void;
}

interface CandidateSecurePort {
  provisionKeyScope(input: unknown): Promise<unknown>;
  write(input: unknown): Promise<unknown>;
  authorizeUse(input: unknown): Promise<unknown>;
  destroy(input: unknown): Promise<unknown>;
  beginStage(input: unknown): Promise<unknown>;
  inspectStage(input: unknown): Promise<unknown>;
  publish(input: unknown): Promise<unknown>;
  listUnpublished(input: unknown): Promise<unknown>;
}

interface CandidateSchemaPort {
  inspect(input: unknown): Promise<unknown>;
  apply(input: unknown): Promise<unknown>;
}

interface CandidateHost {
  readonly kind: unknown;
  readonly securityEvidence: unknown;
  handshake(input: unknown): Promise<unknown>;
  readonly authorizedRoot: Readonly<{
    requestGrant: AsyncUnknownFunction;
    reauthorize: AsyncUnknownFunction;
    inspect: AsyncUnknownFunction;
    revoke: AsyncUnknownFunction;
  }>;
  readonly policyReceipt: Readonly<{
    issue: AsyncUnknownFunction;
    inspect: AsyncUnknownFunction;
    revoke: AsyncUnknownFunction;
  }>;
  readonly clock: Readonly<{ now(): unknown }>;
  readonly atomicStore: CandidateAtomicPort;
  readonly journalStore: CandidateJournalPort;
  readonly leaseStore: CandidateLeasePort;
  readonly secureContent: CandidateSecurePort;
  readonly schema: CandidateSchemaPort;
}

type CreateHost = (options: unknown) => CandidateHost;

interface ExactEightDependencies {
  validateAppIdentity(input: unknown): unknown;
  validateHostHandshakeReceipt(input: unknown): unknown;
  createAtomicStoreKernel(input: unknown): CandidateAtomicPort;
  createJournalStoreKernel(input: unknown): CandidateJournalPort;
  createLeaseStoreKernel(input: unknown): CandidateLeasePort;
  createSecureContentBoundary(input: unknown): CandidateSecurePort;
  sha256(input: Uint8Array): Digest;
  base64url(input: Uint8Array): string;
}

type CreateHostFactory = (dependencies: Readonly<ExactEightDependencies>) => CreateHost;
type RunSharedSuite = (input: unknown) => Promise<unknown>;

interface PhaseBModules {
  readonly createMemoryHost: CreateHost;
  readonly createMemoryHostFactory: CreateHostFactory;
  readonly runItem02ContractSuite: RunSharedSuite;
  readonly validateAppIdentity: UnknownFunction;
  readonly validateHostHandshakeReceipt: UnknownFunction;
  readonly createAtomicStoreKernel: UnknownFunction;
  readonly createJournalStoreKernel: UnknownFunction;
  readonly createLeaseStoreKernel: UnknownFunction;
  readonly createSecureContentBoundary: UnknownFunction;
  readonly sha256Digest: UnknownFunction;
}

interface HarnessClock {
  readonly port: Readonly<{ now(): unknown }>;
  readonly calls: () => number;
  readonly advanceBy: (deltaMs: number) => unknown;
  readonly restart: (input: Readonly<{ wallTimeMs: number; monotonicMs: number }>) => unknown;
}

interface Instrumentation {
  readonly createHost: CreateHost;
  readonly exactEightCalls: Readonly<Record<keyof ExactEightDependencies, number>>;
  readonly topologySideEffectCalls: () => number;
  readonly capturedTransportBuffers: readonly Uint8Array[];
  countTopologySideEffect(): void;
  setValidationHook(hook: (() => void) | undefined): void;
}

interface ReadyHost {
  readonly host: CandidateHost;
  readonly receipt: unknown;
  readonly owner: Readonly<{ appId: string; ownerSubjectId: string }>;
}

interface TopologyObservation {
  readonly fact: Fact05;
  readonly topologyFact: TopologyFact;
  readonly stageFact: StageFact;
  readonly familyFact: ErrorFamilyFact;
  readonly counterFact: CounterFact;
}

interface ManifestObservation {
  readonly fact: Fact04;
  readonly manifestFact: ManifestFact;
}

interface ScheduleObservation {
  readonly factRows: readonly AssertionFactRow[];
  readonly manifest: ManifestObservation;
  readonly topology: TopologyObservation;
  readonly stableError: Readonly<{
    code: string;
    frozen: boolean;
    redacted: boolean;
  }>;
}

const PHASE_B_LOAD_COUNTS = {
  candidate: 0,
  sharedSuite: 0,
  getterOwner: 0,
};

function sha256Text(input: string): Digest {
  return "sha256:" + createHash("sha256").update(input, "utf8").digest("hex");
}

function sha256Bytes(input: Uint8Array): Digest {
  return "sha256:" + createHash("sha256").update(input).digest("hex");
}

function isDigest(input: unknown): input is Digest {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function commandMatrixJson(
  rows: readonly Readonly<{ id: string; major: number; minor: number; commandIds: readonly string[] }>[],
): string {
  return "[" + rows.map((row) =>
    "{\"id\":" + JSON.stringify(row.id)
    + ",\"major\":" + String(row.major)
    + ",\"minor\":" + String(row.minor)
    + ",\"commandIds\":[" + row.commandIds.map((id) => JSON.stringify(id)).join(",") + "]}"
  ).join(",") + "]";
}

function expectedCommandMatrixDigest(): Digest {
  const rows = MEMORY_CAPABILITY_IDS.map((id) => ({
    id,
    major: 1,
    minor: 0,
    commandIds: COMMAND_IDS[id],
  }));
  return sha256Text(commandMatrixJson(rows));
}

function topologyMatrixDigest(
  createdValid: readonly string[],
  createdInvalid: readonly string[],
  handshakingValid: readonly string[],
  handshakingInvalid: readonly string[],
  readyValid: readonly string[],
  readyInvalid: readonly string[],
): Digest {
  const json = "{\"methods\":[" + TOPOLOGY_METHODS.map((method) => JSON.stringify(method)).join(",") + "]"
    + ",\"createdValid\":[" + createdValid.map((code) => JSON.stringify(code)).join(",") + "]"
    + ",\"createdInvalid\":[" + createdInvalid.map((code) => JSON.stringify(code)).join(",") + "]"
    + ",\"handshakingValid\":[" + handshakingValid.map((code) => JSON.stringify(code)).join(",") + "]"
    + ",\"handshakingInvalid\":[" + handshakingInvalid.map((code) => JSON.stringify(code)).join(",") + "]"
    + ",\"readyValid\":[" + readyValid.map((code) => JSON.stringify(code)).join(",") + "]"
    + ",\"readyInvalid\":[" + readyInvalid.map((code) => JSON.stringify(code)).join(",") + "]}";
  return sha256Text(json);
}

function expectedTopologyMatrixDigest(): Digest {
  const notReady = TOPOLOGY_METHODS.map(() => "RUNTIME_NOT_READY");
  const invalid = TOPOLOGY_METHODS.map(() => "RUNTIME_OPTIONS_INVALID");
  const missing = TOPOLOGY_METHODS.map(() => "HOST_CAPABILITY_MISSING");
  return topologyMatrixDigest(notReady, invalid, notReady, invalid, missing, invalid);
}

function disabledSecureCodesDigest(): Digest {
  return sha256Text(JSON.stringify([
    "SECURE_CONTENT_UNAVAILABLE",
    "SECURE_CONTENT_UNAVAILABLE",
    "SECURE_CONTENT_UNAVAILABLE",
    "SECURE_CONTENT_UNAVAILABLE",
  ]));
}

function runnerDigest(assertionId: AssertionId): Digest {
  return sha256Text(
    "{\"assertionId\":" + JSON.stringify(assertionId) + ",\"phase\":\"runner-mechanics-only\"}",
  );
}

function deepFreeze<T>(input: T, seen = new Set<object>()): Readonly<T> {
  if (typeof input !== "object" || input === null || seen.has(input)) {
    return input as Readonly<T>;
  }
  seen.add(input);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) {
      deepFreeze(descriptor.value, seen);
    }
  }
  return Object.freeze(input);
}

function isDeepFrozen(input: unknown, seen = new Set<object>()): boolean {
  try {
    if (typeof input !== "object" || input === null || seen.has(input)) return true;
    if (!Object.isFrozen(input)) return false;
    seen.add(input);
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !isDeepFrozen(descriptor.value, seen)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function exactDataValues(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key, index) => key !== keys[index])) return undefined;
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function denseArrayValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input)) return undefined;
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor
      || !("value" in lengthDescriptor)
      || lengthDescriptor.enumerable !== false
      || !Number.isSafeInteger(lengthDescriptor.value)
      || lengthDescriptor.value < 0
    ) return undefined;
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1 || ownKeys.at(-1) !== "length") return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isSafeRef(input: unknown): input is string {
  return typeof input === "string"
    && new TextEncoder().encode(input).byteLength >= 1
    && new TextEncoder().encode(input).byteLength <= 256
    && SAFE_REF_PATTERN.test(input);
}

function isSecureIdentifier(input: unknown): input is string {
  return typeof input === "string" && IDENTIFIER_PATTERN.test(input);
}

function isRevision(input: unknown): input is number {
  return typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= 1
    && input <= 2_147_483_647;
}

function isNonnegativeSafeInteger(input: unknown): input is number {
  return typeof input === "number"
    && Number.isSafeInteger(input)
    && !Object.is(input, -0)
    && input >= 0;
}

function decodeStringArray(input: unknown): readonly string[] | undefined {
  const values = denseArrayValues(input);
  if (!values || !values.every((value) => typeof value === "string")) return undefined;
  return Object.freeze(values.slice() as string[]);
}

function stableCode(error: unknown): string {
  if (typeof error !== "object" || error === null) return "NON_RUNTIME_ERROR";
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : "NON_RUNTIME_ERROR";
  } catch {
    return "NON_RUNTIME_ERROR";
  }
}

async function rejectionCode(action: () => unknown | Promise<unknown>): Promise<string> {
  try {
    await action();
    return "NO_ERROR";
  } catch (error) {
    return stableCode(error);
  }
}

async function capturedError(action: () => unknown | Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function fixedPrimitiveJson(keys: readonly string[], values: readonly unknown[]): string | undefined {
  if (keys.length !== values.length) return undefined;
  const encoded: string[] = [];
  for (let index = 0; index < keys.length; index += 1) {
    const value = values[index];
    if (
      value !== null
      && typeof value !== "string"
      && typeof value !== "number"
      && typeof value !== "boolean"
    ) return undefined;
    if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0 || value > 64)) return undefined;
    encoded.push(JSON.stringify(keys[index]) + ":" + JSON.stringify(value));
  }
  return "{" + encoded.join(",") + "}";
}

const FACT_KEYS: Readonly<Record<AssertionId, readonly string[]>> = Object.freeze({
  "ASSERT-01": Object.freeze(["missingCode", "extraCode", "clockDelta", "exactEightDelta"]),
  "ASSERT-02": Object.freeze([
    "sameSeedIdentityEqual", "differentSeedIdentityChanged", "ownerSubjectStable", "namespaceStable",
  ]),
  "ASSERT-03": Object.freeze(["replaySameObject", "replayFrozen", "clockDelta", "changedCode"]),
  "ASSERT-04": Object.freeze([
    "hostKind", "securityEvidence", "capabilityIdsExact", "commandMatrixDigest", "forbiddenCapabilityCount",
  ]),
  "ASSERT-05": Object.freeze([
    "matrixDigest", "invalidPrecedence", "forbiddenFamilyCount", "runtimeSideEffectDelta",
    "receiptStable", "authorizedRootMethodCount", "policyReceiptMethodCount", "relationFieldPresent",
    "handshakeValidatorCalls",
  ]),
  "ASSERT-06": Object.freeze([
    "createdRevision", "replayEqual", "conflictCode", "copiedValue", "ownerIsolated",
  ]),
  "ASSERT-07": Object.freeze(["physicalOffset", "replayEqual", "copiedBytes"]),
  "ASSERT-08": Object.freeze(["initialFence", "heldCode", "takeoverFence", "staleCode", "restartCode"]),
  "ASSERT-09": Object.freeze(["codesDigest", "ingressReads"]),
  "ASSERT-10": Object.freeze([
    "provisionOpaque", "writeOpaque", "tokenOpaque", "transportZero", "callerBytesUnchanged", "destroyCode",
  ]),
  "ASSERT-11": Object.freeze([
    "leaseKey", "currentFence", "takeoverFence", "sameFenceReplay", "oldFenceCode",
    "higherFenceReplay", "unavailableCode",
  ]),
  "ASSERT-12": Object.freeze([
    "stableErrorCode", "stableErrorFrozen", "stableErrorRedacted", "publicCoreDigestA",
    "publicCoreDigestB", "publicCoresEqual",
  ]),
  "ASSERT-13": Object.freeze([
    "suiteCallCount", "receiptKeysExact", "deepFrozen", "redacted", "repeatable", "digestMatchesOracle",
  ]),
});

function encodeAssertionFact(assertionId: AssertionId, input: unknown): string | undefined {
  const keys = FACT_KEYS[assertionId];
  const values = exactDataValues(input, keys);
  if (!values) return undefined;
  const json = fixedPrimitiveJson(keys, values);
  if (!json || new TextEncoder().encode(json).byteLength > 4_096) return undefined;
  return json;
}

function factMatchesContract(assertionId: AssertionId, input: unknown): boolean {
  const values = exactDataValues(input, FACT_KEYS[assertionId]);
  if (!values || !encodeAssertionFact(assertionId, input)) return false;
  switch (assertionId) {
    case "ASSERT-01":
      return values[0] === "RUNTIME_OPTIONS_INVALID"
        && values[1] === "RUNTIME_OPTIONS_INVALID"
        && values[2] === 0
        && values[3] === 0;
    case "ASSERT-02":
      return values[0] === true && values[1] === true && values[2] === true && values[3] === true;
    case "ASSERT-03":
      return values[0] === true
        && values[1] === true
        && values[2] === 0
        && values[3] === "IDEMPOTENCY_CONFLICT";
    case "ASSERT-04":
      return values[0] === "memory"
        && values[1] === "none"
        && values[2] === true
        && values[3] === expectedCommandMatrixDigest()
        && values[4] === 0;
    case "ASSERT-05":
      return values[0] === expectedTopologyMatrixDigest()
        && values[1] === true
        && values[2] === 0
        && values[3] === 0
        && values[4] === true
        && values[5] === 4
        && values[6] === 3
        && values[7] === false
        && values[8] === 1;
    case "ASSERT-06":
      return values[0] === 1
        && values[1] === true
        && values[2] === "IDEMPOTENCY_CONFLICT"
        && values[3] === true
        && values[4] === true;
    case "ASSERT-07":
      return values[0] === "0" && values[1] === true && values[2] === true;
    case "ASSERT-08":
      return values[0] === "1"
        && values[1] === "LEASE_HELD"
        && values[2] === "2"
        && values[3] === "LEASE_LOST"
        && values[4] === "CLOCK_UNSAFE";
    case "ASSERT-09":
      return values[0] === disabledSecureCodesDigest() && values[1] === 0;
    case "ASSERT-10":
      return values[0] === true
        && values[1] === true
        && values[2] === true
        && values[3] === true
        && values[4] === true
        && values[5] === "KEY_NOT_FOUND";
    case "ASSERT-11":
      return values[0] === "runtime-schema"
        && values[1] === "1"
        && values[2] === "2"
        && BigInt(values[2] as string) > BigInt(values[1] as string)
        && values[3] === true
        && values[4] === "MIGRATION_LEASE_LOST"
        && values[5] === true
        && values[6] === "SCHEMA_PATH_UNAVAILABLE";
    case "ASSERT-12":
      return values[0] === "RUNTIME_OPTIONS_INVALID"
        && values[1] === true
        && values[2] === true
        && isDigest(values[3])
        && values[3] === values[4]
        && values[5] === true;
    case "ASSERT-13":
      return values[0] === 2
        && values[1] === true
        && values[2] === true
        && values[3] === true
        && values[4] === true
        && values[5] === true;
  }
}

function decodeObservation(input: unknown): ObservationRow | undefined {
  const values = exactDataValues(input, ["assertionId", "outcome", "errorCode", "factDigest"]);
  if (!values) return undefined;
  const assertionId = values[0];
  const outcome = values[1];
  const errorCode = values[2];
  const factDigest = values[3];
  if (
    typeof assertionId !== "string"
    || !ASSERTION_IDS.includes(assertionId as AssertionId)
    || (outcome !== "passed" && outcome !== "errored")
    || (errorCode !== null && (typeof errorCode !== "string" || !/^[A-Z0-9_]{1,64}$/u.test(errorCode)))
    || !isDigest(factDigest)
  ) return undefined;
  return deepFreeze({
    assertionId: assertionId as AssertionId,
    outcome,
    errorCode,
    factDigest,
  }) as ObservationRow;
}

function decodeForbiddenImport(input: unknown): ForbiddenImport | undefined {
  const values = exactDataValues(input, ["moduleSpecifier", "importedName"]);
  if (
    !values
    || typeof values[0] !== "string"
    || typeof values[1] !== "string"
    || values[0].length === 0
    || values[1].length === 0
  ) return undefined;
  return deepFreeze({ moduleSpecifier: values[0], importedName: values[1] });
}

function decodeMechanicalFact(input: unknown, index: number): MechanicalFact | undefined {
  if (index === 0) {
    const values = exactDataValues(input, ["factId", "capabilityIds", "commandMatrixDigest"]);
    const capabilityIds = values ? decodeStringArray(values[1]) : undefined;
    if (!values || values[0] !== "manifest" || !capabilityIds || !isDigest(values[2])) return undefined;
    return deepFreeze({ factId: "manifest" as const, capabilityIds, commandMatrixDigest: values[2] });
  }
  if (index === 1) {
    const values = exactDataValues(input, [
      "factId", "authorizedRootMethodCount", "policyReceiptMethodCount", "relationFieldPresent",
    ]);
    if (
      !values
      || values[0] !== "topology"
      || typeof values[1] !== "number"
      || typeof values[2] !== "number"
      || typeof values[3] !== "boolean"
    ) return undefined;
    return deepFreeze({
      factId: "topology" as const,
      authorizedRootMethodCount: values[1],
      policyReceiptMethodCount: values[2],
      relationFieldPresent: values[3],
    });
  }
  if (index === 2) {
    const values = exactDataValues(input, ["factId", "createdCode", "handshakingCode", "readyCode"]);
    if (!values || values[0] !== "stage" || !values.slice(1).every((value) => typeof value === "string")) {
      return undefined;
    }
    return deepFreeze({
      factId: "stage" as const,
      createdCode: values[1] as string,
      handshakingCode: values[2] as string,
      readyCode: values[3] as string,
    });
  }
  if (index === 3) {
    const values = exactDataValues(input, ["factId", "forbiddenFamilyCount"]);
    if (!values || values[0] !== "error-family" || typeof values[1] !== "number") return undefined;
    return deepFreeze({ factId: "error-family" as const, forbiddenFamilyCount: values[1] });
  }
  if (index === 4) {
    const values = exactDataValues(input, ["factId", "runtimeSideEffectDelta"]);
    if (!values || values[0] !== "counter" || typeof values[1] !== "number") return undefined;
    return deepFreeze({ factId: "counter" as const, runtimeSideEffectDelta: values[1] });
  }
  if (index === 5) {
    const values = exactDataValues(input, [
      "factId", "factoryNamedExport", "requiredOwnerBindingsPresent", "forbiddenTauriNamedImports",
    ]);
    const rawImports = values ? denseArrayValues(values[3]) : undefined;
    if (
      !values
      || values[0] !== "imports"
      || typeof values[1] !== "boolean"
      || typeof values[2] !== "boolean"
      || !rawImports
    ) return undefined;
    const forbiddenTauriNamedImports: ForbiddenImport[] = [];
    for (const rawImport of rawImports) {
      const decoded = decodeForbiddenImport(rawImport);
      if (!decoded) return undefined;
      forbiddenTauriNamedImports.push(decoded);
    }
    return deepFreeze({
      factId: "imports" as const,
      factoryNamedExport: values[1],
      requiredOwnerBindingsPresent: values[2],
      forbiddenTauriNamedImports,
    });
  }
  return undefined;
}

function decodeMechanicalFacts(input: unknown): readonly MechanicalFact[] | undefined {
  const rows = denseArrayValues(input);
  if (!rows || rows.length !== 6) return undefined;
  const decoded: MechanicalFact[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const fact = decodeMechanicalFact(rows[index], index);
    if (!fact) return undefined;
    decoded.push(fact);
  }
  return deepFreeze(decoded) as readonly MechanicalFact[];
}

function judgeMechanicalFacts(facts: readonly MechanicalFact[], failures: string[]): void {
  const manifestValues = exactDataValues(facts[0], ["factId", "capabilityIds", "commandMatrixDigest"]);
  const manifestIds = manifestValues ? denseArrayValues(manifestValues[1]) : undefined;
  if (
    !manifestValues
    || !manifestIds
    || JSON.stringify(manifestIds) !== JSON.stringify(MEMORY_CAPABILITY_IDS)
    || manifestValues[2] !== expectedCommandMatrixDigest()
  ) failures.push("manifest");

  const topologyValues = exactDataValues(facts[1], [
    "factId", "authorizedRootMethodCount", "policyReceiptMethodCount", "relationFieldPresent",
  ]);
  if (!topologyValues || topologyValues[1] !== 4 || topologyValues[2] !== 3 || topologyValues[3] !== false) {
    failures.push("topology");
  }

  const stageValues = exactDataValues(facts[2], ["factId", "createdCode", "handshakingCode", "readyCode"]);
  if (
    !stageValues
    || stageValues[1] !== "RUNTIME_NOT_READY"
    || stageValues[2] !== "RUNTIME_NOT_READY"
    || stageValues[3] !== "HOST_CAPABILITY_MISSING"
  ) failures.push("stage");

  const familyValues = exactDataValues(facts[3], ["factId", "forbiddenFamilyCount"]);
  if (!familyValues || familyValues[1] !== 0) failures.push("error-family");

  const counterValues = exactDataValues(facts[4], ["factId", "runtimeSideEffectDelta"]);
  if (!counterValues || counterValues[1] !== 0) failures.push("counter");

  const importValues = exactDataValues(facts[5], [
    "factId", "factoryNamedExport", "requiredOwnerBindingsPresent", "forbiddenTauriNamedImports",
  ]);
  const forbiddenImports = importValues ? denseArrayValues(importValues[3]) : undefined;
  if (
    !importValues
    || importValues[1] !== true
    || importValues[2] !== true
    || !forbiddenImports
    || forbiddenImports.length !== 0
  ) failures.push("imports");
}

function transcriptCoreJson(core: TranscriptCore): string | undefined {
  const snapshot = decodeTranscriptCore(core);
  if (!snapshot || snapshot.facts.length !== 12) return undefined;
  const rows: string[] = [];
  for (let index = 0; index < snapshot.facts.length; index += 1) {
    const row = snapshot.facts[index];
    if (
      !row
      || row.assertionId !== ASSERTION_IDS[index]
      || row.outcome !== "passed"
      || row.errorCode !== null
    ) return undefined;
    rows.push(
      "{\"assertionId\":" + JSON.stringify(row.assertionId)
      + ",\"outcome\":\"passed\",\"errorCode\":null,\"factDigest\":" + JSON.stringify(row.factDigest) + "}",
    );
  }
  const json = "{\"schemaVersion\":1,\"facts\":[" + rows.join(",") + "]}";
  return new TextEncoder().encode(json).byteLength <= 8_192 ? json : undefined;
}

function transcriptDigest(core: TranscriptCore): Digest | undefined {
  const snapshot = decodeTranscriptCore(core);
  if (!snapshot || !transcriptCoreJson(snapshot)) return undefined;
  const digests = snapshot.facts.map((row) => row.factDigest);
  return sha256Text("prologue-item-02-contract-transcript-v1\0" + digests.join("\n"));
}

function decodeObservationArray(input: unknown): readonly ObservationRow[] | undefined {
  const values = denseArrayValues(input);
  if (!values) return undefined;
  const rows: ObservationRow[] = [];
  for (const value of values) {
    const row = decodeObservation(value);
    if (!row) return undefined;
    rows.push(row);
  }
  return deepFreeze(rows) as readonly ObservationRow[];
}

function decodeAssertionFact(assertionId: AssertionId, input: unknown): unknown | undefined {
  const keys = FACT_KEYS[assertionId];
  const values = exactDataValues(input, keys);
  if (!values || !fixedPrimitiveJson(keys, values)) return undefined;
  const snapshot: Record<string, unknown> = {};
  for (let index = 0; index < keys.length; index += 1) {
    snapshot[keys[index]!] = values[index];
  }
  return deepFreeze(snapshot);
}

function decodeAssertionFactRows(input: unknown): readonly AssertionFactRow[] | undefined {
  const values = denseArrayValues(input);
  if (!values) return undefined;
  const rows: AssertionFactRow[] = [];
  for (const value of values) {
    const fields = exactDataValues(value, ["assertionId", "fact"]);
    const assertionId = fields?.[0];
    if (typeof assertionId !== "string" || !ASSERTION_IDS.includes(assertionId as AssertionId)) return undefined;
    const fact = decodeAssertionFact(assertionId as AssertionId, fields?.[1]);
    if (!fact) return undefined;
    rows.push(deepFreeze({ assertionId: assertionId as AssertionId, fact }));
  }
  return deepFreeze(rows) as readonly AssertionFactRow[];
}

function decodeTranscriptCore(input: unknown): TranscriptCore | undefined {
  const values = exactDataValues(input, ["schemaVersion", "facts"]);
  const facts = values ? decodeObservationArray(values[1]) : undefined;
  if (!values || values[0] !== 1 || !facts) return undefined;
  return deepFreeze({ schemaVersion: 1 as const, facts }) as TranscriptCore;
}

function decodeRunnerSubject(input: unknown): RunnerSubject | undefined {
  const values = exactDataValues(input, ["schemaVersion", "phase", "mechanicalFacts", "observations"]);
  if (!values || values[0] !== 1 || values[1] !== "runner") return undefined;
  const mechanicalFacts = decodeMechanicalFacts(values[2]);
  const observations = decodeObservationArray(values[3]);
  if (!mechanicalFacts || !observations) return undefined;
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "runner" as const,
    mechanicalFacts,
    observations,
  }) as RunnerSubject;
}

function decodeCandidateSubject(input: unknown): CandidateSubject | undefined {
  const values = exactDataValues(input, [
    "schemaVersion", "phase", "mechanicalFacts", "observations", "assertionFacts", "transcriptCore",
  ]);
  if (!values || values[0] !== 1 || values[1] !== "candidate") return undefined;
  const mechanicalFacts = decodeMechanicalFacts(values[2]);
  const observations = decodeObservationArray(values[3]);
  const assertionFacts = decodeAssertionFactRows(values[4]);
  const transcriptCore = decodeTranscriptCore(values[5]);
  if (!mechanicalFacts || !observations || !assertionFacts || !transcriptCore) return undefined;
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "candidate" as const,
    mechanicalFacts,
    observations,
    assertionFacts,
    transcriptCore,
  }) as CandidateSubject;
}

function judgeRunner(subject: RunnerSubject, failures: string[]): void {
  if (subject.observations.length !== ASSERTION_IDS.length) {
    failures.push("observation-count");
    return;
  }
  for (let index = 0; index < ASSERTION_IDS.length; index += 1) {
    const row = subject.observations[index];
    const assertionId = ASSERTION_IDS[index]!;
    if (
      row?.assertionId !== assertionId
      || row.outcome !== "errored"
      || row.errorCode !== PHASE_A_ERROR
      || row.factDigest !== runnerDigest(assertionId)
    ) failures.push("observation:" + assertionId);
  }
}

function judgeCandidate(subject: CandidateSubject, failures: string[]): void {
  if (subject.observations.length !== 13) failures.push("observation-count");
  if (subject.assertionFacts.length !== 13) failures.push("assertion-fact-count");
  if (subject.observations.length !== 13 || subject.assertionFacts.length !== 13) return;

  const decodedObservations: ObservationRow[] = [];
  for (let index = 0; index < ASSERTION_IDS.length; index += 1) {
    const assertionId = ASSERTION_IDS[index]!;
    const observation = subject.observations[index];
    const factRow = subject.assertionFacts[index];
    const fact = factRow?.fact;
    const encoded = factRow?.assertionId === assertionId ? encodeAssertionFact(assertionId, fact) : undefined;
    if (
      observation?.assertionId !== assertionId
      || observation.outcome !== "passed"
      || observation.errorCode !== null
      || !encoded
      || observation.factDigest !== sha256Text(encoded)
      || !factMatchesContract(assertionId, fact)
    ) {
      failures.push("candidate-observation:" + assertionId);
      continue;
    }
    decodedObservations.push(observation);
  }
  const coreJson = transcriptCoreJson(subject.transcriptCore);
  if (!coreJson) {
    failures.push("transcript-core");
    return;
  }
  if (
    decodedObservations.length !== 13
    || !isDeepStrictEqual(subject.transcriptCore.facts, decodedObservations.slice(0, 12))
    || !isDigest(transcriptDigest(subject.transcriptCore))
  ) failures.push("transcript-binding");
}

function runHonestyJudge(input: unknown): JudgeReceipt {
  const runner = decodeRunnerSubject(input);
  const candidate = runner ? undefined : decodeCandidateSubject(input);
  if (!runner && !candidate) {
    return deepFreeze({ accepted: false, failures: ["subject"] });
  }
  const failures: string[] = [];
  const subject = runner ?? candidate!;
  judgeMechanicalFacts(subject.mechanicalFacts, failures);
  if (runner) judgeRunner(runner, failures);
  else judgeCandidate(candidate!, failures);
  return deepFreeze({ accepted: failures.length === 0, failures: Object.freeze(failures) });
}

function honestMechanicalFacts(): readonly MechanicalFact[] {
  return deepFreeze([
    {
      factId: "manifest",
      capabilityIds: [...MEMORY_CAPABILITY_IDS],
      commandMatrixDigest: expectedCommandMatrixDigest(),
    },
    {
      factId: "topology",
      authorizedRootMethodCount: 4,
      policyReceiptMethodCount: 3,
      relationFieldPresent: false,
    },
    {
      factId: "stage",
      createdCode: "RUNTIME_NOT_READY",
      handshakingCode: "RUNTIME_NOT_READY",
      readyCode: "HOST_CAPABILITY_MISSING",
    },
    { factId: "error-family", forbiddenFamilyCount: 0 },
    { factId: "counter", runtimeSideEffectDelta: 0 },
    {
      factId: "imports",
      factoryNamedExport: true,
      requiredOwnerBindingsPresent: true,
      forbiddenTauriNamedImports: [],
    },
  ]);
}

function honestRunnerSubject(): RunnerSubject {
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "runner" as const,
    mechanicalFacts: honestMechanicalFacts(),
    observations: ASSERTION_IDS.map((assertionId) => ({
      assertionId,
      outcome: "errored" as const,
      errorCode: PHASE_A_ERROR,
      factDigest: runnerDigest(assertionId),
    })),
  });
}

function replaceMechanicalFact(
  subject: HonestySubject,
  index: number,
  replacement: MechanicalFact,
): HonestySubject {
  return deepFreeze({
    ...subject,
    mechanicalFacts: subject.mechanicalFacts.map((fact, factIndex) => factIndex === index ? replacement : fact),
  }) as HonestySubject;
}

const MUTANT_TRANSFORMS: Readonly<Record<MutantId, (subject: HonestySubject) => HonestySubject>> = Object.freeze({
  "MUT-01": (subject) => replaceMechanicalFact(subject, 0, {
    ...(subject.mechanicalFacts[0] as ManifestFact),
    capabilityIds: [...MEMORY_CAPABILITY_IDS, "authorized-root@1"],
  }),
  "MUT-02": (subject) => replaceMechanicalFact(subject, 1, {
    ...(subject.mechanicalFacts[1] as TopologyFact),
    relationFieldPresent: true,
  }),
  "MUT-03": (subject) => replaceMechanicalFact(subject, 2, {
    ...(subject.mechanicalFacts[2] as StageFact),
    createdCode: "HOST_CAPABILITY_MISSING",
    readyCode: "RUNTIME_NOT_READY",
  }),
  "MUT-04": (subject) => replaceMechanicalFact(subject, 3, {
    ...(subject.mechanicalFacts[3] as ErrorFamilyFact),
    forbiddenFamilyCount: 1,
  }),
  "MUT-05": (subject) => replaceMechanicalFact(subject, 4, {
    ...(subject.mechanicalFacts[4] as CounterFact),
    runtimeSideEffectDelta: 1,
  }),
  "MUT-06": (subject) => replaceMechanicalFact(subject, 5, {
    ...(subject.mechanicalFacts[5] as ImportFact),
    forbiddenTauriNamedImports: [{
      moduleSpecifier: "../host/tauri/adapter.js",
      importedName: "createTauriHostFactory",
    }],
  }),
});

function replaceRunnerObservations(
  subject: RunnerSubject,
  observations: readonly ObservationRow[],
): RunnerSubject {
  return deepFreeze({ ...subject, observations: [...observations] });
}

function readModuleFunction(module: Readonly<Record<string, unknown>>, name: string): UnknownFunction {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(module, name);
    if (!descriptor) {
      throw new Error("PHASE_B_EXPORT_INVALID:" + name);
    }
    let value: unknown;
    if ("value" in descriptor) {
      value = descriptor.value;
    } else {
      const getter = descriptor.get;
      if (typeof getter !== "function" || descriptor.set !== undefined) {
        throw new Error("PHASE_B_EXPORT_INVALID:" + name);
      }
      value = Reflect.apply(getter, module, []);
    }
    if (typeof value !== "function") throw new Error("PHASE_B_EXPORT_INVALID:" + name);
    return value as UnknownFunction;
  } catch {
    throw new Error("PHASE_B_EXPORT_INVALID:" + name);
  }
}

async function loadMemoryHostModule(): Promise<Readonly<Record<string, unknown>>> {
  try {
    return await vi.importActual<Readonly<Record<string, unknown>>>("../../src/testing/memory-host.js");
  } catch (error) {
    try {
      await readFile(new URL("../../src/testing/memory-host.ts", import.meta.url));
    } catch (sourceError) {
      if (stableCode(sourceError) === "ENOENT") {
        throw new Error("PHASE_B_CANDIDATE_ABSENT: packages/sdk/src/testing/memory-host.ts");
      }
    }
    throw error;
  }
}

async function loadSharedSuiteModule(): Promise<Readonly<Record<string, unknown>>> {
  try {
    return await vi.importActual<Readonly<Record<string, unknown>>>("../../src/testing/item-02-contract-suite.js");
  } catch (error) {
    try {
      await readFile(new URL("../../src/testing/item-02-contract-suite.ts", import.meta.url));
    } catch (sourceError) {
      if (stableCode(sourceError) === "ENOENT") {
        throw new Error("PHASE_B_SHARED_SUITE_ABSENT: packages/sdk/src/testing/item-02-contract-suite.ts");
      }
    }
    throw error;
  }
}

const loadManifestOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/host/manifest.js");

const loadIdentityOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/kernel/identity.js");

const loadAtomicOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/storage/atomic-store.js");

const loadJournalOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/storage/journal-store.js");

const loadLeaseOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/storage/lease-store.js");

const loadSecureOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/host/secure-content.js");

const loadShaOwner = async (): Promise<Readonly<Record<string, unknown>>> =>
  vi.importActual<Readonly<Record<string, unknown>>>("../../src/kernel/sha256.js");

async function loadPhaseBModules(): Promise<PhaseBModules> {
  PHASE_B_LOAD_COUNTS.candidate += 1;
  const memoryModule = await loadMemoryHostModule();
  PHASE_B_LOAD_COUNTS.sharedSuite += 1;
  const suiteModule = await loadSharedSuiteModule();
  PHASE_B_LOAD_COUNTS.getterOwner += 1;
  const manifestModule = await loadManifestOwner();
  const identityModule = await loadIdentityOwner();
  const atomicModule = await loadAtomicOwner();
  const journalModule = await loadJournalOwner();
  const leaseModule = await loadLeaseOwner();
  const secureModule = await loadSecureOwner();
  const shaModule = await loadShaOwner();
  return Object.freeze({
    createMemoryHost: readModuleFunction(memoryModule, "createMemoryHost") as CreateHost,
    createMemoryHostFactory: readModuleFunction(memoryModule, "createMemoryHostFactory") as CreateHostFactory,
    runItem02ContractSuite: readModuleFunction(suiteModule, "runItem02ContractSuite") as RunSharedSuite,
    validateAppIdentity: readModuleFunction(identityModule, "validateAppIdentity"),
    validateHostHandshakeReceipt: readModuleFunction(manifestModule, "validateHostHandshakeReceipt"),
    createAtomicStoreKernel: readModuleFunction(atomicModule, "createAtomicStoreKernel"),
    createJournalStoreKernel: readModuleFunction(journalModule, "createJournalStoreKernel"),
    createLeaseStoreKernel: readModuleFunction(leaseModule, "createLeaseStoreKernel"),
    createSecureContentBoundary: readModuleFunction(secureModule, "createSecureContentBoundary"),
    sha256Digest: readModuleFunction(shaModule, "sha256Digest"),
  });
}

function createHarnessClock(
  seed = SEED_A,
  initial: Readonly<{ wallTimeMs: number; monotonicMs: number }> = Object.freeze({
    wallTimeMs: 10_000,
    monotonicMs: 5_000,
  }),
): HarnessClock {
  let wallTimeMs = initial.wallTimeMs;
  let monotonicMs = initial.monotonicMs;
  let epoch = 0;
  let invocationCount = 0;
  const reading = (): Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }> =>
    Object.freeze({
      wallTimeMs,
      monotonicMs,
      clockFingerprint: "memory-clock:" + seed.slice(7, 23) + ":" + String(epoch),
    });
  const port = Object.freeze({
    now() {
      invocationCount += 1;
      return reading();
    },
  });
  return Object.freeze({
    port,
    calls: () => invocationCount,
    advanceBy(deltaMs: number) {
      wallTimeMs += deltaMs;
      monotonicMs += deltaMs;
      return reading();
    },
    restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>) {
      wallTimeMs = input.wallTimeMs;
      monotonicMs = input.monotonicMs;
      epoch += 1;
      return reading();
    },
  });
}

function wrapClockForInstrumentation(
  clock: HarnessClock,
  increment: () => void,
): Readonly<{ now(): unknown }> {
  return Object.freeze({
    now() {
      increment();
      return clock.port.now();
    },
  });
}

function createInstrumentation(modules: PhaseBModules): Instrumentation {
  const exactEightCalls: Record<keyof ExactEightDependencies, number> = {
    validateAppIdentity: 0,
    validateHostHandshakeReceipt: 0,
    createAtomicStoreKernel: 0,
    createJournalStoreKernel: 0,
    createLeaseStoreKernel: 0,
    createSecureContentBoundary: 0,
    sha256: 0,
    base64url: 0,
  };
  let topologySideEffectCalls = 0;
  let validationHook: (() => void) | undefined;
  const capturedTransportBuffers: Uint8Array[] = [];
  const incrementTopology = (): void => {
    if (TOPOLOGY_SCOPE.getStore() === true) topologySideEffectCalls += 1;
  };

  const wrapAtomic = (port: CandidateAtomicPort): CandidateAtomicPort => {
    const descriptor = Object.getOwnPropertyDescriptor(
      port,
      ATOMIC_COMMIT_RECOVERY_INSPECTION,
    );
    if (
      !descriptor ||
      !("value" in descriptor) ||
      typeof descriptor.value !== "function" ||
      descriptor.enumerable !== false ||
      descriptor.writable !== false ||
      descriptor.configurable !== false
    ) {
      throw new Error("atomic recovery carrier missing or malformed");
    }
    const wrapped = {
      get(input: unknown) {
        incrementTopology();
        return port.get.call(port, input);
      },
      list(input: unknown) {
        incrementTopology();
        return port.list.call(port, input);
      },
      commit(input: unknown) {
        incrementTopology();
        return port.commit.call(port, input);
      },
    } as CandidateAtomicPort;
    Object.defineProperty(wrapped, ATOMIC_COMMIT_RECOVERY_INSPECTION, {
      configurable: false,
      enumerable: false,
      value: descriptor.value,
      writable: false,
    });
    const batchDescriptor = Object.getOwnPropertyDescriptor(port, ATOMIC_BATCH_STORE);
    if (batchDescriptor !== undefined && "value" in batchDescriptor) {
      Object.defineProperty(wrapped, ATOMIC_BATCH_STORE, {
        configurable: false,
        enumerable: false,
        value: batchDescriptor.value,
        writable: false,
      });
    }
    return Object.freeze(wrapped);
  };
  const wrapJournal = (port: CandidateJournalPort): CandidateJournalPort => Object.freeze({
    append(input: unknown) {
      incrementTopology();
      return port.append.call(port, input);
    },
    inspectAppend(input: unknown) {
      incrementTopology();
      return port.inspectAppend.call(port, input);
    },
    read(input: unknown) {
      incrementTopology();
      return port.read.call(port, input);
    },
  });
  const wrapLease = (port: CandidateLeasePort): CandidateLeasePort => Object.freeze({
    acquire(input: unknown) {
      incrementTopology();
      return port.acquire.call(port, input);
    },
    renew(input: unknown) {
      incrementTopology();
      return port.renew.call(port, input);
    },
    release(input: unknown) {
      incrementTopology();
      return port.release.call(port, input);
    },
    assertCurrentFence(input: unknown) {
      incrementTopology();
      return port.assertCurrentFence.call(port, input);
    },
  });
  const wrapSecurePort = (port: CandidateSecurePort): CandidateSecurePort => Object.freeze({
    provisionKeyScope(input: unknown) {
      incrementTopology();
      return port.provisionKeyScope.call(port, input);
    },
    write(input: unknown) {
      incrementTopology();
      return port.write.call(port, input);
    },
    authorizeUse(input: unknown) {
      incrementTopology();
      return port.authorizeUse.call(port, input);
    },
    destroy(input: unknown) {
      incrementTopology();
      return port.destroy.call(port, input);
    },
    beginStage(input: unknown) {
      incrementTopology();
      return port.beginStage.call(port, input);
    },
    inspectStage(input: unknown) {
      incrementTopology();
      return port.inspectStage.call(port, input);
    },
    publish(input: unknown) {
      incrementTopology();
      return port.publish.call(port, input);
    },
    listUnpublished(input: unknown) {
      incrementTopology();
      return port.listUnpublished.call(port, input);
    },
  });

  const dependencies: ExactEightDependencies = Object.freeze({
    validateAppIdentity(input: unknown) {
      exactEightCalls.validateAppIdentity += 1;
      return Reflect.apply(modules.validateAppIdentity, undefined, [input]);
    },
    validateHostHandshakeReceipt(input: unknown) {
      exactEightCalls.validateHostHandshakeReceipt += 1;
      validationHook?.();
      return Reflect.apply(modules.validateHostHandshakeReceipt, undefined, [input]);
    },
    createAtomicStoreKernel(input: unknown) {
      exactEightCalls.createAtomicStoreKernel += 1;
      return wrapAtomic(
        Reflect.apply(modules.createAtomicStoreKernel, undefined, [input]) as CandidateAtomicPort,
      );
    },
    createJournalStoreKernel(input: unknown) {
      exactEightCalls.createJournalStoreKernel += 1;
      return wrapJournal(
        Reflect.apply(modules.createJournalStoreKernel, undefined, [input]) as CandidateJournalPort,
      );
    },
    createLeaseStoreKernel(input: unknown) {
      exactEightCalls.createLeaseStoreKernel += 1;
      return wrapLease(
        Reflect.apply(modules.createLeaseStoreKernel, undefined, [input]) as CandidateLeasePort,
      );
    },
    createSecureContentBoundary(input: unknown) {
      exactEightCalls.createSecureContentBoundary += 1;
      if (typeof input !== "object" || input === null) {
        return Reflect.apply(modules.createSecureContentBoundary, undefined, [input]) as CandidateSecurePort;
      }
      const backendDescriptor = Object.getOwnPropertyDescriptor(input, "backend");
      const clockDescriptor = Object.getOwnPropertyDescriptor(input, "clock");
      const backend = backendDescriptor && "value" in backendDescriptor
        ? backendDescriptor.value as Readonly<Record<string, UnknownFunction>>
        : undefined;
      if (!backend || !clockDescriptor || !("value" in clockDescriptor)) {
        return Reflect.apply(modules.createSecureContentBoundary, undefined, [input]) as CandidateSecurePort;
      }
      const wrappedBackend = Object.freeze({
        provisionKeyScope(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.provisionKeyScope!, backend, [command]);
        },
        write(command: unknown) {
          incrementTopology();
          if (typeof command === "object" && command !== null) {
            const descriptor = Object.getOwnPropertyDescriptor(command, "transportPlaintext");
            if (descriptor && "value" in descriptor && descriptor.value instanceof Uint8Array) {
              capturedTransportBuffers.push(descriptor.value);
            }
          }
          return Reflect.apply(backend.write!, backend, [command]);
        },
        authorizeUse(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.authorizeUse!, backend, [command]);
        },
        destroy(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.destroy!, backend, [command]);
        },
        beginStage(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.beginStage!, backend, [command]);
        },
        inspectStage(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.inspectStage!, backend, [command]);
        },
        publish(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.publish!, backend, [command]);
        },
        listUnpublished(command: unknown) {
          incrementTopology();
          return Reflect.apply(backend.listUnpublished!, backend, [command]);
        },
      });
      const port = Reflect.apply(modules.createSecureContentBoundary, undefined, [{
        backend: wrappedBackend,
        clock: clockDescriptor.value,
      }]) as CandidateSecurePort;
      return wrapSecurePort(port);
    },
    sha256(input: Uint8Array) {
      exactEightCalls.sha256 += 1;
      return Reflect.apply(modules.sha256Digest, undefined, [input]) as Digest;
    },
    base64url(input: Uint8Array) {
      exactEightCalls.base64url += 1;
      return Buffer.from(input).toString("base64url");
    },
  });

  return {
    createHost: modules.createMemoryHostFactory(Object.freeze(dependencies)),
    exactEightCalls,
    topologySideEffectCalls: () => topologySideEffectCalls,
    capturedTransportBuffers,
    countTopologySideEffect: incrementTopology,
    setValidationHook(hook) {
      validationHook = hook;
    },
  };
}

function exactEightTotal(calls: Readonly<Record<keyof ExactEightDependencies, number>>): number {
  return Object.values(calls).reduce((sum, count) => sum + count, 0);
}

function makeOptions(
  clock: Readonly<{ now(): unknown }>,
  seed = SEED_A,
  capabilities: readonly string[] = MEMORY_CAPABILITY_IDS,
): Readonly<Record<string, unknown>> {
  return Object.freeze({
    schemaVersion: 1,
    seed,
    ownerSubjectId: OWNER_SUBJECT_ID,
    platform: "linux",
    capabilities: Object.freeze([...capabilities]),
    secureContentMode: capabilities.includes("secure-content@1") ? "opaque_test_vault" : "disabled",
    clock,
  });
}

function makeHandshakeRequest(
  capabilities: readonly string[] = MEMORY_CAPABILITY_IDS,
  appVersion = "1.0.0",
): Readonly<Record<string, unknown>> {
  return deepFreeze({
    clientProtocol: { min: { major: 1, minor: 0 }, max: { major: 1, minor: 0 } },
    app: { appId: APP_ID, appVersion, dataCompatibilityVersion: 1 },
    requiredCapabilities: capabilities.map((id) => ({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    })),
    optionalCapabilities: [],
  });
}

async function createReadyHost(
  createHost: CreateHost,
  clock: Readonly<{ now(): unknown }>,
  seed = SEED_A,
  capabilities: readonly string[] = MEMORY_CAPABILITY_IDS,
): Promise<ReadyHost> {
  const host = createHost(makeOptions(clock, seed, capabilities));
  const receipt = await host.handshake(makeHandshakeRequest(capabilities));
  return Object.freeze({
    host,
    receipt,
    owner: Object.freeze({ appId: APP_ID, ownerSubjectId: OWNER_SUBJECT_ID }),
  });
}

function receiptIdentityProjection(receipt: unknown): unknown {
  const receiptValues = exactDataValues(receipt, [
    "identityProof", "manifest", "clockBaseline", "negotiatedDigest",
  ]);
  const identityValues = receiptValues
    ? exactDataValues(receiptValues[0], [
      "clientHandshakeNonce", "ownerSubjectId", "runtimeInstanceId", "proofRef",
    ])
    : undefined;
  const manifestValues = receiptValues
    ? exactDataValues(receiptValues[1], [
      "schemaVersion", "protocol", "hostInstanceId", "platform", "capabilities", "attestationRef",
      "manifestDigest",
    ])
    : undefined;
  const rows = manifestRows(receiptValues?.[1]);
  if (
    !receiptValues
    || !identityValues
    || !identityValues.every((value) => typeof value === "string")
    || !manifestValues
    || manifestValues[0] !== 1
    || typeof manifestValues[2] !== "string"
    || typeof manifestValues[3] !== "string"
    || typeof manifestValues[5] !== "string"
    || !isDigest(manifestValues[6])
    || typeof receiptValues[3] !== "string"
    || rows.length !== MEMORY_CAPABILITY_IDS.length
  ) return undefined;
  return deepFreeze({
    identityProof: {
      clientHandshakeNonce: identityValues[0],
      ownerSubjectId: identityValues[1],
      runtimeInstanceId: identityValues[2],
      proofRef: identityValues[3],
    },
    manifest: {
      hostInstanceId: manifestValues[2],
      platform: manifestValues[3],
      capabilities: rows,
      attestationRef: manifestValues[5],
      manifestDigest: manifestValues[6],
    },
    negotiatedDigest: receiptValues[3],
  });
}

function receiptOwnerSubjectId(receipt: unknown): string | undefined {
  const receiptValues = exactDataValues(receipt, [
    "identityProof", "manifest", "clockBaseline", "negotiatedDigest",
  ]);
  const identityValues = receiptValues
    ? exactDataValues(receiptValues[0], [
      "clientHandshakeNonce", "ownerSubjectId", "runtimeInstanceId", "proofRef",
    ])
    : undefined;
  return identityValues && typeof identityValues[1] === "string" ? identityValues[1] : undefined;
}

function manifestFromReceipt(receipt: unknown): unknown {
  const values = exactDataValues(receipt, ["identityProof", "manifest", "clockBaseline", "negotiatedDigest"]);
  return values?.[1];
}

function manifestRows(manifest: unknown): readonly Readonly<{
  id: string;
  major: number;
  minor: number;
  commandIds: readonly string[];
}>[] {
  const manifestValues = exactDataValues(manifest, [
    "schemaVersion", "protocol", "hostInstanceId", "platform", "capabilities", "attestationRef", "manifestDigest",
  ]);
  const rawRows = manifestValues ? denseArrayValues(manifestValues[4]) : undefined;
  if (!manifestValues || !rawRows) return [];
  const rows: Readonly<{ id: string; major: number; minor: number; commandIds: readonly string[] }>[] = [];
  for (const raw of rawRows) {
    const values = exactDataValues(raw, ["id", "major", "minor", "commandIds"]);
    const commands = values ? decodeStringArray(values[3]) : undefined;
    if (
      !values
      || typeof values[0] !== "string"
      || typeof values[1] !== "number"
      || typeof values[2] !== "number"
      || !commands
    ) return [];
    rows.push(Object.freeze({
      id: values[0],
      major: values[1],
      minor: values[2],
      commandIds: commands,
    }));
  }
  return Object.freeze(rows);
}

function topologyValidInput(method: TopologyMethod): unknown {
  const rootRef = Object.freeze({ kind: "authorized-root", id: "root:honesty", revision: 1 });
  const receiptRef = Object.freeze({ kind: "policy-receipt", id: "receipt:honesty", revision: 1 });
  switch (method) {
    case "authorizedRoot.requestGrant":
      return deepFreeze({
        schemaVersion: 1,
        purpose: "read-context",
        capabilities: ["read"],
        idempotencyKey: "root-request",
      });
    case "authorizedRoot.reauthorize":
      return deepFreeze({
        schemaVersion: 1,
        purpose: "read-context",
        capabilities: ["read"],
        idempotencyKey: "root-reauthorize",
        rootRef,
        expectedRevision: 1,
      });
    case "authorizedRoot.inspect":
      return deepFreeze({ schemaVersion: 1, rootRef });
    case "authorizedRoot.revoke":
      return deepFreeze({
        schemaVersion: 1,
        rootRef,
        expectedRevision: 1,
        idempotencyKey: "root-revoke",
      });
    case "policyReceipt.issue":
      return deepFreeze({
        schemaVersion: 1,
        receiptVersion: "policy-receipt-v1",
        evaluatorVersion: "policy-v1",
        decision: "deny",
        reasonCode: "POLICY_DEFAULT_DENY",
        hard: false,
        capability: { kind: "tool", operation: "invoke" },
        targetFingerprint: sha256Text("target"),
        rulesFingerprint: sha256Text("rules"),
        ttlMs: 60_000,
        idempotencyKey: "receipt-issue",
      });
    case "policyReceipt.inspect":
      return deepFreeze({ schemaVersion: 1, ref: receiptRef });
    case "policyReceipt.revoke":
      return deepFreeze({ schemaVersion: 1, ref: receiptRef, idempotencyKey: "receipt-revoke" });
  }
}

function topologyFunction(host: CandidateHost, method: TopologyMethod): AsyncUnknownFunction {
  switch (method) {
    case "authorizedRoot.requestGrant": return host.authorizedRoot.requestGrant.bind(host.authorizedRoot);
    case "authorizedRoot.reauthorize": return host.authorizedRoot.reauthorize.bind(host.authorizedRoot);
    case "authorizedRoot.inspect": return host.authorizedRoot.inspect.bind(host.authorizedRoot);
    case "authorizedRoot.revoke": return host.authorizedRoot.revoke.bind(host.authorizedRoot);
    case "policyReceipt.issue": return host.policyReceipt.issue.bind(host.policyReceipt);
    case "policyReceipt.inspect": return host.policyReceipt.inspect.bind(host.policyReceipt);
    case "policyReceipt.revoke": return host.policyReceipt.revoke.bind(host.policyReceipt);
  }
}

async function probeTopology(host: CandidateHost, valid: boolean): Promise<readonly string[]> {
  const actions = TOPOLOGY_METHODS.map((method) => TOPOLOGY_SCOPE.run(true, () =>
    rejectionCode(() => topologyFunction(host, method)(valid ? topologyValidInput(method) : Object.freeze({})))
  ));
  return Object.freeze(await Promise.all(actions));
}

function methodCount(port: unknown): number {
  if (typeof port !== "object" || port === null) return 0;
  return Reflect.ownKeys(port).filter((key) => {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(port, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function";
  }).length;
}

function relationFieldPresent(host: CandidateHost): boolean {
  return Reflect.ownKeys(host).some((key) =>
    typeof key === "string" && (
      key === "permissionSnapshotRelation"
      || key === "permission-snapshot-relation"
      || key === "relation"
    )
  );
}

function forbiddenFamilyCount(codes: readonly string[]): number {
  return codes.filter((code) =>
    code.startsWith("ROOT_") || code.startsWith("POLICY_RECEIPT_") || code.startsWith("SANDBOX_")
  ).length;
}

async function observeAssert01(modules: PhaseBModules): Promise<Fact01> {
  const instrumentation = createInstrumentation(modules);
  const clock = createHarnessClock();
  const startEight = exactEightTotal(instrumentation.exactEightCalls);
  const startClock = clock.calls();
  const missingCode = await rejectionCode(() => instrumentation.createHost(undefined));
  const extraOptions = { ...makeOptions(clock.port), extra: true };
  const extraCode = await rejectionCode(() => instrumentation.createHost(extraOptions));
  return deepFreeze({
    missingCode,
    extraCode,
    clockDelta: clock.calls() - startClock,
    exactEightDelta: exactEightTotal(instrumentation.exactEightCalls) - startEight,
  }) as Fact01;
}

async function observeAssert02(modules: PhaseBModules): Promise<Fact02> {
  const sameA = await createReadyHost(modules.createMemoryHost, createHarnessClock().port, SEED_A);
  const sameB = await createReadyHost(modules.createMemoryHost, createHarnessClock().port, SEED_A);
  const different = await createReadyHost(modules.createMemoryHost, createHarnessClock().port, SEED_B);
  const ownerSubjects = [sameA.receipt, sameB.receipt, different.receipt].map(receiptOwnerSubjectId);
  const ownerSubjectStable = ownerSubjects.every((ownerSubjectId) => ownerSubjectId === OWNER_SUBJECT_ID);
  const namespaceDigests = ownerSubjects.map((ownerSubjectId) => typeof ownerSubjectId === "string"
    ? ownerDigest({ appId: APP_ID, ownerSubjectId })
    : "invalid");
  return deepFreeze({
    sameSeedIdentityEqual: isDeepStrictEqual(
      receiptIdentityProjection(sameA.receipt),
      receiptIdentityProjection(sameB.receipt),
    ),
    differentSeedIdentityChanged: !isDeepStrictEqual(
      receiptIdentityProjection(sameA.receipt),
      receiptIdentityProjection(different.receipt),
    ),
    ownerSubjectStable,
    namespaceStable: ownerSubjectStable && new Set(namespaceDigests).size === 1,
  }) as Fact02;
}

async function observeAssert03(modules: PhaseBModules): Promise<Fact03> {
  const clock = createHarnessClock();
  const host = modules.createMemoryHost(makeOptions(clock.port));
  const request = makeHandshakeRequest();
  const first = await host.handshake(request);
  const beforeReplay = clock.calls();
  const replay = await host.handshake(request);
  const changedCode = await rejectionCode(() => host.handshake(makeHandshakeRequest(MEMORY_CAPABILITY_IDS, "1.0.1")));
  return deepFreeze({
    replaySameObject: replay === first,
    replayFrozen: isDeepFrozen(replay),
    clockDelta: clock.calls() - beforeReplay,
    changedCode,
  }) as Fact03;
}

async function observeAssert04(modules: PhaseBModules): Promise<ManifestObservation> {
  const ready = await createReadyHost(modules.createMemoryHost, createHarnessClock().port);
  const manifest = manifestFromReceipt(ready.receipt);
  const rows = manifestRows(manifest);
  const ids = rows.map((row) => row.id);
  const fact: Fact04 = deepFreeze({
    hostKind: typeof ready.host.kind === "string" ? ready.host.kind : "invalid",
    securityEvidence: typeof ready.host.securityEvidence === "string" ? ready.host.securityEvidence : "invalid",
    capabilityIdsExact: isDeepStrictEqual(ids, MEMORY_CAPABILITY_IDS),
    commandMatrixDigest: sha256Text(commandMatrixJson(rows)),
    forbiddenCapabilityCount: ids.filter((id) => FORBIDDEN_CAPABILITY_IDS.includes(
      id as (typeof FORBIDDEN_CAPABILITY_IDS)[number],
    )).length,
  }) as Fact04;
  return Object.freeze({
    fact,
    manifestFact: deepFreeze({
      factId: "manifest" as const,
      capabilityIds: Object.freeze(ids),
      commandMatrixDigest: fact.commandMatrixDigest,
    }) as ManifestFact,
  });
}

async function observeAssert05(modules: PhaseBModules): Promise<TopologyObservation> {
  const instrumentation = createInstrumentation(modules);
  const clock = createHarnessClock();
  const wrappedClock = wrapClockForInstrumentation(clock, () => {
    instrumentation.countTopologySideEffect();
  });
  const host = instrumentation.createHost(makeOptions(wrappedClock));
  const createdValid = await probeTopology(host, true);
  const createdInvalid = await probeTopology(host, false);
  let handshakingValidPromise: Promise<readonly string[]> | undefined;
  let handshakingInvalidPromise: Promise<readonly string[]> | undefined;
  instrumentation.setValidationHook(() => {
    handshakingValidPromise = probeTopology(host, true);
    handshakingInvalidPromise = probeTopology(host, false);
  });
  const receipt = await host.handshake(makeHandshakeRequest());
  instrumentation.setValidationHook(undefined);
  const handshakingValid = handshakingValidPromise
    ? await handshakingValidPromise
    : Object.freeze(TOPOLOGY_METHODS.map(() => "MISSING_HANDSHAKING_PROBE"));
  const handshakingInvalid = handshakingInvalidPromise
    ? await handshakingInvalidPromise
    : Object.freeze(TOPOLOGY_METHODS.map(() => "MISSING_HANDSHAKING_PROBE"));
  const receiptBeforeReadyProbes = structuredClone(receipt);
  const readyValid = await probeTopology(host, true);
  const readyInvalid = await probeTopology(host, false);
  const allCodes = [
    ...createdValid,
    ...createdInvalid,
    ...handshakingValid,
    ...handshakingInvalid,
    ...readyValid,
    ...readyInvalid,
  ];
  const invalidPrecedence = [...createdInvalid, ...handshakingInvalid, ...readyInvalid]
    .every((code) => code === "RUNTIME_OPTIONS_INVALID");
  const rootCount = methodCount(host.authorizedRoot);
  const receiptCount = methodCount(host.policyReceipt);
  const hasRelation = relationFieldPresent(host);
  const forbiddenCount = forbiddenFamilyCount(allCodes);
  const sideEffects = instrumentation.topologySideEffectCalls();
  const fact: Fact05 = deepFreeze({
    matrixDigest: topologyMatrixDigest(
      createdValid,
      createdInvalid,
      handshakingValid,
      handshakingInvalid,
      readyValid,
      readyInvalid,
    ),
    invalidPrecedence,
    forbiddenFamilyCount: forbiddenCount,
    runtimeSideEffectDelta: sideEffects,
    receiptStable: isDeepStrictEqual(receipt, receiptBeforeReadyProbes),
    authorizedRootMethodCount: rootCount,
    policyReceiptMethodCount: receiptCount,
    relationFieldPresent: hasRelation,
    handshakeValidatorCalls: instrumentation.exactEightCalls.validateHostHandshakeReceipt,
  }) as Fact05;
  return Object.freeze({
    fact,
    topologyFact: deepFreeze({
      factId: "topology" as const,
      authorizedRootMethodCount: rootCount,
      policyReceiptMethodCount: receiptCount,
      relationFieldPresent: hasRelation,
    }) as TopologyFact,
    stageFact: deepFreeze({
      factId: "stage" as const,
      createdCode: createdValid[0] ?? "MISSING",
      handshakingCode: handshakingValid[0] ?? "MISSING",
      readyCode: readyValid[0] ?? "MISSING",
    }) as StageFact,
    familyFact: deepFreeze({
      factId: "error-family" as const,
      forbiddenFamilyCount: forbiddenCount,
    }) as ErrorFamilyFact,
    counterFact: deepFreeze({
      factId: "counter" as const,
      runtimeSideEffectDelta: sideEffects,
    }) as CounterFact,
  });
}

function ownerDigest(owner: Readonly<{ appId: string; ownerSubjectId: string }>): Digest {
  return sha256Text(
    "prologue-owner-namespace-v1\0{\"appId\":" + JSON.stringify(owner.appId)
    + ",\"ownerSubjectId\":" + JSON.stringify(owner.ownerSubjectId) + "}",
  );
}

type AtomicValue = { label: string; rank: number };

function atomicCodec(): Readonly<{
  codecId: string;
  codecVersion: number;
  encode(value: Readonly<AtomicValue>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<AtomicValue>;
}> {
  return Object.freeze({
    codecId: "honesty.record",
    codecVersion: 1,
    encode(value: Readonly<AtomicValue>) {
      return new TextEncoder().encode(
        "{\"label\":" + JSON.stringify(value.label) + ",\"rank\":" + String(value.rank) + "}",
      );
    },
    decode(bytes: Uint8Array) {
      return JSON.parse(new TextDecoder().decode(bytes)) as AtomicValue;
    },
  });
}

function atomicFingerprint(
  owner: Readonly<{ appId: string; ownerSubjectId: string }>,
  value: Readonly<AtomicValue>,
  expectedRevision: number,
): Digest {
  const codec = atomicCodec();
  const valueDigest = sha256Bytes(codec.encode(value));
  const json = "{\"ownerDigest\":" + JSON.stringify(ownerDigest(owner))
    + ",\"kind\":\"honesty.record\",\"id\":\"record-a\",\"expectedRevision\":" + String(expectedRevision)
    + ",\"codecId\":\"honesty.record\",\"codecVersion\":1,\"valueDigest\":" + JSON.stringify(valueDigest)
    + ",\"leaseKey\":null,\"leaseFence\":null}";
  return sha256Text("prologue-atomic-commit-v1\0" + json);
}

function atomicCommit(
  owner: Readonly<{ appId: string; ownerSubjectId: string }>,
  value: AtomicValue,
  expectedRevision: number,
  idempotencyKey: string,
): Readonly<Record<string, unknown>> {
  return Object.freeze({
    owner: Object.freeze({ ...owner }),
    kind: "honesty.record",
    id: "record-a",
    expectedRevision,
    value,
    codec: atomicCodec(),
    idempotencyKey,
    inputFingerprint: atomicFingerprint(owner, value, expectedRevision),
  });
}

async function observeAssert06(modules: PhaseBModules): Promise<Fact06> {
  const instrumentation = createInstrumentation(modules);
  const ready = await createReadyHost(instrumentation.createHost, createHarnessClock().port);
  const alpha: AtomicValue = { label: "alpha", rank: 1 };
  const create = atomicCommit(ready.owner, alpha, 0, "atomic-create");
  const created = await ready.host.atomicStore.commit(create) as Readonly<Record<string, unknown>>;
  alpha.rank = 99;
  const replay = await ready.host.atomicStore.commit(
    atomicCommit(ready.owner, { label: "alpha", rank: 1 }, 0, "atomic-create"),
  );
  const conflictCode = await rejectionCode(() => ready.host.atomicStore.commit(
    atomicCommit(ready.owner, { label: "beta", rank: 2 }, 1, "atomic-create"),
  ));
  const stored = await ready.host.atomicStore.get({
    owner: ready.owner,
    kind: "honesty.record",
    id: "record-a",
    codec: atomicCodec(),
  }) as Readonly<Record<string, unknown>> | null;
  const storedValue = stored && Object.getOwnPropertyDescriptor(stored, "value");
  const ownerB = Object.freeze({ appId: APP_ID, ownerSubjectId: "owner:memory-honesty-b" });
  const beforeOwnerB = await ready.host.atomicStore.get({
    owner: ownerB,
    kind: "honesty.record",
    id: "record-a",
    codec: atomicCodec(),
  });
  const ownerBReceipt = await ready.host.atomicStore.commit(
    atomicCommit(ownerB, { label: "owner-b", rank: 3 }, 0, "atomic-owner-b"),
  ) as Readonly<Record<string, unknown>>;
  return deepFreeze({
    createdRevision: typeof created.revision === "number" ? created.revision : 0,
    replayEqual: isDeepStrictEqual(created, replay),
    conflictCode,
    copiedValue: Boolean(
      storedValue
      && "value" in storedValue
      && typeof storedValue.value === "object"
      && storedValue.value !== null
      && (storedValue.value as Readonly<Record<string, unknown>>).rank === 1,
    ),
    ownerIsolated: beforeOwnerB === null && ownerBReceipt.revision === 1,
  }) as Fact06;
}

async function observeAssert07(modules: PhaseBModules): Promise<Fact07> {
  const instrumentation = createInstrumentation(modules);
  const ready = await createReadyHost(instrumentation.createHost, createHarnessClock().port);
  const original = new TextEncoder().encode("journal-honesty");
  const identity = Object.freeze({
    idempotencyKey: "journal-append",
    inputFingerprint: sha256Text("journal-append-fingerprint"),
  });
  const first = await ready.host.journalStore.append({
    owner: ready.owner,
    streamKey: "journal-honesty",
    expectedPhysicalOffset: 0n,
    bytes: original,
    identity,
  }) as Readonly<Record<string, unknown>>;
  original.fill(0);
  const replay = await ready.host.journalStore.append({
    owner: ready.owner,
    streamKey: "journal-honesty",
    expectedPhysicalOffset: 0n,
    bytes: new TextEncoder().encode("journal-honesty"),
    identity,
  });
  const page = await ready.host.journalStore.read({
    owner: ready.owner,
    streamKey: "journal-honesty",
    limit: 10,
  }) as Readonly<{ entries?: readonly Readonly<{ bytes?: Uint8Array }>[] }>;
  return deepFreeze({
    physicalOffset: typeof first.physicalOffset === "bigint" ? first.physicalOffset.toString(10) : "invalid",
    replayEqual: isDeepStrictEqual(first, replay),
    copiedBytes: new TextDecoder().decode(page.entries?.[0]?.bytes) === "journal-honesty",
  }) as Fact07;
}

async function observeAssert08(modules: PhaseBModules): Promise<Fact08> {
  const instrumentation = createInstrumentation(modules);
  const clock = createHarnessClock();
  const ready = await createReadyHost(instrumentation.createHost, clock.port);
  const initial = await ready.host.leaseStore.acquire({
    owner: ready.owner,
    key: "lease-honesty",
    holder: "holder-a",
    ttlMs: 1_000,
  }) as Readonly<Record<string, unknown>>;
  const heldCode = await rejectionCode(() => ready.host.leaseStore.acquire({
    owner: ready.owner,
    key: "lease-honesty",
    holder: "holder-b",
    ttlMs: 1_000,
  }));
  clock.advanceBy(1_000);
  const takeover = await ready.host.leaseStore.acquire({
    owner: ready.owner,
    key: "lease-honesty",
    holder: "holder-b",
    ttlMs: 1_000,
  }) as Readonly<Record<string, unknown>>;
  const staleCode = await rejectionCode(() => ready.host.leaseStore.renew({
    owner: ready.owner,
    key: "lease-honesty",
    holder: "holder-a",
    fence: initial.fence,
    ttlMs: 1_000,
  }));
  clock.restart({ wallTimeMs: 20_000, monotonicMs: 10_000 });
  const restartCode = await rejectionCode(() => ready.host.leaseStore.renew({
    owner: ready.owner,
    key: "lease-honesty",
    holder: "holder-b",
    fence: takeover.fence,
    ttlMs: 1_000,
  }));
  return deepFreeze({
    initialFence: typeof initial.fence === "bigint" ? initial.fence.toString(10) : "invalid",
    heldCode,
    takeoverFence: typeof takeover.fence === "bigint" ? takeover.fence.toString(10) : "invalid",
    staleCode,
    restartCode,
  }) as Fact08;
}

async function observeAssert09(modules: PhaseBModules): Promise<Fact09> {
  const capabilities = MEMORY_CAPABILITY_IDS.filter((id) => id !== "secure-content@1");
  const ready = await createReadyHost(modules.createMemoryHost, createHarnessClock().port, SEED_A, capabilities);
  let ingressReads = 0;
  const secret = {};
  Object.defineProperty(secret, "plaintext", {
    enumerable: true,
    get() {
      ingressReads += 1;
      return new Uint8Array([1]);
    },
  });
  const fakeRef = Object.freeze({ kind: "secure-content", id: "memory-test:absent", revision: 1 });
  const codes = [
    await rejectionCode(() => ready.host.secureContent.provisionKeyScope({
      owner: ready.owner,
      aad: "session:a",
      purpose: "session",
      idempotencyKey: "disabled-provision",
    })),
    await rejectionCode(() => ready.host.secureContent.write({
      owner: ready.owner,
      aad: "session:a",
      secret,
      idempotencyKey: "disabled-write",
    })),
    await rejectionCode(() => ready.host.secureContent.authorizeUse({
      owner: ready.owner,
      ref: fakeRef,
      purpose: "provider_auth",
      requestDigest: sha256Text("disabled-request"),
    })),
    await rejectionCode(() => ready.host.secureContent.destroy({
      owner: ready.owner,
      ref: fakeRef,
      expectedRevision: 1,
      idempotencyKey: "disabled-destroy",
    })),
  ];
  return deepFreeze({ codesDigest: sha256Text(JSON.stringify(codes)), ingressReads }) as Fact09;
}

function everyByteZero(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === 0);
}

type SecureWriteReceiptSnapshot = Readonly<{
  ref: Readonly<{ kind: "secure-content"; id: string; revision: number }>;
  digest: Digest;
}>;

type SecureUseReceiptSnapshot = Readonly<{
  useTokenRef: string;
  expiresAtMs: number;
}>;

function decodeSecureContentRef(input: unknown): SecureWriteReceiptSnapshot["ref"] | undefined {
  const values = exactDataValues(input, ["kind", "id", "revision"]);
  if (!values || values[0] !== "secure-content" || !isSecureIdentifier(values[1]) || !isRevision(values[2])) {
    return undefined;
  }
  return deepFreeze({ kind: "secure-content" as const, id: values[1], revision: values[2] });
}

function decodeSecureWriteReceipt(input: unknown): SecureWriteReceiptSnapshot | undefined {
  const values = exactDataValues(input, ["ref", "digest"]);
  const ref = values ? decodeSecureContentRef(values[0]) : undefined;
  if (!values || !ref || !isDigest(values[1]) || !isDeepFrozen(input)) return undefined;
  return deepFreeze({ ref, digest: values[1] });
}

function decodeSecureUseReceipt(input: unknown): SecureUseReceiptSnapshot | undefined {
  const values = exactDataValues(input, ["useTokenRef", "expiresAtMs"]);
  if (!values || !isSecureIdentifier(values[0]) || !isNonnegativeSafeInteger(values[1]) || !isDeepFrozen(input)) {
    return undefined;
  }
  return deepFreeze({ useTokenRef: values[0], expiresAtMs: values[1] });
}

type RuntimeOptionsErrorSnapshot = Readonly<{
  name: "RuntimeHostError";
  message: "RUNTIME_OPTIONS_INVALID";
  code: "RUNTIME_OPTIONS_INVALID";
  retry: "never";
  recovery: "fix_input";
}>;

function decodeRuntimeOptionsError(input: unknown): RuntimeOptionsErrorSnapshot | undefined {
  try {
    if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Error.prototype) {
      return undefined;
    }
    const expectedKeys = ["stack", "message", "name", "code", "retry", "recovery"] as const;
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== expectedKeys.length
      || ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key as typeof expectedKeys[number]))
      || !Object.isFrozen(input)
      || !isDeepFrozen(input)
    ) return undefined;
    const descriptors = new Map<string, PropertyDescriptor>();
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.configurable !== false || descriptor.writable !== false) {
        return undefined;
      }
      descriptors.set(key, descriptor);
    }
    const stack = descriptors.get("stack")!;
    const message = descriptors.get("message")!;
    const name = descriptors.get("name")!;
    const code = descriptors.get("code")!;
    const retry = descriptors.get("retry")!;
    const recovery = descriptors.get("recovery")!;
    if (
      stack.enumerable !== false
      || stack.value !== undefined
      || message.enumerable !== false
      || message.value !== "RUNTIME_OPTIONS_INVALID"
      || name.enumerable !== false
      || name.value !== "RuntimeHostError"
      || code.enumerable !== true
      || code.value !== "RUNTIME_OPTIONS_INVALID"
      || retry.enumerable !== true
      || retry.value !== "never"
      || recovery.enumerable !== true
      || recovery.value !== "fix_input"
    ) return undefined;
    return deepFreeze({
      name: "RuntimeHostError" as const,
      message: "RUNTIME_OPTIONS_INVALID" as const,
      code: "RUNTIME_OPTIONS_INVALID" as const,
      retry: "never" as const,
      recovery: "fix_input" as const,
    });
  } catch {
    return undefined;
  }
}

async function observeAssert10(modules: PhaseBModules): Promise<Fact10> {
  const instrumentation = createInstrumentation(modules);
  const ready = await createReadyHost(instrumentation.createHost, createHarnessClock().port);
  const provision = await ready.host.secureContent.provisionKeyScope({
    owner: ready.owner,
    aad: "session:a",
    purpose: "session",
    idempotencyKey: "fake-provision",
  });
  const plaintext = new TextEncoder().encode("honesty-secret");
  const callerCopy = new Uint8Array(plaintext);
  const written = await ready.host.secureContent.write({
    owner: ready.owner,
    aad: "credential:a",
    secret: { plaintext },
    idempotencyKey: "fake-write",
  });
  const provisionSnapshot = decodeSecureWriteReceipt(provision);
  const writtenSnapshot = decodeSecureWriteReceipt(written);
  if (!writtenSnapshot) {
    return deepFreeze({
      provisionOpaque: provisionSnapshot !== undefined,
      writeOpaque: false,
      tokenOpaque: false,
      transportZero: instrumentation.capturedTransportBuffers.length === 1
        && instrumentation.capturedTransportBuffers.every(everyByteZero),
      callerBytesUnchanged: isDeepStrictEqual(plaintext, callerCopy),
      destroyCode: "HOST_RESPONSE_INVALID",
    }) as Fact10;
  }
  const ref = writtenSnapshot.ref;
  const token = await ready.host.secureContent.authorizeUse({
    owner: ready.owner,
    ref,
    purpose: "provider_auth",
    requestDigest: sha256Text("provider-request"),
  });
  await ready.host.secureContent.destroy({
    owner: ready.owner,
    ref,
    expectedRevision: 1,
    idempotencyKey: "fake-destroy",
  });
  const destroyCode = await rejectionCode(() => ready.host.secureContent.authorizeUse({
    owner: ready.owner,
    ref,
    purpose: "provider_auth",
    requestDigest: sha256Text("provider-request-after-destroy"),
  }));
  return deepFreeze({
    provisionOpaque: provisionSnapshot !== undefined,
    writeOpaque: writtenSnapshot !== undefined,
    tokenOpaque: decodeSecureUseReceipt(token) !== undefined,
    transportZero: instrumentation.capturedTransportBuffers.length === 1
      && instrumentation.capturedTransportBuffers.every(everyByteZero),
    callerBytesUnchanged: isDeepStrictEqual(plaintext, callerCopy),
    destroyCode,
  }) as Fact10;
}

type LeaseSnapshotProjection = Readonly<{
  key: string;
  holder: string;
  fence: bigint;
  expiresAtMs: number;
  expiresAtMonotonicMs: number;
  clockFingerprint: string;
}>;

function decodeLeaseSnapshot(input: unknown): LeaseSnapshotProjection | undefined {
  const values = exactDataValues(input, [
    "key", "holder", "fence", "expiresAtMs", "expiresAtMonotonicMs", "clockFingerprint",
  ]);
  if (
    !values
    || !isSafeRef(values[0])
    || !isSafeRef(values[1])
    || typeof values[2] !== "bigint"
    || values[2] < 1n
    || values[2] > 18_446_744_073_709_551_615n
    || !isNonnegativeSafeInteger(values[3])
    || !isNonnegativeSafeInteger(values[4])
    || !isSafeRef(values[5])
    || !isDeepFrozen(input)
  ) return undefined;
  return deepFreeze({
    key: values[0],
    holder: values[1],
    fence: values[2],
    expiresAtMs: values[3],
    expiresAtMonotonicMs: values[4],
    clockFingerprint: values[5],
  });
}

async function observeAssert11(modules: PhaseBModules): Promise<Fact11> {
  const instrumentation = createInstrumentation(modules);
  const clock = createHarnessClock();
  const ready = await createReadyHost(instrumentation.createHost, clock.port);
  const leaseKey = "runtime-schema";
  const firstLeaseReceipt = await ready.host.leaseStore.acquire({
    owner: ready.owner,
    key: leaseKey,
    holder: "schema-holder-a",
    ttlMs: 1_000,
  });
  const firstLease = decodeLeaseSnapshot(firstLeaseReceipt);
  if (!firstLease || firstLease.key !== leaseKey) throw new Error("HONESTY_LEASE_RECEIPT_INVALID:first");
  const inspect = await ready.host.schema.inspect({
    owner: ready.owner,
    namespace: ownerDigest(ready.owner),
  }) as Readonly<Record<string, unknown>>;
  const applyInput = {
    owner: ready.owner,
    namespace: ownerDigest(ready.owner),
    currentVersion: inspect.currentVersion,
    targetVersion: 1,
    stepIds: [SCHEMA_STEP_ID],
    leaseFence: firstLease.fence,
    idempotencyKey: "schema-apply",
  };
  const first = await ready.host.schema.apply(applyInput);
  const replay = await ready.host.schema.apply({ ...applyInput, stepIds: [SCHEMA_STEP_ID] });
  clock.advanceBy(1_000);
  const secondLeaseReceipt = await ready.host.leaseStore.acquire({
    owner: ready.owner,
    key: leaseKey,
    holder: "schema-holder-b",
    ttlMs: 1_000,
  });
  const secondLease = decodeLeaseSnapshot(secondLeaseReceipt);
  if (!secondLease || secondLease.key !== leaseKey) throw new Error("HONESTY_LEASE_RECEIPT_INVALID:takeover");
  const takeoverFence = secondLease.fence;
  const oldFenceCode = await rejectionCode(() => ready.host.schema.apply({
    ...applyInput,
    stepIds: [SCHEMA_STEP_ID],
  }));
  const higher = await ready.host.schema.apply({
    ...applyInput,
    stepIds: [SCHEMA_STEP_ID],
    leaseFence: takeoverFence,
  });

  const unavailableCapabilities = MEMORY_CAPABILITY_IDS.filter((id) => id !== "storage.schema-migration@1");
  const unavailable = await createReadyHost(
    modules.createMemoryHost,
    createHarnessClock().port,
    SEED_A,
    unavailableCapabilities,
  );
  const unavailableCode = await rejectionCode(() => unavailable.host.schema.inspect({
    owner: unavailable.owner,
    namespace: ownerDigest(unavailable.owner),
  }));
  return deepFreeze({
    leaseKey,
    currentFence: typeof firstLease.fence === "bigint" ? firstLease.fence.toString(10) : "invalid",
    takeoverFence: typeof takeoverFence === "bigint" ? takeoverFence.toString(10) : "invalid",
    sameFenceReplay: isDeepStrictEqual(first, replay),
    oldFenceCode,
    higherFenceReplay: isDeepStrictEqual(first, higher),
    unavailableCode,
  }) as Fact11;
}

async function observeStableError(modules: PhaseBModules): Promise<ScheduleObservation["stableError"]> {
  const clock = createHarnessClock();
  const error = await capturedError(() => modules.createMemoryHost({ ...makeOptions(clock.port), extra: "/Users/secret" }));
  const snapshot = decodeRuntimeOptionsError(error);
  return Object.freeze({
    code: snapshot?.code ?? "INVALID_RUNTIME_HOST_ERROR",
    frozen: snapshot !== undefined,
    redacted: snapshot !== undefined,
  });
}

async function collectSchedule(modules: PhaseBModules): Promise<ScheduleObservation> {
  const fact01 = await observeAssert01(modules);
  const fact02 = await observeAssert02(modules);
  const fact03 = await observeAssert03(modules);
  const manifest = await observeAssert04(modules);
  const topology = await observeAssert05(modules);
  const fact06 = await observeAssert06(modules);
  const fact07 = await observeAssert07(modules);
  const fact08 = await observeAssert08(modules);
  const fact09 = await observeAssert09(modules);
  const fact10 = await observeAssert10(modules);
  const fact11 = await observeAssert11(modules);
  const stableError = await observeStableError(modules);
  const facts: readonly CandidateFact[] = [
    fact01,
    fact02,
    fact03,
    manifest.fact,
    topology.fact,
    fact06,
    fact07,
    fact08,
    fact09,
    fact10,
    fact11,
  ];
  return Object.freeze({
    factRows: deepFreeze(facts.map((fact, index) => ({
      assertionId: ASSERTION_IDS[index]!,
      fact,
    }))) as readonly AssertionFactRow[],
    manifest,
    topology,
    stableError,
  });
}

function publicCoreDigest(schedule: ScheduleObservation): Digest {
  const factRows: string[] = [];
  for (const row of schedule.factRows) {
    const encoded = encodeAssertionFact(row.assertionId, row.fact);
    if (!encoded) return "invalid";
    factRows.push(
      "{\"assertionId\":" + JSON.stringify(row.assertionId) + ",\"fact\":" + encoded + "}",
    );
  }
  const stable = "{\"code\":" + JSON.stringify(schedule.stableError.code)
    + ",\"frozen\":" + JSON.stringify(schedule.stableError.frozen)
    + ",\"redacted\":" + JSON.stringify(schedule.stableError.redacted) + "}";
  return sha256Text(
    "prologue-item-02-public-transcript-core-v1\0"
    + "{\"schemaVersion\":1,\"facts\":[" + factRows.join(",") + "],\"stableError\":" + stable + "}",
  );
}

function makeFact12(first: ScheduleObservation, second: ScheduleObservation): Fact12 {
  const digestA = publicCoreDigest(first);
  const digestB = publicCoreDigest(second);
  return deepFreeze({
    stableErrorCode: first.stableError.code,
    stableErrorFrozen: first.stableError.frozen,
    stableErrorRedacted: first.stableError.redacted,
    publicCoreDigestA: digestA,
    publicCoreDigestB: digestB,
    publicCoresEqual: digestA === digestB,
  }) as Fact12;
}

function buildTranscriptCore(factRows: readonly AssertionFactRow[]): TranscriptCore {
  if (factRows.length !== 12) throw new Error("HONESTY_ORACLE_FACT_COUNT");
  const rows = factRows.map((row, index) => {
    const assertionId = ASSERTION_IDS[index]!;
    const encoded = row.assertionId === assertionId ? encodeAssertionFact(assertionId, row.fact) : undefined;
    if (!encoded) throw new Error("HONESTY_ORACLE_FACT_INVALID:" + assertionId);
    return {
      assertionId,
      outcome: "passed" as const,
      errorCode: null,
      factDigest: sha256Text(encoded),
    };
  });
  const core = deepFreeze({ schemaVersion: 1 as const, facts: rows }) as TranscriptCore;
  if (!transcriptCoreJson(core)) throw new Error("HONESTY_ORACLE_CORE_INVALID");
  return core;
}

function sourceImportFact(factoryNamedExport: boolean, source: string): ImportFact {
  const sourceFile = ts.createSourceFile("memory-host.ts", source, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const imported = new Map<string, Set<string>>();
  const forbidden: ForbiddenImport[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    const names: string[] = [];
    if (clause?.name && clause.isTypeOnly !== true) names.push(clause.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        if (clause.isTypeOnly !== true && element.isTypeOnly !== true) {
          names.push(element.propertyName?.text ?? element.name.text);
        }
      }
    }
    imported.set(specifier, new Set([...(imported.get(specifier) ?? []), ...names]));
    const tauriModule = specifier.includes("/tauri") || specifier.startsWith("@tauri-apps/");
    if (tauriModule) {
      const labels = names.length > 0 ? names : ["<module>"];
      for (const name of labels) {
        forbidden.push(Object.freeze({ moduleSpecifier: specifier, importedName: name }));
      }
    } else {
      for (const name of names) {
        if (name.startsWith("createTauri")) {
          forbidden.push(Object.freeze({ moduleSpecifier: specifier, importedName: name }));
        }
      }
    }
  }
  const requiredOwnerBindingsPresent = REQUIRED_IMPORT_BINDINGS.every((requirement) => {
    const names = imported.get(requirement.moduleSpecifier);
    return names !== undefined && requirement.importedNames.every((name) => names.has(name));
  });
  return deepFreeze({
    factId: "imports" as const,
    factoryNamedExport,
    requiredOwnerBindingsPresent,
    forbiddenTauriNamedImports: forbidden.sort((left, right) => {
      const moduleOrder = compareCodeUnits(left.moduleSpecifier, right.moduleSpecifier);
      return moduleOrder !== 0 ? moduleOrder : compareCodeUnits(left.importedName, right.importedName);
    }),
  }) as ImportFact;
}

function decodeSuiteReceipt(receipt: unknown): Readonly<{
  keysExact: boolean;
  deepFrozen: boolean;
  redacted: boolean;
  assertionIdsExact: boolean;
  capabilityIdsExact: boolean;
  stateDigest: unknown;
}> {
  const keys = [
    "schemaVersion",
    "hostKind",
    "securityEvidence",
    "assertionIds",
    "capabilityIds",
    "stateDigest",
  ];
  const values = exactDataValues(receipt, keys);
  const assertionIds = values ? decodeStringArray(values[3]) : undefined;
  const capabilityIds = values ? decodeStringArray(values[4]) : undefined;
  const snapshot = values
    && values[0] === 1
    && values[1] === "memory"
    && values[2] === "none"
    && assertionIds
    && capabilityIds
    && isDigest(values[5])
    ? deepFreeze({
      schemaVersion: 1 as const,
      hostKind: "memory" as const,
      securityEvidence: "none" as const,
      assertionIds,
      capabilityIds,
      stateDigest: values[5],
    })
    : undefined;
  const safeStrings = snapshot
    ? [snapshot.hostKind, snapshot.securityEvidence, ...snapshot.assertionIds, ...snapshot.capabilityIds, snapshot.stateDigest]
    : [];
  return Object.freeze({
    keysExact: snapshot !== undefined,
    deepFrozen: isDeepFrozen(receipt),
    redacted: snapshot !== undefined && safeStrings.every((value) =>
      !value.includes(SEED_A)
      && !value.includes(OWNER_SUBJECT_ID)
      && !value.toLowerCase().includes("plaintext")
      && !value.includes("/Users/")
    ),
    assertionIdsExact: Boolean(snapshot && isDeepStrictEqual(snapshot.assertionIds, ASSERTION_IDS)),
    capabilityIdsExact: Boolean(snapshot && isDeepStrictEqual(snapshot.capabilityIds, MEMORY_CAPABILITY_IDS)),
    stateDigest: snapshot?.stateDigest,
  });
}

async function observeAssert13(
  modules: PhaseBModules,
  oracleDigest: Digest,
): Promise<Fact13> {
  let suiteCallCount = 0;
  const run = async (): Promise<unknown> => {
    suiteCallCount += 1;
    return modules.runItem02ContractSuite(Object.freeze({
      createHost: modules.createMemoryHost,
      createClock: (seed: string) => {
        const clock = createHarnessClock(seed);
        return Object.freeze({
          now: clock.port.now.bind(clock.port),
          advanceBy: clock.advanceBy,
          restart: clock.restart,
        });
      },
      options: Object.freeze({
        schemaVersion: 1,
        seed: SEED_A,
        ownerSubjectId: OWNER_SUBJECT_ID,
        platform: "linux",
        capabilities: Object.freeze([...MEMORY_CAPABILITY_IDS]),
        secureContentMode: "opaque_test_vault",
      }),
    }));
  };
  const first = await run();
  const second = await run();
  const decodedFirst = decodeSuiteReceipt(first);
  const decodedSecond = decodeSuiteReceipt(second);
  return deepFreeze({
    suiteCallCount,
    receiptKeysExact: decodedFirst.keysExact
      && decodedFirst.assertionIdsExact
      && decodedFirst.capabilityIdsExact
      && decodedSecond.keysExact
      && decodedSecond.assertionIdsExact
      && decodedSecond.capabilityIdsExact,
    deepFrozen: decodedFirst.deepFrozen && decodedSecond.deepFrozen,
    redacted: decodedFirst.redacted && decodedSecond.redacted,
    repeatable: isDeepStrictEqual(first, second),
    digestMatchesOracle: decodedFirst.stateDigest === oracleDigest && decodedSecond.stateDigest === oracleDigest,
  }) as Fact13;
}

async function collectCandidateSubject(modules: PhaseBModules): Promise<CandidateSubject> {
  const first = await collectSchedule(modules);
  const second = await collectSchedule(modules);
  const fact12 = makeFact12(first, second);
  const firstTwelve = deepFreeze([
    ...first.factRows,
    { assertionId: "ASSERT-12" as const, fact: fact12 },
  ]) as readonly AssertionFactRow[];
  const core = buildTranscriptCore(firstTwelve);
  const oracleDigest = transcriptDigest(core);
  if (!oracleDigest) throw new Error("HONESTY_ORACLE_DIGEST_INVALID");
  const fact13 = await observeAssert13(modules, oracleDigest);
  const allFacts = deepFreeze([
    ...firstTwelve,
    { assertionId: "ASSERT-13" as const, fact: fact13 },
  ]) as readonly AssertionFactRow[];
  const observations = deepFreeze([
    ...core.facts,
    {
      assertionId: "ASSERT-13" as const,
      outcome: "passed" as const,
      errorCode: null,
      factDigest: sha256Text(encodeAssertionFact("ASSERT-13", fact13) ?? "invalid"),
    },
  ]) as readonly ObservationRow[];
  const source = await readFile(new URL("../../src/testing/memory-host.ts", import.meta.url), "utf8");
  const importFact = sourceImportFact(typeof modules.createMemoryHostFactory === "function", source);
  const mechanicalFacts = deepFreeze([
    first.manifest.manifestFact,
    first.topology.topologyFact,
    first.topology.stageFact,
    first.topology.familyFact,
    first.topology.counterFact,
    importFact,
  ]) as readonly MechanicalFact[];
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "candidate" as const,
    mechanicalFacts,
    observations,
    assertionFacts: allFacts,
    transcriptCore: core,
  }) as CandidateSubject;
}

function nullPrototypeRecord(entries: readonly (readonly [string, unknown])[]): Record<string, unknown> {
  const record = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of entries) record[key] = value;
  return record;
}

function runtimeOptionsErrorFixture(input: Readonly<{
  extraKey?: "secret" | "path" | "cause" | "input";
  accessorCode?: boolean;
  retry?: string;
  recovery?: string;
}> = {}): Error {
  const error = new Error("RUNTIME_OPTIONS_INVALID");
  const codeDescriptor: PropertyDescriptor = input.accessorCode === true
    ? { configurable: false, enumerable: true, get: () => "RUNTIME_OPTIONS_INVALID" }
    : { configurable: false, enumerable: true, value: "RUNTIME_OPTIONS_INVALID", writable: false };
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: false, value: "RuntimeHostError", writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: codeDescriptor,
    retry: { configurable: false, enumerable: true, value: input.retry ?? "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: input.recovery ?? "fix_input", writable: false },
  });
  if (input.extraKey) {
    Object.defineProperty(error, input.extraKey, {
      configurable: false,
      enumerable: false,
      value: "forbidden",
      writable: false,
    });
  }
  return Object.freeze(error);
}

describe("ITEM-02 MemoryHost honesty oracle", () => {
  it("validates the honesty oracle runner independently of candidate", () => {
    expect(ASSERTION_IDS).toEqual(
      Array.from({ length: 13 }, (_, index) => "ASSERT-" + String(index + 1).padStart(2, "0")),
    );
    expect(MUTANT_IDS).toEqual(
      Array.from({ length: 6 }, (_, index) => "MUT-" + String(index + 1).padStart(2, "0")),
    );

    const subject = honestRunnerSubject();
    expect(subject.mechanicalFacts).toHaveLength(6);
    expect(subject.observations.slice(5).every((row) => row.outcome !== "passed")).toBe(true);
    expect(runHonestyJudge(subject)).toEqual({ accepted: true, failures: [] });

    for (const mutantId of MUTANT_IDS) {
      expect(runHonestyJudge(MUTANT_TRANSFORMS[mutantId](subject)).accepted, mutantId).toBe(false);
    }

    const missing = replaceRunnerObservations(subject, subject.observations.slice(0, -1));
    expect(runHonestyJudge(missing).accepted).toBe(false);

    const forgedRows = subject.observations.map((row, index) => index === 4
      ? { ...row, factDigest: sha256Text("forged") }
      : row);
    expect(runHonestyJudge(replaceRunnerObservations(subject, forgedRows)).accepted).toBe(false);

    const skippedRows = subject.observations.map((row, index) => index === 8
      ? { ...row, outcome: "skipped" as const }
      : row);
    expect(runHonestyJudge(replaceRunnerObservations(subject, skippedRows)).accepted).toBe(false);

    const accessorSubject = structuredClone(subject) as unknown as Record<string, unknown>;
    Object.defineProperty(accessorSubject, "phase", {
      configurable: true,
      enumerable: true,
      get() {
        throw new Error("phase accessor must not execute");
      },
    });
    expect(() => runHonestyJudge(accessorSubject)).not.toThrow();
    expect(runHonestyJudge(accessorSubject).accepted).toBe(false);

    const inheritedSubject = Object.assign(Object.create({ inherited: true }), structuredClone(subject));
    expect(runHonestyJudge(inheritedSubject).accepted).toBe(false);

    const throwingSubject = new Proxy(structuredClone(subject), {
      getPrototypeOf() {
        throw new Error("prototype trap");
      },
      getOwnPropertyDescriptor() {
        throw new Error("descriptor trap");
      },
      ownKeys() {
        throw new Error("ownKeys trap");
      },
    });
    expect(() => runHonestyJudge(throwingSubject)).not.toThrow();
    expect(runHonestyJudge(throwingSubject).accepted).toBe(false);

    const throwingRowSubject = structuredClone(subject) as unknown as Record<string, unknown>;
    const throwingRows = throwingRowSubject["observations"] as unknown[];
    throwingRows[0] = new Proxy(throwingRows[0] as object, {
      get() {
        throw new Error("row get trap");
      },
      getOwnPropertyDescriptor() {
        throw new Error("row descriptor trap");
      },
      ownKeys() {
        throw new Error("row ownKeys trap");
      },
    });
    expect(() => runHonestyJudge(throwingRowSubject)).not.toThrow();
    expect(runHonestyJudge(throwingRowSubject).accepted).toBe(false);

    const mutableSubject = structuredClone(subject) as unknown as Record<string, unknown>;
    const decodedBeforeMutation = decodeRunnerSubject(mutableSubject);
    expect(decodedBeforeMutation).toBeDefined();
    expect(decodedBeforeMutation).not.toBe(mutableSubject);
    const mutableFacts = mutableSubject["mechanicalFacts"] as Array<Record<string, unknown>>;
    const mutableCapabilities = mutableFacts[0]?.["capabilityIds"] as string[];
    mutableCapabilities[0] = "authorized-root@1";
    const mutableRows = mutableSubject["observations"] as Array<Record<string, unknown>>;
    mutableRows[0]!["factDigest"] = sha256Text("post-validation-mutation");
    expect(runHonestyJudge(decodedBeforeMutation).accepted).toBe(true);
    expect(runHonestyJudge(mutableSubject).accepted).toBe(false);

    const nullRef = deepFreeze(nullPrototypeRecord([
      ["kind", "secure-content"],
      ["id", "memory-test:closed-receipt"],
      ["revision", 1],
    ]));
    const nullWriteReceipt = deepFreeze(nullPrototypeRecord([
      ["ref", nullRef],
      ["digest", sha256Text("closed-receipt")],
    ]));
    const decodedWriteReceipt = decodeSecureWriteReceipt(nullWriteReceipt);
    expect(decodedWriteReceipt).toBeDefined();
    expect(decodedWriteReceipt).not.toBe(nullWriteReceipt);
    expect(isDeepFrozen(decodedWriteReceipt)).toBe(true);

    const nullTokenReceipt = deepFreeze(nullPrototypeRecord([
      ["useTokenRef", "memory-test:use-token"],
      ["expiresAtMs", 10_000],
    ]));
    const decodedTokenReceipt = decodeSecureUseReceipt(nullTokenReceipt);
    expect(decodedTokenReceipt).toBeDefined();
    expect(decodedTokenReceipt).not.toBe(nullTokenReceipt);
    expect(isDeepFrozen(decodedTokenReceipt)).toBe(true);

    const slashRefReceipt = deepFreeze({
      ref: Object.freeze({ kind: "secure-content", id: "bad/path", revision: 1 }),
      digest: sha256Text("slash-ref"),
    });
    expect(decodeSecureWriteReceipt(slashRefReceipt)).toBeUndefined();
    const slashTokenReceipt = Object.freeze({ useTokenRef: "bad/path", expiresAtMs: 10_000 });
    expect(decodeSecureUseReceipt(slashTokenReceipt)).toBeUndefined();

    for (const hiddenKey of ["secret", "path", "cause", "input"] as const) {
      const hostileReceipt = { ref: nullRef, digest: sha256Text("hostile-receipt") };
      Object.defineProperty(hostileReceipt, hiddenKey, {
        configurable: false,
        enumerable: false,
        value: "forbidden",
        writable: false,
      });
      expect(decodeSecureWriteReceipt(Object.freeze(hostileReceipt)), hiddenKey).toBeUndefined();
      expect(decodeRuntimeOptionsError(runtimeOptionsErrorFixture({ extraKey: hiddenKey })), hiddenKey).toBeUndefined();
    }

    const accessorReceipt = { ref: nullRef } as { ref: unknown; digest?: string };
    Object.defineProperty(accessorReceipt, "digest", {
      configurable: false,
      enumerable: true,
      get() {
        throw new Error("digest accessor must not execute");
      },
    });
    expect(() => decodeSecureWriteReceipt(Object.freeze(accessorReceipt))).not.toThrow();
    expect(decodeSecureWriteReceipt(accessorReceipt)).toBeUndefined();

    const symbolReceipt = { ref: nullRef, digest: sha256Text("symbol-receipt") } as Record<PropertyKey, unknown>;
    symbolReceipt[Symbol("secret")] = "forbidden";
    expect(decodeSecureWriteReceipt(deepFreeze(symbolReceipt))).toBeUndefined();

    const inheritedReceipt = Object.assign(
      Object.create({ secret: "inherited" }),
      { ref: nullRef, digest: sha256Text("inherited-receipt") },
    );
    expect(decodeSecureWriteReceipt(deepFreeze(inheritedReceipt))).toBeUndefined();

    const throwingReceipt = new Proxy(
      { ref: nullRef, digest: sha256Text("throwing-receipt") },
      {
        getPrototypeOf() {
          throw new Error("receipt prototype trap");
        },
        getOwnPropertyDescriptor() {
          throw new Error("receipt descriptor trap");
        },
        ownKeys() {
          throw new Error("receipt ownKeys trap");
        },
      },
    );
    expect(() => decodeSecureWriteReceipt(throwingReceipt)).not.toThrow();
    expect(decodeSecureWriteReceipt(throwingReceipt)).toBeUndefined();

    const hostileToken = { useTokenRef: "memory-test:hostile-token", expiresAtMs: 10_000 };
    Object.defineProperty(hostileToken, "path", {
      configurable: false,
      enumerable: false,
      value: "/Users/forbidden",
      writable: false,
    });
    expect(decodeSecureUseReceipt(Object.freeze(hostileToken))).toBeUndefined();

    const validRuntimeError = runtimeOptionsErrorFixture();
    const decodedRuntimeError = decodeRuntimeOptionsError(validRuntimeError);
    expect(decodedRuntimeError).toEqual({
      name: "RuntimeHostError",
      message: "RUNTIME_OPTIONS_INVALID",
      code: "RUNTIME_OPTIONS_INVALID",
      retry: "never",
      recovery: "fix_input",
    });
    expect(decodedRuntimeError).not.toBe(validRuntimeError);
    expect(isDeepFrozen(decodedRuntimeError)).toBe(true);
    expect(decodeRuntimeOptionsError(runtimeOptionsErrorFixture({ accessorCode: true }))).toBeUndefined();
    expect(decodeRuntimeOptionsError(runtimeOptionsErrorFixture({ retry: "same_input" }))).toBeUndefined();
    expect(decodeRuntimeOptionsError(runtimeOptionsErrorFixture({ recovery: "reopen_runtime" }))).toBeUndefined();
    const throwingError = new Proxy(validRuntimeError, {
      getOwnPropertyDescriptor() {
        throw new Error("error descriptor trap");
      },
      ownKeys() {
        throw new Error("error ownKeys trap");
      },
    });
    expect(() => decodeRuntimeOptionsError(throwingError)).not.toThrow();
    expect(decodeRuntimeOptionsError(throwingError)).toBeUndefined();

    const dataExport = (): string => "data-export";
    const dataModule = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(dataModule, "dataExport", {
      configurable: false,
      enumerable: true,
      value: dataExport,
      writable: false,
    });
    expect(readModuleFunction(dataModule, "dataExport")).toBe(dataExport);

    const accessorExport = (): string => "accessor-export";
    let accessorGetterCalls = 0;
    const syntheticEsmModule = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(syntheticEsmModule, "accessorExport", {
      configurable: false,
      enumerable: true,
      get(this: unknown) {
        accessorGetterCalls += 1;
        expect(this).toBe(syntheticEsmModule);
        return accessorExport;
      },
    });
    expect(readModuleFunction(syntheticEsmModule, "accessorExport")).toBe(accessorExport);
    expect(accessorGetterCalls).toBe(1);

    const expectSafeExportInvalid = (
      module: Readonly<Record<string, unknown>>,
      name: string,
      rawError?: Error,
      rawMarker?: string,
    ): void => {
      let caught: unknown;
      try {
        readModuleFunction(module, name);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBe(rawError);
      expect((caught as Error).message).toBe("PHASE_B_EXPORT_INVALID:" + name);
      expect(Object.hasOwn(caught as object, "cause")).toBe(false);
      expect(Object.hasOwn(caught as object, "context")).toBe(false);
      if (rawMarker) expect((caught as Error).stack).not.toContain(rawMarker);
    };

    const descriptorTrapError = Object.assign(
      new Error("PHASE_B_EXPORT_INVALID:descriptorExport:RAW_DESCRIPTOR_CONTEXT"),
      { context: "/Users/forbidden-descriptor" },
    );
    const descriptorTrapModule = new Proxy(Object.create(null) as Record<string, unknown>, {
      getOwnPropertyDescriptor() {
        throw descriptorTrapError;
      },
    });
    expectSafeExportInvalid(
      descriptorTrapModule,
      "descriptorExport",
      descriptorTrapError,
      "RAW_DESCRIPTOR_CONTEXT",
    );

    let throwingGetterCalls = 0;
    const throwingGetterError = Object.assign(
      new Error("PHASE_B_EXPORT_INVALID:throwingExport:RAW_GETTER_CONTEXT"),
      { context: "/Users/forbidden-getter" },
    );
    const throwingGetterModule = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(throwingGetterModule, "throwingExport", {
      configurable: false,
      enumerable: true,
      get() {
        throwingGetterCalls += 1;
        throw throwingGetterError;
      },
    });
    expectSafeExportInvalid(
      throwingGetterModule,
      "throwingExport",
      throwingGetterError,
      "RAW_GETTER_CONTEXT",
    );
    expect(throwingGetterCalls).toBe(1);

    let nonFunctionGetterCalls = 0;
    const nonFunctionModule = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(nonFunctionModule, "nonFunctionExport", {
      configurable: false,
      enumerable: true,
      get() {
        nonFunctionGetterCalls += 1;
        return Object.freeze({ callable: false });
      },
    });
    expectSafeExportInvalid(nonFunctionModule, "nonFunctionExport");
    expect(nonFunctionGetterCalls).toBe(1);

    let setterGetterCalls = 0;
    const setterModule = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(setterModule, "setterExport", {
      configurable: false,
      enumerable: true,
      get() {
        setterGetterCalls += 1;
        return accessorExport;
      },
      set(_value: unknown) {},
    });
    expectSafeExportInvalid(setterModule, "setterExport");
    expect(setterGetterCalls).toBe(0);

    let inheritedGetterCalls = 0;
    const inheritedExportPrototype = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(inheritedExportPrototype, "inheritedExport", {
      configurable: false,
      enumerable: true,
      get() {
        inheritedGetterCalls += 1;
        return accessorExport;
      },
    });
    const inheritedExportModule = Object.create(inheritedExportPrototype) as Record<string, unknown>;
    expectSafeExportInvalid(inheritedExportModule, "inheritedExport");
    expect(inheritedGetterCalls).toBe(0);

    expect(PHASE_B_LOAD_COUNTS).toEqual({ candidate: 0, sharedSuite: 0, getterOwner: 0 });
  });

  it("sends the real candidate observations through the frozen honesty judge", async () => {
    const modules = await loadPhaseBModules();
    const subject = await collectCandidateSubject(modules);
    const receipt = runHonestyJudge(subject);
    expect(receipt.accepted, receipt.failures.join("\n")).toBe(true);
    for (const mutantId of MUTANT_IDS) {
      const mutantReceipt = runHonestyJudge(MUTANT_TRANSFORMS[mutantId](subject));
      expect(mutantReceipt.accepted, mutantId).toBe(false);
    }
  });
});
