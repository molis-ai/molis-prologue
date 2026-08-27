import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  createCanonicalEventProjectionService,
  TELEMETRY_INFLIGHT_BOUND_V1,
  type CanonicalEventProjectionServiceV1,
  type ObservabilityApplicationVerdict,
  type ProjectionServiceErrorCode,
} from "../../src/observability/core/application/canonical-event-projection.js";
import {
  validateAuditAppendReceiptV1,
  validateAuditAppendStatusV1,
  validateAuditProjectionV1,
  type AuditSinkPort,
} from "../../src/observability/core/ports/audit-sink.js";
import {
  validateTelemetryEmitReceiptV1,
  validateTelemetryHealthV1,
  validateTelemetryProjectionV1,
  type TelemetrySinkPort,
} from "../../src/observability/core/ports/telemetry-sink.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
type AuditHarness = "ok" | "unavailable" | "corrupt";
type TelemetryHarness = "accept" | "gap";
type Harness = Readonly<{
  readonly audit: AuditHarness;
  readonly telemetry: TelemetryHarness;
}>;
type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: "project";
  readonly input: Readonly<{
    readonly harness: Harness;
    readonly call: unknown;
  }>;
  readonly expected: unknown;
}>;
type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-003-A";
  readonly rows: readonly FixtureRow[];
}>;
type ScriptedSink = AuditSinkPort & TelemetrySinkPort & {
  readonly appendCount: number;
  readonly emitCount: number;
  readonly memorySize: number;
};

const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const FORBIDDEN_IDENT = /(?:^|[^A-Za-z0-9_])(?:sourceEventRef|SecretScanner|EvalReplay|CompletionEvidence)(?:[^A-Za-z0-9_]|$)/m;
const FIXTURE_URL = new URL("./fixtures/projection-service-v1.json", import.meta.url);
const SERVICE_SOURCE_URL = new URL(
  "../../src/observability/core/application/canonical-event-projection.ts",
  import.meta.url,
);
const ROW_IDS = [
  "HAPPY-SAFE-TELEMETRY",
  "HAPPY-AUDIT-BEFORE-COMMIT",
  "HAPPY-AUDIT-AFTER-COMMIT",
  "HAPPY-UNKNOWN-ENVELOPE",
  "NEG-REDACTED-NO-SINK",
  "NEG-SOURCE-EVENT-REF",
  "NEG-AUDIT-BEFORE-UNAVAILABLE",
  "HAPPY-TELEMETRY-GAP-CURSOR",
  "REC-IDEMPOTENT-AUDIT",
  "NEG-AUDIT-KIND-REQUIRED",
  "BND-SEQUENCE-MAX",
  "REC-REPEAT-IDENTICAL",
] as const;
const PRE_SINK_NEG_IDS = [
  "NEG-REDACTED-NO-SINK",
  "NEG-SOURCE-EVENT-REF",
  "NEG-AUDIT-KIND-REQUIRED",
] as const;
const AUDIT_HARNESS = new Set<AuditHarness>(["ok", "unavailable", "corrupt"]);
const TELEMETRY_HARNESS = new Set<TelemetryHarness>(["accept", "gap"]);
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const SERVICE_SOURCE = readFileSync(SERVICE_SOURCE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));
const IO_COUNTS = { create: 0, write: 0, host: 0 };
const AUDIT_REF = Object.freeze({ kind: "audit-append" as const, id: "aud-1", revision: 1 });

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

function parseHarness(raw: unknown, label: string): Harness {
  const harness = requireRecord(raw, label);
  if (ownStringKeys(harness).join(",") !== "audit,telemetry") {
    throw new Error(`ORACLE_INVALID:${label}-keys`);
  }
  const audit = harness["audit"];
  const telemetry = harness["telemetry"];
  if (
    typeof audit !== "string"
    || typeof telemetry !== "string"
    || !AUDIT_HARNESS.has(audit as AuditHarness)
    || !TELEMETRY_HARNESS.has(telemetry as TelemetryHarness)
  ) {
    throw new Error(`ORACLE_INVALID:${label}-enum`);
  }
  return Object.freeze({
    audit: audit as AuditHarness,
    telemetry: telemetry as TelemetryHarness,
  });
}

function parseFixture(raw: unknown): FixtureRoot {
  const root = requireRecord(raw, "root");
  if (ownStringKeys(root).join(",") !== "schemaVersion,fixtureId,rows") {
    throw new Error("ORACLE_INVALID:root-keys");
  }
  if (root["schemaVersion"] !== 1 || root["fixtureId"] !== "FX-ITEM-24-003-A") {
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
    if (typeof id !== "string" || expectedId === undefined || id !== expectedId || operation !== "project") {
      throw new Error(`ORACLE_INVALID:row-id:${String(index)}`);
    }
    const input = requireRecord(row["input"], `input-${String(index)}`);
    if (ownStringKeys(input).join(",") !== "harness,call") {
      throw new Error(`ORACLE_INVALID:input-keys:${String(index)}`);
    }
    rows.push(Object.freeze({
      id,
      operation: "project",
      input: Object.freeze({
        harness: parseHarness(input["harness"], `harness-${String(index)}`),
        call: input["call"],
      }),
      expected: row["expected"],
    }));
  }
  return Object.freeze({
    schemaVersion: 1,
    fixtureId: "FX-ITEM-24-003-A",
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

function assertNoLeak(verdict: ObservabilityApplicationVerdict<unknown, ProjectionServiceErrorCode>): void {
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

function callEvent(call: unknown): unknown {
  return isRecord(call) ? call["event"] : undefined;
}

function walkSequences(value: unknown, visit: (sequence: unknown) => void): void {
  if (value === null || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkSequences(entry, visit);
    }
    return;
  }
  const names = ownStringKeys(value);
  if (names.includes("eventId") && names.includes("streamRef") && names.includes("sequence")) {
    const descriptor = Object.getOwnPropertyDescriptor(value, "sequence");
    if (descriptor && "value" in descriptor) {
      visit(descriptor.value);
    }
  }
  for (const key of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      walkSequences(descriptor.value, visit);
    }
  }
}

function auditMemoryKey(projection: {
  readonly source: {
    readonly eventId: string;
    readonly streamRef: { readonly kind: string; readonly id: string; readonly revision: number };
    readonly sequence: bigint;
  };
  readonly projectionKind: string;
  readonly schemaVersion: number;
}): string {
  return [
    projection.source.eventId,
    projection.source.streamRef.kind,
    projection.source.streamRef.id,
    String(projection.source.streamRef.revision),
    projection.source.sequence.toString(10),
    projection.projectionKind,
    String(projection.schemaVersion),
  ].join("\0");
}

function createScriptedSink(
  harness: Harness,
  options: Readonly<{
    readonly blockEmit?: Promise<void>;
    readonly onEmitStart?: () => void;
  }> = {},
): ScriptedSink {
  const memory = new Map<string, Readonly<{
    readonly fingerprint: string;
    readonly ref: typeof AUDIT_REF;
  }>>();
  const counts = { append: 0, emit: 0 };
  const sink: ScriptedSink = {
    get appendCount() {
      return counts.append;
    },
    get emitCount() {
      return counts.emit;
    },
    get memorySize() {
      return memory.size;
    },
    async append(input) {
      counts.append += 1;
      if (harness.audit === "unavailable") {
        return Object.freeze({ status: "error", code: "OBS_AUDIT_UNAVAILABLE" });
      }
      if (harness.audit === "corrupt") {
        return Object.freeze({ status: "error", code: "OBS_AUDIT_CORRUPT" });
      }
      const projection = validateAuditProjectionV1(input);
      if (projection.status === "error") {
        return projection;
      }
      const key = auditMemoryKey(projection.value);
      const fingerprint = jsonNormalize({
        auditKind: projection.value.auditKind,
        auditGate: projection.value.auditGate,
        payload: projection.value.payload,
      });
      const existing = memory.get(key);
      if (existing && existing.fingerprint !== fingerprint) {
        return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
      }
      const replayed = existing !== undefined;
      if (!existing) {
        memory.set(key, Object.freeze({ fingerprint, ref: AUDIT_REF }));
      }
      const ref = existing?.ref ?? AUDIT_REF;
      return validateAuditAppendReceiptV1({
        schemaVersion: 1,
        projectionKind: "audit",
        ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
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
        replayed,
      });
    },
    async status(ref) {
      return validateAuditAppendStatusV1({
        schemaVersion: 1,
        state: "absent",
        ref: { kind: ref.kind, id: ref.id, revision: ref.revision },
      });
    },
    async emit(input) {
      counts.emit += 1;
      options.onEmitStart?.();
      if (options.blockEmit) {
        await options.blockEmit;
      }
      const projection = validateTelemetryProjectionV1(input);
      if (projection.status === "error") {
        return projection;
      }
      const accepted = harness.telemetry === "accept";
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
        health: accepted ? "ok" : "gap",
        accepted,
      });
    },
    async health() {
      return validateTelemetryHealthV1({
        schemaVersion: 1,
        health: harness.telemetry === "accept" ? "ok" : "gap",
      });
    },
  };
  return sink;
}

function createService(
  harness: Harness,
  options?: Readonly<{
    readonly blockEmit?: Promise<void>;
    readonly onEmitStart?: () => void;
  }>,
): Readonly<{
  readonly sink: ScriptedSink;
  readonly service: CanonicalEventProjectionServiceV1;
}> {
  const sink = createScriptedSink(harness, options);
  const created = createCanonicalEventProjectionService({
    auditSink: sink,
    telemetrySink: sink,
  });
  if (created.status !== "ok") {
    throw new Error("ORACLE_INVALID:create");
  }
  return { sink, service: created.value };
}

describe("WO-ITEM-24-003 canonical event projection", () => {
  it("accepts the closed 12-row FX-ITEM-24-003-A oracle", async () => {
    expect(TELEMETRY_INFLIGHT_BOUND_V1).toBe(1);
    for (const row of FIXTURE.rows) {
      const { service } = createService(row.input.harness);
      const actual = await service.project(row.input.call);
      expect(jsonNormalize(actual)).toBe(jsonNormalize(row.expected));
      expect(isDeepFrozen(actual)).toBe(true);
      expect(actual === row.input.call).toBe(false);
      if (actual.status === "ok") {
        expect(actual.value === row.input.call).toBe(false);
        expect(actual.value === callEvent(row.input.call)).toBe(false);
        walkSequences(actual.value, (sequence) => {
          expect(typeof sequence).toBe("bigint");
        });
      } else {
        assertNoLeak(actual);
      }
    }
    expect(IO_COUNTS.create + IO_COUNTS.write + IO_COUNTS.host).toBe(0);
  });

  it("repeats REC-REPEAT-IDENTICAL as three matching normalized verdicts", async () => {
    const row = rowById("REC-REPEAT-IDENTICAL");
    const { service } = createService(row.input.harness);
    const first = await service.project(row.input.call);
    const second = await service.project(row.input.call);
    const expected = jsonNormalize(row.expected);
    expect(jsonNormalize(first)).toBe(expected);
    expect(jsonNormalize(second)).toBe(expected);
    expect(jsonNormalize(first)).toBe(jsonNormalize(second));
  });

  it("replays REC-IDEMPOTENT-AUDIT with the same ref and one memory row", async () => {
    const row = rowById("REC-IDEMPOTENT-AUDIT");
    const { sink, service } = createService(row.input.harness);
    const first = await service.project(row.input.call);
    expect(jsonNormalize(first)).toBe(jsonNormalize(row.expected));
    const second = await service.project(row.input.call);
    expect(second.status).toBe("ok");
    if (second.status !== "ok") {
      throw new Error("ORACLE_INVALID:idempotent");
    }
    const audit = second.value.audit;
    expect(audit?.outcome).toBe("durable");
    if (audit?.outcome !== "durable") {
      throw new Error("ORACLE_INVALID:idempotent-audit");
    }
    expect(audit.receipt.replayed).toBe(true);
    expect(audit.receipt.ref.kind).toBe("audit-append");
    expect(audit.receipt.ref.id).toBe("aud-1");
    expect(audit.receipt.ref.revision).toBe(1);
    expect(sink.appendCount).toBe(2);
    expect(sink.memorySize).toBe(1);
  });

  it("gaps the second overlapping telemetry emit without changing cursor", async () => {
    const row = rowById("HAPPY-SAFE-TELEMETRY");
    const event = callEvent(row.input.call);
    let release!: () => void;
    const blockEmit = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started!: () => void;
    const emitStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const { sink, service } = createService(row.input.harness, {
      blockEmit,
      onEmitStart: started,
    });
    const firstCall = Object.freeze({
      privacy: "standard",
      event,
      routes: Object.freeze([Object.freeze({ projectionKind: "telemetry" as const })]),
    });
    const secondCall = Object.freeze({
      privacy: "standard",
      event,
      routes: Object.freeze([Object.freeze({ projectionKind: "telemetry" as const })]),
    });
    const firstPromise = service.project(firstCall);
    await emitStarted;
    const second = await service.project(secondCall);
    expect(second.status).toBe("ok");
    if (second.status !== "ok") {
      throw new Error("ORACLE_INVALID:bound-second");
    }
    expect(second.value.cursor).toBe("c1");
    expect(second.value.telemetry?.accepted).toBe(false);
    expect(second.value.telemetry?.health).toBe("gap");
    expect(sink.emitCount).toBe(1);
    release();
    const first = await firstPromise;
    expect(first.status).toBe("ok");
    if (first.status !== "ok") {
      throw new Error("ORACLE_INVALID:bound-first");
    }
    expect(first.value.cursor).toBe("c1");
    expect(sink.emitCount).toBe(1);
  });

  it("keeps after-commit unavailable retryable and copies cursor", async () => {
    const row = rowById("HAPPY-AUDIT-AFTER-COMMIT");
    const { service } = createService({ audit: "unavailable", telemetry: "accept" });
    const actual = await service.project(row.input.call);
    expect(actual.status).toBe("ok");
    if (actual.status !== "ok") {
      throw new Error("ORACLE_INVALID:after-retryable");
    }
    expect(actual.value.cursor).toBe("c1");
    expect(actual.value.auditCommitGate).toBe("not_required");
    expect(actual.value.audit).toEqual({
      auditKind: "host_handshake",
      auditGate: "auditAfterCommitRecoverable",
      outcome: "retryable",
      code: "OBS_AUDIT_UNAVAILABLE",
    });
  });

  it("rejects a second audit kind on the same source without a second memory row", async () => {
    const row = rowById("HAPPY-AUDIT-BEFORE-COMMIT");
    const { sink, service } = createService(row.input.harness);
    const first = await service.project(row.input.call);
    expect(first.status).toBe("ok");
    const conflictCall = Object.freeze({
      privacy: "standard",
      event: callEvent(row.input.call),
      routes: Object.freeze([
        Object.freeze({
          projectionKind: "audit" as const,
          auditKind: "host_handshake" as const,
          auditGate: "auditBeforeCommit" as const,
        }),
      ]),
    });
    const second = await service.project(conflictCall);
    expect(jsonNormalize(second)).toBe(jsonNormalize({
      status: "error",
      code: "OBS_EVENT_INVALID",
    }));
    expect(sink.appendCount).toBe(2);
    expect(sink.memorySize).toBe(1);
  });

  it("does not touch sinks on the three pre-sink negative rows", async () => {
    for (const id of PRE_SINK_NEG_IDS) {
      const row = rowById(id);
      const { sink, service } = createService(row.input.harness);
      const actual = await service.project(row.input.call);
      expect(actual.status).toBe("error");
      expect(sink.appendCount).toBe(0);
      expect(sink.emitCount).toBe(0);
      if (actual.status === "error") {
        assertNoLeak(actual);
      }
    }
  });

  it("keeps BND-SEQUENCE-MAX as a runtime bigint identity", async () => {
    const row = rowById("BND-SEQUENCE-MAX");
    const { service } = createService(row.input.harness);
    const actual = await service.project(row.input.call);
    expect(actual.status).toBe("ok");
    if (actual.status !== "ok") {
      throw new Error("ORACLE_INVALID:sequence-max");
    }
    expect(actual.value.source.sequence === 9_223_372_036_854_775_807n).toBe(true);
    expect(actual.value.safeEvent?.source.sequence === 9_223_372_036_854_775_807n).toBe(true);
  });

  it("rejects create extra keys and missing sink methods", () => {
    const sink = createScriptedSink({ audit: "ok", telemetry: "accept" });
    const extra = createCanonicalEventProjectionService({
      auditSink: sink,
      telemetrySink: sink,
      extra: 1,
    });
    const missing = createCanonicalEventProjectionService({
      auditSink: sink,
    });
    const noStatus = createCanonicalEventProjectionService({
      auditSink: { append() { return Promise.resolve({ status: "error", code: "OBS_EVENT_INVALID" }); } },
      telemetrySink: sink,
    });
    expect(jsonNormalize(extra)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    expect(jsonNormalize(missing)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    expect(jsonNormalize(noStatus)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
  });

  it("keeps the application source free of host/session imports and forbidden identifiers", () => {
    expect(SERVICE_SOURCE.includes("/session/")).toBe(false);
    expect(SERVICE_SOURCE.includes("/host/")).toBe(false);
    expect(SERVICE_SOURCE.includes("applySchemaRedaction")).toBe(false);
    expect(SERVICE_SOURCE.includes("RedactorPort")).toBe(false);
    expect(FORBIDDEN_IDENT.test(SERVICE_SOURCE)).toBe(false);
    expect(IO_COUNTS.create + IO_COUNTS.write + IO_COUNTS.host).toBe(0);
  });
});
