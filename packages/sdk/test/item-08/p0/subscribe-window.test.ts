import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  AGENT_SUBSCRIBE_WINDOW_MAX,
  AGENT_SUBSCRIBE_WINDOW_MIN,
  validateAgentSubscribeWindowV1,
} from "../../../src/agent/core/domain/subscribe-window.js";

type Expected = Readonly<{
  status: "ok" | "error";
  limit?: number;
  bufferSize?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "subscribe-window";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/subscribe-window.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/subscribe-window.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["window-min", "window-max", "limit-1001", "extra-key"]);

describe("WO-ITEM-08-007-B validateAgentSubscribeWindowV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("subscribe-window");
    }
    expect(AGENT_SUBSCRIBE_WINDOW_MIN).toBe(1);
    expect(AGENT_SUBSCRIBE_WINDOW_MAX).toBe(1000);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateAgentSubscribeWindowV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { limit: row.expected.limit, bufferSize: row.expected.bufferSize },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["limit", "bufferSize"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0, zero, missing field, and forbidden runRef", () => {
    expect(validateAgentSubscribeWindowV1({ limit: -0, bufferSize: 1 })).toEqual({
      status: "error",
      code: "EVENT_INPUT_INVALID",
    });
    expect(validateAgentSubscribeWindowV1({ limit: 1, bufferSize: 0 })).toEqual({
      status: "error",
      code: "EVENT_INPUT_INVALID",
    });
    expect(validateAgentSubscribeWindowV1({ limit: 1 })).toEqual({
      status: "error",
      code: "EVENT_INPUT_INVALID",
    });
    expect(
      validateAgentSubscribeWindowV1({
        limit: 1,
        bufferSize: 1,
        runRef: "agent-run:1",
      }),
    ).toEqual({ status: "error", code: "EVENT_INPUT_INVALID" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateAgentSubscribeWindowV1");
    expect(SOURCE).toContain("1000");
    expect(SOURCE).not.toContain("1_000");
    expect(SOURCE).toContain("EVENT_INPUT_INVALID");
    expect(SOURCE).not.toContain("SUBSCRIBE_INPUT_INVALID");
    expect(SOURCE).not.toContain("SUBSCRIPTION_OVERFLOW");
    expect(SOURCE).not.toContain("projectAgentEvent");
    expect(SOURCE).not.toContain("event.js");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
