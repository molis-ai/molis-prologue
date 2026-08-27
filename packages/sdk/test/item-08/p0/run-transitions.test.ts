import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { decodeAgentDomainCommandV1 } from "../../../src/agent/core/domain/control-command.js";
import { transitionAgentV1 } from "../../../src/agent/core/domain/lifecycle.js";
import {
  createAgentRunV1,
  decodeAgentRunRecordV1,
  projectAgentRunV1,
} from "../../../src/agent/core/domain/run.js";
import { decodeAgentTurnRecordV1, projectAgentTurnV1 } from "../../../src/agent/core/domain/turn.js";

type Family =
  | "create"
  | "decode-run"
  | "decode-command"
  | "project-run"
  | "project-turn"
  | "transition";

type FixtureCase = Readonly<{
  readonly id: string;
  readonly family: Family;
  readonly input: unknown;
  readonly expected: unknown;
}>;

type Fixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-08-001";
  readonly contractVersion: 1;
  readonly cases: readonly FixtureCase[];
}>;

const FAMILIES = Object.freeze([
  "create",
  "decode-run",
  "decode-command",
  "project-run",
  "project-turn",
  "transition",
] as const);

const RUN_STATES = Object.freeze([
  "prepared",
  "running",
  "waiting-input",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);

const TURN_STATES = Object.freeze([
  "prepared",
  "model-dispatched",
  "receiving",
  "awaiting-tools",
  "committing",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);

const PUBLIC_KINDS = Object.freeze([
  "start",
  "continue",
  "continue-pending",
  "steer",
  "stop",
  "pause",
  "resume",
  "retry",
] as const);

const LIFECYCLE_KINDS = Object.freeze([
  "activate-turn",
  "mark-model-dispatched",
  "mark-receiving",
  "mark-awaiting-tools",
  "mark-committing",
  "enter-waiting-input",
  "settle-turn",
  "mark-unknown",
  "commit-control",
] as const);

const EXTERNAL_OUTCOMES = Object.freeze([
  "none",
  "not-dispatched",
  "known-in-flight",
  "unknown",
] as const);

const FIXTURE_URL = new URL("../../fixtures/item-08/run-transitions.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

function exactKeys(input: object): readonly PropertyKey[] {
  return Reflect.ownKeys(input);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function assertFixtureShape(fixture: Fixture): void {
  if (
    JSON.stringify(exactKeys(fixture)) !== JSON.stringify(["schemaVersion", "fixtureId", "contractVersion", "cases"]) ||
    fixture.schemaVersion !== 1 ||
    fixture.fixtureId !== "FX-ITEM-08-001" ||
    fixture.contractVersion !== 1 ||
    !Array.isArray(fixture.cases)
  ) {
    throw new Error("invalid FX-ITEM-08-001 root");
  }
  for (const row of fixture.cases) {
    if (
      JSON.stringify(exactKeys(row)) !== JSON.stringify(["id", "family", "input", "expected"]) ||
      !(FAMILIES as readonly string[]).includes(row.family)
    ) {
      throw new Error(`invalid FX-ITEM-08-001 case ${String(row.id)}`);
    }
  }
}

assertFixtureShape(FIXTURE);

function summarizeAfter(record: Record<string, unknown>): Record<string, unknown> {
  const turns = Array.isArray(record.turns) ? record.turns : [];
  const after: Record<string, unknown> = {
    state: record.state,
    revision: record.revision,
    turns: turns.map((turn) => {
      const item = turn as Record<string, unknown>;
      const row: Record<string, unknown> = {
        id: item.id,
        revision: item.revision,
        ordinal: item.ordinal,
        state: item.state,
      };
      if (item.retryEligible !== undefined) {
        row.retryEligible = item.retryEligible;
      }
      return row;
    }),
  };
  if (record.activeTurnId !== undefined) {
    after.activeTurnId = record.activeTurnId;
  }
  if (record.controlRequest !== undefined) {
    after.controlRequest = record.controlRequest;
  }
  if (record.waitingInputKey !== undefined) {
    after.waitingInputKey = record.waitingInputKey;
  }
  if (record.lastCommand !== undefined) {
    after.lastCommand = record.lastCommand;
  }
  return after;
}

function summarizeTransition(result: unknown): unknown {
  if (!isRecord(result)) {
    return result;
  }
  if (result.status === "error") {
    const error: Record<string, unknown> = { status: "error", code: result.code };
    if (result.currentRevision !== undefined) {
      error.currentRevision = result.currentRevision;
    }
    if (result.reason !== undefined) {
      error.reason = result.reason;
    }
    return error;
  }
  if (result.status !== "ok" || !isRecord(result.value)) {
    return result;
  }
  const value = result.value;
  if (value.status === "steer-eligible") {
    return {
      status: "ok",
      value: {
        status: "steer-eligible",
        write: false,
        beforeRef: value.beforeRef,
        turnRef: value.turnRef,
      },
    };
  }
  if (!isRecord(value.after)) {
    return result;
  }
  return {
    status: "ok",
    value: {
      status: value.status,
      write: value.write,
      beforeRef: value.beforeRef,
      after: summarizeAfter(value.after),
    },
  };
}

function summarizeCreate(result: unknown): unknown {
  if (!isRecord(result)) {
    return result;
  }
  if (result.status === "error") {
    return { status: "error", code: result.code };
  }
  if (result.status !== "ok" || !isRecord(result.value)) {
    return result;
  }
  const value = result.value;
  return {
    status: "ok",
    value: {
      ref: value.ref,
      sessionRef: value.sessionRef,
      operationRef: value.operationRef,
      resolutionReceiptRef: value.resolutionReceiptRef,
      mode: value.mode,
      state: value.state,
      revision: value.revision,
      turns: summarizeAfter(value).turns,
      createdAtMs: value.createdAtMs,
      updatedAtMs: value.updatedAtMs,
      ...(value.lastCommand !== undefined ? { lastCommand: value.lastCommand } : {}),
    },
  };
}

function summarizeDecodeRun(result: unknown): unknown {
  if (!isRecord(result)) {
    return result;
  }
  if (result.status === "error") {
    return { status: "error", code: result.code };
  }
  if (result.status !== "ok" || !isRecord(result.value)) {
    return result;
  }
  return {
    status: "ok",
    value: summarizeAfter(result.value),
  };
}

function runFixtureCase(row: FixtureCase): unknown {
  if (row.family === "create") {
    return summarizeCreate(createAgentRunV1(row.input));
  }
  if (row.family === "decode-run") {
    return summarizeDecodeRun(decodeAgentRunRecordV1(row.input));
  }
  if (row.family === "decode-command") {
    const decoded = decodeAgentDomainCommandV1(row.input);
    if (decoded.status === "error") {
      return { status: "error", code: decoded.code };
    }
    return { status: "ok", value: { kind: decoded.value.kind } };
  }
  if (row.family === "project-run") {
    return projectAgentRunV1(row.input);
  }
  if (row.family === "project-turn") {
    return projectAgentTurnV1(row.input);
  }
  return summarizeTransition(transitionAgentV1(row.input));
}

function expectRecursivelyFrozen(input: unknown, seen = new Set<object>()): void {
  if (typeof input !== "object" || input === null || seen.has(input)) {
    return;
  }
  seen.add(input);
  expect(Object.isFrozen(input)).toBe(true);
  for (const ownKey of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
    expect(descriptor).toBeDefined();
    expect("value" in (descriptor ?? {})).toBe(true);
    if (descriptor && "value" in descriptor) {
      expectRecursivelyFrozen(descriptor.value, seen);
    }
  }
}

function transitionInputOf(row: FixtureCase): Record<string, unknown> | undefined {
  if (row.family !== "transition" || !isRecord(row.input)) {
    return undefined;
  }
  return row.input;
}

function publicCoverage(cases: readonly FixtureCase[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const row of cases) {
    const input = transitionInputOf(row);
    if (!input || !isRecord(input.command) || !isRecord(input.record)) {
      continue;
    }
    const kind = input.command.kind;
    const state = input.record.state;
    if (typeof kind !== "string" || typeof state !== "string") {
      continue;
    }
    if (!(PUBLIC_KINDS as readonly string[]).includes(kind)) {
      continue;
    }
    const key = `${state}::${kind}`;
    if (!seen.has(key)) {
      seen.set(key, row.id);
    }
  }
  return seen;
}

function lifecycleCoverage(cases: readonly FixtureCase[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const row of cases) {
    const input = transitionInputOf(row);
    if (!input || !isRecord(input.command) || !isRecord(input.record)) {
      continue;
    }
    const kind = input.command.kind;
    if (typeof kind !== "string" || !(LIFECYCLE_KINDS as readonly string[]).includes(kind)) {
      continue;
    }
    const turns = Array.isArray(input.record.turns) ? input.record.turns : [];
    const activeTurnId = input.record.activeTurnId;
    const active = typeof activeTurnId === "string"
      ? turns.find((turn) => isRecord(turn) && turn.id === activeTurnId)
      : turns[turns.length - 1];
    const turnState = isRecord(active) && typeof active.state === "string" ? active.state : undefined;
    if (!turnState) {
      continue;
    }
    const key = `${turnState}::${kind}`;
    if (!seen.has(key)) {
      seen.set(key, row.id);
    }
  }
  return seen;
}

function runningVariants(cases: readonly FixtureCase[]): {
  outcomes: Set<string>;
  active: boolean;
  idle: boolean;
} {
  const outcomes = new Set<string>();
  let active = false;
  let idle = false;
  for (const row of cases) {
    const input = transitionInputOf(row);
    if (!input || !isRecord(input.record) || input.record.state !== "running" || !isRecord(input.facts)) {
      continue;
    }
    const outcome = input.facts.externalOutcome;
    if (typeof outcome === "string") {
      outcomes.add(outcome);
    }
    if (typeof input.record.activeTurnId === "string") {
      active = true;
    } else {
      idle = true;
    }
  }
  return { outcomes, active, idle };
}

const FP_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function ref(kind: string, id: string, revision: number): Record<string, unknown> {
  return { kind, id, revision };
}

function facts(expectedRevision: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nowMs: 2000,
    commandFingerprint: extra.commandFingerprint ?? FP_A,
    expectedRevision,
    resolutionCommitted: extra.resolutionCommitted ?? true,
    externalOutcome: extra.externalOutcome ?? "none",
    ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== "commandFingerprint" && key !== "resolutionCommitted" && key !== "externalOutcome")),
  };
}

function turnRecord(state: string, revision: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const item: Record<string, unknown> = {
    schemaVersion: 1,
    id: extra.id ?? "turn-1",
    revision,
    ordinal: extra.ordinal ?? 1,
    state,
    resolutionCommitted: true,
    createdAtMs: 1000,
    updatedAtMs: extra.updatedAtMs ?? (revision === 1 ? 1000 : 1500),
  };
  if (extra.retryEligible !== undefined) {
    item.retryEligible = extra.retryEligible;
  }
  return item;
}

function runRecord(
  state: string,
  revision: number,
  turns: readonly Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    schemaVersion: 1,
    ref: ref("agent-run", "run-1", revision),
    sessionRef: ref("session", "session-1", 1),
    operationRef: ref("operation", "op-1", 1),
    resolutionReceiptRef: ref("agent-resolution-receipt", "res-1", 1),
    mode: "build",
    state,
    revision,
    turns,
    createdAtMs: 1000,
    updatedAtMs: extra.updatedAtMs ?? (revision === 1 ? 1000 : 1500),
  };
  if (extra.activeTurnId) {
    record.activeTurnId = extra.activeTurnId;
  }
  if (extra.controlRequest) {
    record.controlRequest = extra.controlRequest;
  }
  if (extra.waitingInputKey) {
    record.waitingInputKey = extra.waitingInputKey;
  }
  if (extra.lastCommand) {
    record.lastCommand = extra.lastCommand;
  }
  return record;
}

function publicCommand(kind: string, revision: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const runRef = ref("agent-run", "run-1", revision);
  if (kind === "start") {
    return {
      kind: "start",
      runId: "run-1",
      sessionRef: ref("session", "session-1", 1),
      operationRef: ref("operation", "op-1", 1),
      resolutionReceiptRef: ref("agent-resolution-receipt", "res-1", 1),
      mode: "build",
      idempotencyKey: "key-1",
    };
  }
  if (kind === "continue") {
    return { kind, runRef, idempotencyKey: "key-1", turnId: extra.turnId ?? "turn-2" };
  }
  if (kind === "continue-pending") {
    if (extra.pendingKind === "committed-observations") {
      return {
        kind,
        runRef,
        idempotencyKey: "key-1",
        pendingKind: "committed-observations",
        observationRefs: [ref("tool-observation", "obs-1", 1)],
      };
    }
    return {
      kind,
      runRef,
      idempotencyKey: "key-1",
      pendingKind: "resolved-input",
      responseReceiptRef: ref("response-receipt", "resp-1", 1),
    };
  }
  if (kind === "steer") {
    return { kind, runRef, idempotencyKey: "key-1" };
  }
  if (kind === "retry") {
    return {
      kind,
      runRef,
      idempotencyKey: "key-1",
      failedTurnRef: ref("agent-turn", "turn-1", typeof extra.failedRev === "number" ? extra.failedRev : 3),
      turnId: "turn-2",
    };
  }
  return { kind, runRef, idempotencyKey: "key-1" };
}

function recordForRunState(state: (typeof RUN_STATES)[number]): Record<string, unknown> {
  if (state === "prepared") {
    return runRecord("prepared", 1, [turnRecord("prepared", 1)], { updatedAtMs: 1000 });
  }
  if (state === "running") {
    return runRecord("running", 3, [turnRecord("receiving", 2)], { activeTurnId: "turn-1" });
  }
  if (state === "waiting-input") {
    return runRecord("waiting-input", 4, [turnRecord("receiving", 2)], {
      activeTurnId: "turn-1",
      waitingInputKey: "wait-1",
      updatedAtMs: 1600,
    });
  }
  if (state === "paused") {
    return runRecord("paused", 4, [turnRecord("receiving", 2)], { updatedAtMs: 1600 });
  }
  if (state === "failed") {
    return runRecord("failed", 4, [turnRecord("failed", 3, { retryEligible: true, updatedAtMs: 1600 })], {
      updatedAtMs: 1600,
    });
  }
  if (state === "completed") {
    return runRecord("completed", 4, [turnRecord("completed", 3, { updatedAtMs: 1600 })], { updatedAtMs: 1600 });
  }
  if (state === "cancelled") {
    return runRecord("cancelled", 4, [turnRecord("cancelled", 3, { updatedAtMs: 1600 })], { updatedAtMs: 1600 });
  }
  return runRecord("reconciliation-required", 4, [turnRecord("reconciliation-required", 3, { updatedAtMs: 1600 })], {
    updatedAtMs: 1600,
  });
}

function recordForTurnState(state: (typeof TURN_STATES)[number]): Record<string, unknown> {
  if (state === "prepared") {
    return runRecord("prepared", 1, [turnRecord("prepared", 1)], { updatedAtMs: 1000 });
  }
  if (state === "model-dispatched") {
    return runRecord("running", 3, [turnRecord("model-dispatched", 2)], { activeTurnId: "turn-1" });
  }
  if (state === "receiving") {
    return runRecord("running", 3, [turnRecord("receiving", 2)], { activeTurnId: "turn-1" });
  }
  if (state === "awaiting-tools") {
    return runRecord("running", 3, [turnRecord("awaiting-tools", 2)], { activeTurnId: "turn-1" });
  }
  if (state === "committing") {
    return runRecord("running", 3, [turnRecord("committing", 2)], { activeTurnId: "turn-1" });
  }
  if (state === "completed") {
    return runRecord("running", 4, [turnRecord("completed", 3, { updatedAtMs: 1600 })], { updatedAtMs: 1600 });
  }
  if (state === "failed") {
    return runRecord("failed", 4, [turnRecord("failed", 3, { retryEligible: true, updatedAtMs: 1600 })], {
      updatedAtMs: 1600,
    });
  }
  if (state === "cancelled") {
    return runRecord("cancelled", 4, [turnRecord("cancelled", 3, { updatedAtMs: 1600 })], { updatedAtMs: 1600 });
  }
  return runRecord("reconciliation-required", 4, [turnRecord("reconciliation-required", 3, { updatedAtMs: 1600 })], {
    updatedAtMs: 1600,
  });
}

function lifecycleCommand(kind: string): Record<string, unknown> {
  if (kind === "enter-waiting-input") {
    return { kind, waitingInputKey: "wait-1" };
  }
  if (kind === "settle-turn") {
    return { kind, outcome: "completed" };
  }
  return { kind };
}

function publicFactsFor(state: string, revision: number): Record<string, unknown> {
  if (state === "paused") {
    return facts(revision, { revalidationPassed: true });
  }
  if (state === "failed") {
    return facts(revision, { retryable: true, allEffectsKnownTerminal: true, budgetReservable: true });
  }
  if (state === "waiting-input") {
    return facts(revision, { openRequestMatched: true });
  }
  return facts(revision);
}

function resultCode(result: unknown): string {
  if (!isRecord(result)) {
    return "not-object";
  }
  if (result.status === "error") {
    return String(result.code);
  }
  if (result.status === "ok" && isRecord(result.value)) {
    return String(result.value.status);
  }
  return "unknown";
}

const PUBLIC_CELL: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  prepared: {
    start: "INVALID_RUN_TRANSITION",
    continue: "RUN_NOT_CONTINUABLE",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "applied",
    pause: "INVALID_RUN_TRANSITION",
    resume: "INVALID_RUN_TRANSITION",
    retry: "INVALID_RUN_TRANSITION",
  },
  running: {
    start: "INVALID_RUN_TRANSITION",
    continue: "TURN_ALREADY_ACTIVE",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "steer-eligible",
    stop: "applied",
    pause: "applied",
    resume: "INVALID_RUN_TRANSITION",
    retry: "INVALID_RUN_TRANSITION",
  },
  "waiting-input": {
    start: "INVALID_RUN_TRANSITION",
    continue: "CONTINUE_INPUT_INVALID",
    "continue-pending": "applied",
    steer: "RUN_NOT_RUNNING",
    stop: "applied",
    pause: "applied",
    resume: "INVALID_RUN_TRANSITION",
    retry: "INVALID_RUN_TRANSITION",
  },
  paused: {
    start: "INVALID_RUN_TRANSITION",
    continue: "INVALID_RUN_TRANSITION",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "applied",
    pause: "no_change",
    resume: "applied",
    retry: "INVALID_RUN_TRANSITION",
  },
  completed: {
    start: "INVALID_RUN_TRANSITION",
    continue: "INVALID_RUN_TRANSITION",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "no_change",
    pause: "INVALID_RUN_TRANSITION",
    resume: "INVALID_RUN_TRANSITION",
    retry: "INVALID_RUN_TRANSITION",
  },
  failed: {
    start: "INVALID_RUN_TRANSITION",
    continue: "INVALID_RUN_TRANSITION",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "no_change",
    pause: "INVALID_RUN_TRANSITION",
    resume: "INVALID_RUN_TRANSITION",
    retry: "applied",
  },
  cancelled: {
    start: "INVALID_RUN_TRANSITION",
    continue: "INVALID_RUN_TRANSITION",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "no_change",
    pause: "INVALID_RUN_TRANSITION",
    resume: "INVALID_RUN_TRANSITION",
    retry: "INVALID_RUN_TRANSITION",
  },
  "reconciliation-required": {
    start: "INVALID_RUN_TRANSITION",
    continue: "INVALID_RUN_TRANSITION",
    "continue-pending": "CONTINUE_INPUT_INVALID",
    steer: "RUN_NOT_RUNNING",
    stop: "no_change",
    pause: "INVALID_RUN_TRANSITION",
    resume: "INVALID_RUN_TRANSITION",
    retry: "RETRY_RECONCILIATION_REQUIRED",
  },
};

function lifecycleCell(turnState: string, kind: string): string {
  if (kind === "activate-turn") {
    return turnState === "prepared" ? "applied" : "INVALID_RUN_TRANSITION";
  }
  if (kind === "mark-model-dispatched") {
    if (turnState === "model-dispatched") {
      return "no_change";
    }
    return "INVALID_RUN_TRANSITION";
  }
  if (kind === "mark-receiving") {
    if (turnState === "model-dispatched") {
      return "applied";
    }
    if (turnState === "receiving") {
      return "no_change";
    }
    return "INVALID_RUN_TRANSITION";
  }
  if (kind === "mark-awaiting-tools") {
    if (turnState === "receiving") {
      return "applied";
    }
    if (turnState === "awaiting-tools") {
      return "no_change";
    }
    return "INVALID_RUN_TRANSITION";
  }
  if (kind === "mark-committing") {
    if (turnState === "receiving" || turnState === "awaiting-tools") {
      return "applied";
    }
    if (turnState === "committing") {
      return "no_change";
    }
    return "INVALID_RUN_TRANSITION";
  }
  if (kind === "enter-waiting-input") {
    return turnState === "receiving" || turnState === "awaiting-tools"
      ? "applied"
      : "INVALID_RUN_TRANSITION";
  }
  if (kind === "settle-turn") {
    if (turnState === "committing") {
      return "applied";
    }
    if (turnState === "completed") {
      return "no_change";
    }
    return "INVALID_RUN_TRANSITION";
  }
  if (kind === "mark-unknown") {
    if (turnState === "reconciliation-required") {
      return "no_change";
    }
    if (
      turnState === "model-dispatched" ||
      turnState === "receiving" ||
      turnState === "awaiting-tools" ||
      turnState === "committing"
    ) {
      return "applied";
    }
    return "INVALID_RUN_TRANSITION";
  }
  return "INVALID_RUN_TRANSITION";
}

describe("CTR-ITEM-08-003 Run/Turn/control pure reducer", () => {
  for (const row of FIXTURE.cases) {
    it(`fixture ${row.family} ${row.id}`, () => {
      const actual = runFixtureCase(row);
      expect(actual).toEqual(row.expected);
      expectRecursivelyFrozen(
        row.family === "create"
          ? createAgentRunV1(row.input)
          : row.family === "decode-run"
          ? decodeAgentRunRecordV1(row.input)
          : row.family === "decode-command"
          ? decodeAgentDomainCommandV1(row.input)
          : row.family === "project-run"
          ? projectAgentRunV1(row.input)
          : row.family === "project-turn"
          ? projectAgentTurnV1(row.input)
          : transitionAgentV1(row.input),
      );
    });
  }

  it("covers the public 8x8 matrix by closed-set enumeration", () => {
    const seen = publicCoverage(FIXTURE.cases);
    for (const state of RUN_STATES) {
      for (const kind of PUBLIC_KINDS) {
        const record = recordForRunState(state);
        const input = {
          record,
          command: publicCommand(kind, Number(record.revision)),
          facts: publicFactsFor(state, Number(record.revision)),
        };
        const actual = resultCode(transitionAgentV1(input));
        const row = PUBLIC_CELL[state];
        const expected = row === undefined ? undefined : row[kind];
        expect(expected, `${state} x ${kind} cell`).toBeDefined();
        expect(actual, `${state} x ${kind}`).toBe(expected);
        seen.set(`${state}::${kind}`, `enum-${state}-${kind}`);
      }
    }
    for (const state of RUN_STATES) {
      for (const kind of PUBLIC_KINDS) {
        expect(seen.has(`${state}::${kind}`), `missing public cell ${state} x ${kind}`).toBe(true);
      }
    }
  });

  it("covers the lifecycle matrix by closed-set enumeration", () => {
    const seen = lifecycleCoverage(FIXTURE.cases);
    for (const state of TURN_STATES) {
      for (const kind of LIFECYCLE_KINDS) {
        const record = recordForTurnState(state);
        const input = {
          record,
          command: lifecycleCommand(kind),
          facts: facts(Number(record.revision)),
        };
        const actual = resultCode(transitionAgentV1(input));
        expect(actual, `${state} x ${kind}`).toBe(lifecycleCell(state, kind));
        seen.set(`${state}::${kind}`, `enum-${state}-${kind}`);
      }
    }
    for (const state of TURN_STATES) {
      for (const kind of LIFECYCLE_KINDS) {
        expect(seen.has(`${state}::${kind}`), `missing lifecycle cell ${state} x ${kind}`).toBe(true);
      }
    }
  });

  it("covers running externalOutcome and active-turn variants", () => {
    const idle = runRecord("running", 4, [turnRecord("completed", 3, { updatedAtMs: 1600 })], { updatedAtMs: 1600 });
    expect(resultCode(transitionAgentV1({
      record: idle,
      command: publicCommand("continue", 4),
      facts: facts(4),
    }))).toBe("applied");
    expect(resultCode(transitionAgentV1({
      record: idle,
      command: publicCommand("steer", 4),
      facts: facts(4),
    }))).toBe("TURN_NOT_ACTIVE");
    const active = recordForRunState("running");
    const outcomes = {
      none: "applied",
      "not-dispatched": "applied",
      "known-in-flight": "applied",
      unknown: "applied",
    } as const;
    for (const outcome of EXTERNAL_OUTCOMES) {
      const stop = transitionAgentV1({
        record: active,
        command: publicCommand("stop", 3),
        facts: facts(3, { externalOutcome: outcome }),
      });
      expect(resultCode(stop), `stop ${outcome}`).toBe(outcomes[outcome]);
      if (stop.status === "ok" && stop.value.status === "applied") {
        if (outcome === "unknown") {
          expect(stop.value.after.state).toBe("reconciliation-required");
        } else if (outcome === "known-in-flight") {
          expect(stop.value.after.state).toBe("running");
          expect(stop.value.after.controlRequest).toBe("cancellation-requested");
        } else {
          expect(stop.value.after.state).toBe("cancelled");
        }
      }
      const pause = transitionAgentV1({
        record: active,
        command: publicCommand("pause", 3),
        facts: facts(3, { externalOutcome: outcome }),
      });
      expect(resultCode(pause), `pause ${outcome}`).toBe("applied");
      if (pause.status === "ok" && pause.value.status === "applied") {
        if (outcome === "unknown") {
          expect(pause.value.after.state).toBe("reconciliation-required");
        } else if (outcome === "known-in-flight") {
          expect(pause.value.after.controlRequest).toBe("pause-requested");
        } else {
          expect(pause.value.after.state).toBe("paused");
        }
      }
    }
    expect(resultCode(transitionAgentV1({
      record: runRecord("running", 2, [turnRecord("prepared", 1)], { activeTurnId: "turn-1", updatedAtMs: 1200 }),
      command: publicCommand("steer", 2),
      facts: facts(2),
    }))).toBe("TURN_NOT_ACTIVE");
    expect(resultCode(transitionAgentV1({
      record: runRecord("running", 3, [turnRecord("awaiting-tools", 2)], { activeTurnId: "turn-1" }),
      command: publicCommand("steer", 3),
      facts: facts(3),
    }))).toBe("steer-eligible");
    const variants = runningVariants([
      ...FIXTURE.cases,
      {
        id: "enum-running-unknown-stop",
        family: "transition",
        input: { record: active, command: publicCommand("stop", 3), facts: facts(3, { externalOutcome: "unknown" }) },
        expected: {},
      },
      {
        id: "enum-running-idle-continue",
        family: "transition",
        input: { record: idle, command: publicCommand("continue", 4), facts: facts(4) },
        expected: {},
      },
    ]);
    for (const outcome of EXTERNAL_OUTCOMES) {
      expect(variants.outcomes.has(outcome), `missing running externalOutcome ${outcome}`).toBe(true);
    }
    expect(variants.active).toBe(true);
    expect(variants.idle).toBe(true);
  });

  it("rejects getters without reading them", () => {
    let reads = 0;
    const input: Record<string, unknown> = {
      sessionRef: { kind: "session", id: "session-1", revision: 1 },
      operationRef: { kind: "operation", id: "op-1", revision: 1 },
      resolutionReceiptRef: { kind: "agent-resolution-receipt", id: "res-1", revision: 1 },
      mode: "build",
      nowMs: 1,
      resolutionCommitted: true,
    };
    Object.defineProperty(input, "runId", {
      enumerable: true,
      get() {
        reads += 1;
        throw new Error("raw-run-secret");
      },
    });
    expect(createAgentRunV1(input)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
    expect(reads).toBe(0);
  });

  it("settles throwing and revoked proxies as closed errors", () => {
    const throwing = new Proxy({}, {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    });
    expect(() => createAgentRunV1(throwing)).not.toThrow();
    expect(() => decodeAgentRunRecordV1(throwing)).not.toThrow();
    expect(() => decodeAgentTurnRecordV1(throwing)).not.toThrow();
    expect(() => decodeAgentDomainCommandV1(throwing)).not.toThrow();
    expect(() => projectAgentRunV1(throwing)).not.toThrow();
    expect(() => projectAgentTurnV1(throwing)).not.toThrow();
    expect(() => transitionAgentV1(throwing)).not.toThrow();
    expect(JSON.stringify(transitionAgentV1(throwing))).not.toContain("raw-proxy-secret");
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    expect(createAgentRunV1(revocable.proxy)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
    expect(transitionAgentV1(revocable.proxy)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
  });

  it("rejects more than 256 turns without dispatching on caseId", () => {
    const turns = Array.from({ length: 257 }, (_, index) => ({
      schemaVersion: 1,
      id: `turn-${index + 1}`,
      revision: 1,
      ordinal: index + 1,
      state: "prepared",
      resolutionCommitted: true,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    }));
    expect(decodeAgentRunRecordV1({
      schemaVersion: 1,
      ref: { kind: "agent-run", id: "run-1", revision: 1 },
      sessionRef: { kind: "session", id: "session-1", revision: 1 },
      operationRef: { kind: "operation", id: "op-1", revision: 1 },
      resolutionReceiptRef: { kind: "agent-resolution-receipt", id: "res-1", revision: 1 },
      mode: "build",
      state: "prepared",
      revision: 1,
      turns,
      createdAtMs: 1000,
      updatedAtMs: 1000,
    })).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
  });

  it("rejects symbol, inherited, and null-prototype command envelopes", () => {
    const withSymbol = { kind: "stop" };
    Object.defineProperty(withSymbol, Symbol("hidden"), { enumerable: true, value: "nope" });
    expect(decodeAgentDomainCommandV1(withSymbol)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
    const inherited = Object.create({ kind: "stop", runRef: { kind: "agent-run", id: "run-1", revision: 1 }, idempotencyKey: "key-1" });
    expect(decodeAgentDomainCommandV1(inherited)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
    const nullProto = Object.assign(Object.create(null), { kind: "stop" });
    expect(decodeAgentDomainCommandV1(nullProto)).toEqual({ status: "error", code: "AGENT_COMMAND_INVALID" });
  });

  it("detaches create and transition output from later caller mutation", () => {
    const sessionRef = { kind: "session", id: "session-before", revision: 1 };
    const created = createAgentRunV1({
      runId: "run-detached",
      sessionRef,
      operationRef: { kind: "operation", id: "op-1", revision: 1 },
      resolutionReceiptRef: { kind: "agent-resolution-receipt", id: "res-1", revision: 1 },
      mode: "build",
      nowMs: 10,
      resolutionCommitted: true,
    });
    expect(created.status).toBe("ok");
    sessionRef.id = "session-after";
    if (created.status !== "ok") {
      throw new Error("expected create success");
    }
    expect(created.value.sessionRef.id).toBe("session-before");
    expect(created.value.sessionRef).not.toBe(sessionRef);

    const record = { ...created.value } as Record<string, unknown>;
    const transitioned = transitionAgentV1({
      record,
      command: { kind: "activate-turn" },
      facts: {
        nowMs: 11,
        commandFingerprint: FP_A,
        expectedRevision: 1,
        resolutionCommitted: true,
        externalOutcome: "none",
      },
    });
    expect(transitioned.status).toBe("ok");
    record.state = "failed";
    if (transitioned.status !== "ok" || transitioned.value.status !== "applied") {
      throw new Error("expected activate");
    }
    expect(transitioned.value.after.state).toBe("running");
    expect(transitioned.value.after).not.toBe(created.value);
  });

  it("recomputes the same literal input byte-equivalently", () => {
    const row = FIXTURE.cases.find((item) => item.id === "pub-running-stop");
    if (!row) {
      throw new Error("missing pub-running-stop");
    }
    const first = runFixtureCase(row);
    const second = runFixtureCase(row);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first).toEqual(row.expected);
  });

  it("computes concurrent stop and continue proposals without selecting a winner", () => {
    const record = {
      schemaVersion: 1,
      ref: { kind: "agent-run", id: "run-1", revision: 4 },
      sessionRef: { kind: "session", id: "session-1", revision: 1 },
      operationRef: { kind: "operation", id: "op-1", revision: 1 },
      resolutionReceiptRef: { kind: "agent-resolution-receipt", id: "res-1", revision: 1 },
      mode: "build",
      state: "running",
      revision: 4,
      turns: [{
        schemaVersion: 1,
        id: "turn-1",
        revision: 3,
        ordinal: 1,
        state: "completed",
        resolutionCommitted: true,
        createdAtMs: 1000,
        updatedAtMs: 1600,
      }],
      createdAtMs: 1000,
      updatedAtMs: 1600,
    };
    const facts = {
      nowMs: 2000,
      commandFingerprint: FP_A,
      expectedRevision: 4,
      resolutionCommitted: true,
      externalOutcome: "none",
    };
    const stop = transitionAgentV1({
      record,
      command: {
        kind: "stop",
        runRef: { kind: "agent-run", id: "run-1", revision: 4 },
        idempotencyKey: "stop-key",
      },
      facts,
    });
    const cont = transitionAgentV1({
      record,
      command: {
        kind: "continue",
        runRef: { kind: "agent-run", id: "run-1", revision: 4 },
        idempotencyKey: "continue-key",
        turnId: "turn-2",
      },
      facts,
    });
    expect(stop.status).toBe("ok");
    expect(cont.status).toBe("ok");
    if (stop.status !== "ok" || cont.status !== "ok") {
      throw new Error("expected two proposals");
    }
    expect(stop.value.status === "applied" || stop.value.status === "no_change").toBe(true);
    expect(cont.value.status === "applied" || cont.value.status === "no_change").toBe(true);
    if ((stop.value.status === "applied" || stop.value.status === "no_change") &&
      (cont.value.status === "applied" || cont.value.status === "no_change")) {
      expect(stop.value.beforeRef).toEqual(cont.value.beforeRef);
      expect(stop.value.beforeRef).toEqual({ kind: "agent-run", id: "run-1", revision: 4 });
      expect(stop.value).not.toBe(cont.value);
    }
  });
});
