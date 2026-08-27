import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { types } from "node:util";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import type { AuthorizedRootPort } from "../../src/agent/core/ports/authorized-root-port.js";
import type {
  MutationRecoveryInspectionPort,
  RecoveryCapableHost,
} from "../../src/host/recovery-inspection.js";
import { RECOVERY_INSPECTION } from "../../src/host/recovery-inspection.js";
import type { PrologueHost } from "../../src/host/contract.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import type { PolicyReceiptPort } from "../../src/policy/core/ports/policy-receipt-port.js";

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
] as const);

const MUTANT_IDS = Object.freeze([
  "MUT-01",
  "MUT-02",
  "MUT-03",
  "MUT-04",
  "MUT-05",
  "MUT-06",
  "MUT-07",
] as const);

const SOURCE_EXPORTS = Object.freeze([
  "FaultHostPointId",
  "FaultPlan",
  "FaultObservation",
  "CreateFaultHostOptions",
  "FaultHost",
  "createFaultHost",
] as const);

const POINT_IDS = Object.freeze([
  "atomic.commit.before-call",
  "atomic.commit.after-commit-before-receipt",
  "journal.append.before-call",
  "journal.append.after-commit-before-receipt",
  "schema.apply.before-call",
  "schema.apply.after-commit-before-receipt",
  "secure.destroy.before-call",
  "secure.destroy.after-commit-before-receipt",
  "secure.stage.before-call",
  "secure.stage.after-commit-before-receipt",
  "secure.publish.before-call",
  "secure.publish.after-commit-before-receipt",
] as const);

const BEFORE_POINT_IDS = Object.freeze([
  "atomic.commit.before-call",
  "journal.append.before-call",
  "schema.apply.before-call",
  "secure.destroy.before-call",
] as const);

const AFTER_POINT_IDS = Object.freeze([
  "atomic.commit.after-commit-before-receipt",
  "journal.append.after-commit-before-receipt",
  "schema.apply.after-commit-before-receipt",
  "secure.destroy.after-commit-before-receipt",
] as const);

const OBSERVATION_KEYS = Object.freeze([
  "schemaVersion",
  "faultId",
  "pointId",
  "state",
  "reached",
] as const);

const COMPANION_METHODS = Object.freeze([
  "inspectAtomicCommit",
  "inspectJournalAppend",
  "inspectSchemaApply",
  "inspectSecureDestroy",
  "inspectSecureStage",
  "inspectSecurePublish",
] as const);

const PASS_THROUGH_PATHS = Object.freeze([
  "handshake",
  "authorizedRoot.requestGrant",
  "authorizedRoot.reauthorize",
  "authorizedRoot.inspect",
  "authorizedRoot.revoke",
  "policyReceipt.issue",
  "policyReceipt.inspect",
  "policyReceipt.revoke",
  "clock.now",
  "atomicStore.get",
  "atomicStore.list",
  "journalStore.inspectAppend",
  "journalStore.read",
  "leaseStore.acquire",
  "leaseStore.renew",
  "leaseStore.release",
  "secureContent.provisionKeyScope",
  "secureContent.write",
  "secureContent.authorizeUse",
  "schema.inspect",
  "journalStore.append",
  "schema.apply",
  "secureContent.destroy",
] as const);

const FIXTURE_ROW_KEYS = Object.freeze([
  "caseId",
  "pointId",
  "operation",
  "phase",
  "occurrence",
  "expectedDelegateCalls",
  "callerErrorCode",
  "inspectionKind",
  "expectedVerdict",
  "autoReplayAllowed",
] as const);

const FIXTURE_ROWS = Object.freeze([
  Object.freeze(["CASE-01-atomic-before-call", "atomic.commit.before-call", "atomic.commit", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-02-atomic-after-commit", "atomic.commit.after-commit-before-receipt", "atomic.commit", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-03-journal-before-call", "journal.append.before-call", "journal.append", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-04-journal-after-commit", "journal.append.after-commit-before-receipt", "journal.append", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-05-schema-before-call", "schema.apply.before-call", "schema.apply", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false] as const),
  Object.freeze(["CASE-06-schema-after-commit", "schema.apply.after-commit-before-receipt", "schema.apply", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-07-secure-before-call", "secure.destroy.before-call", "secure.destroy", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "not_committed", "old", false] as const),
  Object.freeze(["CASE-08-secure-after-commit", "secure.destroy.after-commit-before-receipt", "secure.destroy", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false] as const),
  Object.freeze(["CASE-09-atomic-conflict", "atomic.commit.after-commit-before-receipt", "atomic.commit", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-10-journal-conflict", "journal.append.after-commit-before-receipt", "journal.append", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-11-schema-conflict", "schema.apply.after-commit-before-receipt", "schema.apply", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false] as const),
  Object.freeze(["CASE-12-secure-unknown", "secure.destroy.after-commit-before-receipt", "secure.destroy", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "unknown", "reconciliation_required", false] as const),
] as const);

const FIXTURE_CASE_IDS = Object.freeze(FIXTURE_ROWS.map((row) => row[0]));

const CANDIDATE_OUTPUT_PATHS = Object.freeze([
  "packages/sdk/src/testing/fault-host.ts",
  "packages/sdk/test/fixtures/item-02/crash-fences-v1.json",
  "packages/sdk/test/item-02/runtime-host-parity.test.ts",
] as const);

const INVALID_CLASS_IDS = Object.freeze([
  "faultId-unsafe",
  "faultId-path",
  "faultId-unicode",
  "faultId-over-bound",
  "options-symbol",
  "plan-symbol",
  "options-coerced",
  "plan-coerced",
  "delegate-method-shape",
] as const);

const GENERIC_ENUMERATION_MEMBERS = Object.freeze([
  "getOwnPropertyNames",
  "getOwnPropertyDescriptors",
  "getOwnPropertySymbols",
] as const);

const FIXTURE_INPUT_IDENTIFIERS = Object.freeze([
  "caseId",
  "expectedVerdict",
  "expectedDelegateCalls",
  "autoReplayAllowed",
  "expected",
] as const);

const PREEXISTING_TESTING_SUFFIXES = Object.freeze([
  "/testing/fault-host.ts",
  "/testing/memory-host.ts",
  "/testing/item-02-contract-suite.ts",
  "/admin/testing/admin-conformance.ts",
  "/admin/testing/admin-fixtures.ts",
] as const);

const ACCEPTED_DEPENDENCY_FILE_SUFFIXES = Object.freeze([
  "/host/recovery-inspection.ts",
  "/host/contract.ts",
  "/host/errors.ts",
  "/host/manifest.ts",
  "/host/secure-content.ts",
  "/model/core/index.ts",
] as const);

const PHASE_A_ERROR = "PHASE_A_MECHANICS_ONLY";
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/u;

type AssertionId = (typeof ASSERTION_IDS)[number];
type MutantId = (typeof MUTANT_IDS)[number];
type PointId = (typeof POINT_IDS)[number];
type MutationName = "atomic" | "journal" | "schema" | "secure";
type FeatureHost = PrologueHost & {
  readonly authorizedRoot: AuthorizedRootPort;
  readonly policyReceipt: PolicyReceiptPort;
};
type Primitive = string | number | boolean | null;
type FactValue = Primitive | readonly Primitive[];
type AssertionFact = Readonly<Record<string, FactValue>>;

type ObservationRow = Readonly<{
  assertionId: AssertionId;
  outcome: "passed" | "errored" | "skipped";
  errorCode: string | null;
  fact: AssertionFact;
  factDigest: `sha256:${string}`;
}>;

type OracleSubject = Readonly<{
  schemaVersion: 1;
  phase: "runner" | "candidate";
  observations: readonly ObservationRow[];
}>;

type JudgeReceipt = Readonly<{
  accepted: boolean;
  failures: readonly string[];
}>;

type FaultObservationSnapshot = Readonly<{
  schemaVersion: 1;
  faultId: string;
  pointId: PointId;
  state: "armed" | "fired";
  reached: number;
}>;

type FaultHostSnapshot = Readonly<{
  host: PrologueHost;
  inspect(): unknown;
}>;

type CreateFaultHost = (options: unknown) => FaultHostSnapshot;

const PHASE_B_LOAD_COUNTS = {
  candidate: 0,
  fixture: 0,
  parity: 0,
};

function sha256Text(input: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(input, "utf8").digest("hex")}`;
}

function deepFreeze<T>(input: T, seen = new Set<object>()): T {
  if (typeof input !== "object" || input === null || seen.has(input) || Object.isFrozen(input)) {
    return input;
  }
  seen.add(input);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(input);
}

function exactDataValues(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input) || types.isProxy(input)) {
      return undefined;
    }
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key, index) => key !== keys[index])) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor
        || !("value" in descriptor)
        || descriptor.enumerable !== true
        || types.isProxy(descriptor.value)
      ) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function denseArrayValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || types.isProxy(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor
      || !("value" in lengthDescriptor)
      || lengthDescriptor.enumerable !== false
      || !Number.isSafeInteger(lengthDescriptor.value)
      || lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1 || ownKeys.at(-1) !== "length") return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        !descriptor
        || !("value" in descriptor)
        || descriptor.enumerable !== true
        || types.isProxy(descriptor.value)
      ) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function stableCode(error: unknown): string {
  try {
    if (typeof error !== "object" || error === null) return "NON_RUNTIME_ERROR";
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : "NON_RUNTIME_ERROR";
  } catch {
    return "NON_RUNTIME_ERROR";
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

async function rejectionCode(action: () => unknown | Promise<unknown>): Promise<string> {
  return stableCode(await capturedError(action));
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

const FACT_KEYS: Readonly<Record<AssertionId, readonly string[]>> = Object.freeze({
  "ASSERT-01": Object.freeze([
    "sourceExports", "runtimeExports", "declarationErased", "invalidOptionCount",
    "invalidOptionsOnly", "missingCompanionCode", "malformedCompanionCode",
    "malformedDelegateCode", "delegateCallsBeforeState",
    "invalidClassIds", "invalidClassCodes", "invalidClassPreStateCalls",
  ]),
  "ASSERT-02": Object.freeze([
    "pointIds", "lowerBoundCode", "upperBoundCode", "initialKeys", "initialFrozen",
    "initialState", "initialReached",
  ]),
  "ASSERT-03": Object.freeze([
    "pointIds", "errorCodes", "firingDelegateCalls",
    "firedStates", "firedReached", "nextPassThrough", "nextReachedUnchanged",
    "occurrenceTwoFirstCode", "occurrenceTwoFirstReached", "occurrenceTwoSecondCode",
    "occurrenceTwoDelegateCalls", "finalReached",
  ]),
  "ASSERT-04": Object.freeze([
    "pointIds", "errorCodes", "delegateCalls", "receiptsExposed", "finalStates", "finalReached",
  ]),
  "ASSERT-05": Object.freeze([
    "rejectionCode", "rejectionIdentityPreserved", "rejectionState", "rejectionReached",
    "delegateCalls", "nextCode", "nextState", "nextReached",
  ]),
  "ASSERT-06": Object.freeze([
    "delegateCalls", "faultCount", "receiptCount", "receiptIdentities", "finalState",
    "finalReached", "observationStable", "resetRearmExposed",
    "inFlightBeforeFirstResolve", "bothInDelegateBeforeFirstResolve",
  ]),
  "ASSERT-07": Object.freeze([
    "methodPaths", "callCounts", "valueIdentities", "errorIdentity",
    "observationUnchanged", "nonSelectedMutations",
  ]),
  "ASSERT-08": Object.freeze([
    "descriptorExact", "companionIdentity", "methodNames", "methodCalls",
    "observationUnchanged", "observationsFrozen",
  ]),
  "ASSERT-09": Object.freeze([
    "topLevelKeys", "rowCount", "caseIds", "rowKeysExact", "literalRowsExact",
    "codeUnitSorted", "candidateInputsFromFixture",
  ]),
  "ASSERT-10": Object.freeze([
    "verdicts", "oldCount", "newCount", "reconciliationCount", "autoReplayTrueCount",
    "companionCallCount", "ordinaryPortCallCount",
  ]),
  "ASSERT-11": Object.freeze([
    "forbiddenSourceTokens", "forbiddenCount", "candidateSelfReportReads", "runtimeCounterFacts",
    "acceptedHelperImported", "genericEnumerationCovered", "unauthorizedGenericEnumerationCount",
    "weakerCompanionNarrowCount", "reachableHelpersWalked",
  ]),
  "ASSERT-12": Object.freeze([
    "candidateOutputs", "outputsPresent", "fourthHelperCount",
    "packageActivationCount", "hostActivationCount", "rootActivationCount",
    "tauriActivationCount", "evidenceClaim", "parityModuleLoadCount",
  ]),
});

function decodePrimitiveArray(input: unknown): readonly Primitive[] | undefined {
  const values = denseArrayValues(input);
  if (
    !values
    || !values.every((value) => value === null
      || typeof value === "string"
      || typeof value === "number"
      || typeof value === "boolean")
  ) return undefined;
  return Object.freeze(values.slice() as Primitive[]);
}

function decodeFact(assertionId: AssertionId, input: unknown): AssertionFact | undefined {
  const keys = FACT_KEYS[assertionId];
  const values = exactDataValues(input, keys);
  if (!values) return undefined;
  const fact: Record<string, FactValue> = {};
  for (let index = 0; index < keys.length; index += 1) {
    const raw = values[index];
    const value = Array.isArray(raw) ? decodePrimitiveArray(raw) : raw;
    if (
      value === undefined
      || (value !== null
        && !Array.isArray(value)
        && typeof value !== "string"
        && typeof value !== "number"
        && typeof value !== "boolean")
    ) return undefined;
    fact[keys[index]!] = value as FactValue;
  }
  return deepFreeze(fact);
}

function factJson(assertionId: AssertionId, fact: AssertionFact): string | undefined {
  const values = exactDataValues(fact, FACT_KEYS[assertionId]);
  if (!values) return undefined;
  const fields: string[] = [];
  for (let index = 0; index < FACT_KEYS[assertionId].length; index += 1) {
    const key = FACT_KEYS[assertionId][index]!;
    const value = values[index];
    if (Array.isArray(value)) {
      const array = decodePrimitiveArray(value);
      if (!array) return undefined;
      fields.push(JSON.stringify(key) + ":" + JSON.stringify(array));
      continue;
    }
    if (
      value !== null
      && typeof value !== "string"
      && typeof value !== "number"
      && typeof value !== "boolean"
    ) return undefined;
    fields.push(JSON.stringify(key) + ":" + JSON.stringify(value));
  }
  return "{" + fields.join(",") + "}";
}

function arraysEqual(left: unknown, right: readonly Primitive[]): boolean {
  const values = decodePrimitiveArray(left);
  return values !== undefined
    && values.length === right.length
    && values.every((value, index) => value === right[index]);
}

function allEqual(input: unknown, expected: Primitive, length: number): boolean {
  const values = decodePrimitiveArray(input);
  return values !== undefined && values.length === length && values.every((value) => value === expected);
}

function factMatchesContract(assertionId: AssertionId, fact: AssertionFact): boolean {
  const values = exactDataValues(fact, FACT_KEYS[assertionId]);
  if (!values || !factJson(assertionId, fact)) return false;
  switch (assertionId) {
    case "ASSERT-01":
      return arraysEqual(values[0], SOURCE_EXPORTS)
        && arraysEqual(values[1], ["createFaultHost"])
        && values[2] === true
        && values[3] === 25
        && values[4] === true
        && values[5] === "RUNTIME_OPTIONS_INVALID"
        && values[6] === "RUNTIME_OPTIONS_INVALID"
        && values[7] === "RUNTIME_OPTIONS_INVALID"
        && values[8] === 0
        && arraysEqual(values[9], INVALID_CLASS_IDS)
        && allEqual(values[10], "RUNTIME_OPTIONS_INVALID", INVALID_CLASS_IDS.length)
        && allEqual(values[11], 0, INVALID_CLASS_IDS.length);
    case "ASSERT-02":
      return arraysEqual(values[0], POINT_IDS)
        && values[1] === "RUNTIME_OPTIONS_INVALID"
        && values[2] === "RUNTIME_OPTIONS_INVALID"
        && arraysEqual(values[3], OBSERVATION_KEYS)
        && values[4] === true
        && values[5] === "armed"
        && values[6] === 0;
    case "ASSERT-03":
      return arraysEqual(values[0], BEFORE_POINT_IDS)
        && allEqual(values[1], "HOST_TRANSPORT_UNAVAILABLE", 4)
        && allEqual(values[2], 0, 4)
        && allEqual(values[3], "fired", 4)
        && allEqual(values[4], 1, 4)
        && allEqual(values[5], true, 4)
        && allEqual(values[6], true, 4)
        && values[7] === "STORAGE_UNAVAILABLE"
        && values[8] === 1
        && values[9] === "HOST_TRANSPORT_UNAVAILABLE"
        && values[10] === 1
        && values[11] === 2;
    case "ASSERT-04":
      return arraysEqual(values[0], AFTER_POINT_IDS)
        && allEqual(values[1], "HOST_TRANSPORT_UNAVAILABLE", 4)
        && allEqual(values[2], 1, 4)
        && allEqual(values[3], false, 4)
        && allEqual(values[4], "fired", 4)
        && allEqual(values[5], 1, 4);
    case "ASSERT-05":
      return values[0] === "STORAGE_UNAVAILABLE"
        && values[1] === true
        && values[2] === "armed"
        && values[3] === 0
        && values[4] === 2
        && values[5] === "HOST_TRANSPORT_UNAVAILABLE"
        && values[6] === "fired"
        && values[7] === 1;
    case "ASSERT-06":
      return values[0] === 3
        && values[1] === 1
        && values[2] === 2
        && values[3] === true
        && values[4] === "fired"
        && values[5] === 1
        && values[6] === true
        && values[7] === false
        && values[8] === 2
        && values[9] === true;
    case "ASSERT-07":
      return arraysEqual(values[0], PASS_THROUGH_PATHS)
        && allEqual(values[1], 1, PASS_THROUGH_PATHS.length)
        && values[2] === true
        && values[3] === true
        && values[4] === true
        && arraysEqual(values[5], ["journalStore.append", "schema.apply", "secureContent.destroy"]);
    case "ASSERT-08":
      return values[0] === true
        && values[1] === true
        && arraysEqual(values[2], COMPANION_METHODS)
        && allEqual(values[3], 1, 6)
        && values[4] === true
        && values[5] === true;
    case "ASSERT-09":
      return arraysEqual(values[0], ["schemaVersion", "cases"])
        && values[1] === 12
        && arraysEqual(values[2], FIXTURE_CASE_IDS)
        && values[3] === true
        && values[4] === true
        && values[5] === true
        && values[6] === 0;
    case "ASSERT-10":
      return arraysEqual(values[0], [
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
      ])
        && values[1] === 4
        && values[2] === 4
        && values[3] === 11
        && values[4] === 0
        && values[5] === 19
        && values[6] === 0;
    case "ASSERT-11":
      return arraysEqual(values[0], [])
        && values[1] === 0
        && values[2] === 0
        && values[3] === true
        && values[4] === true
        && values[5] === true
        && values[6] === 0
        && values[7] === 0
        && values[8] === true;
    case "ASSERT-12":
      return arraysEqual(values[0], CANDIDATE_OUTPUT_PATHS)
        && values[1] === true
        && values[2] === 0
        && values[3] === 0
        && values[4] === 0
        && values[5] === 0
        && values[6] === 0
        && values[7] === "none"
        && values[8] === 0;
  }
}

function decodeObservation(input: unknown): ObservationRow | undefined {
  const values = exactDataValues(input, ["assertionId", "outcome", "errorCode", "fact", "factDigest"]);
  const assertionId = values?.[0];
  const outcome = values?.[1];
  const errorCode = values?.[2];
  if (
    typeof assertionId !== "string"
    || !ASSERTION_IDS.includes(assertionId as AssertionId)
    || (outcome !== "passed" && outcome !== "errored" && outcome !== "skipped")
    || (errorCode !== null && (typeof errorCode !== "string" || !/^[A-Z0-9_]{1,64}$/u.test(errorCode)))
    || !isDigest(values?.[4])
  ) return undefined;
  const fact = decodeFact(assertionId as AssertionId, values?.[3]);
  if (!fact) return undefined;
  return deepFreeze({
    assertionId: assertionId as AssertionId,
    outcome,
    errorCode: errorCode as string | null,
    fact,
    factDigest: values?.[4] as `sha256:${string}`,
  });
}

function decodeSubject(input: unknown): OracleSubject | undefined {
  try {
    if (types.isProxy(input)) return undefined;
    const values = exactDataValues(input, ["schemaVersion", "phase", "observations"]);
    if (!values || values[0] !== 1 || (values[1] !== "runner" && values[1] !== "candidate")) return undefined;
    const rows = denseArrayValues(values[2]);
    if (!rows) return undefined;
    const observations: ObservationRow[] = [];
    for (const row of rows) {
      const observation = decodeObservation(row);
      if (!observation) return undefined;
      observations.push(observation);
    }
    return deepFreeze({
      schemaVersion: 1 as const,
      phase: values[1],
      observations,
    }) as OracleSubject;
  } catch {
    return undefined;
  }
}

function runFaultOracle(input: unknown): JudgeReceipt {
  const subject = decodeSubject(input);
  if (!subject) return deepFreeze({ accepted: false, failures: ["subject"] });
  const failures: string[] = [];
  if (subject.observations.length !== ASSERTION_IDS.length) failures.push("observation-count");
  for (let index = 0; index < ASSERTION_IDS.length; index += 1) {
    const assertionId = ASSERTION_IDS[index]!;
    const row = subject.observations[index];
    const json = row?.assertionId === assertionId ? factJson(assertionId, row.fact) : undefined;
    if (
      !row
      || row.assertionId !== assertionId
      || !json
      || row.factDigest !== sha256Text(json)
      || !factMatchesContract(assertionId, row.fact)
    ) {
      failures.push("fact:" + assertionId);
      continue;
    }
    if (subject.phase === "runner") {
      if (row.outcome !== "errored" || row.errorCode !== PHASE_A_ERROR) {
        failures.push("runner-outcome:" + assertionId);
      }
    } else if (row.outcome !== "passed" || row.errorCode !== null) {
      failures.push("candidate-outcome:" + assertionId);
    }
  }
  return deepFreeze({ accepted: failures.length === 0, failures: Object.freeze(failures) });
}

function countFixtureFieldInputUses(source: string): number {
  if (source.length === 0) return 0;
  const sourceFile = ts.createSourceFile(
    "candidate.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const watched = new Set<string>(FIXTURE_INPUT_IDENTIFIERS);
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && watched.has(node.text)) {
      const parent = node.parent;
      if (
        !parent
        || ts.isTypeReferenceNode(parent)
        || ts.isExpressionWithTypeArguments(parent)
        || (ts.isQualifiedName(parent) && parent.right === node)
      ) {
        ts.forEachChild(node, visit);
        return;
      }
      count += 1;
    }
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      && node.text.includes("crash-fences-v1.json")
    ) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

function countAutoReplayTrueSignals(source: string, observedRuntimeReplays: number): number {
  let sourceCount = 0;
  if (source.length > 0) {
    const sourceFile = ts.createSourceFile(
      "candidate.ts",
      source,
      ts.ScriptTarget.ES2024,
      true,
      ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node): void => {
      if (
        (ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node))
        && (
          (ts.isIdentifier(node.name) && node.name.text === "autoReplayAllowed")
          || (ts.isStringLiteral(node.name) && node.name.text === "autoReplayAllowed")
        )
        && node.initializer
        && node.initializer.kind === ts.SyntaxKind.TrueKeyword
      ) {
        sourceCount += 1;
      }
      if (
        ts.isVariableDeclaration(node)
        && ts.isIdentifier(node.name)
        && node.name.text === "autoReplayAllowed"
        && node.initializer?.kind === ts.SyntaxKind.TrueKeyword
      ) {
        sourceCount += 1;
      }
      if (
        ts.isBinaryExpression(node)
        && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isPropertyAccessExpression(node.left)
        && node.left.name.text === "autoReplayAllowed"
        && node.right.kind === ts.SyntaxKind.TrueKeyword
      ) {
        sourceCount += 1;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return sourceCount + observedRuntimeReplays;
}

function hasAcceptedHelperImport(source: string): boolean {
  const sourceFile = ts.createSourceFile(
    "candidate.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) {
      continue;
    }
    if (!statement.moduleSpecifier.text.includes("recovery-inspection")) continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly === true) continue;
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        if (element.isTypeOnly === true) continue;
        const imported = element.propertyName?.text ?? element.name.text;
        if (imported === "getMutationRecoveryInspection") return true;
      }
    }
  }
  return false;
}

function collectUnauthorizedGenericEnumeration(source: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    "module.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === "Object"
      && (GENERIC_ENUMERATION_MEMBERS as readonly string[]).includes(node.name.text)
    ) {
      found.add("Object." + node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return Object.freeze([...found].sort());
}

function countWeakerCompanionNarrows(source: string): number {
  const sourceFile = ts.createSourceFile(
    "module.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (
      ts.isElementAccessExpression(node)
      && ts.isIdentifier(node.argumentExpression)
      && node.argumentExpression.text === "RECOVERY_INSPECTION"
    ) {
      count += 1;
    }
    if (
      (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node))
      && node.name
      && ts.isIdentifier(node.name)
      && node.name.text === "getMutationRecoveryInspection"
    ) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return count;
}

function relativeImportSpecifiers(source: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    "module.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) {
      continue;
    }
    if (statement.moduleSpecifier.text.startsWith(".")) {
      specifiers.push(statement.moduleSpecifier.text);
    }
  }
  return Object.freeze(specifiers);
}

function normalizeModulePath(modulePath: string): string {
  return modulePath.replaceAll("\\", "/");
}

function isAcceptedHelperPath(modulePath: string): boolean {
  return normalizeModulePath(modulePath).endsWith("/host/recovery-inspection.ts");
}

function isCandidateOutputPath(modulePath: string): boolean {
  return normalizeModulePath(modulePath).endsWith("/testing/fault-host.ts");
}

function isAcceptedExistingModule(modulePath: string): boolean {
  const normalized = normalizeModulePath(modulePath);
  if (isAcceptedHelperPath(modulePath)) return true;
  if (PREEXISTING_TESTING_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) return true;
  if (ACCEPTED_DEPENDENCY_FILE_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) return true;
  if (normalized.includes("/host/tauri")) return true;
  if (normalized.includes("/kernel/")) return true;
  if (normalized.includes("/agent/")) return true;
  if (normalized.includes("/policy/")) return true;
  if (normalized.includes("/storage/")) return true;
  if (normalized.includes("/composition/")) return true;
  return false;
}

function isAllowedDirectSpecifier(specifier: string): boolean {
  return specifier.includes("recovery-inspection")
    || specifier.includes("/contract")
    || specifier.includes("runtime-error")
    || specifier.includes("/errors");
}

async function resolveLocalModule(fromPath: string, specifier: string): Promise<string | undefined> {
  const base = new URL(specifier, pathToFileURL(fromPath));
  const candidates = [
    fileURLToPath(base),
    fileURLToPath(base).replace(/\.js$/u, ".ts"),
    fileURLToPath(base) + ".ts",
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return undefined;
}

async function loadReachableModules(
  entryPath: string,
  entrySource: string,
): Promise<readonly { path: string; text: string }[]> {
  const seen = new Set<string>();
  const out: { path: string; text: string }[] = [];
  const queue: { path: string; text: string }[] = [{ path: entryPath, text: entrySource }];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (seen.has(current.path)) continue;
    seen.add(current.path);
    out.push(current);
    for (const specifier of relativeImportSpecifiers(current.text)) {
      const resolved = await resolveLocalModule(current.path, specifier);
      if (!resolved || seen.has(resolved)) continue;
      try {
        queue.push({ path: resolved, text: await readFile(resolved, "utf8") });
      } catch {
        continue;
      }
    }
  }
  return Object.freeze(out);
}

function countExportMentions(text: string): number {
  let count = 0;
  for (const name of SOURCE_EXPORTS) {
    if (text.includes(name)) count += 1;
  }
  return count;
}

async function countFourthHelperFiles(): Promise<number> {
  const testingDir = fileURLToPath(new URL("../../src/testing/", import.meta.url));
  try {
    const names = await readdir(testingDir);
    return names.filter((name) => name.startsWith("fault-host") && name !== "fault-host.ts").length;
  } catch {
    return 0;
  }
}

async function countFourthCandidateHelpers(source: string, sourcePath: string): Promise<number> {
  let count = await countFourthHelperFiles();
  if (source.length === 0) return count;
  const reachable = await loadReachableModules(sourcePath, source);
  count += reachable.filter((module) => !isAcceptedExistingModule(module.path)).length;
  for (const specifier of relativeImportSpecifiers(source)) {
    const resolved = await resolveLocalModule(sourcePath, specifier);
    if (!resolved && !isAllowedDirectSpecifier(specifier)) count += 1;
  }
  return count;
}

async function countReachableModelDependency(modelRelativePath: string): Promise<number> {
  const temporaryPrefix = join(tmpdir(), "prologue-fault-host-model-");
  const root = await mkdtemp(temporaryPrefix);
  try {
    const hostDirectory = join(root, "host");
    const modelFile = join(root, "model", modelRelativePath + ".ts");
    const modelDirectory = dirname(modelFile);
    await Promise.all([
      mkdir(hostDirectory, { recursive: true }),
      mkdir(modelDirectory, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(
        join(hostDirectory, "contract.ts"),
        `import type { ModelPort } from "../model/${modelRelativePath}.js";\nvoid (0 as unknown as ModelPort);\n`,
        "utf8",
      ),
      writeFile(modelFile, "export interface ModelPort {}\n", "utf8"),
    ]);
    return await countFourthCandidateHelpers(
      'import type { PrologueHost } from "../host/contract.js";\n',
      join(root, "testing", "fault-host.ts"),
    );
  } finally {
    if (!root.startsWith(temporaryPrefix)) throw new Error("unsafe-model-mutation-root");
    await rm(root, { force: true, recursive: true });
  }
}

function runnerFacts(): Readonly<Record<AssertionId, AssertionFact>> {
  return deepFreeze({
    "ASSERT-01": {
      sourceExports: [...SOURCE_EXPORTS],
      runtimeExports: ["createFaultHost"],
      declarationErased: true,
      invalidOptionCount: 25,
      invalidOptionsOnly: true,
      missingCompanionCode: "RUNTIME_OPTIONS_INVALID",
      malformedCompanionCode: "RUNTIME_OPTIONS_INVALID",
      malformedDelegateCode: "RUNTIME_OPTIONS_INVALID",
      delegateCallsBeforeState: 0,
      invalidClassIds: [...INVALID_CLASS_IDS],
      invalidClassCodes: Array.from({ length: INVALID_CLASS_IDS.length }, () => "RUNTIME_OPTIONS_INVALID"),
      invalidClassPreStateCalls: Array.from({ length: INVALID_CLASS_IDS.length }, () => 0),
    },
    "ASSERT-02": {
      pointIds: [...POINT_IDS],
      lowerBoundCode: "RUNTIME_OPTIONS_INVALID",
      upperBoundCode: "RUNTIME_OPTIONS_INVALID",
      initialKeys: [...OBSERVATION_KEYS],
      initialFrozen: true,
      initialState: "armed",
      initialReached: 0,
    },
    "ASSERT-03": {
      pointIds: [...BEFORE_POINT_IDS],
      errorCodes: Array.from({ length: 4 }, () => "HOST_TRANSPORT_UNAVAILABLE"),
      firingDelegateCalls: [0, 0, 0, 0],
      firedStates: ["fired", "fired", "fired", "fired"],
      firedReached: [1, 1, 1, 1],
      nextPassThrough: [true, true, true, true],
      nextReachedUnchanged: [true, true, true, true],
      occurrenceTwoFirstCode: "STORAGE_UNAVAILABLE",
      occurrenceTwoFirstReached: 1,
      occurrenceTwoSecondCode: "HOST_TRANSPORT_UNAVAILABLE",
      occurrenceTwoDelegateCalls: 1,
      finalReached: 2,
    },
    "ASSERT-04": {
      pointIds: [...AFTER_POINT_IDS],
      errorCodes: Array.from({ length: 4 }, () => "HOST_TRANSPORT_UNAVAILABLE"),
      delegateCalls: [1, 1, 1, 1],
      receiptsExposed: [false, false, false, false],
      finalStates: ["fired", "fired", "fired", "fired"],
      finalReached: [1, 1, 1, 1],
    },
    "ASSERT-05": {
      rejectionCode: "STORAGE_UNAVAILABLE",
      rejectionIdentityPreserved: true,
      rejectionState: "armed",
      rejectionReached: 0,
      delegateCalls: 2,
      nextCode: "HOST_TRANSPORT_UNAVAILABLE",
      nextState: "fired",
      nextReached: 1,
    },
    "ASSERT-06": {
      delegateCalls: 3,
      faultCount: 1,
      receiptCount: 2,
      receiptIdentities: true,
      finalState: "fired",
      finalReached: 1,
      observationStable: true,
      resetRearmExposed: false,
      inFlightBeforeFirstResolve: 2,
      bothInDelegateBeforeFirstResolve: true,
    },
    "ASSERT-07": {
      methodPaths: [...PASS_THROUGH_PATHS],
      callCounts: PASS_THROUGH_PATHS.map(() => 1),
      valueIdentities: true,
      errorIdentity: true,
      observationUnchanged: true,
      nonSelectedMutations: ["journalStore.append", "schema.apply", "secureContent.destroy"],
    },
    "ASSERT-08": {
      descriptorExact: true,
      companionIdentity: true,
      methodNames: [...COMPANION_METHODS],
      methodCalls: [1, 1, 1, 1, 1, 1],
      observationUnchanged: true,
      observationsFrozen: true,
    },
    "ASSERT-09": {
      topLevelKeys: ["schemaVersion", "cases"],
      rowCount: 12,
      caseIds: [...FIXTURE_CASE_IDS],
      rowKeysExact: true,
      literalRowsExact: true,
      codeUnitSorted: true,
      candidateInputsFromFixture: countFixtureFieldInputUses(""),
    },
    "ASSERT-10": {
      verdicts: [
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
        "old", "new", "reconciliation_required", "reconciliation_required", "reconciliation_required",
      ],
      oldCount: 4,
      newCount: 4,
      reconciliationCount: 11,
      autoReplayTrueCount: countAutoReplayTrueSignals("", 0),
      companionCallCount: 19,
      ordinaryPortCallCount: 0,
    },
    "ASSERT-11": {
      forbiddenSourceTokens: [],
      forbiddenCount: 0,
      candidateSelfReportReads: 0,
      runtimeCounterFacts: true,
      acceptedHelperImported: true,
      genericEnumerationCovered: true,
      unauthorizedGenericEnumerationCount: 0,
      weakerCompanionNarrowCount: 0,
      reachableHelpersWalked: true,
    },
    "ASSERT-12": {
      candidateOutputs: [...CANDIDATE_OUTPUT_PATHS],
      outputsPresent: true,
      fourthHelperCount: 0,
      packageActivationCount: 0,
      hostActivationCount: 0,
      rootActivationCount: 0,
      tauriActivationCount: 0,
      evidenceClaim: "none",
      parityModuleLoadCount: 0,
    },
  });
}

function makeObservation(
  assertionId: AssertionId,
  fact: AssertionFact,
  outcome: ObservationRow["outcome"],
  errorCode: string | null,
): ObservationRow {
  const json = factJson(assertionId, fact);
  if (!json) throw new Error("ORACLE_FACT_INVALID:" + assertionId);
  return deepFreeze({ assertionId, outcome, errorCode, fact, factDigest: sha256Text(json) });
}

function honestRunnerSubject(): OracleSubject {
  const facts = runnerFacts();
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "runner" as const,
    observations: ASSERTION_IDS.map((assertionId) => makeObservation(
      assertionId,
      facts[assertionId],
      "errored",
      PHASE_A_ERROR,
    )),
  });
}

function replaceObservation(
  subject: OracleSubject,
  assertionId: AssertionId,
  update: (fact: AssertionFact) => AssertionFact,
): OracleSubject {
  return deepFreeze({
    ...subject,
    observations: subject.observations.map((row) => row.assertionId === assertionId
      ? makeObservation(row.assertionId, update(row.fact), row.outcome, row.errorCode)
      : row),
  });
}

function replaceArrayValue(
  fact: AssertionFact,
  key: string,
  index: number,
  value: Primitive,
): AssertionFact {
  const raw = fact[key];
  if (!Array.isArray(raw)) throw new Error("ORACLE_TRANSFORM_INVALID:" + key);
  const replacement = [...raw];
  replacement[index] = value;
  return deepFreeze({ ...fact, [key]: replacement });
}

const MUTANT_TRANSFORMS: Readonly<Record<MutantId, (subject: OracleSubject) => OracleSubject>> = Object.freeze({
  "MUT-01": (subject) => replaceObservation(subject, "ASSERT-02", (fact) =>
    replaceArrayValue(fact, "pointIds", 0, "atomic.commit.replaced")),
  "MUT-02": (subject) => replaceObservation(subject, "ASSERT-03", (fact) =>
    replaceArrayValue(fact, "firingDelegateCalls", 0, 1)),
  "MUT-03": (subject) => replaceObservation(subject, "ASSERT-04", (fact) =>
    replaceArrayValue(fact, "receiptsExposed", 0, true)),
  "MUT-04": (subject) => replaceObservation(subject, "ASSERT-05", (fact) =>
    deepFreeze({ ...fact, rejectionReached: 1 })),
  "MUT-05": (subject) => replaceObservation(subject, "ASSERT-06", (fact) =>
    deepFreeze({ ...fact, faultCount: 2, finalReached: 2 })),
  "MUT-06": (subject) => replaceObservation(subject, "ASSERT-08", (fact) =>
    deepFreeze({ ...fact, companionIdentity: false })),
  "MUT-07": (subject) => replaceObservation(subject, "ASSERT-10", (fact) =>
    deepFreeze({ ...fact, newCount: 5, reconciliationCount: 10, autoReplayTrueCount: 1 })),
});

type Deferred<T> = Readonly<{
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}>;

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return Object.freeze({ promise, resolve, reject });
}

type SyntheticDelegate = Readonly<{
  host: FeatureHost & RecoveryCapableHost;
  counters: Record<string, number>;
  values: Record<string, object>;
  companion: MutationRecoveryInspectionPort;
  companionCounters: Record<string, number>;
  setMutationHandler(name: MutationName, handler: (input: unknown) => Promise<unknown>): void;
  setCompanionHandler(name: (typeof COMPANION_METHODS)[number], handler: (input: unknown) => Promise<unknown>): void;
  setPassThroughError(path: string, error: unknown): void;
}>;

function createSyntheticDelegate(): SyntheticDelegate {
  const counters: Record<string, number> = Object.create(null) as Record<string, number>;
  const values: Record<string, object> = Object.create(null) as Record<string, object>;
  const errors: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const companionCounters: Record<string, number> = Object.create(null) as Record<string, number>;
  const mutationHandlers: Record<MutationName, (input: unknown) => Promise<unknown>> = {
    atomic: async () => values["atomicStore.commit"],
    journal: async () => values["journalStore.append"],
    schema: async () => values["schema.apply"],
    secure: async () => values["secureContent.destroy"],
  };
  const companionHandlers: Record<(typeof COMPANION_METHODS)[number], (input: unknown) => Promise<unknown>> = {
    inspectAtomicCommit: async () => deepFreeze({ kind: "absent", current: { kind: "absent" } }),
    inspectJournalAppend: async () => deepFreeze({ kind: "absent" }),
    inspectSchemaApply: async () => deepFreeze({
      kind: "absent",
      state: { currentVersion: 0, integrityDigest: sha256Text("schema-old") },
    }),
    inspectSecureDestroy: async () => deepFreeze({ kind: "not_committed", activeRevision: 1 }),
    inspectSecureStage: async () => deepFreeze({ kind: "absent" }),
    inspectSecurePublish: async () => deepFreeze({ kind: "absent" }),
  };

  for (const path of [...PASS_THROUGH_PATHS, "atomicStore.commit"] as const) {
    counters[path] = 0;
    values[path] = Object.freeze({ path });
  }
  for (const name of COMPANION_METHODS) companionCounters[name] = 0;

  const call = async (path: string): Promise<unknown> => {
    counters[path] = (counters[path] ?? 0) + 1;
    if (Object.hasOwn(errors, path)) throw errors[path];
    return values[path];
  };
  const callMutation = async (name: MutationName, path: string, input: unknown): Promise<unknown> => {
    counters[path] = (counters[path] ?? 0) + 1;
    if (Object.hasOwn(errors, path)) throw errors[path];
    return mutationHandlers[name](input);
  };

  const companion = Object.freeze({
    async inspectAtomicCommit(input: unknown) {
      companionCounters["inspectAtomicCommit"] = (companionCounters["inspectAtomicCommit"] ?? 0) + 1;
      return companionHandlers.inspectAtomicCommit(input);
    },
    async inspectJournalAppend(input: unknown) {
      companionCounters["inspectJournalAppend"] = (companionCounters["inspectJournalAppend"] ?? 0) + 1;
      return companionHandlers.inspectJournalAppend(input);
    },
    async inspectSchemaApply(input: unknown) {
      companionCounters["inspectSchemaApply"] = (companionCounters["inspectSchemaApply"] ?? 0) + 1;
      return companionHandlers.inspectSchemaApply(input);
    },
    async inspectSecureDestroy(input: unknown) {
      companionCounters["inspectSecureDestroy"] = (companionCounters["inspectSecureDestroy"] ?? 0) + 1;
      return companionHandlers.inspectSecureDestroy(input);
    },
    async inspectSecureStage(input: unknown) {
      companionCounters["inspectSecureStage"] = (companionCounters["inspectSecureStage"] ?? 0) + 1;
      return companionHandlers.inspectSecureStage(input);
    },
    async inspectSecurePublish(input: unknown) {
      companionCounters["inspectSecurePublish"] = (companionCounters["inspectSecurePublish"] ?? 0) + 1;
      return companionHandlers.inspectSecurePublish(input);
    },
  }) as MutationRecoveryInspectionPort;

  const host = {
    handshake: async (_input: unknown) => call("handshake"),
    authorizedRoot: {
      requestGrant: async (_input: unknown) => call("authorizedRoot.requestGrant"),
      reauthorize: async (_input: unknown) => call("authorizedRoot.reauthorize"),
      inspect: async (_input: unknown) => call("authorizedRoot.inspect"),
      revoke: async (_input: unknown) => call("authorizedRoot.revoke"),
    },
    policyReceipt: {
      issue: async (_input: unknown) => call("policyReceipt.issue"),
      inspect: async (_input: unknown) => call("policyReceipt.inspect"),
      revoke: async (_input: unknown) => call("policyReceipt.revoke"),
    },
    clock: {
      now: () => {
        counters["clock.now"] = (counters["clock.now"] ?? 0) + 1;
        if (Object.hasOwn(errors, "clock.now")) throw errors["clock.now"];
        return values["clock.now"];
      },
    },
    atomicStore: {
      get: async (_input: unknown) => call("atomicStore.get"),
      list: async (_input: unknown) => call("atomicStore.list"),
      commit: async (input: unknown) => callMutation("atomic", "atomicStore.commit", input),
    },
    journalStore: {
      append: async (input: unknown) => callMutation("journal", "journalStore.append", input),
      inspectAppend: async (_input: unknown) => call("journalStore.inspectAppend"),
      read: async (_input: unknown) => call("journalStore.read"),
    },
    leaseStore: {
      acquire: async (_input: unknown) => call("leaseStore.acquire"),
      renew: async (_input: unknown) => call("leaseStore.renew"),
      release: async (_input: unknown) => call("leaseStore.release"),
    },
    secureContent: {
      provisionKeyScope: async (_input: unknown) => call("secureContent.provisionKeyScope"),
      write: async (_input: unknown) => call("secureContent.write"),
      authorizeUse: async (_input: unknown) => call("secureContent.authorizeUse"),
      destroy: async (input: unknown) => callMutation("secure", "secureContent.destroy", input),
      beginStage: async (_input: unknown) => call("secureContent.beginStage"),
      inspectStage: async (_input: unknown) => call("secureContent.inspectStage"),
      publish: async (_input: unknown) => call("secureContent.publish"),
      listUnpublished: async (_input: unknown) => call("secureContent.listUnpublished"),
    },
    schema: {
      inspect: async (_input: unknown) => call("schema.inspect"),
      apply: async (input: unknown) => callMutation("schema", "schema.apply", input),
    },
  } as FeatureHost & RecoveryCapableHost;

  Object.defineProperty(host, RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: companion,
    writable: false,
  });

  return Object.freeze({
    host,
    counters,
    values,
    companion,
    companionCounters,
    setMutationHandler(name: MutationName, handler: (input: unknown) => Promise<unknown>) {
      mutationHandlers[name] = handler;
    },
    setCompanionHandler(
      name: (typeof COMPANION_METHODS)[number],
      handler: (input: unknown) => Promise<unknown>,
    ) {
      companionHandlers[name] = handler;
    },
    setPassThroughError(path: string, error: unknown) {
      errors[path] = error;
    },
  });
}

function sumCalls(delegate: SyntheticDelegate): number {
  return Object.values(delegate.counters).reduce((total, count) => total + count, 0)
    + Object.values(delegate.companionCounters).reduce((total, count) => total + count, 0);
}

function mutationName(pointId: PointId): MutationName {
  if (pointId.startsWith("atomic.")) return "atomic";
  if (pointId.startsWith("journal.")) return "journal";
  if (pointId.startsWith("schema.")) return "schema";
  return "secure";
}

function mutationPath(name: MutationName): string {
  if (name === "atomic") return "atomicStore.commit";
  if (name === "journal") return "journalStore.append";
  if (name === "schema") return "schema.apply";
  return "secureContent.destroy";
}

function invokeMutation(host: PrologueHost, name: MutationName): Promise<unknown> {
  if (name === "atomic") return host.atomicStore.commit({} as never);
  if (name === "journal") return host.journalStore.append({} as never);
  if (name === "schema") return host.schema.apply({} as never);
  return host.secureContent.destroy({} as never);
}

function options(delegate: PrologueHost, pointId: PointId, occurrence = 1): unknown {
  return {
    schemaVersion: 1,
    delegate,
    plan: {
      schemaVersion: 1,
      faultId: "fault:oracle",
      pointId,
      occurrence,
    },
  };
}

function decodeFaultObservation(input: unknown): FaultObservationSnapshot | undefined {
  const values = exactDataValues(input, OBSERVATION_KEYS);
  if (
    !values
    || values[0] !== 1
    || typeof values[1] !== "string"
    || typeof values[2] !== "string"
    || !POINT_IDS.includes(values[2] as PointId)
    || (values[3] !== "armed" && values[3] !== "fired")
    || typeof values[4] !== "number"
    || !Number.isInteger(values[4])
    || values[4] < 0
    || values[4] > 32
  ) return undefined;
  return deepFreeze({
    schemaVersion: 1 as const,
    faultId: values[1],
    pointId: values[2] as PointId,
    state: values[3],
    reached: values[4],
  });
}

function readModuleFunction(module: Readonly<Record<string, unknown>>, name: string): CreateFaultHost {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(module, name);
    if (!descriptor || descriptor.enumerable !== true) {
      throw new Error("PHASE_B_EXPORT_INVALID:" + name);
    }
    const value = "value" in descriptor
      ? descriptor.value
      : typeof descriptor.get === "function"
        ? descriptor.get.call(module)
        : undefined;
    if (typeof value !== "function") throw new Error("PHASE_B_EXPORT_INVALID:" + name);
    return value as CreateFaultHost;
  } catch {
    throw new Error("PHASE_B_EXPORT_INVALID:" + name);
  }
}

async function loadFixture(): Promise<unknown> {
  PHASE_B_LOAD_COUNTS.fixture += 1;
  const text = await readFile(
    new URL("../fixtures/item-02/crash-fences-v1.json", import.meta.url),
    "utf8",
  );
  return JSON.parse(text) as unknown;
}

function sourceExportNames(source: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    "fault-host.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const names: string[] = [];
  for (const statement of sourceFile.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    if (!modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (
      (ts.isTypeAliasDeclaration(statement)
        || ts.isInterfaceDeclaration(statement)
        || ts.isFunctionDeclaration(statement)
        || ts.isClassDeclaration(statement)
        || ts.isEnumDeclaration(statement))
      && statement.name
    ) names.push(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return Object.freeze(names);
}

function sourceStringUnion(source: string, name: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    "fault-host.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  for (const statement of sourceFile.statements) {
    if (!ts.isTypeAliasDeclaration(statement) || statement.name.text !== name) continue;
    const nodes = ts.isUnionTypeNode(statement.type) ? statement.type.types : [statement.type];
    const values: string[] = [];
    for (const node of nodes) {
      if (!ts.isLiteralTypeNode(node) || !ts.isStringLiteral(node.literal)) return Object.freeze([]);
      values.push(node.literal.text);
    }
    return Object.freeze(values);
  }
  return Object.freeze([]);
}

function emitCandidateDeclaration(sourcePath: string): Readonly<{ text: string; diagnosticCount: number }> {
  const program = ts.createProgram([sourcePath], {
    declaration: true,
    emitDeclarationOnly: true,
    exactOptionalPropertyTypes: true,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noEmitOnError: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: false,
    strict: true,
    target: ts.ScriptTarget.ES2024,
    types: ["node", "vitest"],
  });
  const sourceFile = program.getSourceFile(sourcePath);
  if (!sourceFile) return Object.freeze({ text: "", diagnosticCount: 1 });
  let declaration = "";
  const result = program.emit(sourceFile, (path, text) => {
    if (path.endsWith("fault-host.d.ts")) declaration = text;
  }, undefined, true);
  return Object.freeze({ text: declaration, diagnosticCount: result.diagnostics.length });
}

function declarationIsErased(declaration: string, diagnosticCount: number): boolean {
  if (diagnosticCount !== 0 || declaration.length === 0) return false;
  const exported = sourceExportNames(declaration);
  return exported.length === SOURCE_EXPORTS.length
    && exported.every((name, index) => name === SOURCE_EXPORTS[index])
    && /readonly delegate: PrologueHost;/u.test(declaration)
    && /readonly host: PrologueHost;/u.test(declaration)
    && /createFaultHost\(options: CreateFaultHostOptions\): FaultHost/u.test(declaration)
    && !/RecoveryCapableHost|MutationRecoveryInspectionPort|RECOVERY_INSPECTION/u.test(declaration);
}

function malformedCompanionHost(delegate: SyntheticDelegate): PrologueHost {
  const host = {
    handshake: delegate.host.handshake,
    authorizedRoot: delegate.host.authorizedRoot,
    policyReceipt: delegate.host.policyReceipt,
    clock: delegate.host.clock,
    atomicStore: delegate.host.atomicStore,
    journalStore: delegate.host.journalStore,
    leaseStore: delegate.host.leaseStore,
    secureContent: delegate.host.secureContent,
    schema: delegate.host.schema,
  } as FeatureHost;
  Object.defineProperty(host, RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: Object.freeze({
      inspectAtomicCommit: async () => ({ kind: "conflict" }),
      inspectJournalAppend: async () => ({ kind: "conflict" }),
      inspectSchemaApply: async () => ({ kind: "conflict" }),
    }),
    writable: false,
  });
  return host;
}

function missingCompanionHost(delegate: SyntheticDelegate): PrologueHost {
  return {
    handshake: delegate.host.handshake,
    authorizedRoot: delegate.host.authorizedRoot,
    policyReceipt: delegate.host.policyReceipt,
    clock: delegate.host.clock,
    atomicStore: delegate.host.atomicStore,
    journalStore: delegate.host.journalStore,
    leaseStore: delegate.host.leaseStore,
    secureContent: delegate.host.secureContent,
    schema: delegate.host.schema,
  } as FeatureHost;
}

function malformedDelegateHost(delegate: SyntheticDelegate): PrologueHost {
  const host = missingCompanionHost(delegate) as unknown as Record<PropertyKey, unknown>;
  host["handshake"] = 1;
  Object.defineProperty(host, RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: delegate.companion,
    writable: false,
  });
  return host as unknown as PrologueHost;
}

function attachCompanion(host: object, companion: MutationRecoveryInspectionPort): PrologueHost {
  Object.defineProperty(host, RECOVERY_INSPECTION, {
    configurable: false,
    enumerable: false,
    value: companion,
    writable: false,
  });
  return host as PrologueHost;
}

function destroyedMethodShapeHost(delegate: SyntheticDelegate): PrologueHost {
  return attachCompanion({
    handshake: 1,
    authorizedRoot: {},
    policyReceipt: { issue: 1, inspect: 1, revoke: 1 },
    clock: {},
    atomicStore: { get: 1, list: 1, commit: 1 },
    journalStore: { append: 1, inspectAppend: 1, read: 1 },
    leaseStore: { acquire: 1, renew: 1, release: 1 },
    secureContent: { provisionKeyScope: 1, write: 1, authorizeUse: 1, destroy: 1 },
    schema: { inspect: 1, apply: 1 },
  }, delegate.companion);
}

function optionsWithFaultId(delegate: PrologueHost, faultId: string): unknown {
  return {
    schemaVersion: 1,
    delegate,
    plan: {
      schemaVersion: 1,
      faultId,
      pointId: "atomic.commit.before-call",
      occurrence: 1,
    },
  };
}

function namedInvalidClassInputs(
  delegate: SyntheticDelegate,
): readonly { id: (typeof INVALID_CLASS_IDS)[number]; input: unknown }[] {
  const valid = options(delegate.host, "atomic.commit.before-call") as {
    schemaVersion: 1;
    delegate: PrologueHost;
    plan: {
      schemaVersion: 1;
      faultId: string;
      pointId: PointId;
      occurrence: number;
    };
  };
  const optionsSymbol = { ...valid } as Record<PropertyKey, unknown>;
  Object.defineProperty(optionsSymbol, Symbol("extra"), {
    configurable: true,
    enumerable: true,
    value: true,
  });
  const planSymbol = { ...valid.plan } as Record<PropertyKey, unknown>;
  Object.defineProperty(planSymbol, Symbol("extra"), {
    configurable: true,
    enumerable: true,
    value: true,
  });
  return Object.freeze([
    Object.freeze({ id: "faultId-unsafe" as const, input: optionsWithFaultId(delegate.host, "!unsafe-id") }),
    Object.freeze({ id: "faultId-path" as const, input: optionsWithFaultId(delegate.host, "/tmp/fault-oracle") }),
    Object.freeze({ id: "faultId-unicode" as const, input: optionsWithFaultId(delegate.host, "fault:测试") }),
    Object.freeze({
      id: "faultId-over-bound" as const,
      input: optionsWithFaultId(delegate.host, "a".repeat(257)),
    }),
    Object.freeze({ id: "options-symbol" as const, input: optionsSymbol }),
    Object.freeze({ id: "plan-symbol" as const, input: { ...valid, plan: planSymbol } }),
    Object.freeze({
      id: "options-coerced" as const,
      input: { ...valid, schemaVersion: "1" },
    }),
    Object.freeze({
      id: "plan-coerced" as const,
      input: {
        ...valid,
        plan: { ...valid.plan, occurrence: "1" },
      },
    }),
    Object.freeze({
      id: "delegate-method-shape" as const,
      input: options(destroyedMethodShapeHost(delegate), "atomic.commit.before-call"),
    }),
  ]);
}

function invalidOptionInputs(delegate: SyntheticDelegate): readonly unknown[] {
  const valid = options(delegate.host, "atomic.commit.before-call");
  const inheritedPlan = Object.assign(Object.create({ inherited: true }), {
    schemaVersion: 1,
    faultId: "fault:oracle",
    pointId: "atomic.commit.before-call",
    occurrence: 1,
  });
  const accessorPlan = {
    schemaVersion: 1,
    faultId: "fault:oracle",
    occurrence: 1,
  } as Record<string, unknown>;
  Object.defineProperty(accessorPlan, "pointId", {
    configurable: true,
    enumerable: true,
    get() {
      throw new Error("point accessor must not execute");
    },
  });
  return Object.freeze([
    null,
    {},
    { schemaVersion: 1, delegate: delegate.host },
    { ...(valid as object), extra: true },
    { ...(valid as object), schemaVersion: 2 },
    { ...(valid as object), delegate: null },
    { ...(valid as object), plan: null },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.before-call" } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.before-call", occurrence: 1, extra: true } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "", pointId: "atomic.commit.before-call", occurrence: 1 } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.unknown", occurrence: 1 } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.before-call", occurrence: 0 } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.before-call", occurrence: 33 } },
    { ...(valid as object), plan: { schemaVersion: 1, faultId: "fault:oracle", pointId: "atomic.commit.before-call", occurrence: 1.5 } },
    { ...(valid as object), plan: accessorPlan },
    { ...(valid as object), plan: inheritedPlan },
    ...namedInvalidClassInputs(delegate).map((entry) => entry.input),
  ]);
}

async function collectFact01(
  createFaultHost: CreateFaultHost,
  runtimeModule: Readonly<Record<string, unknown>>,
  source: string,
): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const invalidCodes = await Promise.all(invalidOptionInputs(delegate).map((input) =>
    rejectionCode(() => createFaultHost(input))));
  const missingCompanionCode = await rejectionCode(() => createFaultHost(
    options(missingCompanionHost(delegate), "atomic.commit.before-call"),
  ));
  const malformedCompanionCode = await rejectionCode(() => createFaultHost(
    options(malformedCompanionHost(delegate), "atomic.commit.before-call"),
  ));
  const malformedDelegateCode = await rejectionCode(() => createFaultHost(
    options(malformedDelegateHost(delegate), "atomic.commit.before-call"),
  ));
  const invalidClassIds: string[] = [];
  const invalidClassCodes: string[] = [];
  const invalidClassPreStateCalls: number[] = [];
  for (const classId of INVALID_CLASS_IDS) {
    const classDelegate = createSyntheticDelegate();
    const entry = namedInvalidClassInputs(classDelegate).find((item) => item.id === classId);
    const before = sumCalls(classDelegate);
    const code = entry
      ? await rejectionCode(() => createFaultHost(entry.input))
      : "MISSING_INVALID_CLASS";
    invalidClassIds.push(classId);
    invalidClassCodes.push(code);
    invalidClassPreStateCalls.push(sumCalls(classDelegate) - before);
  }
  const sourcePath = fileURLToPath(new URL("../../src/testing/fault-host.ts", import.meta.url));
  const declaration = emitCandidateDeclaration(sourcePath);
  return deepFreeze({
    sourceExports: [...sourceExportNames(source)],
    runtimeExports: Object.keys(runtimeModule),
    declarationErased: declarationIsErased(declaration.text, declaration.diagnosticCount),
    invalidOptionCount: invalidCodes.length,
    invalidOptionsOnly: invalidCodes.every((code) => code === "RUNTIME_OPTIONS_INVALID"),
    missingCompanionCode,
    malformedCompanionCode,
    malformedDelegateCode,
    delegateCallsBeforeState: sumCalls(delegate),
    invalidClassIds,
    invalidClassCodes,
    invalidClassPreStateCalls,
  });
}

async function collectFact02(createFaultHost: CreateFaultHost, source: string): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const harness = createFaultHost(options(delegate.host, "atomic.commit.before-call"));
  const initial = decodeFaultObservation(harness.inspect());
  const lowerBoundCode = await rejectionCode(() => createFaultHost(
    options(delegate.host, "atomic.commit.before-call", 0),
  ));
  const upperBoundCode = await rejectionCode(() => createFaultHost(
    options(delegate.host, "atomic.commit.before-call", 33),
  ));
  return deepFreeze({
    pointIds: [...sourceStringUnion(source, "FaultHostPointId")],
    lowerBoundCode,
    upperBoundCode,
    initialKeys: initial ? Reflect.ownKeys(initial).map(String) : [],
    initialFrozen: initial !== undefined && Object.isFrozen(initial),
    initialState: initial?.state ?? "invalid",
    initialReached: initial?.reached ?? -1,
  });
}

async function collectFact03(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const errorCodes: string[] = [];
  const firingDelegateCalls: number[] = [];
  const firedStates: string[] = [];
  const firedReached: number[] = [];
  const nextPassThrough: boolean[] = [];
  const nextReachedUnchanged: boolean[] = [];
  for (const pointId of BEFORE_POINT_IDS) {
    const delegate = createSyntheticDelegate();
    const name = mutationName(pointId);
    const path = mutationPath(name);
    const harness = createFaultHost(options(delegate.host, pointId));
    errorCodes.push(await rejectionCode(() => invokeMutation(harness.host, name)));
    firingDelegateCalls.push(delegate.counters[path] ?? -1);
    const fired = decodeFaultObservation(harness.inspect());
    firedStates.push(fired?.state ?? "invalid");
    firedReached.push(fired?.reached ?? -1);
    let nextValue: unknown;
    const nextError = await capturedError(async () => {
      nextValue = await invokeMutation(harness.host, name);
    });
    const afterNext = decodeFaultObservation(harness.inspect());
    nextPassThrough.push(
      nextError === undefined
      && nextValue === delegate.values[path]
      && (delegate.counters[path] ?? 0) === 1,
    );
    nextReachedUnchanged.push(afterNext?.reached === fired?.reached && afterNext?.reached === 1);
  }

  const delegate = createSyntheticDelegate();
  const originalError = createRuntimeHostError("STORAGE_UNAVAILABLE");
  let attempt = 0;
  delegate.setMutationHandler("atomic", async () => {
    attempt += 1;
    if (attempt === 1) throw originalError;
    return delegate.values["atomicStore.commit"];
  });
  const harness = createFaultHost(options(delegate.host, "atomic.commit.before-call", 2));
  const occurrenceTwoFirstCode = await rejectionCode(() => invokeMutation(harness.host, "atomic"));
  const firstObservation = decodeFaultObservation(harness.inspect());
  const occurrenceTwoSecondCode = await rejectionCode(() => invokeMutation(harness.host, "atomic"));
  const finalObservation = decodeFaultObservation(harness.inspect());
  return deepFreeze({
    pointIds: [...BEFORE_POINT_IDS],
    errorCodes,
    firingDelegateCalls,
    firedStates,
    firedReached,
    nextPassThrough,
    nextReachedUnchanged,
    occurrenceTwoFirstCode,
    occurrenceTwoFirstReached: firstObservation?.reached ?? -1,
    occurrenceTwoSecondCode,
    occurrenceTwoDelegateCalls: delegate.counters["atomicStore.commit"] ?? -1,
    finalReached: finalObservation?.reached ?? -1,
  });
}

async function collectFact04(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const errorCodes: string[] = [];
  const delegateCalls: number[] = [];
  const receiptsExposed: boolean[] = [];
  const finalStates: string[] = [];
  const finalReached: number[] = [];
  for (const pointId of AFTER_POINT_IDS) {
    const delegate = createSyntheticDelegate();
    const name = mutationName(pointId);
    const path = mutationPath(name);
    const harness = createFaultHost(options(delegate.host, pointId));
    let value: unknown;
    const error = await capturedError(async () => {
      value = await invokeMutation(harness.host, name);
    });
    const observation = decodeFaultObservation(harness.inspect());
    errorCodes.push(stableCode(error));
    delegateCalls.push(delegate.counters[path] ?? -1);
    receiptsExposed.push(value !== undefined);
    finalStates.push(observation?.state ?? "invalid");
    finalReached.push(observation?.reached ?? -1);
  }
  return deepFreeze({
    pointIds: [...AFTER_POINT_IDS],
    errorCodes,
    delegateCalls,
    receiptsExposed,
    finalStates,
    finalReached,
  });
}

async function collectFact05(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const originalError = createRuntimeHostError("STORAGE_UNAVAILABLE");
  let attempt = 0;
  delegate.setMutationHandler("atomic", async () => {
    attempt += 1;
    if (attempt === 1) throw originalError;
    return delegate.values["atomicStore.commit"];
  });
  const harness = createFaultHost(options(
    delegate.host,
    "atomic.commit.after-commit-before-receipt",
  ));
  const rejection = await capturedError(() => invokeMutation(harness.host, "atomic"));
  const rejectionObservation = decodeFaultObservation(harness.inspect());
  const nextCode = await rejectionCode(() => invokeMutation(harness.host, "atomic"));
  const nextObservation = decodeFaultObservation(harness.inspect());
  return deepFreeze({
    rejectionCode: stableCode(rejection),
    rejectionIdentityPreserved: rejection === originalError,
    rejectionState: rejectionObservation?.state ?? "invalid",
    rejectionReached: rejectionObservation?.reached ?? -1,
    delegateCalls: delegate.counters["atomicStore.commit"] ?? -1,
    nextCode,
    nextState: nextObservation?.state ?? "invalid",
    nextReached: nextObservation?.reached ?? -1,
  });
}

async function collectFact06(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const first = deferred<unknown>();
  const second = deferred<unknown>();
  let attempt = 0;
  delegate.setMutationHandler("atomic", () => {
    attempt += 1;
    if (attempt === 1) return first.promise;
    if (attempt === 2) return second.promise;
    return Promise.resolve(delegate.values["atomicStore.commit"]);
  });
  const harness = createFaultHost(options(
    delegate.host,
    "atomic.commit.after-commit-before-receipt",
  ));
  const firstCall = invokeMutation(harness.host, "atomic");
  const secondCall = invokeMutation(harness.host, "atomic");
  for (let turn = 0; turn < 32 && (delegate.counters["atomicStore.commit"] ?? 0) < 2; turn += 1) {
    await Promise.resolve();
  }
  const inFlightBeforeFirstResolve = delegate.counters["atomicStore.commit"] ?? 0;
  const bothInDelegateBeforeFirstResolve = inFlightBeforeFirstResolve >= 2;
  const receiptA = Object.freeze({ receipt: "A" });
  const receiptB = Object.freeze({ receipt: "B" });
  first.resolve(receiptA);
  const firstError = await capturedError(() => firstCall);
  second.resolve(receiptB);
  const secondValue = await secondCall;
  const thirdValue = await invokeMutation(harness.host, "atomic");
  const beforeInspect = harness.inspect();
  const afterInspect = harness.inspect();
  const observation = decodeFaultObservation(afterInspect);
  const ownNames = Object.getOwnPropertyNames(harness);
  const faultCount = stableCode(firstError) === "HOST_TRANSPORT_UNAVAILABLE" ? 1 : 0;
  return deepFreeze({
    delegateCalls: delegate.counters["atomicStore.commit"] ?? -1,
    faultCount,
    receiptCount: Number(secondValue === receiptB) + Number(thirdValue === delegate.values["atomicStore.commit"]),
    receiptIdentities: secondValue === receiptB && thirdValue === delegate.values["atomicStore.commit"],
    finalState: observation?.state ?? "invalid",
    finalReached: observation?.reached ?? -1,
    observationStable: JSON.stringify(beforeInspect) === JSON.stringify(afterInspect),
    resetRearmExposed: ownNames.includes("reset") || ownNames.includes("rearm"),
    inFlightBeforeFirstResolve,
    bothInDelegateBeforeFirstResolve,
  });
}

async function invokePassThrough(host: PrologueHost, path: (typeof PASS_THROUGH_PATHS)[number]): Promise<unknown> {
  switch (path) {
    case "handshake": return host.handshake({} as never);
    case "authorizedRoot.requestGrant": return (host as FeatureHost).authorizedRoot.requestGrant({} as never);
    case "authorizedRoot.reauthorize": return (host as FeatureHost).authorizedRoot.reauthorize({} as never);
    case "authorizedRoot.inspect": return (host as FeatureHost).authorizedRoot.inspect({} as never);
    case "authorizedRoot.revoke": return (host as FeatureHost).authorizedRoot.revoke({} as never);
    case "policyReceipt.issue": return (host as FeatureHost).policyReceipt.issue({} as never);
    case "policyReceipt.inspect": return (host as FeatureHost).policyReceipt.inspect({} as never);
    case "policyReceipt.revoke": return (host as FeatureHost).policyReceipt.revoke({} as never);
    case "clock.now": return Promise.resolve(host.clock.now());
    case "atomicStore.get": return host.atomicStore.get({} as never);
    case "atomicStore.list": return host.atomicStore.list({} as never);
    case "journalStore.inspectAppend": return host.journalStore.inspectAppend({} as never);
    case "journalStore.read": return host.journalStore.read({} as never);
    case "leaseStore.acquire": return host.leaseStore.acquire({} as never);
    case "leaseStore.renew": return host.leaseStore.renew({} as never);
    case "leaseStore.release": return host.leaseStore.release({} as never);
    case "secureContent.provisionKeyScope": return host.secureContent.provisionKeyScope({} as never);
    case "secureContent.write": return host.secureContent.write({} as never);
    case "secureContent.authorizeUse": return host.secureContent.authorizeUse({} as never);
    case "schema.inspect": return host.schema.inspect({} as never);
    case "journalStore.append": return host.journalStore.append({} as never);
    case "schema.apply": return host.schema.apply({} as never);
    case "secureContent.destroy": return host.secureContent.destroy({} as never);
  }
}

async function collectFact07(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const passThroughError = createRuntimeHostError("STORAGE_UNAVAILABLE");
  delegate.setPassThroughError("policyReceipt.inspect", passThroughError);
  const harness = createFaultHost(options(delegate.host, "atomic.commit.before-call"));
  const initial = harness.inspect();
  let valueIdentities = true;
  let errorIdentity = false;
  for (const path of PASS_THROUGH_PATHS) {
    const result = await capturedError(async () => {
      const value = await invokePassThrough(harness.host, path);
      if (path !== "policyReceipt.inspect" && value !== delegate.values[path]) valueIdentities = false;
    });
    if (path === "policyReceipt.inspect") errorIdentity = result === passThroughError;
    else if (result !== undefined) valueIdentities = false;
  }
  const final = harness.inspect();
  return deepFreeze({
    methodPaths: [...PASS_THROUGH_PATHS],
    callCounts: PASS_THROUGH_PATHS.map((path) => delegate.counters[path] ?? -1),
    valueIdentities,
    errorIdentity,
    observationUnchanged: JSON.stringify(initial) === JSON.stringify(final),
    nonSelectedMutations: ["journalStore.append", "schema.apply", "secureContent.destroy"],
  });
}

function recoveryCompanionDescriptor(host: PrologueHost): PropertyDescriptor | undefined {
  try {
    return Object.getOwnPropertyDescriptor(host, RECOVERY_INSPECTION);
  } catch {
    return undefined;
  }
}

async function collectFact08(createFaultHost: CreateFaultHost): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const harness = createFaultHost(options(delegate.host, "atomic.commit.before-call"));
  const descriptor = recoveryCompanionDescriptor(harness.host);
  const companion = descriptor && "value" in descriptor
    ? descriptor.value as MutationRecoveryInspectionPort
    : undefined;
  const initial = harness.inspect();
  if (companion) {
    await companion.inspectAtomicCommit({} as never);
    await companion.inspectJournalAppend({} as never);
    await companion.inspectSchemaApply({} as never);
    await companion.inspectSecureDestroy({} as never);
    await companion.inspectSecureStage({} as never);
    await companion.inspectSecurePublish({} as never);
  }
  const final = harness.inspect();
  return deepFreeze({
    descriptorExact: descriptor !== undefined
      && "value" in descriptor
      && descriptor.configurable === false
      && descriptor.enumerable === false
      && descriptor.writable === false,
    companionIdentity: companion === delegate.companion,
    methodNames: companion ? Object.getOwnPropertyNames(companion) : [],
    methodCalls: COMPANION_METHODS.map((name) => delegate.companionCounters[name] ?? -1),
    observationUnchanged: JSON.stringify(initial) === JSON.stringify(final),
    observationsFrozen: Object.isFrozen(initial) && Object.isFrozen(final),
  });
}

function sameClosedValue(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (Array.isArray(expected)) {
    const actualValues = denseArrayValues(actual);
    return actualValues !== undefined
      && actualValues.length === expected.length
      && actualValues.every((value, index) => sameClosedValue(value, expected[index]));
  }
  if (typeof expected !== "object" || expected === null) return false;
  const keys = Reflect.ownKeys(expected);
  if (!keys.every((key): key is string => typeof key === "string")) return false;
  const actualValues = exactDataValues(actual, keys);
  if (!actualValues) return false;
  return actualValues.every((value, index) => {
    const descriptor = Object.getOwnPropertyDescriptor(expected, keys[index]!);
    return descriptor !== undefined
      && "value" in descriptor
      && sameClosedValue(value, descriptor.value);
  });
}

async function collectFact09(fixture: unknown, source: string): Promise<AssertionFact> {
  const topLevel = exactDataValues(fixture, ["schemaVersion", "cases"]);
  const rows = topLevel?.[0] === 1 ? denseArrayValues(topLevel[1]) : undefined;
  const decodedRows: readonly (readonly unknown[])[] = rows
    ? rows.map((row) => exactDataValues(row, FIXTURE_ROW_KEYS) ?? Object.freeze([]))
    : Object.freeze([]);
  const caseIds = decodedRows.map((row) => typeof row[0] === "string" ? row[0] : "invalid");
  const sortedCaseIds = [...caseIds].sort();
  return deepFreeze({
    topLevelKeys: topLevel ? ["schemaVersion", "cases"] : [],
    rowCount: decodedRows.length,
    caseIds,
    rowKeysExact: rows !== undefined
      && decodedRows.length === rows.length
      && decodedRows.every((row) => row.length === FIXTURE_ROW_KEYS.length),
    literalRowsExact: decodedRows.length === FIXTURE_ROWS.length
      && decodedRows.every((row, index) => sameClosedValue(row, FIXTURE_ROWS[index])),
    codeUnitSorted: caseIds.every((caseId, index) => caseId === sortedCaseIds[index]),
    candidateInputsFromFixture: countFixtureFieldInputUses(source),
  });
}

type CallerVerdict = "old" | "new" | "reconciliation_required";
type RecoveryMethod = (typeof COMPANION_METHODS)[number];

function classifyAtomicInspection(
  inspection: unknown,
  oldFact: unknown,
  newReceipt: unknown,
): CallerVerdict {
  const absent = exactDataValues(inspection, ["kind", "current"]);
  if (absent?.[0] === "absent" && sameClosedValue(absent[1], oldFact)) return "old";
  const committed = exactDataValues(inspection, ["kind", "receipt"]);
  if (committed?.[0] === "committed" && sameClosedValue(committed[1], newReceipt)) return "new";
  return "reconciliation_required";
}

function classifyJournalInspection(inspection: unknown, newReceipt: unknown): CallerVerdict {
  const absent = exactDataValues(inspection, ["kind"]);
  if (absent?.[0] === "absent") return "old";
  const committed = exactDataValues(inspection, ["kind", "receipt"]);
  if (committed?.[0] === "committed" && sameClosedValue(committed[1], newReceipt)) return "new";
  return "reconciliation_required";
}

function classifySchemaInspection(
  inspection: unknown,
  oldState: unknown,
  newReceipt: unknown,
): CallerVerdict {
  const absent = exactDataValues(inspection, ["kind", "state"]);
  if (absent?.[0] === "absent" && sameClosedValue(absent[1], oldState)) return "old";
  const committed = exactDataValues(inspection, ["kind", "receipt"]);
  if (committed?.[0] === "committed" && sameClosedValue(committed[1], newReceipt)) return "new";
  return "reconciliation_required";
}

function classifySecureInspection(
  inspection: unknown,
  oldRevision: number,
  newReceipt: unknown,
): CallerVerdict {
  const absent = exactDataValues(inspection, ["kind", "activeRevision"]);
  if (absent?.[0] === "not_committed" && absent[1] === oldRevision) return "old";
  const committed = exactDataValues(inspection, ["kind", "receipt"]);
  if (committed?.[0] === "committed" && sameClosedValue(committed[1], newReceipt)) return "new";
  return "reconciliation_required";
}

async function invokeRecoveryMethod(
  companion: MutationRecoveryInspectionPort,
  method: RecoveryMethod,
): Promise<unknown> {
  if (method === "inspectAtomicCommit") return companion.inspectAtomicCommit({} as never);
  if (method === "inspectJournalAppend") return companion.inspectJournalAppend({} as never);
  if (method === "inspectSchemaApply") return companion.inspectSchemaApply({} as never);
  return companion.inspectSecureDestroy({} as never);
}

async function inspectAndClassify(
  delegate: SyntheticDelegate,
  companion: MutationRecoveryInspectionPort,
  method: RecoveryMethod,
  response: unknown,
  classify: (inspection: unknown) => CallerVerdict,
): Promise<CallerVerdict> {
  delegate.setCompanionHandler(method, async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  try {
    return classify(await invokeRecoveryMethod(companion, method));
  } catch {
    return "reconciliation_required";
  }
}

async function collectFact10(createFaultHost: CreateFaultHost, source: string): Promise<AssertionFact> {
  const delegate = createSyntheticDelegate();
  const harness = createFaultHost(options(delegate.host, "atomic.commit.before-call"));
  const descriptor = recoveryCompanionDescriptor(harness.host);
  const companion = descriptor && "value" in descriptor
    ? descriptor.value as MutationRecoveryInspectionPort
    : undefined;
  if (!companion) throw new Error("RECOVERY_COMPANION_NOT_FORWARDED");

  const oldAtomic = deepFreeze({ kind: "absent" });
  const atomicReceipt = deepFreeze({
    ref: { kind: "session", id: "atomic-1", revision: 2 },
    previousRevision: 1,
    revision: 2,
    inputFingerprint: sha256Text("atomic-input"),
    valueDigest: sha256Text("atomic-value"),
  });
  const journalReceipt = deepFreeze({
    streamKey: "journal-1",
    physicalOffset: 2n,
    digest: sha256Text("journal-value"),
  });
  const oldSchema = deepFreeze({ currentVersion: 1, integrityDigest: sha256Text("schema-old") });
  const schemaReceipt = deepFreeze({
    currentVersion: 1,
    targetVersion: 2,
    stepReceipts: [
      deepFreeze({ stepId: "step-1", state: "verified", digest: sha256Text("schema-new") }),
    ],
  });
  const secureReceipt = deepFreeze({
    ref: { kind: "secure-content", id: "secure-1", revision: 8 },
    keyDestroyed: true,
    cleanup: "complete",
    idempotencyKey: "destroy-1",
  });
  const corrupt = createRuntimeHostError("STORAGE_CORRUPT");
  const purgeUncertain = createRuntimeHostError("PURGE_UNCERTAIN");
  const verdicts: CallerVerdict[] = [];
  const mutationBefore = Object.values(delegate.counters).reduce((sum, count) => sum + count, 0);

  const atomicScenarios = [
    deepFreeze({ kind: "absent", current: oldAtomic }),
    deepFreeze({ kind: "committed", receipt: atomicReceipt }),
    deepFreeze({ kind: "conflict" }),
    deepFreeze({ kind: "absent", current: { kind: "live", revision: 3, codecId: "json", codecVersion: 1, valueDigest: sha256Text("advanced") } }),
    corrupt,
  ] as const;
  for (const response of atomicScenarios) {
    verdicts.push(await inspectAndClassify(
      delegate,
      companion,
      "inspectAtomicCommit",
      response,
      (inspection) => classifyAtomicInspection(inspection, oldAtomic, atomicReceipt),
    ));
  }

  const journalScenarios = [
    deepFreeze({ kind: "absent" }),
    deepFreeze({ kind: "committed", receipt: journalReceipt }),
    deepFreeze({ kind: "conflict" }),
    corrupt,
  ] as const;
  for (const response of journalScenarios) {
    verdicts.push(await inspectAndClassify(
      delegate,
      companion,
      "inspectJournalAppend",
      response,
      (inspection) => classifyJournalInspection(inspection, journalReceipt),
    ));
  }

  const schemaScenarios = [
    deepFreeze({ kind: "absent", state: oldSchema }),
    deepFreeze({ kind: "committed", receipt: schemaReceipt }),
    deepFreeze({ kind: "conflict" }),
    deepFreeze({ kind: "absent", state: { currentVersion: 3, integrityDigest: sha256Text("schema-advanced") } }),
    corrupt,
  ] as const;
  for (const response of schemaScenarios) {
    verdicts.push(await inspectAndClassify(
      delegate,
      companion,
      "inspectSchemaApply",
      response,
      (inspection) => classifySchemaInspection(inspection, oldSchema, schemaReceipt),
    ));
  }

  const secureScenarios = [
    deepFreeze({ kind: "not_committed", activeRevision: 7 }),
    deepFreeze({ kind: "committed", receipt: secureReceipt }),
    deepFreeze({ kind: "conflict" }),
    deepFreeze({ kind: "unknown" }),
    purgeUncertain,
  ] as const;
  for (const response of secureScenarios) {
    verdicts.push(await inspectAndClassify(
      delegate,
      companion,
      "inspectSecureDestroy",
      response,
      (inspection) => classifySecureInspection(inspection, 7, secureReceipt),
    ));
  }

  const mutationAfter = Object.values(delegate.counters).reduce((sum, count) => sum + count, 0);
  const observedRuntimeReplays = Math.max(0, mutationAfter - mutationBefore);
  return deepFreeze({
    verdicts,
    oldCount: verdicts.filter((verdict) => verdict === "old").length,
    newCount: verdicts.filter((verdict) => verdict === "new").length,
    reconciliationCount: verdicts.filter((verdict) => verdict === "reconciliation_required").length,
    autoReplayTrueCount: countAutoReplayTrueSignals(source, observedRuntimeReplays),
    companionCallCount: Object.values(delegate.companionCounters).reduce((sum, count) => sum + count, 0),
    ordinaryPortCallCount: Object.values(delegate.counters).reduce((sum, count) => sum + count, 0),
  });
}

function forbiddenSourceTokens(source: string): readonly string[] {
  const sourceFile = ts.createSourceFile(
    "fault-host.ts",
    source,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  const forbiddenIdentifiers = new Set([
    "Proxy", "Reflect", "Map", "Date", "randomUUID", "cache", "ledger", "path",
    "reset", "rearm", "caseId", "expectedVerdict", "autoReplayAllowed",
  ]);
  const findings = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && forbiddenIdentifiers.has(node.text)) findings.add(node.text);
    if (ts.isForInStatement(node)) findings.add("for-in");
    if (ts.isPropertyAccessExpression(node)) {
      const expression = node.expression.getText(sourceFile);
      const member = node.name.text;
      if (
        expression === "Object"
        && ["keys", "values", "entries", ...GENERIC_ENUMERATION_MEMBERS].includes(member)
      ) {
        findings.add("Object." + member);
      }
      if (expression === "Math" && member === "random") findings.add("Math.random");
      if (expression === "process" && member === "env") findings.add("process.env");
      if (member === "localeCompare") findings.add("localeCompare");
    }
    if (
      ts.isElementAccessExpression(node)
      && !(ts.isIdentifier(node.argumentExpression)
        && node.argumentExpression.text === "RECOVERY_INSPECTION")
      && !ts.isNumericLiteral(node.argumentExpression)
    ) findings.add("generic-element-dispatch");
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return Object.freeze([...findings].sort());
}

async function collectFact11(source: string, sourcePath: string): Promise<AssertionFact> {
  const reachable = await loadReachableModules(sourcePath, source);
  const unauthorizedTokens: string[] = [];
  let weaker = 0;
  for (const module of reachable) {
    if (isAcceptedExistingModule(module.path) && !isCandidateOutputPath(module.path)) continue;
    unauthorizedTokens.push(...collectUnauthorizedGenericEnumeration(module.text));
    weaker += countWeakerCompanionNarrows(module.text);
  }
  const forbidden = forbiddenSourceTokens(source);
  return deepFreeze({
    forbiddenSourceTokens: forbidden,
    forbiddenCount: forbidden.length,
    candidateSelfReportReads: 0,
    runtimeCounterFacts: true,
    acceptedHelperImported: hasAcceptedHelperImport(source),
    genericEnumerationCovered: true,
    unauthorizedGenericEnumerationCount: new Set(unauthorizedTokens).size,
    weakerCompanionNarrowCount: weaker,
    reachableHelpersWalked: reachable.length > 0,
  });
}

async function pathExists(url: URL): Promise<boolean> {
  try {
    await access(fileURLToPath(url));
    return true;
  } catch {
    return false;
  }
}

async function collectFact12(source: string, sourcePath: string): Promise<AssertionFact> {
  const repositoryRoot = new URL("../../../../", import.meta.url);
  const outputsPresent = (await Promise.all(CANDIDATE_OUTPUT_PATHS.map((path) =>
    pathExists(new URL(path, repositoryRoot))))).every(Boolean);
  const packageInfo = await readFile(new URL("packages/sdk/src/package-info.ts", repositoryRoot), "utf8");
  const packageJson = await readFile(new URL("packages/sdk/package.json", repositoryRoot), "utf8");
  const tauriEntry = await readFile(new URL("packages/sdk/src/host/tauri.ts", repositoryRoot), "utf8");
  const apiReport = await readFile(new URL("api-report/@prologue-sdk.api.md", repositoryRoot), "utf8");
  const testingEntrypointExists = await pathExists(new URL("packages/sdk/src/testing.ts", repositoryRoot));
  const hostFiles = [
    "packages/sdk/src/host/contract.ts",
    "packages/sdk/src/host/errors.ts",
    "packages/sdk/src/host/manifest.ts",
    "packages/sdk/src/host/secure-content.ts",
    "packages/sdk/src/host/recovery-inspection.ts",
  ];
  const tauriFiles = [
    "packages/sdk/src/host/tauri.ts",
    "packages/sdk/src/host/tauri/adapter.ts",
    "packages/sdk/src/host/tauri/bridge.ts",
    "packages/sdk/src/host/tauri/authorized-root.ts",
    "packages/sdk/src/host/tauri/policy-receipt.ts",
    "packages/sdk/src/host/tauri/permission-snapshot-relation.ts",
  ];
  let hostActivationCount = 0;
  for (const path of hostFiles) {
    try {
      hostActivationCount += countExportMentions(await readFile(new URL(path, repositoryRoot), "utf8"));
    } catch {
      continue;
    }
  }
  let tauriActivationCount = countExportMentions(tauriEntry);
  for (const path of tauriFiles.slice(1)) {
    try {
      tauriActivationCount += countExportMentions(await readFile(new URL(path, repositoryRoot), "utf8"));
    } catch {
      continue;
    }
  }
  let packageActivationCount = 0;
  let rootActivationCount = countExportMentions(packageInfo);
  for (const exportName of SOURCE_EXPORTS) {
    if (packageJson.includes(exportName)) packageActivationCount += 1;
    if (apiReport.includes(exportName)) packageActivationCount += 1;
  }
  if (testingEntrypointExists) packageActivationCount += 1;
  if (!packageJson.includes('"./testing"')) packageActivationCount += 1;
  if (!apiReport.includes('"memberCount":0,"specifier":"@prologue/sdk/testing","state":"unavailable"')) {
    packageActivationCount += 1;
  }
  const reachable = source.length > 0
    ? await loadReachableModules(sourcePath, source)
    : Object.freeze([]);
  if (reachable.some((module) => normalizeModulePath(module.path).includes("/host/tauri"))) {
    tauriActivationCount += 1;
  }
  const fourthHelperCount = await countFourthCandidateHelpers(source, sourcePath);
  return deepFreeze({
    candidateOutputs: [...CANDIDATE_OUTPUT_PATHS],
    outputsPresent,
    fourthHelperCount,
    packageActivationCount,
    hostActivationCount,
    rootActivationCount,
    tauriActivationCount,
    evidenceClaim: "none",
    parityModuleLoadCount: PHASE_B_LOAD_COUNTS.parity,
  });
}

async function collectCandidateSubject(
  runtimeModule: Readonly<Record<string, unknown>>,
  createFaultHost: CreateFaultHost,
  source: string,
  fixture: unknown,
  sourcePath: string,
): Promise<OracleSubject> {
  const facts = await Promise.all([
    collectFact01(createFaultHost, runtimeModule, source),
    collectFact02(createFaultHost, source),
    collectFact03(createFaultHost),
    collectFact04(createFaultHost),
    collectFact05(createFaultHost),
    collectFact06(createFaultHost),
    collectFact07(createFaultHost),
    collectFact08(createFaultHost),
    collectFact09(fixture, source),
    collectFact10(createFaultHost, source),
    collectFact11(source, sourcePath),
    collectFact12(source, sourcePath),
  ]);
  return deepFreeze({
    schemaVersion: 1 as const,
    phase: "candidate" as const,
    observations: ASSERTION_IDS.map((assertionId, index) => makeObservation(
      assertionId,
      facts[index]!,
      "passed",
      null,
    )),
  });
}

function replaceOutcome(subject: OracleSubject, assertionId: AssertionId): OracleSubject {
  return deepFreeze({
    ...subject,
    observations: subject.observations.map((row) => row.assertionId === assertionId
      ? deepFreeze({ ...row, outcome: "skipped" as const })
      : row),
  });
}

function forgeDigest(subject: OracleSubject, assertionId: AssertionId): OracleSubject {
  return deepFreeze({
    ...subject,
    observations: subject.observations.map((row) => row.assertionId === assertionId
      ? deepFreeze({ ...row, factDigest: sha256Text("forged") })
      : row),
  });
}

describe("ORACLE-02 FaultHost acceptance", () => {
  it("validates the fault oracle runner independently of candidate", async () => {
    expect(ASSERTION_IDS).toEqual([
      "ASSERT-01", "ASSERT-02", "ASSERT-03", "ASSERT-04", "ASSERT-05", "ASSERT-06",
      "ASSERT-07", "ASSERT-08", "ASSERT-09", "ASSERT-10", "ASSERT-11", "ASSERT-12",
    ]);
    expect(MUTANT_IDS).toEqual([
      "MUT-01", "MUT-02", "MUT-03", "MUT-04", "MUT-05", "MUT-06", "MUT-07",
    ]);

    const honest = honestRunnerSubject();
    expect(honest.observations.every((row) =>
      row.outcome === "errored" && row.errorCode === PHASE_A_ERROR)).toBe(true);
    const honestReceipt = runFaultOracle(honest);
    expect(honestReceipt).toEqual({ accepted: true, failures: [] });
    console.log("honest subject accepted", honestReceipt);

    const missing = deepFreeze({
      ...honest,
      observations: honest.observations.slice(0, -1),
    });
    const missingReceipt = runFaultOracle(missing);
    const forgedReceipt = runFaultOracle(forgeDigest(honest, "ASSERT-03"));
    const skippedReceipt = runFaultOracle(replaceOutcome(honest, "ASSERT-08"));
    expect(missingReceipt.accepted).toBe(false);
    expect(forgedReceipt.accepted).toBe(false);
    expect(skippedReceipt.accepted).toBe(false);
    console.log("missing, forged, and skipped subjects rejected", {
      missing: missingReceipt.accepted,
      forged: forgedReceipt.accepted,
      skipped: skippedReceipt.accepted,
    });

    const killed = MUTANT_IDS.filter((mutantId) =>
      !runFaultOracle(MUTANT_TRANSFORMS[mutantId](honest)).accepted);
    expect(killed).toEqual(MUTANT_IDS);
    console.log("all seven mutants killed", killed);

    const accessorSubject = structuredClone(honest) as unknown as Record<string, unknown>;
    Object.defineProperty(accessorSubject, "phase", {
      configurable: true,
      enumerable: true,
      get() {
        throw new Error("phase accessor must not execute");
      },
    });
    expect(() => runFaultOracle(accessorSubject)).not.toThrow();
    expect(runFaultOracle(accessorSubject).accepted).toBe(false);

    const inheritedSubject = Object.assign(Object.create({ inherited: true }), structuredClone(honest));
    expect(() => runFaultOracle(inheritedSubject)).not.toThrow();
    expect(runFaultOracle(inheritedSubject).accepted).toBe(false);

    const throwingDescriptorSubject = new Proxy(structuredClone(honest), {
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
    expect(() => runFaultOracle(throwingDescriptorSubject)).not.toThrow();
    expect(runFaultOracle(throwingDescriptorSubject).accepted).toBe(false);

    const proxySubject = new Proxy(structuredClone(honest), {});
    expect(() => runFaultOracle(proxySubject)).not.toThrow();
    expect(runFaultOracle(proxySubject).accepted).toBe(false);
    console.log(
      "decoder rejected inherited / accessor / throwing-descriptor / proxy subjects without throwing",
      {
        inherited: runFaultOracle(inheritedSubject).accepted,
        accessor: runFaultOracle(accessorSubject).accepted,
        throwingDescriptor: runFaultOracle(throwingDescriptorSubject).accepted,
        proxy: runFaultOracle(proxySubject).accepted,
      },
    );

    const mutableSubject = structuredClone(honest) as unknown as Record<string, unknown>;
    const decodedBeforeMutation = decodeSubject(mutableSubject);
    expect(decodedBeforeMutation).toBeDefined();
    expect(decodedBeforeMutation).not.toBe(mutableSubject);
    const mutableRows = mutableSubject["observations"] as Array<Record<string, unknown>>;
    mutableRows[0]!["factDigest"] = sha256Text("post-validation-mutation");
    const decodedReceipt = runFaultOracle(decodedBeforeMutation);
    const mutatedReceipt = runFaultOracle(mutableSubject);
    expect(decodedReceipt.accepted).toBe(true);
    expect(mutatedReceipt.accepted).toBe(false);
    console.log("decoded snapshot stays accepted after the original input is mutated", {
      decodedAccepted: decodedReceipt.accepted,
      mutatedAccepted: mutatedReceipt.accepted,
    });

    expect(PHASE_B_LOAD_COUNTS).toEqual({ candidate: 0, fixture: 0, parity: 0 });
    console.log("candidate/fixture/parity load counts", PHASE_B_LOAD_COUNTS);

    const oldAssert03 = {
      pointIds: [...BEFORE_POINT_IDS],
      errorCodes: Array.from({ length: 4 }, () => "HOST_TRANSPORT_UNAVAILABLE"),
      firingDelegateCalls: [0, 0, 0, 0],
      occurrenceTwoFirstCode: "STORAGE_UNAVAILABLE",
      occurrenceTwoFirstReached: 1,
      occurrenceTwoSecondCode: "HOST_TRANSPORT_UNAVAILABLE",
      occurrenceTwoDelegateCalls: 1,
      finalReached: 2,
    };
    expect(decodeFact("ASSERT-03", oldAssert03)).toBeUndefined();
    const missingFiredPassThrough = replaceObservation(honest, "ASSERT-03", (fact) =>
      deepFreeze({
        ...fact,
        firedStates: ["armed", "armed", "armed", "armed"],
        firedReached: [0, 0, 0, 0],
        nextPassThrough: [false, false, false, false],
        nextReachedUnchanged: [false, false, false, false],
      }));
    expect(runFaultOracle(missingFiredPassThrough).accepted).toBe(false);

    const serialAfter = replaceObservation(honest, "ASSERT-06", (fact) =>
      deepFreeze({
        ...fact,
        inFlightBeforeFirstResolve: 1,
        bothInDelegateBeforeFirstResolve: false,
      }));
    expect(runFaultOracle(serialAfter).accepted).toBe(false);

    const incompleteClasses = replaceObservation(honest, "ASSERT-01", (fact) =>
      deepFreeze({
        ...fact,
        invalidClassIds: ["faultId-empty"],
        invalidClassCodes: ["RUNTIME_OPTIONS_INVALID"],
        invalidClassPreStateCalls: [0],
      }));
    expect(runFaultOracle(incompleteClasses).accepted).toBe(false);

    expect(countFixtureFieldInputUses("")).toBe(0);
    expect(countFixtureFieldInputUses(
      "const row = cases.find((item) => item.caseId === id); createFaultHost(row.expectedVerdict);",
    )).toBeGreaterThan(0);
    expect(runFaultOracle(replaceObservation(honest, "ASSERT-09", (fact) =>
      deepFreeze({ ...fact, candidateInputsFromFixture: 1 }))).accepted).toBe(false);
    expect(countAutoReplayTrueSignals("", 0)).toBe(0);
    expect(countAutoReplayTrueSignals("const autoReplayAllowed = true;", 0)).toBeGreaterThan(0);
    expect(runFaultOracle(replaceObservation(honest, "ASSERT-10", (fact) =>
      deepFreeze({ ...fact, autoReplayTrueCount: 1 }))).accepted).toBe(false);

    expect(hasAcceptedHelperImport(
      'import { getMutationRecoveryInspection } from "../host/recovery-inspection.js";',
    )).toBe(true);
    expect(hasAcceptedHelperImport(
      'import type { getMutationRecoveryInspection } from "../host/recovery-inspection.js";',
    )).toBe(false);
    expect(countWeakerCompanionNarrows("const companion = host[RECOVERY_INSPECTION];")).toBeGreaterThan(0);
    expect(collectUnauthorizedGenericEnumeration(
      "const names = Object.getOwnPropertyNames(host); const d = Object.getOwnPropertyDescriptors(host); const s = Object.getOwnPropertySymbols(host);",
    )).toEqual([
      "Object.getOwnPropertyDescriptors",
      "Object.getOwnPropertyNames",
      "Object.getOwnPropertySymbols",
    ]);
    expect(runFaultOracle(replaceObservation(honest, "ASSERT-11", (fact) =>
      deepFreeze({
        ...fact,
        acceptedHelperImported: false,
        weakerCompanionNarrowCount: 1,
      }))).accepted).toBe(false);

    expect(await countFourthHelperFiles()).toBe(0);
    const legalCandidatePath = fileURLToPath(new URL("../../src/testing/fault-host.ts", import.meta.url));
    const legalImportGraph = [
      'import { getMutationRecoveryInspection } from "../host/recovery-inspection.js";',
      'import type { PrologueHost } from "../host/contract.js";',
      'import { createRuntimeHostError } from "../kernel/runtime-error.js";',
    ].join("\n");
    expect(await countFourthCandidateHelpers(legalImportGraph, legalCandidatePath)).toBe(0);
    expect(await countReachableModelDependency("core/index")).toBe(0);
    expect(await countReachableModelDependency("core/unknown-model-helper")).toBeGreaterThan(0);
    expect(await countFourthCandidateHelpers(
      'import { narrow } from "./fault-narrow.js";\n',
      legalCandidatePath,
    )).toBeGreaterThan(0);
    expect(runFaultOracle(replaceObservation(honest, "ASSERT-12", (fact) =>
      deepFreeze({ ...fact, fourthHelperCount: 1, tauriActivationCount: 1 }))).accepted).toBe(false);
    console.log("pre-correction P1 facts remain rejected by the same judge");
  });

  it("validates the immutable FaultHost candidate against twelve independent facts", async () => {
    const candidateUrl = new URL("../../src/testing/fault-host.ts", import.meta.url);
    const sourcePath = fileURLToPath(candidateUrl);
    const source = await readFile(candidateUrl, "utf8");
    // Phase B imports the accepted candidate directly; Phase A never reaches this import.
    const runtimeModule = await import(/* @vite-ignore */ "../../src/testing/fault-host.js") as Readonly<Record<string, unknown>>;
    PHASE_B_LOAD_COUNTS.candidate += 1;
    const createFaultHost = readModuleFunction(runtimeModule, "createFaultHost");
    const fixture = await loadFixture();
    const subject = await collectCandidateSubject(
      runtimeModule,
      createFaultHost,
      source,
      fixture,
      sourcePath,
    );
    const receipt = runFaultOracle(subject);
    const killed = MUTANT_IDS.filter((mutantId) =>
      !runFaultOracle(MUTANT_TRANSFORMS[mutantId](subject)).accepted);
    const forbidden = subject.observations[10]?.fact["forbiddenSourceTokens"];
    expect({
      assertions: receipt.accepted ? subject.observations.length : 0,
      mutants: killed.length,
      forbiddenSubstitutes: forbidden,
      unresolved: receipt.failures,
      phaseBLoads: PHASE_B_LOAD_COUNTS,
    }).toEqual({
      assertions: 12,
      mutants: 7,
      forbiddenSubstitutes: [],
      unresolved: [],
      phaseBLoads: { candidate: 1, fixture: 1, parity: 0 },
    });
  }, 15_000);
});
