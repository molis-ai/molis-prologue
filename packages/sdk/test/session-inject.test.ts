import { describe, expect, it } from "vitest";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createRuntime } from "../src/index.js";
import { neighbours } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function ready() {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(),
    preset: "local-agent",
  });
  return runtime;
}

describe("注入要被接受才算进去", () => {
  it("只发不接：目标 Session 的下一轮里一个字都没有", async () => {
    const runtime = await ready();
    const from = await runtime.sessions.create();
    const to = await runtime.sessions.create();

    runtime.delivery.send(
      { to: to.ref, from: from.ref, kind: "inject", body: "remember the build id", idempotencyKey: `k-${Math.random()}` },
      (await runtime.readClock()).wallTimeMs,
    );

    // **信在箱子里，不在会话里。** 这正是「要被接受才算进去」。
    expect(await to.pendingInjections()).toEqual([]);
    await runtime.shutdown();
  });

  it("接受之后进下一轮，而且带出处、只进一次", async () => {
    const runtime = await ready();
    const from = await runtime.sessions.create();
    const to = await runtime.sessions.create();

    const envelope = runtime.delivery.send(
      { to: to.ref, from: from.ref, kind: "inject", body: "the build id is 7741", idempotencyKey: `k-${Math.random()}` },
      (await runtime.readClock()).wallTimeMs,
    );
    runtime.delivery.markDelivered(envelope.ref, (await runtime.readClock()).wallTimeMs);

    const receipt = await runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
    expect(receipt?.envelope.id).toBe(envelope.ref.id);

    const pending = await to.pendingInjections();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.text).toBe("the build id is 7741");
    // **带出处**：从哪条会话来的说得出来。
    expect(pending[0]?.from.id).toBe(from.ref.id);

    // 同一封信再接一次不该让同一段话进两遍。
    await runtime.acceptInjection({ envelope: envelope.ref, accepted: true }).catch(() => undefined);
    expect(await to.pendingInjections()).toHaveLength(1);
    await runtime.shutdown();
  });

  it("拒绝就是零注入", async () => {
    const runtime = await ready();
    const from = await runtime.sessions.create();
    const to = await runtime.sessions.create();
    const envelope = runtime.delivery.send(
      { to: to.ref, from: from.ref, kind: "inject", body: "do not read this", idempotencyKey: `k-${Math.random()}` },
      (await runtime.readClock()).wallTimeMs,
    );
    runtime.delivery.markDelivered(envelope.ref, (await runtime.readClock()).wallTimeMs);

    const receipt = await runtime.acceptInjection({ envelope: envelope.ref, accepted: false });
    expect(receipt).toBeUndefined();
    expect(await to.pendingInjections()).toEqual([]);
    await runtime.shutdown();
  });

  it("不是注入信的，不能走这条路进会话", async () => {
    const runtime = await ready();
    const from = await runtime.sessions.create();
    const to = await runtime.sessions.create();
    const envelope = runtime.delivery.send(
      { to: to.ref, from: from.ref, kind: "notice", body: "fyi", idempotencyKey: `k-${Math.random()}`, scope: await neighbours(runtime, from, to) },
      (await runtime.readClock()).wallTimeMs,
    );
    runtime.delivery.markDelivered(envelope.ref, (await runtime.readClock()).wallTimeMs);

    await expect(
      runtime.acceptInjection({ envelope: envelope.ref, accepted: true }),
    ).rejects.toThrow(/not an injection/i);
    expect(await to.pendingInjections()).toEqual([]);
    await runtime.shutdown();
  });

  /*
   * 收件人不存在**在发送那一刻就失败**，不是等到接受。
   *
   * 我一开始以为要到接受才发现——写了才知道投递箱早就拦住了。
   * 早失败更好：一封永远送不到的信不该先躺进箱子里。
   */
  it("寄给不存在的会话，发送那一刻就失败——信根本不进箱子", async () => {
    const runtime = await ready();
    const from = await runtime.sessions.create();
    expect(() =>
      runtime.delivery.send(
        {
          to: { kind: "session" as const, id: "no-such-session", revision: 1 },
          from: from.ref,
          kind: "inject",
          body: "x",
          idempotencyKey: "k-missing",
        },
        0,
      ),
    ).toThrow(/does not exist|out of reach/i);
    await runtime.shutdown();
  });
});
