import { sessionCommands } from "../src/session/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { createNodeHost } from "../src/node.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storedBodies, storeSnapshot } from "./support/node-host.js";

const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };
const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-session-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

// 真实 Host 证据：真实磁盘、真实加密、真实跨实例。
describe("真实 Node Host 上的 Session 生命周期", () => {
  it.each([false, true])("归档写出后并发读刷新同一句柄，回执丢失=%s，不漏报状态变化", async lost => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: MINE, host, preset: "local-agent" });
    const saved = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    try {
      const session = await runtime.sessions.create();
      const events: string[] = [];
      runtime.hooks.register({ event: "session-end", id: "archive", blocking: true,
        handler(context) { events.push(context.origin!.session!); return { kind: "allow" }; } });
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async input => {
        const result = await commit(input);
        if (input.kind.endsWith("~sessions") && input.metadata.state === "archived") {
          saved.resolve();
          await release.promise;
          if (lost) throw new Error("reply lost");
        }
        return result;
      };
      const archiving = session.archive();
      await saved.promise;
      await expect(session.terminalRuns()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      release.resolve();
      if (lost) await expect(archiving).rejects.toThrow();
      else await archiving;
      expect(session.state).toBe("archived");
      expect(events).toEqual([session.ref.id]);
    } finally { release.resolve(); await runtime.shutdown(); }
  });

  it.each(["archive", "purge"] as const)("%s 写后丢回执，可重读一次真实状态，重复请求不重复通知", async mode => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: MINE, host, preset: "local-agent" });
    try {
      const a = await runtime.sessions.create();
      const seen: string[] = [];
      runtime.hooks.register({ event: "session-end", id: "read", blocking: true, async handler() {
        const opened = await runtime.sessions.open(a.ref);
        seen.push(opened?.state ?? "purged");
        return { kind: "deny", why: "observation cannot veto" };
      } });
      const preview = await a.previewPurge();
      const act = () => mode === "archive" ? a.archive() : a.purge(preview);
      const commit = host.storage.commit.bind(host.storage);
      let once = true;
      host.storage.commit = async input => {
        const row = await commit(input);
        if (once && input.kind.endsWith("~sessions")) { once = false; throw new Error("lost after commit"); }
        return row;
      };
      await expect(act()).rejects.toThrow();
      expect(once).toBe(false);
      expect(seen).toEqual([mode === "archive" ? "archived" : "purged"]);
      await act();
      expect(seen).toHaveLength(1);
    } finally { await runtime.shutdown(); }
  });

  it("活跃状态只在真实变更后通知。多句柄、重启、同键交接、链式清除都不重复", async () => {
    const events: string[] = [];
    const boot = async () => {
      const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }), preset: "local-agent" });
      for (const event of ["session-start", "session-end"] as const) runtime.hooks.register({
        id: event, event,
        handler: context => {
          events.push([context.event, context.origin?.session].join("/"));
          return { kind: "allow" };
        },
      });
      return runtime;
    };
    const first = await boot();
    const a = await first.sessions.create();
    const opened = await first.sessions.open(a.ref);
    const start = "session-start/" + a.ref.id, end = "session-end/" + a.ref.id;
    try {
      await Promise.all([a.archive(), opened!.archive()]);
      await expect.poll(() => events.slice()).toEqual([start, end]);
    } finally { await first.shutdown(); }
    const second = await boot();
    try {
      const old = (await second.sessions.open(a.ref))!;
      expect(old.state).toBe("archived");
      await old.restore();
      await old.restore();
      const req = { from: a.ref, idempotencyKey: "transfer" };
      const next = await second.handoffSession(req);
      expect((await second.handoffSession(req)).replayed).toBe(true);
      const b = (await second.sessions.open(next.sessionSuccessor))!;
      await expect(old.restore()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await b.purge(await b.previewPurge());
      expect(await second.sessions.open(b.ref)).toBeUndefined();
      await expect.poll(() => events.slice()).toEqual([start, end, start, end,
        "session-start/" + b.ref.id, "session-end/" + b.ref.id]);
    } finally { await second.shutdown(); }
  });

  it("加密 Session 的正文在磁盘上是密文", async () => {
    const runtime = await openForInspection({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await runtime.sessions.create();
    // sessionId 是这份加密体的内容——盘上那份正文是密文，读不出它。
    expect(storedBodies(root)).not.toContain(session.ref.id);
    // 但元数据里的状态是明文的，那是设计如此（只有正文加密）。
    const record = await hostRows(runtime).get({ kind: "sessions", id: session.ref.id });
    expect(record?.hasSecureBody).toBe(true);
    await runtime.shutdown();
  });

  it("归档后换一个 Host 实例仍能按引用打开——这才叫跨重启", async () => {
    const first = await openForInspection({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.archive();
    await first.shutdown();

    // 新实例 = 新进程的等价物，不共享任何内存状态。
    const second = await openForInspection({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const reopened = await second.sessions.open(session.ref);
    expect(reopened?.state).toBe("archived");
    await reopened?.restore();
    expect((await second.sessions.open(session.ref))?.state).toBe("active");
    await second.shutdown();
  });

  it("清除之后磁盘上再也读不到，换实例也打不开", async () => {
    const first = await openForInspection({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.purge(await session.previewPurge());
    await first.shutdown();

    const second = await openForInspection({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    expect(await second.sessions.open(session.ref)).toBeUndefined();
    await second.shutdown();
  });

  it("同一个存储根，异应用打不开——看到的是「没有」", async () => {
    const host = createNodeHost({ storageRoot: root });
    const mine = await openForInspection({ app: MINE, host, require: ["storage"] });
    const theirs = await openForInspection({ app: THEIRS, host, require: ["storage"] });
    const session = await mine.sessions.create();

    expect(await theirs.sessions.open(session.ref)).toBeUndefined();
    expect(await mine.sessions.open(session.ref)).toBeDefined();
    await mine.shutdown();
    await theirs.shutdown();
  });

  /*
   * 跨重启目录。
   *
   * **换一个 Runtime 实例指向同一个存储根**，前面建的 Session 还列得出来
   * ——这才叫「跨重启」。同进程里的一张表证明不了这件事。
   */
  it("换一个 Runtime 指向同一存储根，之前的 Session 仍然列得出来", async () => {
    const first = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const a = await first.sessions.create();
    const b = await first.sessions.create();
    await first.shutdown();

    const second = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const page = await second.sessions.list();
    const ids = page.sessions.map((one) => one.ref.id).sort();
    expect(ids).toEqual([a.ref.id, b.ref.id].sort());
    /*
     * 目录**只给事实**：引用、状态、Run 数，加上 App 自己写下的那几样
     * 标记（标签、收藏、标题）。
     *
     * **没有正文。** 挡的是对话内容——从别的会话读到的话不该以指令
     * 身份进模型，目录更不该成为绕过那条的口子。标签和标题不在那条
     * 禁令里：模型写不了它们（见 `session/metadata`），而列表要靠它们
     * 才做得出来。这一栏是闭集，多出任何一样都要在这里过一遍眼。
     */
    for (const one of page.sessions) {
      expect(Object.keys(one).sort()).toEqual([
        "favorite",
        "ref",
        "runs",
        "state",
        "tags",
        "title",
      ]);
    }
    await second.shutdown();
  });

  it("已清除的不进目录——列出来会让人以为还开得了", async () => {
    const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const kept = await runtime.sessions.create();
    const gone = await runtime.sessions.create();
    await gone.purge(await gone.previewPurge());

    const ids = (await runtime.sessions.list()).sessions.map((one) => one.ref.id);
    expect(ids).toContain(kept.ref.id);
    expect(ids).not.toContain(gone.ref.id);
    await runtime.shutdown();
  });

  /*
   * 清除做到一半留下的墓碑也不该进目录。
   *
   * 清除是「先墓碑、再物理清除」两步。第二步失败（盘出错、进程挂掉）就会
   * 留下一条**内容已作废**的记录——它读不出来了，列出来只会让人以为还
   * 开得了。这条比「完整清除」更值得守：完整清除后文件本来就没了。
   */
  it("墓碑了但还没物理清除的，也不进目录", async () => {
    const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const kept = await runtime.sessions.create();
    const halfway = await runtime.sessions.create();

    // 只走第一步：打墓碑，不物理清除。
    const record = await hostRows(runtime).get({ kind: "sessions", id: halfway.ref.id });
    await hostRows(runtime).remove({
      kind: "sessions",
      id: halfway.ref.id,
      expectedVersion: record?.version ?? 0,
    });

    const ids = (await runtime.sessions.list()).sessions.map((one) => one.ref.id);
    expect(ids).toContain(kept.ref.id);
    expect(ids).not.toContain(halfway.ref.id);
    await runtime.shutdown();
  });

  it("分页：给了上限就只回那么多，还有下一页时给游标", async () => {
    const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    for (let i = 0; i < 5; i += 1) {
      await runtime.sessions.create();
    }
    const first = await runtime.sessions.list({ limit: 2 });
    expect(first.sessions).toHaveLength(2);
    expect(first.cursor).toBeDefined();

    const next = await runtime.sessions.list({ limit: 2, cursor: first.cursor as string });
    expect(next.sessions).toHaveLength(2);
    // 第二页不该重复第一页那两条。
    const firstIds = new Set(first.sessions.map((one) => one.ref.id));
    for (const one of next.sessions) {
      expect(firstIds.has(one.ref.id)).toBe(false);
    }
    await runtime.shutdown();
  });

  /*
   * 清除预览要说清「这一下会毁掉什么」。
   *
   * 只有 Run 数说不全：一次 Run 可能挂着几十份资源正文。而落盘的
   * Session 是**按密钥作废**的——毁了就再也读不出来，和删一条记录不同。
   */
  it("预览说得出 Run 数、资源份数和要不要毁钥，而且不含标题正文", async () => {
    const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const session = await runtime.sessions.create();
    const preview = await session.previewPurge();

    expect(preview.runs).toBe(0);
    expect(preview.resources).toBe(0);
    // 落盘的 Session 要毁钥。
    expect(preview.destroysKey).toBe(true);
    // 预览里**只有事实**，没有标题也没有正文。
    expect(Object.keys(preview).sort()).toEqual([
      "atVersion",
      "destroysKey",
      "resources",
      "runs",
      "sessionRef",
    ]);
    await runtime.shutdown();
  });

  it("临时 Session 没落盘，所以预览说不毁钥", async () => {
    const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const session = await runtime.sessions.create({ ephemeral: true });
    const preview = await session.previewPurge();
    expect(preview.destroysKey).toBe(false);
    await runtime.shutdown();
  });
});

const archivedRun = { kind: "run", id: "archived-history", revision: 1 } as const;
const archivedEvents = [{ type: "prompt", role: "user", text: "ARCHIVED PRIVATE HISTORY", atMs: 1 }, { type: "cancelled" }] as const;

it("archived history stays read-only across Node restart, with Session/App isolation and execution refused", async () => {
  const first = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
  const session = await first.sessions.create();
  await sessionCommands(session).adoptRun(archivedRun, archivedEvents);
  await session.archive();
  await first.shutdown();
  const host = createNodeHost({ storageRoot: root });
  let modelCalls = 0;
  host.prepareModelNetwork = async () => { modelCalls++; throw new Error("History must not dispatch a model"); };
  const second = await openForInspection({ app: MINE, host });
  try {
    const reopened = (await second.sessions.open(session.ref))!;
    const other = await second.sessions.create();
    await other.archive();
    const before = storeSnapshot(root);
    expect(await reopened.terminalRuns()).toEqual([archivedRun]);
    expect(await reopened.replay(archivedRun)).toEqual(archivedEvents);
    await expect(other.replay(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(other.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(reopened.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(reopened.startRun({ protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
      model: "unused", credentialRef: { kind: "credential", id: "unused", revision: 1 }, messages: [{ role: "user", text: "must not run" }] }))
      .rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(sessionCommands(reopened).acceptInjected({ envelope: { kind: "envelope", id: "denied", revision: 1 }, from: other.ref, text: "must not inject" }))
      .rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(reopened.fork({ inheritance: "none" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    // Archived history is readable and exportable without restoring it or writing anything.
    expect((await reopened.conversation()).turns.map(turn => turn.runRef)).toEqual([archivedRun]);
    expect((await reopened.exportPackage()).runs).toEqual([{ runId: archivedRun.id, events: archivedEvents }]);
    expect(reopened.state).toBe("archived");
    expect(storeSnapshot(root)).toEqual(before);
    expect(modelCalls).toBe(0);
  } finally { await second.shutdown(); }
  const foreign = await openForInspection({ app: THEIRS, host: createNodeHost({ storageRoot: root }) });
  try { expect(await foreign.sessions.open(session.ref)).toBeUndefined(); }
  finally { await foreign.shutdown(); }
});

for (const archived of [false, true]) it(`history reads still reject after Runtime shutdown (archived=${archived})`, async () => {
  const runtime = await openForInspection({ app: MINE, host: createNodeHost({ storageRoot: root }) });
  const session = await runtime.sessions.create();
  await sessionCommands(session).adoptRun(archivedRun, archivedEvents);
  if (archived) await session.archive();
  await runtime.shutdown();
  const before = storeSnapshot(root);
  await expect(session.terminalRuns()).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await expect(session.replay(archivedRun)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await expect(session.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  expect(storeSnapshot(root)).toEqual(before);
});

for (const method of ["terminalRuns", "replay"] as const) it(`archived ${method} cannot return after a concurrent purge`, async () => {
  const host = createNodeHost({ storageRoot: root });
  const runtime = await openForInspection({ app: MINE, host });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let enter!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  let reading: Promise<string> | undefined;
  try {
    const session = await runtime.sessions.create();
    await sessionCommands(session).adoptRun(archivedRun, archivedEvents);
    await session.archive();
    const preview = await session.previewPurge();
    const get = host.storage.get.bind(host.storage);
    let reads = 0;
    host.storage.get = async input => {
      const record = await get(input);
      // Hold the final real root read after the history was obtained. The captured generation must still reject it.
      if (input.kind.endsWith("~sessions") && input.id === session.ref.id && ++reads === 2) { enter(); await held; }
      return record;
    };
    reading = (method === "terminalRuns" ? session.terminalRuns() : session.replay(archivedRun))
      .then(() => "unexpected-history", (error: { code: string }) => error.code);
    await entered;
    await runtime.sessions.purge(preview);
    release();
    expect(await reading).toBe("SESSION_NOT_ACTIVE");
    await expect(session.terminalRuns()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(session.replay(archivedRun)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(await runtime.sessions.open(session.ref)).toBeUndefined();
  } finally { release(); await reading; await runtime.shutdown(); }
}, 10_000);
