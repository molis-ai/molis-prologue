import { describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type ModelEvent } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 让父亲先派一个子 Agent，再给答案。 */
function dispatchThenAnswer(args: Record<string, unknown>) {
  return {
    turns: [
      // 一、父亲这一轮：派出去。
      {
        frames: [
          `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"dispatch-subagent","input":${JSON.stringify(
            args,
          )}}}\n`,
          'data: {"type":"message_stop"}\n',
        ],
      },
      // 二、孩子这一轮：它说一句就收工。**父亲是同步等它的**，所以
      // 这一轮一定落在孩子身上。
      {
        frames: [
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"looked around"}}\n',
          'data: {"type":"message_stop"}\n',
        ],
      },
      // 三、父亲收到摘要之后的最后一句。
      {
        frames: [
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n',
          'data: {"type":"message_stop"}\n',
        ],
      },
    ],
  };
}

/** 请求体里的 `system` 字段。anthropic 这条线上它是独立的一段。 */
function systemOf(body: string): string {
  return (JSON.parse(body) as { readonly system?: string }).system ?? "";
}

/** 这次请求真的告诉模型有哪些工具。**名单的真相在线上，不在内部字段。** */
function toolNamesIn(body: string): readonly string[] {
  const parsed = JSON.parse(body) as {
    readonly tools?: readonly { readonly name: string }[];
  };
  return (parsed.tools ?? []).map((tool) => tool.name);
}

interface Dispatched {
  /** 每一次送到线上的请求体，按顺序：父亲的和孩子的都在里面。 */
  readonly bodies: readonly string[];
  /** 工具结果那几行——父亲收到的就是这些。 */
  readonly toolResults: string;
  readonly terminal: ModelEvent | undefined;
}

/**
 * 起一台 Runtime，登记两个角色，让模型派一次子 Agent。
 *
 * 断言落在**真的送到线上的请求体**上：这一刀要的是「那个孩子真的按
 * 这份档案干活」，而不是「某个字段被传下去了」。
 */
async function dispatch(input: {
  /** 派出时点名谁。不给就是不点名。 */
  readonly character?: string;
  /** 请求里显式要哪些工具。 */
  readonly tools?: readonly string[];
  /** 那个角色自己声明要哪些工具。 */
  readonly characterTools?: readonly string[];
  /** 父亲这一次开着哪些工具。 */
  readonly parentTools?: readonly string[];
}): Promise<Dispatched> {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      network: { model: true },
      script: dispatchThenAnswer({
        instruction: "look around",
        idempotencyKey: "k1",
        tools: input.tools ?? [],
        ...(input.character === undefined ? {} : { character: input.character }),
      }),
      files: { "src/a.ts": "original\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  const made = runtime.characters.create({
    id: "reviewer",
    version: 1,
    name: "Reviewer",
    role: "reads and comments, never writes",
    ...(input.characterTools === undefined ? {} : { tools: [...input.characterTools] }),
  });
  runtime.characters.publish(made.ref);

  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    ...(await bound(runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "have someone look at this" }],
    },
    agent: {
      idempotencyKey: `sub-char-${Math.random()}`,
      mode: "build",
      ...(input.parentTools === undefined ? {} : { toolNames: [...input.parentTools] }),
    },
  });

  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  await runtime.shutdown();
  return {
    bodies: probe.bodies ?? [],
    toolResults: seen
      .filter((event) => event.type === "tool-result")
      .map((event) => JSON.stringify(event))
      .join("\n"),
    terminal: seen.at(-1),
  };
}

describe("派出去的子 Agent 能点名一个角色", () => {
  it("**点了名，那个孩子的提示里就是这份角色——父亲的里没有**", async () => {
    const { bodies, terminal } = await dispatch({ character: "reviewer@1" });
    expect(terminal?.type).toBe("completed");
    /*
     * 三次请求：父亲派出那次、孩子那次、父亲收尾那次。
     *
     * **分开看这三次才是这一条的全部意思。** 只断言「线上某处出现了
     * 这句角色说明」的话，把人格错发进父亲的提示同样能过——而那正是
     * 「派出去的是另一个角色」和「父亲自己换了人格」的分界。
     */
    expect(bodies).toHaveLength(3);
    expect(systemOf(bodies[1] ?? "")).toContain("You are Reviewer.");
    expect(systemOf(bodies[1] ?? "")).toContain("reads and comments, never writes");
    expect(systemOf(bodies[0] ?? "")).not.toContain("You are Reviewer.");
    expect(systemOf(bodies[2] ?? "")).not.toContain("You are Reviewer.");
  });

  it("**不点名就是默认执行者，谁的提示里都没有自我介绍**", async () => {
    const { bodies, terminal } = await dispatch({});
    expect(terminal?.type).toBe("completed");
    expect(bodies).toHaveLength(3);
    // 默认执行者不是一份隐形档案。凭空多一句自我介绍等于替 App 定了人格。
    for (const body of bodies) {
      expect(systemOf(body)).not.toContain("You are");
    }
  });

  it("**回报里说得出这活是谁干的**", async () => {
    const { toolResults } = await dispatch({ character: "reviewer@1" });
    /*
     * 派三个不同角色出去，回来得分得清谁是谁——都写「一个子 Agent
     * 完成了」的话，父亲手上那几份摘要长得一样。
     */
    expect(toolResults).toContain("subagent reviewer@1 completed");
    expect(toolResults).toContain("looked around");
  });

  it("**档案在天花板之内就再收一次：这才是「默认包」**", async () => {
    /*
     * 这一次派出要了 `read` 和 `write`，而档案只声明 `read`。
     *
     * 孩子于是只有 `read`——档案是一份默认包，它在求交结果**之内**
     * 再选一次。不收的话，「点一个角色」就只是换了句自我介绍。
     */
    const { bodies, terminal, toolResults } = await dispatch({
      character: "reviewer@1",
      characterTools: ["read"],
      tools: ["read", "write"],
      parentTools: ["read", "write", "dispatch-subagent"],
    });
    expect(terminal?.type).toBe("completed");
    expect(toolResults).toContain("subagent reviewer@1 completed");
    // The dispatcher also gives the child the two board tools for the step it holds; the role narrows everything else.
    expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "board-read", "board-report"]);
  });

  it("**档案声明、父亲也有的工具直接给上：派出时少写一个不再整次失败**", async () => {
    /*
     * 父亲有 `write`，这一次派出只写了 `read`，而档案声明 `read` 和 `write`。
     *
     * 用户定的是"就给工具"：点名的角色带着它声明的工具去，只要父亲自己有。原来这里整次派出失败，
     * 模型只是在名单里漏写一个，就要重派、再审一次。
     */
    const { bodies, terminal, toolResults } = await dispatch({
      character: "reviewer@1",
      characterTools: ["read", "write"],
      tools: ["read"],
      parentTools: ["read", "write", "dispatch-subagent"],
    });
    expect(terminal?.type).toBe("completed");
    expect(toolResults).toContain("subagent reviewer@1 completed");
    expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "write", "board-read", "board-report"]);
  });

  it("**档案要的工具父亲没有：整次派出失败，那个孩子一次都没上线**", async () => {
    /*
     * 孩子永远拿不到父亲没有的东西。档案要 `write`，而父亲这一次没开 `write`：这是扩权尝试，
     * 不是「尽力给一部分」。
     */
    const { bodies, terminal, toolResults } = await dispatch({
      character: "reviewer@1",
      characterTools: ["read", "write"],
      tools: ["read"],
      parentTools: ["read", "dispatch-subagent"],
    });
    // 父亲自己没死：拒绝一次派出不等于把这条 Run 弄坏。
    expect(terminal?.type).toBe("completed");
    expect(toolResults).toContain("CHARACTER_ESCALATION");
    expect(toolResults).toContain("write");
    // **孩子一次都没上线**：父亲派出那次加上收尾那次，一共两次。
    expect(bodies).toHaveLength(2);
  });

  it("**点名角色、tools 写 []：孩子拿到的是档案声明的工具，名单写什么都一样**", async () => {
    /*
     * `dispatch-subagent` 的说明告诉模型「点名声明了工具的角色时可以写 []」。这一条钉住那句话：
     * 名单是空的，孩子照样拿到档案里、父亲也有的 `read` 和 `write`。
     */
    const { bodies, terminal, toolResults } = await dispatch({
      character: "reviewer@1",
      characterTools: ["read", "write"],
      tools: [],
      parentTools: ["read", "write", "dispatch-subagent"],
    });
    expect(terminal?.type).toBe("completed");
    expect(toolResults).toContain("subagent reviewer@1 completed");
    expect(toolNamesIn(bodies[1] ?? "")).toEqual(["read", "write", "board-read", "board-report"]);
  });

  it("**不点名、tools 写 []：孩子没有自己的工具，只有它那一步的 board-read 和 board-report**", async () => {
    /*
     * 和上一条对照：没有角色，空名单就是什么都不要。每次派出都给孩子一步，
     * 所以父亲有的 `board-read`、`board-report` 随那一步给上，父亲的 `read` 不跟着去。
     */
    const { bodies, terminal, toolResults } = await dispatch({
      tools: [],
      parentTools: ["read", "board-read", "board-report", "dispatch-subagent"],
    });
    expect(terminal?.type).toBe("completed");
    expect(toolResults).toContain("subagent completed");
    expect([...toolNamesIn(bodies[1] ?? "")].sort()).toEqual(["board-read", "board-report"]);
  });

  it("**只给名字不给版本：失败，且说得出没有「同名最新」**", async () => {
    /*
     * 按名字取最新会让同一句派出在档案改版之后悄悄换一份人格，而人
     * 当初点头点的是那一版。
     */
    const { toolResults } = await dispatch({ character: "reviewer" });
    expect(toolResults).toContain("latest by name");
  });

  it("**点了登记过的角色却写错版本：审查之前就拒，并说出现有的版本**", async () => {
    const { toolResults, bodies } = await dispatch({ character: "reviewer@2" });
    expect(toolResults).toContain("CHARACTER_NOT_FOUND");
    expect(toolResults).toContain("reviewer@2");
    expect(toolResults).toContain("use one of: reviewer@1. Nothing was dispatched.");
    expect(bodies).toHaveLength(2);
  });

  it("**点了一个没登记的角色：派不出去，而且孩子没上线**", async () => {
    const { toolResults, bodies } = await dispatch({ character: "ghost@1" });
    expect(toolResults).toContain("CHARACTER_NOT_FOUND");
    expect(toolResults).not.toContain("completed");
    /*
     * 绑定预检挡在前面，**孩子那一轮根本没上线**：父亲派出那次加上
     * 收尾那次，一共两次。第三次意味着一个没绑上档案的孩子已经跑起
     * 来了，而它花的是真钱。
     */
    expect(bodies).toHaveLength(2);
  });
});

describe("登记表上认得出谁在干活", () => {
  it("**把手上带着那份角色**", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        network: { model: true },
        script: dispatchThenAnswer({
          instruction: "look around",
          idempotencyKey: "k1",
          tools: [],
          character: "reviewer@1",
        }),
      },
      probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const made = runtime.characters.create({
      id: "reviewer",
      version: 1,
      name: "Reviewer",
      role: "reads and comments, never writes",
    });
    runtime.characters.publish(made.ref);
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    /*
     * 从**父亲收到的那份回报**里认这件事：登记表本身还没有公开入口，
     * 而回报里那个名字就是登记表上带着的那一份（`handle.character`）。
     */
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "have someone look at this" }],
      },
      agent: { idempotencyKey: `sub-handle-${Math.random()}`, mode: "build" },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") {
          results.push(JSON.stringify(event));
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    await runtime.shutdown();
    const characterRef: ExactRef<"character"> = made.ref;
    expect(results.join("\n")).toContain(characterRef.id);
  });
});
