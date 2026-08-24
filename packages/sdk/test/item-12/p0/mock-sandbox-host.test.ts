import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bindMockSandboxHostV1 } from "../../../src/policy/testing/mock-sandbox-host.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
  operation?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "bind"
    | "capabilities"
    | "apply-assert"
    | "clock-expire"
    | "revoke-assert"
    | "lose-capability"
    | "assert";
  input: Record<string, unknown>;
  advanceByMs?: number;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-021";
  contractVersion: 1;
  digest: `sha256:${string}`;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/mock-sandbox-host.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/testing/mock-sandbox-host.ts", import.meta.url),
  "utf8",
);
const SEVEN_B = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-B.md",
    import.meta.url,
  ),
  "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "capabilities-none",
  "apply-assert",
  "clock-expire",
  "revoke-assert",
  "lose-capability",
  "assert-005-b-keys",
  "extra-key",
]);

const CLOCK_SEED = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "leaseVersion",
  "ref",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
]);

function makeClock(monotonicMs = 0) {
  return createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 0,
    monotonicMs,
  });
}

function bindWith(clock = makeClock()) {
  return {
    clock,
    result: bindMockSandboxHostV1({
      schemaVersion: 1,
      clock: Object.freeze({
        sample: () => clock.now(),
      }),
    }),
  };
}

function sandboxError(error: unknown, expected: Expected) {
  expect(error).toEqual({
    code: expected.code,
    retry: expected.retry,
    recovery: expected.recovery,
    operation: expected.operation,
  });
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery", "operation"]);
}

describe("WO-ITEM-12-007-C bindMockSandboxHostV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "digest",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "advanceByMs")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "bind") {
      const result = bindMockSandboxHostV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }

    const { clock, result } = bindWith();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result.value)).toEqual([
      "capabilities",
      "apply",
      "assert",
      "revoke",
      "loseCapability",
    ]);
    const host = result.value;

    if (row.operation === "capabilities") {
      const value = await host.capabilities(row.input);
      expect(Object.keys(value)).toEqual([
        "schemaVersion",
        "hostSandboxVersion",
        "osAdapter",
        "provenBoundaries",
      ]);
      expect(value.schemaVersion).toBe(1);
      expect(value.hostSandboxVersion).toBe("host-sandbox-v1");
      expect(value.osAdapter).toBe("none");
      expect(value.provenBoundaries).toEqual([]);
      expect(Object.isFrozen(value)).toBe(true);
      expect(Object.isFrozen(value.provenBoundaries)).toBe(true);
      return;
    }

    if (row.operation === "apply-assert") {
      const snapshot = await host.apply(row.input);
      expect(Object.keys(snapshot)).toEqual([...SNAPSHOT_KEYS]);
      expect(snapshot.ref).toEqual({
        kind: "sandbox-lease",
        id: "lease:k1",
        revision: 1,
      });
      expect(snapshot.status).toBe("active");
      const fact = await host.assert({
        schemaVersion: 1,
        ref: snapshot.ref,
        rootRef: snapshot.rootRef,
        mode: snapshot.mode,
        expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
      });
      expect(Object.keys(fact)).toEqual(["schemaVersion", "leaseVersion", "ref", "status"]);
      expect(fact).toEqual({
        schemaVersion: 1,
        leaseVersion: "sandbox-lease-v1",
        ref: snapshot.ref,
        status: "active",
      });
      return;
    }

    if (row.operation === "clock-expire") {
      const snapshot = await host.apply(row.input);
      clock.advanceBy(row.advanceByMs ?? 0);
      await expect(host.assert({
        schemaVersion: 1,
        ref: snapshot.ref,
        rootRef: snapshot.rootRef,
        mode: snapshot.mode,
        expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
      })).rejects.toSatisfy((error) => {
        sandboxError(error, row.expected);
        return true;
      });
      return;
    }

    if (row.operation === "revoke-assert") {
      const snapshot = await host.apply(row.input);
      const revoked = await host.revoke({
        schemaVersion: 1,
        ref: snapshot.ref,
        idempotencyKey: "revoke-1",
      });
      expect(revoked.status).toBe("revoked");
      await expect(host.assert({
        schemaVersion: 1,
        ref: snapshot.ref,
        rootRef: snapshot.rootRef,
        mode: snapshot.mode,
        expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
      })).rejects.toSatisfy((error) => {
        sandboxError(error, row.expected);
        return true;
      });
      return;
    }

    if (row.operation === "lose-capability") {
      host.loseCapability();
      await expect(host.capabilities(row.input)).rejects.toSatisfy((error) => {
        sandboxError(error, row.expected);
        return true;
      });
      return;
    }

    await expect(host.assert(row.input)).rejects.toSatisfy((error) => {
      sandboxError(error, row.expected);
      return true;
    });
  });

  it("rejects accessor, non-Object.prototype, missing clock, and extra factory keys", () => {
    const accessor = {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    };
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    class InputClass {
      schemaVersion = 1;
      clock = { sample: () => makeClock().now() };
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    });
    const symbol = {
      schemaVersion: 1,
      clock: { sample: () => makeClock().now() },
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, clock: { sample: () => makeClock().now() } },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    const clockAccessor = {
      schemaVersion: 1,
      clock: {},
    };
    Object.defineProperty(clockAccessor.clock, "sample", {
      enumerable: true,
      get() {
        return () => makeClock().now();
      },
    });
    const negativeZero = {
      schemaVersion: 1,
      clock: {
        sample: () => ({ monotonicMs: -0 }),
      },
    };
    for (const input of [
      accessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      clockAccessor,
      negativeZero,
      { schemaVersion: 1 },
      { schemaVersion: 2, clock: { sample: () => makeClock().now() } },
      { schemaVersion: 1, clock: { sample: () => makeClock().now() }, title: "mock" },
      { schemaVersion: 1, clock: { sample: () => makeClock().now() }, Date: 1 },
      { schemaVersion: 1, clock: makeClock() },
      null,
      [],
      1,
    ]) {
      expect(bindMockSandboxHostV1(input)).toEqual({
        status: "error",
        code: "RUNTIME_OPTIONS_INVALID",
      });
    }
  });

  it("replays the same fingerprint and conflicts on a different one", async () => {
    const { result } = bindWith(makeClock(10));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const applyInput = {
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: FIXTURE.digest,
      ttlMs: 1000,
      idempotencyKey: "k1",
    };
    const first = await result.value.apply(applyInput);
    const replay = await result.value.apply({ ...applyInput });
    expect(replay).toEqual(first);
    expect(first.issuedAtMonotonicMs).toBe(10);
    expect(first.expiresAtMonotonicMs).toBe(1010);
    await expect(result.value.apply({
      ...applyInput,
      expectedCapabilityDigest: OTHER_DIGEST,
    })).rejects.toEqual({
      code: "SANDBOX_IDEMPOTENCY_CONFLICT",
      retry: "never",
      recovery: "fix_input",
      operation: "apply",
    });
    const still = await result.value.apply(applyInput);
    expect(still).toEqual(first);
  });

  it("rejects unknown, mismatched, executorRef, and extra assert keys", async () => {
    const { result } = bindWith();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const snapshot = await result.value.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: FIXTURE.digest,
      ttlMs: 1000,
      idempotencyKey: "k1",
    });
    await expect(result.value.assert({
      schemaVersion: 1,
      ref: { kind: "sandbox-lease", id: "lease:missing", revision: 1 },
      rootRef: snapshot.rootRef,
      mode: snapshot.mode,
      expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
    })).rejects.toEqual({
      code: "SANDBOX_LEASE_NOT_FOUND",
      retry: "never",
      recovery: "fix_input",
      operation: "assert",
    });
    await expect(result.value.assert({
      schemaVersion: 1,
      ref: snapshot.ref,
      rootRef: snapshot.rootRef,
      mode: "read_only",
      expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
    })).rejects.toEqual({
      code: "SANDBOX_ASSERT_MISMATCH",
      retry: "never",
      recovery: "fix_input",
      operation: "assert",
    });
    await expect(result.value.assert({
      schemaVersion: 1,
      ref: snapshot.ref,
      rootRef: snapshot.rootRef,
      mode: snapshot.mode,
      expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
      executorRef: { kind: "effect-executor", id: "exec-1", revision: 1 },
    })).rejects.toEqual({
      code: "SANDBOX_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "assert",
    });
    await expect(result.value.revoke({
      schemaVersion: 1,
      ref: { kind: "sandbox-lease", id: "lease:missing", revision: 1 },
      idempotencyKey: "revoke-missing",
    })).rejects.toEqual({
      code: "SANDBOX_LEASE_NOT_FOUND",
      retry: "never",
      recovery: "fix_input",
      operation: "revoke",
    });
  });

  it("loseCapability freezes all four port methods", async () => {
    const { result } = bindWith();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const snapshot = await result.value.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: FIXTURE.digest,
      ttlMs: 1000,
      idempotencyKey: "k1",
    });
    result.value.loseCapability();
    const unavailable = {
      retry: "after_restart",
      recovery: "reopen_runtime",
    };
    await expect(result.value.capabilities({ schemaVersion: 1 })).rejects.toMatchObject({
      code: "SANDBOX_UNAVAILABLE",
      operation: "capabilities",
      ...unavailable,
    });
    await expect(result.value.apply({
      schemaVersion: 1,
      rootRef: snapshot.rootRef,
      mode: snapshot.mode,
      expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
      ttlMs: 1000,
      idempotencyKey: "k2",
    })).rejects.toMatchObject({
      code: "SANDBOX_UNAVAILABLE",
      operation: "apply",
      ...unavailable,
    });
    await expect(result.value.assert({
      schemaVersion: 1,
      ref: snapshot.ref,
      rootRef: snapshot.rootRef,
      mode: snapshot.mode,
      expectedCapabilityDigest: snapshot.expectedCapabilityDigest,
    })).rejects.toMatchObject({
      code: "SANDBOX_UNAVAILABLE",
      operation: "assert",
      ...unavailable,
    });
    await expect(result.value.revoke({
      schemaVersion: 1,
      ref: snapshot.ref,
      idempotencyKey: "revoke-1",
    })).rejects.toMatchObject({
      code: "SANDBOX_UNAVAILABLE",
      operation: "revoke",
      ...unavailable,
    });
  });

  it("bind then mutate original input does not change the captured clock", async () => {
    const clock = makeClock(5);
    const input: Record<string, unknown> = {
      schemaVersion: 1,
      clock: {
        sample: () => clock.now(),
      },
    };
    const bound = bindMockSandboxHostV1(input);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    input.schemaVersion = 2;
    input.list = true;
    input.clock = {
      sample: () => {
        throw new Error("mutated-clock");
      },
    };
    const snapshot = await bound.value.apply({
      schemaVersion: 1,
      rootRef: { kind: "authorized-root", id: "root-1", revision: 1 },
      mode: "workspace_write",
      expectedCapabilityDigest: FIXTURE.digest,
      ttlMs: 1000,
      idempotencyKey: "k1",
    });
    expect(snapshot.issuedAtMonotonicMs).toBe(5);
  });

  it("source calls compile functions and does not claim OS isolation", () => {
    expect(SOURCE).toContain("compileApplySandboxIntentV1(");
    expect(SOURCE).toContain("compileRevokeSandboxLeaseInputV1(");
    expect(SOURCE).not.toContain("compileAssertSandboxBindingV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toContain("prologue-sandbox");
    expect(SOURCE).not.toContain('osAdapter: "seatbelt"');
    expect(SOURCE).not.toContain("osAdapter: 'seatbelt'");
    expect(SOURCE).toContain('osAdapter: "none"');
    expect(SEVEN_B).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(SEVEN_B).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});
