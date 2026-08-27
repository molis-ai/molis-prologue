import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  indexErrorCatalog,
  listOwnedErrorCatalogEntries,
  projectAudit,
  projectSafeEvent,
  projectUnknownEnvelope,
  validateBoundedSafePayload,
  validateErrorCatalogEntry,
  type ErrorCatalogEntryV1,
  type ObservabilityDomainVerdict,
} from "../../src/observability/core/domain/schemas.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;

type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: keyof typeof OPERATIONS | "listOwnedErrorCatalogEntries";
  readonly input: unknown;
  readonly expected: unknown;
}>;

type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-011";
  readonly rows: readonly FixtureRow[];
}>;

const TEXT_ENCODER = new TextEncoder();
const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const FIXTURE_URL = new URL("./fixtures/core-schema-v1.json", import.meta.url);
const SCHEMA_SOURCE_URL = new URL("../../src/observability/core/domain/schemas.ts", import.meta.url);
const ROW_IDS = [
  "HAPPY-SAFE-EVENT-STANDARD",
  "HAPPY-AUDIT-KEY-DESTROY",
  "HAPPY-AUDIT-HOST-HANDSHAKE",
  "HAPPY-AUDIT-CREDENTIAL-LIFECYCLE",
  "HAPPY-UNKNOWN-ENVELOPE",
  "HAPPY-SAFE-EVENT-PRIVATE",
  "NEG-EXTRA-KEY",
  "NEG-SEQUENCE-PREV-MISMATCH",
  "NEG-DENY-KEY-SECRET",
  "NEG-CUSTOM-PRIVACY",
  "NEG-DUPLICATE-CATALOG-CODE",
  "BND-SEQUENCE-DECIMAL-STRING",
  "BND-PAYLOAD-MAX-STRING",
  "NEG-PRIVATE-TOOL-ARGUMENTS",
  "REC-REPEAT-IDENTICAL",
  "CON-DETACH-FROM-MUTABLE-INPUT",
] as const;
const OPERATIONS = Object.freeze({
  projectSafeEvent,
  projectAudit,
  projectUnknownEnvelope,
  validateBoundedSafePayload,
  validateErrorCatalogEntry,
  indexErrorCatalog,
});
const STANDARD_DENY_KEYS = [
  "secret",
  "credential",
  "password",
  "authorization",
  "apiKey",
  "api_key",
  "accessToken",
  "refreshToken",
  "rawPrompt",
  "reasoning",
  "absolutePath",
  "filePath",
  "cookie",
] as const;
const PRIVATE_EXTRA_DENY_KEYS = [
  "toolArguments",
  "toolArgumentPreview",
  "providerDiagnostics",
] as const;
const OWNED_CATALOG_V1: readonly ErrorCatalogEntryV1[] = Object.freeze([
  catalogRow("OBS_EVENT_INVALID", "never", "fix_input", "none"),
  catalogRow("OBS_PAYLOAD_REDACTED", "never", "fix_input", "none"),
  catalogRow("OBS_SINK_BACKPRESSURE", "same_input", "retry_with_current_state", "none"),
  catalogRow("OBS_AUDIT_UNAVAILABLE", "after_restart", "reopen_runtime", "fail_closed"),
  catalogRow("OBS_AUDIT_CORRUPT", "never", "manual_storage_repair", "fail_closed"),
  catalogRow("OBS_EXPORT_DENIED", "never", "fix_input", "none"),
  catalogRow("OBS_FIXTURE_INCOMPATIBLE", "never", "fix_input", "none"),
  catalogRow("OBS_REPLAY_EXTERNAL_EFFECT_DENIED", "never", "fix_input", "none"),
  catalogRow("OBS_CARD_ACTION_INVALID", "never", "fix_input", "none"),
  catalogRow("OBS_EVIDENCE_INCOMPLETE", "never", "retry_with_current_state", "unresolved"),
]);
const PROJECT_OPERATIONS = new Set([
  "projectSafeEvent",
  "projectAudit",
  "projectUnknownEnvelope",
]);
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const SCHEMA_SOURCE = readFileSync(SCHEMA_SOURCE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));

function catalogRow(
  code: string,
  retry: string,
  recovery: string,
  reconcile: ErrorCatalogEntryV1["reconcile"],
): ErrorCatalogEntryV1 {
  return Object.freeze({
    schemaVersion: 1,
    code,
    ownerItem: "ITEM-24",
    retry,
    recovery,
    reconcile,
    safeMessageKind: "code-equals-message",
  });
}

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

function parseFixture(raw: unknown): FixtureRoot {
  const root = requireRecord(raw, "root");
  if (ownStringKeys(root).join(",") !== "schemaVersion,fixtureId,rows") {
    throw new Error("ORACLE_INVALID:root-keys");
  }
  if (root["schemaVersion"] !== 1 || root["fixtureId"] !== "FX-ITEM-24-011") {
    throw new Error("ORACLE_INVALID:root-identity");
  }
  const rowsValue = root["rows"];
  if (!isDenseArray(rowsValue) || rowsValue.length !== 16) {
    throw new Error("ORACLE_INVALID:rows");
  }
  const rows: FixtureRow[] = [];
  for (let index = 0; index < rowsValue.length; index += 1) {
    const row = requireRecord(rowsValue[index], `row-${String(index)}`);
    if (ownStringKeys(row).join(",") !== "id,operation,input,expected") {
      throw new Error(`ORACLE_INVALID:row-keys:${String(index)}`);
    }
    const id = row["id"];
    const operation = row["operation"];
    const expectedId = ROW_IDS[index];
    if (typeof id !== "string" || expectedId === undefined || id !== expectedId || typeof operation !== "string") {
      throw new Error(`ORACLE_INVALID:row-id:${String(index)}`);
    }
    if (operation === "listOwnedErrorCatalogEntries") {
      throw new Error("ORACLE_INVALID:listOwned-in-fixture");
    }
    if (!(operation in OPERATIONS)) {
      throw new Error(`ORACLE_INVALID:operation:${operation}`);
    }
    rows.push(Object.freeze({
      id,
      operation: operation as FixtureRow["operation"],
      input: row["input"],
      expected: row["expected"],
    }));
  }
  return Object.freeze({
    schemaVersion: 1,
    fixtureId: "FX-ITEM-24-011",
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

function invoke(operation: FixtureRow["operation"], input: unknown): ObservabilityDomainVerdict<unknown> {
  if (operation === "listOwnedErrorCatalogEntries") {
    return listOwnedErrorCatalogEntries();
  }
  return OPERATIONS[operation](input);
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

function eventPayload(input: unknown): unknown {
  if (!isRecord(input) || !isRecord(input["event"])) {
    return undefined;
  }
  return input["event"]["safePayload"];
}

function assertNoLeak(verdict: ObservabilityDomainVerdict<unknown>): void {
  const text = JSON.stringify(verdict);
  expect(text.includes("secret")).toBe(false);
  expect(text.includes("echo")).toBe(false);
  expect(text.includes("reasoning")).toBe(false);
  expect(text.includes("/Users/")).toBe(false);
  expect(text.includes("/home/")).toBe(false);
}

function rowById(id: (typeof ROW_IDS)[number]): FixtureRow {
  const row = FIXTURE.rows.find((entry) => entry.id === id);
  if (!row) {
    throw new Error(`ORACLE_INVALID:missing:${id}`);
  }
  return row;
}

describe("WO-ITEM-24-001-A core projection schema", () => {
  it("accepts the closed 16-row FX-ITEM-24-011 oracle", () => {
    const maxRow = rowById("BND-PAYLOAD-MAX-STRING");
    const inputEvent = isRecord(maxRow.input) ? maxRow.input["event"] : undefined;
    const note = isRecord(inputEvent) && isRecord(inputEvent["safePayload"])
      ? inputEvent["safePayload"]["note"]
      : undefined;
    expect(typeof note).toBe("string");
    if (typeof note !== "string") {
      throw new Error("ORACLE_INVALID:A4096");
    }
    expect(TEXT_ENCODER.encode(note).byteLength).toBe(4096);

    for (const row of FIXTURE.rows) {
      const actual = invoke(row.operation, row.input);
      expect(jsonNormalize(actual)).toBe(jsonNormalize(row.expected));
      expect(isDeepFrozen(actual)).toBe(true);
      expect(actual === row.input).toBe(false);
      if (actual.status === "ok") {
        expect(actual.value === row.input).toBe(false);
        expect(actual.value === eventPayload(row.input)).toBe(false);
        if (PROJECT_OPERATIONS.has(row.operation) && isRecord(actual.value)) {
          const source = actual.value["source"];
          expect(isRecord(source) && typeof source["sequence"] === "bigint").toBe(true);
        }
      } else {
        assertNoLeak(actual);
      }
    }
  });

  it("lists owned catalog rows in table order", () => {
    const listed = listOwnedErrorCatalogEntries();
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") {
      throw new Error("OWNED_CATALOG_FAILED");
    }
    expect(jsonNormalize(listed.value)).toBe(jsonNormalize(OWNED_CATALOG_V1));
    const codes = listed.value.map((row) => row.code);
    expect(new Set(codes).size).toBe(10);
    expect(listed.value.every((row) => row.ownerItem === "ITEM-24")).toBe(true);
    expect(isDeepFrozen(listed)).toBe(true);
  });

  it("indexes OWNED_CATALOG_V1 by the same 10 codes", () => {
    const indexed = indexErrorCatalog(OWNED_CATALOG_V1);
    expect(indexed.status).toBe("ok");
    if (indexed.status !== "ok") {
      throw new Error("INDEX_OWNED_FAILED");
    }
    const codes = Object.keys(indexed.value.byCode);
    expect(new Set(codes)).toEqual(new Set(OWNED_CATALOG_V1.map((row) => row.code)));
    expect(codes.length).toBe(10);
    expect(isDeepFrozen(indexed)).toBe(true);
  });

  it("applies standard and private deny keys independently", () => {
    for (const key of PRIVATE_EXTRA_DENY_KEYS) {
      const standard = validateBoundedSafePayload({ privacy: "standard", payload: { [key]: 1 } });
      const priv = validateBoundedSafePayload({ privacy: "private", payload: { [key]: 1 } });
      expect(standard.status).toBe("ok");
      expect(jsonNormalize(priv)).toBe(jsonNormalize({ status: "error", code: "OBS_PAYLOAD_REDACTED" }));
      if (priv.status === "error") {
        assertNoLeak(priv);
      }
    }
    for (const key of STANDARD_DENY_KEYS) {
      for (const privacy of ["standard", "private"] as const) {
        const verdict = validateBoundedSafePayload({ privacy, payload: { [key]: 1 } });
        expect(jsonNormalize(verdict)).toBe(jsonNormalize({
          status: "error",
          code: "OBS_PAYLOAD_REDACTED",
        }));
        if (verdict.status === "error") {
          assertNoLeak(verdict);
        }
      }
    }
  });

  it("repeats REC-REPEAT-IDENTICAL as byte-identical normalized verdicts", () => {
    const row = rowById("REC-REPEAT-IDENTICAL");
    const first = invoke(row.operation, row.input);
    const second = invoke(row.operation, row.input);
    const expected = jsonNormalize(row.expected);
    expect(jsonNormalize(first)).toBe(expected);
    expect(jsonNormalize(second)).toBe(expected);
    expect(jsonNormalize(first)).toBe(jsonNormalize(second));
  });

  it("detaches CON-DETACH-FROM-MUTABLE-INPUT from later mutation", () => {
    const row = rowById("CON-DETACH-FROM-MUTABLE-INPUT");
    const cloned = structuredClone(row.input);
    const actual = invoke(row.operation, cloned);
    expect(actual === cloned).toBe(false);
    if (!isRecord(cloned) || !isRecord(cloned["event"]) || !isRecord(cloned["event"]["safePayload"])) {
      throw new Error("ORACLE_INVALID:detach-input");
    }
    const payload = cloned["event"]["safePayload"];
    payload["count"] = 2;
    cloned["event"]["eventId"] = "mutated";
    expect(jsonNormalize(actual)).toBe(jsonNormalize(row.expected));
    if (actual.status === "ok") {
      expect(actual.value === cloned).toBe(false);
      expect(actual.value === payload).toBe(false);
      if (isRecord(actual.value)) {
        expect(actual.value["payload"] === payload).toBe(false);
      }
    }
  });

  it("keeps schemas.ts free of session imports and extra identity fields", () => {
    expect(SCHEMA_SOURCE.includes("/session/")).toBe(false);
    expect(/(?:^|[^A-Za-z0-9_])sourceEventRef(?:[^A-Za-z0-9_]|$)/m.test(SCHEMA_SOURCE)).toBe(false);
  });
});
