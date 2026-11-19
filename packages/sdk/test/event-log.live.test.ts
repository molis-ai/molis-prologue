import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { MAX_SUBSCRIBER_BUFFER, type PrologueError } from "../src/index.js";
import { createEventLog } from "../src/experimental.js";

let store: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "evlog-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

async function open(name = "events") {
  const host = createNodeHost({ storageRoot: store });
  const log = createEventLog({ log: await host.openLog({ name }) });
  await log.hydrate();
  return log;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("事件账", () => {
  it("序号单调递增，**不复用**", async () => {
    const log = await open();
    expect(await log.append({ a: 1 })).toBe(1);
    expect(await log.append({ a: 2 })).toBe(2);
    expect(log.lastSeq).toBe(2);
  });

  it("**断开一段时间后按游标补得齐**", async () => {
    const log = await open();
    await log.append({ n: 1 });
    await log.append({ n: 2 });
    await log.append({ n: 3 });

    // 从第一条之后补：拿到第 2、3 条。
    const caught = await log.readFrom({ after: 1 });
    expect(caught.map((one) => one.seq)).toEqual([2, 3]);
    expect(caught[0]?.payload).toEqual({ n: 2 });

    // 补到头了就是空的——**这不是错误**，是「没有新的」。
    expect(await log.readFrom({ after: 3 })).toEqual([]);
  });

  it("**游标越界明确报错，不静默从头开始**", async () => {
    // 静默从头会让订阅方以为自己没漏。
    const log = await open();
    await log.append({ n: 1 });
    expect((await failure(() => log.readFrom({ after: 99 }))).code).toBe(
      "OBSERVABILITY_CURSOR_INVALID",
    );
    expect((await failure(() => log.readFrom({ after: -1 }))).code).toBe(
      "OBSERVABILITY_CURSOR_INVALID",
    );
  });

  it("订阅收得到新的，退订**不影响别人**", async () => {
    const log = await open();
    const one = log.subscribe();
    const two = log.subscribe();
    await log.append({ n: 1 });
    expect(one.next().map((held) => held.seq)).toEqual([1]);

    one.close();
    await log.append({ n: 2 });
    // 退订的那个不再收；另一个照收。
    expect(one.next()).toEqual([]);
    expect(two.next().map((held) => held.seq)).toEqual([1, 2]);
  });

  it("**慢消费者被丢帧，而且缺口标得出来**", async () => {
    // 无限积压会把引擎拖死；静默丢帧则让订阅方以为自己没漏。
    const log = await open();
    const slow = log.subscribe();
    for (let n = 0; n < MAX_SUBSCRIBER_BUFFER + 10; n += 1) {
      await log.append({ n });
    }
    // 缓冲有界。
    const held = slow.next();
    expect(held).toHaveLength(MAX_SUBSCRIBER_BUFFER);
    // 丢掉的那一段说得出「从哪到哪」——连续丢并成一段。
    expect(slow.gaps).toHaveLength(1);
    expect(slow.gaps[0]?.from).toBe(1);
    expect(slow.gaps[0]?.to).toBe(10);
    // 而且补得回来：按序号回去读。
    const missed = await log.readFrom({ after: 0, limit: 10 });
    expect(missed.map((one) => one.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }, 30_000);

  it("**重启后序号连续不重排**", async () => {
    const first = await open();
    await first.append({ n: 1 });
    await first.append({ n: 2 });

    // 换一个实例，同一段落盘。
    const second = await open();
    expect(second.lastSeq).toBe(2);
    expect(await second.append({ n: 3 })).toBe(3);
    // 前面那些还在，而且序号没变。
    expect((await second.readFrom({ after: 0 })).map((one) => one.seq)).toEqual([1, 2, 3]);
  });

  it("**落盘那份是真相**：内存里的计数器归零也不会顶掉旧序号", async () => {
    const first = await open();
    await first.append({ n: 1 });
    // 不 hydrate 的话新实例会从 1 重新排——那会让两条事件共用一个序号。
    const host = createNodeHost({ storageRoot: store });
    const stale = createEventLog({ log: await host.openLog({ name: "events" }) });
    expect(stale.lastSeq).toBe(0);
    await stale.hydrate();
    expect(stale.lastSeq).toBe(1);
  });

  it("读不懂的一条不影响后面那些", async () => {
    // 不因为一条坏了就整段读不出来——它后面那些仍然是好的，
    // 而恢复正是靠它们。
    const host = createNodeHost({ storageRoot: store });
    const raw = await host.openLog({ name: "mixed" });
    await raw.append(new TextEncoder().encode("{not json"));
    await raw.append(new TextEncoder().encode(JSON.stringify({ seq: 7, payload: { ok: true } })));

    const log = createEventLog({ log: raw });
    await log.hydrate();
    expect(log.lastSeq).toBe(7);
    expect((await log.readFrom({ after: 0 })).map((one) => one.seq)).toEqual([7]);
  });
});
