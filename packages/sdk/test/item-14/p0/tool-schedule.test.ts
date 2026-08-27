import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyToolScheduleV1 } from "../../../src/tool/core/domain/schedule.js";

type Expected = Readonly<{
  status: "ok" | "error";
  waves?: readonly Readonly<{ ordinal: number; refs: readonly string[] }>[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "schedule";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-schedule.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/schedule.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "two-reads-parallel",
  "same-lock-fifo",
  "serial-separates",
  "wave-then-conflict",
  "both-serial-fifo",
  "empty-calls",
  "extra-key",
  "duplicate-index",
]);

describe("WO-ITEM-14-004-A classifyToolScheduleV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("schedule");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyToolScheduleV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.waves).toEqual(row.expected.waves);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["waves"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.waves)).toBe(true);
    for (const wave of result.value.waves) {
      expect(Object.keys(wave)).toEqual(["ordinal", "refs"]);
      expect(Object.isFrozen(wave)).toBe(true);
      expect(Object.isFrozen(wave.refs)).toBe(true);
    }
  });

  it("does not backfill an earlier wave after a serial split", () => {
    const result = classifyToolScheduleV1({
      calls: [
        {
          logicalIndex: 1,
          concurrency: { kind: "parallel" },
          lockKeys: ["x"],
          ref: "early",
        },
        {
          logicalIndex: 2,
          concurrency: { kind: "serial" },
          lockKeys: [],
          ref: "mid",
        },
        {
          logicalIndex: 3,
          concurrency: { kind: "parallel" },
          lockKeys: ["z"],
          ref: "late",
        },
      ],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.waves.map((wave) => [...wave.refs])).toEqual([["early"], ["mid"], ["late"]]);
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyToolScheduleV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("tool-scheduler");
    expect(SOURCE).not.toContain("execute");
  });
});
