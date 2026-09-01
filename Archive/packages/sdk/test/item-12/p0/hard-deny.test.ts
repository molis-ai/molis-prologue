import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  getCurrentHardDenyCorpus,
  queryHardDenyCorpus,
  type HardDenyCatalogHitV1,
  type HardDenyCorpusEntryV1,
  type HardDenyCorpusSnapshotV1,
  type HardDenyDomainV1,
  type HardDenyNetworkClassificationV1,
  type HardDenyPathClassificationV1,
  type HardDenyProcessClassificationV1,
  type HardDenySemanticGuaranteeByClassificationV1,
  type HardDenySourceError,
  type HardDenySourceErrorReason,
} from "../../../src/policy/core/domain/hard-deny.js";

type FixtureJson =
  | null
  | boolean
  | number
  | string
  | readonly FixtureJson[]
  | Readonly<{ readonly [key: string]: FixtureJson }>;

type ErrorExpected = Readonly<{
  outcome: "error";
  name: "HardDenySourceError";
  code: "HARD_DENY_INPUT_INVALID" | "HARD_DENY_VERSION_UNAVAILABLE";
  category: "validation" | "unavailable";
  retryable: false;
  recovery: "none" | "upgrade_runtime";
  reasonCode: HardDenySourceErrorReason;
  message: string;
}>;

type RowExpected =
  | Readonly<{ outcome: "current" }>
  | Readonly<{ outcome: "hit"; value: FixtureJson }>
  | Readonly<{ outcome: "null" }>
  | ErrorExpected;

type InputSpec = Readonly<{ readonly [key: string]: FixtureJson }>;

type FixtureRow = Readonly<{
  category: "current" | "query";
  input: InputSpec;
  expected: RowExpected;
}>;

type FixtureInvariant = Readonly<{
  kind: string;
  classifications?: readonly string[];
}>;

type IndependentEntry = Readonly<{
  schemaVersion: 1;
  entryId: string;
  domain: HardDenyDomainV1;
  classification: string;
  semanticGuarantee: string;
}>;

type IndependentCorpus = Readonly<{
  schemaVersion: 1;
  corpusVersion: "hard-deny-corpus-v1";
  entries: readonly IndependentEntry[];
}>;

type IndependentSnapshot = Readonly<{
  schemaVersion: 1;
  sourceVersion: "hard-deny-corpus-v1";
  sourceRef: null;
  contentDigest: `sha256:${string}`;
  value: IndependentCorpus;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-004";
  sourceVersion: "hard-deny-corpus-v1";
  expectedCurrent: IndependentSnapshot;
  rows: readonly FixtureRow[];
  invariants: readonly FixtureInvariant[];
}>;

type ConstructedInput = Readonly<{
  value: unknown;
  getterCalls: () => number;
  canary: string | undefined;
}>;

const FIXTURE_URL = new URL("../../fixtures/item-12/hard-deny.v1.json", import.meta.url);
const SOURCE_URL = new URL("../../../src/policy/core/domain/hard-deny.ts", import.meta.url);
const TEXT_ENCODER = new TextEncoder();
const CORPUS_PREFIX = "prologue-hard-deny-corpus-v1\0";
const CURRENT_SOURCE_VERSION = "hard-deny-corpus-v1";
const TRAP_CANARY = "RAW_TRAP_EXCEPTION_TOKEN_ITEM12";
const HIT_KEYS = ["schemaVersion", "sourceVersion", "contentDigest", "entry"] as const;
const ENTRY_KEYS = ["schemaVersion", "entryId", "domain", "classification", "semanticGuarantee"] as const;
const SNAPSHOT_KEYS = ["schemaVersion", "sourceVersion", "sourceRef", "contentDigest", "value"] as const;
const VALUE_KEYS = ["schemaVersion", "corpusVersion", "entries"] as const;
const ERROR_KEYS = ["code", "category", "retryable", "recovery", "reasonCode"] as const;
const FORBIDDEN_HIT_KEYS = ["decision", "authorized", "hostVerified", "allow", "deny"] as const;
const DOMAIN_RANK: Readonly<Record<HardDenyDomainV1, number>> = Object.freeze({
  process: 0,
  path: 1,
  network: 2,
});

type ProcessFilesystem = Extract<HardDenyCorpusEntryV1, {
  domain: "process";
  classification: "filesystem-format";
}>;
type _ProcessFilesystemId = ProcessFilesystem["entryId"] extends "hard-deny.process.filesystem-format" ? true : never;
const _processFilesystemId: _ProcessFilesystemId = true;
type WrongDomainClass = Extract<HardDenyCorpusEntryV1, {
  domain: "path";
  classification: "filesystem-format";
}>;
type _WrongDomainEmpty = [WrongDomainClass] extends [never] ? true : never;
const _wrongDomainEmpty: _WrongDomainEmpty = true;
void _processFilesystemId;
void _wrongDomainEmpty;

function fixtureFailure(label: string): never {
  throw new Error(`invalid hard-deny fixture: ${label}`);
}

function ownRecord(input: unknown, label: string): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fixtureFailure(label);
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fixtureFailure(label);
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return fixtureFailure(label);
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return fixtureFailure(label);
      }
    }
  } catch {
    return fixtureFailure(label);
  }
  return input as Readonly<Record<string, unknown>>;
}

function ownExact(
  input: unknown,
  keys: readonly string[],
  label: string,
): Readonly<Record<string, unknown>> {
  const record = ownRecord(input, label);
  const actual = Reflect.ownKeys(record);
  if (actual.length !== keys.length || actual.some((key) => typeof key !== "string" || !keys.includes(key))) {
    return fixtureFailure(label);
  }
  return record;
}

function denseArray(input: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
    return fixtureFailure(label);
  }
  const values: unknown[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return fixtureFailure(`${label}[${String(index)}]`);
    }
    values.push(descriptor.value);
  }
  return Object.freeze(values);
}

function isFixtureJson(input: unknown): input is FixtureJson {
  if (input === null || typeof input === "boolean" || typeof input === "string") return true;
  if (typeof input === "number") return Number.isFinite(input);
  if (Array.isArray(input)) return input.every(isFixtureJson);
  if (typeof input !== "object") return false;
  try {
    return Object.values(ownRecord(input, "json")).every(isFixtureJson);
  } catch {
    return false;
  }
}

function asDomain(value: unknown): HardDenyDomainV1 {
  if (value === "process" || value === "path" || value === "network") return value;
  return fixtureFailure("domain");
}

function parseEntry(input: unknown, label: string): IndependentEntry {
  const record = ownExact(input, ENTRY_KEYS, label);
  if (record.schemaVersion !== 1) return fixtureFailure(label);
  const domain = asDomain(record.domain);
  const classification = record.classification;
  const entryId = record.entryId;
  const semanticGuarantee = record.semanticGuarantee;
  if (typeof classification !== "string" || typeof entryId !== "string" || typeof semanticGuarantee !== "string") {
    return fixtureFailure(label);
  }
  if (entryId !== `hard-deny.${domain}.${classification}`) return fixtureFailure(`${label} id`);
  return Object.freeze({
    schemaVersion: 1 as const,
    entryId,
    domain,
    classification,
    semanticGuarantee,
  });
}

function parseErrorExpected(record: Readonly<Record<string, unknown>>, label: string): ErrorExpected {
  ownExact(record, ["outcome", "name", "code", "category", "retryable", "recovery", "reasonCode", "message"], label);
  if (
    record.outcome !== "error"
    || record.name !== "HardDenySourceError"
    || record.retryable !== false
    || typeof record.message !== "string"
    || record.message !== record.code
  ) {
    return fixtureFailure(label);
  }
  if (record.reasonCode === "invalid_shape" || record.reasonCode === "invalid_value") {
    if (record.code !== "HARD_DENY_INPUT_INVALID" || record.category !== "validation" || record.recovery !== "none") {
      return fixtureFailure(label);
    }
    return Object.freeze({
      outcome: "error" as const,
      name: "HardDenySourceError" as const,
      code: "HARD_DENY_INPUT_INVALID" as const,
      category: "validation" as const,
      retryable: false as const,
      recovery: "none" as const,
      reasonCode: record.reasonCode,
      message: record.code,
    });
  }
  if (
    record.reasonCode !== "version_unavailable"
    || record.code !== "HARD_DENY_VERSION_UNAVAILABLE"
    || record.category !== "unavailable"
    || record.recovery !== "upgrade_runtime"
  ) {
    return fixtureFailure(label);
  }
  return Object.freeze({
    outcome: "error" as const,
    name: "HardDenySourceError" as const,
    code: "HARD_DENY_VERSION_UNAVAILABLE" as const,
    category: "unavailable" as const,
    retryable: false as const,
    recovery: "upgrade_runtime" as const,
    reasonCode: "version_unavailable" as const,
    message: record.code,
  });
}

function parseExpected(input: unknown, label: string): RowExpected {
  const record = ownRecord(input, label);
  if (record.outcome === "current") return Object.freeze({ outcome: "current" as const });
  if (record.outcome === "null") return Object.freeze({ outcome: "null" as const });
  if (record.outcome === "hit") {
    if (!isFixtureJson(record.value)) return fixtureFailure(label);
    return Object.freeze({ outcome: "hit" as const, value: record.value });
  }
  if (record.outcome === "error") return parseErrorExpected(record, label);
  return fixtureFailure(label);
}

function parseRow(input: unknown, label: string): FixtureRow {
  const record = ownExact(input, ["category", "input", "expected"], label);
  if (record.category !== "current" && record.category !== "query") return fixtureFailure(label);
  const spec = ownRecord(record.input, `${label}.input`);
  if (!isFixtureJson(spec as FixtureJson)) return fixtureFailure(`${label}.input`);
  return Object.freeze({
    category: record.category,
    input: spec as InputSpec,
    expected: parseExpected(record.expected, `${label}.expected`),
  });
}

function parseInvariant(input: unknown, label: string): FixtureInvariant {
  const record = ownRecord(input, label);
  if (typeof record.kind !== "string") return fixtureFailure(label);
  const classifications = record.classifications;
  if (classifications === undefined) {
    return Object.freeze({ kind: record.kind });
  }
  const parsed = denseArray(classifications, `${label}.classifications`);
  if (!parsed.every((item) => typeof item === "string")) return fixtureFailure(label);
  return Object.freeze({
    kind: record.kind,
    classifications: Object.freeze(parsed as string[]),
  });
}

function independentEntryJson(entry: IndependentEntry): string {
  return `{"schemaVersion":1,"entryId":${JSON.stringify(entry.entryId)},"domain":${JSON.stringify(entry.domain)},"classification":${JSON.stringify(entry.classification)},"semanticGuarantee":${JSON.stringify(entry.semanticGuarantee)}}`;
}

function independentSort(entries: readonly IndependentEntry[]): readonly IndependentEntry[] {
  return [...entries].sort((left, right) => {
    const rankDelta = DOMAIN_RANK[left.domain] - DOMAIN_RANK[right.domain];
    if (rankDelta !== 0) return rankDelta;
    if (left.entryId < right.entryId) return -1;
    if (left.entryId > right.entryId) return 1;
    return 0;
  });
}

function independentCorpusBytes(value: IndependentCorpus): Uint8Array {
  const entries = independentSort(value.entries).map((entry) => independentEntryJson(entry)).join(",");
  return TEXT_ENCODER.encode(
    `${CORPUS_PREFIX}{"schemaVersion":1,"corpusVersion":${JSON.stringify(value.corpusVersion)},"entries":[${entries}]}`,
  );
}

function independentDigest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function parseFixture(raw: unknown): Fixture {
  const root = ownExact(raw, [
    "schemaVersion",
    "fixtureId",
    "sourceVersion",
    "expectedCurrent",
    "rows",
    "invariants",
  ], "root");
  if (
    root.schemaVersion !== 1
    || root.fixtureId !== "FX-ITEM-12-004"
    || root.sourceVersion !== CURRENT_SOURCE_VERSION
  ) {
    return fixtureFailure("header");
  }
  const current = ownExact(root.expectedCurrent, SNAPSHOT_KEYS, "expectedCurrent");
  const value = ownExact(current.value, VALUE_KEYS, "expectedCurrent.value");
  if (
    current.schemaVersion !== 1
    || current.sourceVersion !== CURRENT_SOURCE_VERSION
    || current.sourceRef !== null
    || typeof current.contentDigest !== "string"
    || !/^sha256:[0-9a-f]{64}$/.test(current.contentDigest)
    || value.schemaVersion !== 1
    || value.corpusVersion !== CURRENT_SOURCE_VERSION
  ) {
    return fixtureFailure("expectedCurrent");
  }
  const entries = Object.freeze(
    denseArray(value.entries, "entries").map((entry, index) => parseEntry(entry, `entries[${String(index)}]`)),
  );
  const corpus = Object.freeze({
    schemaVersion: 1 as const,
    corpusVersion: CURRENT_SOURCE_VERSION,
    entries,
  });
  const digest = independentDigest(independentCorpusBytes(corpus));
  if (digest !== current.contentDigest) return fixtureFailure("hard-coded digest");
  const expectedCurrent = Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion: CURRENT_SOURCE_VERSION,
    sourceRef: null,
    contentDigest: current.contentDigest as `sha256:${string}`,
    value: corpus,
  });
  const rows = Object.freeze(
    denseArray(root.rows, "rows").map((row, index) => parseRow(row, `rows[${String(index)}]`)),
  );
  const invariants = Object.freeze(
    denseArray(root.invariants, "invariants").map((row, index) => parseInvariant(row, `invariants[${String(index)}]`)),
  );
  if (rows.length === 0 || invariants.length === 0 || entries.length === 0) {
    return fixtureFailure("empty oracle");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    fixtureId: "FX-ITEM-12-004" as const,
    sourceVersion: CURRENT_SOURCE_VERSION,
    expectedCurrent,
    rows,
    invariants,
  });
}

const FIXTURE = parseFixture(JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as unknown);

function assertDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) assertDeepFrozen(descriptor.value);
  }
}

function assertExactKeys(value: object, keys: readonly string[]): void {
  expect(Reflect.ownKeys(value)).toEqual([...keys]);
}

function assertNoForbidden(value: object, forbidden: readonly string[]): void {
  const keys = new Set(Reflect.ownKeys(value).filter((key): key is string => typeof key === "string"));
  for (const key of forbidden) expect(keys.has(key)).toBe(false);
}

function assertCoherentEntry(entry: IndependentEntry): void {
  expect(entry.schemaVersion).toBe(1);
  expect(entry.entryId).toBe(`hard-deny.${entry.domain}.${entry.classification}`);
  const expected = FIXTURE.expectedCurrent.value.entries.find((item) => (
    item.domain === entry.domain && item.classification === entry.classification
  ));
  expect(expected).toBeDefined();
  expect(entry.semanticGuarantee).toBe(expected?.semanticGuarantee);
}

function visibleErrorText(error: HardDenySourceError): string {
  return [
    error.name,
    error.message,
    String(error),
    JSON.stringify(error),
    String(error.stack ?? ""),
    Object.keys(error).join(","),
    ...ERROR_KEYS.map((key) => String(error[key])),
  ].join("\n");
}

function assertClosedError(error: HardDenySourceError, expected: ErrorExpected, canary?: string): void {
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("HardDenySourceError");
  expect(error.message).toBe(expected.code);
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe(expected.category);
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe(expected.recovery);
  expect(error.reasonCode).toBe(expected.reasonCode);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  expect(Object.keys(error)).toEqual([...ERROR_KEYS]);
  expect(Object.isFrozen(error)).toBe(true);
  const serialized = visibleErrorText(error);
  expect(serialized).not.toContain(TRAP_CANARY);
  expect(serialized).not.toContain("TypeError");
  expect(serialized).not.toContain("IsArray");
  expect(serialized).not.toMatch(/(?:^|[\s('"`])\/(?:Users|home|private|tmp|var)\//);
  expect(serialized).not.toMatch(/[A-Za-z]:\\/);
  expect(serialized).not.toContain("hard-deny.ts");
  if (canary !== undefined) expect(serialized).not.toContain(canary);
}

function expectQueryError(action: () => unknown, expected: ErrorExpected, canary?: string): HardDenySourceError {
  let caught: unknown;
  try {
    action();
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const error = caught as HardDenySourceError;
  assertClosedError(error, expected, canary);
  return error;
}

function copyBase(base: unknown): Record<string, unknown> {
  const record = ownRecord(base, "construction.base");
  const output: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(record)) {
    if (typeof key === "string") output[key] = record[key];
  }
  return output;
}

function constructInput(spec: InputSpec): ConstructedInput {
  const construction = spec.construction;
  let getterCalls = 0;
  if (construction === "none") {
    return Object.freeze({ value: undefined, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "null") {
    return Object.freeze({ value: null, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "undefined") {
    return Object.freeze({ value: undefined, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "array") {
    return Object.freeze({ value: [], getterCalls: () => 0, canary: undefined });
  }
  if (construction === "primitive") {
    return Object.freeze({ value: spec.value, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "record") {
    return Object.freeze({ value: spec.value, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "symbol-key") {
    const value = copyBase(spec.base);
    Object.defineProperty(value, Symbol("extra"), {
      enumerable: true,
      value: true,
      writable: true,
      configurable: true,
    });
    return Object.freeze({ value, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "inherited") {
    return Object.freeze({
      value: Object.create(copyBase(spec.base)),
      getterCalls: () => 0,
      canary: undefined,
    });
  }
  if (construction === "null-prototype") {
    const value = Object.assign(Object.create(null), copyBase(spec.base));
    return Object.freeze({ value, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "class-instance") {
    class QueryShape {
      constructor(fields: Record<string, unknown>) {
        Object.assign(this, fields);
      }
    }
    return Object.freeze({
      value: new QueryShape(copyBase(spec.base)),
      getterCalls: () => 0,
      canary: undefined,
    });
  }
  if (construction === "accessor") {
    const value = copyBase(spec.base);
    const getterKey = spec.getterKey;
    if (typeof getterKey !== "string") return fixtureFailure("getterKey");
    const current = value[getterKey];
    Object.defineProperty(value, getterKey, {
      configurable: true,
      enumerable: true,
      get(): unknown {
        getterCalls += 1;
        return current;
      },
    });
    return Object.freeze({ value, getterCalls: () => getterCalls, canary: undefined });
  }
  if (construction === "non-enumerable") {
    const value = copyBase(spec.base);
    const key = spec.key;
    if (typeof key !== "string") return fixtureFailure("non-enumerable key");
    Object.defineProperty(value, key, {
      configurable: true,
      enumerable: false,
      value: value[key],
      writable: true,
    });
    return Object.freeze({ value, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "throwing-proxy") {
    const trap = spec.trap;
    const explode = (): never => {
      throw new Error(TRAP_CANARY);
    };
    let value: unknown;
    if (trap === "ownKeys") {
      value = new Proxy({}, {
        ownKeys: explode,
        getOwnPropertyDescriptor: explode,
      });
    } else if (trap === "getOwnPropertyDescriptor") {
      value = new Proxy(copyBase({
        schemaVersion: 1,
        sourceVersion: CURRENT_SOURCE_VERSION,
        domain: "process",
        classification: "filesystem-format",
      }), { getOwnPropertyDescriptor: explode });
    } else if (trap === "getPrototypeOf") {
      value = new Proxy({}, { getPrototypeOf: explode });
    } else {
      return fixtureFailure("trap");
    }
    return Object.freeze({ value, getterCalls: () => 0, canary: TRAP_CANARY });
  }
  if (construction === "revoked-object-proxy") {
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    return Object.freeze({ value: revocable.proxy, getterCalls: () => 0, canary: undefined });
  }
  if (construction === "revoked-array-proxy") {
    const revocable = Proxy.revocable([], {});
    revocable.revoke();
    return Object.freeze({ value: revocable.proxy, getterCalls: () => 0, canary: undefined });
  }
  return fixtureFailure("construction");
}

function executeRow(row: FixtureRow): void {
  if (row.category === "current") {
    const snapshot = getCurrentHardDenyCorpus();
    expect(snapshot).toEqual(FIXTURE.expectedCurrent);
    assertExactKeys(snapshot, SNAPSHOT_KEYS);
    assertExactKeys(snapshot.value, VALUE_KEYS);
    assertDeepFrozen(snapshot);
    expect(snapshot.sourceRef).toBeNull();
    expect(snapshot.contentDigest).toBe(FIXTURE.expectedCurrent.contentDigest);
    return;
  }
  const constructed = constructInput(row.input);
  if (row.expected.outcome === "hit") {
    const hit = queryHardDenyCorpus(constructed.value);
    expect(hit).toEqual(row.expected.value);
    expect(hit).not.toBeNull();
    const catalogHit = hit as HardDenyCatalogHitV1;
    assertExactKeys(catalogHit, HIT_KEYS);
    assertExactKeys(catalogHit.entry, ENTRY_KEYS);
    assertNoForbidden(catalogHit, FORBIDDEN_HIT_KEYS);
    assertNoForbidden(catalogHit.entry, FORBIDDEN_HIT_KEYS);
    assertCoherentEntry(catalogHit.entry);
    assertDeepFrozen(catalogHit);
    return;
  }
  if (row.expected.outcome === "null") {
    expect(queryHardDenyCorpus(constructed.value)).toBeNull();
    return;
  }
  if (row.expected.outcome !== "error") return fixtureFailure("row expected");
  expectQueryError(() => queryHardDenyCorpus(constructed.value), row.expected, constructed.canary);
  expect(constructed.getterCalls()).toBe(0);
}

function queryRecord(domain: HardDenyDomainV1, classification: string): unknown {
  return Object.freeze({
    schemaVersion: 1,
    sourceVersion: CURRENT_SOURCE_VERSION,
    domain,
    classification,
  });
}

function executeInvariant(invariant: FixtureInvariant): void {
  if (invariant.kind === "digest-binds-semantics") {
    const bytes = independentCorpusBytes(FIXTURE.expectedCurrent.value);
    expect(independentDigest(bytes)).toBe(FIXTURE.expectedCurrent.contentDigest);
    expect(getCurrentHardDenyCorpus().contentDigest).toBe(FIXTURE.expectedCurrent.contentDigest);
    return;
  }
  if (invariant.kind === "delete-entry-changes-identity") {
    const reduced: IndependentCorpus = Object.freeze({
      schemaVersion: 1 as const,
      corpusVersion: CURRENT_SOURCE_VERSION,
      entries: Object.freeze(FIXTURE.expectedCurrent.value.entries.slice(1)),
    });
    expect(independentDigest(independentCorpusBytes(reduced))).not.toBe(FIXTURE.expectedCurrent.contentDigest);
    expect(getCurrentHardDenyCorpus().value.entries).toEqual(FIXTURE.expectedCurrent.value.entries);
    return;
  }
  if (invariant.kind === "rewrite-guarantee-changes-identity") {
    const first = FIXTURE.expectedCurrent.value.entries[0];
    if (first === undefined) return fixtureFailure("rewrite first entry");
    const rewritten: IndependentCorpus = Object.freeze({
      schemaVersion: 1 as const,
      corpusVersion: CURRENT_SOURCE_VERSION,
      entries: Object.freeze([
        Object.freeze({
          ...first,
          semanticGuarantee: `${first.semanticGuarantee} mutated`,
        }),
        ...FIXTURE.expectedCurrent.value.entries.slice(1),
      ]),
    });
    expect(independentDigest(independentCorpusBytes(rewritten))).not.toBe(FIXTURE.expectedCurrent.contentDigest);
    expect(getCurrentHardDenyCorpus().value.entries[0]?.semanticGuarantee).toBe(first.semanticGuarantee);
    return;
  }
  if (invariant.kind === "catalog-membership-not-decision") {
    const hit = queryHardDenyCorpus(queryRecord("path", "sensitive-root"));
    const networkHit = queryHardDenyCorpus(queryRecord("network", "dns-empty-mixed-or-rebound"));
    expect(hit).not.toBeNull();
    expect(networkHit).not.toBeNull();
    for (const catalogHit of [hit, networkHit]) {
      if (catalogHit === null) return fixtureFailure("expected hit");
      assertNoForbidden(catalogHit, FORBIDDEN_HIT_KEYS);
      expect(JSON.stringify(catalogHit)).not.toContain("\"decision\"");
      expect(JSON.stringify(catalogHit)).not.toContain("hostVerified");
    }
    return;
  }
  if (invariant.kind === "query-null-is-not-allow") {
    const missing = queryHardDenyCorpus(queryRecord("process", "inline-code"));
    expect(missing).toBeNull();
    expect(missing === null).toBe(true);
    expect(missing).not.toEqual({ decision: "allow" });
    return;
  }
  if (invariant.kind === "posture-cannot-reduce") {
    expectQueryError(
      () => queryHardDenyCorpus({
        schemaVersion: 1,
        sourceVersion: CURRENT_SOURCE_VERSION,
        domain: "process",
        classification: "filesystem-format",
        posture: "dangerous",
      }),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_shape",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expect(getCurrentHardDenyCorpus()).toEqual(FIXTURE.expectedCurrent);
    expect(queryHardDenyCorpus(queryRecord("process", "filesystem-format"))).toEqual({
      schemaVersion: 1,
      sourceVersion: CURRENT_SOURCE_VERSION,
      contentDigest: FIXTURE.expectedCurrent.contentDigest,
      entry: FIXTURE.expectedCurrent.value.entries[0],
    });
    return;
  }
  if (invariant.kind === "no-dynamic-latest") {
    expectQueryError(
      () => queryHardDenyCorpus({
        schemaVersion: 1,
        sourceVersion: "latest",
        domain: "process",
        classification: "filesystem-format",
      }),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_value",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expect(getCurrentHardDenyCorpus().sourceVersion).toBe(CURRENT_SOURCE_VERSION);
    return;
  }
  if (invariant.kind === "pair-coherence") {
    for (const entry of getCurrentHardDenyCorpus().value.entries) {
      assertCoherentEntry(entry);
      const hit = queryHardDenyCorpus(queryRecord(entry.domain, entry.classification));
      expect(hit?.entry).toEqual(entry);
      expect(hit?.entry.entryId).toBe(`hard-deny.${entry.domain}.${entry.classification}`);
    }
    expect(queryHardDenyCorpus(queryRecord("path", "filesystem-format"))).toBeNull();
    return;
  }
  if (invariant.kind === "fresh-frozen-concurrent") {
    const first = getCurrentHardDenyCorpus();
    const second = getCurrentHardDenyCorpus();
    expect(first).toEqual(FIXTURE.expectedCurrent);
    expect(second).toEqual(first);
    expect(first).not.toBe(second);
    expect(first.value.entries).not.toBe(second.value.entries);
    assertDeepFrozen(first);
    assertDeepFrozen(second);
    return;
  }
  if (invariant.kind === "mutation-isolated") {
    const snapshot = getCurrentHardDenyCorpus();
    expect(() => {
      (snapshot as { sourceVersion: string }).sourceVersion = "hard-deny-corpus-v2";
    }).toThrow();
    expect(() => {
      (snapshot.value.entries as IndependentEntry[]).splice(0, 1);
    }).toThrow();
    expect(getCurrentHardDenyCorpus()).toEqual(FIXTURE.expectedCurrent);
    return;
  }
  if (invariant.kind === "rerun-after-failure") {
    expectQueryError(
      () => queryHardDenyCorpus({ extra: true }),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_shape",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expect(getCurrentHardDenyCorpus()).toEqual(FIXTURE.expectedCurrent);
    expect(queryHardDenyCorpus(queryRecord("path", "absolute-or-noncanonical"))?.entry.classification).toBe(
      "absolute-or-noncanonical",
    );
    return;
  }
  if (invariant.kind === "false-positive-process-floor") {
    const classifications = invariant.classifications ?? [];
    for (const classification of classifications) {
      expect(queryHardDenyCorpus(queryRecord("process", classification))).toBeNull();
      expect(
        FIXTURE.expectedCurrent.value.entries.some((entry) => entry.classification === classification),
      ).toBe(false);
    }
    return;
  }
  fixtureFailure(`unhandled invariant ${invariant.kind}`);
}

describe("FX-ITEM-12-004 hard-deny-corpus-v1", () => {
  it("binds the hand-authored digest with an independent serializer and Node crypto", () => {
    const bytes = independentCorpusBytes(FIXTURE.expectedCurrent.value);
    expect(independentDigest(bytes)).toBe("sha256:bc0a81eb720a6c5ca2d4e147b367c4827b649645edff7e0691543869a3079602");
    expect(independentDigest(bytes)).toBe(FIXTURE.expectedCurrent.contentDigest);
    expect(getCurrentHardDenyCorpus().contentDigest).toBe(FIXTURE.expectedCurrent.contentDigest);
    expect(getCurrentHardDenyCorpus().value.entries.map((entry) => entry.classification)).toEqual(
      independentSort(FIXTURE.expectedCurrent.value.entries).map((entry) => entry.classification),
    );
  });

  it("consumes every literal fixture row against production current/query", () => {
    for (const row of FIXTURE.rows) executeRow(row);
  });

  it("executes every fixture invariant against production membership, not a candidate fake", () => {
    for (const invariant of FIXTURE.invariants) executeInvariant(invariant);
  });

  it("returns a fresh detached frozen snapshot on repeated and concurrent current lookups", async () => {
    const first = getCurrentHardDenyCorpus();
    const second = getCurrentHardDenyCorpus();
    expect(first).toEqual(FIXTURE.expectedCurrent);
    expect(second).toEqual(first);
    expect(first).not.toBe(second);
    expect(first.value).not.toBe(second.value);
    expect(first.value.entries).not.toBe(second.value.entries);
    expect(first.value.entries[0]).not.toBe(second.value.entries[0]);
    assertDeepFrozen(first);
    assertDeepFrozen(second);
    const concurrent = await Promise.all(
      Array.from({ length: 16 }, async () => getCurrentHardDenyCorpus()),
    );
    for (const snapshot of concurrent) {
      expect(snapshot).toEqual(FIXTURE.expectedCurrent);
      expect(snapshot).not.toBe(first);
      assertDeepFrozen(snapshot);
    }
  });

  it("isolates caller mutation and reruns after a closed failure", () => {
    const snapshot = getCurrentHardDenyCorpus();
    expect(() => {
      (snapshot as { contentDigest: string }).contentDigest = "sha256:deadbeef";
    }).toThrow();
    expect(() => {
      (snapshot.value.entries as HardDenyCorpusEntryV1[]).pop();
    }).toThrow();
    const hit = queryHardDenyCorpus(queryRecord("network", "redirect-unverified-or-downgraded"));
    expect(hit).not.toBeNull();
    expect(() => {
      (hit as { contentDigest: string }).contentDigest = "sha256:deadbeef";
    }).toThrow();
    expectQueryError(
      () => queryHardDenyCorpus(null),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_shape",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expect(getCurrentHardDenyCorpus()).toEqual(FIXTURE.expectedCurrent);
    expect(queryHardDenyCorpus(queryRecord("process", "shell-eval-bypass"))).toMatchObject({
      sourceVersion: CURRENT_SOURCE_VERSION,
      entry: {
        domain: "process",
        classification: "shell-eval-bypass",
        entryId: "hard-deny.process.shell-eval-bypass",
      },
    });
  });

  it("never invokes accessors and never leaks throwing Proxy trap exceptions", () => {
    let getterCalls = 0;
    const accessor = {
      schemaVersion: 1,
      sourceVersion: CURRENT_SOURCE_VERSION,
      domain: "process",
      get classification(): string {
        getterCalls += 1;
        return "filesystem-format";
      },
    };
    expectQueryError(
      () => queryHardDenyCorpus(accessor),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_shape",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expect(getterCalls).toBe(0);

    const traps: Array<"ownKeys" | "getOwnPropertyDescriptor" | "getPrototypeOf"> = [
      "ownKeys",
      "getOwnPropertyDescriptor",
      "getPrototypeOf",
    ];
    for (const trap of traps) {
      const constructed = constructInput(Object.freeze({ construction: "throwing-proxy", trap }));
      const error = expectQueryError(
        () => queryHardDenyCorpus(constructed.value),
        {
          outcome: "error",
          name: "HardDenySourceError",
          code: "HARD_DENY_INPUT_INVALID",
          category: "validation",
          retryable: false,
          recovery: "none",
          reasonCode: "invalid_shape",
          message: "HARD_DENY_INPUT_INVALID",
        },
        TRAP_CANARY,
      );
      expect(JSON.stringify(error)).not.toContain(TRAP_CANARY);
      expect(String(error.stack ?? "")).not.toContain(TRAP_CANARY);
    }

    for (const construction of ["revoked-object-proxy", "revoked-array-proxy"] as const) {
      const constructed = constructInput(Object.freeze({ construction }));
      const error = expectQueryError(
        () => queryHardDenyCorpus(constructed.value),
        {
          outcome: "error",
          name: "HardDenySourceError",
          code: "HARD_DENY_INPUT_INVALID",
          category: "validation",
          retryable: false,
          recovery: "none",
          reasonCode: "invalid_shape",
          message: "HARD_DENY_INPUT_INVALID",
        },
      );
      expect(error.stack).toBeUndefined();
      expect("cause" in error).toBe(false);
      const visible = visibleErrorText(error);
      expect(visible).not.toContain("TypeError");
      expect(visible).not.toContain("IsArray");
      expect(visible).not.toMatch(/(?:^|[\s('"`])\/(?:Users|home|private|tmp|var)\//);
      expect(visible).not.toMatch(/[A-Za-z]:\\/);
      expect(visible).not.toContain("hard-deny.ts");
    }
  });

  it("keeps future version ahead of lookup and invalid shape/value ahead of version", () => {
    const futureKnown = {
      schemaVersion: 1,
      sourceVersion: "hard-deny-corpus-v2",
      domain: "process",
      classification: "filesystem-format",
    };
    expectQueryError(
      () => queryHardDenyCorpus(futureKnown),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_VERSION_UNAVAILABLE",
        category: "unavailable",
        retryable: false,
        recovery: "upgrade_runtime",
        reasonCode: "version_unavailable",
        message: "HARD_DENY_VERSION_UNAVAILABLE",
      },
    );
    expectQueryError(
      () => queryHardDenyCorpus({ ...futureKnown, extra: true }),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_shape",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
    expectQueryError(
      () => queryHardDenyCorpus({ ...futureKnown, schemaVersion: 2 }),
      {
        outcome: "error",
        name: "HardDenySourceError",
        code: "HARD_DENY_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        reasonCode: "invalid_value",
        message: "HARD_DENY_INPUT_INVALID",
      },
    );
  });

  it("does not treat ordinary inline code, recursive delete, or remote script execution as a process hard floor", () => {
    for (const classification of ["inline-code", "recursive-delete", "remote-script-execution"] as const) {
      expect(queryHardDenyCorpus(queryRecord("process", classification))).toBeNull();
    }
    const processClasses = getCurrentHardDenyCorpus().value.entries
      .filter((entry) => entry.domain === "process")
      .map((entry) => entry.classification);
    expect(processClasses).toEqual([
      "filesystem-format",
      "process-amplification",
      "shell-eval-bypass",
    ]);
  });

  it("exports the closed domain/class vocabulary without Host authority fields", () => {
    const snapshot: HardDenyCorpusSnapshotV1 = getCurrentHardDenyCorpus();
    const processClass: HardDenyProcessClassificationV1 = "shell-eval-bypass";
    const pathClass: HardDenyPathClassificationV1 = "outside-authorized-root";
    const networkClass: HardDenyNetworkClassificationV1 = "redirect-unverified-or-downgraded";
    const guarantee: HardDenySemanticGuaranteeByClassificationV1["shell-eval-bypass"] =
      "The Host proves that free-form shell or interpreter evaluation bypasses the executable-plus-argv no-shell boundary; ordinary inline code, a bounded ScriptTool, or ordinary interpreter argv is not sufficient.";
    expect(snapshot.value.entries.some((entry) => entry.classification === processClass)).toBe(true);
    expect(snapshot.value.entries.some((entry) => entry.classification === pathClass)).toBe(true);
    expect(snapshot.value.entries.some((entry) => entry.classification === networkClass)).toBe(true);
    expect(
      snapshot.value.entries.find((entry) => entry.classification === "shell-eval-bypass")?.semanticGuarantee,
    ).toBe(guarantee);
    expect(getCurrentHardDenyCorpus.length).toBe(0);
    expect(queryHardDenyCorpus.length).toBe(1);
  });

  it("keeps production pure and free of Host, evaluator, raw locator, and override surfaces", () => {
    const source = readFileSync(SOURCE_URL, "utf8");
    for (const forbidden of [
      "evaluatePolicy",
      "PolicyReceipt",
      "process.env",
      "node:fs",
      "node:dns",
      "Date.now",
      "Math.random",
      "fetch(",
      "Adeptify",
      "hostVerified",
      "crates/",
      "prologue-network",
      "startsWith(",
      "localeCompare",
      "always-allow",
    ]) {
      expect(source).not.toContain(forbidden);
    }
  });
});
