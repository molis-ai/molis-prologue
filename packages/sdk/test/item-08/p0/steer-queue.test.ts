import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MAX_STEER_BYTES,
  MAX_STEER_QUEUE,
  transitionSteerQueueV1,
} from "../../../src/agent/core/domain/steer.js";

type Expected = Readonly<{
  status: "ok" | "error";
  ordinal?: number;
  receiptState?: string;
  itemCount?: number;
  replay?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "steer-queue";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/steer-queue.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/steer.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "enqueue-ok",
  "replay-same",
  "conflict-fingerprint",
  "size-too-large",
  "queue-full",
  "run-not-running",
  "forbidden-message",
]);

const FP = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("WO-ITEM-08-009-A transitionSteerQueueV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(MAX_STEER_BYTES).toBe(65_536);
    expect(MAX_STEER_QUEUE).toBe(8);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("steer-queue");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionSteerQueueV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.receipt.ordinal).toBe(row.expected.ordinal);
    expect(result.value.receipt.state).toBe(row.expected.receiptState);
    expect(result.value.queue.items).toHaveLength(row.expected.itemCount ?? 0);
    expect("message" in result.value.receipt).toBe(false);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["queue", "receipt"]);
    expect(Object.isFrozen(result.value.queue)).toBe(true);
    if (row.expected.replay) {
      const before = row.input.queue as { items: readonly unknown[] };
      expect(result.value.queue.items).toHaveLength(before.items.length);
    }
  });

  it("consume pops the lowest ordinal", () => {
    const result = transitionSteerQueueV1({
      queue: {
        schemaVersion: 1,
        items: [
          { ordinal: 1, idempotencyKey: "steer.a", size: 1, fingerprint: FP },
          { ordinal: 2, idempotencyKey: "steer.b", size: 2, fingerprint: FP },
        ],
      },
      command: { kind: "consume" },
      facts: { runState: "running", turnState: "receiving" },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.receipt).toEqual({ ordinal: 1, state: "consumed" });
    expect(result.value.queue.items).toHaveLength(1);
    expect(result.value.queue.items[0]?.ordinal).toBe(2);
  });

  it("consume on empty queue and inactive turn fail closed", () => {
    expect(transitionSteerQueueV1({
      queue: { schemaVersion: 1, items: [] },
      command: { kind: "consume" },
      facts: { runState: "running", turnState: "receiving" },
    })).toEqual({ status: "error", code: "STEER_QUEUE_EMPTY" });
    expect(transitionSteerQueueV1({
      queue: { schemaVersion: 1, items: [] },
      command: { kind: "enqueue", idempotencyKey: "steer.a", size: 1, fingerprint: FP },
      facts: { runState: "running", turnState: "prepared" },
    })).toEqual({ status: "error", code: "TURN_NOT_ACTIVE" });
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("transitionSteerQueueV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("steer-agent");
    expect(SOURCE).not.toContain("lifecycle.ts");
    expect(SOURCE).not.toContain("controlAgentRunV1");
  });
});
