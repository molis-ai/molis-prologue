import { expect, it } from "vitest";
import { createPrologueError, type AuditSink, type MemoryPhaseEntry } from "../src/index.js";
import { createMemoryPhaseRecorder } from "../src/observability/core/index.js";

const identity = { sessionRef: { kind: "session", id: "session-one", revision: 1 }, openingReceiptId: "opening-one" } as const;

it("the observation owner rebuilds and freezes only the declared safe fields", () => {
  const observed: MemoryPhaseEntry[] = [];
  const record = createMemoryPhaseRecorder({ record() {}, memoryPhase(entry) { observed.push(entry); return undefined; } });
  record({ ...identity, phase: "taskRecall", receiptId: "task-one", boundary: "end", settlement: "resolved", outcome: "failed" }, "STORAGE_CONFLICT");
  const withPrivateFields = { ...identity, phase: "openingMemoryPreparation", boundary: "begin", text: "private body", seq: 99 } as const;
  record(withPrivateFields);
  expect(observed[0]).toEqual({ ...identity, phase: "taskRecall", receiptId: "task-one", boundary: "end", settlement: "resolved", outcome: "failed", errorCode: "STORAGE_CONFLICT" });
  expect(observed[1]).toEqual({ ...identity, phase: "openingMemoryPreparation", boundary: "begin" });
  expect(observed.every((entry) => Object.isFrozen(entry) && Object.isFrozen(entry.sessionRef))).toBe(true);
  expect(observed[0]!.sessionRef).not.toBe(identity.sessionRef);
});

it("unsafe identities are dropped rather than redacted into another pairing key", () => {
  const observed: MemoryPhaseEntry[] = [];
  const record = createMemoryPhaseRecorder({ record() {}, memoryPhase(entry) { observed.push(entry); return undefined; } });
  record({ ...identity, sessionRef: { ...identity.sessionRef, id: "sk-abcdefghijklmnop" }, phase: "openingMemoryPreparation", boundary: "begin" });
  record({ ...identity, openingReceiptId: "/Users/person/private", phase: "openingMemoryPreparation", boundary: "begin" });
  record({ ...identity, phase: "taskRecall", receiptId: "Bearer abcdefghijklmnop", boundary: "begin" });
  expect(observed).toEqual([]);
});

it("only known stable codes leave the owner, and a foreign error getter cannot throw into execution", () => {
  const observed: MemoryPhaseEntry[] = [];
  const record = createMemoryPhaseRecorder({ record() {}, memoryPhase(entry) { observed.push(entry); return undefined; } });
  const entry = { ...identity, phase: "openingMemoryPreparation", boundary: "end", settlement: "rejected" } as const;
  record(entry, createPrologueError("CANCELLED", "not part of the observation"));
  record(entry, new Error("sk-abcdefghijklmnop /Users/person/private"));
  expect(() => record(entry, { get name() { throw new Error("foreign getter"); } })).not.toThrow();
  expect(observed).toEqual([{ ...entry, errorCode: "CANCELLED" }, entry]);
});

// AuditSink remains usable without the optional method, and typed async observers are rejected.
const oldSink: AuditSink = { record() {} };
const asyncSink: AuditSink = { record() {},
  // @ts-expect-error A Promise is not the required synchronous undefined result.
  memoryPhase: async () => undefined,
};
void oldSink; void asyncSink;
