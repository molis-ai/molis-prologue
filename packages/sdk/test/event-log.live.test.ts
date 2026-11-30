import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { type PrologueError } from "../src/index.js";
import { MAX_SUBSCRIBER_BUFFER } from "../src/observability/core/index.js";
import { createEventLog } from "../src/experimental.js";

let store: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "evlog-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

async function open(name = "events", maxBuffer?: number) {
  const host = createNodeHost({ storageRoot: store });
  const log = createEventLog({ log: await host.openLog({ name }), ...(maxBuffer === undefined ? {} : { maxBuffer }) });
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
    const cap = 32;
    const log = await open("events", cap);
    const slow = log.subscribe();
    for (let n = 0; n < cap + 10; n += 1) {
      await log.append({ n });
    }
    // 缓冲有界。
    const held = slow.next();
    expect(held).toHaveLength(cap);
    // 缺省的上界放宽到了几千条：一次普通的长回答不该把订阅方挤出缺口。
    expect(MAX_SUBSCRIBER_BUFFER).toBeGreaterThanOrEqual(4_096);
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

  it("**并发追加拿到的序号互不相同**", async () => {
    // 原来先读计数器、落完盘才加一：几次并发追加会拿到同一个号。
    const log = await open();
    const seqs = await Promise.all([1, 2, 3, 4, 5].map((n) => log.append({ n })));
    expect([...seqs].sort()).toEqual([1, 2, 3, 4, 5]);
    expect((await log.readFrom({ after: 0 })).map((one) => one.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("**比一次读的量还长的一条不会让账读到一半就停**", async () => {
    // 一条 300 KB 的事件之后的那些也要读得回来；重启后序号也要从它们后面接着排。
    const log = await open();
    await log.append({ big: "x".repeat(300 * 1024) });
    await log.append({ n: 2 });
    expect((await log.readFrom({ after: 0 })).map((one) => one.seq)).toEqual([1, 2]);
    const again = await open();
    expect(again.lastSeq).toBe(2);
    expect(await again.append({ n: 3 })).toBe(3);
  });

  it("**翻页从近处读起,不从字节 0 扫到底**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const raw = await host.openLog({ name: "paged" });
    const reads: number[] = [];
    const counted = {
      ...raw,
      read: (request: { readonly at: number; readonly maxBytes: number }) => {
        reads.push(request.at);
        return raw.read(request);
      },
    };
    const log = createEventLog({ log: counted });
    await Promise.all(Array.from({ length: 400 }, (_, n) => log.append({ n, pad: "y".repeat(64) })));

    reads.length = 0;
    const tail = await log.readFrom({ after: 390 });
    expect(tail.map((one) => one.seq)).toEqual([391, 392, 393, 394, 395, 396, 397, 398, 399, 400]);
    expect(reads[0]).toBeGreaterThan(0);

    // 给了条数就读够了停，不再往下读到文件尾。
    reads.length = 0;
    expect((await log.readFrom({ after: 0, limit: 1 })).map((one) => one.seq)).toEqual([1]);
    expect(reads).toHaveLength(1);

    // 重启后补出来的跳点同样管用。
    const reopened = createEventLog({ log: counted });
    await reopened.hydrate();
    reads.length = 0;
    expect((await reopened.readFrom({ after: 399 })).map((one) => one.seq)).toEqual([400]);
    expect(reads[0]).toBeGreaterThan(0);
  }, 30_000);
});

describe("按游标订阅（subscribe after）", () => {
  it("**给了游标就先补齐落盘的那一段,再接着收新的**", async () => {
    const log = await open();
    await log.append({ n: 1 });
    await log.append({ n: 2 });
    await log.append({ n: 3 });
    const sub = log.subscribe({ after: 1 });
    await sub.ready;
    expect(sub.next().map((one) => one.seq)).toEqual([2, 3]);
    await log.append({ n: 4 });
    expect(sub.next().map((one) => one.seq)).toEqual([4]);
    expect(sub.gaps).toEqual([]);
  });

  it("**补读期间来的新事件排在历史后面,不重不漏**", async () => {
    const log = await open();
    await log.append({ n: 1 });
    await log.append({ n: 2 });
    const sub = log.subscribe({ after: 0 });
    const live = log.append({ n: 3 });
    // 补完之前不交：先交出序号大的会让调用方以为前面的没了。
    expect(sub.next()).toEqual([]);
    await sub.ready;
    await live;
    expect(sub.next().map((one) => one.seq)).toEqual([1, 2, 3]);
  });

  it("**补读同样有界**:多出缓冲的最老那些记成缺口", async () => {
    const log = await open("events", 2);
    for (let n = 1; n <= 5; n += 1) await log.append({ n });
    const sub = log.subscribe({ after: 0 });
    await sub.ready;
    expect(sub.next().map((one) => one.seq)).toEqual([4, 5]);
    expect(sub.gaps).toEqual([{ from: 1, to: 3 }]);
    // 缺口补得回来。
    expect((await log.readFrom({ after: 0, limit: 3 })).map((one) => one.seq)).toEqual([1, 2, 3]);
  });

  it("**还没 hydrate 就按游标订:不报错,读回落盘那份再补**", async () => {
    const first = await open();
    for (let n = 1; n <= 3; n += 1) await first.append({ n });
    // 新实例还没读回落盘那份：内存里的序号是 0，但游标 1 是个好游标。
    const host = createNodeHost({ storageRoot: store });
    const fresh = createEventLog({ log: await host.openLog({ name: "events" }) });
    const sub = fresh.subscribe({ after: 1 });
    await sub.ready;
    expect(sub.next().map((one) => one.seq)).toEqual([2, 3]);
    expect(fresh.lastSeq).toBe(3);
    // 读回来之后游标仍在末尾之后：从那时开始收，不报错。
    const another = createEventLog({ log: await host.openLog({ name: "events" }) });
    const ahead = another.subscribe({ after: 9 });
    await ahead.ready;
    expect(ahead.next()).toEqual([]);
  });

  it("**游标就在末尾:从现在开始收;越界或不是序号:明确报错**", async () => {
    const log = await open();
    await log.append({ n: 1 });
    const now = log.subscribe({ after: 1 });
    await now.ready;
    expect(now.next()).toEqual([]);
    const errorOf = (after: number): string | undefined => {
      try {
        log.subscribe({ after });
      } catch (error) {
        return (error as PrologueError).code;
      }
      return undefined;
    };
    expect(errorOf(9)).toBe("OBSERVABILITY_CURSOR_INVALID");
    expect(errorOf(-1)).toBe("OBSERVABILITY_CURSOR_INVALID");
  });
});
