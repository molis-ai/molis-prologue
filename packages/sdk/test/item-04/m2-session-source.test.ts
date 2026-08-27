import { describe, expect, it, vi } from "vitest";
import { createM2SessionSourceV1 } from "../../src/session/adapters/m2-session-source.js";
import type { ResultResourceReadStream } from "../../src/session/core/index.js";

const D = `sha256:${"a".repeat(64)}` as const;
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-m2", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation-m2", revision: 2 });
const RESOURCE_REF = Object.freeze({ kind: "result-resource" as const, id: "resource-m2", revision: 3 });

function stream(): ResultResourceReadStream {
  const value: ResultResourceReadStream = {
    async next() { return { done: true, value: undefined }; },
    async return() { return { done: true, value: undefined }; },
    [Symbol.asyncIterator]() { return value; },
  };
  return value;
}

function fixture() {
  const outputs = {
    session: Object.freeze({ ref: SESSION_REF, marker: "session" }),
    operation: Object.freeze({ ref: OPERATION_REF, marker: "operation" }),
    receipt: Object.freeze({ disposition: "applied", committedOperationRef: OPERATION_REF }),
    page: Object.freeze({ events: Object.freeze([]), end: true }),
    resource: Object.freeze({ ref: RESOURCE_REF, state: "published", marker: "resource" }),
    recovery: Object.freeze({ status: "idle", items: Object.freeze([]) }),
  };
  const calls = {
    create: vi.fn(async (_input: unknown) => outputs.session),
    getSession: vi.fn(async (_input: unknown) => outputs.session),
    prepare: vi.fn(async (_input: unknown) => outputs.receipt),
    prepareAttempt: vi.fn(async (_input: unknown) => outputs.receipt),
    getOperation: vi.fn(async (_input: unknown) => outputs.operation),
    readEvents: vi.fn(async (_input: unknown) => outputs.page),
    getResource: vi.fn(async (_input: unknown) => outputs.resource),
    readResource: vi.fn((_input: unknown) => stream()),
    inspectRecovery: vi.fn(async (_input: unknown) => outputs.recovery),
  };
  const source = createM2SessionSourceV1({
    sessions: { create: calls.create, get: calls.getSession },
    operations: { prepare: calls.prepare, prepareAttempt: calls.prepareAttempt, get: calls.getOperation },
    events: { read: calls.readEvents },
    resultResources: { get: calls.getResource, read: calls.readResource },
    recovery: { inspect: calls.inspectRecovery },
  } as never);
  return { calls, outputs, source };
}

describe("M2 Session module source", () => {
  it("delegates the exact eight-method surface with closed frozen copies", async () => {
    const { calls, source } = fixture();
    const created = await source.createSession({ sessionId: "session-m2", persistence: "ephemeral", idempotencyKey: "create-1" });
    const resumed = await source.resumeSession(SESSION_REF);
    const operation = await source.createOperation({
      kind: "model_call",
      sessionRef: SESSION_REF,
      operationId: "operation-m2",
      inputFingerprint: D,
      idempotencyKey: "operation-1",
    });
    const attempt = await source.prepareAttempt({ operationRef: OPERATION_REF, attemptId: "attempt-m2", idempotencyKey: "attempt-1" });
    const inspected = await source.inspectOperation(OPERATION_REF);
    const events = await source.readEvents({ streamRef: { kind: "event-stream", id: "stream-m2", revision: 1 }, limit: 20 });
    const recovery = await source.inspectRecovery({ scope: { kind: "runtime" }, itemLimit: 20 });

    expect(Object.isFrozen(created)).toBe(true);
    expect(created).not.toHaveProperty("disposition");
    expect([operation, attempt]).toEqual([
      expect.objectContaining({ disposition: "applied" }),
      expect.objectContaining({ disposition: "applied" }),
    ]);
    expect([resumed, inspected, events, recovery]).toHaveLength(4);
    for (const call of [calls.create, calls.getSession, calls.prepare, calls.prepareAttempt,
      calls.getOperation, calls.readEvents, calls.inspectRecovery]) {
      expect(call).toHaveBeenCalledOnce();
      expect(Object.isFrozen(call.mock.calls[0]![0])).toBe(true);
    }
  });

  it("binds the resource read capability to the exact snapshot ref", async () => {
    const { calls, source } = fixture();
    const handle = await source.inspectResultResource(RESOURCE_REF);
    const signal = new AbortController().signal;
    const read = handle.read({ range: { offset: 4, length: 8 }, signal });

    expect(Object.isFrozen(handle)).toBe(true);
    expect(Object.isFrozen(handle.snapshot)).toBe(true);
    expect(read).toBeDefined();
    expect(calls.getResource).toHaveBeenCalledWith(RESOURCE_REF);
    expect(calls.readResource).toHaveBeenCalledWith({ ref: RESOURCE_REF, range: { offset: 4, length: 8 }, signal });
    expect(Object.isFrozen(calls.readResource.mock.calls[0]![0])).toBe(true);
  });

  it("rejects hostile factory input and preserves canonical owner input errors", async () => {
    expect(() => createM2SessionSourceV1({ extra: true } as never)).toThrowError(
      expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }),
    );
    const { calls, source } = fixture();
    calls.getSession.mockRejectedValueOnce(Object.freeze({ code: "SESSION_INVALID" }));
    calls.getOperation.mockRejectedValueOnce(Object.freeze({ code: "OPERATION_INVALID" }));
    await expect(source.resumeSession({ ...SESSION_REF, kind: "operation" } as never)).rejects.toMatchObject({ code: "SESSION_INVALID" });
    await expect(source.inspectOperation({ ...OPERATION_REF, extra: true } as never)).rejects.toMatchObject({ code: "OPERATION_INVALID" });
    expect(calls.getSession).toHaveBeenCalledOnce();
    expect(calls.getOperation).toHaveBeenCalledOnce();
    expect(Object.isFrozen(calls.getSession.mock.calls[0]![0])).toBe(true);
    expect(Object.isFrozen(calls.getOperation.mock.calls[0]![0])).toBe(true);
  });
});
