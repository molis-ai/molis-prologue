import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const calls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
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

/** 每一次请求包都记下来：接管之后模型看到的名单变没变，就看它。 */
function watched(host: ReturnType<typeof createMemoryHost>, into: string[]) {
  return {
    ...host,
    prepareModelNetwork: (input: Parameters<typeof host.prepareModelNetwork>[0]) => {
      into.push(new TextDecoder().decode(input.body));
      return host.prepareModelNetwork(input);
    },
  };
}

async function run(options: {
  readonly args: unknown;
  readonly reviewerTools?: readonly string[];
  /** 这一跑的工具名单（天花板）。不给就是这台 Runtime 上全部可用的。 */
  readonly runToolNames?: readonly string[];
}): Promise<{ readonly seen: ModelEvent[]; readonly sent: string[] }> {
  const sent: string[] = [];
  const runtime: Runtime = await createRuntime({
    app: APP,
    host: watched(
      createMemoryHost({
        script: { turns: [calls("hand-off", options.args), says("换完了，我接着说")] },
        files: { "a.ts": "一\n" },
      } as never),
      sent,
    ),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
  });
  const general = runtime.characters.create({
    id: "general",
    version: 1,
    name: "General",
    role: "does what it is asked",
    tools: ["read", "write", "hand-off"],
  });
  runtime.characters.publish(general.ref);
  const reviewer = runtime.characters.create({
    id: "reviewer",
    version: 1,
    name: "Reviewer",
    role: "reads and comments",
    // **只读**：接管之后名单里不该还有 `write`。
    tools: [...(options.reviewerTools ?? ["read"])],
  });
  runtime.characters.publish(reviewer.ref);

  const grant = await runtime.workspace.authorize({ path: "/project" });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "这段该谁看" }],
    },
    agent: {
      idempotencyKey: `hf-${Math.random()}`.replace(".", "-"),
      mode: "build",
      characterRef: general.ref,
      ...(options.runToolNames === undefined ? {} : { toolNames: options.runToolNames }),
    },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (["completed", "failed", "cancelled"].includes(event.type)) {
        resolve();
      }
    });
  });
  await runtime.shutdown();
  return { seen, sent };
}

const results = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

describe("模型点名接管，同一条会话换角色", () => {
  it("**接管之后模型手上的名单换成新角色那份**", async () => {
    /*
     * 这一条是这一册的完成门：「接管之后由新角色的冻结配置干活，
     * **旧角色的配置不再生效**」。名单要是开跑时定死一份，换完角色
     * 模型手上还是旧那套——那句话就只是一句话。
     */
    const { sent } = await run({ args: { character: "reviewer@1" } });
    expect(sent).toHaveLength(2);
    // 第一轮：通用角色，写得了。
    expect(sent[0]).toContain('"write"');
    // 第二轮：审查角色，**写不了了**。
    expect(sent[1]).not.toContain('"write"');
    expect(sent[1]).toContain('"read"');
  }, 40_000);

  it("**接管之后模型的自我认知也换成新角色**", async () => {
    /*
     * 只换名单不换人格是**比两样都不生效更坏**的状态：模型手上是新
     * 角色的工具、自我认知还是旧角色的，于是它会接着按旧角色的假设
     * 去做新名单里根本没有的事。而第 4 条写的是「旧角色的配置不再
     * 生效」——人格也是配置。
     */
    const { sent } = await run({ args: { character: "reviewer@1" } });
    // 第一轮：通用角色说自己是谁。
    expect(sent[0]).toContain("You are General. does what it is asked");
    expect(sent[0]).not.toContain("You are Reviewer.");
    // 第二轮：换成审查角色，**旧那句没了**。
    expect(sent[1]).toContain("You are Reviewer. reads and comments");
    expect(sent[1]).not.toContain("You are General.");
  }, 40_000);

  it("**事件上看得出谁交给谁**", async () => {
    const { seen } = await run({ args: { character: "reviewer@1", why: "这段该审查看" } });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { from: string; to: string; dropped: readonly string[]; why?: string }
      | undefined;
    expect(handed?.from).toBe("general@1");
    expect(handed?.to).toBe("reviewer@1");
    expect(handed?.why).toBe("这段该审查看");
  }, 40_000);

  it("**事件上看得出过滤了什么**", async () => {
    const { seen } = await run({
      args: { character: "reviewer@1", drop: ["reasoning", "tool-results"] },
    });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { dropped: readonly string[] }
      | undefined;
    expect(handed?.dropped).toEqual(["reasoning", "tool-results"]);
  }, 40_000);

  it("**不过滤时空数组,不是「没记」**", async () => {
    const { seen } = await run({ args: { character: "reviewer@1" } });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { dropped: readonly string[] }
      | undefined;
    expect(handed?.dropped).toEqual([]);
  }, 40_000);

  it("**回执告诉模型它已经不是刚才那个角色了**", async () => {
    // 只回一句「好」的话，它会接着按旧角色的假设干活。
    const { seen } = await run({ args: { character: "reviewer@1" } });
    expect(results(seen)).toContain("handed off to reviewer@1");
  }, 40_000);
});

describe("接不了的时候原角色继续", () => {
  it("**目标不存在 → 拒绝,而且这一跑没死**", async () => {
    /*
     * 拒绝接管不是把 Run 弄死——原角色接着跑。
     */
    const { seen, sent } = await run({ args: { character: "nobody@1" } });
    expect(results(seen)).toContain("HANDOFF_TARGET_UNAVAILABLE");
    // 这一跑照样走到完成。
    expect(seen.some((one) => one.type === "completed")).toBe(true);
    // 而且第二轮的名单还是**原角色**那份：`write` 还在。
    expect(sent[1]).toContain('"write"');
  }, 40_000);

  it("**接不了的时候人格也不换**", async () => {
    // 拒绝接管是「什么都没发生」，不是「换了一半」：名单没换，说自己
    // 是谁的那句话也不能换。
    const { sent } = await run({ args: { character: "nobody@1" } });
    expect(sent[1]).toContain("You are General.");
    expect(sent[1]).not.toContain("You are Reviewer.");
  }, 40_000);

  it("**没写版本号 → 拒绝**", async () => {
    // 「同名最新」这回事在这套东西里哪儿都没有。
    const { seen } = await run({ args: { character: "reviewer" } });
    expect(results(seen)).toContain("HANDOFF_TARGET_UNAVAILABLE");
    expect(results(seen)).toContain("id@version");
  }, 40_000);

  it("**接管不扩权：要这一次天花板之外的工具 → 拒绝**", async () => {
    /*
     * 换个人接着跑不该顺手把权限放宽——那样「接管」会变成一条绕过
     * 天花板的路。
     *
     * 比的是**这一次 Run 的天花板**，不是上一个角色那份名单：角色是
     * 默认值不是上限（「A character supplies defaults; it can only be
     * narrowed」），而分册明说「旧角色的配置不再生效」。所以这里要一
     * 件**存在、却不在这一次天花板上**的工具：这一跑的名单收窄到
     * 读、写、接管，新角色要跑命令。根本不存在的名字只会被滤掉，不算扩权。
     */
    const { seen, sent } = await run({
      args: { character: "reviewer@1" },
      reviewerTools: ["run-command"],
      runToolNames: ["read", "write", "hand-off"],
    });
    expect(results(seen)).toContain("CHARACTER_ESCALATION");
    // 原角色继续：名单没变。
    expect(sent[1]).toContain('"write"');
  }, 40_000);

  it("**闭集之外的过滤规则 → 拒绝,而且不换角色**", async () => {
    const { seen, sent } = await run({
      args: { character: "reviewer@1", drop: ["everything"] },
    });
    expect(results(seen)).toContain("HANDOFF_FILTER_INVALID");
    expect(sent[1]).toContain('"write"');
  }, 40_000);
});
