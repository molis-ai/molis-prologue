import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PrologueError,
  planRewind,
  type RewindPlan,
  type Runtime,
  type Session,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 先读一遍——「凭记忆改文件」那道门在这儿挡着。 */
const reads = (path: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"r1","function":{"name":"read","arguments":${JSON.stringify(
      JSON.stringify({ path }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

/** 让模型写一个文件，然后收工。 */
const writes = (path: string, text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
      JSON.stringify({ path, text }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});
const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

async function ready(turns: readonly { frames: readonly string[] }[]) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "一\n", "b.ts": "壹\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] }],
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  return { runtime, rootRef: grant.ref, session };
}

async function turn(
  runtime: Runtime,
  session: Session,
  rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"],
  text: string,
): Promise<readonly ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text }],
    },
    agent: { idempotencyKey: `rw-${Math.random()}`.replace(".", "-"), mode: "build" },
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
  return seen;
}

/** 盘上现在是什么。检查点回没回去，看它。 */
async function onDisk(
  runtime: Runtime,
  rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"],
  path: string,
): Promise<string> {
  const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
  return (await reader.read({ path })).text;
}

/** Host 算的摘要。预览给的是它，不是正文。 */
async function digestOf(
  runtime: Runtime,
  rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"],
  path: string,
): Promise<string> {
  const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
  return (await reader.read({ path })).digest;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 第一轮那条用户消息在账上的位置。 */
async function firstPrompt(session: Session) {
  const runs = await session.terminalRuns();
  const events = await session.replay(runs[0]!);
  const seq = events.findIndex((one) => one.type === "prompt" && one.role === "user");
  return { run: runs[0]!, seq };
}

describe("按消息回退", () => {
  it("**视野截到那一条，工作区也真的回到那一版**", async () => {
    // 这是这一册的完成判据：两样一起回，不是只回一半。
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("改好了"),
      reads("a.ts"),
      writes("a.ts", "三\n"),
      says("又改了"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");
    await turn(runtime, session, rootRef, "第二轮：改成三");
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("三\n");

    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    expect(plan.droppedRuns).toBe(1);
    expect(plan.droppedMessages).toBeGreaterThan(0);
    // 预览说清了会恢复哪个文件、以及那一版和现在**不是同一份**。
    expect(plan.files.map((one) => one.path)).toEqual(["a.ts"]);
    expect(plan.files[0]?.restored).not.toBe(plan.files[0]?.current);

    const receipt = await runtime.sessions.rewind({ session, rootRef, plan });
    // 工作区回到那一刻，而且落成的正是预览说的那一份。
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("一\n");
    expect(await digestOf(runtime, rootRef, "a.ts")).toBe(plan.files[0]?.restored);
    expect(receipt.restored).toEqual(["a.ts"]);
    // The caller opening stays at the anchor; automatic Context and later conversation are not part of this view.
    expect(receipt.view).toEqual([
      { role: "user", text: "第一轮：改成二" },
    ]);
    expect(receipt.view.some((one) => one.text.includes("第二轮"))).toBe(false);
    expect(receipt.view.some((one) => one.role === "assistant")).toBe(false);
  }, 30_000);

  it("**改过好几次的文件回到最早那一版**，不是上一次改动之前那一版", async () => {
    /*
     * 一个检查点只盖它那一次改动碰过的路径。只回最早那一个的话，
     * 后面几次改过的文件会原封不动留在盘上。
     */
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
      reads("a.ts"),
      writes("a.ts", "三\n"),
      says("好"),
      reads("a.ts"),
      writes("a.ts", "四\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮");
    await turn(runtime, session, rootRef, "第二轮");
    await turn(runtime, session, rootRef, "第三轮");

    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    expect(plan.checkpoints.length).toBe(3);
    await runtime.sessions.rewind({ session, rootRef, plan });
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("一\n");
  }, 40_000);

  it("**几个文件都回**，不是只回最后碰过的那个", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
      reads("b.ts"),
      writes("b.ts", "贰\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮");
    await turn(runtime, session, rootRef, "第二轮");

    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    expect(plan.files.map((one) => one.path).sort()).toEqual(["a.ts", "b.ts"]);
    await runtime.sessions.rewind({ session, rootRef, plan });
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("一\n");
    expect(await onDisk(runtime, rootRef, "b.ts")).toBe("壹\n");
  }, 40_000);

  it("**那一刻之前的改动留着**，回退不是「全部推倒」", async () => {
    /*
     * 回到第二条消息，第一轮干的事就该原样留着——它在人要回到的那一刻
     * 之前，是既成事实。连它一起推掉，人会以为自己只撤了最近一轮。
     */
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
      reads("a.ts"),
      writes("a.ts", "三\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");
    await turn(runtime, session, rootRef, "第二轮：改成三");

    // 这次回到**第二条**用户消息，不是第一条。
    const runs = await session.terminalRuns();
    const events = await session.replay(runs[1]!);
    const seq = events.findIndex((one) => one.type === "prompt" && one.role === "user");
    const plan = await runtime.sessions.previewRewind({
      session,
      rootRef,
      to: { run: runs[1]!, seq },
    });
    await runtime.sessions.rewind({ session, rootRef, plan });

    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("二\n");
    // 视野留到第二条那里，两条都还在。
    expect(plan.view.map((one) => one.text)).toContain("第一轮：改成二");
    expect(plan.view.map((one) => one.text)).toContain("第二轮：改成三");
  }, 40_000);

  it("**App 自己改的不碰**：那不是这场对话的一部分", async () => {
    /*
     * 不属于任何一次 Run 的检查点是人手工改的。把它们一起推掉是另一
     * 回事——人按的是「撤掉刚才那几轮对话」，不是「把我自己改的也扔了」。
     */
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");

    // 一次**不在任何 Run 里**的改动：App 自己动手。
    const byHand = runtime.createMutator({
      rootRef,
      mode: "build",
      sessionId: session.ref.id,
    });
    const plan0 = await byHand.preparePatch({ path: "b.ts", nextText: "人改的\n" });
    await byHand.applyPatch(plan0, await runtime.readClock());

    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    expect(plan.files.map((one) => one.path)).toEqual(["a.ts"]);
    await runtime.sessions.rewind({ session, rootRef, plan });

    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("一\n");
    // 人自己改的那一份原样留着。
    expect(await onDisk(runtime, rootRef, "b.ts")).toBe("人改的\n");
  }, 40_000);

  it("**预览零写入**", async () => {
    // 确认前取消，盘上什么都不该变。
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮");
    const to = await firstPrompt(session);
    await runtime.sessions.previewRewind({ session, rootRef, to });
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("二\n");
    expect(await session.rewinds()).toEqual([]);
  }, 30_000);

  it("**只能选用户消息**", async () => {
    /*
     * 选在模型说到一半的地方，回退之后那一轮就成了「问了一半」——
     * 下一次请求会带着一个没有对应提问的半截回答。
     */
    const { runtime, rootRef, session } = await ready([says("我说的话")]);
    await turn(runtime, session, rootRef, "第一轮");
    const runs = await session.terminalRuns();
    const events = await session.replay(runs[0]!);
    const said = events.findIndex((one) => one.type === "text-delta");
    expect(said).toBeGreaterThan(0);

    expect(
      (
        await failure(() =>
          runtime.sessions.previewRewind({ session, rootRef, to: { run: runs[0]!, seq: said } }),
        )
      ).code,
    ).toBe("SESSION_REWIND_TARGET_INVALID");
  }, 30_000);

  it("不是这条会话的 Run 也拒绝", async () => {
    const { runtime, rootRef, session } = await ready([says("好")]);
    await turn(runtime, session, rootRef, "第一轮");
    const other = await runtime.sessions.create();
    const to = await firstPrompt(session);
    expect(
      (await failure(() => runtime.sessions.previewRewind({ session: other, rootRef, to }))).code,
    ).toBe("SESSION_REWIND_TARGET_INVALID");
  }, 30_000);

  it("**检查点已经不在就整体失败**，不做「只回对话不回文件」", async () => {
    /*
     * 只回对话会让模型对着不存在的代码说话，而它自己完全看不出这件事。
     */
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮");
    const to = await firstPrompt(session);
    const mutator = runtime.createMutator({ rootRef, sessionId: session.ref.id });
    const held = await mutator.checkpoints(session.ref.id);
    expect(held.length).toBeGreaterThan(0);

    // 排计划这一步就要失败：预览取不到 = 这一次回不成。
    const broken = {
      ...mutator,
      checkpoints: (sessionId?: string) => mutator.checkpoints(sessionId),
      previewRewind: async (): Promise<never> => {
        throw new Error("that checkpoint is gone");
      },
      rewind: async (): Promise<never> => {
        throw new Error("nothing should get this far");
      },
    };
    await expect(
      planRewind({
        ledgers: [{ run: to.run, events: await session.replay(to.run) }],
        sessionId: session.ref.id,
        target: to,
        workspace: broken,
      }),
    ).rejects.toThrow();
    // 盘上一个字节都没动。
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("二\n");
  }, 30_000);

  it("**事件账不删**；回退本身记下来了", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
      says("再说一句"),
    ]);
    await turn(runtime, session, rootRef, "第一轮");
    await turn(runtime, session, rootRef, "第二轮");
    const before = (await session.terminalRuns()).length;

    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    await runtime.sessions.rewind({ session, rootRef, plan });

    // 账一本都没少，第二轮那本仍然回放得出来。
    const runs = await session.terminalRuns();
    expect(runs).toHaveLength(before);
    const second = await session.replay(runs[1]!);
    expect(JSON.stringify(second)).toContain("第二轮");

    // 删的是视野，而「这里回退过」记着——它正是「视野为什么比账短」的答案。
    const noted = await session.rewinds();
    expect(noted).toHaveLength(1);
    expect(noted[0]?.runId).toBe(to.run.id);
    expect(noted[0]?.restored).toEqual(["a.ts"]);
  }, 40_000);

  it("回退之后接着跑，模型看到的就是截过的那一段", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("第一轮的回答"),
      says("第二轮的回答"),
      says("重来一次的回答"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");
    await turn(runtime, session, rootRef, "第二轮：走错方向了");

    const to = await firstPrompt(session);
    const plan: RewindPlan = await runtime.sessions.previewRewind({ session, rootRef, to });
    const receipt = await runtime.sessions.rewind({ session, rootRef, plan });

    // 拿回执里那段视野去开下一轮——「走错方向了」不在里面。
    const text = receipt.view.map((one) => one.text).join("\n");
    expect(text).toContain("第一轮：改成二");
    expect(text).not.toContain("走错方向了");
  }, 40_000);
  it("`conversation-only` 只把视野拿回去，工作区不碰、不要根；回退照样记下", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("改好了"),
      says("第二轮"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");
    await turn(runtime, session, rootRef, "第二轮：随便聊");
    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, to, scope: "conversation-only" });
    expect(plan).toMatchObject({ scope: "conversation-only", droppedRuns: 1, files: [], checkpoints: [] });
    const receipt = await runtime.sessions.rewind({ session, plan });
    expect(receipt.restored).toEqual([]);
    expect(receipt.view).toEqual([{ role: "user", text: "第一轮：改成二" }]);
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("二\n");
    expect(await session.rewinds()).toMatchObject([{ runId: to.run.id, restored: [] }]);
  }, 40_000);

  it("预览之后文件又被改过：缺省报 CHECKPOINT_STALE 零写入；显式 `force` 才照样回", async () => {
    const { runtime, rootRef, session } = await ready([
      reads("a.ts"),
      writes("a.ts", "二\n"),
      says("好"),
    ]);
    await turn(runtime, session, rootRef, "第一轮：改成二");
    const to = await firstPrompt(session);
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to });
    const byHand = runtime.createMutator({ rootRef, mode: "build", sessionId: session.ref.id });
    const later = await byHand.preparePatch({ path: "a.ts", nextText: "预览之后改的\n" });
    await byHand.applyPatch(later, await runtime.readClock());
    expect((await failure(() => runtime.sessions.rewind({ session, rootRef, plan }))).code).toBe("CHECKPOINT_STALE");
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("预览之后改的\n");
    expect(await session.rewinds()).toEqual([]);
    const receipt = await runtime.sessions.rewind({ session, rootRef, plan, force: true });
    expect(receipt.restored).toEqual(["a.ts"]);
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("一\n");
  }, 40_000);
});

it("refuses a previously issued rewind after another handle archives, before mutating files", async () => {
  const { runtime, rootRef, session } = await ready([reads("a.ts"), writes("a.ts", "kept\n"), says("ok")]);
  try {
    await turn(runtime, session, rootRef, "keep this content");
    const plan = await runtime.sessions.previewRewind({ session, rootRef, to: await firstPrompt(session) });
    expect(plan.files.map(f => f.path)).toEqual(["a.ts"]);
    await (await runtime.sessions.open(session.ref))!.archive();
    await expect(runtime.sessions.rewind({ session, rootRef, plan, force: true })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(await onDisk(runtime, rootRef, "a.ts")).toBe("kept\n");
    expect(await session.rewinds()).toEqual([]);
  } finally { await runtime.shutdown(); }
});
