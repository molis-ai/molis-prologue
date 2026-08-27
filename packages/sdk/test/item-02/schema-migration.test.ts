import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { OwnerScope, SchemaMigrationHostPort } from "../../src/host/contract.js";
import { createRuntimeHostError } from "../../src/host/errors.js";
import type { RuntimeHostErrorCode } from "../../src/host/errors.js";
import {
  createSchemaMigrationCoordinator,
  getCurrentRuntimeMigrationCatalog,
} from "../../src/storage/schema-migration.js";

type FixtureOwner = Readonly<{
  ownerId: "owner-a" | "owner-b";
  owner: Readonly<{
    appId: string;
    ownerSubjectId: string;
  }>;
  namespace: string;
}>;

type FixtureCatalogStep = Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>;

type FixtureCatalog = Readonly<{
  catalogId: "catalog-main" | "catalog-short";
  steps: readonly FixtureCatalogStep[];
}>;

type FixtureAttempt = Readonly<{
  leaseFence: string;
  idempotencyKey: string;
  outcome: "success" | "error";
  code: RuntimeHostErrorCode | null;
  finalVersion: number | null;
  stepIds: readonly string[];
}>;

type InspectScript = Readonly<{
  status: "ok";
  currentVersion: number;
  integrityDigest: string;
}> | Readonly<{
  status: "malformed";
  variant: string;
}>;

type ApplyReceipt = Readonly<{
  stepId: string;
  state: "prepared" | "applied" | "verified";
  digest: string;
}>;

type ApplyScript = Readonly<{
  status: "ok";
  currentVersion: number;
  targetVersion: number;
  stepReceipts: readonly ApplyReceipt[];
}> | Readonly<{
  status: "error";
  code: RuntimeHostErrorCode;
}> | Readonly<{
  status: "transport_lost";
  durableVersion: number;
  verifiedStepIds: readonly string[];
}>;

type FixtureCase = Readonly<{
  caseId: string;
  ownerId: FixtureOwner["ownerId"];
  catalogId: FixtureCatalog["catalogId"];
  targetVersion: number;
  attempts: readonly FixtureAttempt[];
  hostScript: Readonly<{
    inspect: readonly InspectScript[];
    apply: readonly ApplyScript[];
  }>;
  expectedCalls: Readonly<{
    inspect: number;
    apply: number;
    executedStepIds: readonly string[];
  }>;
}>;

type MigrationFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-005";
  owners: readonly FixtureOwner[];
  catalogs: readonly FixtureCatalog[];
  cases: readonly FixtureCase[];
}>;

type InspectCommand = Readonly<{
  owner: OwnerScope;
  namespace: string;
}>;

type ApplyCommand = Readonly<{
  owner: OwnerScope;
  namespace: string;
  currentVersion: number;
  targetVersion: number;
  stepIds: readonly string[];
  leaseFence: bigint;
  idempotencyKey: string;
}>;

type ScriptedHost = Readonly<{
  host: SchemaMigrationHostPort;
  inspectCommands: InspectCommand[];
  applyCommands: ApplyCommand[];
  receivers: unknown[];
  executedStepIds: string[];
  remainingInspect: () => number;
  remainingApply: () => number;
}>;

const rawFixture: unknown = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/migration-matrix-v1.json", import.meta.url), "utf8"),
);
const fixture = rawFixture as MigrationFixture;

const DIGEST_0 = "sha256:0000000000000000000000000000000000000000000000000000000000000000";
const DIGEST_1 = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const DIGEST_2 = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const MAX_SCHEMA_VERSION = 2_147_483_647;
const MAX_FENCE = 18_446_744_073_709_551_615n;
const MIGRATION_SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CANONICAL_DIGEST = /^sha256:[a-f0-9]{64}$/;
const CANONICAL_U64_DECIMAL = /^(?:0|[1-9][0-9]*)$/;
const FIXTURE_CASE_IDS = [
  "CASE-01-same",
  "CASE-02-one-step",
  "CASE-03-multi-step",
  "CASE-04-newer",
  "CASE-05-missing-path",
  "CASE-06-corrupt-inspect",
  "CASE-07-corrupt-apply",
  "CASE-08-stale-fence",
  "CASE-09-step-failed",
  "CASE-10-lost-then-target",
  "CASE-11-higher-fence-resume",
] as const;
const FIXTURE_ERROR_CODES = new Set<RuntimeHostErrorCode>([
  "HOST_TRANSPORT_UNAVAILABLE",
  "IDEMPOTENCY_CONFLICT",
  "MIGRATION_LEASE_LOST",
  "MIGRATION_STEP_FAILED",
  "SCHEMA_NEWER_THAN_RUNTIME",
  "SCHEMA_PATH_UNAVAILABLE",
  "STORAGE_CORRUPT",
]);
const CURRENT_RUNTIME_CATALOG_ORACLE = [
  {
    stepId: "runtime-schema.compat-epoch:0-1",
    fromVersion: 0,
    toVersion: 1,
  },
] as const;

function expectClosedFixtureObject(value: unknown, expectedKeys: readonly string[]): object {
  expect(value).not.toBeNull();
  expect(typeof value).toBe("object");
  expect(Array.isArray(value)).toBe(false);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("fixture object is not a plain object");
  }

  expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
  expect(Reflect.ownKeys(value)).toEqual([...expectedKeys]);
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    expect(descriptor).toBeDefined();
    expect(descriptor && "value" in descriptor).toBe(true);
    expect(descriptor?.enumerable).toBe(true);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error(`fixture field is not an enumerable data property: ${key}`);
    }
  }
  return value;
}

function readFixtureField(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !("value" in descriptor)) {
    throw new Error(`fixture field is missing: ${key}`);
  }
  return descriptor.value;
}

function readFixtureDiscriminant(value: unknown, key: string): unknown {
  expect(value).not.toBeNull();
  expect(typeof value).toBe("object");
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`fixture discriminant owner is not an object: ${key}`);
  }
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  expect(descriptor && "value" in descriptor).toBe(true);
  expect(descriptor?.enumerable).toBe(true);
  if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
    throw new Error(`fixture discriminant is not an enumerable data property: ${key}`);
  }
  return descriptor.value;
}

function expectDenseFixtureArray(value: unknown): readonly unknown[] {
  expect(Array.isArray(value)).toBe(true);
  if (!Array.isArray(value)) {
    throw new Error("fixture value is not an array");
  }

  expect(Object.getPrototypeOf(value)).toBe(Array.prototype);
  const expectedKeys: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    expectedKeys.push(String(index));
  }
  expectedKeys.push("length");
  expect(Reflect.ownKeys(value)).toEqual(expectedKeys);
  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
  expect(lengthDescriptor && "value" in lengthDescriptor).toBe(true);
  expect(lengthDescriptor?.enumerable).toBe(false);
  expect(lengthDescriptor?.value).toBe(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    expect(descriptor && "value" in descriptor).toBe(true);
    expect(descriptor?.enumerable).toBe(true);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error(`fixture array is not dense at index ${index}`);
    }
  }
  return value;
}

function requireFixtureString(value: unknown, label: string): string {
  expect(typeof value, label).toBe("string");
  if (typeof value !== "string") {
    throw new Error(`${label} must be a string`);
  }
  return value;
}

function expectFixtureSafeId(value: unknown, label: string): string {
  const stringValue = requireFixtureString(value, label);
  const byteLength = new TextEncoder().encode(stringValue).byteLength;
  expect(byteLength, label).toBeGreaterThanOrEqual(1);
  expect(byteLength, label).toBeLessThanOrEqual(256);
  expect(MIGRATION_SAFE_ID.test(stringValue), label).toBe(true);
  return stringValue;
}

function expectFixtureCanonicalDigest(value: unknown, label: string): string {
  const stringValue = requireFixtureString(value, label);
  expect(CANONICAL_DIGEST.test(stringValue), label).toBe(true);
  return stringValue;
}

function expectFixtureSchemaVersion(value: unknown, label: string, targetOnly = false): number {
  expect(typeof value, label).toBe("number");
  if (typeof value !== "number") {
    throw new Error(`${label} must be a number`);
  }
  expect(Number.isInteger(value), label).toBe(true);
  expect(Object.is(value, -0), label).toBe(false);
  expect(value, label).toBeGreaterThanOrEqual(targetOnly ? 1 : 0);
  expect(value, label).toBeLessThanOrEqual(MAX_SCHEMA_VERSION);
  return value;
}

function expectFixtureU64Decimal(value: unknown, label: string): bigint {
  const stringValue = requireFixtureString(value, label);
  expect(CANONICAL_U64_DECIMAL.test(stringValue), label).toBe(true);
  if (!CANONICAL_U64_DECIMAL.test(stringValue)) {
    throw new Error(`${label} must be canonical unsigned decimal`);
  }
  const parsed = BigInt(stringValue);
  expect(parsed, label).toBeGreaterThanOrEqual(0n);
  expect(parsed, label).toBeLessThanOrEqual(MAX_FENCE);
  return parsed;
}

function expectFixtureStringArray(value: unknown, label: string): readonly string[] {
  const values = expectDenseFixtureArray(value);
  return values.map((entry, index) => expectFixtureSafeId(entry, `${label}[${index}]`));
}

function assertFixtureStepReceipt(value: unknown, label: string): void {
  const receipt = expectClosedFixtureObject(value, ["stepId", "state", "digest"]);
  expectFixtureSafeId(readFixtureField(receipt, "stepId"), `${label}.stepId`);
  const state = requireFixtureString(readFixtureField(receipt, "state"), `${label}.state`);
  expect(["prepared", "applied", "verified"]).toContain(state);
  expectFixtureCanonicalDigest(readFixtureField(receipt, "digest"), `${label}.digest`);
}

function assertMigrationFixtureSchema(value: unknown): void {
  const root = expectClosedFixtureObject(value, ["schemaVersion", "fixtureId", "owners", "catalogs", "cases"]);
  expect(readFixtureField(root, "schemaVersion")).toBe(1);
  expect(readFixtureField(root, "fixtureId")).toBe("FX-ITEM-02-005");

  const owners = expectDenseFixtureArray(readFixtureField(root, "owners"));
  expect(owners).toHaveLength(2);
  let previousOwnerId: string | undefined;
  for (let index = 0; index < owners.length; index += 1) {
    const ownerRow = expectClosedFixtureObject(owners[index], ["ownerId", "owner", "namespace"]);
    const ownerId = requireFixtureString(readFixtureField(ownerRow, "ownerId"), `owners[${index}].ownerId`);
    expect(["owner-a", "owner-b"]).toContain(ownerId);
    if (previousOwnerId !== undefined) {
      expect(previousOwnerId < ownerId).toBe(true);
    }
    previousOwnerId = ownerId;

    const owner = expectClosedFixtureObject(readFixtureField(ownerRow, "owner"), ["appId", "ownerSubjectId"]);
    expectFixtureSafeId(readFixtureField(owner, "appId"), `owners[${index}].owner.appId`);
    expectFixtureSafeId(readFixtureField(owner, "ownerSubjectId"), `owners[${index}].owner.ownerSubjectId`);
    expectFixtureCanonicalDigest(readFixtureField(ownerRow, "namespace"), `owners[${index}].namespace`);
  }

  const catalogs = expectDenseFixtureArray(readFixtureField(root, "catalogs"));
  expect(catalogs).toHaveLength(2);
  let previousCatalogId: string | undefined;
  for (let index = 0; index < catalogs.length; index += 1) {
    const catalog = expectClosedFixtureObject(catalogs[index], ["catalogId", "steps"]);
    const catalogId = requireFixtureString(readFixtureField(catalog, "catalogId"), `catalogs[${index}].catalogId`);
    expect(["catalog-main", "catalog-short"]).toContain(catalogId);
    if (previousCatalogId !== undefined) {
      expect(previousCatalogId < catalogId).toBe(true);
    }
    previousCatalogId = catalogId;

    const steps = expectDenseFixtureArray(readFixtureField(catalog, "steps"));
    for (let stepIndex = 0; stepIndex < steps.length; stepIndex += 1) {
      const step = expectClosedFixtureObject(steps[stepIndex], ["stepId", "fromVersion", "toVersion"]);
      expectFixtureSafeId(readFixtureField(step, "stepId"), `catalogs[${index}].steps[${stepIndex}].stepId`);
      const fromVersion = expectFixtureSchemaVersion(
        readFixtureField(step, "fromVersion"),
        `catalogs[${index}].steps[${stepIndex}].fromVersion`,
      );
      const toVersion = expectFixtureSchemaVersion(
        readFixtureField(step, "toVersion"),
        `catalogs[${index}].steps[${stepIndex}].toVersion`,
      );
      expect(toVersion).toBe(fromVersion + 1);
    }
  }

  const cases = expectDenseFixtureArray(readFixtureField(root, "cases"));
  expect(cases).toHaveLength(FIXTURE_CASE_IDS.length);
  for (let index = 0; index < cases.length; index += 1) {
    const fixtureCase = expectClosedFixtureObject(cases[index], [
      "caseId",
      "ownerId",
      "catalogId",
      "targetVersion",
      "attempts",
      "hostScript",
      "expectedCalls",
    ]);
    const caseId = requireFixtureString(readFixtureField(fixtureCase, "caseId"), `cases[${index}].caseId`);
    expect(caseId).toBe(FIXTURE_CASE_IDS[index]);
    expect(["owner-a", "owner-b"]).toContain(
      requireFixtureString(readFixtureField(fixtureCase, "ownerId"), `cases[${index}].ownerId`),
    );
    expect(["catalog-main", "catalog-short"]).toContain(
      requireFixtureString(readFixtureField(fixtureCase, "catalogId"), `cases[${index}].catalogId`),
    );
    const targetVersion = expectFixtureSchemaVersion(
      readFixtureField(fixtureCase, "targetVersion"),
      `cases[${index}].targetVersion`,
      true,
    );

    const attempts = expectDenseFixtureArray(readFixtureField(fixtureCase, "attempts"));
    for (let attemptIndex = 0; attemptIndex < attempts.length; attemptIndex += 1) {
      const attempt = expectClosedFixtureObject(attempts[attemptIndex], [
        "leaseFence",
        "idempotencyKey",
        "outcome",
        "code",
        "finalVersion",
        "stepIds",
      ]);
      expectFixtureU64Decimal(readFixtureField(attempt, "leaseFence"), `cases[${index}].attempts[${attemptIndex}].leaseFence`);
      expectFixtureSafeId(readFixtureField(attempt, "idempotencyKey"), `cases[${index}].attempts[${attemptIndex}].idempotencyKey`);
      const outcome = requireFixtureString(readFixtureField(attempt, "outcome"), `cases[${index}].attempts[${attemptIndex}].outcome`);
      expect(["success", "error"]).toContain(outcome);
      const code = readFixtureField(attempt, "code");
      const finalVersion = readFixtureField(attempt, "finalVersion");
      if (outcome === "success") {
        expect(code).toBeNull();
        expect(finalVersion).toBe(targetVersion);
      } else {
        const errorCode = requireFixtureString(code, `cases[${index}].attempts[${attemptIndex}].code`);
        expect(FIXTURE_ERROR_CODES.has(errorCode as RuntimeHostErrorCode)).toBe(true);
        expect(finalVersion).toBeNull();
      }
      expectFixtureStringArray(readFixtureField(attempt, "stepIds"), `cases[${index}].attempts[${attemptIndex}].stepIds`);
    }

    const hostScript = expectClosedFixtureObject(readFixtureField(fixtureCase, "hostScript"), ["inspect", "apply"]);
    const inspectRows = expectDenseFixtureArray(readFixtureField(hostScript, "inspect"));
    for (let inspectIndex = 0; inspectIndex < inspectRows.length; inspectIndex += 1) {
      const status = requireFixtureString(
        readFixtureDiscriminant(inspectRows[inspectIndex], "status"),
        `cases[${index}].hostScript.inspect[${inspectIndex}].status`,
      );
      if (status === "ok") {
        const row = expectClosedFixtureObject(inspectRows[inspectIndex], ["status", "currentVersion", "integrityDigest"]);
        expectFixtureSchemaVersion(readFixtureField(row, "currentVersion"), `cases[${index}].hostScript.inspect[${inspectIndex}].currentVersion`);
        expectFixtureCanonicalDigest(readFixtureField(row, "integrityDigest"), `cases[${index}].hostScript.inspect[${inspectIndex}].integrityDigest`);
      } else if (status === "malformed") {
        const row = expectClosedFixtureObject(inspectRows[inspectIndex], ["status", "variant"]);
        expect(readFixtureField(row, "variant")).toBe("uppercase_digest");
      } else {
        throw new Error(`unknown inspect status: ${status}`);
      }
    }

    const applyRows = expectDenseFixtureArray(readFixtureField(hostScript, "apply"));
    for (let applyIndex = 0; applyIndex < applyRows.length; applyIndex += 1) {
      const status = requireFixtureString(
        readFixtureDiscriminant(applyRows[applyIndex], "status"),
        `cases[${index}].hostScript.apply[${applyIndex}].status`,
      );
      if (status === "ok") {
        const row = expectClosedFixtureObject(applyRows[applyIndex], ["status", "currentVersion", "targetVersion", "stepReceipts"]);
        expectFixtureSchemaVersion(readFixtureField(row, "currentVersion"), `cases[${index}].hostScript.apply[${applyIndex}].currentVersion`);
        expectFixtureSchemaVersion(readFixtureField(row, "targetVersion"), `cases[${index}].hostScript.apply[${applyIndex}].targetVersion`, true);
        const receipts = expectDenseFixtureArray(readFixtureField(row, "stepReceipts"));
        for (let receiptIndex = 0; receiptIndex < receipts.length; receiptIndex += 1) {
          assertFixtureStepReceipt(receipts[receiptIndex], `cases[${index}].hostScript.apply[${applyIndex}].stepReceipts[${receiptIndex}]`);
        }
      } else if (status === "error") {
        const row = expectClosedFixtureObject(applyRows[applyIndex], ["status", "code"]);
        const code = requireFixtureString(readFixtureField(row, "code"), `cases[${index}].hostScript.apply[${applyIndex}].code`);
        expect(FIXTURE_ERROR_CODES.has(code as RuntimeHostErrorCode)).toBe(true);
      } else if (status === "transport_lost") {
        const row = expectClosedFixtureObject(applyRows[applyIndex], ["status", "durableVersion", "verifiedStepIds"]);
        expectFixtureSchemaVersion(readFixtureField(row, "durableVersion"), `cases[${index}].hostScript.apply[${applyIndex}].durableVersion`);
        expectFixtureStringArray(readFixtureField(row, "verifiedStepIds"), `cases[${index}].hostScript.apply[${applyIndex}].verifiedStepIds`);
      } else {
        throw new Error(`unknown apply status: ${status}`);
      }
    }

    const expectedCalls = expectClosedFixtureObject(readFixtureField(fixtureCase, "expectedCalls"), ["inspect", "apply", "executedStepIds"]);
    for (const key of ["inspect", "apply"] as const) {
      const value = readFixtureField(expectedCalls, key);
      expect(typeof value).toBe("number");
      if (typeof value !== "number") {
        throw new Error(`cases[${index}].expectedCalls.${key} must be a number`);
      }
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
    expectFixtureStringArray(readFixtureField(expectedCalls, "executedStepIds"), `cases[${index}].expectedCalls.executedStepIds`);
  }
}

function cloneOwner(owner: FixtureOwner): { appId: string; ownerSubjectId: string } {
  return {
    appId: owner.owner.appId,
    ownerSubjectId: owner.owner.ownerSubjectId,
  };
}

function ownerForId(ownerId: FixtureOwner["ownerId"]): FixtureOwner {
  const owner = fixture.owners.find((candidate) => candidate.ownerId === ownerId);
  if (!owner) {
    throw new Error(`fixture owner missing: ${ownerId}`);
  }
  return owner;
}

function catalogForId(catalogId: FixtureCatalog["catalogId"]): FixtureCatalog {
  const catalog = fixture.catalogs.find((candidate) => candidate.catalogId === catalogId);
  if (!catalog) {
    throw new Error(`fixture catalog missing: ${catalogId}`);
  }
  return catalog;
}

function caseForId(caseId: string): FixtureCase {
  const fixtureCase = fixture.cases.find((candidate) => candidate.caseId === caseId);
  if (!fixtureCase) {
    throw new Error(`fixture case missing: ${caseId}`);
  }
  return fixtureCase;
}

function copyCatalog(steps: readonly FixtureCatalogStep[]): FixtureCatalogStep[] {
  return steps.map((step) => ({
    stepId: step.stepId,
    fromVersion: step.fromVersion,
    toVersion: step.toVersion,
  }));
}

function makeVerifiedReceipt(
  stepId: string,
  digest = DIGEST_1,
): { stepId: string; state: "verified"; digest: string } {
  return { stepId, state: "verified", digest };
}

function assertErrorCode(error: unknown, code: RuntimeHostErrorCode): void {
  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject({ code, message: code });
  expect(Object.isFrozen(error)).toBe(true);
}

async function expectMigrationFailure(
  action: Promise<unknown>,
  code: RuntimeHostErrorCode,
): Promise<Error & { readonly code: RuntimeHostErrorCode }> {
  try {
    await action;
  } catch (error) {
    assertErrorCode(error, code);
    return error as Error & { readonly code: RuntimeHostErrorCode };
  }
  throw new Error(`expected migration failure: ${code}`);
}

function expectFactoryFailure(action: () => unknown, code: RuntimeHostErrorCode): void {
  try {
    action();
  } catch (error) {
    assertErrorCode(error, code);
    return;
  }
  throw new Error(`expected factory failure: ${code}`);
}

/** Scripted Host test double only. securityEvidence=none. */
function createScriptedHost(script: FixtureCase["hostScript"]): ScriptedHost {
  const inspectRows = [...script.inspect];
  const applyRows = [...script.apply];
  const inspectCommands: InspectCommand[] = [];
  const applyCommands: ApplyCommand[] = [];
  const receivers: unknown[] = [];
  const executedStepIds: string[] = [];
  const executed = new Set<string>();

  const host: SchemaMigrationHostPort = {
    async inspect(input) {
      receivers.push(this);
      inspectCommands.push(input);
      expect(Object.isFrozen(input)).toBe(true);
      expect(Object.isFrozen(input.owner)).toBe(true);

      const row = inspectRows.shift();
      if (!row) {
        throw new Error("unexpected inspect call");
      }
      if (row.status === "ok") {
        return {
          currentVersion: row.currentVersion,
          integrityDigest: row.integrityDigest,
        };
      }
      if (row.variant === "uppercase_digest") {
        return {
          currentVersion: 0,
          integrityDigest: `sha256:${"A".repeat(64)}`,
        };
      }
      return {} as Readonly<{ currentVersion: number; integrityDigest: string }>;
    },

    async apply(input) {
      receivers.push(this);
      applyCommands.push(input);
      expect(Object.isFrozen(input)).toBe(true);
      expect(Object.isFrozen(input.owner)).toBe(true);
      expect(Object.isFrozen(input.stepIds)).toBe(true);

      const row = applyRows.shift();
      if (!row) {
        throw new Error("unexpected apply call");
      }
      if (row.status === "error") {
        throw createRuntimeHostError(row.code);
      }
      if (row.status === "transport_lost") {
        expect(row.durableVersion).toBeGreaterThanOrEqual(0);
        for (const stepId of row.verifiedStepIds) {
          if (!executed.has(stepId)) {
            executed.add(stepId);
            executedStepIds.push(stepId);
          }
        }
        throw new Error("response lost");
      }

      for (const stepId of input.stepIds) {
        if (!executed.has(stepId)) {
          executed.add(stepId);
          executedStepIds.push(stepId);
        }
      }
      return {
        currentVersion: row.currentVersion,
        targetVersion: row.targetVersion,
        stepReceipts: row.stepReceipts.map((receipt) => ({ ...receipt })),
      };
    },
  };

  return {
    host,
    inspectCommands,
    applyCommands,
    receivers,
    executedStepIds,
    remainingInspect: () => inspectRows.length,
    remainingApply: () => applyRows.length,
  };
}

function independentlyDeriveNamespace(owner: FixtureOwner): string {
  const canonicalJson = `{"appId":${JSON.stringify(owner.owner.appId)},"ownerSubjectId":${JSON.stringify(owner.owner.ownerSubjectId)}}`;
  const digest = createHash("sha256")
    .update(`prologue-owner-namespace-v1\0${canonicalJson}`, "utf8")
    .digest("hex");
  return `sha256:${digest}`;
}

async function runFixtureCase(caseId: string): Promise<ScriptedHost> {
  const fixtureCase = caseForId(caseId);
  const owner = ownerForId(fixtureCase.ownerId);
  const catalog = catalogForId(fixtureCase.catalogId);
  const scripted = createScriptedHost(fixtureCase.hostScript);
  const coordinator = createSchemaMigrationCoordinator({
    host: scripted.host,
    catalog: copyCatalog(catalog.steps),
  });

  for (const attempt of fixtureCase.attempts) {
    const action = coordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: fixtureCase.targetVersion,
      leaseFence: BigInt(attempt.leaseFence),
      idempotencyKey: attempt.idempotencyKey,
    });
    if (attempt.outcome === "success") {
      const result = await action;
      expect(result.currentVersion).toBe(attempt.finalVersion);
      expect(result.targetVersion).toBe(fixtureCase.targetVersion);
      expect(result.stepReceipts.map((receipt) => receipt.stepId)).toEqual(attempt.stepIds);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.stepReceipts)).toBe(true);
    } else {
      expect(attempt.code).not.toBeNull();
      await expectMigrationFailure(action, attempt.code as RuntimeHostErrorCode);
    }
  }

  expect(scripted.inspectCommands).toHaveLength(fixtureCase.expectedCalls.inspect);
  expect(scripted.applyCommands).toHaveLength(fixtureCase.expectedCalls.apply);
  expect(scripted.executedStepIds).toEqual(fixtureCase.expectedCalls.executedStepIds);
  expect(scripted.remainingInspect()).toBe(0);
  expect(scripted.remainingApply()).toBe(0);
  expect(
    scripted.applyCommands.map((command) => [...command.stepIds]),
  ).toEqual(
    fixtureCase.attempts
      .filter((attempt) => attempt.stepIds.length > 0)
      .map((attempt) => [...attempt.stepIds]),
  );
  return scripted;
}

describe("schema migration coordinator", () => {
  it("TEST-01 captures the Host receiver and snapshots catalog, input, and result", async () => {
    const inspectCalls: InspectCommand[] = [];
    const applyCalls: ApplyCommand[] = [];
    const receivers: unknown[] = [];
    const host: {
      inspect: SchemaMigrationHostPort["inspect"];
      apply: SchemaMigrationHostPort["apply"];
    } = {
      async inspect(input) {
        receivers.push(this);
        inspectCalls.push(input);
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply(input) {
        receivers.push(this);
        applyCalls.push(input);
        return {
          currentVersion: 2,
          targetVersion: 2,
          stepReceipts: [
            makeVerifiedReceipt("migrate-0-1", DIGEST_1),
            makeVerifiedReceipt("migrate-1-2", DIGEST_2),
          ],
        };
      },
    };
    const catalog = [
      { stepId: "migrate-1-2", fromVersion: 1, toVersion: 2 },
      { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
    ];
    const owner = ownerForId("owner-a");
    const coordinator = createSchemaMigrationCoordinator({ host, catalog });

    host.inspect = async () => {
      throw new Error("replacement inspect must not run");
    };
    host.apply = async () => {
      throw new Error("replacement apply must not run");
    };
    catalog[0]!.stepId = "changed-step";
    catalog[0]!.fromVersion = 99;
    catalog.push({ stepId: "migrate-2-3", fromVersion: 2, toVersion: 3 });

    const input = {
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 2,
      leaseFence: 7n,
      idempotencyKey: "test-01",
    };
    const result = await coordinator.inspectAndMigrate(input);

    expect(receivers).toEqual([host, host]);
    expect(inspectCalls).toHaveLength(1);
    expect(applyCalls).toHaveLength(1);
    expect(applyCalls[0]!.stepIds).toEqual(["migrate-0-1", "migrate-1-2"]);
    expect(applyCalls[0]!.owner).not.toBe(input.owner);
    expect(Object.isFrozen(coordinator)).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.stepReceipts)).toBe(true);
    expect(Object.isFrozen(result.stepReceipts[0]!)).toBe(true);
    expect(Object.isFrozen(applyCalls[0]!)).toBe(true);
    expect(Object.isFrozen(applyCalls[0]!.owner)).toBe(true);
    expect(Object.isFrozen(applyCalls[0]!.stepIds)).toBe(true);
  });

  it("TEST-02 rejects invalid factory shapes and Host seams without getters or calls", () => {
    let inspectCalls = 0;
    let applyCalls = 0;
    const host: SchemaMigrationHostPort = {
      async inspect() {
        inspectCalls += 1;
        return { currentVersion: 1, integrityDigest: DIGEST_1 };
      },
      async apply() {
        applyCalls += 1;
        return { currentVersion: 1, targetVersion: 1, stepReceipts: [] };
      },
    };
    const catalog = [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }];
    const withSymbol = { host, catalog, [Symbol("extra")]: true };
    const withInherited = Object.create({ host, catalog });
    let outerGetterCalls = 0;
    const withAccessor = { catalog } as { host?: SchemaMigrationHostPort; catalog: typeof catalog };
    Object.defineProperty(withAccessor, "host", {
      enumerable: true,
      get() {
        outerGetterCalls += 1;
        return host;
      },
    });
    const proxy = new Proxy({ host, catalog }, {
      ownKeys() {
        throw new Error("proxy trap");
      },
    });
    const badHost = { inspect: 1, apply: host.apply };
    const hostWithExtra = { inspect: host.inspect, apply: host.apply, extra: true };
    const hostWithSymbol = { inspect: host.inspect, apply: host.apply, [Symbol("host-extra")]: true };
    let hostGetterCalls = 0;
    const hostWithAccessor = { apply: host.apply } as { inspect?: SchemaMigrationHostPort["inspect"]; apply: SchemaMigrationHostPort["apply"] };
    Object.defineProperty(hostWithAccessor, "inspect", {
      enumerable: true,
      get() {
        hostGetterCalls += 1;
        return host.inspect;
      },
    });
    const hostWithInherited = Object.create({ inspect: host.inspect, apply: host.apply });
    const hostProxy = new Proxy({ inspect: host.inspect, apply: host.apply }, {
      ownKeys() {
        throw new Error("host proxy trap");
      },
    });
    class HostSubclass {
      readonly inspect = host.inspect;
      readonly apply = host.apply;
    }

    for (const input of [
      { host },
      { host, catalog, extra: true },
      withSymbol,
      withInherited,
      withAccessor,
      proxy,
      { host: badHost, catalog },
      { host: hostWithExtra, catalog },
      { host: hostWithSymbol, catalog },
      { host: hostWithAccessor, catalog },
      { host: hostWithInherited, catalog },
      { host: hostProxy, catalog },
      { host: new HostSubclass(), catalog },
    ]) {
      expectFactoryFailure(
        () => createSchemaMigrationCoordinator(input as never),
        "RUNTIME_OPTIONS_INVALID",
      );
    }

    expect(outerGetterCalls).toBe(0);
    expect(hostGetterCalls).toBe(0);
    expect(inspectCalls).toBe(0);
    expect(applyCalls).toBe(0);
  });

  it("TEST-03 accepts only a contiguous closed catalog and plans unordered rows by version", async () => {
    const owner = ownerForId("owner-a");
    const emptyHost = createScriptedHost({
      inspect: [{ status: "ok", currentVersion: 1, integrityDigest: DIGEST_1 }],
      apply: [],
    });
    const emptyCoordinator = createSchemaMigrationCoordinator({ host: emptyHost.host, catalog: [] });
    await expect(emptyCoordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "test-03-empty",
    })).resolves.toMatchObject({ currentVersion: 1, stepReceipts: [] });

    const unorderedHost = createScriptedHost({
      inspect: [{ status: "ok", currentVersion: 0, integrityDigest: DIGEST_0 }],
      apply: [{
        status: "ok",
        currentVersion: 3,
        targetVersion: 3,
        stepReceipts: [
          makeVerifiedReceipt("migrate-0-1", DIGEST_0),
          makeVerifiedReceipt("migrate-1-2", DIGEST_1),
          makeVerifiedReceipt("migrate-2-3", DIGEST_2),
        ],
      }],
    });
    const unorderedCoordinator = createSchemaMigrationCoordinator({
      host: unorderedHost.host,
      catalog: [
        { stepId: "migrate-2-3", fromVersion: 2, toVersion: 3 },
        { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
        { stepId: "migrate-1-2", fromVersion: 1, toVersion: 2 },
      ],
    });
    await unorderedCoordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 3,
      leaseFence: 7n,
      idempotencyKey: "test-03-unordered",
    });
    expect(unorderedHost.applyCommands[0]!.stepIds).toEqual([
      "migrate-0-1",
      "migrate-1-2",
      "migrate-2-3",
    ]);

    const catalogWithExtra = [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }];
    Object.defineProperty(catalogWithExtra, "extra", { enumerable: true, value: true });
    const catalogWithSymbol = [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }];
    Object.defineProperty(catalogWithSymbol, Symbol("catalog-extra"), { enumerable: true, value: true });
    let catalogGetterCalls = 0;
    const catalogWithAccessor: unknown[] = [];
    Object.defineProperty(catalogWithAccessor, "0", {
      enumerable: true,
      get() {
        catalogGetterCalls += 1;
        return { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 };
      },
    });
    const catalogWithInherited = Object.create([
      { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
    ]);
    const catalogProxy = new Proxy([
      { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
    ], {
      ownKeys() {
        throw new Error("catalog proxy trap");
      },
    });
    const sparseCatalog = new Array(1);
    class CatalogSubclass extends Array<unknown> {}
    const subclassCatalog = new CatalogSubclass();
    subclassCatalog.push({ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 });
    const rowWithSymbol = { stepId: "row-symbol", fromVersion: 0, toVersion: 1, [Symbol("row-extra")]: true };
    let rowGetterCalls = 0;
    const rowWithAccessor = { fromVersion: 0, toVersion: 1 } as {
      stepId?: string;
      fromVersion: number;
      toVersion: number;
    };
    Object.defineProperty(rowWithAccessor, "stepId", {
      enumerable: true,
      get() {
        rowGetterCalls += 1;
        return "row-accessor";
      },
    });
    const rowWithInherited = Object.create({ stepId: "row-inherited", fromVersion: 0, toVersion: 1 });
    const rowProxy = new Proxy({ stepId: "row-proxy", fromVersion: 0, toVersion: 1 }, {
      ownKeys() {
        throw new Error("row proxy trap");
      },
    });
    class RowSubclass {
      readonly stepId = "row-subclass";
      readonly fromVersion = 0;
      readonly toVersion = 1;
    }
    const rowWithNonEnumerableField = { stepId: "row-nonenumerable", fromVersion: 0, toVersion: 1 };
    Object.defineProperty(rowWithNonEnumerableField, "stepId", { enumerable: false, value: "row-nonenumerable" });

    const invalidCatalogs: unknown[] = [
      [
        { stepId: "duplicate", fromVersion: 0, toVersion: 1 },
        { stepId: "duplicate", fromVersion: 1, toVersion: 2 },
      ],
      [
        { stepId: "first", fromVersion: 0, toVersion: 1 },
        { stepId: "second", fromVersion: 0, toVersion: 1 },
      ],
      [
        { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
        { stepId: "migrate-2-3", fromVersion: 2, toVersion: 3 },
      ],
      [{ stepId: "self", fromVersion: 0, toVersion: 0 }],
      [{ stepId: "skip", fromVersion: 0, toVersion: 2 }],
      [{ stepId: "overflow", fromVersion: 2_147_483_647, toVersion: 2_147_483_648 }],
      [{ stepId: "callback", fromVersion: 0, toVersion: 1, run() {} }],
      [{ stepId: "extra", fromVersion: 0, toVersion: 1, extra: true }],
      catalogWithExtra,
      catalogWithSymbol,
      catalogWithAccessor,
      catalogWithInherited,
      catalogProxy,
      sparseCatalog,
      subclassCatalog,
      [rowWithSymbol],
      [rowWithAccessor],
      [rowWithInherited],
      [rowProxy],
      [new RowSubclass()],
      [rowWithNonEnumerableField],
    ];
    let hostCalls = 0;
    const invalidHost: SchemaMigrationHostPort = {
      async inspect() {
        hostCalls += 1;
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply() {
        hostCalls += 1;
        return { currentVersion: 1, targetVersion: 1, stepReceipts: [] };
      },
    };
    for (const catalog of invalidCatalogs) {
      expectFactoryFailure(
        () => createSchemaMigrationCoordinator({ host: invalidHost, catalog } as never),
        "SCHEMA_PATH_UNAVAILABLE",
      );
    }
    expect(hostCalls).toBe(0);
    expect(catalogGetterCalls).toBe(0);
    expect(rowGetterCalls).toBe(0);
  });

  it("TEST-04 rejects invalid invocation bounds before Host work and snapshots accepted input", async () => {
    const owner = ownerForId("owner-a");
    const scripted = createScriptedHost({
      inspect: [{ status: "ok", currentVersion: 1, integrityDigest: DIGEST_1 }],
      apply: [],
    });
    const coordinator = createSchemaMigrationCoordinator({
      host: scripted.host,
      catalog: copyCatalog(catalogForId("catalog-main").steps),
    });
    const valid = {
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "test-04-valid",
    };
    let accessorCalls = 0;
    const accessorInput = { ...valid } as typeof valid;
    Object.defineProperty(accessorInput, "namespace", {
      enumerable: true,
      get() {
        accessorCalls += 1;
        return owner.namespace;
      },
    });
    const nonEnumerableInput = { ...valid };
    Object.defineProperty(nonEnumerableInput, "idempotencyKey", {
      enumerable: false,
      value: valid.idempotencyKey,
    });
    class InvocationSubclass {
      readonly owner = cloneOwner(owner);
      readonly namespace = owner.namespace;
      readonly targetVersion = 1;
      readonly leaseFence = 7n;
      readonly idempotencyKey = "test-04-subclass";
    }
    const invalidInputs: unknown[] = [
      { ...valid, targetVersion: 0 },
      { ...valid, targetVersion: -0 },
      { ...valid, targetVersion: -1 },
      { ...valid, targetVersion: 1.5 },
      { ...valid, targetVersion: Number.NaN },
      { ...valid, targetVersion: Number.POSITIVE_INFINITY },
      { ...valid, targetVersion: "1" },
      { ...valid, leaseFence: 1 },
      { ...valid, leaseFence: "7" },
      { ...valid, leaseFence: -1n },
      { ...valid, leaseFence: 18_446_744_073_709_551_616n },
      { ...valid, idempotencyKey: "" },
      { ...valid, idempotencyKey: "has/slash" },
      { ...valid, idempotencyKey: "has space" },
      { ...valid, idempotencyKey: "中文" },
      { ...valid, idempotencyKey: `a${"b".repeat(256)}` },
      { owner: valid.owner, namespace: valid.namespace, targetVersion: valid.targetVersion, leaseFence: valid.leaseFence },
      { ...valid, extra: true },
      { ...valid, [Symbol("extra")]: true },
      Object.create(valid),
      accessorInput,
      nonEnumerableInput,
      new InvocationSubclass(),
      new Proxy({ ...valid }, {
        ownKeys() {
          throw new Error("proxy trap");
        },
      }),
    ];

    for (const invalidInput of invalidInputs) {
      await expectMigrationFailure(
        coordinator.inspectAndMigrate(invalidInput as never),
        "RUNTIME_OPTIONS_INVALID",
      );
    }
    expect(accessorCalls).toBe(0);
    expect(scripted.inspectCommands).toHaveLength(0);
    expect(scripted.applyCommands).toHaveLength(0);

    const input = {
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "test-04-snapshot",
    };
    const operation = coordinator.inspectAndMigrate(input);
    input.owner.appId = "tampered";
    input.namespace = "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    input.targetVersion = 3;
    await operation;
    expect(scripted.inspectCommands[0]!.owner).toEqual(owner.owner);
    expect(scripted.inspectCommands[0]!.namespace).toBe(owner.namespace);

    const maximumKey = `a${"b".repeat(255)}`;
    expect(new TextEncoder().encode(maximumKey).byteLength).toBe(256);
    const boundaryHost = createScriptedHost({
      inspect: [
        { status: "ok", currentVersion: MAX_SCHEMA_VERSION, integrityDigest: DIGEST_2 },
        { status: "ok", currentVersion: 0, integrityDigest: DIGEST_0 },
      ],
      apply: [{
        status: "ok",
        currentVersion: 1,
        targetVersion: 1,
        stepReceipts: [makeVerifiedReceipt("migrate-0-1", DIGEST_1)],
      }],
    });
    const boundaryCoordinator = createSchemaMigrationCoordinator({
      host: boundaryHost.host,
      catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
    });
    const maximumNoop = await boundaryCoordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: MAX_SCHEMA_VERSION,
      leaseFence: 0n,
      idempotencyKey: maximumKey,
    });
    const maximumFenceApply = await boundaryCoordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: MAX_FENCE,
      idempotencyKey: maximumKey,
    });
    expect(maximumNoop).toMatchObject({ currentVersion: MAX_SCHEMA_VERSION, stepReceipts: [] });
    expect(maximumFenceApply).toMatchObject({ currentVersion: 1 });
    expect(boundaryHost.inspectCommands).toHaveLength(2);
    expect(boundaryHost.applyCommands).toHaveLength(1);
    expect(boundaryHost.applyCommands[0]!.leaseFence).toBe(MAX_FENCE);
    expect(boundaryHost.applyCommands[0]!.idempotencyKey).toBe(maximumKey);
  });

  it("TEST-05 binds owner and namespace before Host work and keeps owner state isolated", async () => {
    const ownerA = ownerForId("owner-a");
    const ownerB = ownerForId("owner-b");
    const rejectedHost = createScriptedHost({ inspect: [], apply: [] });
    const rejectedCoordinator = createSchemaMigrationCoordinator({
      host: rejectedHost.host,
      catalog: copyCatalog(catalogForId("catalog-main").steps),
    });
    const ownerWithExtra = { ...ownerA.owner, extra: true };
    const ownerWithSymbol = { ...ownerA.owner, [Symbol("owner-extra")]: true };
    let ownerGetterCalls = 0;
    const ownerWithAccessor = { ownerSubjectId: ownerA.owner.ownerSubjectId } as {
      appId?: string;
      ownerSubjectId: string;
    };
    Object.defineProperty(ownerWithAccessor, "appId", {
      enumerable: true,
      get() {
        ownerGetterCalls += 1;
        return ownerA.owner.appId;
      },
    });
    const ownerWithInherited = Object.create(ownerA.owner);
    const ownerProxy = new Proxy({ ...ownerA.owner }, {
      ownKeys() {
        throw new Error("owner proxy trap");
      },
    });
    class OwnerSubclass {
      readonly appId = ownerA.owner.appId;
      readonly ownerSubjectId = ownerA.owner.ownerSubjectId;
    }
    const ownerWithNonEnumerableField = { ...ownerA.owner };
    Object.defineProperty(ownerWithNonEnumerableField, "appId", {
      enumerable: false,
      value: ownerA.owner.appId,
    });
    for (const invalidInput of [
      {
        owner: cloneOwner(ownerB),
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-mismatch",
      },
      {
        owner: { appId: ownerA.owner.appId },
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner",
      },
      {
        owner: cloneOwner(ownerA),
        namespace: "sha256:ABC",
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-digest",
      },
      {
        owner: ownerWithExtra,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-extra",
      },
      {
        owner: ownerWithSymbol,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-symbol",
      },
      {
        owner: ownerWithAccessor,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-accessor",
      },
      {
        owner: ownerWithInherited,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-inherited",
      },
      {
        owner: ownerProxy,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-proxy",
      },
      {
        owner: new OwnerSubclass(),
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-subclass",
      },
      {
        owner: ownerWithNonEnumerableField,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-nonenumerable",
      },
      {
        owner: new Array(1),
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-05-owner-sparse",
      },
    ]) {
      await expectMigrationFailure(
        rejectedCoordinator.inspectAndMigrate(invalidInput as never),
        "RUNTIME_OPTIONS_INVALID",
      );
    }
    expect(rejectedHost.inspectCommands).toHaveLength(0);
    expect(rejectedHost.applyCommands).toHaveLength(0);
    expect(ownerGetterCalls).toBe(0);

    const isolatedHost = createScriptedHost({
      inspect: [
        { status: "ok", currentVersion: 1, integrityDigest: DIGEST_1 },
        { status: "ok", currentVersion: 1, integrityDigest: DIGEST_1 },
      ],
      apply: [],
    });
    const coordinator = createSchemaMigrationCoordinator({
      host: isolatedHost.host,
      catalog: copyCatalog(catalogForId("catalog-main").steps),
    });
    await coordinator.inspectAndMigrate({
      owner: cloneOwner(ownerA),
      namespace: ownerA.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "same-key",
    });
    await coordinator.inspectAndMigrate({
      owner: cloneOwner(ownerB),
      namespace: ownerB.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "same-key",
    });
    expect(isolatedHost.inspectCommands.map((command) => command.owner)).toEqual([
      ownerA.owner,
      ownerB.owner,
    ]);
    expect(isolatedHost.inspectCommands[0]!.namespace).not.toBe(isolatedHost.inspectCommands[1]!.namespace);
  });

  it("TEST-06 follows fixture CASE-01 through CASE-05 with literal path and call oracles", async () => {
    assertMigrationFixtureSchema(rawFixture);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-02-005");
    expect(fixture.owners).toEqual([
      {
        ownerId: "owner-a",
        owner: { appId: "prologue.fixture", ownerSubjectId: "owner:migration-a" },
        namespace: "sha256:7b9c15339d31cf244d828cc4b85a641016241187beda3e11f4725035340bb573",
      },
      {
        ownerId: "owner-b",
        owner: { appId: "prologue.fixture", ownerSubjectId: "owner:migration-b" },
        namespace: "sha256:ec497605313c5428d9f5b82bf4da203804fa6f77e8678bff628d116363d4b12f",
      },
    ]);
    expect(fixture.owners.map(independentlyDeriveNamespace)).toEqual(fixture.owners.map((owner) => owner.namespace));
    expect(fixture.catalogs).toEqual([
      {
        catalogId: "catalog-main",
        steps: [
          { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
          { stepId: "migrate-1-2", fromVersion: 1, toVersion: 2 },
          { stepId: "migrate-2-3", fromVersion: 2, toVersion: 3 },
        ],
      },
      {
        catalogId: "catalog-short",
        steps: [
          { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
        ],
      },
    ]);
    expect(fixture.cases.map((fixtureCase) => fixtureCase.caseId)).toEqual(FIXTURE_CASE_IDS);
    for (const caseId of [
      "CASE-01-same",
      "CASE-02-one-step",
      "CASE-03-multi-step",
      "CASE-04-newer",
      "CASE-05-missing-path",
    ]) {
      await runFixtureCase(caseId);
    }
  });

  it("TEST-07 follows fixture corrupt inspect and corrupt apply outcomes without a second call", async () => {
    const corruptInspect = await runFixtureCase("CASE-06-corrupt-inspect");
    expect(corruptInspect.inspectCommands).toHaveLength(1);
    expect(corruptInspect.applyCommands).toHaveLength(0);

    const corruptApply = await runFixtureCase("CASE-07-corrupt-apply");
    expect(corruptApply.inspectCommands).toHaveLength(1);
    expect(corruptApply.applyCommands).toHaveLength(1);

    const owner = ownerForId("owner-a");
    let inspectGetterCalls = 0;
    const accessorInspect = { currentVersion: 0 } as { currentVersion: number; integrityDigest?: string };
    Object.defineProperty(accessorInspect, "integrityDigest", {
      enumerable: true,
      get() {
        inspectGetterCalls += 1;
        return DIGEST_0;
      },
    });
    const malformedInspectResponses: unknown[] = [
      { currentVersion: 0 },
      { currentVersion: 0, integrityDigest: DIGEST_0, extra: true },
      { currentVersion: 0, integrityDigest: "sha256:abcd" },
      accessorInspect,
      new Proxy({ currentVersion: 0, integrityDigest: DIGEST_0 }, {
        ownKeys() {
          throw new Error("inspect proxy trap");
        },
      }),
    ];
    for (const response of malformedInspectResponses) {
      let inspectCalls = 0;
      let applyCalls = 0;
      const host: SchemaMigrationHostPort = {
        async inspect() {
          inspectCalls += 1;
          return response as Readonly<{ currentVersion: number; integrityDigest: string }>;
        },
        async apply() {
          applyCalls += 1;
          return { currentVersion: 1, targetVersion: 1, stepReceipts: [makeVerifiedReceipt("migrate-0-1")] };
        },
      };
      const coordinator = createSchemaMigrationCoordinator({
        host,
        catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
      });
      await expectMigrationFailure(coordinator.inspectAndMigrate({
        owner: cloneOwner(owner),
        namespace: owner.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-07-inspect-corrupt",
      }), "STORAGE_CORRUPT");
      expect(inspectCalls).toBe(1);
      expect(applyCalls).toBe(0);
    }
    expect(inspectGetterCalls).toBe(0);
  });

  it("TEST-08 copies and freezes exact successful apply receipts", async () => {
    const owner = ownerForId("owner-a");
    const response = {
      currentVersion: 1,
      targetVersion: 1,
      stepReceipts: [makeVerifiedReceipt("migrate-0-1", DIGEST_1)],
    };
    let command: ApplyCommand | undefined;
    const host: SchemaMigrationHostPort = {
      async inspect() {
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply(input) {
        command = input;
        return response;
      },
    };
    const coordinator = createSchemaMigrationCoordinator({
      host,
      catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
    });
    const input = {
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "test-08",
    };
    const result = await coordinator.inspectAndMigrate(input);
    response.currentVersion = 0;
    response.stepReceipts[0]!.digest = DIGEST_2;
    response.stepReceipts.push(makeVerifiedReceipt("unrelated", DIGEST_0));
    input.owner.ownerSubjectId = "tampered";

    expect(command).toBeDefined();
    expect(command!.stepIds).toEqual(["migrate-0-1"]);
    expect(result).toEqual({
      currentVersion: 1,
      targetVersion: 1,
      stepReceipts: [makeVerifiedReceipt("migrate-0-1", DIGEST_1)],
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.stepReceipts)).toBe(true);
    expect(Object.isFrozen(result.stepReceipts[0]!)).toBe(true);
  });

  it("TEST-09 fails closed for malformed apply responses with no automatic replay", async () => {
    const owner = ownerForId("owner-a");
    const twoStepCatalog = [
      { stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 },
      { stepId: "migrate-1-2", fromVersion: 1, toVersion: 2 },
    ];
    const accessorReceipt = { state: "verified", digest: DIGEST_1 } as {
      stepId?: string;
      state: "verified";
      digest: string;
    };
    Object.defineProperty(accessorReceipt, "stepId", {
      enumerable: true,
      get() {
        throw new Error("getter must not run");
      },
    });
    const sparseReceipts = new Array(1) as unknown as readonly ApplyReceipt[];
    const malformedResponses: readonly Readonly<{
      target: number;
      response: unknown;
    }>[] = [
      { target: 1, response: { currentVersion: 0, targetVersion: 1, stepReceipts: [makeVerifiedReceipt("migrate-0-1")] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 2, stepReceipts: [makeVerifiedReceipt("migrate-0-1")] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1 } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [makeVerifiedReceipt("migrate-0-1")], extra: true } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [makeVerifiedReceipt("migrate-0-1"), makeVerifiedReceipt("extra")] } },
      { target: 2, response: { currentVersion: 2, targetVersion: 2, stepReceipts: [makeVerifiedReceipt("migrate-1-2"), makeVerifiedReceipt("migrate-0-1")] } },
      { target: 2, response: { currentVersion: 2, targetVersion: 2, stepReceipts: [makeVerifiedReceipt("migrate-0-1"), makeVerifiedReceipt("migrate-0-1")] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [{ stepId: "migrate-0-1", state: "prepared", digest: DIGEST_1 }] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [makeVerifiedReceipt("migrate-0-1", "sha256:BAD")] } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: sparseReceipts } },
      { target: 1, response: { currentVersion: 1, targetVersion: 1, stepReceipts: [accessorReceipt] } },
    ];

    for (const malformed of malformedResponses) {
      let inspectCalls = 0;
      let applyCalls = 0;
      const host: SchemaMigrationHostPort = {
        async inspect() {
          inspectCalls += 1;
          return { currentVersion: 0, integrityDigest: DIGEST_0 };
        },
        async apply() {
          applyCalls += 1;
          return malformed.response as Readonly<{
            currentVersion: number;
            targetVersion: number;
            stepReceipts: readonly ApplyReceipt[];
          }>;
        },
      };
      const coordinator = createSchemaMigrationCoordinator({ host, catalog: twoStepCatalog });
      await expectMigrationFailure(coordinator.inspectAndMigrate({
        owner: cloneOwner(owner),
        namespace: owner.namespace,
        targetVersion: malformed.target,
        leaseFence: 7n,
        idempotencyKey: "test-09",
      }), "STORAGE_CORRUPT");
      expect(inspectCalls).toBe(1);
      expect(applyCalls).toBe(1);
    }
  });

  it("TEST-10 normalizes allowed Host errors and strips raw context", async () => {
    const owner = ownerForId("owner-a");
    const cases: readonly Readonly<{
      thrown: unknown;
      expected: RuntimeHostErrorCode;
      copyRefs: boolean;
    }>[] = [
      {
        thrown: createRuntimeHostError("MIGRATION_LEASE_LOST", { safeRef: "safe-ref", causeRef: "cause-ref" }),
        expected: "MIGRATION_LEASE_LOST",
        copyRefs: true,
      },
      {
        thrown: createRuntimeHostError("MIGRATION_STEP_FAILED"),
        expected: "MIGRATION_STEP_FAILED",
        copyRefs: false,
      },
      {
        thrown: createRuntimeHostError("IDEMPOTENCY_CONFLICT"),
        expected: "IDEMPOTENCY_CONFLICT",
        copyRefs: false,
      },
      {
        thrown: { code: "STORAGE_UNAVAILABLE", safeRef: "safe-ref", causeRef: "cause-ref", currentRevision: 9, path: "/secret/path" },
        expected: "STORAGE_UNAVAILABLE",
        copyRefs: true,
      },
      {
        thrown: new Error("raw transport secret"),
        expected: "HOST_TRANSPORT_UNAVAILABLE",
        copyRefs: false,
      },
      {
        thrown: { code: "SPOOFED", safeRef: "safe-ref" },
        expected: "HOST_TRANSPORT_UNAVAILABLE",
        copyRefs: false,
      },
    ];
    for (const testCase of cases) {
      let applyCalls = 0;
      const host: SchemaMigrationHostPort = {
        async inspect() {
          return { currentVersion: 0, integrityDigest: DIGEST_0 };
        },
        async apply() {
          applyCalls += 1;
          throw testCase.thrown;
        },
      };
      const coordinator = createSchemaMigrationCoordinator({
        host,
        catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
      });
      const error = await expectMigrationFailure(coordinator.inspectAndMigrate({
        owner: cloneOwner(owner),
        namespace: owner.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "test-10",
      }), testCase.expected);
      expect(applyCalls).toBe(1);
      expect(error.stack).toBeUndefined();
      expect("currentRevision" in error).toBe(false);
      expect("path" in error).toBe(false);
      expect("cause" in error).toBe(false);
      if (testCase.copyRefs) {
        expect(error).toMatchObject({ safeRef: "safe-ref", causeRef: "cause-ref" });
      } else {
        expect("safeRef" in error).toBe(false);
        expect("causeRef" in error).toBe(false);
      }
    }
  });

  it("TEST-11 recovers CASE-10 only through a new explicit inspect", async () => {
    const scripted = await runFixtureCase("CASE-10-lost-then-target");
    expect(scripted.applyCommands).toHaveLength(1);
    expect(scripted.inspectCommands).toHaveLength(2);
    expect(scripted.executedStepIds).toEqual(["migrate-0-1", "migrate-1-2"]);
  });

  it("TEST-12 leaves higher-fence takeover and dedupe to the Host in CASE-11", async () => {
    const scripted = await runFixtureCase("CASE-11-higher-fence-resume");
    expect(scripted.applyCommands.map((command) => command.leaseFence)).toEqual([7n, 7n, 8n]);
    const withoutFence = scripted.applyCommands.map((command) => ({
      owner: command.owner,
      namespace: command.namespace,
      currentVersion: command.currentVersion,
      targetVersion: command.targetVersion,
      stepIds: command.stepIds,
      idempotencyKey: command.idempotencyKey,
    }));
    expect(withoutFence[0]).toEqual(withoutFence[1]);
    expect(withoutFence[1]).toEqual(withoutFence[2]);
    expect(scripted.executedStepIds).toEqual(["migrate-0-1", "migrate-1-2", "migrate-2-3"]);
  });

  it("TEST-13 forwards idempotency conflicts without changing key or suffix path", async () => {
    const owner = ownerForId("owner-a");
    const scripted = createScriptedHost({
      inspect: [{ status: "ok", currentVersion: 1, integrityDigest: DIGEST_1 }],
      apply: [{ status: "error", code: "IDEMPOTENCY_CONFLICT" }],
    });
    const coordinator = createSchemaMigrationCoordinator({
      host: scripted.host,
      catalog: copyCatalog(catalogForId("catalog-main").steps),
    });
    await expectMigrationFailure(coordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 3,
      leaseFence: 8n,
      idempotencyKey: "stable-conflict-key",
    }), "IDEMPOTENCY_CONFLICT");
    expect(scripted.applyCommands).toHaveLength(1);
    expect(scripted.applyCommands[0]!.idempotencyKey).toBe("stable-conflict-key");
    expect(scripted.applyCommands[0]!.stepIds).toEqual(["migrate-1-2", "migrate-2-3"]);
  });

  it("TEST-14 leaves concurrent same-owner dedupe to the Host with one inspect and at most one apply per invocation", async () => {
    const owner = ownerForId("owner-a");
    let inspectCalls = 0;
    let applyCalls = 0;
    const executed = new Set<string>();
    const execution: string[] = [];
    const host: SchemaMigrationHostPort = {
      async inspect() {
        inspectCalls += 1;
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply(input) {
        applyCalls += 1;
        for (const stepId of input.stepIds) {
          if (!executed.has(stepId)) {
            executed.add(stepId);
            execution.push(stepId);
          }
        }
        return {
          currentVersion: 1,
          targetVersion: 1,
          stepReceipts: [makeVerifiedReceipt("migrate-0-1")],
        };
      },
    };
    const coordinator = createSchemaMigrationCoordinator({
      host,
      catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
    });
    const invocation = () => coordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "concurrent-same",
    });
    const [first, second] = await Promise.all([invocation(), invocation()]);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(inspectCalls).toBe(2);
    expect(applyCalls).toBe(2);
    expect(execution).toEqual(["migrate-0-1"]);
  });

  it("TEST-15 isolates concurrent owner A and B commands despite identical keys and IDs", async () => {
    const ownerA = ownerForId("owner-a");
    const ownerB = ownerForId("owner-b");
    const applyCommands: ApplyCommand[] = [];
    const host: SchemaMigrationHostPort = {
      async inspect() {
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply(input) {
        applyCommands.push(input);
        return {
          currentVersion: 1,
          targetVersion: 1,
          stepReceipts: [makeVerifiedReceipt("migrate-0-1")],
        };
      },
    };
    const coordinator = createSchemaMigrationCoordinator({
      host,
      catalog: [{ stepId: "migrate-0-1", fromVersion: 0, toVersion: 1 }],
    });
    const ownerAInput = cloneOwner(ownerA);
    const ownerBInput = cloneOwner(ownerB);
    const [resultA, resultB] = await Promise.all([
      coordinator.inspectAndMigrate({
        owner: ownerAInput,
        namespace: ownerA.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "same-key",
      }),
      coordinator.inspectAndMigrate({
        owner: ownerBInput,
        namespace: ownerB.namespace,
        targetVersion: 1,
        leaseFence: 7n,
        idempotencyKey: "same-key",
      }),
    ]);
    expect(applyCommands).toHaveLength(2);
    expect(applyCommands.map((command) => command.owner)).toEqual([ownerA.owner, ownerB.owner]);
    expect(applyCommands[0]!.namespace).toBe(ownerA.namespace);
    expect(applyCommands[1]!.namespace).toBe(ownerB.namespace);
    expect(applyCommands[0]!.owner).not.toBe(ownerAInput);
    expect(applyCommands[1]!.owner).not.toBe(ownerBInput);
    expect(applyCommands[0]!.owner).not.toBe(applyCommands[1]!.owner);
    expect(applyCommands[0]!.stepIds).not.toBe(applyCommands[1]!.stepIds);
    expect(resultA.stepReceipts).not.toBe(resultB.stepReceipts);
  });

  it("TEST-16 keeps the internal source closed to its accepted owners and scope", () => {
    const source = readFileSync(
      new URL("../../src/storage/schema-migration.ts", import.meta.url),
      "utf8",
    );
    expect([...source.matchAll(/^export function\s+([A-Za-z0-9_]+)/gm)].map((match) => match[1])).toEqual([
      "getCurrentRuntimeMigrationCatalog",
      "snapshotSchemaApplyInput",
      "createSchemaMigrationCoordinator",
    ]);
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(imports)).toEqual(new Set([
      "../kernel/identity.js",
      "../kernel/store.js",
      "../kernel/runtime-error.js",
    ]));
    expect(source.match(/\bhost\.apply\b/g)).toHaveLength(1);
    expect(source).not.toMatch(/\b(?:Date|performance|setTimeout|setInterval|Math\.random|ClockPort|latest|debug|repair|SQL|callback)\b/);
  });

  it("TEST-17 returns the exact current catalog as fresh frozen closed values", () => {
    const first = getCurrentRuntimeMigrationCatalog();
    const second = getCurrentRuntimeMigrationCatalog();

    expect(first).toEqual(CURRENT_RUNTIME_CATALOG_ORACLE);
    expect(second).toEqual(CURRENT_RUNTIME_CATALOG_ORACLE);
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(Object.getPrototypeOf(first)).toBe(Array.prototype);
    expect(Object.getPrototypeOf(first[0])).toBe(Object.prototype);
    expect(Reflect.ownKeys(first)).toEqual(["0", "length"]);
    expect(Reflect.ownKeys(first[0]!)).toEqual(["stepId", "fromVersion", "toVersion"]);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first[0]!)).toBe(true);
    expect(Object.getOwnPropertyDescriptors(first)).toEqual({
      0: {
        value: first[0],
        writable: false,
        enumerable: true,
        configurable: false,
      },
      length: {
        value: 1,
        writable: false,
        enumerable: false,
        configurable: false,
      },
    });
    expect(Object.getOwnPropertyDescriptors(first[0]!)).toEqual({
      stepId: {
        value: "runtime-schema.compat-epoch:0-1",
        writable: false,
        enumerable: true,
        configurable: false,
      },
      fromVersion: {
        value: 0,
        writable: false,
        enumerable: true,
        configurable: false,
      },
      toVersion: {
        value: 1,
        writable: false,
        enumerable: true,
        configurable: false,
      },
    });
  });

  it("TEST-18 does not expose the private catalog through caller mutation or invocation receiver", () => {
    const first = getCurrentRuntimeMigrationCatalog();
    const mutableArray = first as Array<{
      stepId: string;
      fromVersion: number;
      toVersion: number;
    }>;
    const mutableRow = mutableArray[0]!;

    expect(Reflect.set(mutableRow, "stepId", "caller-tamper")).toBe(false);
    expect(Reflect.set(mutableArray, "0", {
      stepId: "caller-replacement",
      fromVersion: 9,
      toVersion: 10,
    })).toBe(false);
    expect(() => mutableArray.push({
      stepId: "caller-extra",
      fromVersion: 1,
      toVersion: 2,
    })).toThrow(TypeError);
    expect(() => Object.defineProperty(mutableRow, "extra", {
      enumerable: true,
      value: true,
    })).toThrow(TypeError);

    const hostileReceiver = Object.freeze({
      catalog: Object.freeze([{ stepId: "receiver-row", fromVersion: 4, toVersion: 5 }]),
      host: Object.freeze({ apply: "not-a-function" }),
    });
    const fromReceiver = Reflect.apply(getCurrentRuntimeMigrationCatalog, hostileReceiver, []);
    expect(fromReceiver).toEqual(CURRENT_RUNTIME_CATALOG_ORACLE);
    expect(fromReceiver).not.toBe(first);
    expect(fromReceiver[0]).not.toBe(first[0]);
    expect(getCurrentRuntimeMigrationCatalog()).toEqual(CURRENT_RUNTIME_CATALOG_ORACLE);
  });

  it("TEST-19 gives the accepted coordinator only the exact 0-to-1 production path", async () => {
    const owner = ownerForId("owner-a");
    const applyCommands: ApplyCommand[] = [];
    const host: SchemaMigrationHostPort = {
      async inspect() {
        return { currentVersion: 0, integrityDigest: DIGEST_0 };
      },
      async apply(input) {
        applyCommands.push(input);
        expect(input.stepIds).toEqual(["runtime-schema.compat-epoch:0-1"]);
        expect(Reflect.set(input.stepIds as string[], "0", "host-tamper")).toBe(false);
        return {
          currentVersion: 1,
          targetVersion: 1,
          stepReceipts: [makeVerifiedReceipt("runtime-schema.compat-epoch:0-1", DIGEST_1)],
        };
      },
    };
    const coordinator = createSchemaMigrationCoordinator({
      host,
      catalog: getCurrentRuntimeMigrationCatalog(),
    });
    const result = await coordinator.inspectAndMigrate({
      owner: cloneOwner(owner),
      namespace: owner.namespace,
      targetVersion: 1,
      leaseFence: 7n,
      idempotencyKey: "production-catalog-0-1",
    });

    expect(applyCommands).toHaveLength(1);
    expect(applyCommands[0]!.stepIds).toEqual(["runtime-schema.compat-epoch:0-1"]);
    expect(result).toEqual({
      currentVersion: 1,
      targetVersion: 1,
      stepReceipts: [makeVerifiedReceipt("runtime-schema.compat-epoch:0-1", DIGEST_1)],
    });
    expect(getCurrentRuntimeMigrationCatalog()).toEqual(CURRENT_RUNTIME_CATALOG_ORACLE);
  });

  it("TEST-20 keeps same-version as no-op and target 2+ unavailable with zero apply", async () => {
    const owner = ownerForId("owner-a");
    for (const testCase of [
      { currentVersion: 0, targetVersion: 2, outcome: "unavailable" },
      { currentVersion: 1, targetVersion: 2, outcome: "unavailable" },
      { currentVersion: 1, targetVersion: 1, outcome: "noop" },
    ] as const) {
      let inspectCalls = 0;
      let applyCalls = 0;
      const host: SchemaMigrationHostPort = {
        async inspect() {
          inspectCalls += 1;
          return {
            currentVersion: testCase.currentVersion,
            integrityDigest: testCase.currentVersion === 0 ? DIGEST_0 : DIGEST_1,
          };
        },
        async apply() {
          applyCalls += 1;
          throw new Error("production target boundary must not apply");
        },
      };
      const coordinator = createSchemaMigrationCoordinator({
        host,
        catalog: getCurrentRuntimeMigrationCatalog(),
      });
      const action = coordinator.inspectAndMigrate({
        owner: cloneOwner(owner),
        namespace: owner.namespace,
        targetVersion: testCase.targetVersion,
        leaseFence: 7n,
        idempotencyKey: `production-boundary-${testCase.currentVersion}-${testCase.targetVersion}`,
      });

      if (testCase.outcome === "unavailable") {
        await expectMigrationFailure(action, "SCHEMA_PATH_UNAVAILABLE");
      } else {
        await expect(action).resolves.toEqual({
          currentVersion: 1,
          targetVersion: 1,
          stepReceipts: [],
        });
      }
      expect(inspectCalls).toBe(1);
      expect(applyCalls).toBe(0);
    }
  });

  it("TEST-21 keeps the catalog internal, literal-owned, and discovery-free", () => {
    const source = readFileSync(
      new URL("../../src/storage/schema-migration.ts", import.meta.url),
      "utf8",
    );
    const exportNames = [...source.matchAll(/^export function\s+([A-Za-z0-9_]+)/gm)]
      .map((match) => match[1]);
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);

    expect(exportNames).toEqual([
      "getCurrentRuntimeMigrationCatalog",
      "snapshotSchemaApplyInput",
      "createSchemaMigrationCoordinator",
    ]);
    expect(new Set(imports)).toEqual(new Set([
      "../kernel/identity.js",
      "../kernel/store.js",
      "../kernel/runtime-error.js",
    ]));
    expect(source.match(/runtime-schema\.compat-epoch:0-1/g)).toHaveLength(1);
    expect(source.match(/const CURRENT_RUNTIME_MIGRATION_CATALOG\s*=/g)).toHaveLength(1);
    expect(source.match(/CURRENT_RUNTIME_MIGRATION_CATALOG/g)).toHaveLength(2);
    expect(source).not.toMatch(/migration-matrix-v1|\.json["']|node:fs|\bprocess\b|\bimport\.meta\b|\breaddir\b|\bfetch\b|\bDeno\b|\bBun\b/);

    for (const publicSource of [
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
      readFileSync(new URL("../../src/package-info.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../fixtures/item-01/export-manifest.v2.json", import.meta.url), "utf8"),
      readFileSync(new URL("../../../../api-report/@prologue-sdk.api.md", import.meta.url), "utf8"),
    ]) {
      expect(publicSource).not.toContain("getCurrentRuntimeMigrationCatalog");
    }
  });
});
