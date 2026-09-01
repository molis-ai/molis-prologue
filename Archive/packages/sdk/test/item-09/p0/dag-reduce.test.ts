import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { reduceBoardDagV1 } from "../../../src/taskboard/core/domain/dag-reduce.js";

type ExpectedNode = Readonly<{
  id: string;
  state: string;
  optional: boolean;
  reason?: string;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  failurePolicy?: string;
  boardState?: string;
  nodes?: readonly ExpectedNode[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "reduce";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/dag-reduce.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/dag-reduce.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "linear-ready",
  "cycle",
  "self-edge",
  "dangling",
  "duplicate-id",
  "fail-dependents",
  "block-dependents",
  "cancel-dependents",
  "unknown-policy",
  "extra-key",
]);

describe("WO-ITEM-09-001-D reduceBoardDagV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("reduce");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = reduceBoardDagV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        failurePolicy: row.expected.failurePolicy,
        boardState: row.expected.boardState,
        nodes: row.expected.nodes,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["failurePolicy", "boardState", "nodes"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.nodes)).toBe(true);
    for (const node of result.value.nodes) {
      expect(Object.isFrozen(node)).toBe(true);
      if (node.reason === undefined) {
        expect(Object.keys(node)).toEqual(["id", "state", "optional"]);
      } else {
        expect(Object.keys(node)).toEqual(["id", "state", "optional", "reason"]);
      }
    }
  });

  it("rejects root and node id accessors", () => {
    const root = {
      nodes: [{ id: "A", state: "created", optional: false }],
      dependencies: [],
    };
    Object.defineProperty(root, "failurePolicy", {
      configurable: true,
      enumerable: true,
      get: () => "fail-dependents",
    });
    expect(reduceBoardDagV1(root)).toEqual({
      status: "error",
      code: "DEPENDENCY_INVALID",
    });

    const node = {
      state: "created",
      optional: false,
    };
    Object.defineProperty(node, "id", {
      configurable: true,
      enumerable: true,
      get: () => "A",
    });
    expect(
      reduceBoardDagV1({
        failurePolicy: "fail-dependents",
        nodes: [node],
        dependencies: [],
      }),
    ).toEqual({ status: "error", code: "DEPENDENCY_INVALID" });
  });

  it("keeps cancel-dependents in-progress nodes running", () => {
    const result = reduceBoardDagV1({
      failurePolicy: "cancel-dependents",
      nodes: [
        { id: "A", state: "failed", optional: false },
        { id: "B", state: "running", optional: false },
      ],
      dependencies: [{ from: "A", to: "B" }],
    });
    expect(result).toEqual({
      status: "ok",
      value: {
        failurePolicy: "cancel-dependents",
        boardState: "running",
        nodes: [
          { id: "A", state: "failed", optional: false },
          { id: "B", state: "running", optional: false },
        ],
      },
    });
    if (result.status !== "ok") return;
    const running = result.value.nodes[1];
    expect(running?.state).toBe("running");
    expect(Object.keys(running ?? {})).toEqual(["id", "state", "optional"]);
  });

  it("distinct edges do not collide on NUL-joined keys", () => {
    const result = reduceBoardDagV1({
      failurePolicy: "fail-dependents",
      nodes: [
        { id: "A", state: "succeeded", optional: false },
        { id: "B\0C", state: "created", optional: false },
        { id: "A\0B", state: "created", optional: false },
        { id: "C", state: "created", optional: false },
      ],
      dependencies: [
        { from: "A", to: "B\0C" },
        { from: "A\0B", to: "C" },
      ],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.nodes.map((node) => node.state)).toEqual([
      "succeeded",
      "ready",
      "ready",
      "waiting-dependencies",
    ]);
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("reduceBoardDagV1");
    expect(SOURCE).toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).not.toContain("cancel-port");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain('from "../../../session');
    expect(SOURCE).not.toContain('from "../../../host');
    expect(SOURCE).not.toContain("NODE_TRANSITION_INVALID");
  });
});
