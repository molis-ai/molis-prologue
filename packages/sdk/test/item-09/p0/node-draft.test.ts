import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateTaskNodeDraftV1 } from "../../../src/taskboard/core/domain/node-draft.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/node-draft.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/node-draft.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-agent",
  "extra-key",
  "unknown-kind",
  "empty-key",
  "optional-number",
] as const;

describe("FX-ITEM-09-014 TaskNodeDraft Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateTaskNodeDraftV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.kind).toBe("agent");
    expect(result.value.clientNodeKey).toBe("n1");
    expect(result.value.optional).toBe(false);
    expect(result.value.inputResourceRefs).toEqual([]);
  });

  it("optional assigneeRef round-trips", () => {
    const result = validateTaskNodeDraftV1({
      clientNodeKey: "n2",
      kind: "tool",
      titleSummary: "Call a tool",
      optional: true,
      inputResourceRefs: [{ kind: "result-resource", id: "res.1", revision: 1 }],
      assigneeRef: { kind: "character", id: "c1", revision: 1 },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.kind).toBe("tool");
    expect(result.value.assigneeRef).toEqual({ kind: "character", id: "c1", revision: 1 });
    expect(result.value.inputResourceRefs).toEqual([
      { kind: "result-resource", id: "res.1", revision: 1 },
    ]);
  });

  it("inputResourceRefs extra own key is DEPENDENCY_INVALID", () => {
    const refs: unknown[] = [];
    Object.defineProperty(refs, "foo", { value: true, enumerable: true });
    const result = validateTaskNodeDraftV1({
      clientNodeKey: "n1",
      kind: "agent",
      titleSummary: "Draft the next node",
      optional: false,
      inputResourceRefs: refs,
    });
    expect(result).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("source does not persist, reduce DAG, or invent digest", () => {
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("prepareBoardCreateV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
