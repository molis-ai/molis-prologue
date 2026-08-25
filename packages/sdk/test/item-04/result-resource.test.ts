import fs from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createResultResourceApplicationService,
  proposeResultResourceRegeneration,
  type ResultResourceApi,
} from "../../src/session/core/index.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import type { ClockReading } from "../../src/host/contract.js";
import type {
  ResultResourcePublishedManifestV1,
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../../src/session/core/index.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../src/session/core/index.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/result-resource-v1.bundle.json", import.meta.url);
const ROOT_KEYS = [
  "schemaVersion",
  "sourceContractVersion",
  "constants",
  "bytePatterns",
  "createPublishCases",
  "readListRangeCases",
  "regenerateCases",
  "recoveryCases",
  "concurrencyCases",
  "descriptorSecurityCases",
] as const;
const GROUP_COUNTS = Object.freeze({
  createPublishCases: 28,
  readListRangeCases: 24,
  regenerateCases: 24,
  recoveryCases: 24,
  concurrencyCases: 20,
  descriptorSecurityCases: 16,
} as const);
const CONSTANTS = Object.freeze({
  chunkBytes: 262144,
  indexEntriesPerPage: 512,
  maxRangeBytes: 4194304,
  maxManifestBytes: 65536,
  maxLineageRefs: 64,
  maxListLimit: 200,
  maxSourceYieldBytes: 1048576,
});
const SCHEDULE_STEPS = Object.freeze([
  "copy-input", "bind-session", "bind-attempt", "bind-lineage",
  "inspect-write", "sample-clock", "begin-stage", "acquire-iterator",
  "yield-source", "append-chunk", "finalize-index", "invoke-publish",
  "lose-publish-response", "inspect-after-loss", "open-read", "yield-read",
  "consumer-return", "abort", "begin-purge", "commit-operation-use",
  "commit-operation-terminal", "restart",
] as const);
const CALL_KEYS = Object.freeze([
  "sessionBind", "attemptBind", "capabilities", "inspectWrite", "beginStage",
  "appendChunk", "finalizeIndex", "publish", "getPublished", "listPublished",
  "openVerifiedRead", "sourceIteratorAcquire", "sourceIteratorReturn",
  "operationWrite", "eventWrite", "usageWrite", "retentionWrite",
] as const);
const BASE_KEYS = Object.freeze([
  "caseId", "given", "schedule", "expectedCode", "expectedPortCalls", "expectedStateDigest",
] as const);
const CREATE_KEYS = Object.freeze([
  ...BASE_KEYS, "operation", "descriptor", "expectedRef", "expectedManifestDigest",
]);
const READ_KEYS = Object.freeze([
  ...BASE_KEYS, "operation", "ref", "sessionRef", "kinds", "retentionKinds",
  "limit", "cursor", "range", "expectedByteLength", "expectedPageRefs",
]);
const REGENERATE_KEYS = Object.freeze([
  ...BASE_KEYS, "descriptor", "sourceRef", "expectedRevision", "regenerationAttemptRef",
  "attemptRelation", "additionalLineage", "expectedNewRevision",
]);
const RECOVERY_KEYS = Object.freeze([
  ...BASE_KEYS, "command", "crashPoint", "expectedInspection", "expectedProviderReplay",
]);
const CONCURRENCY_KEYS = Object.freeze([...BASE_KEYS, "commands", "race", "expectedWinner"]);
const SECURITY_KEYS = Object.freeze([...BASE_KEYS, "descriptor", "hostileKind", "expectedGetterCalls"]);
const DESCRIPTOR_KEYS = Object.freeze([
  "resourceId", "sessionRef", "kind", "mediaType", "patternIds", "declaredBytes",
  "maxBytes", "expectedContentDigest", "lineage", "producedByAttemptRef", "retention",
  "idempotencyKey", "signalState",
]);
const REF_KEYS = Object.freeze(["kind", "id", "revision"]);
const GIVEN_KEYS = Object.freeze(["acceptedClock","sessionBinding","attemptBinding","sourcePlan","initialManifests","initialDirectory","writeInspections","storeFault","readPlan","racePlan"]);
const CLOCK_KEYS = Object.freeze(["wallTimeMs","monotonicMs","clockFingerprint"]);
const MANIFEST_FIXTURE_KEYS = Object.freeze(["ref","sessionRef","kind","mediaType","patternIds","byteLength","contentDigest","chunkIndexRootDigest","lineage","producedByAttemptRef","retention","createdAtMs","updatedAtMs","sessionFenceDigest","attemptFenceDigest","manifestDigest"]);
const INSPECTION_KEYS = Object.freeze(["kind","patternIds","nextChunkIndex","durableBytes","manifestRef"]);
const READ_PLAN_KEYS = Object.freeze(["ref","patternIds","chunkByteLengths","corruptField"]);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const FIXTURE_OWNER_SCOPE: OwnerScope = Object.freeze({
  appId: "prologue.fixture",
  ownerSubjectId: "fixture-owner",
});

type JsonObject = { readonly [key: string]: unknown };
type MutableJsonObject = { [key: string]: unknown };

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function objectValue(input: unknown, label: string): JsonObject {
  expect(input, label).not.toBeNull();
  expect(typeof input, label).toBe("object");
  expect(Array.isArray(input), label).toBe(false);
  return input as JsonObject;
}

function expectKeys(input: unknown, allowed: readonly string[], required: readonly string[], label: string): JsonObject {
  const value = objectValue(input, label);
  const keys = Object.keys(value);
  expect(new Set(keys).size, `${label}: duplicate keys`).toBe(keys.length);
  expect(keys.every((key) => allowed.includes(key)), `${label}: extra key`).toBe(true);
  expect(required.every((key) => keys.includes(key)), `${label}: missing key`).toBe(true);
  return value;
}

function expectRef(input: unknown, kinds: readonly string[], label: string): void {
  const value = expectKeys(input, REF_KEYS, REF_KEYS, label);
  expect(kinds).toContain(value.kind);
  expect(typeof value.id).toBe("string");
  expect(Number.isInteger(value.revision) && Number(value.revision) >= 1).toBe(true);
}

function expectCalls(input: unknown, label: string): void {
  const value = expectKeys(input, CALL_KEYS, CALL_KEYS, label);
  for (const key of CALL_KEYS) {
    expect(Number.isInteger(value[key]) && Number(value[key]) >= 0 && Number(value[key]) <= 136, `${label}.${key}`).toBe(true);
  }
  expect(value.operationWrite).toBe(0);
  expect(value.eventWrite).toBe(0);
  expect(value.usageWrite).toBe(0);
  expect(value.retentionWrite).toBe(0);
}

function expectBase(input: unknown, allowed: readonly string[], label: string): JsonObject {
  const value = expectKeys(input, allowed, ["caseId", "given", "schedule", "expectedPortCalls", "expectedStateDigest"], label);
  expect(value.caseId).toMatch(/^[A-F]-[0-9]{3}$/);
  expect(Array.isArray(value.schedule)).toBe(true);
  for (const step of value.schedule as readonly unknown[]) expect(SCHEDULE_STEPS).toContain(step);
  if (value.expectedCode !== undefined) expect(typeof value.expectedCode).toBe("string");
  expect(value.expectedStateDigest).toMatch(DIGEST_PATTERN);
  expectCalls(value.expectedPortCalls, `${label}.expectedPortCalls`);
  expectGiven(value.given, `${label}.given`);
  return value;
}

function expectDescriptor(input: unknown, label: string, regenerate = false): void {
  const required = regenerate
    ? ["sessionRef", "kind", "mediaType", "patternIds", "declaredBytes", "maxBytes", "expectedContentDigest", "retention", "idempotencyKey", "signalState"]
    : ["resourceId", "sessionRef", "kind", "mediaType", "patternIds", "declaredBytes", "maxBytes", "expectedContentDigest", "lineage", "retention", "idempotencyKey", "signalState"];
  const value = expectKeys(input, DESCRIPTOR_KEYS, required, label);
  expectRef(value.sessionRef, ["session"], `${label}.sessionRef`);
  expect(["text", "binary", "json", "multimodal", "evidence"]).toContain(value.kind);
  expect(value.expectedContentDigest).toMatch(DIGEST_PATTERN);
  expect(Array.isArray(value.patternIds)).toBe(true);
  if (!regenerate) {
    expect(Array.isArray(value.lineage)).toBe(true);
    for (const item of value.lineage as readonly unknown[]) expectRef(item, ["result-resource"], `${label}.lineage`);
  }
  if (value.producedByAttemptRef !== undefined) expectRef(value.producedByAttemptRef, ["attempt"], `${label}.attempt`);
}

function expectExecutableCommand(input: unknown, label: string): void {
  const value = expectKeys(input, ["operation", "descriptor", "ref", "range", "signalState"], ["operation"], label);
  if (value.operation === "create") {
    expectKeys(value, ["operation", "descriptor"], ["operation", "descriptor"], label);
    expectDescriptor(value.descriptor, `${label}.descriptor`);
    return;
  }
  if (value.operation === "read-full") {
    expectKeys(value, ["operation", "ref", "signalState"], ["operation", "ref", "signalState"], label);
    expectRef(value.ref, ["result-resource"], `${label}.ref`);
    expect(["absent", "active", "aborted"]).toContain(value.signalState);
    return;
  }
  if (value.operation === "read-range") {
    const command = expectKeys(value, ["operation", "ref", "range", "signalState"], ["operation", "ref", "range", "signalState"], label);
    expectRef(command.ref, ["result-resource"], `${label}.ref`);
    expectKeys(command.range, ["offset", "length"], ["offset", "length"], `${label}.range`);
    expect(["absent", "active", "aborted"]).toContain(command.signalState);
    return;
  }
  throw new Error(`${label}: unsupported operation`);
}

function expectGiven(input: unknown, label: string): void {
  const value = expectKeys(input, GIVEN_KEYS, GIVEN_KEYS, label);
  const clock = expectKeys(value.acceptedClock, CLOCK_KEYS, CLOCK_KEYS, `${label}.acceptedClock`);
  expect(Number.isSafeInteger(clock.wallTimeMs)).toBe(true);
  expect(Number.isSafeInteger(clock.monotonicMs)).toBe(true);
  expect(typeof clock.clockFingerprint).toBe("string");
  expect(["active","archived","missing","foreign","purging"]).toContain(value.sessionBinding);
  expect(["none","valid-create","valid-regenerate","same-as-source","foreign","prepared","missing"]).toContain(value.attemptBinding);
  expect(["descriptor-patterns","throw","empty-yield","oversize-yield","mutate-after-yield"]).toContain(value.sourcePlan);
  expect(["none","manifest-too-large","publish-corrupt","publish-response-loss","publish-revision-conflict","publish-source-missing","finalize-corrupt","read-proof-corrupt","definite-unavailable"]).toContain(value.storeFault);
  expect(["none","join-left","join-right","left-wins","right-wins","publish-unknown"]).toContain(value.racePlan);
  for (const key of ["initialManifests","initialDirectory"] as const) {
    expect(Array.isArray(value[key])).toBe(true);
    for (const [index, raw] of (value[key] as readonly unknown[]).entries()) {
      const manifest = expectKeys(raw, MANIFEST_FIXTURE_KEYS, ["ref","sessionRef","kind","mediaType","patternIds","byteLength","contentDigest","chunkIndexRootDigest","lineage","retention","createdAtMs","updatedAtMs","sessionFenceDigest","manifestDigest"], `${label}.${key}[${index}]`);
      expectRef(manifest.ref, ["result-resource"], `${label}.${key}.ref`);
      expectRef(manifest.sessionRef, ["session"], `${label}.${key}.sessionRef`);
      expect(manifest.contentDigest).toMatch(DIGEST_PATTERN);
      expect(manifest.manifestDigest).toMatch(DIGEST_PATTERN);
      expect(Array.isArray(manifest.patternIds)).toBe(true);
      expect(Array.isArray(manifest.lineage)).toBe(true);
    }
  }
  expect(Array.isArray(value.writeInspections)).toBe(true);
  for (const [index, raw] of (value.writeInspections as readonly unknown[]).entries()) {
    const inspection = expectKeys(raw, INSPECTION_KEYS, ["kind"], `${label}.writeInspections[${index}]`);
    expect(["absent","staging","published","unknown"]).toContain(inspection.kind);
    if (inspection.kind === "staging") expectKeys(inspection, INSPECTION_KEYS, ["kind","patternIds","nextChunkIndex","durableBytes"], `${label}.staging`);
    if (inspection.kind === "published") expectRef(inspection.manifestRef, ["result-resource"], `${label}.published.ref`);
  }
  expect(Array.isArray(value.readPlan)).toBe(true);
  for (const [index, raw] of (value.readPlan as readonly unknown[]).entries()) {
    const plan = expectKeys(raw, READ_PLAN_KEYS, ["ref","patternIds","chunkByteLengths"], `${label}.readPlan[${index}]`);
    expectRef(plan.ref, ["result-resource"], `${label}.readPlan.ref`);
    expect(Array.isArray(plan.patternIds)).toBe(true);
    expect(Array.isArray(plan.chunkByteLengths)).toBe(true);
    if (plan.corruptField !== undefined) expect(["chunkDigest","indexRoot","offset","order"]).toContain(plan.corruptField);
  }
}

function materializePattern(input: unknown): Uint8Array {
  const value = objectValue(input, "pattern");
  expect(typeof value.patternId).toBe("string");
  expect(Array.isArray(value.segments)).toBe(true);
  const chunks: Uint8Array[] = [];
  for (const raw of value.segments as readonly unknown[]) {
    const segment = objectValue(raw, "pattern.segment");
    if (segment.kind === "fill") {
      expectKeys(segment, ["kind", "byte", "length"], ["kind", "byte", "length"], "fill segment");
      chunks.push(new Uint8Array(Number(segment.length)).fill(Number(segment.byte)));
    } else if (segment.kind === "utf8") {
      expectKeys(segment, ["kind", "value", "repeat"], ["kind", "value", "repeat"], "utf8 segment");
      const encoded = new TextEncoder().encode(String(segment.value));
      for (let index = 0; index < Number(segment.repeat); index += 1) chunks.push(encoded);
    } else {
      expect(segment.kind).toBe("hex");
      expectKeys(segment, ["kind", "value", "repeat"], ["kind", "value", "repeat"], "hex segment");
      const pairs = String(segment.value).match(/../g) ?? [];
      const encoded = Uint8Array.from(pairs.map((pair) => Number.parseInt(pair, 16)));
      for (let index = 0; index < Number(segment.repeat); index += 1) chunks.push(encoded);
    }
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  expect(bytes.byteLength).toBe(value.expectedBytes);
  expect(`sha256:${createHash("sha256").update(bytes).digest("hex")}`).toBe(value.expectedContentDigest);
  return bytes;
}

function validateBundle(input: unknown): JsonObject {
  const bundle = expectKeys(input, ROOT_KEYS, ROOT_KEYS, "bundle");
  expect(Object.keys(bundle)).toEqual(ROOT_KEYS);
  expect(bundle.schemaVersion).toBe(1);
  expect(bundle.sourceContractVersion).toBe("1.0.0-rc.13+resource.1");
  expect(bundle.constants).toEqual(CONSTANTS);
  expect(Array.isArray(bundle.bytePatterns)).toBe(true);
  for (const pattern of bundle.bytePatterns as readonly unknown[]) materializePattern(pattern);
  const ids: string[] = [];
  for (const [group, count] of Object.entries(GROUP_COUNTS)) {
    const cases = bundle[group] as readonly unknown[];
    expect(Array.isArray(cases)).toBe(true);
    expect(cases).toHaveLength(count);
    for (const [index, item] of cases.entries()) {
      const label = `${group}[${index}]`;
      const allowed = group === "createPublishCases" ? CREATE_KEYS : group === "readListRangeCases" ? READ_KEYS : group === "regenerateCases" ? REGENERATE_KEYS : group === "recoveryCases" ? RECOVERY_KEYS : group === "concurrencyCases" ? CONCURRENCY_KEYS : SECURITY_KEYS;
      const value = expectBase(item, allowed, label);
      ids.push(String(value.caseId));
      if (group === "createPublishCases" || group === "descriptorSecurityCases") expectDescriptor(value.descriptor, `${label}.descriptor`);
      if (group === "regenerateCases") expectDescriptor(value.descriptor, `${label}.descriptor`, true);
      if (group === "recoveryCases") {
        expectExecutableCommand(value.command, `${label}.command`);
        expect(["before-stage", "after-stage", "after-chunk", "after-index", "before-publish", "publish-response-loss-unpublished", "publish-response-loss-published", "publish-response-loss-unknown", "after-published-before-return", "after-resource-before-terminal"]).toContain(value.crashPoint);
        expect(["absent", "staging", "published", "unknown"]).toContain(value.expectedInspection);
        expect(value.expectedProviderReplay).toBe(0);
      }
      if (group === "concurrencyCases") {
        expect(Array.isArray(value.commands)).toBe(true);
        expect((value.commands as readonly unknown[]).length).toBeGreaterThanOrEqual(1);
        expect((value.commands as readonly unknown[]).length).toBeLessThanOrEqual(2);
        for (const [commandIndex, command] of (value.commands as readonly unknown[]).entries()) expectExecutableCommand(command, `${label}.commands[${commandIndex}]`);
        expect(["same-key-same-input", "same-key-changed-input", "two-create-keys", "two-regenerate-keys", "abort-vs-publish", "bind-vs-purge", "read-vs-purge", "caller-mutation-vs-copy"]).toContain(value.race);
        expect(["left", "right", "joined", "reconcile"]).toContain(value.expectedWinner);
      }
      if (group === "descriptorSecurityCases") {
        expect(["missing", "extra", "symbol", "inherited", "accessor", "class", "proxy", "cycle", "undefined", "oversize", "unsafe-ref", "digest", "media-type", "path-leak", "secret-leak"]).toContain(value.hostileKind);
        expect(value.expectedGetterCalls).toBe(0);
      }
      if (value.ref !== undefined) expectRef(value.ref, ["result-resource"], `${label}.ref`);
      if (value.sessionRef !== undefined) expectRef(value.sessionRef, ["session"], `${label}.sessionRef`);
      if (value.sourceRef !== undefined) expectRef(value.sourceRef, ["result-resource"], `${label}.sourceRef`);
      if (value.regenerationAttemptRef !== undefined) expectRef(value.regenerationAttemptRef, ["attempt"], `${label}.regenerationAttemptRef`);
    }
  }
  expect(ids).toHaveLength(136);
  expect(new Set(ids).size).toBe(136);
  expect(ids).toEqual([...ids].sort());
  return bundle;
}

const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as unknown;
const operationWriteCalls: 0 = 0;
const eventWriteCalls: 0 = 0;
const usageWriteCalls: 0 = 0;
const retentionWriteCalls: 0 = 0;
const bodyReadsDuringBind: 0 = 0;

type FixtureCase = JsonObject & Readonly<{
  caseId: string;
  schedule: readonly string[];
  expectedCode?: string;
  expectedPortCalls: Readonly<{ readonly [K in (typeof CALL_KEYS)[number]]: number }>;
}>;
type FixtureGiven = Readonly<{
  acceptedClock: ClockReading;
  sessionBinding: "active" | "archived" | "missing" | "foreign" | "purging";
  attemptBinding: "none" | "valid-create" | "valid-regenerate" | "same-as-source" | "foreign" | "prepared" | "missing";
  sourcePlan: "descriptor-patterns" | "throw" | "empty-yield" | "oversize-yield" | "mutate-after-yield";
  initialManifests: readonly JsonObject[];
  initialDirectory: readonly JsonObject[];
  writeInspections: readonly JsonObject[];
  storeFault: "none" | "manifest-too-large" | "publish-corrupt" | "publish-response-loss" | "publish-revision-conflict" | "publish-source-missing" | "finalize-corrupt" | "read-proof-corrupt" | "definite-unavailable";
  readPlan: readonly JsonObject[];
  racePlan: "none" | "join-left" | "join-right" | "left-wins" | "right-wins" | "publish-unknown";
}>;

type CallCounters = { [K in (typeof CALL_KEYS)[number]]: number };

type FixtureExecutionOptions = Readonly<{
  inspectParticipants?: number;
  publishParticipants?: number;
  holdReadNext?: boolean;
  malformedInspectionFingerprint?: boolean;
  ownerScope?: OwnerScope;
}>;

type FixtureDeferred = Readonly<{
  promise: Promise<void>;
  resolve: () => void;
}>;

function fixtureDeferred(): FixtureDeferred {
  let resolve: (() => void) | undefined;
  const promise = new Promise<void>((finish) => { resolve = finish; });
  if (!resolve) throw new Error("fixture deferred");
  return Object.freeze({ promise, resolve });
}

class FixtureAllBarrier {
  readonly #participants: number;
  readonly #waiters: Array<() => void> = [];

  constructor(participants: number) {
    this.#participants = participants;
  }

  async wait(): Promise<void> {
    let release: (() => void) | undefined;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    if (!release) throw new Error("fixture barrier");
    this.#waiters.push(release);
    if (this.#waiters.length === this.#participants) {
      for (const waiter of this.#waiters) waiter();
    }
    await wait;
  }
}

class FixturePublishBarrier {
  readonly #order: readonly number[];
  readonly #waiters: Array<() => void> = [];
  #turn = 0;

  constructor(participants: number, racePlan: FixtureGiven["racePlan"]) {
    this.#order = Object.freeze(racePlan === "right-wins"
      ? Array.from({ length: participants }, (_, index) => participants - index - 1)
      : Array.from({ length: participants }, (_, index) => index));
  }

  async waitForTurn(): Promise<() => void> {
    let permit: (() => void) | undefined;
    const wait = new Promise<void>((resolve) => { permit = resolve; });
    if (!permit) throw new Error("fixture publish barrier");
    this.#waiters.push(permit);
    if (this.#waiters.length === this.#order.length) this.#waiters[this.#order[0]!]?.();
    await wait;
    return () => {
      this.#turn += 1;
      const next = this.#order[this.#turn];
      if (next !== undefined) this.#waiters[next]?.();
    };
  }
}

function zeroCounters(): CallCounters {
  return {
    sessionBind: 0, attemptBind: 0, capabilities: 0, inspectWrite: 0,
    beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0,
    getPublished: 0, listPublished: 0, openVerifiedRead: 0,
    sourceIteratorAcquire: 0, sourceIteratorReturn: 0, operationWrite: 0,
    eventWrite: 0, usageWrite: 0, retentionWrite: 0,
  };
}

function expectPortCalls(row: FixtureCase, calls: CallCounters): void {
  for (const key of CALL_KEYS) expect(calls[key], `${row.caseId}:${key}`).toBe(row.expectedPortCalls[key]);
}

function expectRegeneratePortCalls(row: FixtureCase, calls: CallCounters): void {
  const expected = { ...row.expectedPortCalls };
  const given = row.given as FixtureGiven;
  const sourceRef = row.sourceRef as ExactRef<"result-resource">;
  const sessionRef = (row.descriptor as JsonObject).sessionRef as ExactRef<"session">;
  const initialSource = given.initialManifests.find((raw) => {
    const ref = raw.ref as ExactRef<"result-resource">;
    return ref.id === sourceRef.id && ref.revision === sourceRef.revision;
  });
  const initialSession = initialSource?.sessionRef as ExactRef<"session"> | undefined;
  const oldOrderWouldObserveSuccessor = initialSource !== undefined
    && initialSession?.id === sessionRef.id
    && initialSession.revision === sessionRef.revision
    && row.expectedRevision === sourceRef.revision
    && sourceRef.revision < 2_147_483_647;
  const inspectionIndex = row.schedule.indexOf("inspect-write");
  const inspectionKind = given.writeInspections[0]?.kind;
  const newOrderWouldObserveSuccessor = inspectionIndex >= 0
    && inspectionIndex < row.schedule.length - 1
    && (inspectionKind === "absent" || inspectionKind === "staging");
  if (oldOrderWouldObserveSuccessor && !newOrderWouldObserveSuccessor) {
    expected.getPublished -= 1;
  }
  const uniqueAdditional = new Set<string>();
  for (const ref of (row.additionalLineage as readonly ExactRef<"result-resource">[] | undefined) ?? []) {
    if (ref.id === sourceRef.id && ref.revision === sourceRef.revision) continue;
    uniqueAdditional.add(`${ref.id}\0${ref.revision}`);
  }
  const lineageInputInvalid = uniqueAdditional.size + 1 > 64;
  if (lineageInputInvalid) {
    expected.sessionBind = 0;
    expected.attemptBind = 0;
    expected.getPublished = 0;
  } else if (given.sessionBinding === "active") {
    expected.attemptBind = 1;
    if (given.attemptBinding === "foreign" || given.attemptBinding === "prepared" || given.attemptBinding === "missing") {
      expected.getPublished = 0;
    }
  }
  if (given.attemptBinding === "same-as-source") expected.getPublished = 1;
  for (const key of CALL_KEYS) expect(calls[key], `${row.caseId}:${key}`).toBe(expected[key]);
}

function expectLiteralStateDigest(row: FixtureCase, state: DurableStateSummary): void {
  const digest = durableStateDigest(state);
  expect(row.expectedStateDigest, `${row.caseId}: literal state digest`).toBe(digest);
}

function exactRef<K extends string>(kind: K, id: string, revision = 1): ExactRef<K> {
  return Object.freeze({ kind, id, revision });
}

function canonicalJson(input: unknown): string {
  if (input === null || typeof input === "string" || typeof input === "boolean") return JSON.stringify(input);
  if (typeof input === "number") return JSON.stringify(input);
  if (Array.isArray(input)) return `[${input.map(canonicalJson).join(",")}]`;
  const record = input as JsonObject;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

function nodeDigest(input: Uint8Array | string): Sha256Digest {
  return `sha256:${createHash("sha256").update(input).digest("hex")}` as Sha256Digest;
}

function fixtureOwnerScopeDigest(): Sha256Digest {
  return nodeDigest(`prologue-owner-namespace-v1\0${canonicalJson(FIXTURE_OWNER_SCOPE)}`);
}

type FixtureFingerprintIndex = ReadonlyMap<string, readonly Sha256Digest[]>;

function fixtureCreateFingerprint(descriptor: JsonObject, given: FixtureGiven): Sha256Digest {
  const attempt = descriptor.producedByAttemptRef === undefined
    ? undefined
    : Object.freeze({
      producedByAttemptRef: descriptor.producedByAttemptRef,
      attemptFenceDigest: nodeDigest("attempt-fence"),
    });
  return nodeDigest(`prologue.result-resource.command.v1\0${canonicalJson(Object.freeze({
    ownerScopeDigest: fixtureOwnerScopeDigest(),
    commandKind: "create",
    resourceId: String(descriptor.resourceId),
    sessionRef: descriptor.sessionRef,
    kind: descriptor.kind,
    mediaType: String(descriptor.mediaType),
    declaredBytes: Number(descriptor.declaredBytes),
    maxBytes: Number(descriptor.maxBytes),
    expectedContentDigest: descriptor.expectedContentDigest,
    lineage: Object.freeze((descriptor.lineage as readonly ExactRef<"result-resource">[]).filter((ref, index, refs) =>
      refs.findIndex((candidate) => candidate.id === ref.id && candidate.revision === ref.revision) === index)),
    ...(attempt ?? {}),
    retention: descriptor.retention,
    idempotencyKey: String(descriptor.idempotencyKey),
    sessionFenceDigest: nodeDigest("session-fence"),
  }))}`);
}

function fixtureRegenerateFingerprint(row: FixtureCase, descriptor: JsonObject): Sha256Digest {
  const sourceRef = row.sourceRef as ExactRef<"result-resource">;
  const lineage: ExactRef<"result-resource">[] = [sourceRef];
  for (const ref of (row.additionalLineage as readonly ExactRef<"result-resource">[] | undefined) ?? []) {
    if (!lineage.some((item) => item.id === ref.id && item.revision === ref.revision)) lineage.push(ref);
  }
  return nodeDigest(`prologue.result-resource.command.v1\0${canonicalJson(Object.freeze({
    ownerScopeDigest: fixtureOwnerScopeDigest(),
    commandKind: "regenerate",
    sourceRef,
    sessionRef: descriptor.sessionRef,
    kind: descriptor.kind,
    mediaType: String(descriptor.mediaType),
    declaredBytes: Number(descriptor.declaredBytes),
    maxBytes: Number(descriptor.maxBytes),
    expectedContentDigest: descriptor.expectedContentDigest,
    lineage: Object.freeze(lineage),
    regenerationAttemptRef: row.regenerationAttemptRef,
    attemptFenceDigest: nodeDigest("attempt-fence"),
    retention: descriptor.retention,
    idempotencyKey: String(descriptor.idempotencyKey),
    sessionFenceDigest: nodeDigest("session-fence"),
  }))}`);
}

function fixtureFingerprintIndex(row: FixtureCase): FixtureFingerprintIndex {
  const output = new Map<string, Sha256Digest[]>();
  const addCreate = (descriptor: JsonObject): void => {
    const key = String(descriptor.idempotencyKey);
    const values = output.get(key) ?? [];
    values.push(fixtureCreateFingerprint(descriptor, row.given as FixtureGiven));
    output.set(key, values);
  };
  const addRegenerate = (descriptor: JsonObject): void => {
    const key = String(descriptor.idempotencyKey);
    const values = output.get(key) ?? [];
    values.push(fixtureRegenerateFingerprint(row, descriptor));
    output.set(key, values);
  };
  if (row.commands !== undefined) {
    for (const command of row.commands as readonly JsonObject[]) {
      if (command.operation === "create") addCreate(command.descriptor as JsonObject);
    }
  } else if (row.command !== undefined) {
    const command = row.command as JsonObject;
    if (command.operation === "create") addCreate(command.descriptor as JsonObject);
  } else if (row.descriptor !== undefined) {
    const descriptor = row.descriptor as JsonObject;
    if (row.sourceRef === undefined) {
      if (row.hostileKind === "digest") {
        addCreate(Object.freeze({ ...descriptor, expectedContentDigest: `sha256:${"0".repeat(64)}` }));
      } else addCreate(descriptor);
    }
    else addRegenerate(descriptor);
  }
  return output;
}

function manifestDigest(input: Omit<ResultResourcePublishedManifestV1, "manifestDigest">): Sha256Digest {
  return nodeDigest(`prologue.resource.manifest.v1\0${canonicalJson(input)}`);
}

function chunkDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const indexBytes = new Uint8Array(8);
  new DataView(indexBytes.buffer).setBigUint64(0, BigInt(index), false);
  const prefix = new TextEncoder().encode("prologue.resource.chunk.v1\0");
  const preimage = new Uint8Array(prefix.byteLength + 8 + bytes.byteLength);
  preimage.set(prefix);
  preimage.set(indexBytes, prefix.byteLength);
  preimage.set(bytes, prefix.byteLength + 8);
  return nodeDigest(preimage);
}

type DurableStateSummary = Readonly<{
  resources: readonly Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    lineage: readonly ExactRef<"result-resource">[];
  }>[];
  stages: readonly Readonly<{
    stageRef: string;
    acceptedClock: ClockReading;
    chunkDigests: readonly Sha256Digest[];
  }>[];
  commands: readonly Readonly<{
    idempotencyKey: string;
    kind: "staging" | "published";
    target: string;
  }>[];
}>;

function durableStateDigest(input: DurableStateSummary): Sha256Digest {
  return nodeDigest(`prologue.result-resource.fixture-state.v1\0${canonicalJson(input)}`);
}

type OracleState = {
  resources: Map<string, Readonly<{ ref: ExactRef<"result-resource">; manifestDigest: Sha256Digest; lineage: readonly ExactRef<"result-resource">[] }>>;
  stages: Map<string, Readonly<{ stageRef: string; acceptedClock: ClockReading; chunkDigests: readonly Sha256Digest[] }>>;
  commands: Map<string, Readonly<{ idempotencyKey: string; kind: "staging" | "published"; target: string }>>;
};

function canonicalChunks(bytes: Uint8Array): readonly Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += 262144) {
    chunks.push(bytes.slice(offset, Math.min(offset + 262144, bytes.byteLength)));
  }
  return Object.freeze(chunks);
}

function fixtureDescriptorBytes(descriptor: JsonObject): Uint8Array {
  const parts = (descriptor.patternIds as readonly string[]).map(patternBytes);
  const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function oracleInitialState(given: FixtureGiven): OracleState {
  const state: OracleState = { resources: new Map(), stages: new Map(), commands: new Map() };
  for (const raw of [...given.initialManifests, ...given.initialDirectory]) {
    const manifest = manifestFromFixture(raw);
    state.resources.set(`${manifest.ref.id}\0${manifest.ref.revision}`, Object.freeze({
      ref: manifest.ref,
      manifestDigest: manifest.manifestDigest,
      lineage: manifest.lineage,
    }));
  }
  return state;
}

function freezeOracleState(state: OracleState): DurableStateSummary {
  const resources = [...state.resources.values()].sort((left, right) => compareCodeUnits(left.ref.id, right.ref.id) || left.ref.revision - right.ref.revision);
  const stages = [...state.stages.values()].sort((left, right) => compareCodeUnits(left.stageRef, right.stageRef));
  const commands = [...state.commands.values()].sort((left, right) => compareCodeUnits(left.idempotencyKey, right.idempotencyKey));
  return Object.freeze({ resources: Object.freeze(resources), stages: Object.freeze(stages), commands: Object.freeze(commands) });
}

function initialStagingChunks(literal: JsonObject): readonly Uint8Array[] {
  const patterns = (literal.patternIds as readonly string[]).map(patternBytes);
  const body = new Uint8Array(patterns.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of patterns) {
    body.set(part, offset);
    offset += part.byteLength;
  }
  return Object.freeze(canonicalChunks(body).slice(0, Number(literal.nextChunkIndex)));
}

function directCreateCanStart(row: FixtureCase, descriptor: JsonObject): boolean {
  const given = row.given as FixtureGiven;
  if (descriptor.signalState === "aborted") return false;
  if (Number(descriptor.declaredBytes) > Number(descriptor.maxBytes) || Number(descriptor.maxBytes) > 8_388_608) return false;
  if ((descriptor.lineage as readonly unknown[]).length > 64) return false;
  if (given.sessionBinding !== "active" && descriptor.producedByAttemptRef === undefined) return false;
  if (given.sessionBinding === "missing" || given.sessionBinding === "foreign" || given.sessionBinding === "purging") return false;
  if (descriptor.producedByAttemptRef !== undefined && given.attemptBinding !== "valid-create") return false;
  for (const ref of descriptor.lineage as readonly ExactRef<"result-resource">[]) {
    const raw = [...given.initialManifests, ...given.initialDirectory].find((item) => {
      const candidate = item.ref as ExactRef<"result-resource">;
      return candidate.id === ref.id && candidate.revision === ref.revision;
    });
    if (!raw || (raw.sessionRef as ExactRef<"session">).id !== (descriptor.sessionRef as ExactRef<"session">).id) return false;
  }
  return given.storeFault !== "definite-unavailable";
}

function createManifestSummary(
  descriptor: JsonObject,
  given: FixtureGiven,
  chunks: readonly Uint8Array[],
  manifestFault: FixtureGiven["storeFault"],
): Readonly<{ ref: ExactRef<"result-resource">; manifestDigest: Sha256Digest; lineage: readonly ExactRef<"result-resource">[] }> {
  const body = fixtureDescriptorBytes(descriptor);
  const ref = exactRef("result-resource", String(descriptor.resourceId));
  const lineage: ExactRef<"result-resource">[] = [];
  for (const candidate of descriptor.lineage as readonly ExactRef<"result-resource">[]) {
    if (!lineage.some((item) => item.id === candidate.id && item.revision === candidate.revision)) lineage.push(candidate);
  }
  const attempt = descriptor.producedByAttemptRef === undefined ? undefined : Object.freeze({
    producedByAttemptRef: descriptor.producedByAttemptRef as ExactRef<"attempt">,
    attemptFenceDigest: nodeDigest("attempt-fence"),
  });
  const manifestWithoutDigest = Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef: descriptor.sessionRef as ExactRef<"session">,
    kind: descriptor.kind as ResultResourcePublishedManifestV1["kind"],
    mediaType: String(descriptor.mediaType),
    byteLength: body.byteLength,
    contentDigest: descriptor.expectedContentDigest as Sha256Digest,
    chunkSize: 262144 as const,
    chunkCount: chunks.length,
    chunkIndexRootDigest: nodeDigest(`index:${chunks.length}:${body.byteLength}`),
    lineage: Object.freeze(lineage),
    ...(attempt ? { producedByAttemptRef: attempt.producedByAttemptRef } : {}),
    retention: descriptor.retention as ResultResourcePublishedManifestV1["retention"],
    createdAtMs: given.acceptedClock.wallTimeMs,
    updatedAtMs: given.acceptedClock.wallTimeMs,
    sessionFenceDigest: nodeDigest("session-fence"),
    ...(attempt ? { attemptFenceDigest: attempt.attemptFenceDigest } : {}),
  });
  return Object.freeze({
    ref,
    manifestDigest: manifestFault === "publish-corrupt" ? nodeDigest("corrupt-manifest") : manifestDigest(manifestWithoutDigest),
    lineage: manifestWithoutDigest.lineage,
  });
}

function independentCreateDurableStateForDescriptor(row: FixtureCase, descriptor: JsonObject): DurableStateSummary {
  const given = row.given as FixtureGiven;
  const state = oracleInitialState(given);
  const key = String(descriptor.idempotencyKey);
  const firstInspection = given.writeInspections[0];
  const body = fixtureDescriptorBytes(descriptor);
  const chunks = canonicalChunks(body);
  const freshStageRef = (given.racePlan === "none" ? `stage-${String(descriptor.resourceId)}` : `stage-${key}`);
  const stageRef = firstInspection?.kind === "staging" ? `stage-${key}` : freshStageRef;
  const canStart = directCreateCanStart(row, descriptor);
  const changedStaging = firstInspection?.kind === "staging" && (firstInspection.patternIds as readonly string[]).length === 0;
  let hasStage = false;
  if (firstInspection?.kind === "staging" && !changedStaging) {
    state.stages.set(stageRef, Object.freeze({
      stageRef,
      acceptedClock: Object.freeze({ ...given.acceptedClock }),
      chunkDigests: Object.freeze(initialStagingChunks(firstInspection).map((chunk, index) => chunkDigest(index, chunk))),
    }));
    hasStage = true;
  } else if (firstInspection?.kind === "absent" && canStart) {
    state.stages.set(stageRef, Object.freeze({ stageRef, acceptedClock: Object.freeze({ ...given.acceptedClock }), chunkDigests: Object.freeze([]) }));
    state.commands.set(key, Object.freeze({ idempotencyKey: key, kind: "staging", target: stageRef }));
    hasStage = true;
  }
  const sourceCompletes = given.sourcePlan === "descriptor-patterns" || given.sourcePlan === "mutate-after-yield";
  const sourceFitsDeclaredBounds = body.byteLength <= Number(descriptor.declaredBytes)
    && body.byteLength <= Number(descriptor.maxBytes);
  const activeAbort = descriptor.signalState === "active" && row.schedule.includes("abort");
  if (hasStage && sourceCompletes && sourceFitsDeclaredBounds && !activeAbort) {
    state.stages.set(stageRef, Object.freeze({
      stageRef,
      acceptedClock: Object.freeze({ ...given.acceptedClock }),
      chunkDigests: Object.freeze(chunks.map((chunk, index) => chunkDigest(index, chunk))),
    }));
  }
  const bodyMatches = nodeDigest(body) === descriptor.expectedContentDigest;
  const lossInspection = given.storeFault === "publish-response-loss" ? given.writeInspections[1]?.kind : undefined;
  const publishes = hasStage && sourceCompletes && sourceFitsDeclaredBounds && !activeAbort && body.byteLength === Number(descriptor.declaredBytes) && bodyMatches && given.storeFault !== "manifest-too-large" && given.storeFault !== "publish-revision-conflict" && given.storeFault !== "publish-source-missing" && given.storeFault !== "finalize-corrupt" && lossInspection !== "staging" && lossInspection !== "unknown";
  if (publishes) {
    const summary = createManifestSummary(descriptor, given, chunks, given.storeFault);
    state.resources.set(`${summary.ref.id}\0${summary.ref.revision}`, summary);
    state.commands.set(key, Object.freeze({ idempotencyKey: key, kind: "published", target: `${summary.ref.id}@${summary.ref.revision}` }));
  }
  return freezeOracleState(state);
}

function independentCreateDurableState(row: FixtureCase): DurableStateSummary {
  return independentCreateDurableStateForDescriptor(row, row.descriptor as JsonObject);
}

function independentReadDurableState(row: FixtureCase): DurableStateSummary {
  return freezeOracleState(oracleInitialState(row.given as FixtureGiven));
}

function recoveryDurableInspection(row: FixtureCase): "absent" | "staging" | "published" | "unknown" {
  const given = row.given as FixtureGiven;
  const crashPoint = String(row.crashPoint);
  const index = crashPoint.startsWith("publish-response-loss-") ? 1 : 0;
  const kind = given.writeInspections[index]?.kind;
  if (kind !== "absent" && kind !== "staging" && kind !== "published" && kind !== "unknown") {
    throw new Error(`${row.caseId}: recovery inspection topology`);
  }
  return kind;
}

function assertRecoveryCrashTopology(row: FixtureCase): void {
  const crashPoint = String(row.crashPoint);
  const inspection = recoveryDurableInspection(row);
  const expected = crashPoint === "before-stage"
    ? "absent"
    : crashPoint === "after-stage" || crashPoint === "after-chunk" || crashPoint === "after-index" || crashPoint === "before-publish" || crashPoint === "publish-response-loss-unpublished"
      ? "staging"
      : crashPoint === "publish-response-loss-unknown"
        ? "unknown"
        : "published";
  expect(inspection, `${row.caseId}: crash durable inspection`).toBe(expected);
}

function independentRecoveryDurableState(row: FixtureCase): DurableStateSummary {
  const command = row.command as JsonObject;
  if (command.operation !== "create") return independentReadDurableState(row);
  return independentCreateDurableStateForDescriptor(row, command.descriptor as JsonObject);
}

function independentConcurrencyDurableState(row: FixtureCase): DurableStateSummary {
  const given = row.given as FixtureGiven;
  const state = oracleInitialState(given);
  const commands = row.commands as readonly JsonObject[];
  const descriptors = commands.flatMap((command) => command.operation === "create"
    ? [command.descriptor as JsonObject]
    : []);
  if (descriptors.length === 0) return freezeOracleState(state);

  const initialResourceKeys = new Set(state.resources.keys());
  const representatives: Array<Readonly<{ descriptor: JsonObject; summary: DurableStateSummary }>> = [];
  const seenKeys = new Set<string>();
  for (const descriptor of descriptors) {
    const key = String(descriptor.idempotencyKey);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    representatives.push(Object.freeze({ descriptor, summary: independentCreateDurableStateForDescriptor(row, descriptor) }));
  }

  for (const representative of representatives) {
    for (const stage of representative.summary.stages) state.stages.set(stage.stageRef, stage);
    const key = String(representative.descriptor.idempotencyKey);
    const stage = representative.summary.stages.find((item) => item.stageRef === `stage-${key}`)
      ?? (representative.summary.stages.length === 1 ? representative.summary.stages[0] : undefined);
    if (stage) state.commands.set(key, Object.freeze({ idempotencyKey: key, kind: "staging", target: stage.stageRef }));
  }

  if (given.racePlan === "publish-unknown") return freezeOracleState(state);

  const byResource = new Map<string, Array<Readonly<{ descriptor: JsonObject; summary: DurableStateSummary }>>>();
  for (const representative of representatives) {
    const resourceId = String(representative.descriptor.resourceId);
    const group = byResource.get(resourceId) ?? [];
    group.push(representative);
    byResource.set(resourceId, group);
  }
  for (const group of byResource.values()) {
    const publishable = group.filter((representative) => representative.summary.resources.some((resource) => !initialResourceKeys.has(`${resource.ref.id}\0${resource.ref.revision}`)));
    if (publishable.length === 0) continue;
    const winner = given.racePlan === "right-wins" && group.length > 1
      ? publishable.at(-1) ?? publishable[0]!
      : publishable[0]!;
    for (const resource of winner.summary.resources) {
      const resourceKey = `${resource.ref.id}\0${resource.ref.revision}`;
      if (!initialResourceKeys.has(resourceKey)) state.resources.set(resourceKey, resource);
    }
    const key = String(winner.descriptor.idempotencyKey);
    const published = winner.summary.commands.find((item) => item.idempotencyKey === key && item.kind === "published");
    if (published) state.commands.set(key, published);
  }
  return freezeOracleState(state);
}

function independentSecurityDurableState(row: FixtureCase): DurableStateSummary {
  const hostileKind = String(row.hostileKind);
  if (hostileKind === "oversize") return independentCreateDurableStateForDescriptor(row, row.descriptor as JsonObject);
  if (hostileKind === "digest") {
    return independentCreateDurableStateForDescriptor(row, Object.freeze({
      ...(row.descriptor as JsonObject),
      expectedContentDigest: `sha256:${"0".repeat(64)}`,
    }));
  }
  return freezeOracleState(oracleInitialState(row.given as FixtureGiven));
}

function patternBytes(patternId: string): Uint8Array {
  const bundle = fixture as JsonObject;
  const pattern = (bundle.bytePatterns as readonly JsonObject[]).find((item) => item.patternId === patternId);
  if (!pattern) throw new Error(`missing pattern ${patternId}`);
  return materializePattern(pattern);
}

function splitSource(bytes: Uint8Array): readonly Uint8Array[] {
  if (bytes.byteLength === 0) return Object.freeze([]);
  const midpoint = bytes.byteLength > 262144 ? Math.floor(bytes.byteLength / 3) : bytes.byteLength;
  return Object.freeze(midpoint === bytes.byteLength ? [new Uint8Array(bytes)] : [bytes.slice(0, midpoint), bytes.slice(midpoint)]);
}

function acceptedManifest(
  id: string,
  bytes: Uint8Array,
  revision = 1,
  overrides: Partial<Omit<ResultResourcePublishedManifestV1, "manifestDigest">> = {},
): ResultResourcePublishedManifestV1 {
  const sessionRef = exactRef("session", "session-main", 1);
  const body: Omit<ResultResourcePublishedManifestV1, "manifestDigest"> = Object.freeze({
    schemaVersion: 1,
    ref: exactRef("result-resource", id, revision),
    sessionRef,
    kind: "binary",
    mediaType: "application/octet-stream",
    byteLength: bytes.byteLength,
    contentDigest: nodeDigest(bytes),
    chunkSize: 262144,
    chunkCount: bytes.byteLength === 0 ? 0 : Math.ceil(bytes.byteLength / 262144),
    chunkIndexRootDigest: nodeDigest(`index-root:${id}:${revision}:${bytes.byteLength}`),
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" as const }),
    createdAtMs: 1000 + revision,
    updatedAtMs: 1000 + revision,
    sessionFenceDigest: nodeDigest("session-fence"),
    ...overrides,
  });
  return Object.freeze({ ...body, manifestDigest: manifestDigest(body) });
}

function copyRetentionValue(input: ResultResourceRetention): ResultResourceRetention {
  if (input.kind === "until") return Object.freeze({ kind: "until", expiresAtMs: input.expiresAtMs });
  return Object.freeze({ kind: input.kind });
}

function seedAvailableControl(manifest: ResultResourcePublishedManifestV1, updatedAtMs: number): ResultResourceRetentionControlV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: manifest.ref.id, revision: manifest.ref.revision }),
    sessionRef: Object.freeze({ kind: "session" as const, id: manifest.sessionRef.id, revision: manifest.sessionRef.revision }),
    manifestDigest: manifest.manifestDigest,
    retentionRevision: 1,
    retention: copyRetentionValue(manifest.retention),
    updatedAtMs,
    state: "available" as const,
  });
}

function manifestFromFixture(raw: JsonObject): ResultResourcePublishedManifestV1 {
  const patternIds = raw.patternIds as readonly string[];
  const parts = patternIds.map(patternBytes);
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0; for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
  const body: Omit<ResultResourcePublishedManifestV1, "manifestDigest"> = Object.freeze({
    schemaVersion: 1,
    ref: raw.ref as ExactRef<"result-resource">,
    sessionRef: raw.sessionRef as ExactRef<"session">,
    kind: raw.kind as ResultResourcePublishedManifestV1["kind"],
    mediaType: String(raw.mediaType),
    byteLength: Number(raw.byteLength),
    contentDigest: raw.contentDigest as Sha256Digest,
    chunkSize: 262144,
    chunkCount: bytes.byteLength === 0 ? 0 : Math.ceil(bytes.byteLength / 262144),
    chunkIndexRootDigest: raw.chunkIndexRootDigest as Sha256Digest,
    lineage: raw.lineage as readonly ExactRef<"result-resource">[],
    ...(raw.producedByAttemptRef ? { producedByAttemptRef: raw.producedByAttemptRef as ExactRef<"attempt"> } : {}),
    retention: raw.retention as ResultResourcePublishedManifestV1["retention"],
    createdAtMs: Number(raw.createdAtMs),
    updatedAtMs: Number(raw.updatedAtMs),
    sessionFenceDigest: raw.sessionFenceDigest as Sha256Digest,
    ...(raw.attemptFenceDigest ? { attemptFenceDigest: raw.attemptFenceDigest as Sha256Digest } : {}),
  });
  return Object.freeze({ ...body, manifestDigest: manifestDigest(body) });
}

class SemanticStore implements ResultResourceStorePort {
  readonly calls: CallCounters;
  readonly resources = new Map<string, Readonly<{ manifest: ResultResourcePublishedManifestV1; bytes: Uint8Array }>>();
  readonly controls = new Map<string, ResultResourceRetentionControlV1>();
  readonly stages = new Map<string, Readonly<{ fingerprint: Sha256Digest; acceptedClock: ClockReading; chunks: readonly Uint8Array[] }>>();
  readonly command = new Map<string, ResultResourceWriteInspection>();
  readonly #given: FixtureGiven;
  readonly #fingerprints: FixtureFingerprintIndex;
  readonly #inspectBarrier?: FixtureAllBarrier;
  readonly #publishBarrier?: FixturePublishBarrier;
  readonly #malformedInspectionFingerprint: boolean;
  readonly #heldReadStarted?: FixtureDeferred;
  readonly #heldReadRelease?: FixtureDeferred;
  readonly observedInspections: Array<"absent" | "staging" | "published" | "unknown"> = [];
  getPublishedFailureKey: string | undefined;
  #inspectionIndex = 0;

  constructor(calls: CallCounters, given: FixtureGiven, fingerprints: FixtureFingerprintIndex, execution: FixtureExecutionOptions = {}) {
    this.calls = calls;
    this.#given = given;
    this.#fingerprints = fingerprints;
    this.#malformedInspectionFingerprint = execution.malformedInspectionFingerprint === true;
    if (execution.holdReadNext) {
      this.#heldReadStarted = fixtureDeferred();
      this.#heldReadRelease = fixtureDeferred();
    }
    if (given.racePlan === "join-left" && (execution.inspectParticipants ?? 0) > 1) {
      this.#inspectBarrier = new FixtureAllBarrier(execution.inspectParticipants ?? 0);
    }
    if ((given.racePlan === "left-wins" || given.racePlan === "right-wins") && (execution.publishParticipants ?? 0) > 1) {
      this.#publishBarrier = new FixturePublishBarrier(execution.publishParticipants ?? 0, given.racePlan);
    }
    for (const raw of [...given.initialManifests, ...given.initialDirectory]) {
      const manifest = manifestFromFixture(raw);
      const patternIds = raw.patternIds as readonly string[];
      const parts = patternIds.map(patternBytes);
      const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
      let at = 0; for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
      const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
      this.resources.set(key, Object.freeze({ manifest, bytes }));
      this.controls.set(key, seedAvailableControl(manifest, manifest.updatedAtMs));
    }
  }

  #ensureSeedControl(manifest: ResultResourcePublishedManifestV1, updatedAtMs: number): void {
    const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
    if (!this.controls.has(key)) this.controls.set(key, seedAvailableControl(manifest, updatedAtMs));
  }

  async waitForHeldReadNext(): Promise<void> {
    if (!this.#heldReadStarted) throw new Error("fixture read hold is disabled");
    await this.#heldReadStarted.promise;
  }

  releaseHeldReadNext(): void {
    if (!this.#heldReadRelease) throw new Error("fixture read hold is disabled");
    this.#heldReadRelease.resolve();
  }

  failGetPublished(ref: ExactRef<"result-resource">): void {
    this.getPublishedFailureKey = `${ref.id}\0${ref.revision}`;
  }

  async capabilities() {
    this.calls.capabilities += 1;
    if (this.#given.storeFault === "definite-unavailable") throw new Error("unavailable");
    return Object.freeze({ schemaVersion: 1 as const, maxResourceBytes: 8_388_608, maxOpenStages: 16 });
  }

  #retainedFingerprint(idempotencyKey: string, candidateFingerprint: Sha256Digest): Sha256Digest {
    const known = this.#fingerprints.get(idempotencyKey) ?? [];
    const match = known.find((item) => item === candidateFingerprint);
    return match ?? known[0] ?? nodeDigest(`fixture-retained-command:${idempotencyKey}`);
  }

  #recordInspection(kind: "absent" | "staging" | "published" | "unknown"): void {
    this.observedInspections.push(kind);
  }

  #inspectionFingerprint(value: Sha256Digest): Sha256Digest {
    return this.#malformedInspectionFingerprint ? "not-a-sha256-digest" as Sha256Digest : value;
  }

  async inspectWrite(input: Readonly<{ idempotencyKey: string; commandFingerprint: Sha256Digest }>): Promise<ResultResourceWriteInspection> {
    this.calls.inspectWrite += 1;
    await this.#inspectBarrier?.wait();
    const literal = this.#given.writeInspections[this.#inspectionIndex];
    if (literal) this.#inspectionIndex += 1;
    else {
      if (this.#given.racePlan === "publish-unknown") {
        this.#recordInspection("unknown");
        throw new Error("inspection-unknown");
      }
      const retained = this.command.get(input.idempotencyKey);
      if (retained && retained.kind !== "absent") {
        this.#recordInspection(retained.kind);
        return retained;
      }
      this.#recordInspection("absent");
      return Object.freeze({ kind: "absent" as const });
    }
    if (!literal || literal.kind === "absent") {
      this.#recordInspection("absent");
      return Object.freeze({ kind: "absent" as const });
    }
    if (literal.kind === "unknown") {
      this.#recordInspection("unknown");
      throw new Error("inspection-unknown");
    }
    if (literal.kind === "published") {
      const ref = literal.manifestRef as ExactRef<"result-resource">;
      const manifest = this.resources.get(`${ref.id}\0${ref.revision}`)?.manifest;
      if (!manifest) throw new Error("missing-published-inspection");
      this.#recordInspection("published");
      return Object.freeze({ kind: "published" as const, commandFingerprint: this.#inspectionFingerprint(this.#retainedFingerprint(input.idempotencyKey, input.commandFingerprint)), manifest, replayed: true as const });
    }
    const retainedStaging = this.command.get(input.idempotencyKey);
    if (retainedStaging?.kind === "staging") {
      if (retainedStaging.commandFingerprint !== input.commandFingerprint) throw new Error("staging-fingerprint");
      if (retainedStaging.nextChunkIndex !== Number(literal.nextChunkIndex) || retainedStaging.durableBytes !== Number(literal.durableBytes)) throw new Error("staging-durable");
      this.#recordInspection("staging");
      return Object.freeze({ ...retainedStaging, commandFingerprint: this.#inspectionFingerprint(retainedStaging.commandFingerprint) });
    }
    const changed = this.#given.writeInspections.length === 1 && (literal.patternIds as readonly string[]).length === 0;
    const retainedFingerprint = changed
      ? nodeDigest(`fixture-retained-different:${input.idempotencyKey}`)
      : this.#retainedFingerprint(input.idempotencyKey, input.commandFingerprint);
    const stageRef = `stage-${input.idempotencyKey}` as ResultResourceStageRef;
    if (!this.stages.has(stageRef) && !changed) {
      const patternIds = literal.patternIds as readonly string[];
      const bodyParts = patternIds.map(patternBytes);
      const body = new Uint8Array(bodyParts.reduce((total, part) => total + part.byteLength, 0));
      let bodyOffset = 0;
      for (const part of bodyParts) { body.set(part, bodyOffset); bodyOffset += part.byteLength; }
      const count = Number(literal.nextChunkIndex);
      const chunks: Uint8Array[] = [];
      for (let index = 0; index < count; index += 1) {
        const start = index * 262144;
        const end = Math.min(body.byteLength, start + 262144);
        if (start >= end) throw new Error("fixture staging chunk");
        chunks.push(body.slice(start, end));
      }
      const durableBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
      if (durableBytes !== Number(literal.durableBytes)) throw new Error("fixture staging bytes");
      this.stages.set(stageRef, Object.freeze({ fingerprint: retainedFingerprint, acceptedClock: Object.freeze({ ...this.#given.acceptedClock }), chunks: Object.freeze(chunks) }));
    }
    this.#recordInspection("staging");
    return Object.freeze({ kind: "staging" as const, commandFingerprint: this.#inspectionFingerprint(retainedFingerprint), stageRef, nextChunkIndex: Number(literal.nextChunkIndex), durableBytes: Number(literal.durableBytes), acceptedClock: Object.freeze({ ...this.#given.acceptedClock }) });
  }

  async beginStage(input: Parameters<ResultResourceStorePort["beginStage"]>[0]) {
    this.calls.beginStage += 1;
    const retained = this.command.get(input.idempotencyKey);
    if (retained?.kind === "published") {
      if (retained.commandFingerprint !== input.commandFingerprint) throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
      throw new Error("published replay must inspect");
    }
    if (retained?.kind === "staging") {
      if (retained.commandFingerprint !== input.commandFingerprint) throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
      return Object.freeze({ stageRef: retained.stageRef, nextChunkIndex: 0 as const, acceptedClock: retained.acceptedClock, replayed: true });
    }
    const retainedFingerprint = this.#retainedFingerprint(input.idempotencyKey, input.commandFingerprint);
    if (retainedFingerprint !== input.commandFingerprint) throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
    const acceptedClock = Object.freeze({ ...input.clockReading });
    const stageRef = (this.#given.racePlan === "none" ? `stage-${input.resourceId}` : `stage-${input.idempotencyKey}`) as ResultResourceStageRef;
    this.stages.set(stageRef, Object.freeze({ fingerprint: retainedFingerprint, acceptedClock, chunks: Object.freeze([]) }));
    const inspection = Object.freeze({ kind: "staging" as const, commandFingerprint: retainedFingerprint, stageRef, nextChunkIndex: 0, durableBytes: 0, acceptedClock });
    this.command.set(input.idempotencyKey, inspection);
    return Object.freeze({ stageRef, nextChunkIndex: 0 as const, acceptedClock, replayed: false });
  }

  async appendChunk(input: Parameters<ResultResourceStorePort["appendChunk"]>[0]) {
    this.calls.appendChunk += 1;
    const stage = this.stages.get(input.stageRef);
    if (!stage || stage.fingerprint !== input.commandFingerprint || input.chunkIndex > stage.chunks.length) throw new Error("stage");
    const beforeBytes = stage.chunks.slice(0, input.chunkIndex).reduce((total, chunk) => total + chunk.byteLength, 0);
    if (beforeBytes !== input.expectedDurableBytes) throw new Error("stage offset");
    if (input.chunkIndex < stage.chunks.length) {
      const existing = stage.chunks[input.chunkIndex];
      if (!existing || existing.byteLength !== input.bytes.byteLength || existing.some((value, index) => value !== input.bytes[index])) {
        throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
      }
      const durableBytes = stage.chunks.slice(0, input.chunkIndex + 1).reduce((total, chunk) => total + chunk.byteLength, 0);
      return Object.freeze({ chunkIndex: input.chunkIndex, chunkDigest: chunkDigest(input.chunkIndex, existing), durableBytes, replayed: true });
    }
    const chunks = Object.freeze([...stage.chunks, new Uint8Array(input.bytes)]);
    this.stages.set(input.stageRef, Object.freeze({ ...stage, chunks }));
    const durableBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    const retained = [...this.command.entries()].find(([, inspection]) => inspection.kind === "staging" && inspection.stageRef === input.stageRef);
    if (retained?.[1].kind === "staging") {
      this.command.set(retained[0], Object.freeze({
        ...retained[1],
        nextChunkIndex: input.chunkIndex + 1,
        durableBytes,
      }));
    }
    return Object.freeze({ chunkIndex: input.chunkIndex, chunkDigest: chunkDigest(input.chunkIndex, input.bytes), durableBytes, replayed: false });
  }

  async finalizeIndex(input: Parameters<ResultResourceStorePort["finalizeIndex"]>[0]) {
    this.calls.finalizeIndex += 1;
    const stage = this.stages.get(input.stageRef);
    if (!stage) throw new Error("stage");
    const body = new Uint8Array(stage.chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
    let offset = 0; for (const chunk of stage.chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return Object.freeze({ chunkIndexRootDigest: nodeDigest(`index:${input.chunkCount}:${input.byteLength}`), contentDigest: this.#given.storeFault === "finalize-corrupt" ? nodeDigest("corrupt") : nodeDigest(body), indexPageCount: input.chunkCount === 0 ? 0 : Math.ceil(input.chunkCount / 512), replayed: false });
  }

  async publish(input: Parameters<ResultResourceStorePort["publish"]>[0]) {
    this.calls.publish += 1;
    const retained = this.command.get(input.idempotencyKey);
    if (retained?.kind === "published") {
      if (retained.commandFingerprint !== input.commandFingerprint) throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
      this.#ensureSeedControl(retained.manifest, retained.manifest.updatedAtMs);
      return Object.freeze({ manifest: retained.manifest, replayed: true });
    }
    const stage = this.stages.get(input.stageRef);
    if (!stage) throw new Error("stage");
    if (this.#given.storeFault === "manifest-too-large") {
      throw Object.freeze({ code: "RESOURCE_TOO_LARGE", retry: "never", recovery: "fix_input" });
    }
    if (this.#given.storeFault === "publish-revision-conflict") {
      throw Object.freeze({ code: "REVISION_CONFLICT", retry: "new_operation", recovery: "refresh_ref", currentRevision: input.expectedHeadRevision + 1 });
    }
    if (this.#given.storeFault === "publish-source-missing") {
      throw Object.freeze({ code: "RESOURCE_NOT_FOUND", retry: "never", recovery: "fix_input" });
    }
    if (stage.fingerprint !== input.commandFingerprint) throw Object.freeze({ code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" });
    if (this.#given.racePlan === "publish-unknown") throw new Error("publish-unknown");
    const release = this.#publishBarrier ? await this.#publishBarrier.waitForTurn() : undefined;
    try {
      const currentHead = [...this.resources.values()]
        .filter((item) => item.manifest.ref.id === input.manifest.ref.id)
        .reduce((current, item) => Math.max(current, item.manifest.ref.revision), 0);
      if (currentHead !== input.expectedHeadRevision) {
        throw Object.freeze({ code: "REVISION_CONFLICT", retry: "new_operation", recovery: "refresh_ref", currentRevision: currentHead });
      }
      const responseLossOutcome = this.#given.storeFault === "publish-response-loss"
        ? this.#given.writeInspections[this.#inspectionIndex]?.kind
        : undefined;
      if (responseLossOutcome === "staging" || responseLossOutcome === "unknown") {
        throw new Error("lost");
      }
      const body = new Uint8Array(stage.chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
      let offset = 0; for (const chunk of stage.chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      const manifest = Object.freeze({ ...input.manifest, manifestDigest: this.#given.storeFault === "publish-corrupt" ? nodeDigest("corrupt-manifest") : manifestDigest(input.manifest) });
      const resourceKey = `${manifest.ref.id}\0${manifest.ref.revision}`;
      this.resources.set(resourceKey, Object.freeze({ manifest, bytes: body }));
      this.controls.set(resourceKey, seedAvailableControl(manifest, stage.acceptedClock.wallTimeMs));
      this.command.set(input.idempotencyKey, Object.freeze({ kind: "published", commandFingerprint: stage.fingerprint, manifest, replayed: true }));
      if (this.#given.storeFault === "publish-response-loss") throw new Error("lost");
      return Object.freeze({ manifest, replayed: false });
    } finally {
      release?.();
    }
  }

  async getPublished(ref: ExactRef<"result-resource">) {
    this.calls.getPublished += 1;
    const key = `${ref.id}\0${ref.revision}`;
    if (this.getPublishedFailureKey === key) throw new Error("successor read must stay unreachable");
    return this.resources.get(key)?.manifest ?? null;
  }

  async getControl(ref: ExactRef<"result-resource">) { return this.controls.get(`${ref.id}\0${ref.revision}`) ?? null; }

  async listPublished(input: Parameters<ResultResourceStorePort["listPublished"]>[0]) {
    this.calls.listPublished += 1;
    if (input.cursor === "cursor-corrupt") throw new Error("cursor");
    const manifests = [...this.resources.values()].map((value) => value.manifest).filter((item) => item.sessionRef.id === input.sessionRef.id && (!input.kinds || input.kinds.includes(item.kind)) && (!input.retentionKinds || input.retentionKinds.includes(item.retention.kind))).sort((left,right)=>left.createdAtMs-right.createdAtMs||compareCodeUnits(left.ref.id, right.ref.id)||left.ref.revision-right.ref.revision);
    return Object.freeze({ manifests: Object.freeze(manifests.slice(0, input.limit)), ...(manifests.length > input.limit ? { nextCursor: "cursor-page-1" } : {}) });
  }

  openVerifiedRead(input: Parameters<ResultResourceStorePort["openVerifiedRead"]>[0]) {
    this.calls.openVerifiedRead += 1;
    const storeCalls = this.calls;
    const heldReadStarted = this.#heldReadStarted;
    const heldReadRelease = this.#heldReadRelease;
    const stored = this.resources.get(`${input.manifest.ref.id}\0${input.manifest.ref.revision}`);
    const selected = stored?.bytes.slice(input.offset, input.offset + input.length) ?? new Uint8Array(0);
    const plan = this.#given.readPlan.find((item) => {
      const ref = item.ref as ExactRef<"result-resource">;
      return ref.id === input.manifest.ref.id && ref.revision === input.manifest.ref.revision;
    });
    const lengths = (plan?.chunkByteLengths as readonly number[] | undefined) ?? (selected.byteLength === 0 ? [] : [selected.byteLength]);
    let emitted = 0;
    let consumed = 0;
    let returned = false;
    let held = false;
    const iterator: AsyncIterableIterator<Readonly<{ chunkIndex: number; absoluteOffset: number; bytes: Uint8Array; chunkDigest: Sha256Digest; chunkIndexRootDigest: Sha256Digest }>> = {
      [Symbol.asyncIterator]() { return this; },
      async next() {
        if (!held && heldReadStarted && heldReadRelease) {
          held = true;
          heldReadStarted.resolve();
          await heldReadRelease.promise;
        }
        const length = lengths[emitted];
        if (length === undefined || selected.byteLength === 0) return Object.freeze({ done: true as const, value: undefined });
        const bytes = selected.slice(consumed, consumed + length);
        const chunkIndex = Math.floor((input.offset + consumed) / 262144);
        const absoluteOffset = input.offset + consumed;
        consumed += bytes.byteLength;
        emitted += 1;
        const corrupt = plan?.corruptField;
        return Object.freeze({ done: false as const, value: Object.freeze({ chunkIndex, absoluteOffset: corrupt === "offset" ? absoluteOffset + 1 : absoluteOffset, bytes, chunkDigest: corrupt === "chunkDigest" ? nodeDigest("corrupt-read") : chunkDigest(chunkIndex, bytes), chunkIndexRootDigest: corrupt === "indexRoot" ? nodeDigest("corrupt-root") : input.manifest.chunkIndexRootDigest }) });
      },
      async return() { if (!returned) { returned = true; storeCalls.sourceIteratorReturn += 1; } return Object.freeze({ done: true as const, value: undefined }); },
    };
    return iterator;
  }

  durableState(): DurableStateSummary {
    const resources = [...this.resources.values()].map(({ manifest }) => Object.freeze({
      ref: manifest.ref,
      manifestDigest: manifest.manifestDigest,
      lineage: manifest.lineage,
    })).sort((left, right) => compareCodeUnits(left.ref.id, right.ref.id) || left.ref.revision - right.ref.revision);
    const stages = [...this.stages.entries()].map(([stageRef, stage]) => Object.freeze({
      stageRef,
      acceptedClock: stage.acceptedClock,
      chunkDigests: Object.freeze(stage.chunks.map((chunk, index) => chunkDigest(index, chunk))),
    })).sort((left, right) => compareCodeUnits(left.stageRef, right.stageRef));
    const commands = [...this.command.entries()].map(([idempotencyKey, inspection]) => Object.freeze({
      idempotencyKey,
      kind: inspection.kind === "published" ? "published" as const : "staging" as const,
      target: inspection.kind === "published" ? `${inspection.manifest.ref.id}@${inspection.manifest.ref.revision}` : inspection.kind === "staging" ? inspection.stageRef : "absent",
    })).filter((item) => item.target !== "absent").sort((left, right) => compareCodeUnits(left.idempotencyKey, right.idempotencyKey));
    return Object.freeze({ resources: Object.freeze(resources), stages: Object.freeze(stages), commands: Object.freeze(commands) });
  }
}

function serviceFor(row: FixtureCase, execution: FixtureExecutionOptions = {}): Readonly<{ api: ResultResourceApi; calls: CallCounters; store: SemanticStore; clockCalls: { value: number } }> {
  const calls = zeroCounters();
  const given = row.given as FixtureGiven;
  const store = new SemanticStore(calls, given, fixtureFingerprintIndex(row), execution);
  const clockCalls = { value: 0 };
  const api = createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        calls.sessionBind += 1;
        if (given.sessionBinding === "missing" || given.sessionBinding === "foreign" || given.sessionBinding === "purging") throw new Error("missing");
        return Object.freeze({ sessionRef: Object.freeze({ ...input.sessionRef }), stateAtFence: given.sessionBinding === "archived" ? "archived" as const : "active" as const, resourceFenceDigest: nodeDigest("session-fence") });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt(input) {
        calls.attemptBind += 1;
        if (given.attemptBinding === "foreign" || given.attemptBinding === "prepared" || given.attemptBinding === "missing") throw new Error("attempt");
        const attemptRef = given.attemptBinding === "same-as-source" ? exactRef("attempt", "source-attempt", 1) : Object.freeze({ ...input.attemptRef });
        const sourceFence = given.initialManifests.find((raw) => {
          const ref = raw.ref as ExactRef<"result-resource">;
          return input.sourceRef?.id === ref.id && input.sourceRef.revision === ref.revision;
        })?.attemptFenceDigest as Sha256Digest | undefined;
        return Object.freeze({ attemptRef, operationRef: Object.freeze({ ...input.operationRef }), sessionRef: Object.freeze({ ...input.sessionRef }), dispatchFenceDigest: given.attemptBinding === "same-as-source" && sourceFence ? sourceFence : nodeDigest("attempt-fence"), purpose: input.purpose });
      },
    },
    clock: { sampleClock() { clockCalls.value += 1; return Object.freeze({ ...given.acceptedClock }); } },
    ownerScope: execution.ownerScope ?? FIXTURE_OWNER_SCOPE,
  });
  return Object.freeze({ api, calls, store, clockCalls });
}

function buildCreateInputForDescriptor(
  row: FixtureCase,
  descriptor: JsonObject,
  calls: CallCounters,
): Parameters<ResultResourceApi["create"]>[0] {
  const patternIds = descriptor.patternIds as readonly string[];
  const parts = patternIds.map(patternBytes);
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0; for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
  const given = row.given as FixtureGiven;
  const yielded = given.sourcePlan === "oversize-yield" ? [new Uint8Array(1_048_577)] : given.sourcePlan === "empty-yield" ? [new Uint8Array(0)] : splitSource(bytes);
  let acquired = false;
  let returned = false;
  const chunks = Object.freeze({
    [Symbol.asyncIterator]() {
      if (acquired) throw new Error("second-acquire");
      acquired = true;
      calls.sourceIteratorAcquire += 1;
      let index = 0;
      let previouslyYielded: Uint8Array | undefined;
      return {
        async next() {
          if (given.sourcePlan === "throw") throw new Error("source");
          if (given.sourcePlan === "mutate-after-yield" && previouslyYielded) previouslyYielded.fill(255);
          if (index >= yielded.length) return Object.freeze({ done: true as const, value: undefined });
          const value = new Uint8Array(yielded[index++]!);
          previouslyYielded = value;
          if (row.schedule.includes("abort") && given.sourcePlan === "descriptor-patterns") {
            const signal = activeController;
            queueMicrotask(() => signal?.abort());
          }
          return Object.freeze({ done: false as const, value });
        },
        async return() { if (!returned) { returned = true; calls.sourceIteratorReturn += 1; } return Object.freeze({ done: true as const, value: undefined }); },
      };
    },
  });
  const activeController = descriptor.signalState === "active" ? new AbortController() : undefined;
  const input: Parameters<ResultResourceApi["create"]>[0] = {
    resourceId: String(descriptor.resourceId), sessionRef: descriptor.sessionRef as ExactRef<"session">,
    kind: descriptor.kind as Parameters<ResultResourceApi["create"]>[0]["kind"],
    mediaType: String(descriptor.mediaType), chunks,
    declaredBytes: Number(descriptor.declaredBytes), maxBytes: Number(descriptor.maxBytes),
    expectedContentDigest: descriptor.expectedContentDigest as Sha256Digest,
    lineage: descriptor.lineage as readonly ExactRef<"result-resource">[],
    ...(descriptor.producedByAttemptRef ? {
      producedByOperationRef: exactRef("operation", "operation-main", 1),
      producedByAttemptRef: descriptor.producedByAttemptRef as ExactRef<"attempt">,
    } : {}),
    retention: descriptor.retention as Parameters<ResultResourceApi["create"]>[0]["retention"],
    idempotencyKey: String(descriptor.idempotencyKey),
    ...(descriptor.signalState === "aborted" ? { signal: AbortSignal.abort() } : activeController ? { signal: activeController.signal } : {}),
  };
  return Object.freeze(input);
}

function buildCreateInput(row: FixtureCase, calls: CallCounters): Parameters<ResultResourceApi["create"]>[0] {
  return buildCreateInputForDescriptor(row, row.descriptor as JsonObject, calls);
}

function buildRegenerateInput(row: FixtureCase, calls: CallCounters): Parameters<ResultResourceApi["regenerate"]>[0] {
  const descriptor = row.descriptor as JsonObject;
  const patternIds = descriptor.patternIds as readonly string[];
  const parts = patternIds.map(patternBytes);
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
  const given = row.given as FixtureGiven;
  const yielded = given.sourcePlan === "oversize-yield" ? [new Uint8Array(1_048_577)] :
    given.sourcePlan === "empty-yield" ? [new Uint8Array(0)] : splitSource(bytes);
  let acquired = false;
  let returned = false;
  const controller = descriptor.signalState === "active" ? new AbortController() : undefined;
  const chunks = Object.freeze({
    [Symbol.asyncIterator]() {
      if (acquired) throw new Error("second-acquire");
      acquired = true;
      calls.sourceIteratorAcquire += 1;
      let index = 0;
      let previouslyYielded: Uint8Array | undefined;
      return {
        async next() {
          if (given.sourcePlan === "throw") throw new Error("source");
          if (given.sourcePlan === "mutate-after-yield" && previouslyYielded) previouslyYielded.fill(255);
          if (index >= yielded.length) return Object.freeze({ done: true as const, value: undefined });
          const value = new Uint8Array(yielded[index++]!);
          previouslyYielded = value;
          if (row.schedule.includes("abort")) queueMicrotask(() => controller?.abort());
          return Object.freeze({ done: false as const, value });
        },
        async return() {
          if (!returned) { returned = true; calls.sourceIteratorReturn += 1; }
          return Object.freeze({ done: true as const, value: undefined });
        },
      };
    },
  });
  return Object.freeze({
    sessionRef: descriptor.sessionRef as ExactRef<"session">,
    sourceRef: row.sourceRef as ExactRef<"result-resource">,
    expectedRevision: Number(row.expectedRevision),
    regenerationOperationRef: exactRef("operation", "operation-main", 1),
    regenerationAttemptRef: row.regenerationAttemptRef as ExactRef<"attempt">,
    additionalLineage: row.additionalLineage as readonly ExactRef<"result-resource">[],
    kind: descriptor.kind as Parameters<ResultResourceApi["regenerate"]>[0]["kind"],
    mediaType: String(descriptor.mediaType),
    chunks,
    declaredBytes: Number(descriptor.declaredBytes),
    maxBytes: Number(descriptor.maxBytes),
    expectedContentDigest: descriptor.expectedContentDigest as Sha256Digest,
    retention: descriptor.retention as Parameters<ResultResourceApi["regenerate"]>[0]["retention"],
    idempotencyKey: String(descriptor.idempotencyKey),
    ...(descriptor.signalState === "aborted" ? { signal: AbortSignal.abort() } : controller ? { signal: controller.signal } : {}),
  });
}

function independentRegenerateDurableState(row: FixtureCase): DurableStateSummary {
  const given = row.given as FixtureGiven;
  const descriptor = row.descriptor as JsonObject;
  const initial = [...given.initialManifests, ...given.initialDirectory].map(manifestFromFixture);
  const resources: Array<Readonly<{ ref: ExactRef<"result-resource">; manifestDigest: Sha256Digest; lineage: readonly ExactRef<"result-resource">[] }>> = initial.map((manifest) => Object.freeze({ ref: manifest.ref, manifestDigest: manifest.manifestDigest, lineage: manifest.lineage }));
  const stages: Array<Readonly<{ stageRef: string; acceptedClock: ClockReading; chunkDigests: readonly Sha256Digest[] }>> = [];
  const commands: Array<Readonly<{ idempotencyKey: string; kind: "staging" | "published"; target: string }>> = [];
  const hasStage = row.schedule.includes("begin-stage");
  const hasAppend = row.schedule.includes("append-chunk");
  const invokesPublish = row.schedule.includes("invoke-publish");
  const patternIds = descriptor.patternIds as readonly string[];
  const bodyParts = patternIds.map(patternBytes);
  const body = new Uint8Array(bodyParts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of bodyParts) { body.set(part, at); at += part.byteLength; }
  const chunks = splitSource(body);
  const idempotencyKey = String(descriptor.idempotencyKey);
  const sourceRef = row.sourceRef as ExactRef<"result-resource">;
  const targetRef = Object.freeze({ kind: "result-resource" as const, id: sourceRef.id, revision: sourceRef.revision + 1 });
  if (hasStage) {
    stages.push(Object.freeze({
      stageRef: `stage-${sourceRef.id}`,
      acceptedClock: Object.freeze({ ...given.acceptedClock }),
      chunkDigests: Object.freeze(hasAppend ? chunks.map((chunk, index) => chunkDigest(index, chunk)) : []),
    }));
    commands.push(Object.freeze({ idempotencyKey, kind: "staging", target: `stage-${sourceRef.id}` }));
  }
  const lossInspection = given.storeFault === "publish-response-loss" ? given.writeInspections[1]?.kind : undefined;
  const publishStores = invokesPublish && given.storeFault !== "publish-revision-conflict" && given.storeFault !== "publish-source-missing" && lossInspection !== "staging" && lossInspection !== "unknown";
  if (publishStores) {
    const source = initial.find((manifest) => manifest.ref.id === sourceRef.id && manifest.ref.revision === sourceRef.revision);
    const seen = new Set([`${sourceRef.id}\0${sourceRef.revision}`]);
    const lineage: ExactRef<"result-resource">[] = source ? [source.ref] : [];
    for (const ref of row.additionalLineage as readonly ExactRef<"result-resource">[]) {
      const key = `${ref.id}\0${ref.revision}`;
      if (!seen.has(key)) { seen.add(key); lineage.push(Object.freeze({ ...ref })); }
    }
    const withoutDigest = Object.freeze({
      schemaVersion: 1 as const,
      ref: targetRef,
      sessionRef: descriptor.sessionRef as ExactRef<"session">,
      kind: descriptor.kind as ResultResourcePublishedManifestV1["kind"],
      mediaType: String(descriptor.mediaType),
      byteLength: Number(descriptor.declaredBytes),
      contentDigest: descriptor.expectedContentDigest as Sha256Digest,
      chunkSize: 262144 as const,
      chunkCount: chunks.length,
      chunkIndexRootDigest: nodeDigest(`index:${chunks.length}:${body.byteLength}`),
      lineage: Object.freeze(lineage),
      producedByAttemptRef: row.regenerationAttemptRef as ExactRef<"attempt">,
      retention: descriptor.retention as ResultResourcePublishedManifestV1["retention"],
      createdAtMs: given.acceptedClock.wallTimeMs,
      updatedAtMs: given.acceptedClock.wallTimeMs,
      sessionFenceDigest: nodeDigest("session-fence"),
      attemptFenceDigest: nodeDigest("attempt-fence"),
    });
    const manifestDigestValue = given.storeFault === "publish-corrupt" ? nodeDigest("corrupt-manifest") : manifestDigest(withoutDigest);
    resources.push(Object.freeze({ ref: targetRef, manifestDigest: manifestDigestValue, lineage: withoutDigest.lineage }));
    commands.splice(0, commands.length, Object.freeze({ idempotencyKey, kind: "published", target: `${targetRef.id}@${targetRef.revision}` }));
  }
  resources.sort((left, right) => compareCodeUnits(left.ref.id, right.ref.id) || left.ref.revision - right.ref.revision);
  stages.sort((left, right) => compareCodeUnits(left.stageRef, right.stageRef));
  commands.sort((left, right) => compareCodeUnits(left.idempotencyKey, right.idempotencyKey));
  return Object.freeze({ resources: Object.freeze(resources), stages: Object.freeze(stages), commands: Object.freeze(commands) });
}

async function executeCreateRow(row: FixtureCase): Promise<void> {
  const { api, calls, store } = serviceFor(row);
  const descriptor = row.descriptor as JsonObject;
  void store;
  const input = buildCreateInput(row, calls);
  let observed: unknown;
  try { observed = await api.create(input); }
  catch (error) { observed = error; }
  if (row.expectedCode) {
    expect((observed as { code?: unknown }).code, row.caseId).toBe(row.expectedCode);
  } else {
    expect(resourceErrorCode(observed), `${row.caseId}: unexpected error`).toBeUndefined();
    expect((observed as { ref?: unknown }).ref, row.caseId).toEqual(row.expectedRef);
    expect((observed as { retentionRevision?: unknown }).retentionRevision, row.caseId).toBe(1);
    expect(Object.isFrozen(observed), row.caseId).toBe(true);
  }
  expectPortCalls(row, calls);
  const independentState = independentCreateDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
  expect(row.schedule.every((step) => SCHEDULE_STEPS.includes(step as (typeof SCHEDULE_STEPS)[number]))).toBe(true);
}

async function executeReadRow(row: FixtureCase): Promise<void> {
  const { api, calls, store } = serviceFor(row);
  let observed: unknown;
  try {
    if (row.operation === "get") observed = await api.get(row.ref as ExactRef<"result-resource">);
    else if (row.operation === "list") observed = await api.list({ sessionRef: row.sessionRef as ExactRef<"session">, limit: Number(row.limit), ...(row.kinds ? { kinds: row.kinds as readonly ("text" | "binary" | "json" | "multimodal" | "evidence")[] } : {}), ...(row.retentionKinds ? { retentionKinds: row.retentionKinds as readonly ("session" | "until" | "pinned")[] } : {}), ...(row.cursor ? { cursor: String(row.cursor) } : {}) });
    else {
      const controller = row.schedule.includes("abort") ? new AbortController() : undefined;
      const stream = api.read({ ref: row.ref as ExactRef<"result-resource">, ...(row.range ? { range: row.range as Readonly<{ offset: number; length: number }> } : {}), ...(controller ? { signal: controller.signal } : {}) });
      let total = 0;
      const plannedBytes = ((row.given as FixtureGiven).readPlan as readonly JsonObject[])
        .find((item) => (item.ref as ExactRef<"result-resource">).id === (row.ref as ExactRef<"result-resource">).id)
        ?.chunkByteLengths as readonly number[] | undefined;
      const returnAfterBytes = plannedBytes?.reduce((sum, length) => sum + length, 0);
      for (;;) {
        const next = stream.next();
        controller?.abort();
        const step = await next;
        if (step.done) break;
        total += step.value.byteLength;
        if (row.schedule.includes("consumer-return") && total === returnAfterBytes) { await stream.return(); break; }
      }
      observed = total;
    }
  } catch (error) { observed = error; }
  if (row.expectedCode) expect((observed as { code?: unknown }).code, row.caseId).toBe(row.expectedCode);
  else if (row.operation === "list") {
    const items = (observed as { items: readonly { ref: unknown; retentionRevision?: unknown }[] }).items;
    expect(items.map((item) => item.ref), row.caseId).toEqual(row.expectedPageRefs);
    for (const item of items) expect(item.retentionRevision, row.caseId).toBe(1);
  }
  else if (row.operation === "get") {
    expect((observed as { byteLength: number }).byteLength, row.caseId).toBe(row.expectedByteLength);
    expect((observed as { retentionRevision?: unknown }).retentionRevision, row.caseId).toBe(1);
  }
  else expect(observed, row.caseId).toBe(row.expectedByteLength ?? patternBytes("p-two-chunks").byteLength);
  expectPortCalls(row, calls);
  const independentState = independentReadDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
}

async function executeRegenerateRow(row: FixtureCase): Promise<void> {
  const { api, calls, store } = serviceFor(row);
  const sourceRef = row.sourceRef as ExactRef<"result-resource">;
  const oldBefore = store.resources.get(`${sourceRef.id}\0${sourceRef.revision}`)?.manifest;
  const oldBeforeBytes = oldBefore ? canonicalJson(oldBefore) : undefined;
  let observed: unknown;
  try { observed = await api.regenerate(buildRegenerateInput(row, calls)); }
  catch (error) { observed = error; }
  if (row.expectedCode) {
    expect((observed as { code?: unknown }).code, row.caseId).toBe(row.expectedCode);
    if (row.expectedCode === "REVISION_CONFLICT") {
      const expectedCurrentRevision = (row.given as FixtureGiven).storeFault === "publish-revision-conflict"
        ? sourceRef.revision + 1
        : sourceRef.revision;
      expect((observed as { currentRevision?: unknown }).currentRevision, row.caseId).toBe(expectedCurrentRevision);
    }
  } else {
    const expectedRef = Object.freeze({ kind: "result-resource", id: sourceRef.id, revision: Number(row.expectedNewRevision) });
    expect((observed as { ref?: unknown }).ref, row.caseId).toEqual(expectedRef);
    expect((observed as { retentionRevision?: unknown }).retentionRevision, row.caseId).toBe(1);
    expect(Object.isFrozen(observed), row.caseId).toBe(true);
    const published = store.resources.get(`${sourceRef.id}\0${String(row.expectedNewRevision)}`)?.manifest;
    expect(published?.lineage[0], row.caseId).toEqual(sourceRef);
    expect(published?.lineage, row.caseId).toEqual([sourceRef, ...((row.additionalLineage as readonly ExactRef<"result-resource">[]).filter((ref, index, refs) =>
      ref.id !== sourceRef.id || ref.revision !== sourceRef.revision ? refs.findIndex((candidate) => candidate.id === ref.id && candidate.revision === ref.revision) === index : false))]);
  }
  const oldAfter = store.resources.get(`${sourceRef.id}\0${sourceRef.revision}`)?.manifest;
  expect(oldAfter ? canonicalJson(oldAfter) : undefined, `${row.caseId}: immutable source`).toBe(oldBeforeBytes);
  expectRegeneratePortCalls(row, calls);
  const independentState = independentRegenerateDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
}

function resourceErrorCode(input: unknown): string | undefined {
  return typeof input === "object" && input !== null && "code" in input && typeof (input as { readonly code?: unknown }).code === "string"
    ? (input as { readonly code: string }).code
    : undefined;
}

async function captureUnknown(run: () => Promise<unknown>): Promise<unknown> {
  try { return await run(); } catch (error) { return error; }
}

async function executeFixtureCommand(
  api: ResultResourceApi,
  row: FixtureCase,
  command: JsonObject,
  calls: CallCounters,
): Promise<unknown> {
  if (command.operation === "create") return api.create(buildCreateInputForDescriptor(row, command.descriptor as JsonObject, calls));
  const controller = command.signalState === "active" ? new AbortController() : undefined;
  const signal = command.signalState === "aborted" ? AbortSignal.abort() : controller?.signal;
  const stream = api.read({
    ref: command.ref as ExactRef<"result-resource">,
    ...(command.operation === "read-range" ? { range: command.range as Readonly<{ offset: number; length: number }> } : {}),
    ...(signal ? { signal } : {}),
  });
  let total = 0;
  for (;;) {
    const pending = stream.next();
    if (controller && row.schedule.includes("abort")) controller.abort();
    const step = await pending;
    if (step.done) return total;
    total += step.value.byteLength;
  }
}

async function executeRecoveryRow(row: FixtureCase): Promise<void> {
  const { api, calls, store, clockCalls } = serviceFor(row);
  const command = row.command as JsonObject;
  assertRecoveryCrashTopology(row);
  let observed: unknown;
  try {
    observed = await executeFixtureCommand(api, row, command, calls);
  } catch (error) {
    observed = error;
  }
  if (row.expectedCode) expect(resourceErrorCode(observed), row.caseId).toBe(row.expectedCode);
  else {
    expect(resourceErrorCode(observed), row.caseId).toBeUndefined();
    if (command.operation === "create") {
      const descriptor = command.descriptor as JsonObject;
      expect((observed as { readonly ref?: unknown }).ref, `${row.caseId}: recovered snapshot ref`).toEqual(exactRef("result-resource", String(descriptor.resourceId)));
      expect((observed as { readonly retentionRevision?: unknown }).retentionRevision, `${row.caseId}: recovered snapshot retentionRevision`).toBe(1);
      expect(Object.isFrozen(observed), `${row.caseId}: recovered snapshot frozen`).toBe(true);
    }
  }
  expect(store.observedInspections.at(-1), `${row.caseId}: observed inspection`).toBe(row.expectedInspection);
  const initialInspection = (row.given as FixtureGiven).writeInspections[0]?.kind;
  expect(clockCalls.value, `${row.caseId}: restart clock`).toBe(initialInspection === "staging" ? 0 : 1);
  expectPortCalls(row, calls);
  expect(calls.publish - row.expectedPortCalls.publish, `${row.caseId}: provider replay`).toBe(Number(row.expectedProviderReplay));
  expect(calls.operationWrite, `${row.caseId}: operation owner`).toBe(0);
  expect(calls.eventWrite, `${row.caseId}: event owner`).toBe(0);
  expect(calls.usageWrite, `${row.caseId}: usage owner`).toBe(0);
  expect(calls.retentionWrite, `${row.caseId}: retention owner`).toBe(0);
  const independentState = independentRecoveryDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
}

async function executeConcurrencyRow(row: FixtureCase): Promise<void> {
  const commands = row.commands as readonly JsonObject[];
  const createIdempotencyKeys = commands.flatMap((command) => command.operation === "create"
    ? [String((command.descriptor as JsonObject).idempotencyKey)]
    : []);
  const inspectParticipants = new Set(createIdempotencyKeys).size === 1 ? createIdempotencyKeys.length : 0;
  const publishParticipants = new Set(commands.flatMap((command) => {
    const descriptor = command.descriptor as JsonObject | undefined;
    return command.operation === "create" && descriptor?.signalState === "absent"
      ? [String(descriptor.idempotencyKey)]
      : [];
  })).size;
  const { api, calls, store } = serviceFor(row, { inspectParticipants, publishParticipants });
  const outcomes = await Promise.all(commands.map(async (command) => {
    try {
      return Object.freeze({ kind: "fulfilled" as const, value: await executeFixtureCommand(api, row, command, calls) });
    } catch (error) {
      return Object.freeze({ kind: "rejected" as const, error });
    }
  }));
  const codes = outcomes.flatMap((outcome) => outcome.kind === "rejected" ? [resourceErrorCode(outcome.error)] : []);
  if (row.expectedCode) expect(codes, row.caseId).toContain(row.expectedCode);
  else expect(outcomes.some((outcome) => outcome.kind === "fulfilled"), row.caseId).toBe(true);
  if (row.race === "same-key-same-input") {
    const refs = outcomes.flatMap((outcome) => outcome.kind === "fulfilled" && typeof outcome.value === "object" && outcome.value !== null && "ref" in outcome.value
      ? [canonicalJson((outcome.value as { readonly ref: unknown }).ref)]
      : []);
    expect(new Set(refs).size, `${row.caseId}: joined ref`).toBeLessThanOrEqual(1);
  }
  const createDescriptors = commands.flatMap((command) => command.operation === "create" ? [command.descriptor as JsonObject] : []);
  const resourceIds = new Set(createDescriptors.map((descriptor) => String(descriptor.resourceId)));
  const idempotencyKeys = new Set(createDescriptors.map((descriptor) => String(descriptor.idempotencyKey)));
  if (createDescriptors.length === 2 && resourceIds.size === 1 && idempotencyKeys.size === 2) {
    const resourceId = String(createDescriptors[0]!.resourceId);
    const published = store.durableState().resources.filter((item) => item.ref.id === resourceId);
    expect(published, `${row.caseId}: one visible generation`).toHaveLength(1);
    expect(published[0]?.ref.revision, `${row.caseId}: first generation only`).toBe(1);
    const activeAbortIndex = createDescriptors.findIndex((descriptor) => descriptor.signalState === "active");
    if (activeAbortIndex >= 0 && row.schedule.includes("abort")) {
      const winnerIndex = activeAbortIndex === 0 ? 1 : 0;
      expect(outcomes[winnerIndex]?.kind, `${row.caseId}: publish winner`).toBe("fulfilled");
      expect(resourceErrorCode(outcomes[activeAbortIndex]?.kind === "rejected" ? outcomes[activeAbortIndex].error : undefined), `${row.caseId}: aborted contender`).toBe("RESOURCE_CANCELLED");
    } else {
      const winnerIndex = (row.given as FixtureGiven).racePlan === "right-wins" ? 1 : 0;
      const loserIndex = winnerIndex === 0 ? 1 : 0;
      expect(row.expectedWinner, `${row.caseId}: literal winner`).toBe(winnerIndex === 0 ? "left" : "right");
      expect(outcomes[winnerIndex]?.kind, `${row.caseId}: explicit publish winner`).toBe("fulfilled");
      expect(resourceErrorCode(outcomes[loserIndex]?.kind === "rejected" ? outcomes[loserIndex].error : undefined), `${row.caseId}: CAS loser`).toBe("REVISION_CONFLICT");
    }
  }
  if (row.given && (row.given as FixtureGiven).racePlan === "publish-unknown") expect(codes, `${row.caseId}: unknown publish`).toContain("RECONCILIATION_REQUIRED");
  expect(calls.operationWrite, `${row.caseId}: operation owner`).toBe(0);
  expect(calls.eventWrite, `${row.caseId}: event owner`).toBe(0);
  expect(calls.usageWrite, `${row.caseId}: usage owner`).toBe(0);
  expect(calls.retentionWrite, `${row.caseId}: retention owner`).toBe(0);
  expectPortCalls(row, calls);
  const independentState = independentConcurrencyDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
}

type HostileCreateInput = Readonly<{
  input: Parameters<ResultResourceApi["create"]>[0];
  getterCalls: () => number;
  forbiddenText?: string;
}>;

function hostileCreateInput(row: FixtureCase, calls: CallCounters): HostileCreateInput {
  const base = buildCreateInput(row, calls);
  const raw: MutableJsonObject = {
    resourceId: base.resourceId,
    sessionRef: base.sessionRef,
    kind: base.kind,
    mediaType: base.mediaType,
    chunks: base.chunks,
    declaredBytes: base.declaredBytes,
    maxBytes: base.maxBytes,
    expectedContentDigest: base.expectedContentDigest,
    lineage: base.lineage,
    ...(base.producedByOperationRef && base.producedByAttemptRef ? {
      producedByOperationRef: base.producedByOperationRef,
      producedByAttemptRef: base.producedByAttemptRef,
    } : {}),
    retention: base.retention,
    idempotencyKey: base.idempotencyKey,
  };
  let getterCallCount = 0;
  const hostileKind = String(row.hostileKind);
  let input: object = raw;
  let forbiddenText: string | undefined;
  if (hostileKind === "missing") delete raw.resourceId;
  else if (hostileKind === "extra") raw.unexpected = true;
  else if (hostileKind === "symbol") Object.defineProperty(raw, Symbol("result-resource-fixture"), { configurable: true, enumerable: true, value: true });
  else if (hostileKind === "inherited") input = Object.create(raw);
  else if (hostileKind === "accessor") {
    const resourceId = raw.resourceId;
    delete raw.resourceId;
    Object.defineProperty(raw, "resourceId", {
      configurable: true,
      enumerable: true,
      get() {
        getterCallCount += 1;
        return resourceId;
      },
    });
  } else if (hostileKind === "class") {
    class HostileDescriptor {}
    input = Object.assign(new HostileDescriptor(), raw);
  } else if (hostileKind === "proxy") {
    const proxy = new Proxy(raw, {
      getPrototypeOf() { throw new Error("proxy descriptor"); },
      ownKeys() { throw new Error("proxy descriptor"); },
    });
    if ((row.descriptor as JsonObject).producedByAttemptRef !== undefined) raw.sessionRef = proxy;
    else input = proxy;
  } else if (hostileKind === "cycle") {
    raw.retention = raw;
  } else if (hostileKind === "undefined") {
    raw.producedByAttemptRef = undefined;
  } else if (hostileKind === "unsafe-ref") {
    raw.sessionRef = Object.freeze({ kind: "session", id: "unsafe/ref", revision: 1 });
  } else if (hostileKind === "digest") {
    raw.expectedContentDigest = `sha256:${"0".repeat(64)}`;
  } else if (hostileKind === "media-type") {
    raw.mediaType = "Application/octet-stream";
  } else if (hostileKind === "path-leak") {
    forbiddenText = "/private/result-resource/secret.bin";
    raw.mediaType = forbiddenText;
  } else if (hostileKind === "secret-leak") {
    forbiddenText = "secret-result-resource-token";
    raw.secret = forbiddenText;
  } else if (hostileKind !== "oversize") {
    throw new Error(`${row.caseId}: unsupported hostile descriptor`);
  }
  return Object.freeze({
    input: input as Parameters<ResultResourceApi["create"]>[0],
    getterCalls: () => getterCallCount,
    ...(forbiddenText ? { forbiddenText } : {}),
  });
}

async function executeSecurityRow(row: FixtureCase): Promise<void> {
  const { api, calls, store } = serviceFor(row);
  const hostile = hostileCreateInput(row, calls);
  let observed: unknown;
  try {
    observed = await api.create(hostile.input);
  } catch (error) {
    observed = error;
  }
  expect(resourceErrorCode(observed), row.caseId).toBe(row.expectedCode);
  expect(hostile.getterCalls(), `${row.caseId}: descriptor getters`).toBe(Number(row.expectedGetterCalls));
  expect(calls.operationWrite, `${row.caseId}: operation owner`).toBe(0);
  expect(calls.eventWrite, `${row.caseId}: event owner`).toBe(0);
  expect(calls.usageWrite, `${row.caseId}: usage owner`).toBe(0);
  expect(calls.retentionWrite, `${row.caseId}: retention owner`).toBe(0);
  if (row.expectedCode === "RESOURCE_INVALID") {
    for (const key of CALL_KEYS) expect(calls[key], `${row.caseId}: invalid descriptor ${key}`).toBe(0);
  }
  if (hostile.forbiddenText) {
    const errorText = observed instanceof Error ? `${observed.name}:${observed.message}` : JSON.stringify(observed);
    expect(errorText, `${row.caseId}: safe error text`).not.toContain(hostile.forbiddenText);
  }
  expectPortCalls(row, calls);
  const independentState = independentSecurityDurableState(row);
  expect(store.durableState(), `${row.caseId}: candidate durable state`).toEqual(independentState);
  expectLiteralStateDigest(row, independentState);
}

describe("ITEM-04 ResultResource fixture", () => {
  it("loads the hand-authored exact136 closed bundle", () => {
    validateBundle(fixture);
    expect({ operationWriteCalls, eventWriteCalls, usageWriteCalls, retentionWriteCalls, bodyReadsDuringBind }).toEqual({
      operationWriteCalls: 0,
      eventWriteCalls: 0,
      usageWriteCalls: 0,
      retentionWriteCalls: 0,
      bodyReadsDuringBind: 0,
    });
  });

  it("rejects nested missing, extra, and literal drift mutations", () => {
    const source = JSON.stringify(fixture);
    const missing = JSON.parse(source) as MutableJsonObject;
    delete (missing.constants as MutableJsonObject).chunkBytes;
    expect(() => validateBundle(missing)).toThrow();
    const extra = JSON.parse(source) as MutableJsonObject;
    (extra.createPublishCases as MutableJsonObject[])[0]!.unexpected = true;
    expect(() => validateBundle(extra)).toThrow();
    const drift = JSON.parse(source) as MutableJsonObject;
    (drift.bytePatterns as MutableJsonObject[])[0]!.expectedContentDigest = "sha256:" + "0".repeat(64);
    expect(() => validateBundle(drift)).toThrow();
  });

  it("starts red while the ResultResource candidate is missing", () => {
    expect(fs.existsSync(new URL("../../src/session/core/application/result-resource-service.ts", import.meta.url))).toBe(true);
  });

  it("Domain proposal rejects the same exact Attempt and same fence", () => {
    const attemptRef = exactRef("attempt", "attempt-domain", 2);
    const fence = nodeDigest("domain-fence-a");
    const source = acceptedManifest("resource-domain", Uint8Array.from([1]), 1, {
      producedByAttemptRef: attemptRef,
      attemptFenceDigest: fence,
    });
    expect(() => proposeResultResourceRegeneration(Object.freeze({
      source,
      expectedRevision: 1,
      regenerationAttemptRef: attemptRef,
      attemptFenceDigest: fence,
      additionalLineage: Object.freeze([]),
      createdAtMs: 2000,
    }))).toThrow(new TypeError("RESOURCE_INVALID"));
  });

  it("Domain proposal accepts the same exact Attempt with a different fence", () => {
    const attemptRef = exactRef("attempt", "attempt-domain", 2);
    const source = acceptedManifest("resource-domain", Uint8Array.from([1]), 1, {
      producedByAttemptRef: attemptRef,
      attemptFenceDigest: nodeDigest("domain-fence-a"),
    });
    const attemptFenceDigest = nodeDigest("domain-fence-b");
    const proposal = proposeResultResourceRegeneration(Object.freeze({
      source,
      expectedRevision: 1,
      regenerationAttemptRef: attemptRef,
      attemptFenceDigest,
      additionalLineage: Object.freeze([]),
      createdAtMs: 2000,
    }));
    const ref = exactRef("result-resource", "resource-domain", 2);
    const lineage = Object.freeze([source.ref]);
    expect(proposal).toEqual(Object.freeze({
      ref,
      expectedHeadRevision: 1,
      lineage,
      manifestFieldsDigest: nodeDigest(`prologue.resource.regeneration-fields.v1\0${canonicalJson({ ref, source: source.ref, lineage, regenerationAttemptRef: attemptRef, attemptFenceDigest, createdAtMs: 2000 })}`),
    }));
  });

  it("Domain proposal accepts a different Attempt with the same fence", () => {
    const sourceAttemptRef = exactRef("attempt", "attempt-domain-a", 2);
    const regenerationAttemptRef = exactRef("attempt", "attempt-domain-b", 2);
    const attemptFenceDigest = nodeDigest("domain-shared-fence");
    const source = acceptedManifest("resource-domain", Uint8Array.from([1]), 1, {
      producedByAttemptRef: sourceAttemptRef,
      attemptFenceDigest,
    });
    const proposal = proposeResultResourceRegeneration(Object.freeze({
      source,
      expectedRevision: 1,
      regenerationAttemptRef,
      attemptFenceDigest,
      additionalLineage: Object.freeze([]),
      createdAtMs: 2000,
    }));
    const ref = exactRef("result-resource", "resource-domain", 2);
    const lineage = Object.freeze([source.ref]);
    expect(proposal).toEqual(Object.freeze({
      ref,
      expectedHeadRevision: 1,
      lineage,
      manifestFieldsDigest: nodeDigest(`prologue.resource.regeneration-fields.v1\0${canonicalJson({ ref, source: source.ref, lineage, regenerationAttemptRef, attemptFenceDigest, createdAtMs: 2000 })}`),
    }));
  });

  it("closed-decodes paired create producer refs and required regenerate Operation before every Port", async () => {
    const createRow = ((fixture as JsonObject).createPublishCases as readonly FixtureCase[]).find((item) =>
      (item.descriptor as JsonObject).producedByAttemptRef !== undefined);
    const regenerateRow = ((fixture as JsonObject).regenerateCases as readonly FixtureCase[]).find((item) => item.caseId === "C-001");
    if (!createRow || !regenerateRow) throw new Error("fixture paired relation rows");

    const onlyAttempt = serviceFor(createRow);
    const createWithPair = buildCreateInput(createRow, onlyAttempt.calls);
    const { producedByOperationRef: _operation, ...withoutOperation } = createWithPair;
    let observed = await captureUnknown(() => onlyAttempt.api.create(withoutOperation));
    expect(resourceErrorCode(observed)).toBe("RESOURCE_INVALID");
    expect(onlyAttempt.calls).toEqual(zeroCounters());

    const onlyOperation = serviceFor(createRow);
    const secondCreateWithPair = buildCreateInput(createRow, onlyOperation.calls);
    const { producedByAttemptRef: _attempt, ...withoutAttempt } = secondCreateWithPair;
    observed = await captureUnknown(() => onlyOperation.api.create(withoutAttempt));
    expect(resourceErrorCode(observed)).toBe("RESOURCE_INVALID");
    expect(onlyOperation.calls).toEqual(zeroCounters());

    const regenerate = serviceFor(regenerateRow);
    const regenerateWithOperation = buildRegenerateInput(regenerateRow, regenerate.calls);
    const { regenerationOperationRef: _regenerationOperation, ...withoutRegenerationOperation } = regenerateWithOperation;
    observed = await captureUnknown(() => regenerate.api.regenerate(withoutRegenerationOperation as never));
    expect(resourceErrorCode(observed)).toBe("RESOURCE_INVALID");
    expect(regenerate.calls).toEqual(zeroCounters());
  });

  it("rejects a second next while the first verified read is pending and closes the underlying iterator once", async () => {
    const row = ((fixture as JsonObject).readListRangeCases as readonly FixtureCase[]).find((item) => item.caseId === "B-014");
    if (!row) throw new Error("fixture read row");
    const { api, calls, store, clockCalls } = serviceFor(row, { holdReadNext: true });
    const stream = api.read({ ref: row.ref as ExactRef<"result-resource"> });
    const first = stream.next();
    await store.waitForHeldReadNext();
    await expect(stream.next()).rejects.toMatchObject({ code: "RESOURCE_READ_CONCURRENT_NEXT" });
    store.releaseHeldReadNext();
    expect(await first).toMatchObject({ done: false });
    await stream.return();
    expect(calls).toEqual(Object.freeze({ ...zeroCounters(), sessionBind: 1, getPublished: 1, openVerifiedRead: 1, sourceIteratorReturn: 1 }));
    expect(clockCalls.value).toBe(1);
  });

  it("keeps the injected owner namespace in retained fingerprints and treats malformed Port fingerprints as reconciliation", async () => {
    const row = ((fixture as JsonObject).createPublishCases as readonly FixtureCase[]).find((item) => item.caseId === "A-007");
    if (!row) throw new Error("fixture replay row");

    const malformed = serviceFor(row, { malformedInspectionFingerprint: true });
    let malformedObserved: unknown;
    try { malformedObserved = await malformed.api.create(buildCreateInput(row, malformed.calls)); }
    catch (error) { malformedObserved = error; }
    expect(resourceErrorCode(malformedObserved)).toBe("RECONCILIATION_REQUIRED");
    expect(malformed.store.durableState()).toEqual(independentCreateDurableState(row));

    const otherOwner: OwnerScope = Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "other-owner" });
    const ownerChanged = serviceFor(row, { ownerScope: otherOwner });
    let ownerObserved: unknown;
    try { ownerObserved = await ownerChanged.api.create(buildCreateInput(row, ownerChanged.calls)); }
    catch (error) { ownerObserved = error; }
    expect(resourceErrorCode(ownerObserved)).toBe("IDEMPOTENCY_CONFLICT");
    expect(ownerChanged.store.durableState()).toEqual(independentCreateDurableState(row));
  });

  it("rejects a regenerate after command inspection when a literal successor belongs to another command", async () => {
    const regenerateRows = (fixture as JsonObject).regenerateCases as readonly FixtureCase[];
    const base = regenerateRows.find((item) => item.caseId === "C-001");
    const successorRow = regenerateRows.find((item) => item.caseId === "C-009");
    if (!base || !successorRow) throw new Error("fixture regenerate rows");
    const baseGiven = base.given as FixtureGiven;
    const successor = (successorRow.given as FixtureGiven).initialManifests[0];
    if (!successor) throw new Error("fixture successor");
    const given: FixtureGiven = Object.freeze({
      ...baseGiven,
      initialManifests: Object.freeze([...baseGiven.initialManifests, successor]),
    });
    const row = Object.freeze({ ...base, given }) as FixtureCase;
    const { api, calls, store } = serviceFor(row);
    let observed: unknown;
    try { observed = await api.regenerate(buildRegenerateInput(row, calls)); }
    catch (error) { observed = error; }
    expect(resourceErrorCode(observed)).toBe("REVISION_CONFLICT");
    expect((observed as { readonly currentRevision?: unknown }).currentRevision).toBe(2);
    expect(calls).toEqual(Object.freeze({ ...zeroCounters(), sessionBind: 1, attemptBind: 1, inspectWrite: 1, getPublished: 2 }));
    expect(store.durableState()).toEqual(freezeOracleState(oracleInitialState(given)));
  });

  it("same-command regenerate replay projects the current retention control", async () => {
    const row = ((fixture as JsonObject).regenerateCases as readonly FixtureCase[]).find((item) => item.caseId === "C-001");
    if (!row) throw new Error("fixture regenerate replay row");
    const { api, calls, store } = serviceFor(row);
    const first = await api.regenerate(buildRegenerateInput(row, calls));
    const key = `${first.ref.id}\0${first.ref.revision}`;
    const current = store.controls.get(key);
    if (!current || current.state !== "available") throw new Error("missing regenerate current control");
    store.controls.set(key, Object.freeze({
      ...current,
      retentionRevision: 2,
      retention: Object.freeze({ kind: "pinned" as const }),
      updatedAtMs: current.updatedAtMs + 1,
    }));
    const beforeReplayPublishedCalls = calls.getPublished;
    store.failGetPublished(Object.freeze({
      kind: "result-resource",
      id: first.ref.id,
      revision: first.ref.revision,
    }));
    const replay = await api.regenerate(buildRegenerateInput(row, calls));
    expect(replay).toMatchObject({
      ref: first.ref,
      retention: { kind: "pinned" },
      retentionRevision: 2,
    });
    expect(calls.getPublished - beforeReplayPublishedCalls).toBe(1);
  });

  describe("create/publish literal rows", () => {
    for (const raw of (fixture as JsonObject).createPublishCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeCreateRow(raw));
    }
  });

  describe("get/list/read/range literal rows", () => {
    for (const raw of (fixture as JsonObject).readListRangeCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeReadRow(raw));
    }
  });

  describe("regenerate literal rows", () => {
    for (const raw of (fixture as JsonObject).regenerateCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeRegenerateRow(raw));
    }
  });

  describe("recovery literal rows", () => {
    for (const raw of (fixture as JsonObject).recoveryCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeRecoveryRow(raw));
    }
  });

  describe("concurrency literal rows", () => {
    for (const raw of (fixture as JsonObject).concurrencyCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeConcurrencyRow(raw));
    }
  });

  describe("descriptor security literal rows", () => {
    for (const raw of (fixture as JsonObject).descriptorSecurityCases as readonly FixtureCase[]) {
      it(raw.caseId, async () => executeSecurityRow(raw));
    }
  });
});
