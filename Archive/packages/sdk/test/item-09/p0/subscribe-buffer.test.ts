import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateBoardQueryLimitV1 } from "../../../src/taskboard/core/domain/query-limit.js";
import {
  BOARD_SUBSCRIBE_BUFFER_MAX,
  BOARD_SUBSCRIBE_BUFFER_MIN,
  validateBoardSubscribeBufferV1,
} from "../../../src/taskboard/core/domain/subscribe-buffer.js";

type Expected = Readonly<{
  status: "ok" | "error";
  bufferSize?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/subscribe-buffer.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/subscribe-buffer.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "legal-max",
  "extra-persist",
  "missing-buffer",
  "extra-board",
  "extra-signal",
  "extra-execute",
] as const;

describe("FX-ITEM-09-046 Board subscribe bufferSize envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-046");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(BOARD_SUBSCRIBE_BUFFER_MIN).toBe(1);
    expect(BOARD_SUBSCRIBE_BUFFER_MAX).toBe(256);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateBoardSubscribeBufferV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).toBe("SUBSCRIPTION_INVALID");
      expect(result.status === "error" && result.code).not.toBe("BUFFER_INVALID");
      expect(result.status === "error" && result.code).not.toBe("LIMIT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("EVENT_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["bufferSize"]);
    expect(result.value.bufferSize).toBe(row.expected.bufferSize);
    expect(Object.prototype.hasOwnProperty.call(result.value, "boardRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "afterCursor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "signal")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("001-B limit envelope is independently illegal", () => {
    const limited = validateBoardQueryLimitV1({ limit: 1 });
    expect(limited.status).toBe("ok");
    expect(validateBoardSubscribeBufferV1({ limit: 1 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
    expect(validateBoardSubscribeBufferV1({ bufferSize: 1, limit: 1 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("agent subscribe-window two-key envelope is independently illegal", () => {
    expect(validateBoardSubscribeBufferV1({ limit: 1, bufferSize: 1 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("bufferSize 0 is SUBSCRIPTION_INVALID", () => {
    expect(validateBoardSubscribeBufferV1({ bufferSize: 0 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("bufferSize 257 is SUBSCRIPTION_INVALID", () => {
    expect(validateBoardSubscribeBufferV1({ bufferSize: 257 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("bufferSize -0 is SUBSCRIPTION_INVALID", () => {
    expect(validateBoardSubscribeBufferV1({ bufferSize: -0 })).toEqual({
      status: "error",
      code: "SUBSCRIPTION_INVALID",
    });
  });

  it("source leftover-pins bufferSize locally and does not wrap 001-B or agent window", () => {
    expect(SOURCE).toContain("SUBSCRIPTION_INVALID");
    expect(SOURCE).not.toContain("validateBoardQueryLimitV1");
    expect(SOURCE).not.toContain("validateAgentSubscribeWindowV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("BUFFER_INVALID");
    expect(SOURCE).not.toContain("LIMIT_INVALID");
    expect(SOURCE).not.toContain("EVENT_INPUT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
