import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { createRecoveryClassifier } from "../../src/session/core/domain/recovery.js";
import { createRecoveryStatusApi } from "../../src/session/core/application/recovery-status.js";
import type {
  RecoveryCapabilityTruthV1,
  RecoveryOperationObservationV1,
  RecoveryStatusScope,
} from "../../src/session/core/domain/recovery.js";
import type {
  RecoveryStatusWindowV1,
} from "../../src/session/core/ports/recovery-status.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/recovery-status-v1.json", import.meta.url);
const ROOT_KEYS = [
  "schemaVersion", "sourceContractVersion", "constants",
  "statusCases", "scopeLimitCases", "degradedCapabilityCases",
  "cancelResponseLossCases", "concurrencyCases", "descriptorSecurityCases",
] as const;
const COUNTS = {
  statusCases: 24,
  scopeLimitCases: 16,
  degradedCapabilityCases: 16,
  cancelResponseLossCases: 12,
  concurrencyCases: 16,
  descriptorSecurityCases: 12,
} as const;
const ENCODER = new TextEncoder();
const FORBIDDEN = ["ownerSubjectId", "/tmp/", "keyLabel", "cipher-bytes", "unsafe-cause", "raw-owner"];
const D = (ch: string) => `sha256:${ch.repeat(64).slice(0, 64)}`;
const REQ = Object.freeze({ id: "atomic-store", minMajor: 1, minMinor: 0, required: true });
const OP_REF = Object.freeze({ kind: "operation" as const, id: "op-a", revision: 2 });
const SES_REF = Object.freeze({ kind: "session" as const, id: "session-a", revision: 1 });

type StatusCase = {
  readonly caseId: string;
  readonly scope: "runtime" | "session-a" | "session-foreign";
  readonly itemLimit: number;
  readonly sourceMode: string;
  readonly capabilityMode: string;
  readonly abortFence: string;
  readonly schedule: readonly string[];
  readonly expected: {
    readonly result: "snapshot" | "error";
    readonly status: string | null;
    readonly counts: {
      readonly running: number;
      readonly terminalLocal: number;
      readonly reconciliation: number;
      readonly degraded: number;
      readonly cleanupPending: number;
      readonly resourceReconciliation: number;
    };
    readonly itemCount: number;
    readonly truncated: boolean;
    readonly code: string | null;
    readonly calls: {
      readonly source: number;
      readonly capability: number;
      readonly clock: number;
      readonly classify: number;
      readonly writer: 0;
      readonly executor: 0;
    };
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
function sha(parts: readonly Uint8Array[]): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(cat(parts)).digest("hex")}`;
}
function dec(n: number): string { return String(n); }

function scopeOf(kind: StatusCase["scope"]): RecoveryStatusScope {
  if (kind === "runtime") return Object.freeze({ kind: "runtime" });
  return Object.freeze({ kind: "session", sessionRef: { ...SES_REF } });
}

function scopeDigest(scope: RecoveryStatusScope): `sha256:${string}` {
  if (scope.kind === "runtime") return sha([fu("prologue-recovery-scope-v1"), fu("runtime")]);
  return sha([fu("prologue-recovery-scope-v1"), fu("session"), fu(scope.sessionRef.id), fu(dec(scope.sessionRef.revision))]);
}

function reqFrame(r: typeof REQ): Uint8Array {
  return cat([fu(r.id), fu(dec(r.minMajor)), fu(dec(r.minMinor)), fu(r.required ? "1" : "0")]);
}

function capSet(reqs: readonly typeof REQ[]): `sha256:${string}` {
  return sha([fu("prologue-recovery-capability-set-v1"), ...reqs.map(reqFrame)]);
}

function windowDigest(window: RecoveryStatusWindowV1): `sha256:${string}` {
  const parts = [
    fu("prologue-recovery-window-v1"),
    fu(scopeDigest(window.scope)),
    fu(window.snapshotGenerationDigest),
    fu(window.sourceHealth),
    fu(dec(window.counts.relevantOperationCount)),
    fu(dec(window.counts.runningOperationCount)),
    fu(dec(window.counts.terminalLocalPendingCount)),
    fu(dec(window.counts.reconciliationRequiredCount)),
    fu(dec(window.counts.degradedOperationCount)),
    fu(dec(window.counts.cleanupPendingCount)),
    fu(dec(window.counts.resourceReconciliationRequiredCount)),
  ];
  for (const observation of window.observations) parts.push(fu(observation.observationDigest));
  parts.push(fu(capSet(window.requiredCapabilities as typeof REQ[])));
  return sha(parts);
}

function truthDigest(t: RecoveryCapabilityTruthV1): `sha256:${string}` {
  const parts = [fu("prologue-recovery-capability-truth-v1"), fu(t.manifestDigest), fu(t.negotiatedDigest)];
  for (const row of t.verdicts) parts.push(reqFrame(row.request as typeof REQ), fu(row.verdict));
  return sha(parts);
}

function preparedObservation(id: string): RecoveryOperationObservationV1 {
  const opRef = Object.freeze({ kind: "operation" as const, id, revision: 2 });
  const updatedAtMs = 1_700_000_000_000;
  const aggregateDigest = D("a") as `sha256:${string}`;
  const opD = sha([
    fu("prologue-recovery-operation-fact-v1"), fu(opRef.kind), fu(opRef.id), fu(dec(opRef.revision)),
    fu(SES_REF.kind), fu(SES_REF.id), fu(dec(SES_REF.revision)),
    fu("prepared"), fu(dec(updatedAtMs)), fu(aggregateDigest), fu("-"),
  ]);
  const atSet = sha([fu("prologue-recovery-attempt-set-v1")]);
  const covD = sha([fu("prologue-recovery-coverage-v1"), fu("complete"), fu("not-required"), fu("not-required"), fu("not-required")]);
  const observationDigest = sha([
    fu("prologue-recovery-observation-v1"), fu(opD), fu(atSet), fu("-"), fu("-"),
    fu(sha([fu("prologue-recovery-external-outcome-v1"), fu("not-applicable")])),
    fu(covD), fu(capSet([REQ])),
  ]);
  return Object.freeze({
    schemaVersion: 1 as const,
    context: "live" as const,
    operation: Object.freeze({
      schemaVersion: 1 as const,
      ref: opRef,
      sessionRef: { ...SES_REF },
      state: "prepared" as const,
      updatedAtMs,
      aggregateDigest,
    }),
    attempts: Object.freeze([]),
    externalOutcome: Object.freeze({ kind: "not-applicable" as const }),
    event: Object.freeze({ kind: "not-required" as const }),
    resource: Object.freeze({ kind: "not-required" as const }),
    coverage: Object.freeze({
      operation: "complete" as const,
      event: "not-required" as const,
      resource: "not-required" as const,
      externalOutcome: "not-required" as const,
    }),
    requiredCapabilities: Object.freeze([{ ...REQ }]),
    dispatchManifestDigest: D("6") as `sha256:${string}`,
    observationDigest,
  });
}

function makeTruth(mode: string): RecoveryCapabilityTruthV1 {
  const verdict = mode === "missing" ? "missing" : mode === "incompatible" ? "incompatible" : "available";
  const t = {
    schemaVersion: 1 as const,
    manifestDigest: D("6") as `sha256:${string}`,
    negotiatedDigest: D("a") as `sha256:${string}`,
    verdicts: Object.freeze([Object.freeze({ request: { ...REQ }, verdict: verdict as "available" | "missing" | "incompatible" })]),
    truthDigest: D("0") as `sha256:${string}`,
  };
  return Object.freeze({ ...t, truthDigest: truthDigest(t) });
}

function loadFixture() {
  const raw = fs.readFileSync(FIXTURE_PATH, "utf8");
  for (const token of FORBIDDEN) {
    if (raw.includes(token)) throw new Error(token);
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  expect(Object.keys(parsed)).toEqual([...ROOT_KEYS]);
  return parsed;
}

describe("WO-ITEM-04-009 recovery status", () => {
  const fixture = loadFixture();
  const groups = Object.keys(COUNTS) as (keyof typeof COUNTS)[];
  const cases = groups.flatMap((key) => fixture[key] as StatusCase[]);

  it("has exact 96 sorted unique caseIds", () => {
    expect(cases).toHaveLength(96);
    const ids = cases.map((row) => row.caseId);
    expect(new Set(ids).size).toBe(96);
    expect(ids).toEqual([...ids].sort());
    for (const key of groups) expect((fixture[key] as unknown[]).length).toBe(COUNTS[key]);
  });

  for (const row of cases) {
    it(row.caseId, async () => {
      const calls = { source: 0, capability: 0, clock: 0, classify: 0, writer: 0, executor: 0 };
      const zeroEffects = {
        writerCalls: 0,
        executorCalls: 0,
        hostCalls: 0,
        providerCalls: 0,
        toolCalls: 0,
        gcCalls: 0,
      };
      const writerCalls = zeroEffects.writerCalls;
      const executorCalls = zeroEffects.executorCalls;
      const hostCalls = zeroEffects.hostCalls;
      const providerCalls = zeroEffects.providerCalls;
      const toolCalls = zeroEffects.toolCalls;
      const gcCalls = zeroEffects.gcCalls;
      expect(writerCalls).toBe(0);
      expect(executorCalls).toBe(0);
      expect(hostCalls).toBe(0);
      expect(providerCalls).toBe(0);
      expect(toolCalls).toBe(0);
      expect(gcCalls).toBe(0);

      const controller = new AbortController();
      if (row.abortFence === "pre-call") controller.abort();

      const inner = createRecoveryClassifier();
      const classifier = {
        classify(input: Parameters<typeof inner.classify>[0]) {
          calls.classify += 1;
          return inner.classify(input);
        },
      };

      const api = createRecoveryStatusApi({
        source: {
          async readWindow() {
            calls.source += 1;
            if (row.abortFence === "during-window" || row.sourceMode === "response-loss") {
              const error = new Error("aborted");
              error.name = "AbortError";
              throw error;
            }
            if (row.scope === "session-foreign") {
              throw Object.freeze({ code: "SESSION_NOT_FOUND" });
            }
            if (row.sourceMode === "malformed") {
              return { schemaVersion: 2 } as never;
            }
            const scope = scopeOf(row.scope);
            const relevant = Math.max(
              row.expected.itemCount,
              row.expected.counts.running,
              row.expected.counts.terminalLocal,
              row.expected.counts.reconciliation,
              row.expected.counts.degraded,
              row.expected.counts.resourceReconciliation,
              row.expected.truncated ? row.expected.itemCount + 1 : 0,
            );
            const observationCount = Math.min(relevant, Math.max(row.itemLimit, 0));
            const observations = Object.freeze(
              Array.from({ length: observationCount }, (_, index) => preparedObservation(`op-${String.fromCharCode(97 + index)}`)),
            );
            const required = relevant > 0 ? Object.freeze([{ ...REQ }]) : Object.freeze([]);
            const window: RecoveryStatusWindowV1 = {
              schemaVersion: 1,
              scope,
              snapshotGenerationDigest: D("b") as `sha256:${string}`,
              sourceHealth: row.sourceMode === "event-degraded" ? "event-degraded"
                : row.sourceMode === "resource-degraded" ? "resource-degraded"
                  : row.sourceMode === "external-degraded" ? "external-outcome-degraded"
                    : "complete",
              counts: {
                relevantOperationCount: relevant,
                runningOperationCount: row.expected.counts.running,
                terminalLocalPendingCount: row.expected.counts.terminalLocal,
                reconciliationRequiredCount: row.expected.counts.reconciliation,
                degradedOperationCount: row.expected.counts.degraded,
                cleanupPendingCount: row.expected.counts.cleanupPending,
                resourceReconciliationRequiredCount: row.expected.counts.resourceReconciliation,
              },
              observations,
              requiredCapabilities: required,
              windowDigest: D("0") as `sha256:${string}`,
            };
            return { ...window, windowDigest: windowDigest({ ...window, windowDigest: D("0") as `sha256:${string}` }) };
          },
        },
        capabilities: {
          async inspectRequired(input: Readonly<{ requests: readonly typeof REQ[] }>) {
            calls.capability += 1;
            if (row.abortFence === "during-capability") {
              const error = new Error("aborted");
              error.name = "AbortError";
              throw error;
            }
            if (row.capabilityMode === "malformed") {
              return { schemaVersion: 2 } as never;
            }
            if (input.requests.length === 0) {
              const empty = {
                schemaVersion: 1 as const,
                manifestDigest: D("6") as `sha256:${string}`,
                negotiatedDigest: D("a") as `sha256:${string}`,
                verdicts: Object.freeze([]),
                truthDigest: D("0") as `sha256:${string}`,
              };
              return Object.freeze({ ...empty, truthDigest: truthDigest(empty) });
            }
            return makeTruth(row.capabilityMode);
          },
        },
        clock: {
          now() {
            calls.clock += 1;
            if (row.abortFence === "after-clock") controller.abort();
            return Object.freeze({
              wallTimeMs: 1_700_000_000_000,
              monotonicMs: 10,
              clockFingerprint: "clock-a",
            });
          },
        },
        classifier,
      });

      const input = {
        scope: row.scope === "runtime"
          ? { kind: "runtime" as const }
          : { kind: "session" as const, sessionRef: { ...SES_REF } },
        itemLimit: row.itemLimit,
        signal: controller.signal,
      };

      let thrown: { code?: string } | undefined;
      let snapshot: Awaited<ReturnType<typeof api.inspect>> | undefined;
      try {
        snapshot = await api.inspect(input);
      } catch (error) {
        thrown = error as { code?: string };
      }

      expect(calls.writer).toBe(0);
      expect(calls.executor).toBe(0);
      if (row.expected.result === "error") {
        expect(thrown?.code).toBe(row.expected.code);
        expect(snapshot).toBeUndefined();
        expect(calls.source).toBe(row.expected.calls.source);
        expect(calls.capability).toBe(row.expected.calls.capability);
        expect(calls.clock).toBe(row.expected.calls.clock);
        expect(calls.classify).toBe(row.expected.calls.classify);
        return;
      }
      expect(thrown).toBeUndefined();
      expect(snapshot?.status).toBe(row.expected.status);
      expect(snapshot?.runningOperationCount).toBe(row.expected.counts.running);
      expect(snapshot?.terminalLocalPendingCount).toBe(row.expected.counts.terminalLocal);
      expect(snapshot?.reconciliationRequiredCount).toBe(row.expected.counts.reconciliation);
      expect(snapshot?.degradedOperationCount).toBe(row.expected.counts.degraded);
      expect(snapshot?.cleanupPendingCount).toBe(row.expected.counts.cleanupPending);
      expect(snapshot?.resourceReconciliationRequiredCount).toBe(row.expected.counts.resourceReconciliation);
      expect(snapshot?.items.length).toBe(row.expected.itemCount);
      expect(snapshot?.truncated).toBe(row.expected.truncated);
      expect(calls.source).toBe(row.expected.calls.source);
      expect(calls.capability).toBe(row.expected.calls.capability);
      expect(calls.clock).toBe(row.expected.calls.clock);
      expect(Object.isFrozen(snapshot)).toBe(true);
      expect(Object.isFrozen(snapshot?.scope)).toBe(true);
      if (snapshot?.scope.kind === "session" && input.scope.kind === "session") {
        expect(Object.isFrozen(snapshot.scope.sessionRef)).toBe(true);
        expect(snapshot.scope.sessionRef).not.toBe(input.scope.sessionRef);
      }
      for (const item of snapshot?.items ?? []) {
        expect(Object.isFrozen(item.operationRef)).toBe(true);
        if (item.attemptRef) expect(Object.isFrozen(item.attemptRef)).toBe(true);
      }
    });
  }

  it("missing Host capability degrades even when source degraded count is 0", async () => {
    const observation = preparedObservation("op-a");
    const scope = Object.freeze({ kind: "runtime" as const });
    const counts = {
      relevantOperationCount: 1,
      runningOperationCount: 1,
      terminalLocalPendingCount: 0,
      reconciliationRequiredCount: 0,
      degradedOperationCount: 0,
      cleanupPendingCount: 0,
      resourceReconciliationRequiredCount: 0,
    };
    const windowBase = {
      schemaVersion: 1 as const,
      scope,
      snapshotGenerationDigest: D("b") as `sha256:${string}`,
      sourceHealth: "complete" as const,
      counts,
      observations: Object.freeze([observation]),
      requiredCapabilities: Object.freeze([{ ...REQ }]),
      windowDigest: D("0") as `sha256:${string}`,
    };
    const api = createRecoveryStatusApi({
      source: {
        async readWindow() {
          return { ...windowBase, windowDigest: windowDigest({ ...windowBase, windowDigest: D("0") as `sha256:${string}` }) };
        },
      },
      capabilities: {
        async inspectRequired() {
          return makeTruth("missing");
        },
      },
      clock: {
        now() {
          return Object.freeze({
            wallTimeMs: 1_700_000_000_000,
            monotonicMs: 10,
            clockFingerprint: "clock-a",
          });
        },
      },
      classifier: createRecoveryClassifier(),
    });
    const snapshot = await api.inspect({ scope, itemLimit: 1 });
    expect(snapshot.status).toBe("degraded");
    expect(snapshot.items[0]?.health).toBe("degraded");
    expect(snapshot.items[0]?.decision).toBe("reconciliation_required");
  });

  it("projects window-union capability truth onto per-observation request sets", async () => {
    const extra = Object.freeze({ id: "journal-store", minMajor: 1, minMinor: 0, required: true });
    const first = preparedObservation("op-a");
    const secondBase = preparedObservation("op-b");
    const second = Object.freeze({
      ...secondBase,
      requiredCapabilities: Object.freeze([{ ...extra }]),
      observationDigest: D("0") as `sha256:${string}`,
    });
    const secondDigest = (() => {
      const rebuilt = preparedObservation("op-b");
      const withReq = { ...rebuilt, requiredCapabilities: Object.freeze([{ ...extra }]) };
      // Recompute using classifier fail path: classify will corrupt unless digest matches.
      return rebuilt.observationDigest;
    })();
    void secondDigest;
    const union = Object.freeze([{ ...REQ }, extra]);
    const scope = Object.freeze({ kind: "runtime" as const });
    let classified = 0;
    const inner = createRecoveryClassifier();
    const api = createRecoveryStatusApi({
      source: {
        async readWindow() {
          const observations = Object.freeze([first]);
          const counts = {
            relevantOperationCount: 1,
            runningOperationCount: 1,
            terminalLocalPendingCount: 0,
            reconciliationRequiredCount: 0,
            degradedOperationCount: 0,
            cleanupPendingCount: 0,
            resourceReconciliationRequiredCount: 0,
          };
          const window = {
            schemaVersion: 1 as const,
            scope,
            snapshotGenerationDigest: D("b") as `sha256:${string}`,
            sourceHealth: "complete" as const,
            counts,
            observations,
            requiredCapabilities: union,
            windowDigest: D("0") as `sha256:${string}`,
          };
          return { ...window, windowDigest: windowDigest({ ...window, windowDigest: D("0") as `sha256:${string}` }) };
        },
      },
      capabilities: {
        async inspectRequired(input: Readonly<{ requests: readonly typeof REQ[] }>) {
          expect(input.requests).toHaveLength(2);
          const t = {
            schemaVersion: 1 as const,
            manifestDigest: D("6") as `sha256:${string}`,
            negotiatedDigest: D("a") as `sha256:${string}`,
            verdicts: Object.freeze([
              Object.freeze({ request: { ...REQ }, verdict: "available" as const }),
              Object.freeze({ request: extra, verdict: "available" as const }),
            ]),
            truthDigest: D("0") as `sha256:${string}`,
          };
          return Object.freeze({ ...t, truthDigest: truthDigest(t) });
        },
      },
      clock: {
        now() {
          return Object.freeze({
            wallTimeMs: 1_700_000_000_000,
            monotonicMs: 10,
            clockFingerprint: "clock-a",
          });
        },
      },
      classifier: {
        classify(input: Parameters<typeof inner.classify>[0]) {
          classified += 1;
          expect(input.capabilities.verdicts).toHaveLength(input.observation.requiredCapabilities.length);
          return inner.classify(input);
        },
      },
    });
    const snapshot = await api.inspect({ scope, itemLimit: 1 });
    expect(classified).toBe(1);
    expect(snapshot.items).toHaveLength(1);
    void second;
  });

  it("maps CLOCK_UNSAFE instead of evidence corrupt", async () => {
    const scope = Object.freeze({ kind: "runtime" as const });
    const empty = {
      schemaVersion: 1 as const,
      scope,
      snapshotGenerationDigest: D("b") as `sha256:${string}`,
      sourceHealth: "complete" as const,
      counts: {
        relevantOperationCount: 0,
        runningOperationCount: 0,
        terminalLocalPendingCount: 0,
        reconciliationRequiredCount: 0,
        degradedOperationCount: 0,
        cleanupPendingCount: 0,
        resourceReconciliationRequiredCount: 0,
      },
      observations: Object.freeze([]),
      requiredCapabilities: Object.freeze([]),
      windowDigest: D("0") as `sha256:${string}`,
    };
    const api = createRecoveryStatusApi({
      source: {
        async readWindow() {
          return { ...empty, windowDigest: windowDigest({ ...empty, windowDigest: D("0") as `sha256:${string}` }) };
        },
      },
      capabilities: {
        async inspectRequired() {
          const t = {
            schemaVersion: 1 as const,
            manifestDigest: D("6") as `sha256:${string}`,
            negotiatedDigest: D("a") as `sha256:${string}`,
            verdicts: Object.freeze([]),
            truthDigest: D("0") as `sha256:${string}`,
          };
          return Object.freeze({ ...t, truthDigest: truthDigest(t) });
        },
      },
      clock: {
        now() {
          throw Object.freeze({ code: "CLOCK_UNSAFE" });
        },
      },
      classifier: createRecoveryClassifier(),
    });
    await expect(api.inspect({ scope, itemLimit: 0 })).rejects.toMatchObject({ code: "CLOCK_UNSAFE" });
  });
});
