import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelNetworkHostCancel } from "../../src/model/adapters/network-preparation/host-cancel.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  outcome?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-cancel";
  input: Record<string, unknown>;
  native: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-host-cancel.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/host-cancel.ts", import.meta.url),
  "utf8",
);
const INSPECT_SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/host-inspect.ts", import.meta.url),
  "utf8",
);
const PREPARE_SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/host-prepare.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "cancelled-before-dispatch",
  "extra-key",
  "origin-forbidden",
]);

const DIGEST = "sha256:9999999999999999999999999999999999999999999999999999999999999999";

function makePort(native: unknown) {
  let inspectCalls = 0;
  let cancelCalls = 0;
  let cancelInput: unknown;
  const profilePrepare = createModelDispatchRouteProfilePrepare({
    compile: Object.freeze({
      compileModelDispatchRouteProfile: (input: unknown) => {
        return compileModelDispatchRouteProfileIntentV1(input);
      },
    }),
  });
  const port = createModelNetworkHostCancel({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => profilePrepare.prepare(input),
    }),
    inspectNative: () => {
      inspectCalls += 1;
      return {
        schemaVersion: 1,
        status: "known_not_dispatched",
        receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      };
    },
    cancelNative: (input: unknown) => {
      cancelCalls += 1;
      cancelInput = input;
      return native;
    },
  });
  return Object.freeze({
    port,
    inspectCounts: () => inspectCalls,
    cancelCounts: () => cancelCalls,
    cancelInput: () => cancelInput,
  });
}

describe("WO-ITEM-03-012-J createModelNetworkHostCancel", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "native", "expected"]);
      expect(row.operation).toBe("network-cancel");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const harness = makePort(row.native);
    expect(Reflect.ownKeys(harness.port)).toEqual(["prepare", "execute", "inspect", "cancel"]);
    const result = harness.port.cancel(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      expect(harness.cancelCounts()).toBe(0);
      expect(harness.inspectCounts()).toBe(0);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.outcome).toBe(row.expected.outcome);
    expect(result.value.schemaVersion).toBe(1);
    expect(harness.cancelCounts()).toBe(1);
    expect(harness.inspectCounts()).toBe(0);
  });

  it("execute stays unreachable and inspect still works", () => {
    const native = {
      schemaVersion: 1,
      outcome: "cancelled_before_dispatch",
      dispatchKnown: false,
      receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    };
    const harness = makePort(native);
    expect(harness.port.execute({
      schemaVersion: 1,
      attemptRef: { kind: "attempt", id: "att-1", revision: 1 },
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.cancelCounts()).toBe(0);
    expect(harness.inspectCounts()).toBe(0);
    expect(harness.port.inspect({
      schemaVersion: 1,
      attemptRef: { kind: "attempt", id: "att-1", revision: 1 },
      dispatchFingerprint: DIGEST,
    }).status).toBe("ok");
    expect(harness.inspectCounts()).toBe(1);
    expect(harness.cancelCounts()).toBe(0);
    expect(harness.port.prepare({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
      routeKey: "openai.chat-completions.v1",
      providerEffect: 0,
    }).status).toBe("ok");
  });

  it("passes a fresh frozen attempt ref to the native cancel seam", () => {
    const callerAttemptRef = { kind: "attempt", id: "att-copy", revision: 1 };
    const harness = makePort({
      schemaVersion: 1,
      outcome: "cancelled_before_dispatch",
      dispatchKnown: false,
      receiptDigest: DIGEST,
    });
    expect(harness.port.cancel({
      schemaVersion: 1,
      attemptRef: callerAttemptRef,
      dispatchFingerprint: DIGEST,
      reason: "caller",
    }).status).toBe("ok");
    const nativeInput = harness.cancelInput() as { attemptRef: unknown };
    expect(nativeInput.attemptRef).not.toBe(callerAttemptRef);
    expect(nativeInput.attemptRef).toEqual(callerAttemptRef);
    expect(Object.isFrozen(nativeInput.attemptRef)).toBe(true);
  });

  it("maps Promise-like native cancel results to safe invalid", () => {
    const harness = makePort(Promise.resolve({
      schemaVersion: 1,
      outcome: "cancelled_before_dispatch",
      dispatchKnown: false,
      receiptDigest: DIGEST,
    }));
    expect(harness.port.cancel({
      schemaVersion: 1,
      attemptRef: { kind: "attempt", id: "att-native", revision: 1 },
      dispatchFingerprint: DIGEST,
      reason: "caller",
    })).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(harness.cancelCounts()).toBe(1);
  });

  it("rejects invalid refs before native and maps callback throw safely", () => {
    const harness = makePort({
      schemaVersion: 1,
      outcome: "cancelled_before_dispatch",
      dispatchKnown: false,
      receiptDigest: DIGEST,
    });
    const invalidInput = {
      schemaVersion: 1,
      attemptRef: { kind: "operation", id: "wrong-kind", revision: 1 },
      dispatchFingerprint: DIGEST,
      reason: "caller",
    };
    expect(harness.port.cancel(invalidInput))
      .toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(harness.cancelCounts()).toBe(0);

    const profilePrepare = createModelDispatchRouteProfilePrepare({
      compile: { compileModelDispatchRouteProfile: compileModelDispatchRouteProfileIntentV1 },
    });
    const throwing = createModelNetworkHostCancel({
      profilePrepare,
      inspectNative: () => ({ schemaVersion: 1, status: "unknown" }),
      cancelNative: () => { throw new Error("private native failure"); },
    });
    expect(throwing.cancel({
      ...invalidInput,
      attemptRef: { kind: "attempt", id: "att-throw", revision: 1 },
    })).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
  });

  it("source stays in a new file so 012-I keeps its closed keys", () => {
    expect(SOURCE).toContain("createModelNetworkHostCancel");
    expect(SOURCE).toContain("createModelNetworkHostInspect");
    expect(SOURCE).toContain("cancelled_before_dispatch");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(INSPECT_SOURCE).not.toContain("createModelNetworkHostCancel");
    expect(PREPARE_SOURCE).not.toContain("known_not_dispatched");
    expect(PREPARE_SOURCE).not.toContain("createModelNetworkHostCancel");
  });
});
