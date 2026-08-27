import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CHECKPOINT_FILE_SIZE_LIMIT,
  classifyCheckpointFileSupportV1,
} from "../../../src/checkpoint/core/domain/file-support.js";

type Expected = Readonly<{
  status: "ok" | "error";
  verdict?: string;
  reasonCode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "classify-file-support";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/file-support.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/file-support.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty-regular-create",
  "regular-16mib-update",
  "regular-oversize-delete",
  "directory-excluded",
  "same-root-rename",
  "cross-root-rename",
  "extra-key",
]);

describe("WO-ITEM-16-001-A classifyCheckpointFileSupportV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-007");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(CHECKPOINT_FILE_SIZE_LIMIT).toBe(16_777_216);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("classify-file-support");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyCheckpointFileSupportV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.verdict).toBe(row.expected.verdict);
    expect(result.value.reasonCode).toBe(row.expected.reasonCode);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["verdict", "reasonCode"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rename without sameRoot and create with sameRoot are invalid", () => {
    expect(classifyCheckpointFileSupportV1({
      kind: "regular",
      op: "rename",
      logicalSize: 1,
    })).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
    expect(classifyCheckpointFileSupportV1({
      kind: "regular",
      op: "create",
      logicalSize: 1,
      sameRoot: true,
    })).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyCheckpointFileSupportV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("path:");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("authorized-root");
    expect(SOURCE).not.toContain("rewind");
    expect(SOURCE).not.toContain("ITEM-13");
  });
});
