import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  createErrorCatalogService,
  indexCatalogSync,
  indexOwnedCatalogSync,
  listOwnedCatalogSync,
  projectErrorSync,
  type ErrorCatalogServiceV1,
} from "../../src/observability/core/application/error-catalog-service.js";
import {
  indexErrorCatalog,
  listOwnedErrorCatalogEntries,
  type ErrorCatalogEntryV1,
  type ObservabilityDomainVerdict,
} from "../../src/observability/core/domain/schemas.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
type CatalogOperation = "listOwned" | "indexOwned" | "index" | "projectError";

type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: CatalogOperation;
  readonly input: unknown;
  readonly expected: unknown;
}>;

type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-004";
  readonly rows: readonly FixtureRow[];
}>;

const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const FIXTURE_URL = new URL("./fixtures/error-catalog-v1.json", import.meta.url);
const SERVICE_URL = new URL(
  "../../src/observability/core/application/error-catalog-service.ts",
  import.meta.url,
);
const ROW_IDS = [
  "HAPPY-LIST-OWNED-10",
  "HAPPY-INDEX-OWNED",
  "NEG-DUPLICATE-CODE",
  "HAPPY-PROJECT-SAFE",
  "NEG-PROJECT-REDACTED",
  "REC-REPEAT-IDENTICAL",
] as const;
const ROW_OPERATIONS = [
  "listOwned",
  "indexOwned",
  "index",
  "projectError",
  "projectError",
  "listOwned",
] as const;
const FORBIDDEN_PATHS = ["/session/", "/host/", "/public/"] as const;
const FORBIDDEN_IDENT =
  /(?:^|[^A-Za-z0-9_])(?:sourceEventRef|SecretScanner|EvalReplay|CompletionEvidence|listErrors|ErrorCatalogQuery|ErrorCatalogPage|DiagnosticsFacade)(?:[^A-Za-z0-9_]|$)/m;
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const SERVICE_SOURCE = readFileSync(SERVICE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));
const LISTED_OWNED = listOwnedErrorCatalogEntries();
if (LISTED_OWNED.status !== "ok") {
  throw new Error("ORACLE_INVALID:owned-catalog");
}
const OWNED = LISTED_OWNED.value;

function ownStringKeys(value: object): string[] {
  const keys: string[] = [];
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string") {
      keys.push(key);
    }
  }
  return keys;
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDenseArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return false;
  }
  const keys = Reflect.ownKeys(value);
  const expected = Array.from({ length: value.length }, (_, index) => String(index)).concat("length");
  return keys.length === expected.length && keys.every((key) => expected.includes(String(key)));
}

function requireRecord(value: unknown, label: string): JsonObject {
  if (!isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`ORACLE_INVALID:${label}`);
  }
  return value;
}

function isCatalogOperation(value: unknown): value is CatalogOperation {
  return value === "listOwned"
    || value === "indexOwned"
    || value === "index"
    || value === "projectError";
}

function parseFixture(raw: unknown): FixtureRoot {
  const root = requireRecord(raw, "root");
  if (ownStringKeys(root).join(",") !== "schemaVersion,fixtureId,rows") {
    throw new Error("ORACLE_INVALID:root-keys");
  }
  if (root.schemaVersion !== 1 || root.fixtureId !== "FX-ITEM-24-004") {
    throw new Error("ORACLE_INVALID:root-identity");
  }
  const rowsValue = root.rows;
  if (!isDenseArray(rowsValue) || rowsValue.length !== ROW_IDS.length) {
    throw new Error("ORACLE_INVALID:row-count");
  }
  const rows: FixtureRow[] = [];
  for (const [index, rawRow] of rowsValue.entries()) {
    const row = requireRecord(rawRow, `row-${String(index)}`);
    if (ownStringKeys(row).join(",") !== "id,operation,input,expected") {
      throw new Error(`ORACLE_INVALID:row-keys:${String(index)}`);
    }
    const id = row.id;
    const operation = row.operation;
    const expectedId = ROW_IDS[index];
    const expectedOperation = ROW_OPERATIONS[index];
    if (
      typeof id !== "string"
      || expectedId === undefined
      || expectedOperation === undefined
      || id !== expectedId
      || !isCatalogOperation(operation)
      || operation !== expectedOperation
    ) {
      throw new Error(`ORACLE_INVALID:row-id:${String(index)}`);
    }
    if ((operation === "listOwned" || operation === "indexOwned") && row.input !== null) {
      throw new Error(`ORACLE_INVALID:null-input:${String(index)}`);
    }
    rows.push(Object.freeze({
      id,
      operation,
      input: row.input,
      expected: row.expected,
    }));
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    fixtureId: "FX-ITEM-24-004",
    rows: Object.freeze(rows),
  });
}

function normalizeSequence(raw: unknown): string {
  if (typeof raw === "bigint") {
    if (raw < 1n || raw > MAX_SEQUENCE) {
      throw new Error("jsonNormalize:sequence-range");
    }
    return raw.toString(10);
  }
  if (typeof raw === "string" && DECIMAL_SEQUENCE.test(raw)) {
    const value = BigInt(raw);
    if (value < 1n || value > MAX_SEQUENCE) {
      throw new Error("jsonNormalize:sequence-range");
    }
    return value.toString(10);
  }
  throw new Error("jsonNormalize:sequence-type");
}

function normalizeTree(value: unknown): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
      throw new Error("jsonNormalize:number");
    }
    return value;
  }
  if (typeof value === "bigint") {
    throw new Error("jsonNormalize:bigint-outside-identity");
  }
  if (isDenseArray(value)) {
    return value.map((entry) => normalizeTree(entry));
  }
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error("jsonNormalize:shape");
  }
  const names = ownStringKeys(value).sort((left, right) => (
    left < right ? -1 : left > right ? 1 : 0
  ));
  if (Reflect.ownKeys(value).length !== names.length) {
    throw new Error("jsonNormalize:symbol");
  }
  const identity = names.includes("eventId")
    && names.includes("streamRef")
    && names.includes("sequence");
  const output: JsonObject = {};
  for (const key of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new Error("jsonNormalize:accessor");
    }
    if (identity && key === "sequence") {
      output[key] = normalizeSequence(descriptor.value);
    } else if (typeof descriptor.value === "bigint") {
      throw new Error("jsonNormalize:bigint-outside-identity");
    } else {
      output[key] = normalizeTree(descriptor.value) as JsonValue;
    }
  }
  return output;
}

function jsonNormalize(value: unknown): string {
  return JSON.stringify(normalizeTree(value));
}

function invoke(
  operation: CatalogOperation,
  input: unknown,
): ObservabilityDomainVerdict<unknown> {
  if (operation === "listOwned") {
    return listOwnedCatalogSync();
  }
  if (operation === "indexOwned") {
    return indexOwnedCatalogSync();
  }
  if (operation === "index") {
    return indexCatalogSync(input);
  }
  return projectErrorSync(input);
}

function invokeService(
  service: ErrorCatalogServiceV1,
  operation: CatalogOperation,
  input: unknown,
): ObservabilityDomainVerdict<unknown> {
  if (operation === "listOwned") {
    return service.listOwned();
  }
  if (operation === "indexOwned") {
    return service.indexOwned();
  }
  if (operation === "index") {
    return service.index(input);
  }
  return service.projectError(input);
}

function isDeepFrozen(value: unknown): boolean {
  if (value === null || typeof value !== "object") {
    return true;
  }
  if (!Object.isFrozen(value)) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.every((entry) => isDeepFrozen(entry));
  }
  return ownStringKeys(value).every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return !!descriptor && !("value" in descriptor ? !isDeepFrozen(descriptor.value) : true);
  });
}

function assertNoLeak(verdict: ObservabilityDomainVerdict<unknown>): void {
  const text = JSON.stringify(verdict);
  expect(text.includes("secret")).toBe(false);
  expect(text.includes("reasoning")).toBe(false);
  expect(text.includes("/Users/")).toBe(false);
  expect(text.includes("/home/")).toBe(false);
  expect(text.includes("C:\\Users\\")).toBe(false);
  expect(text.includes("SYSTEM PROMPT:")).toBe(false);
}

function rowById(id: (typeof ROW_IDS)[number]): FixtureRow {
  const row = FIXTURE.rows.find((entry) => entry.id === id);
  if (!row) {
    throw new Error(`ORACLE_INVALID:missing:${id}`);
  }
  return row;
}

function copyOwnedRow(
  row: ErrorCatalogEntryV1,
  patch: Partial<ErrorCatalogEntryV1> = {},
): ErrorCatalogEntryV1 {
  return {
    schemaVersion: 1,
    code: patch.code ?? row.code,
    ownerItem: patch.ownerItem ?? row.ownerItem,
    retry: patch.retry ?? row.retry,
    recovery: patch.recovery ?? row.recovery,
    reconcile: patch.reconcile ?? row.reconcile,
    safeMessageKind: "code-equals-message",
  };
}

describe("WO-ITEM-24-005 owned error catalog", () => {
  it("fixture oracle matches catalog sync functions", () => {
    for (const row of FIXTURE.rows) {
      const actual = invoke(row.operation, row.input);
      expect(jsonNormalize(actual), row.id).toBe(jsonNormalize(row.expected));
      expect(isDeepFrozen(actual), `${row.id}:frozen`).toBe(true);
      expect(actual === row.input, `${row.id}:alias-input`).toBe(false);
      if (actual.status === "ok") {
        expect(actual.value === row.input, `${row.id}:alias-value`).toBe(false);
      } else {
        assertNoLeak(actual);
      }
    }
  });

  it("listOwned and indexOwned match the 001-A owned table", () => {
    const listed = listOwnedCatalogSync();
    expect(jsonNormalize(listed)).toBe(jsonNormalize(LISTED_OWNED));
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") {
      return;
    }
    expect(listed.value).toHaveLength(10);
    const codes = listed.value.map((row) => row.code);
    expect(new Set(codes).size).toBe(10);
    expect(listed.value.every((row) => row.ownerItem === "ITEM-24")).toBe(true);
    expect(jsonNormalize(listed.value)).toBe(jsonNormalize(OWNED));

    const indexed = indexOwnedCatalogSync();
    const fromOwned = indexErrorCatalog(OWNED);
    expect(jsonNormalize(indexed)).toBe(jsonNormalize(fromOwned));
    expect(indexed.status).toBe("ok");
    if (indexed.status !== "ok") {
      return;
    }
    const byCode = indexed.value.byCode;
    const indexCodes = Object.keys(byCode);
    expect(indexCodes).toHaveLength(10);
    expect(new Set(indexCodes)).toEqual(new Set(codes));
    for (const row of OWNED) {
      expect(jsonNormalize(byCode[row.code])).toBe(jsonNormalize(row));
    }
  });

  it("createErrorCatalogService methods match the sync verdicts", () => {
    const service = createErrorCatalogService();
    expect(Object.isFrozen(service)).toBe(true);
    expect(ownStringKeys(service).join(",")).toBe("listOwned,indexOwned,index,projectError");
    for (const row of FIXTURE.rows) {
      expect(jsonNormalize(invokeService(service, row.operation, row.input)), row.id)
        .toBe(jsonNormalize(invoke(row.operation, row.input)));
    }
  });

  it("denies foreign owner and non-owned codes and allows an empty index", () => {
    const first = OWNED[0];
    if (!first) {
      throw new Error("ORACLE_INVALID:owned-first");
    }
    const foreign = copyOwnedRow(first, { ownerItem: "ITEM-04" });
    const unknown = copyOwnedRow(first, { code: "OBS_NOT_IN_OWNED" });
    const denied = Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
    const foreignVerdict = indexCatalogSync([foreign]);
    const unknownVerdict = indexCatalogSync([unknown]);
    const mixedVerdict = indexCatalogSync([first, foreign]);
    expect(jsonNormalize(foreignVerdict)).toBe(jsonNormalize(denied));
    expect(jsonNormalize(unknownVerdict)).toBe(jsonNormalize(denied));
    expect(jsonNormalize(mixedVerdict)).toBe(jsonNormalize(denied));
    assertNoLeak(foreignVerdict);
    assertNoLeak(unknownVerdict);
    assertNoLeak(mixedVerdict);

    const empty = indexCatalogSync([]);
    expect(jsonNormalize(empty)).toBe(jsonNormalize({
      status: "ok",
      value: { schemaVersion: 1, byCode: {} },
    }));
    expect(isDeepFrozen(empty)).toBe(true);

    const subset = indexCatalogSync([first]);
    expect(subset.status).toBe("ok");
    if (subset.status === "ok") {
      expect(Object.keys(subset.value.byCode)).toEqual([first.code]);
      expect(jsonNormalize(subset.value.byCode[first.code])).toBe(jsonNormalize(first));
    }
  });

  it("freezes ok values and does not alias caller input", () => {
    const first = OWNED[0];
    if (!first) {
      throw new Error("ORACLE_INVALID:owned-first");
    }
    const mutableRow = {
      schemaVersion: 1 as const,
      code: first.code,
      ownerItem: first.ownerItem,
      retry: first.retry,
      recovery: first.recovery,
      reconcile: first.reconcile,
      safeMessageKind: "code-equals-message" as const,
    };
    const catalogInput = [mutableRow];
    const catalogResult = indexCatalogSync(catalogInput);
    expect(catalogResult.status).toBe("ok");
    expect(catalogResult === catalogInput).toBe(false);
    if (catalogResult.status === "ok") {
      expect(catalogResult.value.byCode[first.code] === mutableRow).toBe(false);
      mutableRow.ownerItem = "ITEM-04";
      mutableRow.code = "OBS_NOT_IN_OWNED";
      expect(jsonNormalize(catalogResult.value.byCode[first.code])).toBe(jsonNormalize(first));
    }

    const payload = { code: "OBS_EVENT_INVALID" };
    const projectInput = { privacy: "standard" as const, payload };
    const projectResult = projectErrorSync(projectInput);
    expect(projectResult.status).toBe("ok");
    if (projectResult.status === "ok") {
      expect(projectResult.value.payload === payload).toBe(false);
      payload.code = "MUTATED";
      expect(projectResult.value.payload).toEqual({ code: "OBS_EVENT_INVALID" });
    }

    const firstList = listOwnedCatalogSync();
    const secondList = listOwnedCatalogSync();
    expect(firstList === secondList).toBe(false);
    if (firstList.status === "ok" && secondList.status === "ok") {
      expect(firstList.value === secondList.value).toBe(false);
    }
  });

  it("repeats REC-REPEAT-IDENTICAL as three identical normalized verdicts", () => {
    const row = rowById("REC-REPEAT-IDENTICAL");
    const first = invoke(row.operation, row.input);
    const second = invoke(row.operation, row.input);
    const expected = jsonNormalize(row.expected);
    expect(jsonNormalize(first)).toBe(expected);
    expect(jsonNormalize(second)).toBe(expected);
    expect(jsonNormalize(first)).toBe(jsonNormalize(second));
  });

  it("keeps production source closed and error JSON free of canaries", () => {
    for (const path of FORBIDDEN_PATHS) {
      expect(SERVICE_SOURCE.includes(path), path).toBe(false);
    }
    expect(FORBIDDEN_IDENT.test(SERVICE_SOURCE)).toBe(false);
    expect(FORBIDDEN_IDENT.test(FIXTURE_SOURCE)).toBe(false);
    const fixtureCodes = [...FIXTURE_SOURCE.matchAll(/OBS_[A-Z0-9_]+/g)].map((match) => match[0]);
    const ownedCodes = new Set(OWNED.map((row) => row.code));
    expect(ownedCodes.size).toBe(10);
    for (const code of fixtureCodes) {
      expect(ownedCodes.has(code), code).toBe(true);
    }
    for (const row of FIXTURE.rows) {
      const actual = invoke(row.operation, row.input);
      if (actual.status === "error") {
        assertNoLeak(actual);
      }
    }
  });
});
