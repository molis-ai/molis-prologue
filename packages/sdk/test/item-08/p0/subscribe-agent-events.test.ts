import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { subscribeProjectedAgentEventsV1 } from "../../../src/agent/core/application/project-agent-event.js";
import { AGENT_RUN_STORE_CODEC } from "../../../src/agent/core/application/start-agent.js";
import { createAgentRunV1 } from "../../../src/agent/core/domain/run.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status: "ok" | "error";
  subscribeCalls?: number;
  streamId?: string;
  bufferLimit?: number;
  eventKind?: string;
  code?: string;
}>;

type CaseInput = Readonly<{
  variant: string;
  runId: string;
  limit: number;
  bufferSize: number;
  eventKind: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/subscribe-agent-events.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/application/project-agent-event.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "subscribe-ok",
  "unknown-kind",
  "extra-origin",
  "extra-after-cursor",
  "missing-run",
  "window-zero",
  "extra-host",
] as const;

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation.example", revision: 1 });
const RECEIPT_REF = Object.freeze({
  kind: "agent-resolution-receipt" as const,
  id: "receipt.example",
  revision: 1,
});
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

function wrapStore(store: ReturnType<typeof createAtomicStoreKernel>) {
  return {
    list: store.list.bind(store),
    get: store.get.bind(store),
    commit: store.commit.bind(store),
  };
}

async function plantRun(
  store: ReturnType<typeof createAtomicStoreKernel>,
  record: Record<string, unknown>,
): Promise<void> {
  const value = { schemaVersion: 1 as const, run: record as never };
  const commitInput = {
    owner: OWNER,
    kind: "agent-run",
    id: (record.ref as { id: string }).id,
    expectedRevision: 0,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  };
  await store.commit({
    ...commitInput,
    idempotencyKey: `plant-${(record.ref as { id: string }).id}`,
    inputFingerprint: computeAtomicCommitFingerprint(commitInput),
  });
}

function canonicalEvent(kind: string): Record<string, unknown> {
  if (kind === "run-state") {
    return {
      kind: "run-state",
      safePayload: { state: "running" },
    };
  }
  return {
    kind,
    safePayload: { commandKind: "prepare" },
  };
}

function makeSubscribe(events: readonly Record<string, unknown>[], calls: unknown[]) {
  return {
    subscribe(raw: unknown) {
      calls.push(raw);
      return {
        async *[Symbol.asyncIterator]() {
          for (const event of events) yield event;
        },
      };
    },
  };
}

describe("FX-ITEM-08-028 projected Agent event subscribe", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    if (row.input.variant !== "missing-run") {
      const created = createAgentRunV1({
        runId: row.input.runId,
        sessionRef: SESSION_REF,
        operationRef: OPERATION_REF,
        resolutionReceiptRef: RECEIPT_REF,
        mode: "build",
        nowMs: 1,
        resolutionCommitted: true,
        turnId: "turn-1",
      });
      if (created.status !== "ok") throw new Error("expected prepared run");
      await plantRun(kernel, created.value as unknown as Record<string, unknown>);
    }
    const calls: unknown[] = [];
    const subscribe = makeSubscribe([canonicalEvent(row.input.eventKind)], calls);
    const raw: Record<string, unknown> = {
      store: wrapStore(kernel),
      owner: OWNER,
      subscribe,
      runRef: { kind: "agent-run", id: row.input.runId, revision: 1 },
      limit: row.input.limit,
      bufferSize: row.input.bufferSize,
    };
    if (row.input.variant === "origin") raw.origin = true;
    if (row.input.variant === "afterCursor") raw.afterCursor = "cur.1";
    if (row.input.variant === "host") raw.host = true;
    const result = await subscribeProjectedAgentEventsV1(raw);
    expect(result.status).toBe(row.expected.status);
    expect(calls.length).toBe(row.expected.subscribeCalls ?? 0);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SUBSCRIBE_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    const subscribed = calls[0] as Record<string, unknown>;
    expect(Object.keys(subscribed)).toEqual(["streamRef", "bufferLimit"]);
    expect(subscribed.streamRef).toEqual({
      kind: "event-stream",
      id: row.expected.streamId,
      revision: 1,
    });
    expect(subscribed.bufferLimit).toBe(row.expected.bufferLimit);
    expect(Object.prototype.hasOwnProperty.call(subscribed, "after")).toBe(false);
    const events: unknown[] = [];
    for await (const event of result.value) events.push(event);
    expect(events).toHaveLength(1);
    expect((events[0] as { kind: string }).kind).toBe(row.expected.eventKind);
    expect(Object.prototype.hasOwnProperty.call(events[0], "sequence")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(events[0], "cursor")).toBe(false);
  });

  it("source extracts window and projector and does not invent I/O", () => {
    expect(SOURCE).toContain("validateAgentSubscribeWindowV1");
    expect(SOURCE).toContain("projectAgentEventV1");
    expect(SOURCE).toContain("decodeAgentRunRecordV1");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("createCanonicalEventSubscriber");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("007-C");
    expect(SOURCE).not.toContain("FX-ITEM-08-002");
    expect(SOURCE).not.toContain("SUBSCRIBE_INPUT_INVALID");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(
      existsSync(
        new URL(
          "../../../../../docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007-C.md",
          import.meta.url,
        ),
      ),
    ).toBe(false);
  });
});
