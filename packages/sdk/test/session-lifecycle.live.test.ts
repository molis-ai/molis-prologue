import { createNodeHost } from "../src/node.js";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
} from "../src/index.js";

const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };
const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-session-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function allBytes(dir: string): string {
  let text = "";
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    text += entry.isDirectory() ? allBytes(path) : readFileSync(path, "latin1");
  }
  return text;
}

// 真实 Host 证据：真实磁盘、真实加密、真实跨实例。
describe("真实 Node Host 上的 Session 生命周期", () => {
  it("加密 Session 的正文在磁盘上是密文", async () => {
    const runtime = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await runtime.sessions.create();
    // sessionId 是这份加密体的内容——它不该以明文出现在盘上。
    expect(allBytes(root)).not.toContain(session.ref.id);
    // 但元数据里的状态是明文的，那是设计如此（只有正文加密）。
    const record = await runtime.store.get({ kind: "sessions", id: session.ref.id });
    expect(record?.hasSecureBody).toBe(true);
    await runtime.shutdown();
  });

  it("归档后换一个 Host 实例仍能按引用打开——这才叫跨重启", async () => {
    const first = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.archive();
    await first.shutdown();

    // 新实例 = 新进程的等价物，不共享任何内存状态。
    const second = await createRuntime({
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
    const first = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.purge(await session.previewPurge());
    await first.shutdown();

    const second = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    expect(await second.sessions.open(session.ref)).toBeUndefined();
    await second.shutdown();
  });

  it("同一个存储根，异应用打不开——看到的是「没有」", async () => {
    const host = createNodeHost({ storageRoot: root });
    const mine = await createRuntime({ app: MINE, host, require: ["storage"] });
    const theirs = await createRuntime({ app: THEIRS, host, require: ["storage"] });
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
    const first = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const a = await first.sessions.create();
    const b = await first.sessions.create();
    await first.shutdown();

    const second = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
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
    const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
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
    const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const kept = await runtime.sessions.create();
    const halfway = await runtime.sessions.create();

    // 只走第一步：打墓碑，不物理清除。
    const record = await runtime.store.get({ kind: "sessions", id: halfway.ref.id });
    await runtime.store.remove({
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
    const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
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
    const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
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
    const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
    const session = await runtime.sessions.create({ ephemeral: true });
    const preview = await session.previewPurge();
    expect(preview.destroysKey).toBe(false);
    await runtime.shutdown();
  });
});

const archivedRun = { kind: "run", id: "archived-history", revision: 1 } as const;
const archivedEvents = [{ type: "prompt", role: "user", text: "ARCHIVED PRIVATE HISTORY", atMs: 1 }, { type: "cancelled" }] as const;

it("archived history stays read-only across Node restart, with Session/App isolation and execution refused", async () => {
  const first = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
  const session = await first.sessions.create();
  await session.adoptRun(archivedRun, archivedEvents);
  await session.archive();
  await first.shutdown();
  const host = createNodeHost({ storageRoot: root });
  let modelCalls = 0;
  host.prepareModelNetwork = async () => { modelCalls++; throw new Error("History must not dispatch a model"); };
  const second = await createRuntime({ app: MINE, host });
  try {
    const reopened = (await second.sessions.open(session.ref))!;
    const other = await second.sessions.create();
    await other.archive();
    const before = allBytes(root);
    expect(await reopened.terminalRuns()).toEqual([archivedRun]);
    expect(await reopened.replay(archivedRun)).toEqual(archivedEvents);
    await expect(other.replay(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(other.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(reopened.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    await expect(reopened.startRun({ protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
      model: "unused", credentialRef: { kind: "credential", id: "unused", revision: 1 }, messages: [{ role: "user", text: "must not run" }] }))
      .rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(reopened.acceptInjected({ envelope: { kind: "envelope", id: "denied", revision: 1 }, from: other.ref, text: "must not inject" }))
      .rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(reopened.fork({ inheritance: "none" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(reopened.conversation()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(reopened.exportPackage()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(reopened.state).toBe("archived");
    expect(allBytes(root)).toBe(before);
    expect(modelCalls).toBe(0);
  } finally { await second.shutdown(); }
  const foreign = await createRuntime({ app: THEIRS, host: createNodeHost({ storageRoot: root }) });
  try { expect(await foreign.sessions.open(session.ref)).toBeUndefined(); }
  finally { await foreign.shutdown(); }
});

for (const archived of [false, true]) it(`history reads still reject after Runtime shutdown (archived=${archived})`, async () => {
  const runtime = await createRuntime({ app: MINE, host: createNodeHost({ storageRoot: root }) });
  const session = await runtime.sessions.create();
  await session.adoptRun(archivedRun, archivedEvents);
  if (archived) await session.archive();
  await runtime.shutdown();
  const before = allBytes(root);
  await expect(session.terminalRuns()).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await expect(session.replay(archivedRun)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await expect(session.readRunProgress(archivedRun)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  expect(allBytes(root)).toBe(before);
});

for (const method of ["terminalRuns", "replay"] as const) it(`archived ${method} cannot return after a concurrent purge`, async () => {
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: MINE, host });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let enter!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  let reading: Promise<string> | undefined;
  try {
    const session = await runtime.sessions.create();
    await session.adoptRun(archivedRun, archivedEvents);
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
