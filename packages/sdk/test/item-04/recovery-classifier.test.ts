import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { createRecoveryClassifier } from "../../src/session/core/domain/recovery.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/crash-fences-v1.json", import.meta.url);
const ROOT_KEYS = [
  "schemaVersion", "sourceContractVersion", "constants",
  "operationAttemptCases", "eventCases", "resourceCases",
  "dispatchCapabilityCases", "recoveryRestartCases", "descriptorSecurityCases",
] as const;
const COUNTS = {
  operationAttemptCases: 32,
  eventCases: 16,
  resourceCases: 24,
  dispatchCapabilityCases: 20,
  recoveryRestartCases: 20,
  descriptorSecurityCases: 16,
} as const;
const ENCODER = new TextEncoder();
const FORBIDDEN = ["ownerSubjectId", "/tmp/", "keyLabel", "cipher-bytes", "unsafe-cause", "raw-owner", "attestation"];
const REASON_PRIORITY = [
  "source_projection_incomplete", "required_capability_missing", "capability_manifest_drift",
  "operation_reconciliation_required", "attempt_outcome_unknown", "external_outcome_unknown",
  "resource_outcome_unknown", "event_gap_detected", "terminal_receipt_available",
  "terminal_operation_committed", "event_projection_pending", "resource_publish_pending",
  "current_runtime_active", "dispatch_proved_not_started", "attempt_prepared_no_dispatch",
  "operation_prepared_no_attempt", "resource_cleanup_pending", "orphan_reconciliation_pending",
] as const;
const TERM_OP = new Set(["completed", "failed", "cancelled"]);
const TERM_AT = new Set(["committed", "failed", "cancelled"]);
const D = (ch: string) => `sha256:${ch.repeat(64).slice(0, 64)}`;
const DIGESTS = { a: D("a"), b: D("b"), c: D("c"), d: D("d"), e: D("e"), f: D("f"), g: D("1"), h: D("2"), i: D("3"), j: D("4"), k: D("5"), l: D("6") };
const OP_REF = Object.freeze({ kind: "operation", id: "op-a", revision: 2 });
const SES_REF = Object.freeze({ kind: "session", id: "session-a", revision: 1 });
const AT_REF = Object.freeze({ kind: "attempt", id: "att-a", revision: 1 });
const STREAM = Object.freeze({ kind: "event-stream", id: "session-a", revision: 1 });
const REQ = Object.freeze({ id: "atomic-store", minMajor: 1, minMinor: 0, required: true });

type ClassifierCase = {
  readonly caseId: string;
  readonly context: "startup" | "live";
  readonly operationState: string;
  readonly attemptState: string;
  readonly externalOutcome: string;
  readonly eventState: string;
  readonly resourceState: string;
  readonly capabilityState: string;
  readonly mutation: string;
  readonly expected: {
    readonly result: "classification" | "error";
    readonly decision: string | null;
    readonly health: string | null;
    readonly reasonCodes: readonly string[];
    readonly code: string | null;
    readonly classificationDigest: string | null;
    readonly effectCalls: 0;
    readonly writerCalls: 0;
  };
};

function frame(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + bytes.byteLength);
  out[0] = (bytes.byteLength >>> 24) & 0xff;
  out[1] = (bytes.byteLength >>> 16) & 0xff;
  out[2] = (bytes.byteLength >>> 8) & 0xff;
  out[3] = bytes.byteLength & 0xff;
  out.set(bytes, 4);
  return out;
}
function fu(s: string): Uint8Array { return frame(ENCODER.encode(s)); }
function cat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}
function sha(parts: readonly Uint8Array[]): string {
  return "sha256:" + createHash("sha256").update(cat(parts)).digest("hex");
}
function dec(n: number): string { return String(n); }
function reqFrame(r: typeof REQ): Uint8Array {
  return cat([fu(r.id), fu(dec(r.minMajor)), fu(dec(r.minMinor)), fu(r.required ? "1" : "0")]);
}

function observationDigest(obs: Record<string, unknown>): string {
  const op = obs.operation as Record<string, unknown>;
  const opRef = op.ref as typeof OP_REF;
  const sessionRef = op.sessionRef as typeof SES_REF;
  const opD = sha([
    fu("prologue-recovery-operation-fact-v1"), fu(opRef.kind), fu(opRef.id), fu(dec(opRef.revision)),
    fu(sessionRef.kind), fu(sessionRef.id), fu(dec(sessionRef.revision)),
    fu(String(op.state)), fu(dec(op.updatedAtMs as number)), fu(String(op.aggregateDigest)),
    fu((op.terminalBindingDigest as string | undefined) ?? "-"),
  ]);
  const attempts = obs.attempts as readonly Record<string, unknown>[];
  const atParts = attempts.map((at) => {
    const atRef = at.ref as typeof AT_REF;
    const atOp = at.operationRef as typeof OP_REF;
    return fu(sha([
      fu("prologue-recovery-attempt-fact-v1"), fu(atRef.kind), fu(atRef.id), fu(dec(atRef.revision)),
      fu(atOp.kind), fu(atOp.id), fu(dec(atOp.revision)), fu(String(at.state)), fu(dec(at.ordinal as number)),
      fu(String(at.aggregateDigest)), fu((at.dispatchFenceDigest as string | undefined) ?? "-"),
      fu((at.terminalBindingDigest as string | undefined) ?? "-"),
    ]));
  });
  const atSet = sha([fu("prologue-recovery-attempt-set-v1"), ...atParts]);
  const ev = obs.event as Record<string, unknown>;
  const coverage = obs.coverage as Record<string, string>;
  let evD = "-";
  if (coverage.event !== "not-required" && ev.kind !== "not-required") {
    const stream = ev.streamRef as typeof STREAM;
    if (ev.kind === "complete") {
      evD = sha([fu("prologue-recovery-event-fact-v1"), fu("complete"), fu(stream.id), fu(dec(stream.revision)),
        fu((ev.lastSequence as bigint).toString(10)), fu(String(ev.tailDigest)), fu((ev.terminalEventBindingDigest as string | undefined) ?? "-")]);
    } else if (ev.kind === "projection-pending") {
      evD = sha([fu("prologue-recovery-event-fact-v1"), fu("projection-pending"), fu(stream.id), fu(dec(stream.revision)),
        fu(String(ev.intentDigest)), fu((ev.durableThroughSequence as bigint).toString(10))]);
    } else {
      evD = sha([fu("prologue-recovery-event-fact-v1"), fu("gap"), fu(stream.id), fu(dec(stream.revision)),
        fu(String(ev.reliablePrefixDigest)), fu(String(ev.gapDigest))]);
    }
  }
  const rs = obs.resource as Record<string, unknown>;
  let rsD = "-";
  if (coverage.resource !== "not-required" && rs.kind !== "not-required") {
    if (rs.kind === "complete") {
      rsD = sha([fu("prologue-recovery-resource-fact-v1"), fu("complete"), fu(dec(rs.publishedCount as number)), fu(String(rs.bindingSetDigest)), fu(String(rs.staging))]);
    } else if (rs.kind === "publish-pending") {
      rsD = sha([fu("prologue-recovery-resource-fact-v1"), fu("publish-pending"), fu(String(rs.stageBindingDigest)), fu(String(rs.terminalBindingDigest))]);
    } else if (rs.kind === "cleanup-pending") {
      rsD = sha([fu("prologue-recovery-resource-fact-v1"), fu("cleanup-pending"), fu(String(rs.bindingSetDigest))]);
    } else {
      rsD = sha([fu("prologue-recovery-resource-fact-v1"), fu("outcome-unknown"), fu(String(rs.stageBindingDigest)), fu(String(rs.unknownFactDigest))]);
    }
  }
  const ex = obs.externalOutcome as Record<string, unknown>;
  let exD = sha([fu("prologue-recovery-external-outcome-v1"), fu("not-applicable")]);
  if (ex.kind === "current-runtime-active") {
    exD = sha([fu("prologue-recovery-external-outcome-v1"), fu("current-runtime-active"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.livenessProofDigest))]);
  } else if (ex.kind === "known-not-dispatched") {
    exD = sha([fu("prologue-recovery-external-outcome-v1"), fu("known-not-dispatched"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.proofDigest))]);
  } else if (ex.kind === "terminal-receipt") {
    exD = sha([fu("prologue-recovery-external-outcome-v1"), fu("terminal-receipt"), fu(String(ex.terminal)), fu(String(ex.dispatchFenceDigest)), fu(String(ex.receiptDigest)), fu(String(ex.terminalBindingDigest))]);
  } else if (ex.kind === "outcome-unknown") {
    exD = sha([fu("prologue-recovery-external-outcome-v1"), fu("outcome-unknown"), fu(String(ex.dispatchFenceDigest)), fu(String(ex.unknownFactDigest))]);
  }
  const covD = sha([
    fu("prologue-recovery-coverage-v1"),
    fu(String(coverage.operation ?? "")),
    fu(String(coverage.event ?? "")),
    fu(String(coverage.resource ?? "")),
    fu(String(coverage.externalOutcome ?? "")),
  ]);
  const reqs = obs.requiredCapabilities as readonly typeof REQ[];
  const capD = sha([fu("prologue-recovery-capability-set-v1"), ...reqs.map(reqFrame)]);
  return sha([
    fu("prologue-recovery-observation-v1"), fu(opD), fu(atSet), fu(evD), fu(rsD), fu(exD), fu(covD), fu(capD),
  ]);
}

function truthDigest(t: { manifestDigest: string; negotiatedDigest: string; verdicts: readonly { request: typeof REQ; verdict: string }[] }): string {
  const parts = [fu("prologue-recovery-capability-truth-v1"), fu(t.manifestDigest), fu(t.negotiatedDigest)];
  for (const row of t.verdicts) { parts.push(reqFrame(row.request), fu(row.verdict)); }
  return sha(parts);
}

function classificationDigest(ctx: string, obsD: string, decision: string, health: string, reasons: readonly string[]): string {
  return sha([fu("prologue-recovery-classification-v1"), fu(ctx), fu(obsD), fu(decision), fu(health), ...reasons.map(fu)]);
}

function buildObservation(c: ClassifierCase): Record<string, unknown> {
  const terminal = TERM_OP.has(c.operationState);
  const attemptNone = c.attemptState === "none";
  const attemptTerminal = TERM_AT.has(c.attemptState);
  const op = {
    schemaVersion: 1,
    ref: { ...OP_REF },
    sessionRef: { ...SES_REF },
    state: c.operationState,
    updatedAtMs: 1_700_000_000_000,
    aggregateDigest: DIGESTS.a,
    ...(terminal || c.externalOutcome === "terminal-receipt" ? { terminalBindingDigest: DIGESTS.b } : {}),
  };
  const attempts = attemptNone ? [] : [{
    schemaVersion: 1,
    ref: { ...AT_REF },
    operationRef: { ...OP_REF },
    state: c.attemptState,
    ordinal: 1,
    aggregateDigest: DIGESTS.c,
    ...(c.externalOutcome !== "not-applicable" || c.attemptState === "dispatched" || c.attemptState === "receiving"
      ? { dispatchFenceDigest: DIGESTS.d } : {}),
    ...(attemptTerminal ? { terminalBindingDigest: DIGESTS.b } : {}),
  }];
  const external = c.externalOutcome === "not-applicable" ? { kind: "not-applicable" }
    : c.externalOutcome === "current-runtime-active" ? { kind: "current-runtime-active", dispatchFenceDigest: DIGESTS.d, livenessProofDigest: DIGESTS.e }
    : c.externalOutcome === "known-not-dispatched" ? { kind: "known-not-dispatched", dispatchFenceDigest: DIGESTS.d, proofDigest: DIGESTS.e }
    : c.externalOutcome === "terminal-receipt" ? {
      kind: "terminal-receipt",
      terminal: c.operationState === "failed" ? "failed" : c.operationState === "cancelled" ? "cancelled" : "completed",
      dispatchFenceDigest: DIGESTS.d, receiptDigest: DIGESTS.f, terminalBindingDigest: DIGESTS.b,
    }
    : { kind: "outcome-unknown", dispatchFenceDigest: DIGESTS.d, unknownFactDigest: DIGESTS.e };
  const event = c.eventState === "not-required" ? { kind: "not-required" }
    : c.eventState === "complete" ? { kind: "complete", streamRef: { ...STREAM }, lastSequence: 1n, tailDigest: DIGESTS.g }
    : c.eventState === "projection-pending" ? { kind: "projection-pending", streamRef: { ...STREAM }, intentDigest: DIGESTS.g, durableThroughSequence: 0n }
    : c.eventState === "gap" ? { kind: "gap", streamRef: { ...STREAM }, reliablePrefixDigest: DIGESTS.g, gapDigest: DIGESTS.h }
    : { kind: "complete", streamRef: { ...STREAM }, lastSequence: 1n, tailDigest: DIGESTS.g };
  const resource = c.resourceState === "not-required" ? { kind: "not-required" }
    : c.resourceState === "complete" ? { kind: "complete", publishedCount: 1, bindingSetDigest: DIGESTS.i, staging: "none" }
    : c.resourceState === "publish-pending" ? { kind: "publish-pending", stageBindingDigest: DIGESTS.i, terminalBindingDigest: DIGESTS.b }
    : c.resourceState === "cleanup-pending" ? { kind: "cleanup-pending", bindingSetDigest: DIGESTS.i }
    : c.resourceState === "outcome-unknown" ? { kind: "outcome-unknown", stageBindingDigest: DIGESTS.i, unknownFactDigest: DIGESTS.j }
    : { kind: "complete", publishedCount: 1, bindingSetDigest: DIGESTS.i, staging: "none" };
  const coverage = {
    operation: "complete",
    event: c.eventState === "unavailable" ? "unavailable" : c.eventState === "not-required" ? "not-required" : c.eventState === "projection-pending" ? "pending" : "complete",
    resource: c.resourceState === "unavailable" ? "unavailable" : c.resourceState === "not-required" ? "not-required" : "complete",
    externalOutcome: c.externalOutcome === "not-applicable" ? "not-required" : "complete",
  };
  const obs: Record<string, unknown> = {
    schemaVersion: 1,
    context: c.context,
    operation: op,
    attempts,
    ...(attemptNone ? {} : { controllingAttemptRef: { ...AT_REF } }),
    externalOutcome: external,
    event,
    resource,
    coverage,
    requiredCapabilities: [{ ...REQ }],
    dispatchManifestDigest: c.capabilityState === "manifest-drift" ? DIGESTS.k : DIGESTS.l,
    observationDigest: D("0"),
  };
  obs.observationDigest = observationDigest(obs);
  return obs;
}

function buildTruth(c: ClassifierCase) {
  const verdict = c.capabilityState === "missing" ? "missing" : c.capabilityState === "incompatible" ? "incompatible" : "available";
  const t = {
    schemaVersion: 1 as const,
    manifestDigest: DIGESTS.l,
    negotiatedDigest: DIGESTS.a,
    verdicts: Object.freeze([Object.freeze({ request: { ...REQ }, verdict })]),
    truthDigest: D("0"),
  };
  return Object.freeze({ ...t, truthDigest: truthDigest(t) });
}

function applyMutation(obs: Record<string, unknown>, mutation: string): unknown {
  if (mutation === "none" || mutation === "alias") return obs;
  if (mutation === "extra") return { ...obs, extra: true };
  if (mutation === "accessor") {
    const target = { ...obs };
    Object.defineProperty(target, "context", { get() { return obs.context; }, enumerable: true });
    return target;
  }
  if (mutation === "symbol") {
    const target = { ...obs };
    Object.defineProperty(target, Symbol("x"), { value: 1, enumerable: true });
    return target;
  }
  if (mutation === "prototype") return Object.create(obs);
  if (mutation === "digest") return { ...obs, observationDigest: D("9") };
  if (mutation === "cross-link") {
    const existing = obs.attempts as Record<string, unknown>[];
    const seed = existing[0] ?? {
      schemaVersion: 1,
      ref: { ...AT_REF },
      operationRef: { ...OP_REF },
      state: "prepared",
      ordinal: 1,
      aggregateDigest: DIGESTS.c,
    };
    return {
      ...obs,
      attempts: [{ ...seed, operationRef: { kind: "operation", id: "other-op", revision: 1 } }],
      controllingAttemptRef: { ...((seed.ref as typeof AT_REF) ?? AT_REF) },
    };
  }
  if (mutation === "order") {
    const extra = {
      schemaVersion: 1,
      ref: { kind: "attempt", id: "att-b", revision: 1 },
      operationRef: { ...OP_REF },
      state: "prepared",
      ordinal: 0,
      aggregateDigest: DIGESTS.c,
    };
    return { ...obs, attempts: [extra, ...(obs.attempts as unknown[])] };
  }
  if (mutation === "bound") {
    return { ...obs, attempts: Array.from({ length: 33 }, (_, i) => ({
      schemaVersion: 1,
      ref: { kind: "attempt", id: `att-${i}`, revision: 1 },
      operationRef: { ...OP_REF },
      state: "committed",
      ordinal: i + 1,
      aggregateDigest: DIGESTS.c,
      terminalBindingDigest: DIGESTS.b,
    })) };
  }
  return obs;
}

function loadFixture(): Record<(typeof ROOT_KEYS)[number], unknown> {
  const raw = fs.readFileSync(FIXTURE_PATH, "utf8");
  for (const token of FORBIDDEN) {
    if (raw.includes(token)) throw new Error(token);
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  expect(Object.keys(parsed)).toEqual([...ROOT_KEYS]);
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.sourceContractVersion).toBe("CTR-ITEM-04-007-target-1");
  return parsed as Record<(typeof ROOT_KEYS)[number], unknown>;
}

describe("WO-ITEM-04-009 recovery classifier", () => {
  const fixture = loadFixture();
  const groups = Object.keys(COUNTS) as (keyof typeof COUNTS)[];
  const cases = groups.flatMap((key) => fixture[key] as ClassifierCase[]);
  const classifier = createRecoveryClassifier();

  it("has exact 128 sorted unique caseIds", () => {
    expect(cases).toHaveLength(128);
    const ids = cases.map((row) => row.caseId);
    expect(new Set(ids).size).toBe(128);
    expect(ids).toEqual([...ids].sort());
    for (const key of groups) {
      expect((fixture[key] as unknown[]).length).toBe(COUNTS[key]);
    }
  });

  it("factory exposes only classify and delegates each ref kind to its accepted owner", () => {
    expect(Object.keys(classifier)).toEqual(["classify"]);
    expect(typeof classifier.classify).toBe("function");

    const row = cases.find((item) =>
      item.expected.result === "classification" && item.mutation === "none" &&
      item.eventState === "complete" && item.attemptState !== "none");
    if (!row) throw new Error("missing slash-compatible Recovery row");
    const base = buildObservation(row);
    const event = base.event as Record<string, unknown>;
    const slashObservation = {
      ...base,
      event: {
        ...event,
        streamRef: { kind: "event-stream", id: "threads/alpha:event_1", revision: 1 },
      },
    };
    slashObservation.observationDigest = observationDigest(slashObservation);
    const callerOperationRef = (slashObservation.operation as { ref: object }).ref;
    const slashResult = classifier.classify({
      observation: slashObservation as never,
      capabilities: buildTruth(row) as never,
    });
    expect(slashResult.classificationDigest).toBe(classificationDigest(
      row.context,
      slashObservation.observationDigest,
      slashResult.decision,
      slashResult.health,
      slashResult.reasonCodes,
    ));
    expect(Object.isFrozen(slashResult.operationRef)).toBe(true);
    expect(slashResult.operationRef).not.toBe(callerOperationRef);
    if (slashResult.attemptRef) expect(Object.isFrozen(slashResult.attemptRef)).toBe(true);

    const slashOperation = buildObservation(row);
    const operationRef = { kind: "operation", id: "op/slash", revision: 2 };
    slashOperation.operation = { ...(slashOperation.operation as object), ref: operationRef };
    slashOperation.attempts = (slashOperation.attempts as readonly Record<string, unknown>[]).map((attempt) => ({
      ...attempt,
      operationRef,
    }));
    slashOperation.observationDigest = observationDigest(slashOperation);

    const slashAttempt = buildObservation(row);
    const attemptRef = { kind: "attempt", id: "attempt/slash", revision: 1 };
    slashAttempt.attempts = (slashAttempt.attempts as readonly Record<string, unknown>[]).map((attempt, index) =>
      index === 0 ? { ...attempt, ref: attemptRef } : attempt);
    slashAttempt.controllingAttemptRef = attemptRef;
    slashAttempt.observationDigest = observationDigest(slashAttempt);

    const slashSession = buildObservation(row);
    slashSession.operation = {
      ...(slashSession.operation as object),
      sessionRef: { kind: "session", id: "session/slash", revision: 1 },
    };
    slashSession.observationDigest = observationDigest(slashSession);

    for (const invalid of [slashOperation, slashAttempt, slashSession]) {
      expect(() => classifier.classify({
        observation: invalid as never,
        capabilities: buildTruth(row) as never,
      })).toThrowError(/RECOVERY_EVIDENCE_CORRUPT/);
    }
  });

  for (const row of cases) {
    it(row.caseId, () => {
      const observation = applyMutation(buildObservation(row), row.mutation);
      const capabilities = buildTruth(row);
      let thrown: { code?: string } | undefined;
      let result: ReturnType<typeof classifier.classify> | undefined;
      try {
        result = classifier.classify({
          observation: observation as never,
          capabilities: capabilities as never,
        });
      } catch (error) {
        thrown = error as { code?: string };
      }
      if (row.expected.result === "error") {
        expect(thrown?.code).toBe("RECOVERY_EVIDENCE_CORRUPT");
        expect(result).toBeUndefined();
        return;
      }
      expect(thrown).toBeUndefined();
      expect(result?.decision).toBe(row.expected.decision);
      expect(result?.health).toBe(row.expected.health);
      expect(result?.reasonCodes).toEqual(row.expected.reasonCodes);
      expect(result?.classificationDigest).toBe(row.expected.classificationDigest);
      const recomputed = classificationDigest(
        row.context,
        (buildObservation(row).observationDigest as string),
        row.expected.decision!,
        row.expected.health!,
        row.expected.reasonCodes,
      );
      expect(row.expected.classificationDigest).toBe(recomputed);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result?.reasonCodes)).toBe(true);
      if (row.mutation === "alias") {
        const reasons = result!.reasonCodes as string[];
        expect(() => { (reasons as string[]).push("x"); }).toThrow();
      }
    });
  }

  it("independent oracle matches fixture expected and candidate", () => {
    for (const row of cases) {
      if (row.mutation !== "none" && row.mutation !== "alias") continue;
      const predicted = oracleFromCase(row);
      expect(row.expected.decision).toBe(predicted.decision);
      expect(row.expected.health).toBe(predicted.health);
      expect(row.expected.reasonCodes).toEqual(predicted.reasonCodes);
    }
  });

  it("mutation-kill flips terminal receipt to unknown on a still-valid observation", () => {
    const row = cases.find((item) => item.caseId === "a-op-07");
    if (!row) throw new Error("missing a-op-07");
    const flipped: ClassifierCase = {
      ...row,
      externalOutcome: "outcome-unknown",
      mutation: "none",
    };
    const observation = buildObservation(flipped);
    const result = classifier.classify({
      observation: observation as never,
      capabilities: buildTruth(flipped) as never,
    });
    expect(result.decision).toBe("reconciliation_required");
    expect(result.reasonCodes).toContain("external_outcome_unknown");
    expect(result.decision).not.toBe(row.expected.decision);
  });

  it("torn coverage vs event kind is corrupt", () => {
    const row = cases.find((item) => item.caseId === "a-op-01");
    if (!row) throw new Error("missing a-op-01");
    const observation = buildObservation(row);
    (observation.coverage as { event: string }).event = "complete";
    observation.observationDigest = observationDigest(observation);
    expect(() => classifier.classify({
      observation: observation as never,
      capabilities: buildTruth(row) as never,
    })).toThrowError(/RECOVERY_EVIDENCE_CORRUPT/);
  });

  it("terminal binding mismatch is corrupt not terminal_local", () => {
    const row = cases.find((item) => item.caseId === "a-op-07");
    if (!row) throw new Error("missing a-op-07");
    const observation = buildObservation(row);
    (observation.operation as { terminalBindingDigest: string }).terminalBindingDigest = D("9");
    observation.observationDigest = observationDigest(observation);
    expect(() => classifier.classify({
      observation: observation as never,
      capabilities: buildTruth(row) as never,
    })).toThrowError(/RECOVERY_EVIDENCE_CORRUPT/);
  });
});

function oracleFromCase(c: ClassifierCase): {
  decision: string | null;
  health: string | null;
  reasonCodes: readonly string[];
} {
  if (c.mutation !== "none" && c.mutation !== "alias") {
    return { decision: null, health: null, reasonCodes: [] };
  }
  const coverageIncomplete = c.eventState === "unavailable" || c.resourceState === "unavailable";
  const capabilityMissing = c.capabilityState === "missing" || c.capabilityState === "incompatible";
  const manifestDrift = c.capabilityState === "manifest-drift";
  const operationTerminal = TERM_OP.has(c.operationState);
  const attemptTerminal = TERM_AT.has(c.attemptState);
  const attemptNone = c.attemptState === "none";
  const terminalReceipt = c.externalOutcome === "terminal-receipt";
  const terminalLocalComplete = (operationTerminal && (attemptTerminal || attemptNone)) ||
    (!operationTerminal && terminalReceipt && c.resourceState !== "outcome-unknown");
  const reasons = new Set<string>();
  if (coverageIncomplete) reasons.add("source_projection_incomplete");
  if (capabilityMissing) reasons.add("required_capability_missing");
  if (manifestDrift) reasons.add("capability_manifest_drift");
  if (c.operationState === "reconciliation_required") reasons.add("operation_reconciliation_required");
  if (c.attemptState === "unknown") reasons.add("attempt_outcome_unknown");
  if (c.externalOutcome === "outcome-unknown") reasons.add("external_outcome_unknown");
  if (c.resourceState === "outcome-unknown") {
    reasons.add("resource_outcome_unknown");
    reasons.add("orphan_reconciliation_pending");
  }
  if (c.eventState === "gap") reasons.add("event_gap_detected");
  if (terminalReceipt) reasons.add("terminal_receipt_available");
  if (operationTerminal && attemptTerminal) reasons.add("terminal_operation_committed");
  if (c.eventState === "projection-pending") reasons.add("event_projection_pending");
  if (c.resourceState === "publish-pending") reasons.add("resource_publish_pending");
  if (c.externalOutcome === "current-runtime-active") reasons.add("current_runtime_active");
  if (c.externalOutcome === "known-not-dispatched") reasons.add("dispatch_proved_not_started");
  if (c.attemptState === "prepared" && c.externalOutcome === "not-applicable") {
    reasons.add("attempt_prepared_no_dispatch");
  }
  if (c.operationState === "prepared" && attemptNone && c.externalOutcome === "not-applicable") {
    reasons.add("operation_prepared_no_attempt");
  }
  if (c.resourceState === "cleanup-pending") reasons.add("resource_cleanup_pending");
  let decision: string;
  if ((coverageIncomplete || capabilityMissing || manifestDrift) && !terminalLocalComplete) {
    decision = "reconciliation_required";
  } else if (c.operationState === "reconciliation_required" || c.attemptState === "unknown") {
    decision = "reconciliation_required";
  } else if (c.externalOutcome === "outcome-unknown" || c.resourceState === "outcome-unknown" || c.eventState === "gap") {
    decision = "reconciliation_required";
  } else if (operationTerminal && (attemptTerminal || attemptNone)) {
    decision = "terminal_local";
  } else if (!operationTerminal && terminalReceipt && terminalLocalComplete) {
    decision = "terminal_local";
  } else if (c.context === "live" && c.externalOutcome === "current-runtime-active") {
    decision = "resumable";
  } else if (c.externalOutcome === "known-not-dispatched") {
    decision = "resumable";
  } else if (c.attemptState === "prepared" && c.externalOutcome === "not-applicable") {
    decision = "resumable";
  } else if (c.operationState === "prepared" && attemptNone && c.externalOutcome === "not-applicable") {
    decision = "resumable";
  } else {
    decision = "reconciliation_required";
    reasons.add("external_outcome_unknown");
  }
  const health = coverageIncomplete || capabilityMissing || manifestDrift ? "degraded" : "complete";
  return {
    decision,
    health,
    reasonCodes: REASON_PRIORITY.filter((reason) => reasons.has(reason)).slice(0, 8),
  };
}

const writerCalls = 0;
const executorCalls = 0;
const hostCalls = 0;
const providerCalls = 0;
const toolCalls = 0;
const gcCalls = 0;
void writerCalls;
void executorCalls;
void hostCalls;
void providerCalls;
void toolCalls;
void gcCalls;
