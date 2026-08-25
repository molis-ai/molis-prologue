import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  AtomicStorePort, CanonicalStoreData, LeaseStorePort, StoreCommit, StoreGet, StoreList,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { createProviderUsageTerminalSourceV1 } from "../../src/model/adapters/provider-usage-terminal.js";
import { bindUsageReceiptStoreV2 } from "../../src/model/adapters/usage-receipt-store.js";
import {
  bindUsageReceiptCommitV2, computeResolutionReceiptDigest, createProviderArtifactDecoderV1,
  createUsageDomainError, parseModelDefinition,
  type ModelResolutionReceiptV1, type ModelSnapshot, type ProviderArtifactFinishedV1,
  type UsageReceiptCommitApplicationV2,
} from "../../src/model/core/index.js";
import { createOperationApplicationService } from "../../src/session/core/index.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const MODEL_FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-03/model-resolution-v1.json", import.meta.url), "utf8",
)) as Readonly<{ models: readonly Readonly<{ definition: Record<string, unknown> }>[] }>;
type FixtureCase = Readonly<{
  caseId: string;
  category: "mapping" | "validation" | "replay" | "response_loss" | "concurrency" | "operation_combo";
  input: Readonly<Record<string, unknown>>;
  initialRows: readonly unknown[];
  schedule: readonly string[];
  expected: Readonly<Record<string, unknown>>;
}>;

const FX070 = JSON.parse(readFileSync(
  new URL("../fixtures/item-03/provider-usage-terminal-v1.json", import.meta.url), "utf8",
)) as Readonly<{ header: object; literal: object; cases: readonly FixtureCase[]; sensitiveMarkers: readonly string[] }>;
const SOURCE = readFileSync(new URL("../../src/model/adapters/provider-usage-terminal.ts", import.meta.url), "utf8");
const D = (label: string): `sha256:${string}` => `sha256:${createHash("sha256").update(label).digest("hex")}`;
const SESSION = Object.freeze({ kind: "session" as const, id: "session:usage-terminal", revision: 1 });

type UsageKind = "absent" | "reported" | "estimated" | "partial";

function artifact(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  usage: UsageKind = "reported",
): ProviderArtifactFinishedV1 {
  const decoder = createProviderArtifactDecoderV1();
  let state = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef, attemptRef });
  const observation = usage === "reported"
    ? { inputTokens: 10, outputTokens: 20, provenance: "reported" as const }
    : usage === "estimated"
      ? { inputTokens: 10, outputTokens: 20, provenance: "estimated" as const }
      : usage === "partial"
        ? { inputTokens: null, outputTokens: 20, provenance: "unknown" as const }
        : undefined;
  const events: unknown[] = [{ kind: "started" }];
  if (observation) events.push({ kind: "usage", ...observation });
  events.push({ kind: "finished", finishReason: "stop" });
  state = decoder.consume(events, state);
  const result = decoder.finalize(Object.freeze({
    terminal: "finished", finishReason: "stop",
    ...(observation ? { usage: observation } : {}), resultFingerprint: D("provider-result"),
  }), state);
  if (result.terminal !== "finished") throw new Error("finished artifact expected");
  return result;
}

function frozenModel(options: Readonly<{ pricing?: boolean; priceVersion?: string }> = {}): ModelSnapshot {
  const raw = MODEL_FIXTURE.models[0]!.definition;
  const pricing = options.pricing === false ? {} : {
    pricing: Object.freeze({ currency: "USD", inputUsdMicrosPerMillion: 1_000_000,
      outputUsdMicrosPerMillion: 2_000_000, priceVersion: options.priceVersion ?? "2026-08-25" }),
  };
  const definition = parseModelDefinition(Object.freeze({
    ...raw,
    ...pricing,
  }));
  return Object.freeze({
    ref: Object.freeze({ kind: "model" as const, id: "model:gpt-4", revision: 1 }),
    fingerprint: D("frozen-model"), createdAtMs: 10, updatedAtMs: 20, ...definition,
  });
}

function resolution(
  operationRef: ExactRef<"operation">,
  model = frozenModel(),
): Readonly<{ receipt: ModelResolutionReceiptV1; frozenModel: ModelSnapshot }> {
  const base: Omit<ModelResolutionReceiptV1, "receiptDigest"> = Object.freeze({
    schemaVersion: 1, sessionRef: SESSION, operationRef, source: "exact",
    modelRef: model.ref, modelFingerprint: model.fingerprint,
    providerId: model.provider.descriptor.providerId, credentialRef: model.credentialRef,
    adapterRef: model.provider.adapterRef, adapterDescriptorDigest: model.provider.descriptorDigest,
    providerModelName: model.providerModelName, capabilityRequirementDigest: D("requirement"),
    capabilityFingerprint: D("capability"),
    frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle:usage-terminal", revision: 1 }),
    frozenBundleReceiptDigest: D("bundle-receipt"),
  });
  return Object.freeze({ receipt: Object.freeze({ ...base, receiptDigest: computeResolutionReceiptDigest(base) }), frozenModel: model });
}

function sourceInput(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  usage: UsageKind = "reported",
  model: ModelSnapshot = frozenModel(),
) {
  return Object.freeze({ schemaVersion: 1 as const, artifact: artifact(operationRef, attemptRef, usage),
    sessionRef: SESSION, operationRef, attemptRef, resolution: resolution(operationRef, model) });
}

function realUsage(options: Readonly<{ barrier?: boolean; barrierReaders?: number; events?: string[] }> = {}) {
  const kernel = createAtomicStoreKernel({ cursorEpoch: D("usage-terminal-cursor") });
  let getCalls = 0;
  let commitCalls = 0;
  let initialReads = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const store: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => {
      if (input.kind === "model.usage-receipt") options.events?.push("inspect");
      getCalls += 1;
      const result = await kernel.get(input);
      const barrierReaders = options.barrierReaders ?? 2;
      if (options.barrier && input.kind === "model.usage-receipt" && initialReads < barrierReaders) {
        initialReads += 1;
        if (initialReads === barrierReaders) release();
        await gate;
      }
      return result;
    },
    list: <T extends CanonicalStoreData>(input: StoreList<T>) => kernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>) => {
      if (input.kind === "model.usage-receipt") options.events?.push("commit");
      commitCalls += 1;
      return kernel.commit(input);
    },
  });
  const repository = bindUsageReceiptStoreV2(Object.freeze({
    schemaVersion: 1 as const, store,
    owner: Object.freeze({ appId: "prologue.test", ownerSubjectId: "usage-terminal-owner" }),
  }));
  const application = bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1 as const, repository }));
  return { kernel, store, application, counts: () => ({ getCalls, commitCalls }) };
}

function hostClock(events?: string[]) {
  let calls = 0;
  let sequence = 0;
  const receivers: unknown[] = [];
  const clock = {
    now: function () {
      events?.push("clock");
      receivers.push(this); calls += 1; sequence += 1;
      return Object.freeze({ wallTimeMs: 1_000 + sequence, monotonicMs: 100 + sequence,
        clockFingerprint: "clock:usage-terminal" });
    },
  };
  return { clock, reset: () => { calls = 0; receivers.length = 0; }, counts: () => ({ calls, receivers: [...receivers] }) };
}

function makeSource(usage: UsageReceiptCommitApplicationV2, clock = hostClock()) {
  return { clock, source: createProviderUsageTerminalSourceV1(Object.freeze({
    schemaVersion: 1 as const, clock: clock.clock, usage,
  })) };
}

function scheduledUsage(application: UsageReceiptCommitApplicationV2, events: string[]) {
  return Object.freeze({
    commit(input: Parameters<UsageReceiptCommitApplicationV2["commit"]>[0]) {
      events.push("commit");
      return application.commit(input);
    },
    get(input: Parameters<UsageReceiptCommitApplicationV2["get"]>[0]) {
      return application.get(input);
    },
    inspect(input: Parameters<UsageReceiptCommitApplicationV2["inspect"]>[0]) {
      events.push("inspect");
      return application.inspect(input);
    },
  });
}

async function capture(action: () => Promise<unknown>): Promise<unknown> {
  try { await action(); } catch (error) { return error; }
  throw new Error("expected failure");
}

describe("FX-ITEM-03-070 Provider Usage terminal source", () => {
  it("has the exact dense fixture shape and category closure", () => {
    expect(FX070.header).toEqual({ kind: "provider_usage_terminal_fixture", schemaVersion: 1,
      fixtureId: "FX-ITEM-03-070", contractId: "CTR-ITEM-03-087", designRevision: 3 });
    expect(Object.keys(FX070)).toEqual(["header", "literal", "cases", "sensitiveMarkers"]);
    expect(new Set(FX070.cases.map((row) => row.category))).toEqual(new Set([
      "mapping", "validation", "replay", "response_loss", "concurrency", "operation_combo",
    ]));
    for (const row of FX070.cases) expect(Object.keys(row)).toEqual([
      "caseId", "category", "input", "initialRows", "schedule", "expected",
    ]);
  });

  it.each(FX070.cases.filter((row) => row.category === "mapping"))(
    "executes mapping row $caseId from fixture structure",
    async (row) => {
      expect(row.initialRows).toEqual([]);
      const usageKind = row.input.usage;
      if (usageKind !== "reported" && usageKind !== "estimated" &&
        usageKind !== "absent" && usageKind !== "partial") throw new Error("invalid mapping fixture");
      const pricingMode = row.input.pricing;
      const model = frozenModel({ pricing: pricingMode !== false });
      if (pricingMode === "frozen_then_drift") {
        expect(frozenModel({ priceVersion: "2026-09-01" }).pricing?.priceVersion)
          .not.toBe(model.pricing?.priceVersion);
      }
      const events: string[] = [];
      const usage = realUsage();
      const pair = makeSource(scheduledUsage(usage.application, events), hostClock(events));
      const operationRef = Object.freeze({ kind: "operation" as const,
        id: `operation:fixture-${usageKind}-${String(pricingMode)}`, revision: 2 });
      const attemptRef = Object.freeze({ kind: "attempt" as const,
        id: `attempt:fixture-${usageKind}-${String(pricingMode)}`, revision: 1 });
      const command = sourceInput(operationRef, attemptRef, usageKind, model);
      for (const initialRow of row.initialRows) {
        if (initialRow !== "winner") throw new Error("unsupported mapping fixture initial row");
        await pair.source.commit(command);
        events.length = 0;
      }
      const receipt = await pair.source.commit(command);
      expect(events).toEqual(row.schedule);
      if (row.expected.status !== undefined) expect(receipt.schemaVersion).toBe(2);
      const reason = receipt.tokenUsage.provenance === "unknown"
        ? receipt.tokenUsage.reasonCode
        : receipt.cost.status === "unknown" ? receipt.cost.reasonCode : undefined;
      if (row.expected.reason !== undefined) expect(reason).toBe(row.expected.reason);
      if (row.expected.priceVersion !== undefined) expect(receipt.pricing?.priceVersion).toBe(row.expected.priceVersion);
      if (row.expected.amountMicros !== undefined) expect(String(receipt.cost.amountMicros)).toBe(row.expected.amountMicros);
    },
  );

  it.each(FX070.cases.filter((row) => row.category === "validation"))(
    "executes validation row $caseId from fixture structure",
    async (row) => {
      for (const initialRow of row.initialRows) {
        if (typeof initialRow !== "string" || !/^schema[0-9]+$/.test(initialRow)) {
          throw new Error("unsupported validation fixture initial row");
        }
      }
      const events: string[] = [];
      let accessorCalls = 0;
      let error: unknown;
      if (row.input.dependency === "clock.now") {
        const accessorClock = Object.defineProperty({}, "now", { enumerable: true,
          get() { accessorCalls += 1; return () => ({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock:x" }); } });
        error = await capture(async () => createProviderUsageTerminalSourceV1({ schemaVersion: 1,
          clock: accessorClock, usage: realUsage().application }));
      } else if (row.input.dependency === "usage.proxy") {
        const proxy = new Proxy({}, { ownKeys() { throw new Error("SECRET_USAGE_PROXY"); } });
        error = await capture(async () => createProviderUsageTerminalSourceV1({ schemaVersion: 1,
          clock: hostClock().clock, usage: proxy }));
      } else {
        const usage = realUsage();
        let application: UsageReceiptCommitApplicationV2 = scheduledUsage(usage.application, events);
        let clock = hostClock(events).clock;
        if (row.input.inspect === "throw-foreign" || row.input.inspect === "throw-storage-unavailable") {
          application = Object.freeze({ commit: application.commit, get: application.get,
            inspect: async () => {
              events.push("inspect");
              if (row.input.inspect === "throw-storage-unavailable") {
                throw Object.freeze({ code: "STORAGE_UNAVAILABLE", message: "SECRET_STORAGE_MESSAGE" });
              }
              throw new Error("SECRET_FOREIGN_INSPECT");
            } });
        } else if (row.input.inspect === "accessor-result") {
          const result = Object.defineProperty({}, "state", { enumerable: true,
            get() { accessorCalls += 1; throw new Error("SECRET_INSPECT_ACCESSOR"); } });
          application = Object.freeze({ commit: application.commit, get: application.get,
            inspect: async () => { events.push("inspect"); return result as never; } });
        } else if (row.initialRows.includes(`schema${String(row.input.storedSchemaVersion)}`)) {
          application = Object.freeze({ commit: application.commit, get: application.get,
            inspect: async () => { events.push("inspect"); throw createUsageDomainError("STORAGE_CORRUPT"); } });
        }
        if (row.input.clock === "invalid") {
          clock = Object.freeze({ now() { events.push("clock"); return Object.freeze({
            wallTimeMs: -1, monotonicMs: 1, clockFingerprint: "bad",
          }); } });
        }
        const pair = makeSource(application, { clock, reset() {}, counts: () => ({ calls: 0, receivers: [] }) });
        const operationRef = Object.freeze({ kind: "operation" as const,
          id: `operation:fixture-validation-${String(row.input.drift ?? row.input.inspect ?? row.input.clock ?? row.input.storedSchemaVersion)}`,
          revision: 2 });
        const attemptRef = Object.freeze({ kind: "attempt" as const,
          id: "attempt:fixture-validation", revision: 1 });
        const valid = sourceInput(operationRef, attemptRef);
        const command = row.input.drift === "operationRef"
          ? Object.freeze({ ...valid, operationRef: Object.freeze({ ...operationRef, revision: 3 }) })
          : valid;
        error = await capture(() => pair.source.commit(command));
      }
      expect(error).toMatchObject({ code: row.expected.code });
      expect(events).toEqual(row.schedule);
      if (row.expected.accessorCalls !== undefined) expect(accessorCalls).toBe(row.expected.accessorCalls);
      expect(JSON.stringify(error)).not.toMatch(/SECRET_/);
    },
  );

  it.each(FX070.cases.filter((row) => row.category === "replay"))(
    "executes replay row $caseId from fixture structure",
    async (row) => {
      const events: string[] = [];
      const usage = realUsage();
      const pair = makeSource(scheduledUsage(usage.application, events), hostClock(events));
      const operationRef = Object.freeze({ kind: "operation" as const, id: "operation:fixture-replay", revision: 2 });
      const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt:fixture-replay", revision: 1 });
      let winner;
      for (const initialRow of row.initialRows) {
        if (initialRow !== "winner") throw new Error("unsupported replay fixture initial row");
        winner = await pair.source.commit(sourceInput(operationRef, attemptRef));
      }
      if (winner === undefined) throw new Error("replay fixture requires an initial winner");
      events.length = 0;
      if (row.input.stableFacts === "same") {
        expect(await pair.source.commit(sourceInput(operationRef, attemptRef))).toEqual(winner);
        expect(row.expected.status).toBe("winner");
      } else {
        const error = await capture(() => pair.source.commit(sourceInput(operationRef, attemptRef, "reported",
          frozenModel({ priceVersion: "2026-09-01" }))));
        expect(error).toMatchObject({ code: row.expected.code });
      }
      expect(events).toEqual(row.schedule);
    },
  );

  it.each(FX070.cases.filter((row) => row.category === "response_loss"))(
    "executes response-loss row $caseId from fixture structure",
    async (row) => {
      const events: string[] = [];
      const usage = realUsage();
      const operationRef = Object.freeze({ kind: "operation" as const,
        id: `operation:fixture-${String(row.input.commit)}`, revision: 2 });
      const attemptRef = Object.freeze({ kind: "attempt" as const,
        id: `attempt:fixture-${String(row.input.commit)}`, revision: 1 });
      const command = sourceInput(operationRef, attemptRef);
      for (const initialRow of row.initialRows) {
        if (initialRow !== "winner") throw new Error("unsupported response-loss fixture initial row");
        await makeSource(usage.application).source.commit(command);
      }
      let accessorCalls = 0;
      const application: UsageReceiptCommitApplicationV2 = Object.freeze({
        commit: async (input) => {
          events.push("commit");
          if (row.input.commit === "throw-after-write") {
            await usage.application.commit(input);
            throw new Error("SECRET_COMMIT_RESPONSE_LOST");
          }
          if (row.input.commit === "malformed-result") {
            return Object.defineProperty({}, "schemaVersion", { enumerable: true,
              get() { accessorCalls += 1; throw new Error("SECRET_COMMIT_ACCESSOR"); } }) as never;
          }
          throw new Error("SECRET_COMMIT_UNKNOWN");
        },
        get: (input) => usage.application.get(input),
        inspect: (input) => { events.push("inspect"); return usage.application.inspect(input); },
      });
      const pair = makeSource(application, hostClock(events));
      let result: unknown;
      try { result = await pair.source.commit(command); }
      catch (caught) { result = caught; }
      if (row.expected.status === "winner") expect(result).toMatchObject({ schemaVersion: 2 });
      if (row.expected.code !== undefined) expect(result).toMatchObject({ code: row.expected.code });
      if (row.expected.accessorCalls !== undefined) expect(accessorCalls).toBe(row.expected.accessorCalls);
      expect(events).toEqual(row.schedule);
      expect(JSON.stringify(result, (_key, value) => typeof value === "bigint" ? value.toString() : value))
        .not.toMatch(/SECRET_/);
    },
  );

  it.each(FX070.cases.filter((row) => row.category === "concurrency"))(
    "executes concurrency row $caseId from fixture structure",
    async (row) => {
      const callers = row.input.callers;
      if (typeof callers !== "number" || !Number.isSafeInteger(callers) || callers < 1) {
        throw new Error("invalid concurrency caller count");
      }
      const usage = realUsage({ barrier: row.schedule.includes("parallel") && row.initialRows.length === 0,
        barrierReaders: callers });
      const pair = makeSource(usage.application);
      const operationRef = Object.freeze({ kind: "operation" as const, id: "operation:fixture-race", revision: 2 });
      const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt:fixture-race", revision: 1 });
      const command = sourceInput(operationRef, attemptRef);
      for (const initialRow of row.initialRows) {
        if (initialRow !== "winner") throw new Error("unsupported concurrency fixture initial row");
        await pair.source.commit(command);
      }
      const calls = Array.from({ length: callers }, () => () => pair.source.commit(command));
      let receipts: readonly Awaited<ReturnType<typeof pair.source.commit>>[] = [];
      for (const step of row.schedule) {
        if (step === "parallel") receipts = await Promise.all(calls.map((call) => call()));
        else if (step === "sequential") {
          const next = [];
          for (const call of calls) next.push(await call());
          receipts = next;
        } else throw new Error("unsupported concurrency schedule step");
      }
      if (receipts.length !== callers) throw new Error("concurrency schedule did not execute all callers");
      for (const receipt of receipts) expect(receipt).toEqual(receipts[0]);
      expect({ winners: new Set(receipts.map((receipt) => receipt.receiptDigest)).size }).toEqual(row.expected);
    },
  );

  it.each([
    ["reported", "reported", undefined, 50n],
    ["estimated", "estimated", undefined, 50n],
    ["absent", "unknown", "provider_missing", null],
    ["partial", "unknown", "provider_partial", null],
  ] as const)("maps %s canonical usage and frozen pricing", async (kind, provenance, reason, amount) => {
    const usage = realUsage();
    const pair = makeSource(usage.application);
    const operationRef = Object.freeze({ kind: "operation" as const, id: `operation:${kind}`, revision: 2 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: `attempt:${kind}`, revision: 1 });
    const receipt = await pair.source.commit(sourceInput(operationRef, attemptRef, kind));
    expect(receipt.schemaVersion).toBe(2);
    expect(receipt.tokenUsage.provenance).toBe(provenance);
    if (receipt.tokenUsage.provenance === "unknown") expect(receipt.tokenUsage.reasonCode).toBe(reason);
    expect(receipt.cost.amountMicros).toBe(amount);
    expect(receipt.terminalFingerprint).toBe(sourceInput(operationRef, attemptRef, kind).artifact.artifactFingerprint);
    expect(pair.clock.counts().calls).toBe(1);
  });

  it("commits once then replays from initial inspect without Clock or commit", async () => {
    const usage = realUsage();
    const pair = makeSource(usage.application);
    const operationRef = Object.freeze({ kind: "operation" as const, id: "operation:replay", revision: 2 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt:replay", revision: 1 });
    const input = sourceInput(operationRef, attemptRef);
    const first = await pair.source.commit(input);
    const second = await pair.source.commit(input);
    expect(second).toEqual(first);
    expect(pair.clock.counts().calls).toBe(1);
    expect(usage.counts().commitCalls).toBe(1);
  });

  it("is the unique response-loss post-inspect owner", async () => {
    const usage = realUsage();
    const app = usage.application;
    let wrapperCommitCalls = 0;
    let wrapperInspectCalls = 0;
    const wrapper = {
      commit: async (input: Parameters<typeof app.commit>[0]) => { wrapperCommitCalls += 1; await app.commit(input); throw new Error("lost"); },
      get: (input: Parameters<typeof app.get>[0]) => app.get(input),
      inspect: (input: Parameters<typeof app.inspect>[0]) => { wrapperInspectCalls += 1; return app.inspect(input); },
    };
    const pair = makeSource(wrapper);
    const input = sourceInput(
      Object.freeze({ kind: "operation", id: "operation:response-loss", revision: 2 }),
      Object.freeze({ kind: "attempt", id: "attempt:response-loss", revision: 1 }),
    );
    const winner = await pair.source.commit(input);
    expect(await app.get({ schemaVersion: 1, ref: winner.ref })).toEqual(winner);
    expect({ wrapperCommitCalls, wrapperInspectCalls }).toEqual({ wrapperCommitCalls: 1, wrapperInspectCalls: 2 });
    expect(usage.counts().commitCalls).toBe(1);

    const absentUsage = realUsage();
    const absentWrapper = Object.freeze({
      commit: async () => { throw new Error("unknown-before-write"); },
      get: (request: Parameters<typeof absentUsage.application.get>[0]) => absentUsage.application.get(request),
      inspect: (request: Parameters<typeof absentUsage.application.inspect>[0]) => absentUsage.application.inspect(request),
    });
    const failed = makeSource(absentWrapper);
    await expect(failed.source.commit(sourceInput(
      Object.freeze({ kind: "operation", id: "operation:unknown", revision: 2 }),
      Object.freeze({ kind: "attempt", id: "attempt:unknown", revision: 1 }),
    ))).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
  });

  it("converges two absent callers on one Atomic winner", async () => {
    const usage = realUsage({ barrier: true });
    const pair = makeSource(usage.application);
    const input = sourceInput(
      Object.freeze({ kind: "operation", id: "operation:race", revision: 2 }),
      Object.freeze({ kind: "attempt", id: "attempt:race", revision: 1 }),
    );
    const [left, right] = await Promise.all([pair.source.commit(input), pair.source.commit(input)]);
    expect(left).toEqual(right);
    expect(usage.counts().commitCalls).toBe(2);
    expect(pair.clock.counts().calls).toBe(2);
  });

  it("fails relation drift before Store/Clock and rebuilds a safe error", async () => {
    const usage = realUsage();
    const pair = makeSource(usage.application);
    const operationRef = Object.freeze({ kind: "operation" as const, id: "operation:drift", revision: 2 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt:drift", revision: 1 });
    const valid = sourceInput(operationRef, attemptRef);
    const error = await capture(() => pair.source.commit(Object.freeze({
      ...valid, operationRef: Object.freeze({ ...operationRef, revision: 3 }),
    })));
    expect(error).toMatchObject({ name: "ModelDomainError", code: "RECONCILIATION_REQUIRED",
      message: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" });
    expect(Object.keys(error as object)).toEqual(["name", "code", "retry", "recovery"]);
    expect(pair.clock.counts().calls).toBe(0);
    expect(usage.counts()).toEqual({ getCalls: 0, commitCalls: 0 });
    for (const marker of FX070.sensitiveMarkers) expect(JSON.stringify(error)).not.toContain(marker);
  });

  it("rejects dependency accessors/extras and preserves captured receivers without runtime reread", async () => {
    let accessorCalls = 0;
    const accessorClock = Object.defineProperty({}, "now", { enumerable: true,
      get() { accessorCalls += 1; return () => ({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock:x" }); } });
    expect(() => createProviderUsageTerminalSourceV1({ schemaVersion: 1, clock: accessorClock,
      usage: realUsage().application })).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));
    expect(accessorCalls).toBe(0);
    expect(() => createProviderUsageTerminalSourceV1({ schemaVersion: 1,
      clock: { now: () => ({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock:x" }), extra: true },
      usage: realUsage().application })).toThrowError(expect.objectContaining({ code: "MODEL_INPUT_INVALID" }));

    const usage = realUsage();
    const original = usage.application;
    let commitReceiver: unknown;
    let inspectReceiver: unknown;
    const wrapper = {
      commit: function (input: Parameters<typeof original.commit>[0]) { commitReceiver = this; return original.commit(input); },
      get: function (input: Parameters<typeof original.get>[0]) { return original.get(input); },
      inspect: function (input: Parameters<typeof original.inspect>[0]) { inspectReceiver = this; return original.inspect(input); },
    };
    const clock = hostClock();
    const pair = makeSource(wrapper, clock);
    const capturedCommit = wrapper.commit;
    const capturedInspect = wrapper.inspect;
    wrapper.commit = async () => { throw new Error("replacement"); };
    wrapper.inspect = async () => { throw new Error("replacement"); };
    const receipt = await pair.source.commit(sourceInput(
      Object.freeze({ kind: "operation", id: "operation:capture", revision: 2 }),
      Object.freeze({ kind: "attempt", id: "attempt:capture", revision: 1 }),
    ));
    expect(receipt.schemaVersion).toBe(2);
    expect(commitReceiver).toBe(wrapper);
    expect(inspectReceiver).toBe(wrapper);
    expect(clock.counts().receivers).toEqual([clock.clock]);
    expect(capturedCommit).not.toBe(wrapper.commit);
    expect(capturedInspect).not.toBe(wrapper.inspect);
  });

  it("maps invalid Clock after absent inspect to USAGE_UNAVAILABLE with commit=0", async () => {
    const usage = realUsage();
    const clock = { now: () => ({ wallTimeMs: -1, monotonicMs: 1, clockFingerprint: "bad" }) };
    const source = createProviderUsageTerminalSourceV1({ schemaVersion: 1, clock, usage: usage.application });
    await expect(source.commit(sourceInput(
      Object.freeze({ kind: "operation", id: "operation:clock", revision: 2 }),
      Object.freeze({ kind: "attempt", id: "attempt:clock", revision: 1 }),
    ))).rejects.toMatchObject({ code: "USAGE_UNAVAILABLE", retry: "same_operation" });
    expect(usage.counts().commitCalls).toBe(0);
  });

  it("closed-decodes hostile inspect and commit results without invoking accessors or leaking errors", async () => {
    const operationRef = Object.freeze({ kind: "operation" as const, id: "operation:foreign-result", revision: 2 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt:foreign-result", revision: 1 });
    const command = sourceInput(operationRef, attemptRef);
    const base = realUsage();
    let accessorCalls = 0;
    const accessorInspect = Object.defineProperty({}, "state", { enumerable: true,
      get() { accessorCalls += 1; throw new Error("SECRET_INSPECT_ACCESSOR"); } });
    const hostileInspect = Object.freeze({
      commit: base.application.commit,
      get: base.application.get,
      inspect: async () => accessorInspect as never,
    });
    const inspectError = await capture(() => makeSource(hostileInspect).source.commit(command));
    expect(inspectError).toMatchObject({ code: "USAGE_UNAVAILABLE", message: "USAGE_UNAVAILABLE" });
    expect(JSON.stringify(inspectError)).not.toContain("SECRET_INSPECT_ACCESSOR");
    expect(accessorCalls).toBe(0);

    const proxyInspect = Object.freeze({
      commit: base.application.commit,
      get: base.application.get,
      inspect: async () => new Proxy({}, { ownKeys() { throw new Error("SECRET_INSPECT_PROXY"); } }) as never,
    });
    const proxyError = await capture(() => makeSource(proxyInspect).source.commit(command));
    expect(proxyError).toMatchObject({ code: "USAGE_UNAVAILABLE", message: "USAGE_UNAVAILABLE" });
    expect(JSON.stringify(proxyError)).not.toContain("SECRET_INSPECT_PROXY");

    const cycle: Record<string, unknown> = { state: "present" };
    cycle.receipt = cycle;
    const cyclicInspect = Object.freeze({
      commit: base.application.commit,
      get: base.application.get,
      inspect: async () => cycle as never,
    });
    await expect(makeSource(cyclicInspect).source.commit(command))
      .rejects.toMatchObject({ code: "USAGE_UNAVAILABLE" });

    const absent = realUsage();
    const malformedCommitResult = Object.defineProperty({}, "schemaVersion", { enumerable: true,
      get() { accessorCalls += 1; throw new Error("SECRET_COMMIT_ACCESSOR"); } });
    const hostileCommit = Object.freeze({
      commit: async () => malformedCommitResult as never,
      get: absent.application.get,
      inspect: absent.application.inspect,
    });
    const commitError = await capture(() => makeSource(hostileCommit).source.commit(command));
    expect(commitError).toMatchObject({ code: "RECONCILIATION_REQUIRED", message: "RECONCILIATION_REQUIRED" });
    expect(JSON.stringify(commitError)).not.toContain("SECRET_COMMIT_ACCESSOR");
    expect(accessorCalls).toBe(0);
  });

  it("contains no foreign Application deep import, latest lookup, Map repository, second Clock or pricing owner", () => {
    expect(SOURCE).toContain('from "../core/index.js"');
    expect(SOURCE).not.toMatch(/session\/core\/application|operation-service|resolve-model\.js|model-admin\.js/);
    expect(SOURCE).not.toMatch(/Date\.now|new Map<[^>]*Usage|latest|currentModel|attemptRepository|pricingCache/);
    expect(SOURCE.match(/validateProviderArtifactFinishedV1\(input\)/g)).toHaveLength(1);
    expect(SOURCE).not.toContain("Function.prototype.bind");
  });
});

function runtimeIdentity(): RuntimeIdentity {
  const app = Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 });
  const ownerSubjectId = "usage-operation-owner";
  return Object.freeze({ app, ownerSubjectId, runtimeInstanceId: "usage-operation-runtime",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId }) });
}

describe("CTR-087 real Usage + Operation composition", () => {
  it("shares one Usage Application/Store and Host Clock across applied→replayed→new-key no_change", async () => {
    const row = FX070.cases.find((candidate) => candidate.category === "operation_combo");
    if (row === undefined) throw new Error("operation_combo fixture row required");
    const commandCount = row.input.commands;
    if (typeof commandCount !== "number" || !Number.isSafeInteger(commandCount) || commandCount < 0) {
      throw new Error("invalid operation_combo command count");
    }
    let leaseTime = 10;
    const leaseKernel = createLeaseStoreKernel({ clock: Object.freeze({ now: () => Object.freeze({
      wallTimeMs: ++leaseTime, monotonicMs: leaseTime, clockFingerprint: "clock:lease-usage-operation",
    }) }) });
    const atomicKernel = createAtomicStoreKernel({ cursorEpoch: D("usage-operation-cursor"),
      assertCurrentFence: leaseKernel.assertCurrentFence });
    let operationCommits = 0;
    let usageCommits = 0;
    let usageGets = 0;
    const atomicStore: AtomicStorePort = Object.freeze({
      get: <T extends CanonicalStoreData>(input: StoreGet<T>) => {
        if (input.kind === "model.usage-receipt") usageGets += 1;
        return atomicKernel.get(input);
      },
      list: <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
      commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>) => {
        if (input.kind === "operation.aggregate") operationCommits += 1;
        if (input.kind === "model.usage-receipt") usageCommits += 1;
        return atomicKernel.commit(input);
      },
    });
    const leaseStore: LeaseStorePort = Object.freeze({
      acquire: (input) => leaseKernel.acquire(input), renew: (input) => leaseKernel.renew(input),
      release: (input) => leaseKernel.release(input),
    });
    const repository = createOperationRepository({ runtimeIdentity: runtimeIdentity(), atomicStore, leaseStore });
    const usageRepository = bindUsageReceiptStoreV2(Object.freeze({ schemaVersion: 1 as const,
      store: atomicStore, owner: Object.freeze({ appId: "prologue.test", ownerSubjectId: "usage-operation-owner" }) }));
    const usageApplication = bindUsageReceiptCommitV2(Object.freeze({ schemaVersion: 1 as const,
      repository: usageRepository }));

    const host = hostClock();
    const nowDescriptor = Object.getOwnPropertyDescriptor(host.clock, "now")!;
    const capturedNow = nowDescriptor.value as typeof host.clock.now;
    const hostClockReceiver = host.clock;
    const effects = Object.freeze({ sampleClock() { return capturedNow.call(hostClockReceiver); } });
    const getDescriptor = Object.getOwnPropertyDescriptor(usageApplication, "get")!;
    const capturedGet = getDescriptor.value as UsageReceiptCommitApplicationV2["get"];
    const originalUsageApplication = usageApplication;
    const usageView = Object.freeze({ get(input: Parameters<typeof capturedGet>[0]) {
      return capturedGet.call(originalUsageApplication, input);
    } });
    const operation = createOperationApplicationService({ runtimeIdentity: runtimeIdentity(), repository,
      effects, usageReceipts: usageView });
    const prepared = await operation.prepare({ kind: "model_call", sessionRef: SESSION,
      operationId: "operation:usage-combo", inputFingerprint: D("combo-input"), idempotencyKey: "combo:prepare" });
    const attempted = await operation.prepareAttempt({ operationRef: prepared.committedOperationRef,
      attemptId: "attempt:usage-combo", idempotencyKey: "combo:attempt" });
    const dispatched = await operation.markDispatched({ operationRef: attempted.committedOperationRef,
      attemptRef: attempted.changedAttemptRef!, dispatchFingerprint: D("combo-dispatch"), idempotencyKey: "combo:dispatch" });
    operationCommits = 0; usageCommits = 0; host.reset();

    const usageSource = createProviderUsageTerminalSourceV1(Object.freeze({ schemaVersion: 1 as const,
      clock: host.clock, usage: usageApplication }));
    const publishedResultRef = Object.freeze({ kind: "result-resource" as const,
      id: "result-resource:usage-combo", revision: 1 });
    let usageReceipt: Awaited<ReturnType<typeof usageSource.commit>> | undefined;
    let settleA: Parameters<typeof operation.settleAttempt>[0] | undefined;
    let applied: Awaited<ReturnType<typeof operation.settleAttempt>> | undefined;
    let replayed: Awaited<ReturnType<typeof operation.settleAttempt>> | undefined;
    let noChange: Awaited<ReturnType<typeof operation.settleAttempt>> | undefined;
    const actualSchedule: string[] = [];
    const executeUsage = async () => {
      usageReceipt = await usageSource.commit(sourceInput(dispatched.committedOperationRef,
        dispatched.changedAttemptRef!));
      settleA = Object.freeze({ operationRef: dispatched.committedOperationRef,
        attemptRef: dispatched.changedAttemptRef!,
        outcome: Object.freeze({ kind: "completed" as const, terminalResultRef: publishedResultRef }),
        usageReceiptRefs: Object.freeze([usageReceipt.ref]),
        usageReceiptDigests: Object.freeze([usageReceipt.receiptDigest]),
        resultResourceRefs: Object.freeze([publishedResultRef]), terminalFingerprint: usageReceipt.terminalFingerprint,
        idempotencyKey: "fx070:settle:applied" });
      usageGets = 0;
    };
    for (const initialRow of row.initialRows) {
      if (initialRow !== "usage") throw new Error("unsupported operation_combo initial row");
      await executeUsage();
    }
    let remainingCommands = commandCount;
    for (const step of row.schedule) {
      if (step === "usage") {
        await executeUsage();
        actualSchedule.push(step);
        continue;
      }
      if (remainingCommands === 0) break;
      if (settleA === undefined) throw new Error("operation_combo usage step must precede commands");
      if (step === "applied") applied = await operation.settleAttempt(settleA);
      else if (step === "replayed") replayed = await operation.settleAttempt(settleA);
      else if (step === "no_change") {
        if (applied === undefined || applied.changedAttemptRef === undefined) {
          throw new Error("operation_combo applied result required");
        }
        noChange = await operation.settleAttempt(Object.freeze({ ...settleA,
          operationRef: applied.committedOperationRef, attemptRef: applied.changedAttemptRef,
          idempotencyKey: "fx070:settle:no-change" }));
      } else throw new Error("unsupported operation_combo schedule step");
      remainingCommands -= 1;
      actualSchedule.push(step);
    }
    if (remainingCommands !== 0 || usageReceipt === undefined || settleA === undefined ||
      applied === undefined || replayed === undefined || noChange === undefined) {
      throw new Error("operation_combo fixture did not execute the complete schedule");
    }
    expect(applied.disposition).toBe("applied");
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.committedOperationRef).toEqual(applied.committedOperationRef);
    expect(replayed.changedAttemptRef).toEqual(applied.changedAttemptRef);
    expect(noChange.disposition).toBe("no_change");
    expect(noChange.committedOperationRef).toEqual(applied.committedOperationRef);
    expect(noChange.changedAttemptRef).toBeUndefined();
    expect(actualSchedule).toEqual(row.schedule);
    expect(["usage", applied.disposition, replayed.disposition, noChange.disposition]).toEqual(actualSchedule);
    expect(host.counts().calls).toBe(row.expected.clockCalls);
    expect(host.counts().receivers).toEqual([host.clock, host.clock, host.clock]);
    expect(operationCommits).toBe(row.expected.operationCas);
    expect(usageCommits).toBe(1);
    expect(usageGets).toBe(row.expected.usageGets);
    expect(Object.keys(usageView)).toEqual(["get"]);
    expect(Object.keys(usageApplication)).toEqual(["commit", "get", "inspect"]);
    expect(originalUsageApplication).toBe(usageApplication);

    const beforeForge = { clock: host.counts().calls, operationCommits };
    await expect(operation.settleAttempt(Object.freeze({ ...settleA,
      usageReceiptDigests: Object.freeze([D("forged")]), idempotencyKey: "fx070:settle:forged" })))
      .rejects.toMatchObject({ code: "OPERATION_INVALID" });
    expect({ clock: host.counts().calls, operationCommits }).toEqual(beforeForge);
  });
});
