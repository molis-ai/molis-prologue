import { sessionCommands } from "../src/session/core/index.js";
import { boardOf } from "./support/boards.js";
import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { openForInspection, deliveryOwner, waitOwner } from "./support/storage-inspection.js";

const app = { appId: "inbox.example", appVersion: "1.0.0" };
async function withStore(work: (open: (options?: {
  delivery?: Partial<import("../src/delivery/core/index.js").DeliveryLimits>;
  wrap?: (host: ReturnType<typeof createNodeHost>) => void; reach?: () => boolean;
}) => Promise<Runtime>) => Promise<void>) {
  const storageRoot = mkdtempSync(join(tmpdir(), "delivery-example-")), open: Runtime[] = [];
  try {
    await work(async options => {
      const host = createNodeHost({ storageRoot });
      options?.wrap?.(host);
      const instance = await openForInspection({ app, host, preset: "local-agent", ...(options?.delivery && { config: { delivery: options.delivery } }), sessionsReach: options?.reach ?? (() => true) });
      open.push(instance);
      return instance;
    });
  } finally {
    for (const instance of open.reverse()) await instance.shutdown();
    rmSync(storageRoot, { recursive: true, force: true });
  }
}

async function letter(runtime: Runtime) {
  const from = (await runtime.sessions.create()).ref;
  const to = (await runtime.sessions.create()).ref;
  return { from: { ...from }, to: { ...to }, kind: "request" as const, body: "end\n" + "原文\n".repeat(800) + "最后", idempotencyKey: "inbox-one" };
}

describe("持久收取与发送", () => {
  it("发送快照不跟着应用输入或返回引用变化，同键改变人机受众、资源或回信要求都冲突", () => withStore(async open => {
    const runtime = await open(), entry = await letter(runtime);
    const owner = deliveryOwner(runtime);
    const retry = structuredClone(entry), sent = owner.send(entry, 1);
    entry.to.id = "changed";
    Object.assign(sent.from, { id: "wrong" });
    await owner.flush();
    expect(owner.get(sent.ref).to).toEqual(retry.to);
    expect(owner.get(sent.ref).from).toEqual(retry.from);
    for (const changes of [{ audience: "people" as const }, { awaitReply: true }, { refs: [{ kind: "resource" as const, revision: 1, id: "other" }] }]) {
      expect(() => owner.send({ ...retry, ...changes }, 1)).toThrow(expect.objectContaining({ code: "DELIVERY_CONFLICT" }));
    }
  }));

  it("发送失败前不对消费方广播已送达或寄出的消息", () => withStore(async open => {
    const runtime = await open({ wrap: host => {
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async input => {
        if (input.kind.endsWith("envelopes")) throw new Error("DB busy");
        return commit(input);
      };
    } });
    const seen: string[] = [];
    runtime.delivery.subscribe(event => seen.push(event.type));
    deliveryOwner(runtime).send(await letter(runtime), Date.now());
    await expect(runtime.delivery.flush()).rejects.toThrow("DB busy");
    expect(seen).toEqual([]);
    expect(runtime.delivery.list()).toEqual([]);
  }));

  it("rejects a malformed recipient before publishing any delivery index", () => withStore(async open => {
    let host!: ReturnType<typeof createNodeHost>;
    const runtime = await open({ wrap: h => { host = h; } }), entry = await letter(runtime);
    deliveryOwner(runtime).send(entry, Date.now());
    await runtime.delivery.flush();
    const kind = app.appId + "~envelopes";
    const row = (await host.storage.list({ kind })).records[0]!, key = { kind, id: row.id };
    const value = JSON.parse(new TextDecoder().decode(await host.storage.readSecure(key)));
    value.input.to = null; value.input.kind = "inject";
    await host.storage.commit({ ...key, expectedVersion: row.version, metadata: row.metadata,
      secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    deliveryOwner(runtime).send({ ...entry, idempotencyKey: "healthy" }, Date.now());
    await runtime.delivery.flush();
    const next = await open();
    expect(next.delivery.list({ to: entry.to })).toHaveLength(1);
    expect(next.delivery.list()).toHaveLength(1);
  }));

  it("同盘双开，同键只能提交一次，旧版本不能覆盖已确认的收取", () => withStore(async open => {
    const a = await open(), entry = await letter(a), b = await open();
    await b.sessions.open(entry.from); await b.sessions.open(entry.to);
    const write = async (runtime: Runtime, text: string) => {
      const sent = deliveryOwner(runtime).send({ ...entry, body: text }, Date.now());
      await runtime.delivery.flush();
      return sent;
    };
    const results = await Promise.allSettled([write(a, "A"), write(b, "B")]);
    expect(results.filter(one => one.status === "fulfilled")).toHaveLength(1);
    const current = await open(), stale = await open();
    const [sent] = current.delivery.list();
    expect(current.delivery.list()).toHaveLength(1);
    deliveryOwner(current).markDelivered(sent!.ref, Date.now());
    await current.delivery.flush();
    deliveryOwner(stale).cancel(sent!.ref);
    await expect(stale.delivery.flush()).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const last = await open();
    expect(last.delivery.get(sent!.ref).state).toBe("delivered");
  }));
});

it("正文、附件和长标题按 App 的决定完整保存，重启收紧仅约束新信", () => withStore(async open => {
  const runtime = await open(), base = await letter(runtime);
  const body = "材料".repeat(40000) + "尾";
  const attachments = Array.from({ length: 40 }, (_, i) => ({
    kind: "article", id: `resource-${i}`, title: "卷".repeat(300) + i, summary: "summary" + i,
  }));
  const request = { ...base, body, attachments, audience: "people" as const };
  const sent = await runtime.delivery.post(request);
  const again = await open({ delivery: { maxBodyChars: 10, maxPeopleBodyChars: 3, maxAttachments: 1 } });
  expect(again.delivery.get(sent.ref)).toMatchObject({ body, attachments });
  expect((await again.delivery.post(request)).ref).toEqual(sent.ref);
  await expect(again.delivery.post({ ...request, idempotencyKey: "fresh" }))
    .rejects.toMatchObject({ code: "DELIVERY_LIMIT_EXCEEDED" });
  expect((await runtime.delivery.post({ ...base, body, idempotencyKey: "agents" })).body).toBe(body);
}));

it("收件人正文和附件摘要额度可以低于代理，零扇出不拦人", () => withStore(async open => {
  const runtime = await open({ delivery: { maxBodyChars: 10, maxPeopleBodyChars: 3, maxFanOut: 0 } });
  const base = { ...await letter(runtime), body: "123", audience: "people" as const };
  const sent = await runtime.delivery.post(base);
  await expect(runtime.delivery.post({ ...base, idempotencyKey: "people", body: "1234" }))
    .rejects.toThrow(/body/);
  await expect(runtime.delivery.post({ ...base, idempotencyKey: "agent", audience: "agents" }))
    .rejects.toThrow(/fan-out/);
  await expect(runtime.delivery.acknowledge({ envelope: sent.ref, recipient: base.to, action: "deliver",
    detail: { attachments: [{ id: "summary", kind: "report", summary: "1234" }] } })).rejects.toThrow(/body/);
  expect(runtime.delivery.get(sent.ref).state).toBe("queued");
}));

it("按原顺序保留第 100 条之后与首次回执的完整备注和来源", () => withStore(async open => {
  const runtime = await open(), base = await letter(runtime);
  const by = "来源".repeat(128) + "末";
  const sent = await runtime.delivery.post({ ...base, by });
  const note = "批注".repeat(1250) + "末";
  for (let i = 0; i < 101; ++i) await runtime.delivery.acknowledge({ envelope: sent.ref,
    recipient: base.to, action: "note", detail: { note: i === 0 ? note : String(i) } });
  const history = (await open()).delivery.get(sent.ref).history;
  expect(history).toHaveLength(102);
  expect(history[0]!.by).toBe(by);
  expect(history[1]!.note).toBe(note);
  expect(history.at(-1)!.note).toBe("100");
}));

describe("App 只声明发送和收件事实", () => {
  it("交给明确收件人，重复确认不多记，带原回答重启，不允许跨身份回执", () => withStore(async open => {
    const runtime = await open(), entry = await letter(runtime);
    const events: string[] = [];
    runtime.delivery.subscribe(event => events.push(runtime.delivery.get(event.envelope.ref).state));
    const copy = structuredClone(entry);
    const submit = runtime.delivery.post(copy);
    copy.body = "changed";
    const sent = await submit;
    expect(sent.body).toBe(entry.body);
    expect((await runtime.delivery.post(entry)).ref).toEqual(sent.ref);
    const ack = { envelope: sent.ref, recipient: entry.to, action: "deliver" as const };
    await expect(runtime.delivery.acknowledge({ ...ack, recipient: entry.from })).rejects.toMatchObject({ code: "DELIVERY_RECIPIENT_INVALID" });
    await expect(runtime.delivery.acknowledge({ ...ack, envelope: { ...sent.ref, revision: 2 } })).rejects.toMatchObject({ code: "DELIVERY_NOT_FOUND" });
    await runtime.delivery.acknowledge(ack);
    await runtime.delivery.acknowledge(ack);
    await runtime.delivery.acknowledge({ ...ack, action: "accept" });
    await runtime.delivery.acknowledge({ ...ack, action: "complete", detail: { note: "完成" } });
    await runtime.delivery.acknowledge({ ...ack, action: "note", detail: { note: "迟到" } });
    await runtime.delivery.flush();
    expect(events).toEqual(["queued", "delivered", "accepted", "completed", "completed"]);
    const again = await open();
    const back = again.delivery.get(sent.ref);
    expect(back.state).toBe("completed");
    expect(back.history.map(h => h.state)).toEqual(events);
    expect(back.history.at(-1)).toMatchObject({ note: "迟到", late: true });
    expect(back.body).toBe(entry.body);
  }));
  it("受信注入的跨会话检查、并发、原件回读和拒绝均走同一本账", () => withStore(async open => {
    let allowed = false;
    const runtime = await open({ reach: () => allowed }), entry = await letter(runtime);
    const note = { to: entry.to, from: entry.from, body: entry.body, idempotencyKey: entry.idempotencyKey };
    await expect(runtime.delivery.inject(note)).rejects.toMatchObject({ code: "DELIVERY_SCOPE_REFUSED" });
    expect(runtime.delivery.list()).toHaveLength(0);
    allowed = true;
    const [left, right] = await Promise.all([runtime.delivery.inject(note), runtime.delivery.inject(note)]);
    expect(right).toEqual(left);
    expect(runtime.delivery.get(left.envelope)).toMatchObject({ state: "completed", body: note.body });
    const target = (await runtime.sessions.open(entry.to))!;
    expect((await sessionCommands(target).pendingInjections()).map(one => one.text)).toEqual([note.body]);
    const draft = await runtime.delivery.post({ ...entry, kind: "inject", idempotencyKey: "draft" });
    const ack = { envelope: draft.ref, recipient: entry.to, action: "deliver" as const };
    await runtime.delivery.acknowledge(ack);
    await expect(runtime.delivery.acknowledge({ ...ack, action: "complete" })).rejects.toMatchObject({ code: "DELIVERY_CONFLICT" });
    await runtime.acceptInjection({ envelope: draft.ref, accepted: false });
    expect(runtime.delivery.get(draft.ref).state).toBe("rejected");
    await runtime.shutdown();
    const again = await open();
    expect(await again.delivery.inject(note)).toEqual(left);
    expect((await sessionCommands((await again.sessions.open(note.to))!).pendingInjections()).map(one => one.text)).toEqual([note.body]);
    expect(again.delivery.list()).toHaveLength(2);
  }));
  it("锁定最后一次 Host 写入前的授权，撤回不产生已发事件", () => withStore(async open => {
    let current = true;
    const runtime = await open({ wrap: host => {
      const guarded = host.storage.commitGuarded!.bind(host.storage);
      host.storage.commitGuarded = (rows, assert) => {
        if (rows.some(row => row.kind.endsWith("envelopes"))) current = false;
        return guarded(rows, assert);
      };
    } });
    const events: string[] = [];
    runtime.delivery.subscribe(event => events.push(event.envelope.state));
    await expect(runtime.delivery.post(await letter(runtime), { assertCurrent: () => {
      if (!current) throw new Error("withdrawn");
    } })).rejects.toThrow("withdrawn");
    expect(events).toHaveLength(0);
    expect(runtime.delivery.list()).toHaveLength(0);
    expect((await open()).delivery.list()).toHaveLength(0);
  }));
});

describe("并发回执属于原操作", () => {
  it("同键重试等待各自写入，不能借另一封成功", () => withStore(async open => {
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>(), third = Promise.withResolvers<void>();
    let fail = true;
    const runtime = await open({ wrap: host => {
      const commit = host.storage.commitGuarded!.bind(host.storage);
      host.storage.commitGuarded = async (rows, check) => {
        if (fail && rows.some(row => row.kind.endsWith("envelopes"))) {
          fail = false; entered.resolve(); await resume.promise; throw new Error("first failed");
        }
        return commit(rows, check);
      };
    } });
    const box = deliveryOwner(runtime), send = box.send.bind(box);
    const second = Promise.withResolvers<void>();
    let count = 0;
    box.send = (...args) => {
      const result = send(...args);
      if (++count === 2) second.resolve();
      if (count === 3) third.resolve();
      return result;
    };
    const a = await letter(runtime);
    const first = runtime.delivery.post(a); await entered.promise;
    const unrelated = runtime.delivery.post({ ...a, idempotencyKey: "B" }); await second.promise;
    const repeat = runtime.delivery.post(a); await third.promise;
    resume.resolve();
    const settled = await Promise.allSettled([first, unrelated, repeat]);
    expect(settled.map(one => one.status)).toEqual(["rejected", "fulfilled", "rejected"]);
    expect(runtime.delivery.list()).toHaveLength(1);
    expect((await (await open()).delivery.post({ ...a, idempotencyKey: "B" })).ref).toEqual((await unrelated).ref);
  }));

  it("重启后未主动打开的持久会话可以收信，重试仍是原信", () => withStore(async open => {
    const first = await open(), entry = await letter(first); await first.shutdown();
    const second = await open(), sent = await second.delivery.post(entry); await second.shutdown();
    expect((await (await open()).delivery.post(entry)).ref).toEqual(sent.ref);
  }));

  it.each([true, false])("并发发送按上一次完成的实际落盘结果计算扇出，前次失败 %s", fail => withStore(async open => {
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>(), queued = Promise.withResolvers<void>();
    let pause = false;
    const runtime = await open({ delivery: { maxFanOut: 1 }, wrap: host => {
      const commit = host.storage.commitGuarded!.bind(host.storage);
      host.storage.commitGuarded = async (rows, guard) => {
        if (pause && rows.some(row => row.kind.endsWith("envelopes"))) {
          pause = false; entered.resolve(); await resume.promise;
          if (fail) throw new Error("completion failed");
        }
        return commit(rows, guard);
      };
    } });
    const letterA = await letter(runtime);
    const a = await runtime.delivery.post(letterA);
    const b = { ...letterA, idempotencyKey: "next" };
    const owner = deliveryOwner(runtime), send = owner.send.bind(owner);
    const replayed = Promise.withResolvers<void>();
    owner.send = (...args) => {
      try { return send(...args); }
      finally { (args[0].idempotencyKey === "next" ? queued : replayed).resolve(); }
    };
    const done = { envelope: a.ref, recipient: a.to, action: "complete" as const };
    pause = true;
    const finishing = runtime.delivery.acknowledge(done);
    await entered.promise;
    const sending = runtime.delivery.post(b);
    const repeat = runtime.delivery.post(letterA);
    const settled = Promise.allSettled([finishing, sending, repeat]);
    await Promise.all([queued.promise, replayed.promise]);
    resume.resolve();
    const [previous, next, retried] = await settled;
    expect(retried).toMatchObject({ status: "fulfilled", value: { ref: a.ref, state: fail ? "queued" : "completed" } });
    expect(previous.status).toBe(fail ? "rejected" : "fulfilled");
    if (fail) expect(next).toMatchObject({ status: "rejected", reason: { code: "DELIVERY_LIMIT_EXCEEDED" } });
    else expect(next.status).toBe("fulfilled");
    const reopened = await open({ delivery: { maxFanOut: 1 } });
    expect(reopened.delivery.list().filter(one => one.state !== "completed")).toHaveLength(1);
    if (fail) await reopened.delivery.acknowledge(done);
    await reopened.delivery.post(b);
    expect(reopened.delivery.list()).toHaveLength(2);
  }));

  it("后继备注不能把已经撤权的接受写入存储", () => withStore(async open => {
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>(), noted = Promise.withResolvers<void>();
    let pause = false, allowed = true;
    const runtime = await open({ wrap: host => {
      const commit = host.storage.commitGuarded!.bind(host.storage);
      host.storage.commitGuarded = async (rows, check) => {
        if (pause && rows.some(row => row.kind.endsWith("envelopes"))) {
          pause = false; entered.resolve(); await resume.promise; allowed = false;
        }
        return commit(rows, check);
      };
    } });
    const a = await runtime.delivery.post(await letter(runtime));
    const receipt = { envelope: a.ref, recipient: a.to };
    const box = deliveryOwner(runtime), record = box.record.bind(box);
    box.record = (...args) => { const result = record(...args); noted.resolve(); return result; };
    pause = true;
    const accepted = runtime.delivery.acknowledge({ ...receipt, action: "accept" },
      { assertCurrent: () => { if (!allowed) throw new Error("withdrawn"); } });
    await entered.promise;
    const note = runtime.delivery.acknowledge({ ...receipt, action: "note", detail: { note: "observed" } });
    await noted.promise; resume.resolve();
    expect((await Promise.allSettled([accepted, note])).map(r => r.status)).toEqual(["rejected", "rejected"]);
    expect(runtime.delivery.get(a.ref)).toEqual(a);
    expect((await open()).delivery.get(a.ref)).toEqual(a);
    const valid = await runtime.delivery.acknowledge({ ...receipt, action: "note", detail: { note: "observed" } });
    expect(valid.state).toBe("queued");
    expect(valid.history.map(one => one.event)).toEqual(["sent", "note"]);
  }));
});

it("无效回执不改变内存或已确认状态，正确重试确实写入", () => withStore(async open => {
  const runtime = await open(), sent = await runtime.delivery.post(await letter(runtime));
  const receipt = { envelope: sent.ref, recipient: sent.to, action: "accept" as const };
  for (const detail of [{ note: null }, { by: [] }, { event: {} }]) {
    await expect(runtime.delivery.acknowledge({ ...receipt, detail: detail as never })).rejects.toMatchObject({ code: "DELIVERY_CONFLICT" });
    expect(runtime.delivery.get(sent.ref)).toEqual(sent);
  }
  await runtime.delivery.acknowledge(receipt);
  expect((await open()).delivery.get(sent.ref).state).toBe("accepted");
}));

it("历史查询保留原信，实际接收以当前有效状态为准", () => withStore(async open => {
  const runtime = await open(), a = await letter(runtime);
  const expired = await runtime.delivery.post({ ...a, ttlMs: 0 });
  expect(await runtime.delivery.receivable(expired.ref, a.to)).toBeUndefined();
  const current = await runtime.delivery.post({ ...a, idempotencyKey: "take" });
  expect(await runtime.delivery.receivable(current.ref, a.to)).toEqual(current);
  await expect(runtime.delivery.receivable(current.ref, a.from)).rejects.toMatchObject({ code: "DELIVERY_RECIPIENT_INVALID" });
  await runtime.delivery.withdraw(current.ref);
  expect(await runtime.delivery.receivable(current.ref, a.to)).toBeUndefined();
  expect(runtime.delivery.list().map(row => row.state).sort()).toEqual(["cancelled", "expired"]);
}));

it("另一窗口撤回后旧窗口不再收取原件", () => withStore(async open => {
  const first = await open(), sent = await first.delivery.post(await letter(first));
  const old = await open();
  expect(await old.delivery.receivable(sent.ref, sent.to)).toEqual(sent);
  await first.delivery.withdraw(sent.ref);
  expect(await old.delivery.receivable(sent.ref, sent.to)).toBeUndefined();
}));

it("仅已确认、正确受众、真正的答复满足等待，不被进度通知或被拒的提交唤起", () => withStore(async open => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let block = false;
  const runtime = await open({ wrap: host => {
    const commit = host.storage.commitGuarded!.bind(host.storage);
    host.storage.commitGuarded = async (rows, guard) => {
      if (block && rows.some(row => row.kind.endsWith("~envelopes"))) {
        block = false; entered.resolve(); await release.promise; throw new Error("no reply");
      }
      return commit(rows, guard);
    };
  } });
  const ask = await runtime.delivery.post({ ...await letter(runtime), awaitReply: true });
  const board = await boardOf(runtime.boards, { nodes: [
    { id: "waiter", title: "waiter", dependsOn: [], onFailure: "block-for-human", assignee: ask.from },
  ] });
  await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "running" });
  const { wait } = await runtime.waits.arm({ session: ask.from, by: "app", reason: "actual reply", arrangement: {
    scope: { kind: "board-step" as const, board: board.ref.id, node: "waiter", generation: 1 },
    on: [{ kind: "envelope", envelope: ask.ref }], mode: "all", until: "success",
    onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 1_200_000, autoContinue: false,
  } });
  const answer = { from: ask.to, to: ask.from, inReplyTo: ask.ref, kind: "reply" as const, body: "response" };
  const check = async () => {
    await waitOwner(runtime).check(Date.now());
    return runtime.waits.get(wait.ref.id)!;
  };
  await runtime.delivery.post({ ...answer, kind: "status", idempotencyKey: "status" });
  await runtime.delivery.post({ ...answer, audience: "people", idempotencyKey: "people" });
  expect((await check()).state).toBe("waiting");
  block = true;
  const refused = runtime.delivery.post({ ...answer, idempotencyKey: "lost" });
  try {
    await entered.promise;
    expect((await check()).state).toBe("waiting");
  } finally { release.resolve(); await expect(refused).rejects.toThrow("no reply"); }
  expect((await check()).state).toBe("waiting");
  const sent = await runtime.delivery.post({ ...answer, idempotencyKey: "ok" });
  expect((await check()).observations[0]).toMatchObject({ status: "satisfied", source: { ref: sent.ref.id } });
}));

it("请求已终结后到达的答复保留为迟到事实，重启后不冒充结算依据", () => withStore(async open => {
  const runtime = await open(), sent = await runtime.delivery.post(await letter(runtime));
  await runtime.delivery.acknowledge({ envelope: sent.ref, recipient: sent.to, action: "complete" });
  const late = await runtime.delivery.post({ from: sent.to, to: sent.from, body: "late", inReplyTo: sent.ref,
    idempotencyKey: "late", kind: "reply" });
  expect(late.history[0]?.late).toBe(true);
  expect(await runtime.delivery.replyTo(sent.ref)).toBeUndefined();
  expect(await (await open()).delivery.replyTo(sent.ref)).toBeUndefined();
}));

describe("应用选择终态正文保留", () => {
  it("清理后重开仍能认出原消息、有效答复、迟到和重复键", () => withStore(async open => {
    const runtime = await open({ delivery: { maxTerminalCount: 0 } });
    const mail = runtime.delivery;
    const base = { ...await letter(runtime), attachments: [{ kind: "asset", id: "file", title: "original" }] };
    const sent = await mail.post(base);
    const answer = { from: sent.to, to: sent.from, kind: "reply" as const,
      body: "original answer", inReplyTo: sent.ref, idempotencyKey: "reply" };
    const reply = await mail.post(answer);
    await mail.acknowledge({ envelope: reply.ref, recipient: reply.to, action: "complete" });
    await mail.flush();
    expect(await mail.replyTo(sent.ref)).toMatchObject({ body: answer.body });
    expect(mail.get(sent.ref).body).toBe(base.body);
    await mail.acknowledge({ envelope: sent.ref, recipient: sent.to, action: "complete", detail: { note: "finished" } });
    const events: string[] = [];
    mail.subscribe(event => events.push(event.type));
    await mail.flush();
    expect(events).toEqual([]);
    expect(mail.get(sent.ref)).toMatchObject({ payloadReleased: true, state: "completed", body: "", history: [],
      attachments: [{ kind: "asset", id: "file" }] });
    expect(mail.get(sent.ref).attachments[0]?.title).toBeUndefined();
    await runtime.shutdown();
    const again = (await open()).delivery;
    expect(await again.post(base)).toMatchObject({ ref: sent.ref, payloadReleased: true, state: "completed", body: "" });
    await expect(again.post({ ...base, body: "different" })).rejects.toMatchObject({ code: "DELIVERY_CONFLICT" });
    expect(await again.replyTo(sent.ref)).toMatchObject({ ref: reply.ref, inReplyTo: sent.ref, payloadReleased: true });
    const late = await again.post({ ...answer, idempotencyKey: "later" });
    expect(late.history[0]?.late).toBe(true);
    expect(again.list()).toHaveLength(3);
    expect((await again.replyTo(sent.ref))?.ref).toEqual(reply.ref);
  }));

  it("按字节释放超大原件，按数量保留新消息，待确认的不计", () => withStore(async open => {
    const runtime = await open({ delivery: { maxTerminalCount: 1, maxTerminalBytes: 1024 } });
    const base = await letter(runtime), mail = runtime.delivery;
    const queued = await mail.post(base);
    const post = async (id: string, body: string) => {
      const sent = await mail.post({ ...base, body, idempotencyKey: id });
      await mail.withdraw(sent.ref);
      return sent.ref;
    };
    const huge = await post("large", "界".repeat(500));
    await mail.flush();
    expect(mail.get(huge).payloadReleased).toBe(true);
    const first = await post("a", "first"), second = await post("b", "second");
    await runtime.shutdown();
    const again = (await open()).delivery;
    expect(again.get(first).payloadReleased).toBe(true);
    expect(again.get(second).body).toBe("second");
    expect(again.get(queued.ref).body).toBe(base.body);
  }));

  it.each([undefined, -1, 0.25, NaN])("未设置或无效配置不会删除历史 (%s)", value => withStore(async open => {
    const runtime = await open(value === undefined ? {} : { delivery: { maxTerminalCount: value, maxTerminalBytes: 0 } });
    const sent = await runtime.delivery.post(await letter(runtime));
    await runtime.delivery.withdraw(sent.ref);
    await runtime.shutdown();
    expect((await open()).delivery.get(sent.ref).body).toBe(sent.body);
  }));

  it("回收落盘失败可重试，另一写主人的新回执不被覆盖", () => withStore(async open => {
    let fail = false;
    const runtime = await open({ delivery: { maxTerminalCount: 0 }, wrap: host => {
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async input => {
        if (fail && input.kind.endsWith("envelopes")) throw new Error("DB busy");
        return commit(input);
      };
    } });
    const sent = await runtime.delivery.post(await letter(runtime));
    await runtime.delivery.withdraw(sent.ref);
    fail = true;
    await expect(runtime.delivery.flush()).rejects.toThrow("DB busy");
    expect(runtime.delivery.get(sent.ref).body).toBe(sent.body);
    fail = false;
    const other = (await open()).delivery;
    await other.acknowledge({ envelope: sent.ref, recipient: sent.to, action: "note", detail: { note: "late" } });
    await expect(runtime.delivery.flush()).rejects.toThrow();
    expect((await open()).delivery.get(sent.ref).history.at(-1)?.note).toBe("late");
  }));
});

it.each([true, false])("排队的注入可直接答，重启不重复 (accept %s)", accepted => withStore(async open => {
  const runtime = await open({ delivery: { maxTerminalCount: 0 } });
  const sent = await runtime.delivery.post({ ...await letter(runtime), kind: "inject" });
  expect(sent.state).toBe("queued");
  const receipt = await runtime.acceptInjection({ envelope: sent.ref, accepted });
  expect(runtime.delivery.get(sent.ref).state).toBe(accepted ? "completed" : "rejected");
  await runtime.shutdown();
  const next = await open();
  expect(await next.acceptInjection({ envelope: sent.ref, accepted })).toEqual(receipt);
  const target = (await next.sessions.open(sent.to))!;
  expect((await sessionCommands(target).pendingInjections()).map(one => one.text)).toEqual(accepted ? [sent.body] : []);
}));

it("收取等取时期间另一窗口已撤回，不交出旧信", () => withStore(async open => {
  const first = await open(), sent = await first.delivery.post(await letter(first));
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let wait = false;
  const other = await open({ wrap: host => {
    const clock = host.readClock.bind(host);
    host.readClock = async () => {
      if (wait) { wait = false; entered.resolve(); await release.promise; }
      return clock();
    };
  } });
  wait = true;
  const reading = other.delivery.receivable(sent.ref, sent.to);
  await entered.promise;
  try { await first.delivery.withdraw(sent.ref); } finally { release.resolve(); }
  expect(await reading).toBeUndefined();
}));
