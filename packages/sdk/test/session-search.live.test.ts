import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ContextCompactor, type ModelEvent, type PrologueError, type Runtime, type Session } from "../src/index.js";
import { SESSION_SEARCH_MAX_EXCERPT_CHARS } from "../src/session/core/index.js";
import { SESSION_SEARCH_MAX_SESSIONS } from "../src/session/api/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

/** 模型把一句话分成几片流出来：每一片一帧，落进账就是几条 `text-delta`。 */
const saysInPieces = (...pieces: readonly string[]) => ({
  frames: [
    ...pieces.map((piece) => `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(piece)}}}]}\n`),
    "data: [DONE]\n",
  ],
});

/** 一个内存 Host 的 Runtime，模型说什么由脚本定。 */
async function ready(options: {
  readonly turns: readonly { frames: readonly string[] }[];
  readonly compactor?: ContextCompactor;
  readonly aboveTokens?: number;
} = { turns: [says("ok")] }): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: options.turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "export const a = 1;\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(options.aboveTokens === undefined
      ? {}
      : { config: { context: { compactAboveTokens: options.aboveTokens } } }),
    ...(options.compactor === undefined
      ? {}
      : {
          slots: {
            "context-compaction": {
              implementation: "test",
              version: "1.0.0",
              impl: options.compactor,
            },
          },
        }),
  });
}

/** 跑一轮，等它到终态，等账落下去。 */
async function turn(
  runtime: Runtime,
  session: Session,
  text: string,
): Promise<readonly ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text }],
    },
    agent: { idempotencyKey: `s-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  // 落盘是异步的。
  await new Promise((resolve) => setTimeout(resolve, 40));
  return seen;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("会话检索", () => {
  it("**人说的那句进了账**，所以搜得到", async () => {
    // 只记模型那半边的话，回放出来是一段自说自话，而人过几天最想
    // 找回来的恰恰是自己定下的那一句。
    const runtime = await ready();
    const session = await runtime.sessions.create();
    await turn(runtime, session, "命名一律用 kebab-case");

    const found = await runtime.sessions.search({ text: "kebab-case" });
    expect(found.hits.map((one) => one.role)).toContain("prompt");
    expect(found.hits[0]?.excerpt).toContain("kebab-case");
  }, 20_000);

  it("模型说过的话也搜得到，**命中指回具体的会话和事件序号**", async () => {
    const runtime = await ready({ turns: [says("回声：命名用 kebab-case")] });
    const session = await runtime.sessions.create();
    // 「回声」两边都说过，所以按角色筛掉一半才看得出筛没筛。
    await turn(runtime, session, "回声：定个规范");

    expect((await runtime.sessions.search({ text: "回声" })).hits).toHaveLength(2);
    const found = await runtime.sessions.search({ text: "回声", roles: ["assistant"] });
    expect(found.hits).toHaveLength(1);
    const hit = found.hits[0];
    expect(hit).toBeDefined();
    expect(hit?.session.id).toBe(session.ref.id);
    // 序号要真能跳回去：拿它去索引那本账，就是命中的那一条。
    const events = await session.replay(hit!.run);
    expect(events[hit!.seq]).toMatchObject({ type: "text-delta" });
    expect(JSON.stringify(events[hit!.seq])).toContain("回声");
    // 没跨片：开头和结尾落在同一条事件上。
    expect(hit!.endSeq).toBe(hit!.seq);
  }, 20_000);

  it("**压缩之后原文仍然搜得到**", async () => {
    /*
     * 这是这一册的完成判据。压缩换掉的是**下一次请求的前缀**，
     * 不是历史——事件账一条不删，所以模型现在看不见的那段，
     * 检索仍然到得了。
     */
    let compacted = 0;
    const runtime = await ready({
      // 同一次 Run 里多走几轮工具，前缀才长得到「有旧段可压」。
      turns: [READS, READS, READS, READS, READS, READS, READS, says("好的")],
      compactor: async () => {
        compacted += 1;
        return "前面聊过一些事";
      },
      aboveTokens: 1,
    });
    const session = await runtime.sessions.create();
    await turn(runtime, session, "第一轮：命名用 kebab-case");
    expect(compacted).toBeGreaterThan(0);

    const found = await runtime.sessions.search({ text: "kebab-case" });
    expect(found.hits.length).toBeGreaterThan(0);
    expect(found.hits.every((one) => one.session.id === session.ref.id)).toBe(true);
  }, 30_000);

  it("**归档的照搜得到**，已清除的搜不到", async () => {
    // 归档不是删除，而「找一段三天前的话」正是归档会话最常见的用途。
    const runtime = await ready();
    const kept = await runtime.sessions.create();
    await turn(runtime, kept, "归档前说过 sentinel-kept");
    await kept.archive();

    const gone = await runtime.sessions.create();
    await turn(runtime, gone, "清除前说过 sentinel-gone");
    await gone.purge(await gone.previewPurge());

    expect((await runtime.sessions.search({ text: "sentinel-kept" })).hits.length).toBe(1);
    expect((await runtime.sessions.search({ text: "sentinel-gone" })).hits).toEqual([]);
  }, 30_000);

  it("**点名了就只翻那几条**", async () => {
    const runtime = await ready();
    const one = await runtime.sessions.create();
    const two = await runtime.sessions.create();
    await turn(runtime, one, "两边都说了 shared-word");
    await turn(runtime, two, "两边都说了 shared-word");

    expect((await runtime.sessions.search({ text: "shared-word" })).hits).toHaveLength(2);
    const scoped = await runtime.sessions.search({ text: "shared-word", sessions: [two.ref] });
    expect(scoped.hits).toHaveLength(1);
    expect(scoped.hits[0]?.session.id).toBe(two.ref.id);
  }, 30_000);

  it("**有界**：命中到上限就说自己截断了", async () => {
    // 一份看起来完整、其实截断了的结果，会让人以为「只有这几条」。
    // 两条命中落在**同一本账**里：一条是人说的，一条是模型说的。
    const runtime = await ready({ turns: [says("bounded 也说一次")] });
    const session = await runtime.sessions.create();
    await turn(runtime, session, "bounded 说一次");

    const found = await runtime.sessions.search({ text: "bounded", limit: 1 });
    expect(found.hits).toHaveLength(1);
    expect(found.truncated).toBe(true);
    expect(found.truncatedBy).toBe("hits");
    const whole = await runtime.sessions.search({ text: "bounded" });
    expect(whole.truncated).toBe(false);
    expect(whole.truncatedBy).toBeUndefined();
  }, 30_000);

  it("摘录有上界，命中那一段还在里面", async () => {
    const filler = "填充".repeat(400);
    const runtime = await ready();
    const session = await runtime.sessions.create();
    await turn(runtime, session, `${filler}NeedleHere${filler}`);

    const hit = (await runtime.sessions.search({ text: "needlehere" })).hits[0];
    expect(hit?.excerpt.length).toBeLessThanOrEqual(SESSION_SEARCH_MAX_EXCERPT_CHARS + 2);
    // **回给人看的是他当时写下的样子**，不是小写化那一份。
    expect(hit?.excerpt).toContain("NeedleHere");
  }, 20_000);

  it("**只要调用过工具的那几本账**", async () => {
    const runtime = await ready({ turns: [READS, says("toolfilter 完事")] });
    const plain = await ready({ turns: [says("toolfilter 没动工具")] });
    const withTool = await runtime.sessions.create();
    const without = await plain.sessions.create();
    await turn(runtime, withTool, "toolfilter 这一轮会读文件");
    await turn(plain, without, "toolfilter 这一轮不读");

    expect((await runtime.sessions.search({ text: "toolfilter" })).hits.length).toBeGreaterThan(0);
    expect(
      (await plain.sessions.search({ text: "toolfilter", withToolCalls: true })).hits,
    ).toEqual([]);
    expect(
      (await runtime.sessions.search({ text: "toolfilter", withToolCalls: true })).hits.length,
    ).toBeGreaterThan(0);
  }, 30_000);

  it("**搜不到就是搜不到**", async () => {
    // 不退回去搜网，也不让模型「回忆」一段。
    const runtime = await ready();
    const session = await runtime.sessions.create();
    await turn(runtime, session, "说过的话");

    const found = await runtime.sessions.search({ text: "从来没说过的话" });
    expect(found.hits).toEqual([]);
    expect(found.unreadable).toEqual([]);
    expect(found.truncated).toBe(false);
    // 「扫了没命中」：扫过的那一条报得出来。
    expect(found.scannedSessions).toBe(1);
  }, 20_000);

  it("**可取消**，而且取消这件事说得出来", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create();
    await turn(runtime, session, "cancelme 一次");

    const found = await runtime.sessions.search(
      { text: "cancelme" },
      { cancelled: () => true },
    );
    expect(found.cancelled).toBe(true);
    expect(found.hits).toEqual([]);
  }, 20_000);

  it("**空查询报错**，不回一份「全都命中」", async () => {
    const runtime = await ready();
    expect((await failure(() => runtime.sessions.search({ text: "" }))).code).toBe(
      "SESSION_SEARCH_QUERY_INVALID",
    );
  });

  it("默认不区分大小写；要区分就说一声", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create();
    await turn(runtime, session, "KebabCase 是这么写的");

    expect((await runtime.sessions.search({ text: "KEBABCASE" })).hits).toHaveLength(1);
    expect(
      (await runtime.sessions.search({ text: "KEBABCASE", caseSensitive: true })).hits,
    ).toEqual([]);
  }, 20_000);

  it("**读不出来的那条列进 `unreadable`**，不当成「没命中」", async () => {
    /*
     * 两者在观感上一模一样，而前者的正文可能正是人要找的东西。
     */
    const base = createMemoryHost({
      script: { turns: [{ frames: says("ok").frames }] },
      files: {},
    } as never);
    let breakReads = false;
    const runtime = await createRuntime({
      app: APP,
      host: {
        ...base,
        storage: {
          get: (i: never) => base.storage.get(i),
          list: (i: never) => base.storage.list(i),
          commit: (i: never) => base.storage.commit(i),
          commitBatch: (i: never) => base.storage.commitBatch(i),
          remove: (i: never) => base.storage.remove(i),
          purge: (i: never) => base.storage.purge(i),
          discard: (i: never) => base.storage.discard(i),
          readSecure: async (input: { kind: string; id: string }) => {
            if (breakReads && input.kind.endsWith("runs")) {
              throw new Error("this ledger cannot be decrypted");
            }
            return base.storage.readSecure(input as never);
          },
        },
      } as never,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const session = await runtime.sessions.create();
    await turn(runtime, session, "unreadable 那条");

    breakReads = true;
    const found = await runtime.sessions.search({ text: "unreadable" });
    expect(found.hits).toEqual([]);
    expect(found.unreadable.map((one) => one.session.id)).toEqual([session.ref.id]);
    // 读不出来的那条**不算扫过**。
    expect(found.scannedSessions).toBe(0);
  }, 20_000);

  it("**重启之后仍然搜得到重启前的会话**", async () => {
    const storageRoot = mkdtempSync(join(tmpdir(), "search-restart-"));
    const project = mkdtempSync(join(tmpdir(), "search-proj-"));
    try {
      const first = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot }),
        network: { model: true },
      });
      const session = await first.sessions.create();
      const cred = await first.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const run = await session.startRun({
        protocol: "openai-compatible",
        endpoint: "https://127.0.0.1:1/v1",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "重启前说的 persisted-word" }],
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve();
          }
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      await first.shutdown();

      // 换一个 Runtime，同一个落盘位置。
      const second = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot }),
        network: { model: true },
      });
      const found = await second.sessions.search({ text: "persisted-word" });
      expect(found.hits.map((one) => one.session.id)).toEqual([session.ref.id]);
      expect(found.hits[0]?.excerpt).toContain("persisted-word");
    } finally {
      for (const dir of [storageRoot, project]) rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("**一句话被流式切成几片也搜得到**，命中指回开头和结尾那两片", async () => {
    // 逐片比的话，跨片的那句话永远搜不到——而它和一整条写进去的话没有区别。
    const runtime = await ready({ turns: [saysInPieces("命名一律用 keb", "ab-c", "ase 写")] });
    const session = await runtime.sessions.create();
    await turn(runtime, session, "定个规范");

    const found = await runtime.sessions.search({ text: "kebab-case", roles: ["assistant"] });
    expect(found.hits).toHaveLength(1);
    const hit = found.hits[0]!;
    expect(hit.excerpt).toContain("kebab-case");
    const events = await session.replay(hit.run);
    expect(events[hit.seq]).toMatchObject({ type: "text-delta", text: "命名一律用 keb" });
    expect(events[hit.endSeq]).toMatchObject({ type: "text-delta", text: "ase 写" });
  }, 20_000);

  it("**点名就按 id 直接读**，不翻会话表", async () => {
    // 先翻表再过滤的话，排在上限之后的点名会话会被静默跳过。
    const base = createMemoryHost({ script: { turns: [{ frames: says("ok").frames }] }, files: {} } as never);
    let sessionLists = 0;
    const runtime = await createRuntime({
      app: APP,
      host: {
        ...base,
        storage: {
          get: (i: never) => base.storage.get(i),
          list: (input: { kind: string }) => {
            if (input.kind.endsWith("sessions")) sessionLists += 1;
            return base.storage.list(input as never);
          },
          commit: (i: never) => base.storage.commit(i),
          commitBatch: (i: never) => base.storage.commitBatch(i),
          remove: (i: never) => base.storage.remove(i),
          purge: (i: never) => base.storage.purge(i),
          discard: (i: never) => base.storage.discard(i),
          readSecure: (i: never) => base.storage.readSecure(i),
        },
      } as never,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const named = await runtime.sessions.create();
    await turn(runtime, named, "named-only 说过");
    await runtime.sessions.create();

    sessionLists = 0;
    const found = await runtime.sessions.search({ text: "named-only", sessions: [named.ref, named.ref] });
    expect(sessionLists).toBe(0);
    expect(found.hits.map((one) => one.session.id)).toEqual([named.ref.id]);
    // 点名两次也只扫一次。
    expect(found.scannedSessions).toBe(1);
  }, 20_000);

  it("**会话多过上限就说出来**；点名的那条照样搜得到", async () => {
    const runtime = await ready();
    const sessions: Session[] = [];
    for (let i = 0; i <= SESSION_SEARCH_MAX_SESSIONS; i += 1) sessions.push(await runtime.sessions.create());

    const listed = await runtime.sessions.search({ text: "anything" });
    expect(listed.truncated).toBe(true);
    expect(listed.truncatedBy).toBe("sessions");
    expect(listed.scannedSessions).toBe(SESSION_SEARCH_MAX_SESSIONS);

    const last = sessions.at(-1)!;
    const named = await runtime.sessions.search({ text: "anything", sessions: [last.ref] });
    expect(named.truncated).toBe(false);
    expect(named.scannedSessions).toBe(1);
  }, 60_000);

  it("**点名超过上限直接报错**，不悄悄只翻前面那些", async () => {
    const runtime = await ready();
    const tooMany = Array.from({ length: SESSION_SEARCH_MAX_SESSIONS + 1 }, (_, i) => ({ kind: "session" as const, id: `s-${i}`, revision: 1 as const }));
    expect((await failure(() => runtime.sessions.search({ text: "x", sessions: tooMany as never }))).code).toBe(
      "SESSION_SEARCH_QUERY_INVALID",
    );
  });
});
