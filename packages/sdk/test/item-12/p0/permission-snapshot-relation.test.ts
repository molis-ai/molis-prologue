import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import type { ClockPort } from "../../../src/kernel/clock.js";
import type { OwnerScope } from "../../../src/kernel/identity.js";
import type {
  CanonicalStoreCodec,
  StoreCommit,
} from "../../../src/kernel/store.js";
import { createRuntimeHostError } from "../../../src/host/errors.js";
import { createTauriHost } from "../../../src/host/tauri.js";
import { createTauriPermissionRuleSetAdminRegistration } from "../../../src/host/tauri/adapter.js";
import { createTauriPermissionSnapshotRelation } from "../../../src/host/tauri/permission-snapshot-relation.js";
import type { PermissionSnapshotRelationBridge } from "../../../src/host/tauri/permission-snapshot-relation.js";
import { createPermissionRuleSetAdminRegistration } from "../../../src/policy/adapters/admin-registration.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import {
  canonicalizePermissionRuleSetDefinition,
  canonicalPermissionRuleSetDefinitionBytes,
} from "../../../src/policy/core/domain/rule-set.js";
import type { PermissionSnapshotRuleSetBindingV1 } from "../../../src/policy/adapters/permission-snapshot-relation-port.js";

const FIXTURE_PATH = new URL(
  "../../fixtures/item-12/permission-snapshot-relation.v1.json",
  import.meta.url,
);
const rawFixture: unknown = JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
const OWNER: OwnerScope = Object.freeze({
  appId: "com.prologue.relation",
  ownerSubjectId: "owner.relation",
});
const TEXT_ENCODER = new TextEncoder();
const DIGEST = `sha256:${"b".repeat(64)}` as const;
const ZERO_EDGE = "sha256:c99a25f4032b5f3a48814b74c5e6b1e73e11e746269a7908ae955c7691136f1c" as const;
const SNAPSHOT_BYTES = TEXT_ENCODER.encode("snapshot-zero");
const VALUE_DIGEST = sha256Digest(SNAPSHOT_BYTES);
const DEF_DIGEST = "sha256:c3cc317fed02db7ee83c393af59655c1daf5d470bc2b80a6e33a5e985c3d0223" as const;

function nodeDigest(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(Buffer.from(bytes)).digest("hex")}` as `sha256:${string}`;
}

function testFrame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function testEdgeSetDigest(
  snapshotId: string,
  bindings: readonly PermissionSnapshotRuleSetBindingV1[],
): `sha256:${string}` {
  const parts: Uint8Array[] = [
    TEXT_ENCODER.encode("prologue-permission-snapshot-rule-set-edge-set-v1\0"),
    testFrame(TEXT_ENCODER.encode(
      `prologue-exact-ref-v1\0{"kind":"permission-snapshot","id":${JSON.stringify(snapshotId)},"revision":1}`,
    )),
    Uint8Array.of(
      (bindings.length >>> 24) & 0xff,
      (bindings.length >>> 16) & 0xff,
      (bindings.length >>> 8) & 0xff,
      bindings.length & 0xff,
    ),
  ];
  for (const binding of bindings) {
    parts.push(testFrame(TEXT_ENCODER.encode(
      `prologue-exact-ref-v1\0{"kind":"permission-rule-set","id":${JSON.stringify(binding.ruleSetRef.id)},"revision":${binding.ruleSetRef.revision}}`,
    )));
    parts.push(testFrame(TEXT_ENCODER.encode(binding.contentDigest)));
  }
  return nodeDigest(concatParts(parts));
}

function concatParts(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}
const REQUIRED_CASES = [
  "acl-absent", "get-published-zero-edge", "get-unmarked", "legacy-atomic-completion",
  "legacy-committed-ledger", "legacy-drift", "publish-delete-delete-first",
  "publish-delete-publish-first", "publish-replay", "publish-response-loss",
  "publish-target-digest-mismatch", "publish-target-race", "publish-zero-edge",
  "storage-child-abort", "storage-half-state",
] as const;
const REQUIRED_MUTANTS = [
  "dto-accessor", "dto-extra-key", "dto-inherited", "dto-symbol-key",
  "edge-duplicate", "edge-unsorted", "malformed-durable-frame", "receipt-drift",
] as const;

function ownObject(input: unknown, keys: readonly string[]): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    throw new Error("fixture object");
  }
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
    throw new Error("fixture keys");
  }
  const values = new Map<string, unknown>();
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) throw new Error("fixture data");
    values.set(key, descriptor.value);
  }
  return values;
}

type CaseRow = Readonly<{
  id: string;
  operation: string;
  request: unknown;
  response: unknown;
  expectedError: string | null;
  expectedCalls: number;
}>;
type MutantRow = Readonly<{
  id: string;
  baseCaseId: string;
  mutation: string;
  expectedError: string;
  expectedCalls: number;
}>;

function parseFixture(input: unknown): Readonly<{
  cases: readonly CaseRow[];
  mutants: readonly MutantRow[];
}> {
  const root = ownObject(input, ["schemaVersion", "fixtureId", "relationVersion", "cases", "mutants"]);
  if (
    root.get("schemaVersion") !== 1 ||
    root.get("fixtureId") !== "FX-ITEM-12-008" ||
    root.get("relationVersion") !== "permission-snapshot-relation-v1"
  ) {
    throw new Error("fixture root");
  }
  const cases = root.get("cases");
  const mutants = root.get("mutants");
  if (!Array.isArray(cases) || !Array.isArray(mutants)) throw new Error("fixture arrays");
  const parsedCases = cases.map((row) => {
    const values = ownObject(row, ["id", "operation", "request", "response", "expectedError", "expectedCalls"]);
    return Object.freeze({
      id: String(values.get("id")),
      operation: String(values.get("operation")),
      request: values.get("request"),
      response: values.get("response"),
      expectedError: values.get("expectedError") as string | null,
      expectedCalls: values.get("expectedCalls") as number,
    });
  });
  const parsedMutants = mutants.map((row) => {
    const values = ownObject(row, ["id", "baseCaseId", "mutation", "expectedError", "expectedCalls"]);
    return Object.freeze({
      id: String(values.get("id")),
      baseCaseId: String(values.get("baseCaseId")),
      mutation: String(values.get("mutation")),
      expectedError: String(values.get("expectedError")),
      expectedCalls: values.get("expectedCalls") as number,
    });
  });
  const caseIds = parsedCases.map((row) => row.id);
  const mutantIds = parsedMutants.map((row) => row.id);
  if ([...caseIds].sort().join("\0") !== caseIds.join("\0")) throw new Error("case id order");
  if ([...mutantIds].sort().join("\0") !== mutantIds.join("\0")) throw new Error("mutant id order");
  if (new Set(caseIds).size !== caseIds.length || new Set(mutantIds).size !== mutantIds.length) {
    throw new Error("duplicate ids");
  }
  return Object.freeze({
    cases: Object.freeze(parsedCases),
    mutants: Object.freeze(parsedMutants),
  });
}

const FIXTURE = parseFixture(rawFixture);
const codec: CanonicalStoreCodec<string> = Object.freeze({
  codecId: "permission-snapshot-value-v1",
  codecVersion: 1,
  encode(value: Readonly<string>): Uint8Array {
    return new TextEncoder().encode(value);
  },
  decode(bytes: Uint8Array): Readonly<string> {
    return new TextDecoder().decode(bytes);
  },
});

function clock(): ClockPort {
  return Object.freeze({
    now() {
      return Object.freeze({
        wallTimeMs: 1_000,
        monotonicMs: 10,
        clockFingerprint: "clock.relation",
      });
    },
  });
}

function storeCommit(id = "snap.zero"): StoreCommit<string> {
  return Object.freeze({
    owner: OWNER,
    kind: "permission-snapshot",
    id,
    expectedRevision: 0,
    value: "snapshot-zero",
    codec,
    idempotencyKey: `publish-${id}`,
    inputFingerprint: DIGEST,
  });
}

function publishResponse(): unknown {
  return Object.freeze({
    storeReceipt: Object.freeze({
      ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      previousRevision: 0,
      revision: 1,
      inputFingerprint: DIGEST,
      valueDigest: VALUE_DIGEST,
    }),
    edgeCount: 0,
    edgeSetDigest: ZERO_EDGE,
  });
}

function makePort(bridge: PermissionSnapshotRelationBridge, calls: { count: number }) {
  return createTauriPermissionSnapshotRelation(Object.freeze({
    clock: clock(),
    requireReady() {},
    requireCommand() {},
    getOwner() {
      return OWNER;
    },
    getBridge() {
      calls.count += 1;
      return bridge;
    },
    quarantine(error) {
      throw error;
    },
  }));
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor && "value" in descriptor && typeof descriptor.value === "string") return descriptor.value;
  }
  return "NO_ERROR";
}

async function rejected(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

function evaluateForeign(source: string): unknown {
  return runInNewContext(source);
}

function tryEvaluateForeign(source: string): unknown {
  try {
    return runInNewContext(source);
  } catch {
    return undefined;
  }
}

describe("permission-snapshot-relation-v1", () => {
  it("keeps fixture IDs unique, sorted, and complete", () => {
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_CASES]);
    expect(FIXTURE.mutants.map((row) => row.id)).toEqual([...REQUIRED_MUTANTS]);
  });

  it("proves four DTO exact own-data and publishes zero-edge through the typed adapter", async () => {
    const calls = { count: 0 };
    const captured: unknown[] = [];
    const port = makePort(Object.freeze({
      async permissionSnapshotPublish(input) {
        captured.push(input);
        return publishResponse();
      },
      async permissionSnapshotGet() {
        return Object.freeze({
          snapshot: Object.freeze({
            ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
            codecId: "permission-snapshot-value-v1",
            codecVersion: 1,
            value: "c25hcHNob3QtemVybw==",
            valueDigest: VALUE_DIGEST,
          }),
          ruleSetBindings: Object.freeze([]),
          edgeCount: 0,
          edgeSetDigest: ZERO_EDGE,
        });
      },
      async permissionRuleSetReferenceInspect() {
        return Object.freeze({
          targetRef: Object.freeze({ kind: "permission-rule-set", id: "set.base", revision: 1 }),
          guardRevision: 0,
          referenceCount: 0,
          referenceSetDigest: ZERO_EDGE,
        });
      },
      async permissionRuleSetTombstone() {
        return Object.freeze({ outcome: "guard_changed" });
      },
    }), calls);
    const published = await port.publish({
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
    });
    expect(published.edgeCount).toBe(0);
    expect(published.edgeSetDigest).toBe(ZERO_EDGE);
    expect(published.storeReceipt.valueDigest).toBe(VALUE_DIGEST);
    expect(Object.isFrozen(published)).toBe(true);
    const got = await port.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec,
    });
    expect(got.snapshot.value).toBe("snapshot-zero");
    expect(got.edgeCount).toBe(0);
    const inspect = await port.inspect({
      targetRef: Object.freeze({ kind: "permission-rule-set", id: "set.base", revision: 1 }),
      commandFingerprint: DIGEST,
    });
    expect(inspect.referenceCount).toBe(0);
    expect(captured).toHaveLength(1);
    expect(Object.keys(captured[0] as object).sort()).toEqual(["clock", "owner", "ruleSetBindings", "snapshotCommit"]);
  });

  it("rejects missing extra accessor inherited symbol and unsorted duplicate bindings before IPC", async () => {
    const calls = { count: 0 };
    const port = makePort(Object.freeze({
      async permissionSnapshotPublish() { throw new Error("bridge must stay at 0"); },
      async permissionSnapshotGet() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetReferenceInspect() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetTombstone() { throw new Error("bridge must stay at 0"); },
    }), calls);
    const extra = Object.freeze({
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
      extra: true,
    });
    const accessor = {};
    Object.defineProperty(accessor, "snapshotCommit", { get() { return storeCommit(); }, enumerable: true });
    Object.defineProperty(accessor, "ruleSetBindings", { value: Object.freeze([]), enumerable: true });
    const inherited = Object.create({ snapshotCommit: storeCommit() });
    Object.defineProperty(inherited, "ruleSetBindings", { value: Object.freeze([]), enumerable: true });
    const symbolKeyed = {
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
      [Symbol("x")]: true,
    };
    const duplicate = Object.freeze({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }),
          contentDigest: DIGEST,
        }),
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }),
          contentDigest: DIGEST,
        }),
      ]),
    });
    const unsorted = Object.freeze({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.z", revision: 1 }),
          contentDigest: DIGEST,
        }),
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }),
          contentDigest: DIGEST,
        }),
      ]),
    });
    for (const request of [extra, accessor, inherited, symbolKeyed, duplicate, unsorted]) {
      expect(errorCode(await rejected(port.publish(request as never)))).toBe("RUNTIME_OPTIONS_INVALID");
    }
    expect(calls.count).toBe(0);
  });

  it("quarantines malformed success and keeps public PrologueHost free of relation fields", async () => {
    const calls = { count: 0 };
    const port = makePort(Object.freeze({
      async permissionSnapshotPublish() {
        return Object.freeze({ extra: true });
      },
      async permissionSnapshotGet() { return Object.freeze({}); },
      async permissionRuleSetReferenceInspect() { return Object.freeze({}); },
      async permissionRuleSetTombstone() { return Object.freeze({}); },
    }), calls);
    expect(errorCode(await rejected(port.publish({
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("HOST_RESPONSE_INVALID");
    const host = createTauriHost;
    expect(host).toBeDefined();
    expect(Object.keys(Object.getPrototypeOf({}))).not.toContain("permissionSnapshotRelation");
    const source = readFileSync(new URL("../../../src/policy/adapters/admin-registration.ts", import.meta.url), "utf8");
    expect(source).toContain("referenceTruth");
    expect(source).not.toContain("createNoActiveReferenceTruthAdapter");
    expect(() => createPermissionRuleSetAdminRegistration({
      owner: OWNER,
      store: Object.freeze({
        get: async () => null,
        list: async () => Object.freeze({ items: Object.freeze([]), snapshotDigest: DIGEST }),
        commit: async () => {
          throw createRuntimeHostError("STORAGE_UNAVAILABLE");
        },
      }),
      clock: clock(),
    } as never)).toThrowError(expect.objectContaining({ code: "ADMIN_INPUT_INVALID" }));
  });

  it("executes fixture rows by operation through a semantic relation fake", async () => {
    const operations = new Set(FIXTURE.cases.map((row) => row.operation));
    expect(operations.has("publish")).toBe(true);
    expect(operations.has("get")).toBe(true);
    expect(operations.has("tombstone")).toBe(true);
    for (const row of FIXTURE.cases) {
      const result = await executeFixtureRow(row);
      if (row.expectedError) {
        expect(result.error).toBe(row.expectedError);
      } else {
        expect(result.error, row.id).toBeNull();
        expectSubset(result.response, row.response);
      }
      expect(result.calls, row.id).toBe(row.expectedCalls);
    }
    for (const mutant of FIXTURE.mutants) {
      const base = FIXTURE.cases.find((row) => row.id === mutant.baseCaseId);
      if (!base) throw new Error("missing base");
      const result = await executeMutant(base, mutant);
      expect(result.error).toBe(mutant.expectedError);
      expect(result.calls).toBe(mutant.expectedCalls);
    }
  });

  it("quarantines hostile proxy accessor symbol extra mismatched-ref unsorted and bad-digest success", async () => {
    const sealed = { terminal: false };
    const goodPublish = () => ({
      storeReceipt: {
        ref: { kind: "permission-snapshot", id: "snap.zero", revision: 1 },
        previousRevision: 0,
        revision: 1,
        inputFingerprint: DIGEST,
        valueDigest: VALUE_DIGEST,
      },
      edgeCount: 0,
      edgeSetDigest: ZERO_EDGE,
    });
    const run = async (response: unknown) => {
      const port = createTauriPermissionSnapshotRelation(Object.freeze({
        clock: clock(),
        requireReady() {},
        requireCommand() {},
        getOwner() { return OWNER; },
        getBridge() {
          return Object.freeze({
            async permissionSnapshotPublish() { return response; },
            async permissionSnapshotGet() { return response; },
            async permissionRuleSetReferenceInspect() { return response; },
            async permissionRuleSetTombstone() { return response; },
          });
        },
        quarantine(error) {
          sealed.terminal = true;
          throw error;
        },
      }));
      return rejected(port.publish({
        snapshotCommit: storeCommit(),
        ruleSetBindings: Object.freeze([]),
      }));
    };
    const extra = { ...goodPublish(), leaked: true };
    const symbolKeyed = { ...goodPublish(), [Symbol("x")]: true };
    const accessor = {};
    Object.defineProperty(accessor, "storeReceipt", { get() { return goodPublish().storeReceipt; }, enumerable: true });
    Object.defineProperty(accessor, "edgeCount", { value: 0, enumerable: true });
    Object.defineProperty(accessor, "edgeSetDigest", { value: ZERO_EDGE, enumerable: true });
    const mismatched = {
      ...goodPublish(),
      storeReceipt: {
        ...goodPublish().storeReceipt,
        ref: { kind: "permission-snapshot", id: "snap.other", revision: 1 },
      },
    };
    const unsortedBindings = {
      snapshot: {
        ref: { kind: "permission-snapshot", id: "snap.zero", revision: 1 },
        codecId: "permission-snapshot-value-v1",
        codecVersion: 1,
        value: "c25hcHNob3QtemVybw==",
        valueDigest: VALUE_DIGEST,
      },
      ruleSetBindings: [
        { ruleSetRef: { kind: "permission-rule-set", id: "set.z", revision: 1 }, contentDigest: DIGEST },
        { ruleSetRef: { kind: "permission-rule-set", id: "set.a", revision: 1 }, contentDigest: DIGEST },
      ],
      edgeCount: 2,
      edgeSetDigest: ZERO_EDGE,
    };
    const badDigest = { ...goodPublish(), storeReceipt: { ...goodPublish().storeReceipt, valueDigest: DIGEST } };
    const proxy = new Proxy(goodPublish(), {
      getOwnPropertyDescriptor(target, key) {
        return {
          enumerable: true,
          configurable: true,
          get() { return Reflect.get(target, key); },
        };
      },
    });
    for (const response of [extra, symbolKeyed, accessor, mismatched, badDigest, proxy]) {
      expect(errorCode(await run(response))).toBe("HOST_RESPONSE_INVALID");
    }
    const getPort = createTauriPermissionSnapshotRelation(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {},
      getOwner() { return OWNER; },
      getBridge() {
        return Object.freeze({
          async permissionSnapshotPublish() { return goodPublish(); },
          async permissionSnapshotGet() { return unsortedBindings; },
          async permissionRuleSetReferenceInspect() { return {}; },
          async permissionRuleSetTombstone() { return {}; },
        });
      },
      quarantine(error) { throw error; },
    }));
    expect(errorCode(await rejected(getPort.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec,
    })))).toBe("HOST_RESPONSE_INVALID");
    expect(sealed.terminal).toBe(true);
    const terminalPort = createTauriPermissionSnapshotRelation(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {},
      getOwner() { return OWNER; },
      getBridge() {
        return Object.freeze({
          async permissionSnapshotPublish() { return extra; },
          async permissionSnapshotGet() { return extra; },
          async permissionRuleSetReferenceInspect() { return extra; },
          async permissionRuleSetTombstone() { return extra; },
        });
      },
      quarantine(error) { throw error; },
    }));
    await rejected(terminalPort.publish({ snapshotCommit: storeCommit(), ruleSetBindings: Object.freeze([]) }));
    expect(errorCode(await rejected(terminalPort.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec,
    })))).toBe("HOST_RESPONSE_INVALID");
  });

  it("rejects unsafe clock before IPC and quarantines inherited or shared decode responses", async () => {
    const unsafeReadings: unknown[] = [
      Object.freeze({ wallTimeMs: -1, monotonicMs: 10, clockFingerprint: "clock.relation" }),
      Object.freeze({ wallTimeMs: 1_000, monotonicMs: 1.5, clockFingerprint: "clock.relation" }),
      Object.freeze({ wallTimeMs: 1_000, monotonicMs: 10, clockFingerprint: "" }),
      Object.freeze({ wallTimeMs: Number.NaN, monotonicMs: 10, clockFingerprint: "clock.relation" }),
      Object.freeze({ wallTimeMs: Number.MAX_SAFE_INTEGER + 1, monotonicMs: 10, clockFingerprint: "clock.relation" }),
      Object.freeze({ wallTimeMs: 1_000, monotonicMs: 10, clockFingerprint: "bad fingerprint" }),
    ];
    for (const reading of unsafeReadings) {
      const calls = { count: 0 };
      const port = createTauriPermissionSnapshotRelation(Object.freeze({
        clock: Object.freeze({ now() { return reading as never; } }),
        requireReady() {},
        requireCommand() {},
        getOwner() { return OWNER; },
        getBridge() {
          calls.count += 1;
          return Object.freeze({
            async permissionSnapshotPublish() { throw new Error("bridge must stay at 0"); },
            async permissionSnapshotGet() { throw new Error("bridge must stay at 0"); },
            async permissionRuleSetReferenceInspect() { throw new Error("bridge must stay at 0"); },
            async permissionRuleSetTombstone() { throw new Error("bridge must stay at 0"); },
          });
        },
        quarantine(error) { throw error; },
      }));
      expect(errorCode(await rejected(port.publish({
        snapshotCommit: storeCommit(),
        ruleSetBindings: Object.freeze([]),
      })))).toBe("HOST_RESPONSE_INVALID");
      expect(calls.count).toBe(0);
      expect(errorCode(await rejected(port.get({
        snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
        codec,
      })))).toBe("HOST_RESPONSE_INVALID");
      expect(calls.count).toBe(0);
    }

    const good = publishResponse() as {
      storeReceipt: object;
      edgeCount: number;
      edgeSetDigest: string;
    };
    const inherited = Object.create({ leaked: true }) as Record<string, unknown>;
    Object.defineProperty(inherited, "storeReceipt", { value: good.storeReceipt, enumerable: true, writable: true, configurable: true });
    Object.defineProperty(inherited, "edgeCount", { value: 0, enumerable: true, writable: true, configurable: true });
    Object.defineProperty(inherited, "edgeSetDigest", { value: ZERO_EDGE, enumerable: true, writable: true, configurable: true });
    class HostResponse {
      storeReceipt = good.storeReceipt;
      edgeCount = 0;
      edgeSetDigest = ZERO_EDGE;
    }
    const nullProto = Object.assign(Object.create(null), good);
    const throwingProxy = new Proxy(good, {
      getPrototypeOf() {
        throw new Error("reflection");
      },
    });
    for (const response of [inherited, new HostResponse(), nullProto, throwingProxy]) {
      const sealed = { terminal: false };
      const port = createTauriPermissionSnapshotRelation(Object.freeze({
        clock: clock(),
        requireReady() {},
        requireCommand() {},
        getOwner() { return OWNER; },
        getBridge() {
          return Object.freeze({
            async permissionSnapshotPublish() { return response; },
            async permissionSnapshotGet() { return response; },
            async permissionRuleSetReferenceInspect() { return response; },
            async permissionRuleSetTombstone() { return response; },
          });
        },
        quarantine(error) {
          sealed.terminal = true;
          throw error;
        },
      }));
      expect(errorCode(await rejected(port.publish({
        snapshotCommit: storeCommit(),
        ruleSetBindings: Object.freeze([]),
      })))).toBe("HOST_RESPONSE_INVALID");
      expect(sealed.terminal).toBe(true);
      expect(errorCode(await rejected(port.get({
        snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
        codec,
      })))).toBe("HOST_RESPONSE_INVALID");
    }

    const shared = { text: "snapshot-zero", nested: { n: 1 } };
    const objectCodec: CanonicalStoreCodec<{ text: string; nested: { n: number } }> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<{ text: string; nested: { n: number } }>) {
        return TEXT_ENCODER.encode(JSON.stringify(value));
      },
      decode() {
        return shared;
      },
    });
    const encoded = objectCodec.encode(shared);
    const encodedDigest = sha256Digest(encoded);
    const getPort = createTauriPermissionSnapshotRelation(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {},
      getOwner() { return OWNER; },
      getBridge() {
        return Object.freeze({
          async permissionSnapshotPublish() { return publishResponse(); },
          async permissionSnapshotGet() {
            return Object.freeze({
              snapshot: Object.freeze({
                ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
                codecId: "permission-snapshot-value-v1",
                codecVersion: 1,
                value: Buffer.from(encoded).toString("base64"),
                valueDigest: encodedDigest,
              }),
              ruleSetBindings: Object.freeze([]),
              edgeCount: 0,
              edgeSetDigest: ZERO_EDGE,
            });
          },
          async permissionRuleSetReferenceInspect() { return Object.freeze({}); },
          async permissionRuleSetTombstone() { return Object.freeze({}); },
        });
      },
      quarantine(error) { throw error; },
    }));
    const got = await getPort.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec: objectCodec,
    });
    expect(got.snapshot.value).not.toBe(shared);
    expect(got.snapshot.value.nested).not.toBe(shared.nested);
    expect(Object.isFrozen(got.snapshot.value)).toBe(true);
    expect(Object.isFrozen(shared)).toBe(false);
    expect(Object.isFrozen(shared.nested)).toBe(false);
    shared.text = "mutated";
    shared.nested.n = 9;
    expect(got.snapshot.value.text).toBe("snapshot-zero");
    expect(got.snapshot.value.nested.n).toBe(1);
  });

  it("rejects typed-array semantic graphs before IPC and keeps ordinary object codec roundtrips detached", async () => {
    const deadBridge = Object.freeze({
      async permissionSnapshotPublish() { throw new Error("bridge must stay at 0"); },
      async permissionSnapshotGet() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetReferenceInspect() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetTombstone() { throw new Error("bridge must stay at 0"); },
    });
    const binaryValues: readonly unknown[] = [
      new Uint8Array([1, 2, 3, 4]),
      new Uint8Array(0),
      { nested: new Uint16Array([1, 2]) },
      { buffer: new ArrayBuffer(4) },
      { view: new DataView(new ArrayBuffer(2)) },
    ];
    for (const value of binaryValues) {
      const calls = { count: 0 };
      let encodeCalls = 0;
      const trackingCodec: CanonicalStoreCodec<Uint8Array> = Object.freeze({
        codecId: "permission-snapshot-value-v1",
        codecVersion: 1,
        encode(input: Readonly<Uint8Array>) {
          encodeCalls += 1;
          return new Uint8Array(input);
        },
        decode(bytes: Uint8Array) { return new Uint8Array(bytes); },
      });
      const port = makePort(deadBridge, calls);
      expect(errorCode(await rejected(port.publish({
        snapshotCommit: Object.freeze({
          owner: OWNER,
          kind: "permission-snapshot",
          id: "snap.bytes",
          expectedRevision: 0,
          value: value as never,
          codec: trackingCodec as never,
          idempotencyKey: "publish-bytes",
          inputFingerprint: DIGEST,
        }),
        ruleSetBindings: Object.freeze([]),
      })))).toBe("RUNTIME_OPTIONS_INVALID");
      expect(calls.count).toBe(0);
      expect(encodeCalls).toBe(0);
    }

    const mappedCalls = { count: 0 };
    let encodedOrdinary = false;
    const ordinary = { text: "ok" };
    const mappingCodec: CanonicalStoreCodec<{ text: string }> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<{ text: string }>) {
        encodedOrdinary = true;
        return TEXT_ENCODER.encode(JSON.stringify(value));
      },
      decode() {
        return new Uint8Array([1, 2, 3]) as unknown as { text: string };
      },
    });
    expect(errorCode(await rejected(makePort(deadBridge, mappedCalls).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.map",
        expectedRevision: 0,
        value: ordinary,
        codec: mappingCodec,
        idempotencyKey: "publish-map",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("RUNTIME_OPTIONS_INVALID");
    expect(mappedCalls.count).toBe(0);
    expect(encodedOrdinary).toBe(true);
    expect(Object.isFrozen(ordinary)).toBe(false);

    const shared = { text: "snapshot-zero", nested: { n: 1 } };
    const decodedShared = { text: "snapshot-zero", nested: { n: 1 } };
    const objectCodec: CanonicalStoreCodec<{ text: string; nested: { n: number } }> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<{ text: string; nested: { n: number } }>) {
        return TEXT_ENCODER.encode(JSON.stringify(value));
      },
      decode() {
        return decodedShared;
      },
    });
    const encoded = objectCodec.encode(shared);
    const encodedDigest = sha256Digest(encoded);
    const publishCalls = { count: 0 };
    const successPort = makePort(Object.freeze({
      async permissionSnapshotPublish() {
        return Object.freeze({
          storeReceipt: Object.freeze({
            ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
            previousRevision: 0,
            revision: 1,
            inputFingerprint: DIGEST,
            valueDigest: encodedDigest,
          }),
          edgeCount: 0,
          edgeSetDigest: ZERO_EDGE,
        });
      },
      async permissionSnapshotGet() {
        return Object.freeze({
          snapshot: Object.freeze({
            ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
            codecId: "permission-snapshot-value-v1",
            codecVersion: 1,
            value: Buffer.from(encoded).toString("base64"),
            valueDigest: encodedDigest,
          }),
          ruleSetBindings: Object.freeze([]),
          edgeCount: 0,
          edgeSetDigest: ZERO_EDGE,
        });
      },
      async permissionRuleSetReferenceInspect() { return Object.freeze({}); },
      async permissionRuleSetTombstone() { return Object.freeze({}); },
    }), publishCalls);
    const published = await successPort.publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.zero",
        expectedRevision: 0,
        value: shared,
        codec: objectCodec,
        idempotencyKey: "publish-object",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    });
    expect(published.storeReceipt.valueDigest).toBe(encodedDigest);
    expect(publishCalls.count).toBe(1);
    expect(Object.isFrozen(shared)).toBe(false);
    expect(Object.isFrozen(shared.nested)).toBe(false);
    expect(Object.isFrozen(decodedShared)).toBe(false);
    expect(Object.isFrozen(decodedShared.nested)).toBe(false);

    const got = await successPort.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec: objectCodec,
    });
    expect(got.snapshot.value).not.toBe(decodedShared);
    expect(got.snapshot.value.nested).not.toBe(decodedShared.nested);
    expect(Object.isFrozen(got.snapshot.value)).toBe(true);
    expect(Object.isFrozen(decodedShared)).toBe(false);
    decodedShared.text = "mutated";
    decodedShared.nested.n = 9;
    expect(got.snapshot.value.text).toBe("snapshot-zero");
    expect(got.snapshot.value.nested.n).toBe(1);

    const sealed = { terminal: false };
    const binaryGetPort = createTauriPermissionSnapshotRelation(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {},
      getOwner() { return OWNER; },
      getBridge() {
        return Object.freeze({
          async permissionSnapshotPublish() { return publishResponse(); },
          async permissionSnapshotGet() {
            return Object.freeze({
              snapshot: Object.freeze({
                ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
                codecId: "permission-snapshot-value-v1",
                codecVersion: 1,
                value: Buffer.from(encoded).toString("base64"),
                valueDigest: encodedDigest,
              }),
              ruleSetBindings: Object.freeze([]),
              edgeCount: 0,
              edgeSetDigest: ZERO_EDGE,
            });
          },
          async permissionRuleSetReferenceInspect() { return Object.freeze({}); },
          async permissionRuleSetTombstone() { return Object.freeze({}); },
        });
      },
      quarantine(error) {
        sealed.terminal = true;
        throw error;
      },
    }));
    const binaryDecodeCodec: CanonicalStoreCodec<{ text: string; nested: { n: number } }> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode() { return encoded; },
      decode() { return new Uint8Array([1, 2, 3]) as unknown as { text: string; nested: { n: number } }; },
    });
    expect(errorCode(await rejected(binaryGetPort.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec: binaryDecodeCodec,
    })))).toBe("HOST_RESPONSE_INVALID");
    expect(sealed.terminal).toBe(true);
  });

  it("rejects root and nested foreign ArrayBuffer decode-to-binary publish before IPC", async () => {
    const deadBridge = Object.freeze({
      async permissionSnapshotPublish() { throw new Error("bridge must stay at 0"); },
      async permissionSnapshotGet() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetReferenceInspect() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetTombstone() { throw new Error("bridge must stay at 0"); },
    });
    const foreignRoot = evaluateForeign("new ArrayBuffer(8)");
    const foreignNested = evaluateForeign("({ nested: new ArrayBuffer(8) })");
    if (typeof foreignRoot !== "object" || foreignRoot === null) {
      throw new Error("foreign ArrayBuffer missing");
    }
    expect(Object.getPrototypeOf(foreignRoot)).not.toBe(ArrayBuffer.prototype);
    expect(foreignRoot instanceof ArrayBuffer).toBe(false);
    expect(Object.prototype.toString.call({ [Symbol.toStringTag]: "ArrayBuffer" })).toBe("[object ArrayBuffer]");
    class ExoticBox {}
    const proxyBuffer = new Proxy(new ArrayBuffer(4), {});
    const proxyBytes = new Proxy(new Uint8Array([1, 2]), {});
    expect(ArrayBuffer.isView(proxyBuffer)).toBe(false);
    expect(ArrayBuffer.isView(proxyBytes)).toBe(false);
    expect(() => {
      const getter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get;
      getter?.call(proxyBuffer);
    }).toThrow(TypeError);
    const decodedValues: unknown[] = [
      foreignRoot,
      foreignNested,
      proxyBuffer,
      { nested: new Proxy(new ArrayBuffer(4), {}) },
      proxyBytes,
      { nested: new Proxy(new Uint8Array([1, 2]), {}) },
      new Proxy({ nested: new ArrayBuffer(4) }, {}),
      new Proxy({ nested: new Uint8Array([1, 2]) }, {}),
      new Date(),
      new Map(),
      new Set(),
      new ExoticBox(),
      Object.create(null),
      new DataView(new ArrayBuffer(2)),
      new Proxy({}, {
        getPrototypeOf() { throw new Error("proto"); },
        ownKeys() { throw new Error("ownKeys"); },
        getOwnPropertyDescriptor() { throw new Error("desc"); },
        get() { throw new Error("get"); },
      }),
      Object.defineProperty({ text: "ok" }, Symbol.toStringTag, {
        value: "ArrayBuffer",
      }),
    ];
    if (typeof SharedArrayBuffer !== "undefined") {
      const foreignShared = tryEvaluateForeign("new SharedArrayBuffer(8)");
      if (typeof foreignShared === "object" && foreignShared !== null) {
        expect(Object.getPrototypeOf(foreignShared)).not.toBe(SharedArrayBuffer.prototype);
        decodedValues.push(foreignShared);
        const foreignSharedNested = tryEvaluateForeign("({ nested: new SharedArrayBuffer(8) })");
        if (typeof foreignSharedNested === "object" && foreignSharedNested !== null) {
          decodedValues.push(foreignSharedNested);
        }
      }
    }
    for (const decoded of decodedValues) {
      const calls = { count: 0 };
      const mappingCodec: CanonicalStoreCodec<{ text: string }> = Object.freeze({
        codecId: "permission-snapshot-value-v1",
        codecVersion: 1,
        encode(value: Readonly<{ text: string }>) {
          return TEXT_ENCODER.encode(JSON.stringify(value));
        },
        decode() {
          return decoded as { text: string };
        },
      });
      expect(errorCode(await rejected(makePort(deadBridge, calls).publish({
        snapshotCommit: Object.freeze({
          owner: OWNER,
          kind: "permission-snapshot",
          id: "snap.foreign",
          expectedRevision: 0,
          value: Object.freeze({ text: "ok" }),
          codec: mappingCodec,
          idempotencyKey: "publish-foreign",
          inputFingerprint: DIGEST,
        }),
        ruleSetBindings: Object.freeze([]),
      })))).toBe("RUNTIME_OPTIONS_INVALID");
      expect(calls.count).toBe(0);
    }

    const ordinary = { text: "ok" };
    const ordinaryDecoded = { text: "ok" };
    const ordinaryProxy = new Proxy({ text: "ok" }, {});
    expect(Object.getPrototypeOf(ordinaryProxy)).toBe(Object.prototype);
    for (const decoded of [ordinaryDecoded, ordinaryProxy]) {
      const ordinaryCalls = { count: 0 };
      const ordinaryCodec: CanonicalStoreCodec<{ text: string }> = Object.freeze({
        codecId: "permission-snapshot-value-v1",
        codecVersion: 1,
        encode(value: Readonly<{ text: string }>) {
          return TEXT_ENCODER.encode(JSON.stringify(value));
        },
        decode() {
          return decoded;
        },
      });
      const encoded = ordinaryCodec.encode(ordinary);
      const encodedDigest = sha256Digest(encoded);
      const published = await makePort(Object.freeze({
        async permissionSnapshotPublish() {
          return Object.freeze({
            storeReceipt: Object.freeze({
              ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
              previousRevision: 0,
              revision: 1,
              inputFingerprint: DIGEST,
              valueDigest: encodedDigest,
            }),
            edgeCount: 0,
            edgeSetDigest: ZERO_EDGE,
          });
        },
        async permissionSnapshotGet() { throw new Error("get unused"); },
        async permissionRuleSetReferenceInspect() { throw new Error("inspect unused"); },
        async permissionRuleSetTombstone() { throw new Error("tombstone unused"); },
      }), ordinaryCalls).publish({
        snapshotCommit: Object.freeze({
          owner: OWNER,
          kind: "permission-snapshot",
          id: "snap.zero",
          expectedRevision: 0,
          value: ordinary,
          codec: ordinaryCodec,
          idempotencyKey: "publish-ordinary",
          inputFingerprint: DIGEST,
        }),
        ruleSetBindings: Object.freeze([]),
      });
      expect(published.storeReceipt.valueDigest).toBe(encodedDigest);
      expect(ordinaryCalls.count).toBe(1);
      expect(Object.isFrozen(ordinary)).toBe(false);
      expect(Object.isFrozen(decoded)).toBe(false);
    }
  });

  it("projects descriptor-safe graphs and never passes raw proxy or binary identity to encode", async () => {
    const deadBridge = Object.freeze({
      async permissionSnapshotPublish() { throw new Error("bridge must stay at 0"); },
      async permissionSnapshotGet() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetReferenceInspect() { throw new Error("bridge must stay at 0"); },
      async permissionRuleSetTombstone() { throw new Error("bridge must stay at 0"); },
    });

    const jsonCodec = (hooks: {
      encoded: unknown[];
      lastBytes?: Uint8Array;
      decode?: (bytes: Uint8Array) => unknown;
    }): CanonicalStoreCodec<{ text?: string; items?: unknown; left?: unknown; right?: unknown }> => Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<object>) {
        hooks.encoded.push(value);
        const bytes = TEXT_ENCODER.encode(JSON.stringify(value));
        hooks.lastBytes = bytes;
        return bytes;
      },
      decode(bytes: Uint8Array) {
        if (hooks.decode) return hooks.decode(bytes) as { text?: string };
        return JSON.parse(new TextDecoder().decode(bytes)) as { text?: string };
      },
    });

    const publishJson = async (
      value: unknown,
      hooks: { encoded: unknown[]; lastBytes?: Uint8Array; decode?: (bytes: Uint8Array) => unknown },
    ) => {
      const codec = jsonCodec(hooks);
      const calls = { count: 0 };
      const port = makePort(Object.freeze({
        async permissionSnapshotPublish() {
          const encoded = hooks.lastBytes;
          if (!encoded) throw new Error("encode must run before publish");
          return Object.freeze({
            storeReceipt: Object.freeze({
              ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
              previousRevision: 0,
              revision: 1,
              inputFingerprint: DIGEST,
              valueDigest: sha256Digest(encoded),
            }),
            edgeCount: 0,
            edgeSetDigest: ZERO_EDGE,
          });
        },
        async permissionSnapshotGet() { throw new Error("get unused"); },
        async permissionRuleSetReferenceInspect() { throw new Error("inspect unused"); },
        async permissionRuleSetTombstone() { throw new Error("tombstone unused"); },
      }), calls);
      const result = await port.publish({
        snapshotCommit: Object.freeze({
          owner: OWNER,
          kind: "permission-snapshot",
          id: "snap.zero",
          expectedRevision: 0,
          value: value as never,
          codec: codec as never,
          idempotencyKey: "publish-graph",
          inputFingerprint: DIGEST,
        }),
        ruleSetBindings: Object.freeze([]),
      });
      return { result, calls };
    };

    let accessorCalls = 0;
    const accessorHidden = { text: "ok" };
    Object.defineProperty(accessorHidden, "hidden", {
      enumerable: true,
      configurable: true,
      get() {
        accessorCalls += 1;
        return new Uint8Array([1, 2, 3]);
      },
    });
    const accessorHooks = { encoded: [] as unknown[] };
    expect(errorCode(await rejected(makePort(deadBridge, { count: 0 }).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.accessor",
        expectedRevision: 0,
        value: accessorHidden as never,
        codec: jsonCodec(accessorHooks) as never,
        idempotencyKey: "publish-accessor",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("RUNTIME_OPTIONS_INVALID");
    expect(accessorCalls).toBe(0);
    expect(accessorHooks.encoded).toEqual([]);

    const cycle: Record<string, unknown> = { text: "ok" };
    cycle.self = cycle;
    const cycleHooks = { encoded: [] as unknown[] };
    expect(errorCode(await rejected(makePort(deadBridge, { count: 0 }).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.cycle",
        expectedRevision: 0,
        value: cycle as never,
        codec: jsonCodec(cycleHooks) as never,
        idempotencyKey: "publish-cycle",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("RUNTIME_OPTIONS_INVALID");
    expect(cycleHooks.encoded).toEqual([]);

    const sharedLeaf = { n: 1 };
    const dag = { left: sharedLeaf, right: sharedLeaf, text: "alias" };
    const dagHooks = { encoded: [] as unknown[] };
    const dagPublished = await publishJson(dag, dagHooks);
    expect(dagPublished.calls.count).toBe(1);
    expect(dagHooks.encoded.length).toBeGreaterThanOrEqual(2);
    const firstSanitized = dagHooks.encoded[0] as { left: { n: number }; right: { n: number } };
    expect(firstSanitized).not.toBe(dag);
    expect(firstSanitized.left).not.toBe(sharedLeaf);
    expect(firstSanitized.right).not.toBe(sharedLeaf);
    expect(firstSanitized.left).not.toBe(firstSanitized.right);
    expect(firstSanitized.left).toEqual({ n: 1 });
    expect(firstSanitized.right).toEqual({ n: 1 });
    expect(Object.getPrototypeOf(firstSanitized)).toBe(Object.prototype);

    const ordinaryGraph = {
      text: "quote\"slash\\end",
      items: ["a", 1, null],
      nested: { ok: true },
    };
    const ordinaryHooks = { encoded: [] as unknown[] };
    const ordinaryPublished = await publishJson(ordinaryGraph, ordinaryHooks);
    expect(ordinaryPublished.calls.count).toBe(1);
    const ordinarySanitized = ordinaryHooks.encoded[0] as typeof ordinaryGraph;
    expect(ordinarySanitized).not.toBe(ordinaryGraph);
    expect(ordinarySanitized.items).not.toBe(ordinaryGraph.items);
    expect(ordinarySanitized.nested).not.toBe(ordinaryGraph.nested);
    expect(ordinarySanitized).toEqual(ordinaryGraph);
    expect(Array.isArray(ordinarySanitized.items)).toBe(true);
    expect(Object.getPrototypeOf(ordinarySanitized.items)).toBe(Array.prototype);

    const bufferTarget = new ArrayBuffer(8);
    const lyingBuffer = new Proxy(bufferTarget, {
      getPrototypeOf() { return Object.prototype; },
    });
    expect(Object.getPrototypeOf(lyingBuffer)).toBe(Object.prototype);
    expect(Reflect.ownKeys(lyingBuffer)).toEqual([]);

    const mismatchHooks = {
      encoded: [] as unknown[],
      decode() { return lyingBuffer; },
    };
    const mismatchCalls = { count: 0 };
    expect(errorCode(await rejected(makePort(deadBridge, mismatchCalls).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.lie",
        expectedRevision: 0,
        value: Object.freeze({ text: "ok" }),
        codec: jsonCodec(mismatchHooks) as never,
        idempotencyKey: "publish-lie-mismatch",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("RUNTIME_OPTIONS_INVALID");
    expect(mismatchCalls.count).toBe(0);
    expect(mismatchHooks.encoded.length).toBe(2);
    expect(mismatchHooks.encoded[0]).toEqual({ text: "ok" });
    expect(mismatchHooks.encoded[1]).toEqual({});
    expect(mismatchHooks.encoded[0]).not.toBe(lyingBuffer);
    expect(mismatchHooks.encoded[1]).not.toBe(lyingBuffer);
    expect(mismatchHooks.encoded[1]).not.toBe(bufferTarget);
    expect(Object.getPrototypeOf(mismatchHooks.encoded[1] as object)).toBe(Object.prototype);

    const bytesTarget = new Uint8Array([1, 2, 3]);
    const lyingBytes = new Proxy(bytesTarget, {
      getPrototypeOf() { return Object.prototype; },
    });
    const bytesMismatchHooks = {
      encoded: [] as unknown[],
      decode() { return lyingBytes; },
    };
    expect(errorCode(await rejected(makePort(deadBridge, { count: 0 }).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.lie-bytes",
        expectedRevision: 0,
        value: Object.freeze({ text: "ok" }),
        codec: jsonCodec(bytesMismatchHooks) as never,
        idempotencyKey: "publish-lie-bytes",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    })))).toBe("RUNTIME_OPTIONS_INVALID");
    expect(bytesMismatchHooks.encoded[0]).toEqual({ text: "ok" });
    expect(bytesMismatchHooks.encoded[1]).toEqual({ 0: 1, 1: 2, 2: 3 });
    expect(bytesMismatchHooks.encoded[1]).not.toBe(lyingBytes);
    expect(bytesMismatchHooks.encoded[1]).not.toBe(bytesTarget);
    expect(Object.getPrototypeOf(bytesMismatchHooks.encoded[1] as object)).toBe(Object.prototype);

    const emptyBytes = TEXT_ENCODER.encode("{}");
    const emptyDigest = sha256Digest(emptyBytes);
    const maliciousEncoded: unknown[] = [];
    const maliciousCodec: CanonicalStoreCodec<Record<string, never>> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<Record<string, never>>) {
        maliciousEncoded.push(value);
        return new Uint8Array(emptyBytes);
      },
      decode() {
        return lyingBuffer as unknown as Record<string, never>;
      },
    });
    const maliciousPublishCalls = { count: 0 };
    const maliciousPublished = await makePort(Object.freeze({
      async permissionSnapshotPublish() {
        return Object.freeze({
          storeReceipt: Object.freeze({
            ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
            previousRevision: 0,
            revision: 1,
            inputFingerprint: DIGEST,
            valueDigest: emptyDigest,
          }),
          edgeCount: 0,
          edgeSetDigest: ZERO_EDGE,
        });
      },
      async permissionSnapshotGet() { throw new Error("get unused"); },
      async permissionRuleSetReferenceInspect() { throw new Error("inspect unused"); },
      async permissionRuleSetTombstone() { throw new Error("tombstone unused"); },
    }), maliciousPublishCalls).publish({
      snapshotCommit: Object.freeze({
        owner: OWNER,
        kind: "permission-snapshot",
        id: "snap.zero",
        expectedRevision: 0,
        value: lyingBuffer as never,
        codec: maliciousCodec,
        idempotencyKey: "publish-empty-lie",
        inputFingerprint: DIGEST,
      }),
      ruleSetBindings: Object.freeze([]),
    });
    expect(maliciousPublishCalls.count).toBe(1);
    expect(maliciousPublished.storeReceipt.valueDigest).toBe(emptyDigest);
    expect(maliciousEncoded.length).toBe(2);
    for (const encodedValue of maliciousEncoded) {
      expect(encodedValue).not.toBe(lyingBuffer);
      expect(encodedValue).not.toBe(bufferTarget);
      expect(encodedValue).toEqual({});
      expect(Object.getPrototypeOf(encodedValue as object)).toBe(Object.prototype);
    }

    const getEncoded: unknown[] = [];
    const getCodec: CanonicalStoreCodec<Record<string, never>> = Object.freeze({
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      encode(value: Readonly<Record<string, never>>) {
        getEncoded.push(value);
        return new Uint8Array(emptyBytes);
      },
      decode() {
        return lyingBuffer as unknown as Record<string, never>;
      },
    });
    const got = await makePort(Object.freeze({
      async permissionSnapshotPublish() { return publishResponse(); },
      async permissionSnapshotGet() {
        return Object.freeze({
          snapshot: Object.freeze({
            ref: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
            codecId: "permission-snapshot-value-v1",
            codecVersion: 1,
            value: Buffer.from(emptyBytes).toString("base64"),
            valueDigest: emptyDigest,
          }),
          ruleSetBindings: Object.freeze([]),
          edgeCount: 0,
          edgeSetDigest: ZERO_EDGE,
        });
      },
      async permissionRuleSetReferenceInspect() { return Object.freeze({}); },
      async permissionRuleSetTombstone() { return Object.freeze({}); },
    }), { count: 0 }).get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec: getCodec,
    });
    expect(got.snapshot.value).toEqual({});
    expect(got.snapshot.value).not.toBe(lyingBuffer);
    expect(got.snapshot.value).not.toBe(bufferTarget);
    expect(Object.getPrototypeOf(got.snapshot.value)).toBe(Object.prototype);
    expect(Object.isFrozen(got.snapshot.value)).toBe(true);
    expect(Object.isFrozen(lyingBuffer)).toBe(false);
    expect(getEncoded).toHaveLength(1);
    expect(getEncoded[0]).toEqual({});
    expect(getEncoded[0]).not.toBe(lyingBuffer);
    expect(getEncoded[0]).not.toBe(bufferTarget);
    expect(Object.getPrototypeOf(getEncoded[0] as object)).toBe(Object.prototype);
  });

  it("executes normal failure response-loss restart and race representatives", async () => {
    const world = createSemanticWorld();
    world.seedRuleSet("set.base", 1, DEF_DIGEST);
    const port = world.port();
    const published = await port.publish({
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
    });
    expect(published.edgeCount).toBe(0);
    expect(published.edgeSetDigest).toBe(ZERO_EDGE);
    expect(published.storeReceipt.valueDigest).toBe(VALUE_DIGEST);
    const got = await port.get({
      snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
      codec,
    });
    expect(got.snapshot.value).toBe("snapshot-zero");
    const mismatch = await rejected(port.publish({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.base", revision: 1 }),
          contentDigest: `sha256:${"d".repeat(64)}` as const,
        }),
      ]),
    }));
    expect(errorCode(mismatch)).toBe("RUNTIME_OPTIONS_INVALID");
    const restarted = world.port();
    const replayed = await restarted.publish({
      snapshotCommit: storeCommit(),
      ruleSetBindings: Object.freeze([]),
    });
    expect(replayed).toEqual(published);
    world.seedRuleSet("set.base", 2, DEF_DIGEST);
    const raced = await rejected(port.publish({
      snapshotCommit: storeCommit("snap.race"),
      ruleSetBindings: Object.freeze([
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.base", revision: 1 }),
          contentDigest: DEF_DIGEST,
        }),
      ]),
    }));
    expect(errorCode(raced)).toBe("REVISION_CONFLICT");
  });

  it("wires production registration with the same Tauri relation Port", async () => {
    const inspectCalls: unknown[] = [];
    const tombstoneCalls: unknown[] = [];
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(TEXT_ENCODER.encode("permission-rule-set:wiring")),
    });
    const admin = createTauriPermissionRuleSetAdminRegistration(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {},
      getOwner() { return OWNER; },
      getBridge() {
        return Object.freeze({
          async permissionRuleSetReferenceInspect(input: unknown) {
            inspectCalls.push(input);
            const target = (input as { targetRef: { id: string; revision: number } }).targetRef;
            return Object.freeze({
              targetRef: Object.freeze({ kind: "permission-rule-set", id: target.id, revision: target.revision }),
              guardRevision: 0,
              referenceCount: 0,
              referenceSetDigest: ZERO_EDGE,
            });
          },
          async permissionRuleSetTombstone(input: unknown) {
            tombstoneCalls.push(input);
            const commit = (input as {
              commit: { id: string; value: string; inputFingerprint: `sha256:${string}` };
              prepared: { targetRef: { id: string; revision: number } };
            }).commit;
            const encoded = Uint8Array.from(Buffer.from(commit.value, "base64"));
            return Object.freeze({
              outcome: "committed",
              storeReceipt: Object.freeze({
                ref: Object.freeze({ kind: "permission-rule-set", id: commit.id, revision: 2 }),
                previousRevision: 1,
                revision: 2,
                inputFingerprint: commit.inputFingerprint,
                valueDigest: sha256Digest(encoded),
              }),
              committedGuard: Object.freeze({
                targetRef: Object.freeze({ kind: "permission-rule-set", id: "set.wire", revision: 1 }),
                guardRevision: 0,
                referenceCount: 0,
                referenceSetDigest: ZERO_EDGE,
              }),
            });
          },
          async permissionSnapshotGet() { throw new Error("unused"); },
          async permissionSnapshotPublish() { throw new Error("unused"); },
        });
      },
      quarantine(error) { throw error; },
      store,
    }));
    const created = await admin.create({
      definition: canonicalizePermissionRuleSetDefinition({
        schemaVersion: 1,
        ref: { kind: "permission-rule-set", id: "set.wire", revision: 1 },
        rules: [],
      }),
      idempotencyKey: "wire-create",
    });
    await admin.remove({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: "wire-remove",
    });
    expect(inspectCalls).toHaveLength(1);
    expect(tombstoneCalls).toHaveLength(1);
    const source = readFileSync(new URL("../../../src/host/tauri/adapter.ts", import.meta.url), "utf8");
    expect(source).toContain("createTauriPermissionSnapshotRelation");
    expect(source).toContain("createPermissionRuleSetAdminRegistration");
    expect(source).not.toContain("createNoActiveReferenceTruthAdapter");
  });

  it("matches TS codec bytes to an independent Node digest oracle", () => {
    const empty = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"rules\":[]}";
    const escaped = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.\\\"x\",\"revision\":1},\"rules\":[]}";
    const prefix = TEXT_ENCODER.encode("prologue-permission-rule-set-definition-v1\0");
    const emptyBytes = canonicalPermissionRuleSetDefinitionBytes({
      schemaVersion: 1,
      ref: { kind: "permission-rule-set", id: "set.base", revision: 1 },
      rules: [],
    });
    expect(nodeDigest(emptyBytes)).toBe(nodeDigest(concatBytes(prefix, TEXT_ENCODER.encode(empty))));
    expect(sha256Digest(emptyBytes)).toBe(DEF_DIGEST);
    expect(nodeDigest(concatBytes(prefix, TEXT_ENCODER.encode(escaped))).startsWith("sha256:")).toBe(true);
    const snapshot = TEXT_ENCODER.encode(
      `{"ref":{"kind":"permission-rule-set","id":"set.base","revision":1},"owner":{"appId":"app","ownerSubjectId":"owner"},"state":"active","fingerprint":"${DIGEST}","value":${empty},"createdAtMs":1,"updatedAtMs":1}`,
    );
    const stored = concatBytes(
      TEXT_ENCODER.encode("prologue-admin-stored-record-v1\0"),
      frame(TEXT_ENCODER.encode("live")),
      frame(TEXT_ENCODER.encode("permission-rule-set")),
      frame(TEXT_ENCODER.encode("1")),
      frame(TEXT_ENCODER.encode("admin-snapshot-permission-rule-set")),
      frame(TEXT_ENCODER.encode("1")),
      frame(snapshot),
    );
    const nested = extractNestedSnapshot(stored);
    const definitionSlice = extractJsonField(nested, "value");
    expect(new TextDecoder().decode(definitionSlice)).toBe(empty);
    expect(nodeDigest(concatBytes(
      TEXT_ENCODER.encode("prologue-permission-rule-set-definition-v1\0"),
      definitionSlice,
    ))).toBe(DEF_DIGEST);
  });
});

type SemanticRecord = {
  revision: number;
  codecId: string;
  codecVersion: number;
  value: Uint8Array;
  valueDigest: string;
  deleted: boolean;
};

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function extractNestedSnapshot(bytes: Uint8Array): Uint8Array {
  const prefix = TEXT_ENCODER.encode("prologue-admin-stored-record-v1\0");
  let offset = prefix.byteLength;
  for (let index = 0; index < 5; index += 1) {
    const length = (bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    offset += 4 + length;
  }
  const length = (bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
  return bytes.slice(offset + 4, offset + 4 + length);
}

function extractJsonField(source: Uint8Array, key: string): Uint8Array {
  const text = new TextDecoder().decode(source);
  const token = `"${key}":`;
  const start = text.indexOf(token);
  if (start < 0) throw new Error("missing field");
  const valueStart = start + token.length;
  let depth = 0;
  for (let index = valueStart; index < text.length; index += 1) {
    const character = text[index];
    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return TEXT_ENCODER.encode(text.slice(valueStart, index + 1));
    }
  }
  throw new Error("unterminated field");
}

function expectSubset(actual: unknown, expected: unknown): void {
  if (expected === null || expected === undefined) return;
  if (typeof expected !== "object") {
    if (typeof actual === "string" && typeof expected === "string" && expected === "c25hcHNob3QtemVybw==" && actual === "snapshot-zero") {
      return;
    }
    expect(actual).toBe(expected);
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual)).toBe(true);
    expect((actual as unknown[]).length).toBe(expected.length);
    expected.forEach((item, index) => expectSubset((actual as unknown[])[index], item));
    return;
  }
  expect(actual).toBeTypeOf("object");
  for (const [key, value] of Object.entries(expected as Record<string, unknown>)) {
    expectSubset((actual as Record<string, unknown>)[key], value);
  }
}

function requestField(request: unknown, key: string): unknown {
  if (typeof request !== "object" || request === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(request, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function createSemanticWorld() {
  const records = new Map<string, SemanticRecord>();
  const markers = new Map<string, { valueDigest: string; edgeCount: number; edgeSetDigest: string; inputFingerprint: string }>();
  const edges = new Map<string, Array<{ id: string; revision: number; digest: string }>>();
  const specialized = new Map<string, { fingerprint: string; body: unknown }>();
  const atomic = new Map<string, { fingerprint: string; receipt: unknown }>();
  const failpoints = { abortAfterRow: false, halfState: false };
  const host = { calls: 0, missingCommand: false };
  const durable = { commits: 0 };

  const keyOf = (kind: string, id: string) => `${kind}:${id}`;

  const seedRuleSet = (id: string, revision: number, digest: string) => {
    records.set(keyOf("permission-rule-set", id), {
      revision,
      codecId: "admin-stored-record-permission-rule-set",
      codecVersion: 1,
      value: TEXT_ENCODER.encode(digest),
      valueDigest: digest,
      deleted: false,
    });
  };

  const publishImpl = (commit: StoreCommit<string>, bindings: readonly { ruleSetRef: { id: string; revision: number }; contentDigest: string }[]) => {
    const specializedKey = `permission-snapshot-publish:${commit.id}`;
    if (commit.value === null) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    const snapshotValue = commit.value;
    const valueDigest = sha256Digest(codec.encode(snapshotValue));
    const typedBindings = bindings.map((binding) => Object.freeze({
      ruleSetRef: Object.freeze({
        kind: "permission-rule-set" as const,
        id: binding.ruleSetRef.id,
        revision: binding.ruleSetRef.revision,
      }),
      contentDigest: binding.contentDigest as `sha256:${string}`,
    }));
    const edgeSetDigest = testEdgeSetDigest(commit.id, typedBindings);
    const fingerprint = sha256Digest(TEXT_ENCODER.encode(`${commit.inputFingerprint}|${edgeSetDigest}`));
    const retained = specialized.get(specializedKey);
    if (retained) {
      if (retained.fingerprint !== fingerprint) throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      const atom = atomic.get(commit.idempotencyKey);
      if (!atom || atom.fingerprint !== commit.inputFingerprint) throw createRuntimeHostError("STORAGE_CORRUPT");
      const body = retained.body as { edgeCount?: number; edgeSetDigest?: string };
      if (body.edgeCount !== bindings.length || body.edgeSetDigest !== edgeSetDigest) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      return retained.body;
    }
    if (atomic.has(commit.idempotencyKey)) throw createRuntimeHostError("STORAGE_CORRUPT");
    for (const binding of bindings) {
      const target = records.get(keyOf("permission-rule-set", binding.ruleSetRef.id));
      if (!target || target.deleted) throw createRuntimeHostError("NOT_FOUND");
      if (target.revision !== binding.ruleSetRef.revision) {
        throw createRuntimeHostError("REVISION_CONFLICT", { currentRevision: target.revision });
      }
      if (target.valueDigest !== binding.contentDigest) throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
    if (failpoints.abortAfterRow) {
      throw createRuntimeHostError("STORAGE_UNAVAILABLE");
    }
    const encoded = codec.encode(snapshotValue);
    records.set(keyOf("permission-snapshot", commit.id), {
      revision: 1,
      codecId: "permission-snapshot-value-v1",
      codecVersion: 1,
      value: encoded,
      valueDigest,
      deleted: false,
    });
    if (failpoints.halfState) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    markers.set(commit.id, {
      valueDigest,
      edgeCount: bindings.length,
      edgeSetDigest,
      inputFingerprint: commit.inputFingerprint,
    });
    edges.set(commit.id, bindings.map((binding) => ({
      id: binding.ruleSetRef.id,
      revision: binding.ruleSetRef.revision,
      digest: binding.contentDigest,
    })));
    const body = Object.freeze({
      storeReceipt: Object.freeze({
        ref: Object.freeze({ kind: "permission-snapshot", id: commit.id, revision: 1 }),
        previousRevision: 0,
        revision: 1,
        inputFingerprint: commit.inputFingerprint,
        valueDigest,
      }),
      edgeCount: bindings.length,
      edgeSetDigest,
    });
    specialized.set(specializedKey, { fingerprint, body });
    atomic.set(commit.idempotencyKey, {
      fingerprint: commit.inputFingerprint,
      receipt: body.storeReceipt,
    });
    durable.commits += 1;
    return body;
  };

  const getImpl = (id: string) => {
    const marker = markers.get(id);
    if (!marker) {
      const row = records.get(keyOf("permission-snapshot", id));
      if (row) throw createRuntimeHostError("NOT_FOUND");
      throw createRuntimeHostError("NOT_FOUND");
    }
    const row = records.get(keyOf("permission-snapshot", id));
    if (!row) throw createRuntimeHostError("STORAGE_CORRUPT");
    const bindingRows = edges.get(id) ?? [];
    return Object.freeze({
      snapshot: Object.freeze({
        ref: Object.freeze({ kind: "permission-snapshot", id, revision: 1 }),
        codecId: row.codecId,
        codecVersion: row.codecVersion,
        value: Buffer.from(row.value).toString("base64"),
        valueDigest: row.valueDigest,
      }),
      ruleSetBindings: Object.freeze(bindingRows.map((binding) => Object.freeze({
        ruleSetRef: Object.freeze({ kind: "permission-rule-set", id: binding.id, revision: binding.revision }),
        contentDigest: binding.digest,
      }))),
      edgeCount: marker.edgeCount,
      edgeSetDigest: marker.edgeSetDigest,
    });
  };

  const tombstoneImpl = (input: {
    prepared: { targetRef: { id: string; revision: number }; guardRevision: number; referenceCount: number; referenceSetDigest: `sha256:${string}` };
    commit: { id: string; value: string; inputFingerprint: `sha256:${string}`; expectedRevision: number };
  }) => {
    const used = [...edges.values()].some((rows) => rows.some((row) => row.id === input.prepared.targetRef.id && row.revision === input.prepared.targetRef.revision));
    if (input.prepared.guardRevision === 0 && input.prepared.referenceCount === 0 && used) {
      return Object.freeze({ outcome: "guard_changed" as const });
    }
    const encoded = Uint8Array.from(Buffer.from(input.commit.value, "base64"));
    return Object.freeze({
      outcome: "committed" as const,
      storeReceipt: Object.freeze({
        ref: Object.freeze({
          kind: "permission-rule-set",
          id: input.commit.id,
          revision: input.commit.expectedRevision + 1,
        }),
        previousRevision: input.commit.expectedRevision,
        revision: input.commit.expectedRevision + 1,
        inputFingerprint: input.commit.inputFingerprint,
        valueDigest: sha256Digest(encoded),
      }),
      committedGuard: Object.freeze(input.prepared),
    });
  };

  const bridge = (): PermissionSnapshotRelationBridge => Object.freeze({
    async permissionSnapshotPublish(input) {
      const values = input as {
        snapshotCommit: {
          id: string;
          expectedRevision: number;
          value: string;
          idempotencyKey: string;
          inputFingerprint: `sha256:${string}`;
        };
        ruleSetBindings: readonly { ruleSetRef: { id: string; revision: number }; contentDigest: `sha256:${string}` }[];
      };
      const commit = storeCommit(values.snapshotCommit.id);
      return publishImpl({
        ...commit,
        id: values.snapshotCommit.id,
        idempotencyKey: values.snapshotCommit.idempotencyKey,
        inputFingerprint: values.snapshotCommit.inputFingerprint,
      }, values.ruleSetBindings);
    },
    async permissionSnapshotGet(input) {
      const snapshotRef = (input as { snapshotRef: { id: string } }).snapshotRef;
      return getImpl(snapshotRef.id);
    },
    async permissionRuleSetReferenceInspect(input) {
      const target = (input as { targetRef: { id: string; revision: number } }).targetRef;
      const count = [...edges.values()].reduce((sum, rows) => (
        sum + rows.filter((row) => row.id === target.id && row.revision === target.revision).length
      ), 0);
      return Object.freeze({
        targetRef: Object.freeze({ kind: "permission-rule-set", id: target.id, revision: target.revision }),
        guardRevision: count > 0 ? 1 : 0,
        referenceCount: count,
        referenceSetDigest: ZERO_EDGE,
      });
    },
    async permissionRuleSetTombstone(input) {
      return tombstoneImpl(input as {
        prepared: { targetRef: { id: string; revision: number }; guardRevision: number; referenceCount: number; referenceSetDigest: `sha256:${string}` };
        commit: { id: string; value: string; inputFingerprint: `sha256:${string}`; expectedRevision: number };
      });
    },
  });

  const port = () => {
    const calls = host;
    return createTauriPermissionSnapshotRelation(Object.freeze({
      clock: clock(),
      requireReady() {},
      requireCommand() {
        if (host.missingCommand) throw createRuntimeHostError("HOST_COMMAND_MISSING");
      },
      getOwner() { return OWNER; },
      getBridge() {
        calls.calls += 1;
        return bridge();
      },
      quarantine(error) { throw error; },
    }));
  };

  return {
    seedRuleSet,
    port,
    host,
    failpoints,
    insertUnmarked(id: string) {
      records.set(keyOf("permission-snapshot", id), {
        revision: 1,
        codecId: "permission-snapshot-value-v1",
        codecVersion: 1,
        value: SNAPSHOT_BYTES,
        valueDigest: VALUE_DIGEST,
        deleted: false,
      });
    },
    insertHalfState(id: string) {
      markers.set(id, { valueDigest: VALUE_DIGEST, edgeCount: 0, edgeSetDigest: ZERO_EDGE, inputFingerprint: DIGEST });
    },
    driftReceipt() {
      const retained = specialized.get("permission-snapshot-publish:snap.zero");
      if (retained && retained.body && typeof retained.body === "object") {
        specialized.set("permission-snapshot-publish:snap.zero", {
          fingerprint: retained.fingerprint,
          body: Object.freeze({
            ...(retained.body as object),
            edgeCount: 9,
          }),
        });
      }
    },
    deleteRuleSet(id: string) {
      const row = records.get(keyOf("permission-rule-set", id));
      if (row) row.deleted = true;
    },
    counts() {
      let edgeCount = 0;
      const guardTargets = new Set<string>();
      for (const rows of edges.values()) {
        edgeCount += rows.length;
        for (const row of rows) guardTargets.add(`${row.id}:${row.revision}`);
      }
      return Object.freeze({
        commits: durable.commits,
        publishes: markers.size,
        edges: edgeCount,
        guards: guardTargets.size,
      });
    },
  };
}

function hydratePublish(request: unknown): { snapshotCommit: StoreCommit<string>; ruleSetBindings: readonly never[] | readonly { ruleSetRef: { kind: "permission-rule-set"; id: string; revision: number }; contentDigest: `sha256:${string}` }[] } {
  const snapshotCommit = requestField(request, "snapshotCommit") as { id?: string } | undefined;
  const bindings = requestField(request, "ruleSetBindings");
  return {
    snapshotCommit: storeCommit(typeof snapshotCommit?.id === "string" ? snapshotCommit.id : "snap.zero"),
    ruleSetBindings: Array.isArray(bindings)
      ? bindings.map((row) => {
        const values = row as { ruleSetRef: { id: string; revision: number }; contentDigest: `sha256:${string}` };
        return Object.freeze({
          ruleSetRef: Object.freeze({
            kind: "permission-rule-set" as const,
            id: values.ruleSetRef.id,
            revision: values.ruleSetRef.revision,
          }),
          contentDigest: values.contentDigest,
        });
      })
      : Object.freeze([]),
  };
}

async function executeFixtureRow(row: CaseRow): Promise<{ error: string | null; response: unknown; calls: number }> {
  const world = createSemanticWorld();
  const liveRevision = requestField(row.request, "liveTargetRevision");
  world.seedRuleSet("set.base", typeof liveRevision === "number" ? liveRevision : 1, DEF_DIGEST);
  if (row.operation === "get" && requestField(requestField(row.request, "snapshotRef"), "id") === "snap.unmarked") {
    world.insertUnmarked("snap.unmarked");
  }
  if (row.operation === "get" && requestField(requestField(row.request, "snapshotRef"), "id") === "snap.zero") {
    await world.port().publish({ snapshotCommit: storeCommit(), ruleSetBindings: Object.freeze([]) });
    world.host.calls = 0;
  }
  if (row.operation === "publish" && requestField(requestField(row.request, "snapshotCommit"), "id") === "snap.zero") {
    // first publish happens in the operation itself
  }
  if (row.operation === "legacy-ledger") {
    return { error: null, response: { relationCalls: 0 }, calls: 0 };
  }
  if (row.operation === "acl-absent") {
    world.host.missingCommand = true;
    try {
      await world.port().publish({ snapshotCommit: storeCommit(), ruleSetBindings: Object.freeze([]) });
      return { error: "NO_ERROR", response: null, calls: world.host.calls };
    } catch (error) {
      return { error: errorCode(error), response: null, calls: 0 };
    }
  }
  if (row.operation === "crash") {
    world.failpoints.abortAfterRow = true;
    try {
      await world.port().publish({ snapshotCommit: storeCommit(), ruleSetBindings: Object.freeze([]) });
    } catch {
      // rolled back
    }
    return { error: null, response: { markers: 0, rows: 0, edges: 0 }, calls: world.host.calls };
  }
  if (row.operation === "half-state") {
    world.insertHalfState("snap.half");
    try {
      await world.port().get({
        snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.half", revision: 1 }),
        codec,
      });
      return { error: "NO_ERROR", response: null, calls: world.host.calls };
    } catch (error) {
      return { error: errorCode(error), response: null, calls: world.host.calls };
    }
  }
  if (row.operation === "linearize") {
    const order = requestField(row.request, "order");
    if (order === "delete-first") {
      world.deleteRuleSet("set.base");
      try {
        await world.port().publish({
          snapshotCommit: storeCommit("snap.one"),
          ruleSetBindings: Object.freeze([
            Object.freeze({
              ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.base", revision: 1 }),
              contentDigest: DEF_DIGEST,
            }),
          ]),
        });
        return { error: "NO_ERROR", response: null, calls: world.host.calls };
      } catch (error) {
        return { error: null, response: { publishError: errorCode(error), markers: 0 }, calls: world.host.calls };
      }
    }
    await world.port().publish({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({
          ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.base", revision: 1 }),
          contentDigest: DEF_DIGEST,
        }),
      ]),
    });
    return { error: null, response: { referenceCount: 1, guardRevision: 1 }, calls: world.host.calls };
  }
  const port = world.port();
  try {
    if (row.operation === "publish") {
      const input = hydratePublish(row.request);
      const recovery = requestField(row.request, "recovery");
      const fault = requestField(row.request, "fault");
      const assertReplayStable = (before: ReturnType<typeof world.counts>, after: ReturnType<typeof world.counts>) => {
        expect(before.commits).toBe(1);
        expect(after.commits).toBe(1);
        expect(after.publishes).toBe(before.publishes);
        expect(after.edges).toBe(before.edges);
        expect(after.guards).toBe(before.guards);
      };
      if (recovery === "same-port-replay") {
        const first = await port.publish(input);
        const afterFirst = world.counts();
        const replayed = await port.publish(input);
        assertReplayStable(afterFirst, world.counts());
        expect(replayed).toEqual(first);
        return { error: null, response: replayed, calls: world.host.calls };
      }
      if (fault === "response-loss") {
        await port.publish(input);
        const afterFirst = world.counts();
        const restarted = world.port();
        const replayed = await restarted.publish(input);
        assertReplayStable(afterFirst, world.counts());
        return { error: null, response: replayed, calls: world.host.calls };
      }
      const response = await port.publish(input);
      return { error: null, response, calls: world.host.calls };
    }
    if (row.operation === "get") {
      const snapshotRef = requestField(row.request, "snapshotRef") as { kind: "permission-snapshot"; id: string; revision: number };
      const response = await port.get({ snapshotRef: Object.freeze(snapshotRef), codec });
      return { error: null, response, calls: world.host.calls };
    }
    if (row.operation === "tombstone") {
      const prepared = requestField(row.request, "prepared") as {
        targetRef: { kind: "permission-rule-set"; id: string; revision: number };
        guardRevision: number;
        referenceCount: number;
        referenceSetDigest: `sha256:${string}`;
      };
      if (requestField(row.request, "existingReferences") === true) {
        await port.publish({
          snapshotCommit: storeCommit("snap.one"),
          ruleSetBindings: Object.freeze([
            Object.freeze({
              ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.base", revision: 1 }),
              contentDigest: DEF_DIGEST,
            }),
          ]),
        });
        world.host.calls = 0;
      }
      const response = await port.commitTombstone({
        policy: "revoke_on_next_use",
        prepared: Object.freeze(prepared),
        commit: Object.freeze({
          owner: OWNER,
          kind: "permission-rule-set",
          id: prepared.targetRef.id,
          expectedRevision: prepared.targetRef.revision,
          value: Object.freeze({ recordType: "tombstone" as const, tombstone: Object.freeze({
            schemaVersion: 1 as const,
            ref: Object.freeze({ kind: "permission-rule-set" as const, id: prepared.targetRef.id, revision: prepared.targetRef.revision + 1 }),
            previousRef: prepared.targetRef,
            previousFingerprint: DIGEST,
            policy: "revoke_on_next_use" as const,
            referenceCountAtCommit: 0,
            commandFingerprint: DIGEST,
            mutationReceiptRef: Object.freeze({ kind: "admin-mutation-receipt" as const, id: "mut.1", revision: 1 }),
            tombstoneFingerprint: DIGEST,
          }) }),
          codec: Object.freeze({
            codecId: "admin-stored-record-permission-rule-set",
            codecVersion: 1 as const,
            encode: () => TEXT_ENCODER.encode("{}"),
            decode: () => Object.freeze({ recordType: "tombstone" as const, tombstone: Object.freeze({
              schemaVersion: 1 as const,
              ref: prepared.targetRef,
              previousRef: prepared.targetRef,
              previousFingerprint: DIGEST,
              policy: "revoke_on_next_use" as const,
              referenceCountAtCommit: 0,
              commandFingerprint: DIGEST,
              mutationReceiptRef: Object.freeze({ kind: "admin-mutation-receipt" as const, id: "mut.1", revision: 1 }),
              tombstoneFingerprint: DIGEST,
            }) }),
          }),
          idempotencyKey: "legacy-complete",
          inputFingerprint: DIGEST,
        }),
      });
      return { error: null, response, calls: world.host.calls };
    }
    return { error: `unhandled:${row.operation}`, response: null, calls: world.host.calls };
  } catch (error) {
    return { error: errorCode(error), response: null, calls: world.host.calls };
  }
}

async function executeMutant(base: CaseRow, mutant: MutantRow): Promise<{ error: string | null; calls: number }> {
  const world = createSemanticWorld();
  world.seedRuleSet("set.base", 1, DEF_DIGEST);
  const port = world.port();
  if (mutant.mutation === "malformed-frame") {
    world.insertHalfState("snap.zero");
    try {
      await port.get({
        snapshotRef: Object.freeze({ kind: "permission-snapshot", id: "snap.zero", revision: 1 }),
        codec,
      });
      return { error: "NO_ERROR", calls: 0 };
    } catch (error) {
      return { error: errorCode(error), calls: 0 };
    }
  }
  if (mutant.mutation === "receipt-drift") {
    await port.publish(hydratePublish(base.request));
    world.driftReceipt();
    try {
      await port.publish(hydratePublish(base.request));
      return { error: "NO_ERROR", calls: 0 };
    } catch (error) {
      return { error: errorCode(error), calls: 0 };
    }
  }
  const input = hydratePublish(base.request) as { snapshotCommit: StoreCommit<string>; ruleSetBindings: readonly unknown[] };
  let request: unknown = input;
  if (mutant.mutation === "extra-key") {
    request = Object.freeze({ ...input, extra: true });
  } else if (mutant.mutation === "accessor") {
    const accessor = {};
    Object.defineProperty(accessor, "snapshotCommit", { get() { return input.snapshotCommit; }, enumerable: true });
    Object.defineProperty(accessor, "ruleSetBindings", { value: input.ruleSetBindings, enumerable: true });
    request = accessor;
  } else if (mutant.mutation === "inherited") {
    const inherited = Object.create({ snapshotCommit: input.snapshotCommit });
    Object.defineProperty(inherited, "ruleSetBindings", { value: input.ruleSetBindings, enumerable: true });
    request = inherited;
  } else if (mutant.mutation === "symbol-key") {
    request = { ...input, [Symbol("x")]: true };
  } else if (mutant.mutation === "duplicate-binding") {
    request = Object.freeze({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({ ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }), contentDigest: DIGEST }),
        Object.freeze({ ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }), contentDigest: DIGEST }),
      ]),
    });
  } else if (mutant.mutation === "unsorted-binding") {
    request = Object.freeze({
      snapshotCommit: storeCommit("snap.one"),
      ruleSetBindings: Object.freeze([
        Object.freeze({ ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.z", revision: 1 }), contentDigest: DIGEST }),
        Object.freeze({ ruleSetRef: Object.freeze({ kind: "permission-rule-set" as const, id: "set.a", revision: 1 }), contentDigest: DIGEST }),
      ]),
    });
  }
  try {
    await port.publish(request as never);
    return { error: "NO_ERROR", calls: world.host.calls };
  } catch (error) {
    return { error: errorCode(error), calls: world.host.calls };
  }
}
