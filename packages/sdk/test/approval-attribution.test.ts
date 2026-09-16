import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** anthropic 那条线上的一次工具调用。 */
function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        input,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string) {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

function terminal(seen: readonly ModelEvent[]): ModelEvent | undefined {
  return seen.find(
    (one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled",
  );
}

/**
 * 起一台 Runtime，登记三个角色，**见一笔待批就点允许**。
 *
 * 点允许是为了让循环接着往下走到下一笔——这一刀要看的是那几笔各自
 * 记着谁，所以得让它们都发生。
 */
async function running(input: {
  readonly script: { readonly turns: readonly { readonly frames: readonly string[] }[] };
  /** 这一次绑哪个角色。不给就是不绑。 */
  readonly character?: "planner" | "builder" | "reviewer";
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      network: { model: true },
      script: input.script,
      files: { "a.ts": "export const a = 1;\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    // 动外界的一律问人。**接管本身也是动外界**，所以它也会问——那一笔
    // 记的该是**交出去的那个人**，换人是在它之后才发生的。
    rules: [{ source: "user", effect: "ask", match: { what: "tool" as const } }],
  });
  const refs = {
    planner: runtime.characters.create({
      id: "planner",
      version: 1,
      name: "Planner",
      role: "writes the plan first",
      tools: ["write", "hand-off"],
    }).ref,
    builder: runtime.characters.create({
      id: "builder",
      version: 1,
      name: "Builder",
      role: "changes the code",
      // **`read` 是它真的要用的那一样**：改已有文件先得读过当前这一版，
      // 下面脚本第三步就是那一下。档案里不给，这一轮送给模型的名单里
      // 就没有它，而模型点了一个没送出去的名字——那是一次协议违规，
      // 不是「权限差一点」。
      tools: ["write", "hand-off", "read"],
    }).ref,
    reviewer: runtime.characters.create({
      id: "reviewer",
      version: 1,
      name: "Reviewer",
      role: "checks the change",
      tools: ["write"],
    }).ref,
  };
  for (const ref of Object.values(refs)) {
    runtime.characters.publish(ref);
  }

  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const asked: Awaiting[] = [];
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "get this done" }],
    },
    agent: {
      idempotencyKey: `attr-${Math.random()}`,
      mode: "build",
      ...(input.character === undefined ? {} : { characterRef: refs[input.character] }),
    },
  });
  run.subscribe((event) => {
    seen.push(event);
    if (event.type !== "awaiting-approval") {
      return;
    }
    asked.push(event);
    void (async () => {
      const now = await runtime.readClock();
      await runtime.effects.pendings.answer(
        event.pendingRef,
        { kind: "effect-approval", answer: "allow" },
        now,
      );
    })();
  });
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (terminal(seen) !== undefined) {
        clearInterval(timer);
        resolve();
      }
    }, 5);
  });
  return { runtime, host, seen, asked, terminal: terminal(seen) };
}

describe("一次审批说得出是谁在要", () => {
  it("**三个角色各要一次，那三笔分得清哪笔是谁的**", async () => {
    /*
     * 没有这一项，人看到的是三条一模一样的「有个东西想写文件」——而
     * 「Reviewer 想写文件」本身就是拒绝的理由，「Builder 想写文件」
     * 不是。
     *
     * 接管夹在中间是要紧的：归属要是在开跑那一刻冻住，后面两个角色
     * 要的那几笔都会记着 Planner 的名字。
     */
    const { asked, terminal: end } = await running({
      character: "planner",
      script: {
        turns: [
          callTool("c1", "write", { path: "plan.md", text: "1. do it\n" }),
          callTool("c2", "hand-off", { character: "builder@1", why: "code it" }),
          // 改已有文件要先读过当前这一版，而那道检查排在问人之前。
          callTool("c3", "read", { path: "a.ts" }),
          callTool("c4", "write", { path: "a.ts", text: "export const a = 2;\n" }),
          callTool("c5", "hand-off", { character: "reviewer@1", why: "check it" }),
          callTool("c6", "write", { path: "notes.md", text: "looks fine\n" }),
          say("done"),
        ],
      },
    });
    expect(end?.type).toBe("completed");
    expect(asked.map((one) => one.character)).toEqual([
      // Planner 写计划。
      "planner@1",
      // **交出去这一笔仍是 Planner 要的**：换人在它之后。
      "planner@1",
      // 换完了，接着写的是 Builder。
      "builder@1",
      "builder@1",
      // 再换一次。
      "reviewer@1",
    ]);
  });

  it("不绑档案就是**没有人**，不编一个名字", async () => {
    /*
     * 默认执行者不是一份隐形档案。凭空写个名字进去，等于替 App 认了
     * 一个它从没登记过的角色——而人是照着这个名字点头的。
     */
    const { asked } = await running({
      script: {
        turns: [callTool("c1", "write", { path: "fresh.md", text: "x\n" }), say("done")],
      },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.character).toBeUndefined();
    // 该有的仍然有：这一条不是「事件变空了」。
    expect(asked[0]?.why.length).toBeGreaterThan(0);
  });
});

/** 一直问到拿到东西为止。**给个死线**，别把超时熬成 flaky。 */
async function until<T>(get: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 3_000;
  for (;;) {
    const got = await get();
    if (got !== undefined) {
      return got;
    }
    if (Date.now() > deadline) {
      throw new Error("that pending never showed up");
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}

/** 起一台空台子：角色都登记好，规则是「动外界一律问」。 */
async function stand(host: ReturnType<typeof createMemoryHost>) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "ask", match: { what: "tool" as const } }],
  });
  const reviewer = runtime.characters.create({
    id: "reviewer",
    version: 1,
    name: "Reviewer",
    role: "checks the change",
    tools: ["write"],
  });
  runtime.characters.publish(reviewer.ref);
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, reviewer, cred, grant };
}

describe("父 Run 的事件流之外，那笔待批也说得出是谁在要", () => {
  it("**子 Agent 那笔带的是它自己那份角色，不是父亲的**", async () => {
    /*
     * 孩子的审批落在**它自己那条 Run** 上，父 Run 的事件流里没有这一
     * 条。所以人只订阅父流的话，那笔待批在界面上是无主的——而等待账
     * 是一台 Runtime 一本，归属就得落在那上面才找得回来。
     */
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          // 一、父亲派出去，点名 reviewer。
          callTool("c1", "dispatch-subagent", {
            instruction: "check a.ts",
            idempotencyKey: "k1",
            tools: ["write"],
            character: "reviewer@1",
          }),
          // 二、孩子这一轮：它要写一笔，于是停在等人上。
          callTool("c2", "write", { path: "notes.md", text: "looks fine\n" }),
          // 三、批准之后孩子收工。
          say("reviewed"),
          // 四、父亲收到摘要。
          say("done"),
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const { runtime, cred, grant } = await stand(host);

    const seen: ModelEvent[] = [];
    // 父亲**不绑档案**：这样「reviewer@1」只可能是孩子那边写上去的。
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "have someone check this" }],
      },
      agent: { idempotencyKey: `sub-attr-${Math.random()}`, mode: "build" },
    });
    run.subscribe((event) => {
      seen.push(event);
      if (event.type !== "awaiting-approval") {
        return;
      }
      // 父亲那笔（派出去这个动作本身）没有角色——他没绑档案。
      expect(event.character).toBeUndefined();
      void (async () => {
        const now = await runtime.readClock();
        await runtime.effects.pendings.answer(
          event.pendingRef,
          { kind: "effect-approval", answer: "allow" },
          now,
        );
      })();
    });

    // 孩子那笔只在账上找得到。**这就是这一条的意思。**
    const mine = await until(async () => {
      const open = await runtime.restorePendings();
      return open.find((one) => one.origin?.character === "reviewer@1");
    });
    expect(mine.origin?.character).toBe("reviewer@1");
    // 也说得出是哪一次 Run 要的，而那一次不是父亲这一次。
    expect(mine.origin?.run).toBeDefined();
    expect(mine.origin?.run).not.toBe(run.ref.id);

    // 收工：批掉它，让那条子线走完，父亲才收得到摘要。
    await runtime.effects.pendings.answer(
      mine.ref,
      { kind: "effect-approval", answer: "allow" },
      await runtime.readClock(),
    );
    await until(async () => terminal(seen));
    expect(terminal(seen)?.type).toBe("completed");
  });

  it("归属跟着落盘：**重启之后那笔待批还认得出是谁要的**", async () => {
    /*
     * 重启那一刻恰恰是最需要这个名字的时候：人回来看到一排待批，而
     * 事件流已经没了。归属只活在内存里的话，读回来的就又是一排
     * 「有个东西想写文件」。
     */
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [callTool("c1", "write", { path: "notes.md", text: "x\n" }), say("done")],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const first = await stand(host);
    const { run } = await first.runtime.startAgentRun({
      session: await first.runtime.sessions.create(),
      rootRef: first.grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: first.cred.ref,
        messages: [{ role: "user", text: "write a note" }],
      },
      agent: {
        idempotencyKey: `restart-attr-${Math.random()}`,
        mode: "build",
        characterRef: first.reviewer.ref,
      },
    });
    // **不批准**，就让它停在那儿——这才有「重启后还剩一笔」可看。
    const asked = await new Promise<Awaiting>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "awaiting-approval") {
          resolve(event);
        }
      });
    });
    expect(asked.character).toBe("reviewer@1");

    /*
     * **换一个 Runtime，同一台 Host**——那就是这一册说的「重启」。
     *
     * 这里不调 `shutdown()`：那一条会去取消还活着的 Run，而这一次
     * 正停在等人上，于是「关机时有一笔在等人」变成了另一册的话题。
     * 这一条要看的只有一件事：**归属是不是真的进了落盘**。
     */
    const second = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "tool" as const } }],
    });
    const back = await second.restorePendings();
    const same = back.find((one) => one.ref.id === asked.pendingRef.id);
    expect(same?.origin?.character).toBe("reviewer@1");
    expect(same?.origin?.run).toBe(run.ref.id);

    // 盘点那条路上也看得见——App 重启后拿的就是这一份。
    const work = await second.listOpenWork();
    const listed = work.items.find((one) => one.id === asked.pendingRef.id);
    expect(listed?.origin.character).toBe("reviewer@1");
  });
});
