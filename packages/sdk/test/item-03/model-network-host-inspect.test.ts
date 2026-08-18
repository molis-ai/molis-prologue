import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelNetworkHostInspect } from "../../src/model/ports/network-host-inspect.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/application/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/domain/dispatch-route-profile-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  inspection?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "network-inspect";
  input: Record<string, unknown>;
  native: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-host-inspect.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/ports/network-host-inspect.ts", import.meta.url),
  "utf8",
);
const PREPARE_SOURCE = readFileSync(
  new URL("../../src/model/ports/network-host.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "known-not-dispatched",
  "extra-key",
  "origin-forbidden",
]);

const DIGEST = "sha256:9999999999999999999999999999999999999999999999999999999999999999";

function makePort(native: unknown) {
  let inspectCalls = 0;
  const profilePrepare = createModelDispatchRouteProfilePrepare({
    compile: Object.freeze({
      compileModelDispatchRouteProfile: (input: unknown) => {
        return compileModelDispatchRouteProfileIntentV1(input);
      },
    }),
  });
  const port = createModelNetworkHostInspect({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => profilePrepare.prepare(input),
    }),
    inspectNative: (input: unknown) => {
      inspectCalls += 1;
      return native;
    },
  });
  return Object.freeze({
    port,
    inspectCounts: () => inspectCalls,
  });
}

describe("WO-ITEM-03-012-I createModelNetworkHostInspect", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "native", "expected"]);
      expect(row.operation).toBe("network-inspect");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const harness = makePort(row.native);
    expect(Reflect.ownKeys(harness.port)).toEqual(["prepare", "execute", "inspect"]);
    const result = harness.port.inspect(row.input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
      expect(harness.inspectCounts()).toBe(0);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.status).toBe(row.expected.inspection);
    expect(result.value.schemaVersion).toBe(1);
    expect(harness.inspectCounts()).toBe(1);
  });

  it("execute stays unreachable and prepare still works", () => {
    const native = {
      schemaVersion: 1,
      status: "known_not_dispatched",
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
    expect(harness.inspectCounts()).toBe(0);
    expect(harness.port.prepare({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
      routeKey: "openai.chat-completions.v1",
      providerEffect: 0,
    }).status).toBe("ok");
  });

  it("source stays in a new file so 012-H keeps its closed literals", () => {
    expect(SOURCE).toContain("createModelNetworkHostInspect");
    expect(SOURCE).toContain("createModelNetworkHostPrepare");
    expect(SOURCE).toContain("known_not_dispatched");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(PREPARE_SOURCE).not.toContain("known_not_dispatched");
    expect(PREPARE_SOURCE).not.toContain("createModelNetworkHostInspect");
  });
});
