import { describe, expect, it } from "vitest";
import { createDeliveryBox, DEFAULT_DELIVERY_LIMITS, type EnvelopeRowStore, type StoredEnvelope } from "../src/delivery/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";

describe("信封落盘（跨会话请求与等待）", () => {
  it("请求带「等答复」、答复指回请求；每次变化都告诉订阅者；落盘后重开读得回；同时开着的信才算扇出", async () => {
    const rows = new Map<string, unknown>();
    const store = {
      put: async (row: { id: string; value: unknown }) => { rows.set(row.id, row.value); },
      list: async () => [...rows.values()].map((value) => ({ value })),
    } as never;
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    let n = 0;
    const box = createDeliveryBox({ newId: () => `e${String(++n)}`, canReceive: () => true, store, limits: {
      maxBodyChars: 4000, maxHops: 4, maxFanOut: 2, defaultTtlMs: 60_000, notify: "off" } });
    const seen: string[] = [];
    box.subscribe((event) => seen.push(`${event.type}:${event.envelope.ref.id}:${event.envelope.state}`));
    const request = box.send({ from: b, to: a, kind: "request", body: "请先把接口改好", idempotencyKey: "r1", awaitReply: true }, 1000);
    expect(request.awaitReply).toBe(true);
    expect(request.sentAtMs).toBe(1000);
    box.markDelivered(request.ref, 1001);
    const reply = box.send({ from: a, to: b, kind: "reply", body: "改好了", idempotencyKey: "p1", inReplyTo: request.ref }, 1002);
    expect(reply.inReplyTo?.id).toBe(request.ref.id);
    expect(() => box.send({ from: a, to: b, kind: "reply", body: "x", idempotencyKey: "p2", inReplyTo: mintRef("envelope", "nope") }, 1003))
      .toThrow(/does not exist/);
    box.respond(request.ref, true, 1004);
    box.complete(request.ref, 1005);
    expect(seen).toEqual(["sent:e1:queued", "state:e1:delivered", "sent:e2:queued", "state:e1:accepted", "state:e1:completed"]);
    expect(box.list({ from: b }).map((one) => one.ref.id)).toEqual(["e1"]);
    expect(box.list({ to: b }).map((one) => one.ref.id)).toEqual(["e2"]);
    // Only envelopes still open count against the fan-out: b's finished request frees its place.
    box.send({ from: b, to: a, kind: "notice", body: "一", idempotencyKey: "n1" }, 1006);
    box.send({ from: b, to: a, kind: "notice", body: "二", idempotencyKey: "n2" }, 1007);
    expect(() => box.send({ from: b, to: a, kind: "notice", body: "三", idempotencyKey: "n3" }, 1008)).toThrow(/2 envelopes open/);
    await box.flush();

    // A new process reads back every envelope, state and link as it was.
    const again = createDeliveryBox({ newId: () => `f${String(++n)}`, canReceive: () => true, store });
    await again.hydrate();
    const back = again.get(request.ref);
    expect(back.state).toBe("completed");
    expect(back.awaitReply).toBe(true);
    expect(again.get(reply.ref).inReplyTo?.id).toBe(request.ref.id);
    expect(again.list().map((one) => one.body)).toEqual(["请先把接口改好", "改好了", "一", "二"]);
    // The same key after a restart is still the same envelope.
    expect(again.send({ from: b, to: a, kind: "notice", body: "一", idempotencyKey: "n1" }, 2000).ref.id).toBe("e3");
  });

  it("给人看的信：带 App 的引用、每一步有记录和理由、不占代理的扇出、落盘后照样读得回", async () => {
    const rows = new Map<string, unknown>();
    const store = { put: async (row: { id: string; value: unknown }) => { rows.set(row.id, row.value); }, list: async () => [...rows.values()].map((value) => ({ value })) } as never;
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    let n = 0;
    const box = createDeliveryBox({ newId: () => `d${String(++n)}`, canReceive: () => true, store, limits: {
      maxBodyChars: 50, maxHops: 4, maxFanOut: 1, defaultTtlMs: 60_000, notify: "off" } });
    // A delegated task: longer than an agent message may be, with a path the person wrote, and the materials it hands over.
    const task = "把 /Users/me/project/src/a.ts 里的函数拆开，" + "细节".repeat(40);
    const asked = box.send({ from: a, to: b, kind: "request", body: task, idempotencyKey: "deleg-1", audience: "people", by: "user-1", ttlMs: 10 ** 9,
      attachments: [{ kind: "artifact", id: "coding-report:s1:r1", version: 2, title: "上一轮报告" }] }, 1000);
    expect([asked.audience, asked.attachments[0]?.id, asked.history.map((one) => [one.event, one.state, one.by])]).toEqual(["people", "coding-report:s1:r1", [["sent", "queued", "user-1"]]]);
    // It does not use up a's fan-out for agent messages.
    box.send({ from: a, to: b, kind: "notice", body: "代理之间的一条", idempotencyKey: "agent-1" }, 1001);
    expect(() => box.send({ from: a, to: b, kind: "notice", body: "第二条", idempotencyKey: "agent-2" }, 1002)).toThrow(/fan-out/);
    // Each step is on its history, with who and why; a note that changes nothing is kept too.
    box.markDelivered(asked.ref, 1003, { event: "delivered", by: "user-1" });
    box.respond(asked.ref, true, 1004, { by: "user-2", note: "接了" });
    box.record(asked.ref, { event: "started", by: "user-2" }, 1005);
    const delivery = box.send({ from: b, to: a, kind: "reply", body: "拆好了", idempotencyKey: "delivery-1", inReplyTo: asked.ref, audience: "people", by: "user-2",
      attachments: [{ kind: "artifact", id: "coding-changeset:s2:r1", version: 1 }] }, 1006);
    box.markDelivered(delivery.ref, 1007);
    box.respond(delivery.ref, false, 1008, { by: "user-1", note: "测试没过，退回", event: "delivery-rejected" });
    box.complete(asked.ref, 1009, { by: "user-1", event: "delivery-accepted", attachments: [{ kind: "artifact", id: "coding-changeset:s2:r2", version: 1 }] });
    box.record(asked.ref, { event: "delivery-sent", by: "user-2", note: "又交了一次" }, 1010);
    const history = box.get(asked.ref).history;
    expect(history.map((one) => [one.event, one.state, one.by ?? "", one.note ?? "", one.late ?? false])).toEqual([
      ["sent", "queued", "user-1", "", false], ["delivered", "delivered", "user-1", "", false], ["accepted", "accepted", "user-2", "接了", false],
      ["started", "accepted", "user-2", "", false], ["delivery-accepted", "completed", "user-1", "", false], ["delivery-sent", "completed", "user-2", "又交了一次", true]]);
    expect(box.get(delivery.ref).history.at(-1)).toMatchObject({ event: "delivery-rejected", state: "rejected", note: "测试没过，退回" });
    // Too many attachments are refused.
    expect(() => box.send({ from: b, to: a, kind: "request", body: "长".repeat(60), idempotencyKey: "deleg-2", attachments: new Array(31).fill({ kind: "artifact", id: "x" }), audience: "people" }, 1012)).toThrow(/at most 30 attachments/);
    await box.flush();
    const again = createDeliveryBox({ newId: () => `e${String(++n)}`, canReceive: () => true, store });
    await again.hydrate();
    expect(again.get(asked.ref).history).toEqual(history);
    expect(again.get(asked.ref).attachments).toEqual([{ kind: "artifact", id: "coding-report:s1:r1", version: 2, title: "上一轮报告" }]);
  });

  it("SAI-07: exact display summaries are bounded immutable envelope facts and participate in durable idempotency", async () => {
    const rows = new Map<string, StoredEnvelope>();
    const store: EnvelopeRowStore = { put: async row => { rows.set(row.id, structuredClone(row.value)); }, list: async () => [...rows.values()].map(value => ({ value })) };
    let next = 0;
    const open = () => createDeliveryBox({ newId: () => `summary-${++next}`, canReceive: () => true, store,
      limits: { maxBodyChars: 40, maxHops: 4, maxFanOut: 10, defaultTtlMs: 60_000, notify: "off" } });
    const box = open(), attachment = { kind: "subagent-result", id: "run-one", version: 1, summary: "Original summary" };
    const input = { from: mintRef("session", "child"), to: mintRef("session", "parent"), body: "Original model protocol", idempotencyKey: "same-result", attachments: [attachment] };
    const accepted = box.receiveInjection(input, 1); attachment.summary = "Mutated caller";
    expect(box.get(accepted.ref).attachments[0]?.summary).toBe("Original summary");
    expect(Reflect.set(accepted.attachments[0]!, "summary", "Mutated view")).toBe(false);
    const original = { ...input, attachments: [{ ...attachment, summary: "Original summary" }] };
    expect(box.receiveInjection(original, 2).ref).toEqual(accepted.ref);
    for (const changed of [{ ...original.attachments[0]!, summary: "Another summary" }, { ...original.attachments[0]!, id: "another-run" }])
      expect(() => box.receiveInjection({ ...original, attachments: [changed] }, 3)).toThrowError(expect.objectContaining({ code: "DELIVERY_CONFLICT" }));
    expect(() => box.receiveInjection({ ...input, idempotencyKey: "too-long", attachments: [{ ...attachment, summary: "x".repeat(41) }] }, 4)).toThrow(/body limit/);
    expect(box.list()).toHaveLength(1);
    expect(() => box.receiveInjection({ ...input, idempotencyKey: "sum", attachments: [1, 2].map(n => ({ kind: "result", id: String(n), summary: "x".repeat(25) })) }, 5)).toThrow(/body limit/);
    await box.flush();
    // Old producers could supply the same fields in another order; JSON object order is not content.
    const stored = rows.get(accepted.ref.id)!;
    rows.set(accepted.ref.id, { ...stored, input: { ...stored.input,
      attachments: [{ summary: "Original summary", version: 1, id: "run-one", kind: "subagent-result" }] } });
    const again = open(); await again.hydrate();
    expect(again.get(accepted.ref).body).toBe("Original model protocol");
    expect(again.get(accepted.ref).attachments).toEqual(original.attachments);
    expect(Reflect.set(again.get(accepted.ref).attachments[0]!, "summary", "Mutated restored view")).toBe(false);
    expect(again.receiveInjection(original, 6).ref).toEqual(accepted.ref);
    expect(() => again.receiveInjection(input, 7)).toThrowError(expect.objectContaining({ code: "DELIVERY_CONFLICT" }));
  });

  it("agent-to-agent paths and identifier words deliver as written; a real credential is redacted wherever it rides, durable rows included", async () => {
    const rows = new Map<string, StoredEnvelope>();
    const store: EnvelopeRowStore = { put: async row => { rows.set(row.id, structuredClone(row.value)); }, list: async () => [...rows.values()].map(value => ({ value })) };
    const box = createDeliveryBox({ newId: () => "plain-1", canReceive: () => true, store });
    const secret = `ghp_${"Z9y8".repeat(6)}`;
    const body = "Fixed <repo>/src/foo.ts and /api/v1/users; api_endpoint and token_budget unchanged";
    const sent = box.send({ from: mintRef("session", "a"), to: mintRef("session", "b"), kind: "notice", body, idempotencyKey: "plain",
      attachments: [{ kind: "result", id: "run", title: `run ${secret}`, summary: `see /Users/me/x with ${secret}` }] }, 1);
    expect(sent.body).toBe(body);
    expect(sent.attachments[0]).toMatchObject({ title: "run [redacted]", summary: "see /Users/me/x with [redacted]" });
    box.markDelivered(sent.ref, 2, { by: "agent-b", note: `used ${secret} on src/app/main.ts` });
    expect(box.get(sent.ref).history.at(-1)?.note).toBe("used [redacted] on src/app/main.ts");
    await box.flush();
    expect(JSON.stringify([...rows.values()])).not.toContain(secret);
  });

  it("a secret in the sender label is redacted in the stored row; idempotency still tells two secrets apart", async () => {
    const rows = new Map<string, StoredEnvelope>();
    const store: EnvelopeRowStore = { put: async row => { rows.set(row.id, structuredClone(row.value)); }, list: async () => [...rows.values()].map(value => ({ value })) };
    let n = 0;
    const box = createDeliveryBox({ newId: () => `e${String(++n)}`, canReceive: () => true, store });
    const first = `ghp_${"Z9y8".repeat(6)}`, second = `ghp_${"Q1w2".repeat(6)}`;
    const send = (on: typeof box, secret: string, at: number) => on.send({ from: mintRef("session", "a"), to: mintRef("session", "b"), kind: "notice",
      body: `rotate ${secret}`, by: `ops ${secret}`, idempotencyKey: "same-key" }, at);
    const sent = send(box, first, 1);
    expect(sent.body).toBe("rotate [redacted]");
    // Same key, same raw content: the same envelope back.
    expect(send(box, first, 2).ref).toEqual(sent.ref);
    // Same key, a different secret: redacted bodies look alike, but this is different content.
    expect(() => send(box, second, 3)).toThrowError(expect.objectContaining({ code: "DELIVERY_CONFLICT" }));
    await box.flush();
    const stored = JSON.stringify([...rows.values()]);
    expect(stored).not.toContain(first);
    expect(stored).not.toContain(second);
    expect(rows.get(sent.ref.id)?.input.by).toBe("ops [redacted]");
    expect(rows.get(sent.ref.id)?.history?.[0]?.by).toBe("ops [redacted]");
    // After a restart the kept fingerprint still decides.
    const again = createDeliveryBox({ newId: () => `r${String(++n)}`, canReceive: () => true, store });
    await again.hydrate();
    expect(send(again, first, 4).ref).toEqual(sent.ref);
    expect(() => send(again, second, 5)).toThrowError(expect.objectContaining({ code: "DELIVERY_CONFLICT" }));
  });

  it("SAI-07: rejected receipt summaries leave state, history and durable rows unchanged", async () => {
    const rows = new Map<string, StoredEnvelope>();
    const store: EnvelopeRowStore = { put: async row => { rows.set(row.id, structuredClone(row.value)); }, list: async () => [...rows.values()].map(value => ({ value })) };
    let next = 0;
    const box = createDeliveryBox({ newId: () => `atomic-${++next}`, canReceive: () => true, store });
    for (const action of ["deliver", "accept", "reject", "complete", "cancel", "record"] as const) {
      const sent = box.send({ from: mintRef("session", "a"), to: mintRef("session", "b"), kind: "notice", body: "hello", idempotencyKey: action }, 1);
      if (["accept", "reject", "complete"].includes(action)) box.markDelivered(sent.ref, 2);
      if (action === "complete") box.respond(sent.ref, true, 3);
      await box.flush();
      const before = box.get(sent.ref), row = structuredClone(rows.get(sent.ref.id));
      const detail = { event: "invalid", attachments: [{ kind: "result", id: "run", summary: "x".repeat(DEFAULT_DELIVERY_LIMITS.maxBodyChars + 1) }] };
      expect(() => {
        if (action === "deliver") box.markDelivered(sent.ref, 4, detail);
        else if (action === "accept" || action === "reject") box.respond(sent.ref, action === "accept", 4, detail);
        else if (action === "complete") box.complete(sent.ref, 4, detail);
        else if (action === "cancel") box.cancel(sent.ref, detail, 4);
        else box.record(sent.ref, detail, 4);
      }).toThrowError(expect.objectContaining({ code: "DELIVERY_LIMIT_EXCEEDED" }));
      await box.flush(); expect(box.get(sent.ref)).toEqual(before); expect(rows.get(sent.ref.id)).toEqual(row);
    }
    const long = box.receiveInjection({ from: mintRef("session", "a"), to: mintRef("session", "b"), body: "old", idempotencyKey: "old-long",
      attachments: [{ kind: "result", id: "old", summary: "x".repeat(100) }] }, 5);
    await box.flush();
    const again = createDeliveryBox({ newId: () => `later-${++next}`, canReceive: () => true, store,
      limits: { maxBodyChars: 40, maxHops: 4, maxFanOut: 30, defaultTtlMs: 60_000, notify: "off" } });
    await again.hydrate(); expect(again.get(long.ref).attachments[0]?.summary).toBe("x".repeat(100));
    expect(again.receiveInjection({ from: mintRef("session", "a"), to: mintRef("session", "b"), body: "old", idempotencyKey: "old-long",
      attachments: [{ kind: "result", id: "old", summary: "x".repeat(100) }] }, 6).ref).toEqual(long.ref);
    expect(() => again.receiveInjection({ from: mintRef("session", "a"), to: mintRef("session", "b"), body: "new", idempotencyKey: "new-long",
      attachments: [{ kind: "result", id: "new", summary: "x".repeat(100) }] }, 6)).toThrowError(expect.objectContaining({ code: "DELIVERY_LIMIT_EXCEEDED" }));
  });

  it("终态信封有界：超过上限先丢最早结束的那几封，内存和盘上一起丢；开着的信不丢", async () => {
    const rows = new Map<string, unknown>();
    const purged: string[] = [];
    const store: EnvelopeRowStore = {
      put: async (row) => { rows.set(row.id, row.value); },
      list: async () => [...rows.values()].map((value) => ({ value: value as StoredEnvelope })),
      purge: async (_scope, id) => { purged.push(id); rows.delete(id); },
    };
    const a = mintRef("session", "a"), b = mintRef("session", "b");
    let n = 0;
    const limits = { ...DEFAULT_DELIVERY_LIMITS, maxEndedEnvelopes: 2 };
    const box = createDeliveryBox({ newId: () => `t${String(++n)}`, canReceive: () => true, store, limits });
    const open = box.send({ from: a, to: b, kind: "request", body: "还开着", idempotencyKey: "open" }, 1);
    const ended = [1, 2, 3].map((at) => box.send({ from: a, to: b, kind: "notice", body: `第${String(at)}封`, idempotencyKey: `k${String(at)}` }, 10 + at));
    ended.forEach((one, at) => box.complete(one.ref, 20 + at));
    await box.flush();
    // 最早结束的那封走了；开着的、后结束的两封还在。
    expect(() => box.get(ended[0]!.ref)).toThrowError(expect.objectContaining({ code: "DELIVERY_NOT_FOUND" }));
    expect([box.get(open.ref).state, box.get(ended[1]!.ref).state, box.get(ended[2]!.ref).state]).toEqual(["queued", "completed", "completed"]);
    expect(purged).toEqual([ended[0]!.ref.id]);
    // 重开读回的就是剩下那几封。
    const again = createDeliveryBox({ newId: () => `u${String(++n)}`, canReceive: () => true, store, limits });
    await again.hydrate();
    expect(again.list().map((one) => one.ref.id).sort()).toEqual([open.ref.id, ended[1]!.ref.id, ended[2]!.ref.id].sort());
  });

  it("写盘失败在 flush 时说出来", async () => {
    const box = createDeliveryBox({ newId: () => "x", canReceive: () => true, store: {
      put: async () => { throw new Error("disk full"); }, list: async () => [] } as never });
    box.send({ from: mintRef("session", "a"), to: mintRef("session", "b"), kind: "notice", body: "hi", idempotencyKey: "k" }, 1);
    await expect(box.flush()).rejects.toThrow(/disk full/);
    await expect(box.flush()).resolves.toBeUndefined();
  });
});
