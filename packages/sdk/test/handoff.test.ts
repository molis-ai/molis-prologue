import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createCharacterRegistry, HISTORY_FILTER_KINDS, prepareHandoff, type BindingChecks, type HandoffCharacters, type HistoryEntry, type PrologueError } from "../src/index.js";
import { filterHistory } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const FROM = mintRef("character", "general@1");
const SKILL = mintRef("skill", "review@1");

/** 一个真登记表：接管的预检就是它那一套，不另写一份。 */
function ready(over: { readonly skills?: readonly typeof SKILL[] } = {}) {
  const registry = createCharacterRegistry();
  const reviewer = registry.create({
    id: "reviewer",
    version: 1,
    name: "Reviewer",
    role: "reads and comments",
    tools: ["read"],
    ...(over.skills === undefined ? {} : { skills: [...over.skills] }),
  });
  registry.publish(reviewer.ref);
  const characters: HandoffCharacters = {
    usable: (ref) => {
      try {
        return registry.resolve(ref).state === "published";
      } catch {
        return false;
      }
    },
    freeze: (input) => registry.freeze(input),
  };
  return { registry, characters, to: reviewer.ref };
}

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const handoff = (
  characters: HandoffCharacters,
  to: ReturnType<typeof mintRef>,
  over: Partial<Parameters<typeof prepareHandoff>[0]> = {},
) =>
  prepareHandoff({
    from: FROM,
    to: to as never,
    characters,
    ceilingTools: ["read", "write"],
    ceilingSandbox: "workspace-write",
    ...over,
  });

describe("接管：同一条会话换角色", () => {
  it("**接管之后按新角色那份冻结配置干活**", () => {
    const { characters, to } = ready();
    const receipt = handoff(characters, to);
    expect(receipt.from).toEqual(FROM);
    expect(receipt.to).toEqual(to);
    // 新角色只声明了 `read`，所以这一次就只有 `read`。
    expect(receipt.frozen.tools).toEqual(["read"]);
    expect(receipt.frozen.name).toBe("Reviewer");
  });

  it("**接管不扩权**：新角色同样只能收紧", () => {
    /*
     * 换个人接着跑不该顺手把权限放宽——那样「接管」会变成一条绕过
     * 天花板的路。
     */
    const registry = createCharacterRegistry();
    const greedy = registry.create({
      id: "greedy",
      version: 1,
      name: "Greedy",
      role: "wants more",
      tools: ["run-command"],
    });
    registry.publish(greedy.ref);
    const characters: HandoffCharacters = {
      usable: () => true,
      freeze: (input) => registry.freeze(input),
    };
    const error = fail(() =>
      prepareHandoff({
        from: FROM,
        to: greedy.ref,
        characters,
        ceilingTools: ["read"],
        ceilingSandbox: "read-only",
      }),
    );
    expect(error.code).toBe("CHARACTER_ESCALATION");
  });

  it("**事件上看得出谁交给谁、过滤了什么**", () => {
    const { characters, to } = ready();
    const receipt = handoff(characters, to, { filter: { drop: ["reasoning"] } });
    expect(receipt.dropped).toEqual(["reasoning"]);
    // 不过滤时是空数组——**空数组和「没记」是两回事**。
    expect(handoff(characters, to).dropped).toEqual([]);
  });
});

describe("目标必须是已登记的角色", () => {
  it("**不存在就整次拒绝,而且原角色继续**", () => {
    /*
     * 拒绝接管不是把 Run 弄死：这个函数只抛、不改任何状态，调用方
     * 接住就接着用原来那份冻结配置。
     */
    const { characters } = ready();
    const error = fail(() => handoff(characters, mintRef("character", "nope@1")));
    expect(error.code).toBe("HANDOFF_TARGET_UNAVAILABLE");
    expect(error.message).toContain("keeps going");
  });

  it("**还是草案的接不了**", () => {
    // 只有发布过的那一版能用。
    const registry = createCharacterRegistry();
    const draft = registry.create({ id: "d", version: 1, name: "D", role: "x" });
    const characters: HandoffCharacters = {
      usable: (ref) => registry.resolve(ref).state === "published",
      freeze: (input) => registry.freeze(input),
    };
    expect(fail(() => handoff(characters, draft.ref)).code).toBe("HANDOFF_TARGET_UNAVAILABLE");
  });

  it("**交给自己不是接管**", () => {
    /*
     * 放行的话，事件账上会出现一条什么都没发生的交接，而人查「这一段
     * 是谁跑的」时会以为中间换过人。
     */
    const { characters } = ready();
    const error = fail(() => handoff(characters, FROM));
    expect(error.code).toBe("HANDOFF_TARGET_UNAVAILABLE");
    expect(error.message).toContain("changes nothing");
  });
});

describe("绑定预检：全部可用才接管", () => {
  it("**目标角色缺 Skill 时拒绝接管**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const checks: BindingChecks = {
      skill: () => false,
      mcp: () => true,
      instructions: () => true,
      model: () => true,
    };
    const error = fail(() => handoff(characters, to, { checks }));
    expect(error.code).toBe("CHARACTER_BINDING_UNAVAILABLE");
    expect(error.message).toContain("review@1");
  });

  it("**都在就接得上**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const receipt = handoff(characters, to, {
      checks: { skill: () => true, mcp: () => true, instructions: () => true, model: () => true },
    });
    expect(receipt.frozen.skills).toEqual([SKILL]);
  });

  it("**预检那一套不在这儿重写一遍**", () => {
    /*
     * 重写就会有两份判据，而它们迟早不一样。这一条钉的是「接管走的
     * 就是 `character/profile` 那个 `freeze`」：没接检查器时它自己会
     * 说出来，这一册不替它兜。
     */
    const { characters, to } = ready({ skills: [SKILL] });
    const error = fail(() => handoff(characters, to, { checks: {} }));
    expect(error.message).toContain("nothing on this runtime can check them");
  });

  it("**先核目标在不在,再核绑定**", () => {
    /*
     * 反过来的话，一次指向已停用角色的接管会先跑完整套绑定预检——
     * 那几次检查里有要问登记表、问连接表的，白问一遍。
     */
    let asked = 0;
    const { characters } = ready();
    fail(() =>
      handoff(characters, mintRef("character", "nope@1"), {
        checks: {
          skill: () => {
            asked += 1;
            return true;
          },
        },
      }),
    );
    expect(asked).toBe(0);
  });
});

describe("过滤是显式的", () => {
  const HISTORY: readonly HistoryEntry[] = [
    { kind: "text", text: "人说的话" },
    { kind: "reasoning", text: "上一个角色的内部推理" },
    { kind: "tool-result", text: "读回来的那一大段" },
    { kind: "reminder", text: "引擎附的提醒" },
    { kind: "text", text: "模型说的话" },
  ];

  it("**不写就是整份带过去**", () => {
    /*
     * 一个默认丢东西的接管，会让新角色在不知道自己少看了什么的情况
     * 下往下干。
     */
    expect(filterHistory(HISTORY, [])).toHaveLength(5);
  });

  it.each([
    ["推理", "reasoning" as const, "上一个角色的内部推理"],
    ["工具结果", "tool-results" as const, "读回来的那一大段"],
    ["提醒", "reminders" as const, "引擎附的提醒"],
  ])("**点名丢 %s 才丢**", (_name, kind, gone) => {
    const kept = filterHistory(HISTORY, [kind]);
    expect(kept).toHaveLength(4);
    expect(JSON.stringify(kept)).not.toContain(gone);
  });

  it("**说过的话一律留着**", () => {
    /*
     * 它不在可丢的闭集里：人和模型说过什么是这条会话的主干，丢了
     * 之后新角色接手的是一段没有上下文的对话。
     */
    const kept = filterHistory(HISTORY, [...HISTORY_FILTER_KINDS]);
    expect(kept.map((one) => one.text)).toEqual(["人说的话", "模型说的话"]);
  });

  it("**只丢,不改写**", () => {
    // 接管改的是「谁接着说」，不是「前面说过什么」。
    const kept = filterHistory(HISTORY, ["reasoning"]);
    expect(kept[0]).toEqual(HISTORY[0]);
    expect(kept[3]).toEqual(HISTORY[4]);
  });

  it("**闭集之外的过滤规则拒绝**", () => {
    /*
     * 认了的话，一个写错名字的过滤规则会静默地什么都不丢——而回执上
     * 写着「过滤了 X」，人以为那一类没交过去。
     */
    const { characters, to } = ready();
    const error = fail(() =>
      handoff(characters, to, { filter: { drop: ["everything" as never] } }),
    );
    expect(error.code).toBe("HANDOFF_FILTER_INVALID");
    expect(error.message).toContain("closed set");
  });

  it("闭集就这三样", () => {
    expect([...HISTORY_FILTER_KINDS].sort()).toEqual(["reasoning", "reminders", "tool-results"]);
  });
});

// —— 经公开入口 createRuntime 走完整条 Agent 循环（Memory Host 上的集成用例）——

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
