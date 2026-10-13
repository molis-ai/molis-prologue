import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const ROLES = [
  { id: "reviewer", name: "Reviewer", role: "reads and comments" },
  { id: "writer", name: "Writer", role: "edits files" },
  { id: "tester", name: "Tester", role: "runs checks" },
] as const;

/** 父亲派一个人出去。 */
const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

/** 谁说一句话。孩子那一轮和父亲收尾那一轮都用它。 */
const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
      text,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

interface Ran {
  readonly runtime: Runtime;
  readonly events: readonly ModelEvent[];
  /** 这次 Run 的幂等键。登记表上的 `parent` 就是它。 */
  readonly parent: string;
}

/**
 * 起一台 Runtime，登记三个角色，按脚本跑一次 Run。
 *
 * **不在这里关门**：`shutdown` 会把还开着的孩子掐掉，而这一刀要看的
 * 正是登记表上那几条——关了再看就分不清「本来是什么样」和「关门改成
 * 了什么样」。
 */
async function run(turns: readonly { frames: readonly string[] }[]): Promise<Ran> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      network: { model: true },
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "src/a.ts": "original\n" },
    }),
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  for (const one of ROLES) {
    const made = runtime.characters.create({ ...one, version: 1 });
    runtime.characters.publish(made.ref);
  }
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const parent = `visible-${Math.random()}`;
  const { run: started } = await runtime.startAgentRun({
    ...(await bound(runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "get a few people on this" }],
    },
    agent: { idempotencyKey: parent, mode: "build" },
  });

  const events: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      events.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { runtime, events, parent };
}

/** 派三个不同角色出去，一个接一个。 */
function threeOut(): readonly { frames: readonly string[] }[] {
  return [
    dispatch({ instruction: "look", idempotencyKey: "k1", tools: [], character: "reviewer@1" }),
    says("looked"),
    dispatch({ instruction: "edit", idempotencyKey: "k2", tools: [], character: "writer@1" }),
    says("edited"),
    dispatch({ instruction: "check", idempotencyKey: "k3", tools: [], character: "tester@1" }),
    says("checked"),
    says("all done"),
  ];
}

describe("App 看得见派出去的那几个子 Agent", () => {
  it("**派了三个角色出去，外面就列得出三条，而且认得出谁是谁**", async () => {
    const { runtime, parent, events } = await run(threeOut());
    expect(events.at(-1)?.type).toBe("completed");

    const listed = runtime.subagents.list();
    expect(listed).toHaveLength(3);
    /*
     * 三条各带自己那份角色。**这才是「认得出谁是谁」**——只数出三条
     * 的话，外面看到的是三个长得一样的子运行，而人要的正是「谁在跑」。
     */
    expect(listed.map((one) => one.character?.id)).toEqual([
      "reviewer@1",
      "writer@1",
      "tester@1",
    ]);
    // 分得出是哪次 Run 派的。登记表是 Runtime 级的，所以这条不能少。
    expect(new Set(listed.map((one) => one.parent))).toEqual(new Set([parent]));
    expect(listed.every((one) => one.parentSession.kind === "session")).toBe(true);
    expect(listed.every((one) => one.parentRun.kind === "run")).toBe(true);
    // 按引用也拿得到同一条。
    const first = listed[0]!;
    expect(runtime.subagents.get(first.ref)?.character?.id).toBe("reviewer@1");
    await runtime.shutdown();
  });

  it("**起停各有一条事件，不必轮询登记表**", async () => {
    const { runtime, events } = await run(threeOut());
    const started = events.filter((one) => one.type === "subagent-started");
    const ended = events.filter((one) => one.type === "subagent-ended");
    expect(started).toHaveLength(3);
    expect(ended).toHaveLength(3);

    // 事件上的引用和登记表上的对得上——否则 App 拿事件里那个 ref 去
    // 掐人会掐空。
    const listed = runtime.subagents.list().map((one) => one.ref.id);
    expect(started.map((one) => (one as { ref: { id: string } }).ref.id).sort()).toEqual(
      [...listed].sort(),
    );
    expect(
      started.map((one) => (one as { character?: string }).character),
    ).toEqual(["reviewer@1", "writer@1", "tester@1"]);
    // 都是走完的，所以三条终态都说 completed。
    expect(ended.map((one) => (one as { state: string }).state)).toEqual([
      "completed",
      "completed",
      "completed",
    ]);
    await runtime.shutdown();
  });

  it("**不点名角色时事件上就没有角色**，不凭空编一个", async () => {
    const { runtime, events } = await run([
      dispatch({ instruction: "look", idempotencyKey: "k1", tools: [] }),
      says("looked"),
      says("done"),
    ]);
    const started = events.filter((one) => one.type === "subagent-started");
    expect(started).toHaveLength(1);
    expect((started[0] as { character?: string }).character).toBeUndefined();
    expect(runtime.subagents.list()[0]?.character).toBeUndefined();
    await runtime.shutdown();
  });

  it("**同一个键派两次只有一个孩子，事件也只有一条**", async () => {
    /*
     * 幂等键说的就是这件事：第二次拿回同一个把手，**没有第二次执行**。
     *
     * 事件得跟着这条走——第二次也发一条「起来了」的话，外面那张列表
     * 上会多出一个并不存在的孩子，而它永远不会「结束」。
     */
    const { runtime, events } = await run([
      dispatch({ instruction: "look", idempotencyKey: "same", tools: [], character: "reviewer@1" }),
      says("looked"),
      // 第二次同一个键。**后台派出**——前台那条会等一个永不到来的结果，
      // 那是另一件事（见分册「还缺什么」）。
      dispatch({
        instruction: "look",
        idempotencyKey: "same",
        tools: [],
        character: "reviewer@1",
        background: true,
      }),
      says("done"),
    ]);
    expect(events.at(-1)?.type).toBe("completed");
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(events.filter((one) => one.type === "subagent-started")).toHaveLength(1);
    expect(events.filter((one) => one.type === "subagent-ended")).toHaveLength(1);
    await runtime.shutdown();
  });

  it("**孩子挂了也发终态事件**，不是只在成功那一支发", async () => {
    /*
     * 只在成功那一支发的话，一个挂掉的孩子在外面看来等于从没结束——
     * 那张卡片会一直转，而人只能自己猜它是不是死了。
     *
     * 造法：脚本只给父亲派出那一轮，孩子那一轮线上没有下文。
     */
    const { runtime, events } = await run([
      dispatch({ instruction: "look", idempotencyKey: "k1", tools: [], character: "reviewer@1" }),
    ]);
    const ended = events.filter((one) => one.type === "subagent-ended");
    expect(ended).toHaveLength(1);
    expect((ended[0] as { state: string }).state).toBe("failed");
    // 登记表上也是这个状态，不是还挂在「跑着」。
    expect(runtime.subagents.list()[0]?.state).toBe("failed");
    await runtime.shutdown();
  });

  it("**掐一个已经走完的不是错误**，而且掐的是同一本登记表", async () => {
    const { runtime } = await run(threeOut());
    const one = runtime.subagents.list()[1]!;
    expect(one.state).toBe("completed");
    await runtime.subagents.cancel(one.ref);
    // 已经完成的没被改写成「取消」——那会让回头看的人以为有人掐过它。
    expect(runtime.subagents.get(one.ref)?.state).toBe("completed");
    await runtime.shutdown();
  });
});
