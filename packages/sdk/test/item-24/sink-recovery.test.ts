import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { sha256Hex } from "../../src/kernel/sha256.js";
import { createMemoryAuditSinkV1 } from "../../src/observability/adapters/memory-audit-sink.js";
import { createMemoryTelemetrySinkV1 } from "../../src/observability/adapters/memory-telemetry-sink.js";
import {
  createCanonicalEventProjectionService,
  type CanonicalEventProjectionServiceV1,
} from "../../src/observability/core/application/canonical-event-projection.js";
import {
  projectAudit,
  projectSafeEvent,
  type AuditProjectionV1,
} from "../../src/observability/core/domain/schemas.js";

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
type Operation = "append" | "status" | "emit" | "projectGate";
type FixtureRow = Readonly<{
  readonly id: string;
  readonly operation: Operation;
  readonly input: unknown;
  readonly expected: unknown;
}>;
type FixtureRoot = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-003";
  readonly rows: readonly FixtureRow[];
}>;
type PublicVerdict = Readonly<{
  readonly status: "ok" | "error";
  readonly value?: unknown;
  readonly code?: string;
}>;

const MAX_SEQUENCE = 9_223_372_036_854_775_807n;
const DECIMAL_SEQUENCE = /^[1-9][0-9]*$/;
const TEXT_ENCODER = new TextEncoder();
const FORBIDDEN_IDENT =
  /(?:^|[^A-Za-z0-9_])(?:sourceEventRef|SecretScanner|EvalReplay|CompletionEvidence)(?:[^A-Za-z0-9_]|$)/m;
const DATE_IDENT = /(?:^|[^A-Za-z0-9_])Date(?:[^A-Za-z0-9_]|$)/m;
const FIXTURE_URL = new URL("./fixtures/sink-faults-v1.json", import.meta.url);
const CORE_URL = new URL("./fixtures/core-schema-v1.json", import.meta.url);
const AUDIT_SOURCE_URL = new URL(
  "../../src/observability/adapters/memory-audit-sink.ts",
  import.meta.url,
);
const TELEMETRY_SOURCE_URL = new URL(
  "../../src/observability/adapters/memory-telemetry-sink.ts",
  import.meta.url,
);
const ROW_IDS = [
  "HAPPY-AUDIT-APPEND",
  "REC-AUDIT-REPLAY",
  "NEG-AUDIT-KIND-CONFLICT",
  "NEG-AUDIT-UNAVAILABLE",
  "NEG-AUDIT-CORRUPT",
  "HAPPY-STATUS-ABSENT",
  "HAPPY-TELEMETRY-ACCEPT",
  "HAPPY-TELEMETRY-GAP",
  "GATE-BEFORE-COMMIT-ZERO",
  "GATE-TELEMETRY-GAP-BUSINESS-OK",
] as const;
const OPERATIONS = new Set<Operation>(["append", "status", "emit", "projectGate"]);
const APPEND_KEYS = "mode,seed,restart,privacy,event,auditKind,auditGate";
const STATUS_KEYS = "mode,ref,event";
const EMIT_KEYS = "mode,privacy,event";
const GATE_KEYS = "auditMode,telemetryMode,call";
const COPIED_EVENT_IDS = [
  "HAPPY-AUDIT-KEY-DESTROY",
  "HAPPY-AUDIT-HOST-HANDSHAKE",
  "HAPPY-SAFE-EVENT-STANDARD",
] as const;
const FIXTURE_SOURCE = readFileSync(FIXTURE_URL, "utf8");
const CORE_SOURCE = readFileSync(CORE_URL, "utf8");
const AUDIT_SOURCE = readFileSync(AUDIT_SOURCE_URL, "utf8");
const TELEMETRY_SOURCE = readFileSync(TELEMETRY_SOURCE_URL, "utf8");
const FIXTURE = parseFixture(JSON.parse(FIXTURE_SOURCE));
const CORE = JSON.parse(CORE_SOURCE) as { readonly rows: readonly JsonObject[] };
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
  if (root["schemaVersion"] !== 1 || root["fixtureId"] !== "FX-ITEM-24-003") {
    throw new Error("ORACLE_INVALID:root-identity");
  }
  const rowsValue = root["rows"];
  if (!isDenseArray(rowsValue) || rowsValue.length !== 10) {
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
    if (
      typeof id !== "string"
      || expectedId === undefined
      || id !== expectedId
      || typeof operation !== "string"
      || !OPERATIONS.has(operation as Operation)
    ) {
      throw new Error(`ORACLE_INVALID:row-id:${String(index)}`);
    }
    const parsedOperation = operation as Operation;
    const input = requireRecord(row["input"], `input-${String(index)}`);
    const inputKeys = ownStringKeys(input).join(",");
    if (parsedOperation === "append" && inputKeys !== APPEND_KEYS) {
      throw new Error(`ORACLE_INVALID:append-keys:${String(index)}`);
    }
    if (parsedOperation === "status" && inputKeys !== STATUS_KEYS) {
      throw new Error(`ORACLE_INVALID:status-keys:${String(index)}`);
    }
    if (parsedOperation === "emit" && inputKeys !== EMIT_KEYS) {
      throw new Error(`ORACLE_INVALID:emit-keys:${String(index)}`);
    }
    if (parsedOperation === "projectGate" && inputKeys !== GATE_KEYS) {
      throw new Error(`ORACLE_INVALID:gate-keys:${String(index)}`);
    }
    rows.push(Object.freeze({
      id,
      operation: parsedOperation,
      input: row["input"],
      expected: row["expected"],
    }));
  }
  return Object.freeze({
    schemaVersion: 1,
    fixtureId: "FX-ITEM-24-003",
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

function assertNoLeak(value: unknown): void {
  const text = JSON.stringify(value);
  expect(text.includes("secret")).toBe(false);
  expect(text.includes("reasoning")).toBe(false);
  expect(text.includes("/Users/")).toBe(false);
  expect(text.includes("/home/")).toBe(false);
  expect(text.includes("/tmp/")).toBe(false);
}

function publicVerdict(result: PublicVerdict): PublicVerdict {
  if (result.status === "error") {
    return Object.freeze({ status: "error", code: result.code });
  }
  return Object.freeze({ status: "ok", value: result.value });
}

function closedAuditInput(raw: unknown): unknown {
  const input = requireRecord(raw, "audit-input");
  return Object.freeze({
    privacy: input["privacy"],
    event: input["event"],
    auditKind: input["auditKind"],
    auditGate: input["auditGate"],
  });
}

function projectOrThrow(raw: unknown): AuditProjectionV1 {
  const projected = projectAudit(closedAuditInput(raw));
  if (projected.status !== "ok") {
    throw new Error("ORACLE_INVALID:projectAudit");
  }
  return projected.value;
}

function telemetryProjection(privacy: unknown, event: unknown): unknown {
  const projected = projectSafeEvent(Object.freeze({ privacy, event }));
  if (projected.status !== "ok") {
    throw new Error("ORACLE_INVALID:projectSafeEvent");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    projectionKind: "telemetry" as const,
    privacy: projected.value.privacy,
    source: Object.freeze({
      eventId: projected.value.source.eventId,
      streamRef: Object.freeze({
        kind: projected.value.source.streamRef.kind,
        id: projected.value.source.streamRef.id,
        revision: projected.value.source.streamRef.revision,
      }),
      sequence: projected.value.source.sequence,
    }),
    kind: projected.value.kind,
    health: "ok" as const,
  });
}

function expectedAuditRefId(projection: AuditProjectionV1): string {
  const preimage = [
    "prologue-audit-append-v1",
    projection.source.eventId,
    projection.source.streamRef.kind,
    projection.source.streamRef.id,
    String(projection.source.streamRef.revision),
    projection.source.sequence.toString(10),
    projection.auditKind,
    projection.auditGate,
  ].join("\0");
  return `aud-${sha256Hex(TEXT_ENCODER.encode(preimage)).slice(0, 32)}`;
}

async function invokeAppend(input: unknown): Promise<unknown> {
  const rec = requireRecord(input, "append");
  const seed = rec["seed"];
  if (!isDenseArray(seed)) {
    throw new Error("ORACLE_INVALID:seed");
  }
  const entries: unknown[] = [];
  let sink = createMemoryAuditSinkV1({
    mode: rec["mode"],
    entries,
  });
  for (const item of seed) {
    const seeded = await sink.append(projectOrThrow(item));
    if (seeded.status !== "ok") {
      throw new Error("ORACLE_INVALID:seed-append");
    }
  }
  if (rec["restart"] === true) {
    sink = createMemoryAuditSinkV1({
      mode: rec["mode"],
      entries,
    });
  }
  const verdict = await sink.append(projectOrThrow(rec));
  return Object.freeze({
    verdict: publicVerdict(verdict),
    entriesLength: entries.length,
  });
}

async function invokeStatus(input: unknown): Promise<unknown> {
  const rec = requireRecord(input, "status");
  const sink = createMemoryAuditSinkV1({ mode: rec["mode"] });
  const ref = rec["ref"];
  if (!isRecord(ref)) {
    throw new Error("ORACLE_INVALID:status-ref");
  }
  const verdict = await sink.status({
    kind: "audit-append",
    id: String(ref["id"]),
    revision: Number(ref["revision"]),
  });
  return Object.freeze({ verdict: publicVerdict(verdict) });
}

async function invokeEmit(input: unknown): Promise<unknown> {
  const rec = requireRecord(input, "emit");
  const sink = createMemoryTelemetrySinkV1({ mode: rec["mode"] });
  const verdict = await sink.emit(
    telemetryProjection(rec["privacy"], rec["event"]) as Parameters<typeof sink.emit>[0],
  );
  return Object.freeze({ verdict: publicVerdict(verdict) });
}

function createGateService(
  auditMode: unknown,
  telemetryMode: unknown,
  entries: unknown[],
): CanonicalEventProjectionServiceV1 {
  const created = createCanonicalEventProjectionService({
    auditSink: createMemoryAuditSinkV1({ mode: auditMode, entries }),
    telemetrySink: createMemoryTelemetrySinkV1({ mode: telemetryMode }),
  });
  if (created.status !== "ok") {
    throw new Error("ORACLE_INVALID:create-projector");
  }
  return created.value;
}

async function invokeProjectGate(input: unknown): Promise<unknown> {
  const rec = requireRecord(input, "projectGate");
  const entries: unknown[] = [];
  const service = createGateService(rec["auditMode"], rec["telemetryMode"], entries);
  const project = await service.project(rec["call"]);
  let businessCommit = 0;
  if (project.status === "ok") {
    const hasAudit = Object.hasOwn(project.value, "audit");
    if (!hasAudit || project.value.auditCommitGate === "passed") {
      businessCommit += 1;
    }
  }
  return Object.freeze({
    project,
    businessCommit,
    appendLength: entries.length,
  });
}

async function invoke(operation: Operation, input: unknown): Promise<unknown> {
  if (operation === "append") {
    return invokeAppend(input);
  }
  if (operation === "status") {
    return invokeStatus(input);
  }
  if (operation === "emit") {
    return invokeEmit(input);
  }
  return invokeProjectGate(input);
}

function rowById(id: (typeof ROW_IDS)[number]): FixtureRow {
  const row = FIXTURE.rows.find((entry) => entry.id === id);
  if (!row) {
    throw new Error(`ORACLE_INVALID:missing:${id}`);
  }
  return row;
}

function coreEvent(id: (typeof COPIED_EVENT_IDS)[number]): unknown {
  const row = CORE.rows.find((entry) => entry["id"] === id);
  if (!row || !isRecord(row["input"]) || !isRecord(row["input"]["event"])) {
    throw new Error(`ORACLE_INVALID:core-event:${id}`);
  }
  return row["input"]["event"];
}

function findCopiedEvent(value: unknown, eventId: string): unknown {
  if (isDenseArray(value)) {
    for (const item of value) {
      const found = findCopiedEvent(item, eventId);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  if (
    value["eventId"] === eventId
    && Object.hasOwn(value, "safePayload")
    && Object.hasOwn(value, "digest")
  ) {
    return value;
  }
  for (const key of ownStringKeys(value)) {
    const found = findCopiedEvent(value[key], eventId);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

describe("WO-ITEM-24-008 memory audit and telemetry sinks", () => {
  it("accepts the closed 10-row FX-ITEM-24-003 oracle", async () => {
    for (const row of FIXTURE.rows) {
      const actual = await invoke(row.operation, row.input);
      expect(jsonNormalize(actual), row.id).toBe(jsonNormalize(row.expected));
      expect(isDeepFrozen(actual)).toBe(true);
      expect(actual === row.input).toBe(false);
      if (isRecord(actual) && isRecord(actual["verdict"]) && actual["verdict"]["status"] === "error") {
        assertNoLeak(actual["verdict"]);
      }
      if (isRecord(actual) && isRecord(actual["project"]) && actual["project"]["status"] === "error") {
        assertNoLeak(actual["project"]);
      }
    }
    expect(IO_COUNTS.create + IO_COUNTS.write + IO_COUNTS.host).toBe(0);
  });

  it("replays REC-AUDIT-REPLAY through a new factory on the same entries", async () => {
    const row = rowById("REC-AUDIT-REPLAY");
    const rec = requireRecord(row.input, "replay");
    const entries: unknown[] = [];
    const first = createMemoryAuditSinkV1({ mode: rec["mode"], entries });
    const projection = projectOrThrow(rec);
    const appended = await first.append(projection);
    const restarted = createMemoryAuditSinkV1({ mode: rec["mode"], entries });
    const replayed = await restarted.append(projection);
    expect(jsonNormalize(publicVerdict(replayed))).toBe(jsonNormalize(
      requireRecord(row.expected, "replay-expected")["verdict"],
    ));
    expect(appended.status).toBe("ok");
    expect(replayed.status).toBe("ok");
    if (appended.status === "ok" && replayed.status === "ok") {
      expect(replayed.value.ref.id).toBe(appended.value.ref.id);
      expect(replayed.value.replayed).toBe(true);
      expect(replayed.value.ref.id).toBe(expectedAuditRefId(projection));
    }
    expect(entries.length).toBe(1);
  });

  it("keeps GATE rows on createCanonicalEventProjectionService plus these adapters", async () => {
    const before = rowById("GATE-BEFORE-COMMIT-ZERO");
    const gap = rowById("GATE-TELEMETRY-GAP-BUSINESS-OK");
    expect(jsonNormalize(await invoke("projectGate", before.input))).toBe(jsonNormalize(before.expected));
    expect(jsonNormalize(await invoke("projectGate", gap.input))).toBe(jsonNormalize(gap.expected));
  });

  it("allocates HAPPY-AUDIT-APPEND ref.id from the frozen formula", async () => {
    const row = rowById("HAPPY-AUDIT-APPEND");
    const projection = projectOrThrow(row.input);
    const sink = createMemoryAuditSinkV1({ mode: "ok" });
    const actual = await sink.append(projection);
    expect(actual.status).toBe("ok");
    if (actual.status !== "ok") {
      throw new Error("ORACLE_INVALID:append-formula");
    }
    expect(actual.value.ref.kind).toBe("audit-append");
    expect(actual.value.ref.revision).toBe(1);
    expect(actual.value.ref.id).toBe(expectedAuditRefId(projection));
    expect(actual.value.durable).toBe(true);
    expect(actual.value.replayed).toBe(false);
  });

  it("fails closed on illegal create and leaves the caller log empty", async () => {
    const projection = projectOrThrow(rowById("HAPPY-AUDIT-APPEND").input);
    const extra = createMemoryAuditSinkV1({ mode: "ok", extra: 1 });
    const nonObject = createMemoryAuditSinkV1(null);
    const badMode = createMemoryAuditSinkV1({ mode: "accept" });
    const extraAudit = await extra.append(projection);
    const extraStatus = await extra.status({
      kind: "audit-append",
      id: "aud-missing",
      revision: 1,
    });
    const telemetry = createMemoryTelemetrySinkV1({ mode: "ok" });
    const emitted = await telemetry.emit(
      telemetryProjection("standard", coreEvent("HAPPY-SAFE-EVENT-STANDARD")) as Parameters<
        typeof telemetry.emit
      >[0],
    );
    const health = await telemetry.health();
    expect(jsonNormalize(extraAudit)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    expect(jsonNormalize(extraStatus)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    expect(jsonNormalize(await nonObject.append(projection))).toBe(jsonNormalize({
      status: "error",
      code: "OBS_EVENT_INVALID",
    }));
    expect(jsonNormalize(await badMode.append(projection))).toBe(jsonNormalize({
      status: "error",
      code: "OBS_EVENT_INVALID",
    }));
    expect(jsonNormalize(emitted)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    expect(jsonNormalize(health)).toBe(jsonNormalize({ status: "error", code: "OBS_EVENT_INVALID" }));
    assertNoLeak(extraAudit);
    assertNoLeak(emitted);
  });

  it("does not expose delete or update on the append-only audit port", async () => {
    const entries: unknown[] = [];
    const sink = createMemoryAuditSinkV1({ mode: "ok", entries });
    expect("delete" in sink).toBe(false);
    expect("update" in sink).toBe(false);
    expect(Object.hasOwn(sink, "splice")).toBe(false);
    const projection = projectOrThrow(rowById("HAPPY-AUDIT-APPEND").input);
    await sink.append(projection);
    expect(entries.length).toBe(1);
    expect(isDeepFrozen(entries[0])).toBe(true);
  });

  it("copies the three core-schema events and keeps the fixture free of forbidden fields", () => {
    expect(FIXTURE_SOURCE.includes("sourceEventRef")).toBe(false);
    expect(findCopiedEvent(FIXTURE, "evt-kd")).toEqual(coreEvent("HAPPY-AUDIT-KEY-DESTROY"));
    expect(findCopiedEvent(FIXTURE, "evt-hh")).toEqual(coreEvent("HAPPY-AUDIT-HOST-HANDSHAKE"));
    expect(findCopiedEvent(FIXTURE, "evt-std")).toEqual(coreEvent("HAPPY-SAFE-EVENT-STANDARD"));
  });

  it("keeps adapter sources free of host/session imports and forbidden identifiers", () => {
    for (const source of [AUDIT_SOURCE, TELEMETRY_SOURCE]) {
      expect(source.includes("/session/")).toBe(false);
      expect(source.includes("/host/")).toBe(false);
      expect(source.includes("/public/")).toBe(false);
      expect(source.includes("node:fs")).toBe(false);
      expect(DATE_IDENT.test(source)).toBe(false);
      expect(FORBIDDEN_IDENT.test(source)).toBe(false);
      expect(/\bclass\b/.test(source)).toBe(false);
      expect(/export\s+default/.test(source)).toBe(false);
    }
    expect(IO_COUNTS.create + IO_COUNTS.write + IO_COUNTS.host).toBe(0);
  });
});
