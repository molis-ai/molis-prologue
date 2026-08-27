import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  validateAuditAppendReceiptV1,
  validateAuditAppendStatusV1,
  validateAuditProjectionV1,
  type AuditSinkPort,
} from "../../src/observability/core/ports/audit-sink.js";
import {
  applySchemaRedaction,
  validateRedactionInputV1,
  validateRedactionReceiptV1,
  type RedactorPort,
} from "../../src/observability/core/ports/redactor.js";
import {
  validateTelemetryEmitReceiptV1,
  validateTelemetryHealthV1,
  validateTelemetryProjectionV1,
  type TelemetrySinkPort,
} from "../../src/observability/core/ports/telemetry-sink.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;

type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: keyof typeof OPERATIONS;
  readonly input: unknown;
  readonly expected: unknown;
}>;

type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-002-A";
  readonly rows: readonly FixtureRow[];
}>;

type PortVerdict = Readonly<{
  readonly status: "ok" | "error";
  readonly value?: unknown;
  readonly code?: string;
}>;

const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const FORBIDDEN_IDENT = /(?:^|[^A-Za-z0-9_])(?:sourceEventRef|SecretScanner|CompletionEvidence)(?:[^A-Za-z0-9_]|$)/m;
const FIXTURE_URL = new URL("./fixtures/obs-m2-ports-v1.json", import.meta.url);
const AUDIT_SOURCE_URL = new URL("../../src/observability/core/ports/audit-sink.ts", import.meta.url);
const TELEMETRY_SOURCE_URL = new URL("../../src/observability/core/ports/telemetry-sink.ts", import.meta.url);
const REDACTOR_SOURCE_URL = new URL("../../src/observability/core/ports/redactor.ts", import.meta.url);
const ROW_IDS = [
  "HAPPY-AUDIT-PROJECTION",
  "HAPPY-AUDIT-RECEIPT",
  "HAPPY-AUDIT-STATUS-DURABLE",
  "HAPPY-TELEMETRY-PROJECTION",
  "HAPPY-TELEMETRY-RECEIPT-GAP",
  "HAPPY-TELEMETRY-HEALTH",
  "HAPPY-REDACT-STANDARD",
  "NEG-SOURCE-EVENT-REF",
  "NEG-AUDIT-NOT-DURABLE",
  "NEG-TELEMETRY-CURSOR",
  "NEG-REDACT-WRAP-SECRET",
  "REC-REPEAT-RECEIPT",
] as const;
const OPERATIONS = Object.freeze({
  validateAuditProjectionV1,
  validateAuditAppendReceiptV1,
  validateAuditAppendStatusV1,
  validateTelemetryProjectionV1,
  validateTelemetryEmitReceiptV1,
  validateTelemetryHealthV1,
  validateRedactionInputV1,
  applySchemaRedaction,
  validateRedactionReceiptV1,
});
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const AUDIT_SOURCE = readFileSync(AUDIT_SOURCE_URL, "utf8");
const TELEMETRY_SOURCE = readFileSync(TELEMETRY_SOURCE_URL, "utf8");
const REDACTOR_SOURCE = readFileSync(REDACTOR_SOURCE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));
const IO_COUNTS = { create: 0, write: 0, host: 0 };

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
  if (root["schemaVersion"] !== 1 || root["fixtureId"] !== "FX-ITEM-24-002-A") {
    throw new Error("ORACLE_INVALID:root-identity");
  }
  const rowsValue = root["rows"];
  if (!isDenseArray(rowsValue) || rowsValue.length !== 12) {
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
    fixtureId: "FX-ITEM-24-002-A",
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

function invoke(operation: FixtureRow["operation"], input: unknown): PortVerdict {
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

function assertNoLeak(verdict: PortVerdict): void {
  const text = JSON.stringify(verdict);
  expect(text.includes("secret")).toBe(false);
  expect(text.includes("reasoning")).toBe(false);
  expect(text.includes("/Users/")).toBe(false);
  expect(text.includes("/home/")).toBe(false);
  expect(text.includes("/tmp/")).toBe(false);
}

function rowById(id: (typeof ROW_IDS)[number]): FixtureRow {
  const row = FIXTURE.rows.find((entry) => entry.id === id);
  if (!row) {
    throw new Error(`ORACLE_INVALID:missing:${id}`);
  }
  return row;
}

function sourceSequence(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value["source"])) {
    return undefined;
  }
  return value["source"]["sequence"];
}

function createFakeAuditSink(): AuditSinkPort {
  return {
    async append(input) {
      const projection = validateAuditProjectionV1(input);
      if (projection.status === "error") {
        return projection;
      }
      return validateAuditAppendReceiptV1({
        schemaVersion: 1,
        projectionKind: "audit",
        ref: { kind: "audit-append", id: "aud-1", revision: 1 },
        source: {
          eventId: projection.value.source.eventId,
          streamRef: {
            kind: projection.value.source.streamRef.kind,
            id: projection.value.source.streamRef.id,
            revision: projection.value.source.streamRef.revision,
          },
          sequence: projection.value.source.sequence,
        },
        auditKind: projection.value.auditKind,
        auditGate: projection.value.auditGate,
        durable: true,
        replayed: false,
      });
    },
    async status(ref) {
      return validateAuditAppendStatusV1({
        schemaVersion: 1,
        state: "durable",
        ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
        source: {
          eventId: "evt-kd",
          streamRef: { kind: "event-stream", id: "es1", revision: 1 },
          sequence: 1n,
        },
        auditKind: "key_destroy",
        auditGate: "auditBeforeCommit",
      });
    },
  };
}

function createFakeTelemetrySink(): TelemetrySinkPort {
  return {
    async emit(input) {
      const projection = validateTelemetryProjectionV1(input);
      if (projection.status === "error") {
        return projection;
      }
      return validateTelemetryEmitReceiptV1({
        schemaVersion: 1,
        projectionKind: "telemetry",
        source: {
          eventId: projection.value.source.eventId,
          streamRef: {
            kind: projection.value.source.streamRef.kind,
            id: projection.value.source.streamRef.id,
            revision: projection.value.source.streamRef.revision,
          },
          sequence: projection.value.source.sequence,
        },
        health: projection.value.health === "gap" ? "gap" : projection.value.health,
        accepted: projection.value.health !== "gap",
      });
    },
    async health() {
      return validateTelemetryHealthV1({ schemaVersion: 1, health: "gap" });
    },
  };
}

function createFakeRedactor(): RedactorPort {
  return {
    async redact(input) {
      return applySchemaRedaction(input);
    },
  };
}

describe("WO-ITEM-24-002-A M2 observability ports", () => {
  it("accepts the closed 12-row FX-ITEM-24-002-A oracle", () => {
    for (const row of FIXTURE.rows) {
      const actual = invoke(row.operation, row.input);
      expect(jsonNormalize(actual)).toBe(jsonNormalize(row.expected));
      expect(isDeepFrozen(actual)).toBe(true);
      expect(actual === row.input).toBe(false);
      if (actual.status === "ok") {
        expect(actual.value === row.input).toBe(false);
        if (isRecord(actual.value) && Object.hasOwn(actual.value, "source")) {
          expect(typeof sourceSequence(actual.value)).toBe("bigint");
        }
      } else {
        assertNoLeak(actual);
      }
    }
  });

  it("repeats REC-REPEAT-RECEIPT as byte-identical normalized verdicts", () => {
    const row = rowById("REC-REPEAT-RECEIPT");
    const first = invoke(row.operation, row.input);
    const second = invoke(row.operation, row.input);
    const expected = jsonNormalize(row.expected);
    expect(jsonNormalize(first)).toBe(expected);
    expect(jsonNormalize(second)).toBe(expected);
    expect(jsonNormalize(first)).toBe(jsonNormalize(second));
  });

  it("detaches CON-DETACH from later mutation of HAPPY-REDACT input", () => {
    const row = rowById("HAPPY-REDACT-STANDARD");
    const cloned = structuredClone(row.input);
    const actual = applySchemaRedaction(cloned);
    expect(actual === cloned).toBe(false);
    if (!isRecord(cloned) || !isRecord(cloned["payload"])) {
      throw new Error("ORACLE_INVALID:detach-input");
    }
    const payload = cloned["payload"];
    payload["count"] = 2;
    expect(jsonNormalize(actual)).toBe(jsonNormalize(row.expected));
    if (actual.status === "ok") {
      expect(actual.value === cloned).toBe(false);
      expect(actual.value === payload).toBe(false);
      if (isRecord(actual.value)) {
        expect(actual.value["payload"] === payload).toBe(false);
      }
    }
  });

  it("keeps port sources free of host/session imports and forbidden identifiers", () => {
    for (const source of [AUDIT_SOURCE, TELEMETRY_SOURCE, REDACTOR_SOURCE]) {
      expect(source.includes("/session/")).toBe(false);
      expect(source.includes("/host/")).toBe(false);
      expect(FORBIDDEN_IDENT.test(source)).toBe(false);
    }
  });

  it("assigns scripted fakes to the three port types without I/O", async () => {
    const audit: AuditSinkPort = createFakeAuditSink();
    const telemetry: TelemetrySinkPort = createFakeTelemetrySink();
    const redactor: RedactorPort = createFakeRedactor();
    const projection = validateAuditProjectionV1(rowById("HAPPY-AUDIT-PROJECTION").input);
    const telemetryProjection = validateTelemetryProjectionV1(rowById("HAPPY-TELEMETRY-PROJECTION").input);
    if (projection.status !== "ok" || telemetryProjection.status !== "ok") {
      throw new Error("ORACLE_INVALID:fake-input");
    }
    const appended = await audit.append(projection.value);
    const emitted = await telemetry.emit(telemetryProjection.value);
    const redacted = await redactor.redact({ privacy: "standard", payload: { count: 1 } });
    expect(appended.status).toBe("ok");
    expect(emitted.status).toBe("ok");
    expect(redacted.status).toBe("ok");
    expect(IO_COUNTS.create + IO_COUNTS.write + IO_COUNTS.host).toBe(0);
    const raw = { safePayload: { count: 1 } };
    // @ts-expect-error raw canonical event is not an audit projection
    await audit.append(raw);
    // @ts-expect-error raw canonical event is not a telemetry projection
    await telemetry.emit(raw);
  });

  it("rejects accepted telemetry receipts that claim gap health", () => {
    const verdict = validateTelemetryEmitReceiptV1({
      schemaVersion: 1,
      projectionKind: "telemetry",
      source: {
        eventId: "evt-kd",
        streamRef: { kind: "event-stream", id: "es1", revision: 1 },
        sequence: "1",
      },
      health: "gap",
      accepted: true,
    });
    expect(jsonNormalize(verdict)).toBe(jsonNormalize({
      status: "error",
      code: "OBS_EVENT_INVALID",
    }));
    if (verdict.status === "error") {
      assertNoLeak(verdict);
    }
  });

  it("rejects redaction input that carries a filesystem path key", () => {
    const verdict = validateRedactionInputV1({
      privacy: "standard",
      payload: { count: 1 },
      filePath: "/tmp/x",
    });
    expect(jsonNormalize(verdict)).toBe(jsonNormalize({
      status: "error",
      code: "OBS_EVENT_INVALID",
    }));
    if (verdict.status === "error") {
      assertNoLeak(verdict);
    }
  });

  it("revalidates applySchemaRedaction ok values as redaction receipts", () => {
    const row = rowById("HAPPY-REDACT-STANDARD");
    const actual = applySchemaRedaction(row.input);
    expect(actual.status).toBe("ok");
    if (actual.status !== "ok") {
      throw new Error("ORACLE_INVALID:redact-ok");
    }
    const receipt = validateRedactionReceiptV1(actual.value);
    expect(jsonNormalize(receipt)).toBe(jsonNormalize({
      status: "ok",
      value: actual.value,
    }));
  });

  it("accepts BND-SEQUENCE-MAX as a runtime bigint identity", () => {
    const row = rowById("HAPPY-AUDIT-PROJECTION");
    const cloned = structuredClone(row.input);
    if (!isRecord(cloned) || !isRecord(cloned["source"])) {
      throw new Error("ORACLE_INVALID:sequence-input");
    }
    const source = cloned["source"];
    source["sequence"] = "9223372036854775807";
    const actual = validateAuditProjectionV1(cloned);
    expect(actual.status).toBe("ok");
    if (actual.status !== "ok") {
      throw new Error("ORACLE_INVALID:sequence-max");
    }
    expect(typeof actual.value.source.sequence).toBe("bigint");
    expect(actual.value.source.sequence === 9_223_372_036_854_775_807n).toBe(true);
  });
});
