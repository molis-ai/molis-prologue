import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import { createM2AppDataSourceV1 } from "../../src/app-data/adapters/m2-app-data-source.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  type CanonicalStoreData,
  type StoreCommit,
} from "../../src/kernel/store.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.dep", ownerSubjectId: "owner:dep" });
const RUNTIME_ID = "runtime.dep.001";
const ZERO = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as const;

type Calls = {
  trackerLoad: number;
  trackerCas: number;
  atomicInspection: number;
  secureInspection: number;
  stage: number;
  header: number;
  publish: number;
  terminalize: number;
  prune: number;
};

function validProjection(calls: Calls) {
  return Object.freeze({
    async inspectSecureStage() {
      calls.secureInspection += 1;
      return Object.freeze({ kind: "absent" as const });
    },
    async inspectSecurePublish() {
      calls.secureInspection += 1;
      return Object.freeze({ kind: "absent" as const });
    },
  });
}

function harness(projection: (calls: Calls) => unknown): Readonly<{ input: Record<string, unknown>; calls: Calls }> {
  const calls: Calls = {
    trackerLoad: 0,
    trackerCas: 0,
    atomicInspection: 0,
    secureInspection: 0,
    stage: 0,
    header: 0,
    publish: 0,
    terminalize: 0,
    prune: 0,
  };
  const rawStore = createAtomicStoreKernel({ cursorEpoch: ZERO });
  const store = Object.freeze({
    async get<T extends CanonicalStoreData>(input: Parameters<typeof rawStore.get<T>>[0]) {
      calls.trackerLoad += 1;
      return rawStore.get(input);
    },
    list: rawStore.list.bind(rawStore),
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      if (input.kind === "app-data-secure-commit-recovery") calls.trackerCas += 1;
      if (input.kind === "app-data-record") calls.header += 1;
      return rawStore.commit(input);
    },
    async [ATOMIC_COMMIT_RECOVERY_INSPECTION](input: Parameters<typeof rawStore[typeof ATOMIC_COMMIT_RECOVERY_INSPECTION]>[0]) {
      calls.atomicInspection += 1;
      return rawStore[ATOMIC_COMMIT_RECOVERY_INSPECTION](input);
    },
  });
  const secureContent = Object.freeze({
    async provisionKeyScope() { throw new Error("not reached"); },
    async write() { throw new Error("not reached"); },
    async authorizeUse() { throw new Error("not reached"); },
    async destroy() { throw new Error("not reached"); },
    async beginStage() { calls.stage += 1; throw new Error("not reached"); },
    async inspectStage() { throw new Error("not reached"); },
    async publish() { calls.publish += 1; throw new Error("not reached"); },
    async listUnpublished() { throw new Error("not reached"); },
  });
  return {
    input: {
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store,
      clock: Object.freeze({ now: () => Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "dep-clock" }) }),
      attachments: createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({ runtimeInstanceId: RUNTIME_ID }),
      secureContent,
      secureRecoveryInspection: projection(calls),
      secureAvailability: Object.freeze({ schemaVersion: 1, state: "ready" }),
    },
    calls,
  };
}

function expectZero(calls: Calls): void {
  expect(calls).toEqual({
    trackerLoad: 0,
    trackerCas: 0,
    atomicInspection: 0,
    secureInspection: 0,
    stage: 0,
    header: 0,
    publish: 0,
    terminalize: 0,
    prune: 0,
  });
}

function invokeFactory(input: unknown): unknown {
  return Reflect.apply(createM2AppDataSourceV1, undefined, [input]);
}

describe("WO-ITEM-27-013 factory dependency closed gate", () => {
  it.each([
    ["missing", (calls: Calls) => validProjection(calls)],
    ["extra", (calls: Calls) => Object.freeze({ ...validProjection(calls), extra: true })],
    ["inherited", (calls: Calls) => Object.freeze(Object.create(validProjection(calls)) as object)],
    ["explicit undefined", (calls: Calls) => Object.freeze({ inspectSecureStage: undefined, inspectSecurePublish: validProjection(calls).inspectSecurePublish })],
    ["malformed method", (calls: Calls) => Object.freeze({ inspectSecureStage: 1, inspectSecurePublish: validProjection(calls).inspectSecurePublish })],
    ["non-frozen", (calls: Calls) => ({ ...validProjection(calls) })],
  ])("rejects %s at the projection gate with every downstream counter at zero", (label, projection) => {
    const env = harness(projection);
    if (label === "missing") delete env.input.secureRecoveryInspection;
    expect(() => invokeFactory(env.input)).toThrowError(expect.objectContaining({
      code: "RUNTIME_OPTIONS_INVALID",
      message: "RUNTIME_OPTIONS_INVALID",
    }));
    expectZero(env.calls);
  });

  it("rejects accessors without invoking them or any downstream owner", () => {
    let getterCalls = 0;
    const env = harness((calls) => {
      const projection: Record<string, unknown> = {};
      Object.defineProperty(projection, "inspectSecureStage", {
        enumerable: true,
        configurable: false,
        get() { getterCalls += 1; return validProjection(calls).inspectSecureStage; },
      });
      Object.defineProperty(projection, "inspectSecurePublish", {
        enumerable: true,
        configurable: false,
        value: validProjection(calls).inspectSecurePublish,
        writable: false,
      });
      return Object.freeze(projection);
    });
    expect(() => invokeFactory(env.input)).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    expect(getterCalls).toBe(0);
    expectZero(env.calls);
  });

  it("rejects symbol keys and proxy descriptor failures without downstream effects", () => {
    const symbolEnv = harness((calls) => Object.freeze({ ...validProjection(calls), [Symbol("extra")]: true }));
    expect(() => invokeFactory(symbolEnv.input)).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    expectZero(symbolEnv.calls);

    const proxyEnv = harness((calls) => new Proxy(validProjection(calls), {
      getOwnPropertyDescriptor() { throw new Error("must remain private"); },
    }));
    expect(() => invokeFactory(proxyEnv.input)).toThrowError(expect.objectContaining({
      code: "RUNTIME_OPTIONS_INVALID",
      message: "RUNTIME_OPTIONS_INVALID",
    }));
    expectZero(proxyEnv.calls);
  });
});
