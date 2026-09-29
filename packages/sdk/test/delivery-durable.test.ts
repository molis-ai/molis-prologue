import { describe, expect, it } from "vitest";
import { createDeliveryBox } from "../src/delivery/core/index.js";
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
    // An agent message still may not carry a path, and too long a body for agents is refused.
    expect(() => box.send({ from: b, to: a, kind: "notice", body: "看 /Users/me/x", idempotencyKey: "agent-3" }, 1011)).toThrow(/absolute paths/);
    expect(() => box.send({ from: b, to: a, kind: "request", body: "长".repeat(60), idempotencyKey: "deleg-2", attachments: new Array(31).fill({ kind: "artifact", id: "x" }), audience: "people" }, 1012)).toThrow(/at most 30 attachments/);
    await box.flush();
    const again = createDeliveryBox({ newId: () => `e${String(++n)}`, canReceive: () => true, store });
    await again.hydrate();
    expect(again.get(asked.ref).history).toEqual(history);
    expect(again.get(asked.ref).attachments).toEqual([{ kind: "artifact", id: "coding-report:s1:r1", version: 2, title: "上一轮报告" }]);
  });

  it("写盘失败在 flush 时说出来", async () => {
    const box = createDeliveryBox({ newId: () => "x", canReceive: () => true, store: {
      put: async () => { throw new Error("disk full"); }, list: async () => [] } as never });
    box.send({ from: mintRef("session", "a"), to: mintRef("session", "b"), kind: "notice", body: "hi", idempotencyKey: "k" }, 1);
    await expect(box.flush()).rejects.toThrow(/disk full/);
    await expect(box.flush()).resolves.toBeUndefined();
  });
});
