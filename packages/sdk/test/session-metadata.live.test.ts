import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ModelEvent, type PrologueError, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "meta-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const node = (): Promise<Runtime> =>
  createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("标签与隐私", () => {
  it("**标签和收藏跨重启还在**", async () => {
    const first = await node();
    const session = await first.sessions.create();
    await session.updateMetadata({ tags: ["工作", "紧急"], favorite: true, title: "重构方案" });
    await first.shutdown();

    // 换一个 Runtime，同一个落盘位置。
    const second = await node();
    const reopened = await second.sessions.open(session.ref);
    const held = await reopened!.metadata();
    expect(held.tags).toEqual(["工作", "紧急"]);
    expect(held.favorite).toBe(true);
    expect(held.title).toBe("重构方案");
  });

  it("**列表按标签和收藏筛得出来**", async () => {
    const runtime = await node();
    const work = await runtime.sessions.create();
    const play = await runtime.sessions.create();
    const both = await runtime.sessions.create();
    await work.updateMetadata({ tags: ["工作"] });
    await play.updateMetadata({ tags: ["杂事"], favorite: true });
    await both.updateMetadata({ tags: ["工作", "紧急"], favorite: true });

    const byTag = await runtime.sessions.list({ tags: ["工作"] });
    expect(byTag.sessions.map((one) => one.ref.id).sort()).toEqual(
      [work.ref.id, both.ref.id].sort(),
    );
    // 给了几个标签就要**每个都挂着**。
    const byTwo = await runtime.sessions.list({ tags: ["工作", "紧急"] });
    expect(byTwo.sessions.map((one) => one.ref.id)).toEqual([both.ref.id]);

    const stars = await runtime.sessions.list({ favorite: true });
    expect(stars.sessions.map((one) => one.ref.id).sort()).toEqual(
      [play.ref.id, both.ref.id].sort(),
    );
    // 只要没收藏的那些也说得出来。
    expect((await runtime.sessions.list({ favorite: false })).sessions.map((o) => o.ref.id)).toEqual(
      [work.ref.id],
    );
  });

  it("跨过 2000 条不匹配的记录仍返回可见结果", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const sessions = [];
      for (let i = 0; i < 2001; i++) sessions.push(await runtime.sessions.create());
      const last = sessions.reduce((a, b) => a.ref.id > b.ref.id ? a : b);
      await last.updateMetadata({ tags: ["needle"] });
      const page = await runtime.sessions.list({ tags: ["needle"], limit: 50 });
      expect(page.sessions.map(one => one.ref)).toEqual([last.ref]);
      expect(page.cursor).toBeUndefined();
    } finally { await runtime.shutdown(); }
  }, 30000);

  it("取零条不读走下一条，也不改变游标", async () => {
    const runtime = await node();
    try {
      for (let i = 0; i < 3; i++) await runtime.sessions.create();
      const all = (await runtime.sessions.list()).sessions;
      const first = await runtime.sessions.list({ limit: 1 });
      const empty = await runtime.sessions.list({ cursor: first.cursor!, limit: 0 });
      expect(empty.sessions).toEqual([]);
      expect(empty.cursor).toBe(first.cursor);
      const next = await runtime.sessions.list({ cursor: empty.cursor!, limit: 1 });
      expect(next.sessions[0]?.ref).toEqual(all[1]!.ref);
    } finally { await runtime.shutdown(); }
  });

  it("**筛不到就接着往下翻**，不回一个空页加个游标", async () => {
    /*
     * 只筛当前这一页的话，一页里一条都不匹配就会回空的——调用方看到
     * 空的多半就不翻了，而后面明明还有。
     */
    const runtime = await node();
    const many = [];
    for (let i = 0; i < 12; i += 1) {
      many.push(await runtime.sessions.create());
    }
    // 只有最后一条打了标签，而一页只装 3 条。
    await many[many.length - 1]!.updateMetadata({ tags: ["针"] });
    const found = await runtime.sessions.list({ limit: 3, tags: ["针"] });
    expect(found.sessions.map((one) => one.ref.id)).toEqual([many[many.length - 1]!.ref.id]);
  });

  it("**没给的那几样保持原样**，不是清空", async () => {
    const runtime = await node();
    const session = await runtime.sessions.create();
    await session.updateMetadata({ tags: ["工作"], favorite: true, title: "标题" });
    const after = await session.updateMetadata({ favorite: false });
    expect(after.tags).toEqual(["工作"]);
    expect(after.title).toBe("标题");
    expect(after.favorite).toBe(false);
    // 要清标题就明说。
    expect((await session.updateMetadata({ title: null })).title).toBeUndefined();
  });

  it("状态变更不该把标签抹掉", async () => {
    // 这条记录上挂着状态、Run 目录、注入队列和元数据四样，
    // 而每一次写只改其中一样。
    const runtime = await node();
    const session = await runtime.sessions.create();
    await session.updateMetadata({ tags: ["工作"], title: "留着" });
    await session.archive();
    await session.restore();
    const held = await session.metadata();
    expect(held.tags).toEqual(["工作"]);
    expect(held.title).toBe("留着");
  });

  it("标签和标题单行化去空去重，保留超过旧限额的不同原文", async () => {
    const runtime = await node();
    const session = await runtime.sessions.create();
    const common = "😀".repeat(128);
    const many = Array.from({ length: 512 }, (_, i) => `t${i}`);
    const tags = ["工作 紧急", "长".repeat(65), common + "甲", common + "乙", ...many];
    const title = "标".repeat(201) + "末尾";
    const held = await session.updateMetadata({
      tags: [" ", "工作\n紧急", ...tags, " t0 "], title: `第一行\r\n${title}`,
    });
    expect(held.tags).toEqual(tags);
    expect(held.title).toBe(`第一行 ${title}`);
    await runtime.shutdown();
    const second = await node();
    const reopened = await second.sessions.open(session.ref);
    expect(await reopened!.metadata()).toEqual(held);
    const found = await second.sessions.list({ tags: [common + "乙", "t511"] });
    expect(found.sessions.map(one => one.ref)).toEqual([session.ref]);
    expect((await second.sessions.list({ tags: [common + "丙"] })).sessions).toHaveLength(0);
    await second.shutdown();
  });

  it("筛选跨页不会跳过已经读到但当前页装不下的会话", async () => {
    const runtime = await node();
    for (let i = 0; i < 6; i++) await runtime.sessions.create();
    const all = (await runtime.sessions.list()).sessions;
    for (const [i, row] of all.entries()) {
      if (i !== 1) await (await runtime.sessions.open(row.ref))!.updateMetadata({ tags: ["tag"] });
    }
    const expected = (await runtime.sessions.list({ tags: ["tag"] })).sessions.map(row => row.ref.id);
    expect(expected).toHaveLength(5);
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await runtime.sessions.list({ limit: 2, tags: ["tag"], ...(cursor && { cursor }) });
      ids.push(...page.sessions.map(row => row.ref.id));
      cursor = page.cursor;
    } while (cursor);
    expect(ids).toEqual(expected);
    await runtime.shutdown();
  });

  it("空白标题与非法输入仍按原合同处理", async () => {
    const runtime = await node();
    const session = await runtime.sessions.create();
    expect((await session.updateMetadata({ title: " \n\t " })).title).toBeUndefined();
    // 落盘的和回给调用方的是同一份。
    expect(await session.metadata()).toEqual(await session.updateMetadata({}));
    expect((await failure(() => session.updateMetadata({ tags: [1 as never] }))).code).toBe("SESSION_METADATA_INVALID");
  });

  it("同一个标签打两遍是一遍；中文标签合法", async () => {
    // 寻址片段那一套只认 ASCII，套在标签上等于「中文标签一律非法」。
    const runtime = await node();
    const session = await runtime.sessions.create();
    const held = await session.updateMetadata({ tags: ["工作", "工作", " 工作 "] });
    expect(held.tags).toEqual(["工作"]);
  });

  it("**隐私模式打开后推理不进对外事件，而账里仍然有**", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"reasoning_content":"我先想一想"}}]}\n',
                'data: {"choices":[{"index":0,"delta":{"content":"答案是四"}}]}\n',
                "data: [DONE]\n",
              ],
            },
          ],
        },
      } as never),
      network: { model: true },
    });
    const session = await runtime.sessions.create();
    await session.updateMetadata({ privacy: true });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "二加二" }],
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 40));

    // 对外这一份收着推理。
    expect(seen.some((one) => one.type === "reasoning-delta")).toBe(false);
    // 正文照发——隐私模式收的是推理，不是答案。
    expect(seen.some((one) => one.type === "text-delta")).toBe(true);
    // **账里仍然完整。** 账是审计事实，隐私开关管的是谁看得见。
    const ledger = await session.replay(run.ref);
    expect(ledger.some((one) => one.type === "reasoning-delta")).toBe(true);
  }, 20_000);

  it("隐私关着的时候推理照发", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"reasoning_content":"我先想一想"}}]}\n',
                'data: {"choices":[{"index":0,"delta":{"content":"答案是四"}}]}\n',
                "data: [DONE]\n",
              ],
            },
          ],
        },
      } as never),
      network: { model: true },
    });
    const session = await runtime.sessions.create();
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const run = await session.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "二加二" }],
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    expect(seen.some((one) => one.type === "reasoning-delta")).toBe(true);
  }, 20_000);

  it("**按引用重开的那一份，隐私开关立刻就作数**，不用先读一次", async () => {
    /*
     * 隐私要逐条事件同步读，所以它在闭包里有一份。`open` 时不把盘上
     * 那份带回来的话，一条本来开着隐私的会话重开之后会**先漏一阵
     * 推理**，直到有人碰巧调了一次 `metadata()` 才收住——而那时已经
     * 漏了。「已经发出去的不追回」说的是人主动改开关那一下，不是这个。
     */
    const thinks = {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"reasoning_content":"我先想一想"}}]}\n',
        'data: {"choices":[{"index":0,"delta":{"content":"答案是四"}}]}\n',
        "data: [DONE]\n",
      ],
    };
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns: [thinks, thinks] } } as never),
      network: { model: true },
    });
    const session = await runtime.sessions.create();
    await session.updateMetadata({ privacy: true });

    // 按引用重开出来的是**另一个实例**：它的隐私开关只能从盘上来。
    const reopened = await runtime.sessions.open(session.ref);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    // **一次 `metadata()` 都不调**，直接开跑。
    const run = await reopened!.startRun({
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "二加二" }],
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    // 先确认这一跑真的跑通了——否则「没有推理」只是因为什么都没发生。
    expect(seen.some((one) => one.type === "text-delta")).toBe(true);
    expect(seen.some((one) => one.type === "reasoning-delta")).toBe(false);
  }, 20_000);

  it("已清除的会话改不了标签", async () => {
    const runtime = await node();
    const session = await runtime.sessions.create();
    await session.purge(await session.previewPurge());
    expect((await failure(() => session.updateMetadata({ favorite: true }))).code).toBe(
      "SESSION_NOT_ACTIVE",
    );
  });
});

it("目录页只读取一次，隔离坏行，不重开每条会话", async () => {
  const host = createNodeHost({ storageRoot: root });
  const get = host.storage.get.bind(host.storage);
  let reads = 0;
  host.storage.get = async request => {
    if (request.kind.endsWith("~sessions")) reads++;
    return get(request);
  };
  const runtime = await createRuntime({ app: APP, host });
  try {
    const good = await runtime.sessions.create(), broken = await runtime.sessions.create();
    await good.updateMetadata({ tags: ["work"], title: "right" });
    reads = 0;
    expect((await runtime.sessions.list()).sessions).toHaveLength(2);
    const openingReads = reads;
    const address = { kind: APP.appId + "~sessions", id: broken.ref.id };
    const row = (await get(address))!;
    await host.storage.commit({ ...address, expectedVersion: row.version, metadata: { state: "active", meta: { tags: 45 } } });
    expect((await runtime.sessions.list({ tags: ["work"] })).sessions.map(item => item.ref)).toEqual([good.ref]);
    expect((await runtime.sessions.list()).sessions.map(item => item.ref)).toEqual([good.ref]);
    await expect(runtime.sessions.open(broken.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(openingReads).toBe(0);
  } finally { await runtime.shutdown(); }
});

it("Host 取页后且列表交付前清掉的会话不能从旧页重现", async () => {
  const host = createNodeHost({ storageRoot: root });
  const list = host.storage.list.bind(host.storage);
  const read = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  let pause = false;
  host.storage.list = async req => {
    const page = await list(req);
    if (pause && req.kind.endsWith("~sessions")) { pause = false; read.resolve(); await resume.promise; }
    return page;
  };
  const runtime = await createRuntime({ app: APP, host });
  try {
    const target = await runtime.sessions.create(), retained = await runtime.sessions.create();
    const preview = await target.previewPurge();
    pause = true;
    const listing = runtime.sessions.list();
    await read.promise;
    try { await target.purge(preview); } finally { resume.resolve(); }
    expect((await listing).sessions.map(item => item.ref)).toEqual([retained.ref]);
  } finally { await runtime.shutdown(); }
});

it("稀疏标签小页批量取目录，坏引用单行隔离，连续匹配逐页读全", async () => {
  const host = createNodeHost({ storageRoot: root });
  const list = host.storage.list.bind(host.storage);
  let reads = 0;
  host.storage.list = request => {
    if (request.kind.endsWith("~sessions")) reads++;
    return list(request);
  };
  const runtime = await createRuntime({ app: APP, host });
  try {
    const kind = APP.appId + "~sessions";
    const ids = Array.from({ length: 120 }, (_, i) => "a" + String(i).padStart(3, "0"));
    await host.storage.commitBatch([...ids, "a~b"].map(id => ({ kind, id, expectedVersion: 0,
      metadata: { state: "active", meta: { tags: id >= "a117" ? ["needle"] : [], favorite: false } } })));
    reads = 0;
    const result: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await runtime.sessions.list({ tags: ["needle"], limit: 1, ...(cursor && { cursor }) });
      expect(page.sessions.length).toBeLessThanOrEqual(1);
      result.push(...page.sessions.map(item => item.ref.id));
      cursor = page.cursor;
    } while (cursor);
    expect(result).toEqual(ids.slice(-3));
    expect(reads).toBeLessThan(20);
  } finally { await runtime.shutdown(); }
});
