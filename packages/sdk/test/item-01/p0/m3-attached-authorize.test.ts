import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntime } from "../../../src/composition/m2-runtime.js";
import { createM3RuntimeAttachmentV1 } from "../../../src/composition/m3-runtime.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { createMemoryHost } from "../../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-attached-authorize.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-041"; cases: readonly { id: string }[] };
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);
const M2_SOURCE = readFileSync(
  new URL("../../../src/composition/m2-runtime.ts", import.meta.url),
  "utf8",
);
const DIGEST = `sha256:${"1".repeat(64)}` as const;
const HOST_CAPS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
]);
const AGENT_KEYS = Object.freeze(["activate", "continue", "control", "prepare", "settle", "start"]);
const CHECKPOINT_KEYS = Object.freeze(["inspect", "prepare"]);
const EFFECT_KEYS = Object.freeze(["authorize", "inspect", "prepare"]);
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const RECEIPT_REF = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const LEGAL_PREPARE = Object.freeze({
  schemaVersion: 1,
  prepare: Object.freeze({
    schemaVersion: 1,
    sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
    operationRef: Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 }),
    capability: Object.freeze({ kind: "tool", operation: "invoke" }),
    implementationRef: Object.freeze({ kind: "tool" as const, id: "impl-1", revision: 1 }),
    effectClass: "safe_read",
    canonicalInput: Object.freeze({ k: "v" }),
    permissionSnapshotRef: Object.freeze({ kind: "permission-snapshot" as const, id: "snap-1", revision: 1 }),
    idempotencyKey: "prepare-1",
  }),
  effectRef: EFFECT_REF,
  idempotencyKey: "persist-1",
});

type EffectHandle = {
  schemaVersion: unknown;
  kind: unknown;
  effectRef: { kind: string; id: string; revision: number };
  state: unknown;
  inputHash: string;
  storeRevision: number;
  handleDigest: string;
};
type PrepareResult =
  | { status: "ok"; handle: EffectHandle }
  | { status: "error"; code: string };
type AuthorizeResult =
  | { status: "ok"; handle: EffectHandle }
  | { status: "error"; code: string };
type EffectFacade = {
  authorize: (input: unknown) => Promise<AuthorizeResult>;
  inspect: (input: unknown) => Promise<unknown>;
  prepare: (input: unknown) => Promise<PrepareResult>;
};

function policyHandle(decision = "allow"): Record<string, unknown> {
  return {
    schemaVersion: 1,
    kind: "m3-policy-decision",
    effectRef: EFFECT_REF,
    inputHash: `sha256:${"ab".repeat(32)}`,
    decision,
    reasonCode: decision === "allow" ? "POLICY_RULE_ALLOW" : "POLICY_RULE_ASK",
    hard: false,
    targetFingerprint: `sha256:${"ef".repeat(32)}`,
    handleDigest: `sha256:${"cd".repeat(32)}`,
  };
}

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  inputHash: string;
  storeRevision: number;
  policyReceiptRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-effect",
      effectRef: {
        kind: input.effectRef.kind,
        id: input.effectRef.id,
        revision: input.effectRef.revision,
      },
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      authorizationSource: "policy",
      policyReceiptRef: {
        kind: input.policyReceiptRef.kind,
        id: input.policyReceiptRef.id,
        revision: input.policyReceiptRef.revision,
      },
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-authorized-effect-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

function wrapHostCommits(host: ReturnType<typeof createMemoryHost>) {
  const counts = { commit: 0 };
  const original = host.atomicStore;
  const atomicStore = Object.freeze({
    get: Function.prototype.bind.call(original.get, original),
    list: Function.prototype.bind.call(original.list, original),
    commit: async (input: Parameters<typeof original.commit>[0]) => {
      counts.commit += 1;
      return original.commit(input);
    },
  });
  const output: Record<PropertyKey, unknown> = {};
  for (const key of Reflect.ownKeys(host)) {
    if (key === "atomicStore") continue;
    const descriptor = Object.getOwnPropertyDescriptor(host, key);
    if (!descriptor) continue;
    Object.defineProperty(output, key, descriptor);
  }
  Object.defineProperty(output, "atomicStore", {
    configurable: false,
    enumerable: true,
    writable: false,
    value: atomicStore,
  });
  return { host: Object.freeze(output) as typeof host, counts };
}

function createHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: DIGEST,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: HOST_CAPS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10000, monotonicMs: 5000, clockFingerprint: "clock-test" }),
    }),
  }));
}

async function readyLocalAgent() {
  const wrapped = wrapHostCommits(createHost());
  const runtime = await createRuntime(Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host: wrapped.host,
    startup: Object.freeze({ deadlineMs: 5000 }),
    composition: Object.freeze({ preset: "local_agent" }),
  }));
  return {
    runtime,
    counts: wrapped.counts,
    effect: runtime.effect as EffectFacade,
    checkpoint: runtime.checkpoint as Record<string, unknown>,
    agent: runtime.agent as Record<string, unknown>,
  };
}

async function prepareLegal(effect: EffectFacade): Promise<void> {
  const prepared = await effect.prepare(LEGAL_PREPARE);
  expect(prepared.status).toBe("ok");
}

describe("WO-ITEM-01-035 public authorize-by-policy", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-041");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "own-keys",
      "legal-authorize",
      "authorize-replay",
      "authorize-extra-key",
      "decision-ask",
      "decision-deny",
      "missing-row",
      "factory-extra-key",
      "source-scan",
    ]);
    expect(M3_SOURCE).toContain("createM3AuthorizedEffectSourceV1");
    expect(M3_SOURCE).toContain("createM3PreparedEffectSourceV1");
    expect(M3_SOURCE).not.toContain("persistPreparedEffectAuthorizeByPolicyV1");
    expect(M3_SOURCE).not.toContain("persistEffectBeginDispatch");
    expect(M3_SOURCE).not.toContain("issue(");
    expect(M3_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M3_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
    expect(M2_SOURCE).not.toContain("createM3AuthorizedEffectSourceV1");
    expect(M2_SOURCE).toContain('const m3 = new Set<string>(["agent", "tool", "permissions"])');
    expect(M2_SOURCE).not.toContain("createM3AuthorizedRootSourceV1");
    expect(M2_SOURCE).not.toContain("createM3InvokeSkillTargetV1");
  });

  it("own-keys authorize/inspect/prepare and agent/checkpoint stay prior set", async () => {
    const { effect, agent, checkpoint } = await readyLocalAgent();
    expect(Object.keys(effect).sort()).toEqual([...EFFECT_KEYS]);
    expect(Object.keys(agent).sort()).toEqual([...AGENT_KEYS]);
    expect(Object.keys(checkpoint).sort()).toEqual([...CHECKPOINT_KEYS]);
  });

  it("prepare then legal authorize leftover-pin 10-010 seven-key handle", async () => {
    const { effect, counts } = await readyLocalAgent();
    await prepareLegal(effect);
    const before = counts.commit;
    const result = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle()),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "effectRef",
      "handleDigest",
      "inputHash",
      "kind",
      "schemaVersion",
      "state",
      "storeRevision",
    ]);
    expect(result.handle.kind).toBe("m3-authorized-effect");
    expect(result.handle.state).toBe("authorized");
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: result.handle.effectRef,
      inputHash: result.handle.inputHash,
      storeRevision: result.handle.storeRevision,
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    }));
    expect(counts.commit).toBe(before + 1);
  });

  it("same authorize key replay digest is stable extra commit=0", async () => {
    const { effect, counts } = await readyLocalAgent();
    await prepareLegal(effect);
    const input = Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle()),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
    });
    const first = await effect.authorize(input);
    const afterFirst = counts.commit;
    const second = await effect.authorize(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    expect(counts.commit).toBe(afterFirst);
  });

  it("extra-key and non-allow persist=0", async () => {
    const { effect, counts } = await readyLocalAgent();
    await prepareLegal(effect);
    const before = counts.commit;
    const extra = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle()),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-1",
      zzz: true,
    }));
    expect(extra).toEqual({ status: "error", code: "EFFECT_INVALID" });
    const ask = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle("ask")),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-ask",
    }));
    expect(ask).toEqual({ status: "error", code: "EFFECT_INVALID" });
    const deny = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle("deny")),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-deny",
    }));
    expect(deny).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(counts.commit).toBe(before);
  });

  it("missing prepared row EFFECT_NOT_FOUND persist=0", async () => {
    const { effect, counts } = await readyLocalAgent();
    const before = counts.commit;
    const missing = await effect.authorize(Object.freeze({
      schemaVersion: 1,
      policyHandle: Object.freeze(policyHandle()),
      policyReceiptRef: RECEIPT_REF,
      idempotencyKey: "auth-missing",
    }));
    expect(missing).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(counts.commit).toBe(before);
  });

  it("factory extra-key throws RUNTIME_OPTIONS_INVALID", () => {
    try {
      createM3RuntimeAttachmentV1(Object.freeze({ schemaVersion: 1, zzz: true }));
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});
