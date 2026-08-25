import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MODEL_CALL_CONNECT_MS_MAX,
  MODEL_CALL_IDLE_MS_MAX,
  MODEL_CALL_TOTAL_MS_MAX,
  classifyModelCallTimeoutsV1,
} from "../../src/model/core/domain/timeouts.js";

type Expected = Readonly<{
  status: "ok" | "error";
  connectMs?: number;
  idleMs?: number;
  totalMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "model-call-timeouts";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-timeouts.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/timeouts.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "min-legal",
  "max-connect",
  "connect-over",
  "idle-gt-total",
  "extra-key",
]);

describe("WO-ITEM-03-010-C classifyModelCallTimeoutsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("model-call-timeouts");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyModelCallTimeoutsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        connectMs: row.expected.connectMs,
        idleMs: row.expected.idleMs,
        totalMs: row.expected.totalMs,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["connectMs", "idleMs", "totalMs"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, -0, non-integer, idle/total over max, connect-gt-total, and forbidden fingerprint extra-key", () => {
    expect(classifyModelCallTimeoutsV1({})).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: -0,
        idleMs: 100,
        totalMs: 100,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: 100.5,
        idleMs: 100,
        totalMs: 100,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: 100,
        idleMs: 300001,
        totalMs: 300001,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: 100,
        idleMs: 100,
        totalMs: 1800001,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: 200,
        idleMs: 100,
        totalMs: 150,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(
      classifyModelCallTimeoutsV1({
        connectMs: 100,
        idleMs: 100,
        totalMs: 100,
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyModelCallTimeoutsV1");
    expect(SOURCE).toContain("120000");
    expect(SOURCE).toContain("300000");
    expect(SOURCE).toContain("1800000");
    expect(SOURCE).toContain("MODEL_INPUT_INVALID");
    expect(MODEL_CALL_CONNECT_MS_MAX).toBe(120000);
    expect(MODEL_CALL_IDLE_MS_MAX).toBe(300000);
    expect(MODEL_CALL_TOTAL_MS_MAX).toBe(1800000);
    expect(SOURCE).not.toContain("MODEL_TIMEOUT");
    expect(SOURCE).not.toContain("MODEL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("120_000");
    expect(SOURCE).not.toContain("300_000");
    expect(SOURCE).not.toContain("1_800_000");
    expect(SOURCE).not.toContain("model-call.ts");
    expect(SOURCE).not.toContain("reasoning-effort");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AbortSignal");
    expect(SOURCE).not.toContain("setTimeout");
    expect(SOURCE).not.toContain("sha256");
  });
});
