import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  createSessionCore,
  projectP0SessionSnapshot,
  transitionSessionCore,
} from "../../src/session/core/index.js";
import type {
  SessionCoreRecord,
  SessionDomainResult,
  SessionSnapshot,
  SessionState,
  SessionStateCommand,
} from "../../src/session/core/index.js";

type JsonRuntimeIdentity = {
  app: { appId: string; appVersion: string; dataCompatibilityVersion: number };
  ownerSubjectId: string;
  runtimeInstanceId: string;
  namespaceDigest: string;
};

type JsonExactRef<K extends "session" | "secure-content"> = {
  kind: K;
  id: string;
  revision: number;
};

type JsonSessionCoreRecord = {
  schemaVersion: 1;
  owner: { appId: string; ownerSubjectId: string };
  ownerNamespaceDigest: string;
  ref: JsonExactRef<"session">;
  state: SessionState;
  persistence: "ephemeral" | "encrypted";
  createdAtMs: number;
  updatedAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
};

type JsonSessionSnapshot = {
  ref: JsonExactRef<"session">;
  state: Exclude<SessionState, "purged">;
  persistence: "ephemeral" | "encrypted";
  tags: [];
  favorite: false;
  metadataFingerprint: string;
  createdAtMs: number;
  updatedAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
};

type JsonDestroyReceipt = {
  ref: JsonExactRef<"secure-content">;
  keyDestroyed: boolean;
  cleanup: "pending" | "complete";
  idempotencyKey: string;
};

type JsonSessionKeyDestructionProof = {
  ref: JsonExactRef<"secure-content">;
  keyDestroyed: true;
};

type JsonKeyDisposition =
  | { kind: "not-required" }
  | { kind: "unknown" }
  | { kind: "destroyed"; receipt: JsonDestroyReceipt }
  | { kind: "destroyed"; proof: JsonSessionKeyDestructionProof };

type JsonSessionStateCommand =
  | { kind: "set-archive-state"; targetState: "active" | "archived" }
  | { kind: "begin-purge" }
  | { kind: "finish-purge"; keyDisposition: JsonKeyDisposition };

type JsonCreateInput = {
  runtimeIdentity: JsonRuntimeIdentity;
  sessionId: string;
  persistence: "ephemeral" | "encrypted";
  createdAtMs: number;
  keyScopeRef?: JsonExactRef<"secure-content">;
};

type JsonTransitionInput = {
  runtimeIdentity: JsonRuntimeIdentity;
  record: JsonSessionCoreRecord;
  expectedRevision: number;
  command: JsonSessionStateCommand;
  updatedAtMs: number;
};

type JsonProjectInput = {
  runtimeIdentity: JsonRuntimeIdentity;
  record: JsonSessionCoreRecord;
};

type JsonExpected =
  | { status: "ok"; value: JsonSessionCoreRecord | JsonSessionSnapshot }
  | { status: "error"; code: "SESSION_INVALID" | "SESSION_NOT_FOUND" | "INVALID_TRANSITION" | "PURGE_UNCERTAIN" }
  | { status: "error"; code: "REVISION_CONFLICT"; currentRevision: number };

type SessionLifecycleCaseV1 =
  | { caseId: string; operation: "create"; input: JsonCreateInput; expected: JsonExpected }
  | { caseId: string; operation: "transition"; input: JsonTransitionInput; expected: JsonExpected }
  | { caseId: string; operation: "project"; input: JsonProjectInput; expected: JsonExpected };

type SessionLifecycleFixtureV1 = {
  schemaVersion: 1;
  metadataOracle: {
    domainSeparator: string;
    canonicalJson: string;
    expectedDigest: string;
  };
  cases: SessionLifecycleCaseV1[];
};

type UnknownRecord = { [key: string]: unknown };

const FIXTURE_URL = new URL("../fixtures/item-04/session-lifecycle-v1.json", import.meta.url);
const SOURCE_CONFORMANCE_FIXTURE_URL = new URL(
  "../fixtures/item-04/session-domain-source-conformance-v1.json",
  import.meta.url,
);
const SOURCE_URL = new URL("../../src/session/core/domain/session-lifecycle.ts", import.meta.url);
const OPERATION_SOURCE_URL = new URL("../../src/session/core/domain/operation-ref.ts", import.meta.url);
const LEGACY_SESSION_SOURCE_URLS = [
  new URL("../../src/session/domain/session.ts", import.meta.url),
  new URL("../../src/session/domain/session-state.ts", import.meta.url),
  new URL("../../src/session/domain/session-persistence.ts", import.meta.url),
] as const;
const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const DOMAIN_SOURCE_ROOT = join(REPOSITORY_ROOT, "packages/sdk/src/session/domain");
const CORE_DOMAIN_SOURCE_ROOT = join(REPOSITORY_ROOT, "packages/sdk/src/session/core/domain");
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const EXPECTED_METADATA_DIGEST = "sha256:000b2414d77bc1d9ff7d82471b20cbf96463b73b57a435735ca23d8904270ee5";
const PRIMARY_NAMESPACE_DIGEST = "sha256:0297dfdfec0d39cb4540a07940a7b2d68bd51d76117f69689811166029bd82c3";
const EXPECTED_CASE_IDS = [
  "CASE-01-create-encrypted",
  "CASE-02-create-ephemeral",
  "CASE-03-create-restart-stable-owner",
  "CASE-04-create-same-id-owner-isolated",
  "CASE-05-create-key-policy-deny",
  "CASE-06-create-shape-value-deny",
  "CASE-07-project-default-metadata",
  "CASE-08-transition-archive",
  "CASE-09-transition-restore",
  "CASE-10-transition-purge-active",
  "CASE-11-transition-purge-archived",
  "CASE-12-transition-finish-encrypted-pending",
  "CASE-13-transition-finish-ephemeral",
  "CASE-14-transition-key-proof-uncertain",
  "CASE-15-transition-illegal-terminal",
  "CASE-16-transition-revision-conflict",
  "CASE-17-transition-time-revision-bound",
  "CASE-18-transition-repeat-concurrent-proposals",
] as const;

const LITERAL_TRANSITION_MATRIX = [
  { from: "active", persistence: "encrypted", command: { kind: "set-archive-state", targetState: "archived" }, to: "archived" },
  { from: "archived", persistence: "encrypted", command: { kind: "set-archive-state", targetState: "active" }, to: "active" },
  { from: "active", persistence: "encrypted", command: { kind: "begin-purge" }, to: "purging" },
  { from: "archived", persistence: "encrypted", command: { kind: "begin-purge" }, to: "purging" },
  { from: "purging", persistence: "ephemeral", command: { kind: "finish-purge", keyDisposition: { kind: "not-required" } }, to: "purged" },
  {
    from: "purging",
    persistence: "encrypted",
    command: {
      kind: "finish-purge",
      keyDisposition: {
        kind: "destroyed",
        proof: {
          ref: { kind: "secure-content", id: "key-primary", revision: 2 },
          keyDestroyed: true,
        },
      },
    },
    to: "purged",
  },
] as const satisfies readonly Readonly<{
  from: SessionState;
  persistence: "ephemeral" | "encrypted";
  command: SessionStateCommand;
  to: SessionState;
}>[];

function fixtureFailure(message: string): never {
  throw new Error(`invalid session fixture: ${message}`);
}

function clone<T>(input: T): T {
  return structuredClone(input);
}

function own(input: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(input, key);
}

function exactObject(input: unknown, expectedKeys: readonly string[], label: string): UnknownRecord {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    return fixtureFailure(`${label} prototype`);
  }
  const ownKeys = Reflect.ownKeys(input);
  if (
    ownKeys.length !== expectedKeys.length ||
    ownKeys.some((key, index) => typeof key !== "string" || key !== expectedKeys[index])
  ) {
    return fixtureFailure(`${label} keys`);
  }
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return fixtureFailure(`${label}.${key} descriptor`);
    }
  }
  return input as UnknownRecord;
}

function exactArray(input: unknown, label: string): unknown[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return fixtureFailure(`${label} array`);
  }
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== input.length + 1 || ownKeys[input.length] !== "length") {
    return fixtureFailure(`${label} sparse or extra keys`);
  }
  for (let index = 0; index < input.length; index += 1) {
    if (ownKeys[index] !== String(index)) {
      return fixtureFailure(`${label} index ${index}`);
    }
  }
  return input;
}

function stringValue(value: unknown, label: string): string {
  return typeof value === "string" ? value : fixtureFailure(`${label} string`);
}

function numberValue(value: unknown, label: string): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : fixtureFailure(`${label} number`);
}

function assertIdentifier(value: unknown, label: string): asserts value is string {
  if (
    typeof value !== "string" ||
    new TextEncoder().encode(value).byteLength < 1 ||
    new TextEncoder().encode(value).byteLength > 256 ||
    !ID_PATTERN.test(value)
  ) {
    fixtureFailure(`${label} identifier`);
  }
}

function assertDigest(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value)) {
    fixtureFailure(`${label} digest`);
  }
}

function assertRevision(value: unknown, label: string): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Object.is(value, -0) ||
    value < 1 ||
    value > 2_147_483_647
  ) {
    fixtureFailure(`${label} revision`);
  }
}

function assertTime(value: unknown, label: string): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Object.is(value, -0) ||
    value < 0 ||
    value > Number.MAX_SAFE_INTEGER
  ) {
    fixtureFailure(`${label} time`);
  }
}

function hashLiteral(value: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(value, "utf8").digest("hex")}`;
}

function ownerDigestOracle(appId: string, ownerSubjectId: string): `sha256:${string}` {
  const canonicalJson = `{"appId":${JSON.stringify(appId)},"ownerSubjectId":${JSON.stringify(ownerSubjectId)}}`;
  return hashLiteral(`prologue-owner-namespace-v1\0${canonicalJson}`);
}

function parseRuntimeIdentity(input: unknown, label: string): void {
  const runtime = exactObject(
    input,
    ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"],
    label,
  );
  const app = exactObject(
    runtime["app"],
    ["appId", "appVersion", "dataCompatibilityVersion"],
    `${label}.app`,
  );
  const appId = stringValue(app["appId"], `${label}.app.appId`);
  const appVersion = stringValue(app["appVersion"], `${label}.app.appVersion`);
  const dataCompatibilityVersion = numberValue(
    app["dataCompatibilityVersion"],
    `${label}.app.dataCompatibilityVersion`,
  );
  const ownerSubjectId = stringValue(runtime["ownerSubjectId"], `${label}.ownerSubjectId`);
  const runtimeInstanceId = stringValue(runtime["runtimeInstanceId"], `${label}.runtimeInstanceId`);
  const namespaceDigest = runtime["namespaceDigest"];
  if (
    !/^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(appId) ||
    !/^\d+\.\d+\.\d+$/.test(appVersion) ||
    !Number.isInteger(dataCompatibilityVersion) ||
    dataCompatibilityVersion < 1 ||
    !HOST_ID_PATTERN.test(ownerSubjectId) ||
    !HOST_ID_PATTERN.test(runtimeInstanceId)
  ) {
    fixtureFailure(`${label} identity values`);
  }
  assertDigest(namespaceDigest, `${label}.namespaceDigest`);
  if (namespaceDigest !== ownerDigestOracle(appId, ownerSubjectId)) {
    fixtureFailure(`${label} namespace binding`);
  }
}

function parseRef(input: unknown, kind: "session" | "secure-content", label: string): void {
  const ref = exactObject(input, ["kind", "id", "revision"], label);
  if (ref["kind"] !== kind) {
    fixtureFailure(`${label}.kind`);
  }
  assertIdentifier(ref["id"], `${label}.id`);
  assertRevision(ref["revision"], `${label}.revision`);
}

function parseOwner(input: unknown, label: string): `sha256:${string}` {
  const owner = exactObject(input, ["appId", "ownerSubjectId"], label);
  const appId = stringValue(owner["appId"], `${label}.appId`);
  const ownerSubjectId = stringValue(owner["ownerSubjectId"], `${label}.ownerSubjectId`);
  if (!/^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/.test(appId) || !HOST_ID_PATTERN.test(ownerSubjectId)) {
    return fixtureFailure(`${label} values`);
  }
  return ownerDigestOracle(appId, ownerSubjectId);
}

function parseRecord(input: unknown, label: string): void {
  const hasKey = typeof input === "object" && input !== null && own(input, "keyScopeRef");
  const keys = [
    "schemaVersion",
    "owner",
    "ownerNamespaceDigest",
    "ref",
    "state",
    "persistence",
    "createdAtMs",
    "updatedAtMs",
    ...(hasKey ? ["keyScopeRef"] : []),
  ];
  const record = exactObject(input, keys, label);
  if (record["schemaVersion"] !== 1) {
    fixtureFailure(`${label}.schemaVersion`);
  }
  const ownerDigest = parseOwner(record["owner"], `${label}.owner`);
  assertDigest(record["ownerNamespaceDigest"], `${label}.ownerNamespaceDigest`);
  if (record["ownerNamespaceDigest"] !== ownerDigest) {
    fixtureFailure(`${label}.ownerNamespaceDigest binding`);
  }
  parseRef(record["ref"], "session", `${label}.ref`);
  const state = record["state"];
  const persistence = record["persistence"];
  if (state !== "active" && state !== "archived" && state !== "purging" && state !== "purged") {
    fixtureFailure(`${label}.state`);
  }
  if (persistence !== "ephemeral" && persistence !== "encrypted") {
    fixtureFailure(`${label}.persistence`);
  }
  assertTime(record["createdAtMs"], `${label}.createdAtMs`);
  assertTime(record["updatedAtMs"], `${label}.updatedAtMs`);
  if (record["updatedAtMs"] < record["createdAtMs"]) {
    fixtureFailure(`${label} time order`);
  }
  if (hasKey) {
    parseRef(record["keyScopeRef"], "secure-content", `${label}.keyScopeRef`);
  }
  const keyRequired = persistence === "encrypted" && state !== "purged";
  if (keyRequired !== hasKey) {
    fixtureFailure(`${label} key policy`);
  }
}

function parseSnapshot(input: unknown, label: string): void {
  const hasKey = typeof input === "object" && input !== null && own(input, "keyScopeRef");
  const keys = [
    "ref",
    "state",
    "persistence",
    "tags",
    "favorite",
    "metadataFingerprint",
    "createdAtMs",
    "updatedAtMs",
    ...(hasKey ? ["keyScopeRef"] : []),
  ];
  const snapshot = exactObject(input, keys, label);
  parseRef(snapshot["ref"], "session", `${label}.ref`);
  if (snapshot["state"] !== "active" && snapshot["state"] !== "archived" && snapshot["state"] !== "purging") {
    fixtureFailure(`${label}.state`);
  }
  if (snapshot["persistence"] !== "ephemeral" && snapshot["persistence"] !== "encrypted") {
    fixtureFailure(`${label}.persistence`);
  }
  if (exactArray(snapshot["tags"], `${label}.tags`).length !== 0 || snapshot["favorite"] !== false) {
    fixtureFailure(`${label} metadata defaults`);
  }
  assertDigest(snapshot["metadataFingerprint"], `${label}.metadataFingerprint`);
  assertTime(snapshot["createdAtMs"], `${label}.createdAtMs`);
  assertTime(snapshot["updatedAtMs"], `${label}.updatedAtMs`);
  if (hasKey) {
    parseRef(snapshot["keyScopeRef"], "secure-content", `${label}.keyScopeRef`);
  }
  if (own(snapshot, "title")) {
    fixtureFailure(`${label}.title must be absent`);
  }
}

function parseDestroyReceipt(input: unknown, label: string): void {
  const receipt = exactObject(input, ["ref", "keyDestroyed", "cleanup", "idempotencyKey"], label);
  parseRef(receipt["ref"], "secure-content", `${label}.ref`);
  if (typeof receipt["keyDestroyed"] !== "boolean") {
    fixtureFailure(`${label}.keyDestroyed`);
  }
  if (receipt["cleanup"] !== "pending" && receipt["cleanup"] !== "complete") {
    fixtureFailure(`${label}.cleanup`);
  }
  assertIdentifier(receipt["idempotencyKey"], `${label}.idempotencyKey`);
}

function parseKeyDisposition(input: unknown, label: string): void {
  if (typeof input !== "object" || input === null) {
    fixtureFailure(`${label} object`);
  }
  const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
  if (!kindDescriptor || !("value" in kindDescriptor)) {
    fixtureFailure(`${label}.kind`);
  }
  const kind = kindDescriptor.value;
  if (kind === "not-required" || kind === "unknown") {
    exactObject(input, ["kind"], label);
    return;
  }
  if (kind !== "destroyed") {
    fixtureFailure(`${label} discriminant`);
  }
  const disposition = exactObject(input, ["kind", "receipt"], label);
  parseDestroyReceipt(disposition["receipt"], `${label}.receipt`);
}

function parseCommand(input: unknown, label: string): void {
  if (typeof input !== "object" || input === null) {
    fixtureFailure(`${label} object`);
  }
  const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
  if (!kindDescriptor || !("value" in kindDescriptor)) {
    fixtureFailure(`${label}.kind`);
  }
  const kind = kindDescriptor.value;
  if (kind === "begin-purge") {
    exactObject(input, ["kind"], label);
    return;
  }
  if (kind === "set-archive-state") {
    const command = exactObject(input, ["kind", "targetState"], label);
    if (command["targetState"] !== "active" && command["targetState"] !== "archived") {
      fixtureFailure(`${label}.targetState`);
    }
    return;
  }
  if (kind !== "finish-purge") {
    fixtureFailure(`${label} discriminant`);
  }
  const command = exactObject(input, ["kind", "keyDisposition"], label);
  parseKeyDisposition(command["keyDisposition"], `${label}.keyDisposition`);
}

function parseCreateInput(input: unknown, label: string): void {
  const hasKey = typeof input === "object" && input !== null && own(input, "keyScopeRef");
  const createInput = exactObject(
    input,
    ["runtimeIdentity", "sessionId", "persistence", "createdAtMs", ...(hasKey ? ["keyScopeRef"] : [])],
    label,
  );
  parseRuntimeIdentity(createInput["runtimeIdentity"], `${label}.runtimeIdentity`);
  stringValue(createInput["sessionId"], `${label}.sessionId`);
  if (createInput["persistence"] !== "ephemeral" && createInput["persistence"] !== "encrypted") {
    fixtureFailure(`${label}.persistence`);
  }
  assertTime(createInput["createdAtMs"], `${label}.createdAtMs`);
  if (hasKey) {
    parseRef(createInput["keyScopeRef"], "secure-content", `${label}.keyScopeRef`);
  }
}

function parseTransitionInput(input: unknown, label: string): void {
  const transitionInput = exactObject(
    input,
    ["runtimeIdentity", "record", "expectedRevision", "command", "updatedAtMs"],
    label,
  );
  parseRuntimeIdentity(transitionInput["runtimeIdentity"], `${label}.runtimeIdentity`);
  parseRecord(transitionInput["record"], `${label}.record`);
  assertRevision(transitionInput["expectedRevision"], `${label}.expectedRevision`);
  parseCommand(transitionInput["command"], `${label}.command`);
  assertTime(transitionInput["updatedAtMs"], `${label}.updatedAtMs`);
}

function parseProjectInput(input: unknown, label: string): void {
  const projectInput = exactObject(input, ["runtimeIdentity", "record"], label);
  parseRuntimeIdentity(projectInput["runtimeIdentity"], `${label}.runtimeIdentity`);
  parseRecord(projectInput["record"], `${label}.record`);
}

function parseExpected(input: unknown, operation: "create" | "transition" | "project", label: string): void {
  if (typeof input !== "object" || input === null) {
    fixtureFailure(`${label} object`);
  }
  const statusDescriptor = Object.getOwnPropertyDescriptor(input, "status");
  if (!statusDescriptor || !("value" in statusDescriptor)) {
    fixtureFailure(`${label}.status`);
  }
  if (statusDescriptor.value === "ok") {
    const expected = exactObject(input, ["status", "value"], label);
    if (operation === "project") {
      parseSnapshot(expected["value"], `${label}.value`);
    } else {
      parseRecord(expected["value"], `${label}.value`);
    }
    return;
  }
  if (statusDescriptor.value !== "error") {
    fixtureFailure(`${label}.status discriminant`);
  }
  const codeDescriptor = Object.getOwnPropertyDescriptor(input, "code");
  if (!codeDescriptor || !("value" in codeDescriptor)) {
    fixtureFailure(`${label}.code`);
  }
  if (codeDescriptor.value === "REVISION_CONFLICT") {
    const expected = exactObject(input, ["status", "code", "currentRevision"], label);
    assertRevision(expected["currentRevision"], `${label}.currentRevision`);
    return;
  }
  if (
    codeDescriptor.value !== "SESSION_INVALID" &&
    codeDescriptor.value !== "SESSION_NOT_FOUND" &&
    codeDescriptor.value !== "INVALID_TRANSITION" &&
    codeDescriptor.value !== "PURGE_UNCERTAIN"
  ) {
    fixtureFailure(`${label}.code discriminant`);
  }
  exactObject(input, ["status", "code"], label);
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function parseFixture(input: unknown): SessionLifecycleFixtureV1 {
  const fixture = exactObject(input, ["schemaVersion", "metadataOracle", "cases"], "fixture");
  if (fixture["schemaVersion"] !== 1) {
    fixtureFailure("schemaVersion");
  }
  const metadata = exactObject(
    fixture["metadataOracle"],
    ["domainSeparator", "canonicalJson", "expectedDigest"],
    "fixture.metadataOracle",
  );
  if (
    metadata["domainSeparator"] !== "prologue-session-metadata-v1\0" ||
    metadata["canonicalJson"] !== "{\"title\":null,\"tags\":[],\"favorite\":false}" ||
    metadata["expectedDigest"] !== EXPECTED_METADATA_DIGEST
  ) {
    fixtureFailure("metadataOracle literals");
  }
  assertDigest(metadata["expectedDigest"], "fixture.metadataOracle.expectedDigest");

  const cases = exactArray(fixture["cases"], "fixture.cases");
  if (cases.length !== EXPECTED_CASE_IDS.length) {
    fixtureFailure("case count");
  }
  const seen = new Set<string>();
  let previousCaseId: string | undefined;
  for (let index = 0; index < cases.length; index += 1) {
    const row = exactObject(cases[index], ["caseId", "operation", "input", "expected"], `case[${index}]`);
    const caseId = stringValue(row["caseId"], `case[${index}].caseId`);
    assertIdentifier(caseId, `case[${index}].caseId`);
    if (caseId !== EXPECTED_CASE_IDS[index] || seen.has(caseId)) {
      fixtureFailure(`case[${index}] identity`);
    }
    if (previousCaseId !== undefined && compareCodeUnits(previousCaseId, caseId) >= 0) {
      fixtureFailure(`case[${index}] order`);
    }
    seen.add(caseId);
    previousCaseId = caseId;
    const operation = row["operation"];
    if (operation === "create") {
      parseCreateInput(row["input"], `${caseId}.input`);
    } else if (operation === "transition") {
      parseTransitionInput(row["input"], `${caseId}.input`);
    } else if (operation === "project") {
      parseProjectInput(row["input"], `${caseId}.input`);
    } else {
      fixtureFailure(`${caseId}.operation`);
    }
    parseExpected(row["expected"], operation, `${caseId}.expected`);
  }
  return input as SessionLifecycleFixtureV1;
}

async function loadFixture(): Promise<Readonly<{
  raw: string;
  fixture: SessionLifecycleFixtureV1;
}>> {
  const raw = await readFile(FIXTURE_URL, "utf8");
  return Object.freeze({ raw, fixture: parseFixture(JSON.parse(raw) as unknown) });
}

function fixtureCase(
  fixture: SessionLifecycleFixtureV1,
  caseId: (typeof EXPECTED_CASE_IDS)[number],
): SessionLifecycleCaseV1 {
  return fixture.cases.find((row) => row.caseId === caseId) ?? fixtureFailure(`missing ${caseId}`);
}

function createCase(
  fixture: SessionLifecycleFixtureV1,
  caseId: (typeof EXPECTED_CASE_IDS)[number],
): Extract<SessionLifecycleCaseV1, { operation: "create" }> {
  const row = fixtureCase(fixture, caseId);
  return row.operation === "create" ? row : fixtureFailure(`${caseId} is not create`);
}

function transitionCase(
  fixture: SessionLifecycleFixtureV1,
  caseId: (typeof EXPECTED_CASE_IDS)[number],
): Extract<SessionLifecycleCaseV1, { operation: "transition" }> {
  const row = fixtureCase(fixture, caseId);
  return row.operation === "transition" ? row : fixtureFailure(`${caseId} is not transition`);
}

function projectCase(
  fixture: SessionLifecycleFixtureV1,
  caseId: (typeof EXPECTED_CASE_IDS)[number],
): Extract<SessionLifecycleCaseV1, { operation: "project" }> {
  const row = fixtureCase(fixture, caseId);
  return row.operation === "project" ? row : fixtureFailure(`${caseId} is not project`);
}

function fixtureRecord(row: SessionLifecycleCaseV1): JsonSessionCoreRecord {
  if (row.expected.status !== "ok" || row.operation === "project") {
    return fixtureFailure(`${row.caseId} has no record expected`);
  }
  return row.expected.value as JsonSessionCoreRecord;
}

function expectExactGraph(actual: unknown, expected: unknown): void {
  if (typeof expected !== "object" || expected === null) {
    expect(Object.is(actual, expected)).toBe(true);
    return;
  }
  expect(typeof actual).toBe("object");
  expect(actual).not.toBeNull();
  if (typeof actual !== "object" || actual === null) {
    return;
  }
  expect(Object.getPrototypeOf(actual)).toBe(Object.getPrototypeOf(expected));
  const actualKeys = Reflect.ownKeys(actual);
  const expectedKeys = Reflect.ownKeys(expected);
  expect(actualKeys).toEqual(expectedKeys);
  for (const key of expectedKeys) {
    const actualDescriptor = Object.getOwnPropertyDescriptor(actual, key);
    const expectedDescriptor = Object.getOwnPropertyDescriptor(expected, key);
    expect(actualDescriptor).toBeDefined();
    expect(expectedDescriptor).toBeDefined();
    expect(actualDescriptor && "value" in actualDescriptor).toBe(true);
    expect(expectedDescriptor && "value" in expectedDescriptor).toBe(true);
    expect(actualDescriptor?.enumerable).toBe(expectedDescriptor?.enumerable);
    if (
      actualDescriptor &&
      expectedDescriptor &&
      "value" in actualDescriptor &&
      "value" in expectedDescriptor
    ) {
      expectExactGraph(actualDescriptor.value, expectedDescriptor.value);
    }
  }
}

function expectDeepFrozen(input: unknown, seen: WeakSet<object> = new WeakSet()): void {
  if (typeof input !== "object" || input === null || seen.has(input)) {
    return;
  }
  seen.add(input);
  expect(Object.isFrozen(input)).toBe(true);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) {
      expectDeepFrozen(descriptor.value, seen);
    }
  }
}

function runFixtureCase(row: SessionLifecycleCaseV1): unknown {
  if (row.operation === "create") {
    return createSessionCore(row.input);
  }
  if (row.operation === "transition") {
    return transitionSessionCore(row.input);
  }
  return projectP0SessionSnapshot(row.input);
}

function expectError(
  result: unknown,
  code: "SESSION_INVALID" | "SESSION_NOT_FOUND" | "INVALID_TRANSITION" | "PURGE_UNCERTAIN",
): void {
  expectExactGraph(result, { status: "error", code });
  expectDeepFrozen(result);
}

function expectConflict(result: unknown, currentRevision: number): void {
  expectExactGraph(result, { status: "error", code: "REVISION_CONFLICT", currentRevision });
  expectDeepFrozen(result);
}

function okRecord(result: SessionDomainResult<SessionCoreRecord>): Readonly<SessionCoreRecord> {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") {
    throw new Error(`expected record, received ${result.code}`);
  }
  expectDeepFrozen(result);
  return result.value;
}

function okSnapshot(result: SessionDomainResult<SessionSnapshot>): Readonly<SessionSnapshot> {
  expect(result.status).toBe("ok");
  if (result.status !== "ok") {
    throw new Error(`expected snapshot, received ${result.code}`);
  }
  expectDeepFrozen(result);
  return result.value;
}

function primaryRuntime(fixture: SessionLifecycleFixtureV1): JsonRuntimeIdentity {
  return clone(createCase(fixture, "CASE-01-create-encrypted").input.runtimeIdentity);
}

function primaryRecord(fixture: SessionLifecycleFixtureV1): JsonSessionCoreRecord {
  return clone(fixtureRecord(createCase(fixture, "CASE-01-create-encrypted")));
}

function makeRecord(
  fixture: SessionLifecycleFixtureV1,
  state: SessionState,
  persistence: "ephemeral" | "encrypted",
  revision: number,
  updatedAtMs: number,
): JsonSessionCoreRecord {
  const record = primaryRecord(fixture);
  record.state = state;
  record.persistence = persistence;
  record.ref.revision = revision;
  record.updatedAtMs = updatedAtMs;
  if (persistence === "ephemeral" || state === "purged") {
    delete record.keyScopeRef;
  }
  return record;
}

function transitionInput(
  fixture: SessionLifecycleFixtureV1,
  record: JsonSessionCoreRecord,
  command: JsonSessionStateCommand,
  updatedAtMs: number,
  expectedRevision: number = record.ref.revision,
): JsonTransitionInput {
  return {
    runtimeIdentity: primaryRuntime(fixture),
    record: clone(record),
    expectedRevision,
    command: clone(command),
    updatedAtMs,
  };
}

describe("CTR-ITEM-04-001 Session core domain", () => {
  it("[TEST-01] closed-parses all 18 fixture rows and verifies literal expected results and metadata hash", async () => {
    const { raw, fixture } = await loadFixture();
    expect(fixture.cases).toHaveLength(18);
    expect(fixture.cases.map((row) => row.caseId)).toEqual(EXPECTED_CASE_IDS);
    expect(hashLiteral(fixture.metadataOracle.domainSeparator + fixture.metadataOracle.canonicalJson))
      .toBe(EXPECTED_METADATA_DIGEST);
    expect(fixture.metadataOracle.expectedDigest).toBe(EXPECTED_METADATA_DIGEST);
    for (const forbiddenKey of [
      "\"plaintext\"",
      "\"ciphertext\"",
      "\"aad\"",
      "\"path\"",
      "\"body\"",
      "\"message\"",
      "\"stack\"",
      "\"cause\"",
      "\"proofRef\"",
    ]) {
      expect(raw).not.toContain(forbiddenKey);
    }

    for (const row of fixture.cases) {
      if (row.caseId === "CASE-12-transition-finish-encrypted-pending") {
        expectError(runFixtureCase(row), "SESSION_INVALID");
        continue;
      }
      const actual = runFixtureCase(row);
      expectExactGraph(actual, row.expected);
      expectDeepFrozen(actual);
    }
  });

  it("[TEST-02] creates encrypted and ephemeral active records as fresh deep-frozen graphs", async () => {
    const { fixture } = await loadFixture();
    for (const caseId of ["CASE-01-create-encrypted", "CASE-02-create-ephemeral"] as const) {
      const row = createCase(fixture, caseId);
      const first = okRecord(createSessionCore(row.input));
      const second = okRecord(createSessionCore(row.input));
      expect(first).toEqual(row.expected.status === "ok" ? row.expected.value : undefined);
      expect(first).not.toBe(second);
      expect(first.owner).not.toBe(second.owner);
      expect(first.ref).not.toBe(second.ref);
      expect(first.state).toBe("active");
      expect(first.ref.revision).toBe(1);
      expect(first.createdAtMs).toBe(first.updatedAtMs);
      if (row.input.persistence === "encrypted") {
        expect(first.keyScopeRef).toEqual(row.input.keyScopeRef);
        expect(first.keyScopeRef).not.toBe(row.input.keyScopeRef);
      } else {
        expect(own(first, "keyScopeRef")).toBe(false);
      }
    }
  });

  it("[TEST-03] keeps restart owner identity stable and isolates the same session id across owners", async () => {
    const { fixture } = await loadFixture();
    const restartRow = createCase(fixture, "CASE-03-create-restart-stable-owner");
    const isolatedRow = createCase(fixture, "CASE-04-create-same-id-owner-isolated");
    const baselineInput = clone(restartRow.input);
    baselineInput.runtimeIdentity.app.appVersion = "1.0.0";
    baselineInput.runtimeIdentity.app.dataCompatibilityVersion = 1;
    baselineInput.runtimeIdentity.runtimeInstanceId = "runtime:one";

    const baseline = okRecord(createSessionCore(baselineInput));
    const restarted = okRecord(createSessionCore(restartRow.input));
    const isolated = okRecord(createSessionCore(isolatedRow.input));
    expect(restarted.owner).toEqual(baseline.owner);
    expect(restarted.ownerNamespaceDigest).toBe(baseline.ownerNamespaceDigest);
    expect(restarted.ref).toEqual(baseline.ref);
    expect(isolated.ref).toEqual(restarted.ref);
    expect(isolated.owner).not.toEqual(restarted.owner);
    expect(isolated.ownerNamespaceDigest).not.toBe(restarted.ownerNamespaceDigest);
    expect(Reflect.ownKeys(restarted)).not.toContain("runtimeInstanceId");
    expect(Reflect.ownKeys(restarted)).not.toContain("appVersion");
    expect(Reflect.ownKeys(restarted)).not.toContain("dataCompatibilityVersion");
  });

  it("[TEST-04] rejects descriptor, prototype, sparse, proxy, and explicit-undefined attacks without getters", async () => {
    const { fixture } = await loadFixture();
    const operations: readonly Readonly<{ input: object; run: (input: unknown) => unknown }>[] = [
      { input: createCase(fixture, "CASE-01-create-encrypted").input, run: createSessionCore },
      { input: transitionCase(fixture, "CASE-08-transition-archive").input, run: transitionSessionCore },
      { input: projectCase(fixture, "CASE-07-project-default-metadata").input, run: projectP0SessionSnapshot },
    ];
    for (const operation of operations) {
      const extra = Object.assign(clone(operation.input), { unexpected: "injected" });
      expectError(operation.run(extra), "SESSION_INVALID");

      const missing = clone(operation.input) as UnknownRecord;
      delete missing["runtimeIdentity"];
      expectError(operation.run(missing), "SESSION_INVALID");

      const symbol = clone(operation.input);
      Object.defineProperty(symbol, Symbol("injected"), { enumerable: true, value: "injected" });
      expectError(operation.run(symbol), "SESSION_INVALID");

      let getterReads = 0;
      const accessor = clone(operation.input);
      Object.defineProperty(accessor, "runtimeIdentity", {
        configurable: true,
        enumerable: true,
        get() {
          getterReads += 1;
          throw new Error("raw-session-secret");
        },
      });
      expectError(operation.run(accessor), "SESSION_INVALID");
      expect(getterReads).toBe(0);

      expectError(operation.run(Object.create(operation.input)), "SESSION_INVALID");
      const classCandidate = Object.assign(new class {}, clone(operation.input));
      expectError(operation.run(classCandidate), "SESSION_INVALID");
      expectError(operation.run([]), "SESSION_INVALID");
      expectError(operation.run(new Array(3)), "SESSION_INVALID");

      const proxy = new Proxy(clone(operation.input), {
        ownKeys() {
          throw new Error("raw-session-proxy-secret");
        },
      });
      expectError(operation.run(proxy), "SESSION_INVALID");
      const descriptorProxy = new Proxy(clone(operation.input), {
        getOwnPropertyDescriptor() {
          throw new Error("raw-session-descriptor-secret");
        },
      });
      expectError(operation.run(descriptorProxy), "SESSION_INVALID");
      const prototypeProxy = new Proxy(clone(operation.input), {
        getPrototypeOf() {
          throw new Error("raw-session-prototype-secret");
        },
      });
      expectError(operation.run(prototypeProxy), "SESSION_INVALID");
      const revoked = Proxy.revocable(clone(operation.input), {});
      revoked.revoke();
      expectError(operation.run(revoked.proxy), "SESSION_INVALID");
    }

    const explicitUndefined = clone(createCase(fixture, "CASE-02-create-ephemeral").input);
    Object.defineProperty(explicitUndefined, "keyScopeRef", { enumerable: true, value: undefined });
    expectError(createSessionCore(explicitUndefined), "SESSION_INVALID");

    const runtimeAccessor = clone(createCase(fixture, "CASE-01-create-encrypted").input);
    let appGetterReads = 0;
    Object.defineProperty(runtimeAccessor.runtimeIdentity, "app", {
      enumerable: true,
      get() {
        appGetterReads += 1;
        throw new Error("raw-app-secret");
      },
    });
    expectError(createSessionCore(runtimeAccessor), "SESSION_INVALID");
    expect(appGetterReads).toBe(0);

    const recordAccessor = clone(transitionCase(fixture, "CASE-08-transition-archive").input);
    let stateGetterReads = 0;
    Object.defineProperty(recordAccessor.record, "state", {
      enumerable: true,
      get() {
        stateGetterReads += 1;
        throw new Error("raw-state-secret");
      },
    });
    expectError(transitionSessionCore(recordAccessor), "SESSION_INVALID");
    expect(stateGetterReads).toBe(0);
  });

  it("[TEST-05] rejects invalid ids, refs, times, digests, persistence, and key contradictions", async () => {
    const { fixture } = await loadFixture();
    const base = createCase(fixture, "CASE-01-create-encrypted").input;
    const invalidCreates: unknown[] = [];
    for (const sessionId of [
      "",
      "a".repeat(257),
      "bad/session",
      "bad\\session",
      " bad-session ",
      "bad\nsession",
      "bad-é",
    ]) {
      const input = clone(base);
      input.sessionId = sessionId;
      invalidCreates.push(input);
    }
    for (const createdAtMs of [-1, -0, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const input = clone(base);
      input.createdAtMs = createdAtMs;
      invalidCreates.push(input);
    }
    for (const createdAtMs of ["1000", 1000n]) {
      const input = clone(base) as unknown as UnknownRecord;
      input["createdAtMs"] = createdAtMs;
      invalidCreates.push(input);
    }
    const wrongPersistence = clone(base) as unknown as UnknownRecord;
    wrongPersistence["persistence"] = "plaintext";
    invalidCreates.push(wrongPersistence);
    const noEncryptedKey = clone(base);
    delete noEncryptedKey.keyScopeRef;
    invalidCreates.push(noEncryptedKey);
    const ephemeralWithKey = clone(base);
    ephemeralWithKey.persistence = "ephemeral";
    invalidCreates.push(ephemeralWithKey);
    const wrongKeyKind = clone(base);
    (wrongKeyKind.keyScopeRef as { kind: string }).kind = "session";
    invalidCreates.push(wrongKeyKind);
    for (const revision of [-0, 0, 1.5, "1", 1n, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648]) {
      const wrongKeyRevision = clone(base) as unknown as UnknownRecord;
      const keyScopeRef = wrongKeyRevision["keyScopeRef"] as UnknownRecord;
      keyScopeRef["revision"] = revision;
      invalidCreates.push(wrongKeyRevision);
    }
    const wrongDigest = clone(base);
    wrongDigest.runtimeIdentity.namespaceDigest = PRIMARY_NAMESPACE_DIGEST.toUpperCase();
    invalidCreates.push(wrongDigest);
    const mismatchedDigest = clone(base);
    mismatchedDigest.runtimeIdentity.namespaceDigest = EXPECTED_METADATA_DIGEST;
    invalidCreates.push(mismatchedDigest);
    const coercingId = clone(base) as unknown as UnknownRecord;
    let coercionCalls = 0;
    coercingId["sessionId"] = {
      toString() {
        coercionCalls += 1;
        return "session-coerced";
      },
    };
    invalidCreates.push(coercingId);

    for (const input of invalidCreates) {
      expectError(createSessionCore(input), "SESSION_INVALID");
    }
    expect(coercionCalls).toBe(0);

    const invalidRecords: unknown[] = [
      (() => { const value = primaryRecord(fixture); value.ownerNamespaceDigest = EXPECTED_METADATA_DIGEST; return value; })(),
      (() => { const value = primaryRecord(fixture); (value.ref as { kind: string }).kind = "operation"; return value; })(),
      (() => { const value = primaryRecord(fixture); value.ref.revision = 0; return value; })(),
      (() => { const value = primaryRecord(fixture); value.updatedAtMs = value.createdAtMs - 1; return value; })(),
      (() => { const value = primaryRecord(fixture); delete value.keyScopeRef; return value; })(),
      (() => { const value = primaryRecord(fixture); value.persistence = "ephemeral"; return value; })(),
    ];
    for (const revision of [-0, 1.5, "1", 1n, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648]) {
      const value = primaryRecord(fixture) as unknown as UnknownRecord;
      const ref = value["ref"] as UnknownRecord;
      ref["revision"] = revision;
      invalidRecords.push(value);
    }
    for (const record of invalidRecords) {
      expectError(projectP0SessionSnapshot({ runtimeIdentity: primaryRuntime(fixture), record }), "SESSION_INVALID");
    }

    for (const expectedRevision of [-0, 0, 1.5, "1", 1n, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648]) {
      const input = clone(transitionCase(fixture, "CASE-08-transition-archive").input) as unknown as UnknownRecord;
      input["expectedRevision"] = expectedRevision;
      expectError(transitionSessionCore(input), "SESSION_INVALID");
    }
  });

  it("[TEST-06] projects active, archived, and purging records with exact P0 metadata defaults", async () => {
    const { fixture } = await loadFixture();
    for (const [state, persistence, revision, updatedAtMs] of [
      ["active", "encrypted", 1, 1000],
      ["archived", "encrypted", 2, 2000],
      ["purging", "encrypted", 2, 2000],
      ["active", "ephemeral", 1, 1000],
      ["purging", "ephemeral", 2, 2000],
    ] as const) {
      const record = makeRecord(fixture, state, persistence, revision, updatedAtMs);
      const first = okSnapshot(projectP0SessionSnapshot({ runtimeIdentity: primaryRuntime(fixture), record }));
      const second = okSnapshot(projectP0SessionSnapshot({ runtimeIdentity: primaryRuntime(fixture), record }));
      expect(Reflect.ownKeys(first)).toEqual([
        "ref",
        "state",
        "persistence",
        "tags",
        "favorite",
        "metadataFingerprint",
        "createdAtMs",
        "updatedAtMs",
        ...(persistence === "encrypted" ? ["keyScopeRef"] : []),
      ]);
      expect(own(first, "title")).toBe(false);
      expect(first.tags).toEqual([]);
      expect(Object.isFrozen(first.tags)).toBe(true);
      expect(first.favorite).toBe(false);
      expect(first.metadataFingerprint).toBe(EXPECTED_METADATA_DIGEST);
      expect(first).not.toBe(second);
      expect(first.ref).not.toBe(second.ref);
      expect(first.tags).not.toBe(second.tags);
      if (persistence === "encrypted") {
        expect(first.keyScopeRef).not.toBe(second.keyScopeRef);
      } else {
        expect(own(first, "keyScopeRef")).toBe(false);
      }
    }
  });

  it("[TEST-07] maps purged and cross-owner projection to context-free SESSION_NOT_FOUND", async () => {
    const { fixture } = await loadFixture();
    const purged = fixtureRecord(transitionCase(fixture, "CASE-12-transition-finish-encrypted-pending"));
    expectError(
      projectP0SessionSnapshot({ runtimeIdentity: primaryRuntime(fixture), record: purged }),
      "SESSION_NOT_FOUND",
    );

    const crossOwner = createCase(fixture, "CASE-04-create-same-id-owner-isolated").input.runtimeIdentity;
    expectError(
      projectP0SessionSnapshot({ runtimeIdentity: crossOwner, record: primaryRecord(fixture) }),
      "SESSION_NOT_FOUND",
    );
  });

  it("[TEST-08] follows the independent literal archive, restore, begin, and finish transition matrix", async () => {
    const { fixture } = await loadFixture();
    for (const matrixRow of LITERAL_TRANSITION_MATRIX) {
      const revision = matrixRow.from === "active" ? 1 : 2;
      const record = makeRecord(fixture, matrixRow.from, matrixRow.persistence, revision, revision === 1 ? 1000 : 2000);
      const before = clone(record);
      const input = transitionInput(fixture, record, clone(matrixRow.command), 3000);
      const output = okRecord(transitionSessionCore(input));
      expect(output.state).toBe(matrixRow.to);
      expect(output.ref.revision).toBe(record.ref.revision + 1);
      expect(output.updatedAtMs).toBe(3000);
      expect(output.createdAtMs).toBe(record.createdAtMs);
      expect(output.owner).toEqual(record.owner);
      expect(output.ownerNamespaceDigest).toBe(record.ownerNamespaceDigest);
      expect(output.persistence).toBe(record.persistence);
      if (matrixRow.to === "purged") {
        expect(own(output, "keyScopeRef")).toBe(false);
      } else {
        expect(output.keyScopeRef).toEqual(record.keyScopeRef);
      }
      expectExactGraph(record, before);
    }
  });

  it("[TEST-09] rejects same-target, wrong-state, and terminal commands without changing the record", async () => {
    const { fixture } = await loadFixture();
    const cases: readonly Readonly<{ record: JsonSessionCoreRecord; command: JsonSessionStateCommand }>[] = [
      { record: makeRecord(fixture, "active", "encrypted", 1, 1000), command: { kind: "set-archive-state", targetState: "active" } },
      { record: makeRecord(fixture, "archived", "encrypted", 2, 2000), command: { kind: "set-archive-state", targetState: "archived" } },
      { record: makeRecord(fixture, "purging", "encrypted", 2, 2000), command: { kind: "begin-purge" } },
      { record: makeRecord(fixture, "purging", "encrypted", 2, 2000), command: { kind: "set-archive-state", targetState: "active" } },
      { record: makeRecord(fixture, "active", "encrypted", 1, 1000), command: { kind: "finish-purge", keyDisposition: { kind: "unknown" } } },
      { record: makeRecord(fixture, "purged", "encrypted", 3, 3000), command: { kind: "begin-purge" } },
    ];
    for (const row of cases) {
      const before = clone(row.record);
      expectError(
        transitionSessionCore(transitionInput(fixture, row.record, row.command, row.record.updatedAtMs + 1000)),
        "INVALID_TRANSITION",
      );
      expectExactGraph(row.record, before);
    }
  });

  it("[TEST-10] gives stale expected revision precedence over an otherwise illegal transition", async () => {
    const { fixture } = await loadFixture();
    const record = makeRecord(fixture, "active", "encrypted", 2, 2000);
    const input = transitionInput(
      fixture,
      record,
      { kind: "set-archive-state", targetState: "active" },
      3000,
      1,
    );
    expectConflict(transitionSessionCore(input), 2);

    const crossOwner = createCase(fixture, "CASE-04-create-same-id-owner-isolated").input.runtimeIdentity;
    input.runtimeIdentity = clone(crossOwner);
    expectError(transitionSessionCore(input), "SESSION_NOT_FOUND");
  });

  it("[TEST-11] rejects timestamp regression and max revision without overflow or proposal", async () => {
    const { fixture } = await loadFixture();
    const record = makeRecord(fixture, "active", "encrypted", 2, 2000);
    expectError(
      transitionSessionCore(transitionInput(fixture, record, { kind: "begin-purge" }, 1999)),
      "SESSION_INVALID",
    );
    const maxRecord = makeRecord(fixture, "active", "encrypted", 2_147_483_647, 2000);
    expectError(
      transitionSessionCore(transitionInput(fixture, maxRecord, { kind: "begin-purge" }, 3000)),
      "SESSION_INVALID",
    );
  });

  it("[TEST-12] accepts a narrow same-key encrypted destruction proof", async () => {
    const { fixture } = await loadFixture();
    const record = makeRecord(fixture, "purging", "encrypted", 2, 2000);
    const command: JsonSessionStateCommand = {
      kind: "finish-purge",
      keyDisposition: {
        kind: "destroyed",
        proof: {
          ref: { kind: "secure-content", id: "key-primary", revision: 2 },
          keyDestroyed: true,
        },
      },
    };
    const output = okRecord(transitionSessionCore(transitionInput(fixture, record, command, 3000)));
    expect(output.state).toBe("purged");
    expect(output.ref.revision).toBe(3);
    expect(own(output, "keyScopeRef")).toBe(false);
    expect(command.keyDisposition.kind === "destroyed" && "proof" in command.keyDisposition).toBe(true);
    if (command.keyDisposition.kind === "destroyed" && "proof" in command.keyDisposition) {
      expect(command.keyDisposition.proof.keyDestroyed).toBe(true);
    }
  });

  it("[TEST-13] freezes disposition mapping and rejects or preserves every uncertain purge proof branch", async () => {
    const { fixture } = await loadFixture();
    const encrypted = makeRecord(fixture, "purging", "encrypted", 2, 2000);
    const ephemeral = makeRecord(fixture, "purging", "ephemeral", 2, 2000);
    const validProof: JsonSessionKeyDestructionProof = {
      ref: { kind: "secure-content", id: "key-primary", revision: 2 },
      keyDestroyed: true,
    };

    expectError(
      transitionSessionCore(transitionInput(fixture, ephemeral, { kind: "finish-purge", keyDisposition: { kind: "unknown" } }, 3000)),
      "INVALID_TRANSITION",
    );
    expectError(
      transitionSessionCore(transitionInput(fixture, ephemeral, {
        kind: "finish-purge",
        keyDisposition: { kind: "destroyed", proof: clone(validProof) },
      }, 3000)),
      "INVALID_TRANSITION",
    );
    expectError(
      transitionSessionCore(transitionInput(fixture, encrypted, { kind: "finish-purge", keyDisposition: { kind: "not-required" } }, 3000)),
      "INVALID_TRANSITION",
    );
    expectError(
      transitionSessionCore(transitionInput(fixture, encrypted, { kind: "finish-purge", keyDisposition: { kind: "unknown" } }, 3000)),
      "PURGE_UNCERTAIN",
    );

    const falseProof = {
      ref: clone(validProof.ref),
      keyDestroyed: false,
    };
    expectError(
      transitionSessionCore(transitionInput(fixture, encrypted, {
        kind: "finish-purge",
        keyDisposition: { kind: "destroyed", proof: falseProof } as unknown as JsonKeyDisposition,
      }, 3000)),
      "PURGE_UNCERTAIN",
    );
    const foreignProof = clone(validProof);
    foreignProof.ref.id = "key-foreign";
    expectError(
      transitionSessionCore(transitionInput(fixture, encrypted, {
        kind: "finish-purge",
        keyDisposition: { kind: "destroyed", proof: foreignProof },
      }, 3000)),
      "PURGE_UNCERTAIN",
    );

    const malformedProof = clone(validProof) as JsonSessionKeyDestructionProof & { unexpected?: string };
    malformedProof.unexpected = "injected";
    expectError(
      transitionSessionCore(transitionInput(fixture, encrypted, {
        kind: "finish-purge",
        keyDisposition: { kind: "destroyed", proof: malformedProof },
      }, 3000)),
      "SESSION_INVALID",
    );

    let destroyCalls = 0;
    const commandWithDestroy = {
      kind: "finish-purge",
      keyDisposition: { kind: "unknown" },
      destroy() {
        destroyCalls += 1;
      },
    };
    const destroyInput = transitionInput(
      fixture,
      encrypted,
      { kind: "finish-purge", keyDisposition: { kind: "unknown" } },
      3000,
    );
    destroyInput.command = commandWithDestroy as unknown as JsonSessionStateCommand;
    expectError(
      transitionSessionCore(destroyInput),
      "SESSION_INVALID",
    );
    expect(destroyCalls).toBe(0);
  });

  it("[TEST-14] prevents caller, command, proof, and returned graph mutation from creating aliases", async () => {
    const { fixture } = await loadFixture();
    const createInput = clone(createCase(fixture, "CASE-01-create-encrypted").input);
    const created = okRecord(createSessionCore(createInput));
    const createdExpected = clone(created);
    createInput.runtimeIdentity.app.appId = "com.prologue.mutated";
    createInput.runtimeIdentity.ownerSubjectId = "owner:mutated";
    createInput.sessionId = "session-mutated";
    if (createInput.keyScopeRef) {
      createInput.keyScopeRef.id = "key-mutated";
    }
    expectExactGraph(created, createdExpected);
    expect(Reflect.set(created, "state", "archived")).toBe(false);
    expect(Reflect.set(created.ref, "revision", 2)).toBe(false);
    expect(Reflect.set(created.owner, "ownerSubjectId", "owner:mutated")).toBe(false);

    const record = makeRecord(fixture, "purging", "encrypted", 2, 2000);
    const command: JsonSessionStateCommand = {
      kind: "finish-purge",
      keyDisposition: {
        kind: "destroyed",
        proof: {
          ref: { kind: "secure-content", id: "key-primary", revision: 2 },
          keyDestroyed: true,
        },
      },
    };
    const transitioned = okRecord(transitionSessionCore(transitionInput(fixture, record, command, 3000)));
    const transitionedExpected = clone(transitioned);
    if (command.keyDisposition.kind === "destroyed" && "proof" in command.keyDisposition) {
      command.keyDisposition.proof.ref.id = "key-mutated";
    }
    record.state = "active";
    expectExactGraph(transitioned, transitionedExpected);

    const projected = okSnapshot(projectP0SessionSnapshot({
      runtimeIdentity: primaryRuntime(fixture),
      record: primaryRecord(fixture),
    }));
    expect(Reflect.set(projected.tags, "0", "mutated")).toBe(false);
    expect(projected.tags).toEqual([]);
  });

  it("[TEST-15] returns deterministic reference-distinct replay and competing pure proposals without a winner", async () => {
    const { fixture } = await loadFixture();
    const row = transitionCase(fixture, "CASE-18-transition-repeat-concurrent-proposals");
    const inputBefore = clone(row.input);
    const first = transitionSessionCore(row.input);
    const second = transitionSessionCore(row.input);
    expectExactGraph(first, row.expected);
    expectExactGraph(second, row.expected);
    expect(first).not.toBe(second);
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value).not.toBe(second.value);
      expect(first.value.ref).not.toBe(second.value.ref);
      expect(first.value.owner).not.toBe(second.value.owner);
    }
    expectExactGraph(row.input, inputBefore);

    const record = makeRecord(fixture, "active", "encrypted", 1, 1000);
    const archive = okRecord(transitionSessionCore(transitionInput(
      fixture,
      record,
      { kind: "set-archive-state", targetState: "archived" },
      2000,
    )));
    const purge = okRecord(transitionSessionCore(transitionInput(
      fixture,
      record,
      { kind: "begin-purge" },
      2000,
    )));
    expect(archive.ref.revision).toBe(2);
    expect(purge.ref.revision).toBe(2);
    expect(archive.state).toBe("archived");
    expect(purge.state).toBe("purging");
    expect(record.state).toBe("active");
    expect(record.ref.revision).toBe(1);
  });

  it("[TEST-16] keeps exact source exports/imports and excludes external authority or ambient state", async () => {
    const source = await readFile(SOURCE_URL, "utf8");
    const exports = [...source.matchAll(/^export\s+(?:type|interface|function)\s+([A-Za-z0-9_]+)/gm)]
      .map((match) => match[1]);
    expect(exports).toEqual([
      "SessionState",
      "SessionPersistence",
      "SessionSnapshot",
      "SessionCoreRecord",
      "CreateSessionCoreInput",
      "SessionKeyDestructionProof",
      "SessionKeyDisposition",
      "SessionStateCommand",
      "TransitionSessionCoreInput",
      "ProjectP0SessionSnapshotInput",
      "SessionDomainErrorCode",
      "SessionDomainResult",
      "createSessionCore",
      "transitionSessionCore",
      "projectP0SessionSnapshot",
    ]);
    const importPaths = [...source.matchAll(/from\s+"([^"]+)";/g)].map((match) => match[1]);
    expect(importPaths).toEqual([
      "../../../kernel/identity.js",
      "../../../kernel/sha256.js",
    ]);
    expect(LEGACY_SESSION_SOURCE_URLS.map((url) => existsSync(url))).toEqual([false, false, false]);
    expect(source).toContain("type ExactRef,\n  type OwnerScope,\n  type RuntimeIdentity,");
    expect(source).not.toContain("SecureContentDestroyReceipt");
    expect(source).not.toContain("receipt");
    for (const forbiddenPattern of [
      /\.\.\/\.\.\/host\//,
      /storage\/atomic-store/,
      /host\/secure-content/,
      /kernel\/clock/,
      /host\/errors/,
      /createRuntimeHostError/,
      /\bDate\s*\./,
      /\bperformance\s*\./,
      /Math\.random/,
      /crypto\.random/,
      /\bprocess\s*\./,
      /node:path/,
      /\blocaleCompare\b/,
      /\bstructuredClone\b/,
      /JSON\.stringify/,
      /\bWeakMap\b/,
      /\bMap\b/,
      /\bmutex\b/i,
      /\bqueue\b/i,
      /\bthrow\b/,
    ]) {
      expect(source).not.toMatch(forbiddenPattern);
    }
  });
});

type SourceConformanceImport = Readonly<{
  source: string;
  typeNames: readonly string[];
  moduleSpecifier: string;
}>;

type SourceConformanceProofCase = Readonly<{
  caseId: string;
  currentKeyRef: JsonExactRef<"secure-content"> | null;
  disposition: unknown;
  expectedCode: "SESSION_INVALID" | "INVALID_TRANSITION" | "PURGE_UNCERTAIN" | null;
  expectedState: "purging" | "purged";
  expectedKeyScopePresent: boolean;
}>;

type SourceConformanceFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-016";
  imports: readonly SourceConformanceImport[];
  proofCases: readonly SourceConformanceProofCase[];
  forbiddenDependencySegments: readonly string[];
}>;

type DomainSourceRecord = Readonly<{
  source: string;
  text: string;
  sourceFile: ts.SourceFile;
}>;

const EXPECTED_SOURCE_CONFORMANCE_IMPORTS = [
  {
    source: "packages/sdk/src/session/core/domain/operation-ref.ts",
    typeNames: ["ExactRef"],
    moduleSpecifier: "../../../kernel/identity.js",
  },
  {
    source: "packages/sdk/src/session/core/domain/session-lifecycle.ts",
    typeNames: ["ExactRef", "OwnerScope", "RuntimeIdentity"],
    moduleSpecifier: "../../../kernel/identity.js",
  },
] as const;

const EXPECTED_SOURCE_CONFORMANCE_PROOF_CASES = [
  {
    caseId: "proof-01-extra-cleanup",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 42 },
        keyDestroyed: true,
        cleanup: "complete",
      },
    },
    expectedCode: "SESSION_INVALID",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-02-false",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 42 },
        keyDestroyed: false,
      },
    },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-03-old-receipt",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      receipt: {
        ref: { kind: "secure-content", id: "key-proof", revision: 42 },
        keyDestroyed: true,
        cleanup: "complete",
        idempotencyKey: "destroy-key-proof",
      },
    },
    expectedCode: "SESSION_INVALID",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-04-revision-minus-one",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 40 },
        keyDestroyed: true,
      },
    },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-05-revision-max-overflow",
    currentKeyRef: { kind: "secure-content", id: "key-proof-max", revision: 2_147_483_647 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof-max", revision: 2_147_483_648 },
        keyDestroyed: true,
      },
    },
    expectedCode: "SESSION_INVALID",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-06-revision-plus-two",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 43 },
        keyDestroyed: true,
      },
    },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-07-revision-same",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 41 },
        keyDestroyed: true,
      },
    },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-08-unknown",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: { kind: "unknown" },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-09-valid",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-proof", revision: 42 },
        keyDestroyed: true,
      },
    },
    expectedCode: null,
    expectedState: "purged",
    expectedKeyScopePresent: false,
  },
  {
    caseId: "proof-10-wrong-id",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-other", revision: 42 },
        keyDestroyed: true,
      },
    },
    expectedCode: "PURGE_UNCERTAIN",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-11-wrong-kind",
    currentKeyRef: { kind: "secure-content", id: "key-proof", revision: 41 },
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "session", id: "key-proof", revision: 42 },
        keyDestroyed: true,
      },
    },
    expectedCode: "SESSION_INVALID",
    expectedState: "purging",
    expectedKeyScopePresent: true,
  },
  {
    caseId: "proof-12-ephemeral-mismatch",
    currentKeyRef: null,
    disposition: {
      kind: "destroyed",
      proof: {
        ref: { kind: "secure-content", id: "key-ephemeral", revision: 2 },
        keyDestroyed: true,
      },
    },
    expectedCode: "INVALID_TRANSITION",
    expectedState: "purging",
    expectedKeyScopePresent: false,
  },
] as const;

const EXPECTED_SOURCE_CONFORMANCE_FIXTURE = {
  schemaVersion: 1,
  fixtureId: "FX-ITEM-04-016",
  imports: EXPECTED_SOURCE_CONFORMANCE_IMPORTS,
  proofCases: EXPECTED_SOURCE_CONFORMANCE_PROOF_CASES,
  forbiddenDependencySegments: [
    "/host/",
    "/storage/",
    "/adapters/",
    "/providers/",
    "/ports/",
    "/application/",
  ],
} as const;

class SourceConformanceFixtureFailure extends Error {
  constructor(reason: string) {
    super(`invalid source conformance fixture: ${reason}`);
    this.name = "SourceConformanceFixtureFailure";
  }
}

function sourceConformanceFixtureFailure(reason: string): never {
  throw new SourceConformanceFixtureFailure(reason);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function parseDiagnosticsOf(sourceFile: ts.SourceFile): readonly ts.Diagnostic[] {
  return (sourceFile as unknown as {
    readonly parseDiagnostics?: readonly ts.Diagnostic[];
  }).parseDiagnostics ?? [];
}

function decodeSourceConformanceFixture(bytes: Uint8Array): string {
  if (
    bytes.length === 0 ||
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    bytes.includes(0x0d) ||
    bytes.includes(0x00) ||
    bytes[bytes.length - 1] !== 0x0a
  ) {
    return sourceConformanceFixtureFailure("framing");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return sourceConformanceFixtureFailure("encoding");
  }
}

function fixtureObjectNode(
  value: unknown,
  node: ts.Expression,
  expectedKeys: readonly string[],
  location: string,
): Readonly<{ record: Record<string, unknown>; nodes: readonly ts.Expression[] }> {
  if (!isPlainRecord(value) || !ts.isObjectLiteralExpression(node)) {
    return sourceConformanceFixtureFailure(`object-${location}`);
  }
  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== expectedKeys.length ||
    !ownKeys.every((key, index) => typeof key === "string" && key === expectedKeys[index]) ||
    node.properties.length !== expectedKeys.length
  ) {
    return sourceConformanceFixtureFailure(`keys-${location}`);
  }
  const nodes: ts.Expression[] = [];
  for (let index = 0; index < expectedKeys.length; index += 1) {
    const expectedKey = expectedKeys[index];
    const property = node.properties[index];
    if (
      expectedKey === undefined ||
      property === undefined ||
      !ts.isPropertyAssignment(property) ||
      !ts.isStringLiteral(property.name) ||
      property.name.text !== expectedKey ||
      !Object.prototype.hasOwnProperty.call(value, expectedKey)
    ) {
      return sourceConformanceFixtureFailure(`keys-${location}`);
    }
    nodes.push(property.initializer);
  }
  return Object.freeze({ record: value, nodes: Object.freeze(nodes) });
}

function fixtureArrayNode(
  value: unknown,
  node: ts.Expression,
  location: string,
): Readonly<{ values: readonly unknown[]; nodes: readonly ts.Expression[] }> {
  if (!Array.isArray(value) || !ts.isArrayLiteralExpression(node) || value.length !== node.elements.length) {
    return sourceConformanceFixtureFailure(`array-${location}`);
  }
  const nodes: ts.Expression[] = [];
  for (let index = 0; index < node.elements.length; index += 1) {
    const element = node.elements[index];
    if (element === undefined || ts.isOmittedExpression(element) || ts.isSpreadElement(element)) {
      return sourceConformanceFixtureFailure(`array-${location}`);
    }
    nodes.push(element);
  }
  return Object.freeze({ values: Object.freeze([...value]), nodes: Object.freeze(nodes) });
}

function assertExactJsonLiteral(
  value: unknown,
  node: ts.Expression,
  expected: unknown,
  location: string,
): void {
  if (expected === null) {
    if (value !== null || node.kind !== ts.SyntaxKind.NullKeyword) {
      sourceConformanceFixtureFailure(`literal-${location}`);
    }
    return;
  }
  if (typeof expected === "string") {
    if (value !== expected || !ts.isStringLiteral(node)) {
      sourceConformanceFixtureFailure(`literal-${location}`);
    }
    return;
  }
  if (typeof expected === "number") {
    if (value !== expected || !ts.isNumericLiteral(node) || Number(node.text) !== expected) {
      sourceConformanceFixtureFailure(`literal-${location}`);
    }
    return;
  }
  if (typeof expected === "boolean") {
    if (
      value !== expected ||
      (expected && node.kind !== ts.SyntaxKind.TrueKeyword) ||
      (!expected && node.kind !== ts.SyntaxKind.FalseKeyword)
    ) {
      sourceConformanceFixtureFailure(`literal-${location}`);
    }
    return;
  }
  if (Array.isArray(expected)) {
    const array = fixtureArrayNode(value, node, location);
    if (array.values.length !== expected.length) {
      sourceConformanceFixtureFailure(`array-${location}`);
    }
    for (let index = 0; index < expected.length; index += 1) {
      const expectedValue = expected[index];
      const actualValue = array.values[index];
      const actualNode = array.nodes[index];
      if (expectedValue === undefined || actualNode === undefined) {
        sourceConformanceFixtureFailure(`array-${location}`);
      }
      assertExactJsonLiteral(actualValue, actualNode, expectedValue, `${location}-${index}`);
    }
    return;
  }
  if (!isPlainRecord(expected)) {
    sourceConformanceFixtureFailure(`expected-${location}`);
  }
  const expectedKeys = Object.keys(expected);
  const object = fixtureObjectNode(value, node, expectedKeys, location);
  for (let index = 0; index < expectedKeys.length; index += 1) {
    const expectedKey = expectedKeys[index];
    const actualNode = object.nodes[index];
    if (expectedKey === undefined || actualNode === undefined) {
      sourceConformanceFixtureFailure(`keys-${location}`);
    }
    assertExactJsonLiteral(
      object.record[expectedKey],
      actualNode,
      expected[expectedKey],
      `${location}-${expectedKey}`,
    );
  }
}

function parseSourceConformanceFixture(bytes: Uint8Array): SourceConformanceFixture {
  const raw = decodeSourceConformanceFixture(bytes);
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return sourceConformanceFixtureFailure("json");
  }
  const sourceFile = ts.createSourceFile(
    "session-domain-source-conformance-v1.json",
    raw,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.JSON,
  );
  const statement = sourceFile.statements[0];
  if (
    parseDiagnosticsOf(sourceFile).length !== 0 ||
    sourceFile.statements.length !== 1 ||
    statement === undefined ||
    !ts.isExpressionStatement(statement) ||
    !ts.isObjectLiteralExpression(statement.expression)
  ) {
    return sourceConformanceFixtureFailure("syntax");
  }
  assertExactJsonLiteral(value, statement.expression, EXPECTED_SOURCE_CONFORMANCE_FIXTURE, "root");
  return value as SourceConformanceFixture;
}

async function loadSourceConformanceFixture(): Promise<SourceConformanceFixture> {
  return parseSourceConformanceFixture(await readFile(SOURCE_CONFORMANCE_FIXTURE_URL));
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function scanDomainSources(): Promise<readonly DomainSourceRecord[]> {
  const records: DomainSourceRecord[] = [];
  async function visit(
    absoluteDirectory: string,
    relativeDirectory: string,
    sourcePrefix: string,
  ): Promise<void> {
    const entries = await readdir(absoluteDirectory, { withFileTypes: true });
    entries.sort((left, right) => compareStrings(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory.length === 0 ? entry.name : `${relativeDirectory}/${entry.name}`;
      const absolutePath = join(absoluteDirectory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolutePath, relativePath, sourcePrefix);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".ts")) {
        continue;
      }
      const text = await readFile(absolutePath, "utf8");
      const sourceFile = ts.createSourceFile(relativePath, text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
      if (parseDiagnosticsOf(sourceFile).length !== 0) {
        throw new Error(`invalid TypeScript source: ${relativePath}`);
      }
      records.push(Object.freeze({
        source: `${sourcePrefix}/${relativePath}`,
        text,
        sourceFile,
      }));
    }
  }
  if (existsSync(DOMAIN_SOURCE_ROOT)) {
    await visit(DOMAIN_SOURCE_ROOT, "", "packages/sdk/src/session/domain");
  }
  await visit(CORE_DOMAIN_SOURCE_ROOT, "", "packages/sdk/src/session/core/domain");
  return Object.freeze(records);
}

function moduleSpecifierOf(declaration: ts.ImportDeclaration | ts.ExportDeclaration): string | undefined {
  return declaration.moduleSpecifier !== undefined && ts.isStringLiteral(declaration.moduleSpecifier)
    ? declaration.moduleSpecifier.text
    : undefined;
}

function allModuleSpecifiers(sourceFile: ts.SourceFile): readonly string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = moduleSpecifierOf(node);
      if (specifier !== undefined) {
        specifiers.push(specifier);
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression !== undefined &&
      ts.isStringLiteral(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return Object.freeze(specifiers);
}

function typeOnlyImportedNames(sourceFile: ts.SourceFile, moduleSpecifier: string): readonly string[] {
  const names: string[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || moduleSpecifierOf(statement) !== moduleSpecifier) {
      continue;
    }
    const clause = statement.importClause;
    if (
      clause === undefined ||
      clause.namedBindings === undefined ||
      !ts.isNamedImports(clause.namedBindings)
    ) {
      continue;
    }
    for (const specifier of clause.namedBindings.elements) {
      if (clause.isTypeOnly || specifier.isTypeOnly) {
        names.push(specifier.name.text);
      }
    }
  }
  return Object.freeze(names);
}

function sourceRecord(records: readonly DomainSourceRecord[], source: string): DomainSourceRecord {
  return records.find((record) => record.source === source) ??
    (() => { throw new Error(`missing domain source: ${source}`); })();
}

function propertyName(member: ts.TypeElement): string | undefined {
  return ts.isPropertySignature(member) && member.name !== undefined && ts.isIdentifier(member.name)
    ? member.name.text
    : undefined;
}

function hasReadonlyModifier(member: ts.PropertySignature): boolean {
  return member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) === true;
}

function proofInterface(sourceFile: ts.SourceFile): ts.InterfaceDeclaration | undefined {
  return sourceFile.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === "SessionKeyDestructionProof",
  );
}

function buildProofRecord(
  fixture: SessionLifecycleFixtureV1,
  currentKeyRef: JsonExactRef<"secure-content"> | null,
): JsonSessionCoreRecord {
  const record = primaryRecord(fixture);
  record.ref = { kind: "session", id: "session-proof", revision: 2 };
  record.state = "purging";
  record.updatedAtMs = 2000;
  if (currentKeyRef === null) {
    record.persistence = "ephemeral";
    delete record.keyScopeRef;
  } else {
    record.persistence = "encrypted";
    record.keyScopeRef = clone(currentKeyRef);
  }
  return record;
}

function proofTransitionInput(
  fixture: SessionLifecycleFixtureV1,
  record: JsonSessionCoreRecord,
  disposition: unknown,
): unknown {
  return {
    runtimeIdentity: primaryRuntime(fixture),
    record,
    expectedRevision: record.ref.revision,
    command: {
      kind: "finish-purge",
      keyDisposition: disposition,
    },
    updatedAtMs: 3000,
  };
}

describe("CTR-ITEM-04-001-A Session Domain source conformance", () => {
  it("[AMENDMENT-01] parses FX-ITEM-04-016 as a byte-framed ordered closed schema", async () => {
    const fixture = await loadSourceConformanceFixture();
    expect(fixture).toEqual(EXPECTED_SOURCE_CONFORMANCE_FIXTURE);
    expect(fixture.imports.map((row) => row.source)).toEqual(
      [...fixture.imports.map((row) => row.source)].sort(compareStrings),
    );
    expect(fixture.proofCases.map((row) => row.caseId)).toEqual(
      [...fixture.proofCases.map((row) => row.caseId)].sort(compareStrings),
    );
  });

  it("[AMENDMENT-02] rejects fixture framing, extra, missing, duplicate, order, and type drift", async () => {
    const raw = await readFile(SOURCE_CONFORMANCE_FIXTURE_URL, "utf8");
    const invalids = [
      raw.slice(0, -1),
      `\uFEFF${raw}`,
      raw.replace("\n", "\r\n"),
      raw.replace('  "fixtureId": "FX-ITEM-04-016",\n', ""),
      raw.replace(
        '  "schemaVersion": 1,\n',
        '  "schemaVersion": 1,\n  "schemaVersion": 1,\n',
      ),
      raw.replace(
        '  "schemaVersion": 1,\n  "fixtureId": "FX-ITEM-04-016",',
        '  "fixtureId": "FX-ITEM-04-016",\n  "schemaVersion": 1,',
      ),
      raw.replace('  "schemaVersion": 1,', '  "schemaVersion": "1",'),
      raw.replace(
        '      "typeNames": [\n        "ExactRef"\n      ]',
        '      "typeNames": "ExactRef"',
      ),
    ];
    for (const invalid of invalids) {
      expect(() => parseSourceConformanceFixture(new TextEncoder().encode(invalid)))
        .toThrow(SourceConformanceFixtureFailure);
    }
  });

  it("[AMENDMENT-03] holds both Domain sources to kernel-only type imports and zero forbidden edges", async () => {
    const fixture = await loadSourceConformanceFixture();
    const records = await scanDomainSources();
    const isForbiddenModuleSpecifier = (specifier: string): boolean =>
      fixture.forbiddenDependencySegments.some((segment) => specifier.includes(segment));

    expect(records.map((record) => record.source)).toEqual(expect.arrayContaining([
      "packages/sdk/src/session/core/domain/operation-aggregate.ts",
      "packages/sdk/src/session/core/domain/operation-classification.ts",
      "packages/sdk/src/session/core/domain/operation-ref.ts",
    ]));

    for (const row of fixture.imports) {
      const record = sourceRecord(records, row.source);
      expect(typeOnlyImportedNames(record.sourceFile, row.moduleSpecifier)).toEqual(row.typeNames);
    }

    for (const record of records) {
      for (const specifier of allModuleSpecifiers(record.sourceFile)) {
        expect(isForbiddenModuleSpecifier(specifier)).toBe(false);
      }
    }

    const syntheticForbiddenSource = ts.createSourceFile(
      "synthetic-forbidden-import.ts",
      'import type { ForbiddenPort } from "../ports/forbidden-port.js";\n',
      ts.ScriptTarget.ES2024,
      true,
      ts.ScriptKind.TS,
    );
    expect(parseDiagnosticsOf(syntheticForbiddenSource)).toEqual([]);
    expect(allModuleSpecifiers(syntheticForbiddenSource).some(isForbiddenModuleSpecifier)).toBe(true);

    const operation = sourceRecord(records, "packages/sdk/src/session/core/domain/operation-ref.ts");
    const operationFirstStatement = operation.sourceFile.statements[0];
    expect(operation.text.startsWith('import type { ExactRef } from "../../../kernel/identity.js";\n')).toBe(true);
    expect(operationFirstStatement !== undefined && ts.isImportDeclaration(operationFirstStatement)).toBe(true);
    if (operationFirstStatement !== undefined && ts.isImportDeclaration(operationFirstStatement)) {
      expect(operationFirstStatement.importClause?.isTypeOnly).toBe(true);
    }

    const session = sourceRecord(records, "packages/sdk/src/session/core/domain/session-lifecycle.ts");
    expect(session.text).not.toContain("../../host/");
    expect(session.text).not.toContain("SecureContentDestroyReceipt");
    expect(session.text).not.toContain("receipt");
    expect(session.text).not.toContain("cleanup");
    expect(session.text).not.toContain("idempotencyKey");

    const proof = proofInterface(session.sourceFile);
    expect(proof).toBeDefined();
    if (proof === undefined) {
      return;
    }
    expect(proof.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)).toBe(true);
    expect(proof.members.map(propertyName)).toEqual(["ref", "keyDestroyed"]);
    const ref = proof.members[0];
    const keyDestroyed = proof.members[1];
    expect(ref !== undefined && ts.isPropertySignature(ref)).toBe(true);
    expect(keyDestroyed !== undefined && ts.isPropertySignature(keyDestroyed)).toBe(true);
    if (
      ref === undefined ||
      keyDestroyed === undefined ||
      !ts.isPropertySignature(ref) ||
      !ts.isPropertySignature(keyDestroyed)
    ) {
      return;
    }
    expect(hasReadonlyModifier(ref)).toBe(true);
    expect(hasReadonlyModifier(keyDestroyed)).toBe(true);
    expect(ref.type !== undefined && ts.isTypeReferenceNode(ref.type)).toBe(true);
    if (ref.type !== undefined && ts.isTypeReferenceNode(ref.type)) {
      expect(ts.isIdentifier(ref.type.typeName) && ref.type.typeName.text === "ExactRef").toBe(true);
      expect(ref.type.typeArguments?.length).toBe(1);
      const typeArgument = ref.type.typeArguments?.[0];
      expect(typeArgument !== undefined && ts.isLiteralTypeNode(typeArgument)).toBe(true);
      if (typeArgument !== undefined && ts.isLiteralTypeNode(typeArgument)) {
        expect(ts.isStringLiteral(typeArgument.literal) && typeArgument.literal.text === "secure-content").toBe(true);
      }
    }
    expect(keyDestroyed.type !== undefined && ts.isLiteralTypeNode(keyDestroyed.type)).toBe(true);
    if (keyDestroyed.type !== undefined && ts.isLiteralTypeNode(keyDestroyed.type)) {
      expect(keyDestroyed.type.literal.kind).toBe(ts.SyntaxKind.TrueKeyword);
    }
  });

  it("[AMENDMENT-04] applies the independent proof table without retaining a proof in the proposal", async () => {
    const sourceFixture = await loadSourceConformanceFixture();
    const { fixture } = await loadFixture();
    for (const row of sourceFixture.proofCases) {
      const record = buildProofRecord(fixture, row.currentKeyRef);
      const before = clone(record);
      const result = transitionSessionCore(proofTransitionInput(fixture, record, clone(row.disposition)));
      if (row.expectedCode === null) {
        const output = okRecord(result);
        expect(output.state).toBe(row.expectedState);
        expect(own(output, "keyScopeRef")).toBe(row.expectedKeyScopePresent);
        expect(Reflect.ownKeys(output)).not.toContain("proof");
        expect(Reflect.ownKeys(output)).not.toContain("receipt");
        expect(output.ref.revision).toBe(before.ref.revision + 1);
      } else {
        expectError(result, row.expectedCode);
        expect(record.state).toBe(row.expectedState);
        expect(own(record, "keyScopeRef")).toBe(row.expectedKeyScopePresent);
        expectExactGraph(record, before);
      }
    }
  });

  it("[AMENDMENT-05] rejects old Host-shaped, descriptor, Proxy, and ref-boundary candidates without invoking getters", async () => {
    const { fixture } = await loadFixture();
    const makeResult = (proof: unknown): SessionDomainResult<SessionCoreRecord> => {
      const record = buildProofRecord(fixture, { kind: "secure-content", id: "key-proof", revision: 41 });
      return transitionSessionCore(proofTransitionInput(fixture, record, {
        kind: "destroyed",
        proof,
      }));
    };

    const validProof = {
      ref: { kind: "secure-content", id: "key-proof", revision: 42 },
      keyDestroyed: true,
    };
    expect(okRecord(makeResult(validProof)).state).toBe("purged");

    const oldReceipt = {
      kind: "destroyed",
      receipt: {
        ref: { kind: "secure-content", id: "key-proof", revision: 42 },
        keyDestroyed: true,
        cleanup: "complete",
        idempotencyKey: "destroy-key-proof",
      },
    };
    const oldReceiptRecord = buildProofRecord(fixture, { kind: "secure-content", id: "key-proof", revision: 41 });
    expectError(
      transitionSessionCore(proofTransitionInput(fixture, oldReceiptRecord, oldReceipt)),
      "SESSION_INVALID",
    );

    for (const proof of [
      { ...clone(validProof), idempotencyKey: "destroy-key-proof" },
      { ...clone(validProof), cleanup: "complete" },
      { ref: clone(validProof.ref) },
      { ref: { ...validProof.ref, revision: -0 }, keyDestroyed: true },
      { ref: { ...validProof.ref, revision: 42 }, keyDestroyed: new Boolean(true) },
      undefined,
      [],
      Object.create(validProof),
      Object.create(null),
    ]) {
      expectError(makeResult(proof), "SESSION_INVALID");
    }

    class ProofCandidate {
      ref = clone(validProof.ref);
      keyDestroyed = true;
    }
    expectError(makeResult(new ProofCandidate()), "SESSION_INVALID");

    const symbolProof = clone(validProof);
    Object.defineProperty(symbolProof, Symbol("injected"), { enumerable: true, value: "injected" });
    expectError(makeResult(symbolProof), "SESSION_INVALID");

    const inheritedRef = {
      ref: Object.create(validProof.ref),
      keyDestroyed: true,
    };
    expectError(makeResult(inheritedRef), "SESSION_INVALID");

    for (const disposition of [
      { kind: "destroyed", proof: clone(validProof), cleanup: "complete" },
      { kind: "unknown", proof: clone(validProof) },
    ]) {
      const record = buildProofRecord(fixture, { kind: "secure-content", id: "key-proof", revision: 41 });
      expectError(
        transitionSessionCore(proofTransitionInput(fixture, record, disposition)),
        "SESSION_INVALID",
      );
    }

    let getterReads = 0;
    const accessorProof = clone(validProof);
    Object.defineProperty(accessorProof, "keyDestroyed", {
      configurable: true,
      enumerable: true,
      get() {
        getterReads += 1;
        throw new Error("raw-destruction-proof-secret");
      },
    });
    expectError(makeResult(accessorProof), "SESSION_INVALID");
    expect(getterReads).toBe(0);

    let refGetterReads = 0;
    const accessorRef = clone(validProof);
    Object.defineProperty(accessorRef.ref, "revision", {
      configurable: true,
      enumerable: true,
      get() {
        refGetterReads += 1;
        throw new Error("raw-destruction-ref-secret");
      },
    });
    expectError(makeResult(accessorRef), "SESSION_INVALID");
    expect(refGetterReads).toBe(0);

    const symbolRef = clone(validProof);
    Object.defineProperty(symbolRef.ref, Symbol("injected"), { enumerable: true, value: "injected" });
    expectError(makeResult(symbolRef), "SESSION_INVALID");

    const ownKeysProxy = new Proxy(clone(validProof), {
      ownKeys() {
        throw new Error("raw-destruction-proof-proxy-secret");
      },
    });
    expectError(makeResult(ownKeysProxy), "SESSION_INVALID");

    const prototypeProxy = new Proxy(clone(validProof), {
      getPrototypeOf() {
        throw new Error("raw-destruction-proof-prototype-secret");
      },
    });
    expectError(makeResult(prototypeProxy), "SESSION_INVALID");

    const revoked = Proxy.revocable(clone(validProof), {});
    revoked.revoke();
    expectError(makeResult(revoked.proxy), "SESSION_INVALID");
  });
});
