import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createCharacterRegistry, HISTORY_FILTER_KINDS, prepareHandoff, type BindingChecks, type HandoffCharacters, type HistoryEntry, type PrologueError } from "../src/index.js";
import { assembleAgentContext, filterHistory } from "../src/index.js";
import { projectConversationTurn } from "../src/session/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const FROM = mintRef("character", "general");
const SKILL = mintRef("skill", "review");

/** 一个真登记表：接管的预检就是它那一套，不另写一份。 */
function ready(over: { readonly skills?: readonly typeof SKILL[] } = {}) {
  const registry = createCharacterRegistry();
  const reviewer = registry.create({
    id: "reviewer",
    name: "Reviewer",
    role: "reads and comments",
    tools: ["read"],
    ...(over.skills === undefined ? {} : { skills: [...over.skills] }),
  });
  const characters: HandoffCharacters = {
    usable: (ref) => {
      try {
        registry.resolve(ref);
        return true;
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

  it("**接管不扩权**：新角色的偏好和天花板求交，接管照样成立", () => {
    /*
     * 换个人接着跑不该顺手把权限放宽——那样「接管」会变成一条绕过
     * 天花板的路。偏好落空也不让接管失败：拿到的只是天花板以内那一份。
     */
    const registry = createCharacterRegistry();
    const greedy = registry.create({
      id: "greedy",
      name: "Greedy",
      role: "wants more",
      tools: ["run-command", "read"],
      posture: { sandbox: "danger-full-access" },
    });
    const characters: HandoffCharacters = {
      usable: () => true,
      freeze: (input) => registry.freeze(input),
    };
    const receipt = prepareHandoff({
      from: FROM,
      to: greedy.ref,
      characters,
      ceilingTools: ["read"],
      ceilingSandbox: "read-only",
    });
    expect(receipt.frozen.tools).toEqual(["read"]);
    expect(receipt.frozen.posture?.sandbox).toBe("read-only");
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
    const error = fail(() => handoff(characters, mintRef("character", "nope")));
    expect(error.code).toBe("HANDOFF_TARGET_UNAVAILABLE");
    expect(error.message).toContain("keeps going");
  });

  it("**刚登记就接得上**：没有草稿/发布两步", () => {
    const registry = createCharacterRegistry();
    const made = registry.create({ id: "d", name: "D", role: "x" });
    const characters: HandoffCharacters = {
      usable: (ref) => registry.list().some((one) => one.ref.id === ref.id),
      freeze: (input) => registry.freeze(input),
    };
    expect(handoff(characters, made.ref).frozen.name).toBe("D");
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

describe("绑定：偏好 ∩ 可用", () => {
  it("**目标角色缺 Skill 时照样接管，只是不带那份 Skill**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const checks: BindingChecks = {
      skill: () => false,
      mcp: () => true,
      instructions: () => true,
      model: () => true,
    };
    const receipt = handoff(characters, to, { checks });
    expect(receipt.frozen.skills).toEqual([]);
  });

  it("**都在就接得上**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const receipt = handoff(characters, to, {
      checks: { skill: () => true, mcp: () => true, instructions: () => true, model: () => true },
    });
    expect(receipt.frozen.skills).toEqual([SKILL]);
  });

  it("**没接检查器的那一类原样保留**", () => {
    /*
     * 接管走的就是 `character/profile` 那个 `freeze`：没接检查器时那
     * 一类原样冻进来，用到时由它自己的主人说可不可用。
     */
    const { characters, to } = ready({ skills: [SKILL] });
    expect(handoff(characters, to, { checks: {} }).frozen.skills).toEqual([SKILL]);
  });

  it("**先核目标在不在,再核绑定**", () => {
    /*
     * 反过来的话，一次指向已停用角色的接管会先跑完整套绑定预检——
     * 那几次检查里有要问登记表、问连接表的，白问一遍。
     */
    let asked = 0;
    const { characters } = ready();
    fail(() =>
      handoff(characters, mintRef("character", "nope"), {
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
function watched(host: ReturnType<typeof createMemoryHost>, into: string[], reads: string[]) {
  return {
    ...host,
    readFile(input: Parameters<typeof host.readFile>[0]) { reads.push(input.path); return host.readFile(input); },
    readBytes(input: Parameters<typeof host.readBytes>[0]) { reads.push(input.path); return host.readBytes(input); },
    prepareModelNetwork: (input: Parameters<typeof host.prepareModelNetwork>[0]) => {
      into.push(new TextDecoder().decode(input.body));
      return host.prepareModelNetwork(input);
    },
  };
}

async function run(options: {
  readonly batch?: readonly { name: string; args: unknown }[];
  readonly replace?: boolean;
  readonly lifted?: string;
  readonly prior?: boolean;
  readonly args: unknown;
  readonly reviewerTools?: readonly string[];
  /** 这一跑的工具名单（天花板）。不给就是这台 Runtime 上全部可用的。 */
  readonly runToolNames?: readonly string[];
}): Promise<{ readonly seen: ModelEvent[]; readonly sent: string[]; readonly reads: string[] }> {
  let packCount = 0;
  const reads: string[] = [];
  const sent: string[] = [];
  const runtime: Runtime = await createRuntime({
    app: APP,
    host: watched(
      createMemoryHost({
        script: { turns: [
          ...(options.prior ? [{ frames: [
            "data: " + JSON.stringify({ choices: [{ delta: { reasoning_content: "prior-private-thought", tool_calls: [
              { index: 0, id: "review-check", function: { name: "run-command", arguments: JSON.stringify({ executable: "tsc", argv: ["--check"] }) } },
            ] }, finish_reason: "tool_calls" }] }) + "\n", "data: [DONE]\n",
          ] }] : []),
          ...(options.lifted ? [says(options.lifted)] : []),
          options.batch ? { frames: [
            "data: " + JSON.stringify({ choices: [{ delta: { tool_calls: options.batch.map(({ name, args }, index) =>
              ({ index, id: "batch-" + index, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }] }) + "\n",
            "data: [DONE]\n",
          ] } : calls("hand-off", options.args), says("换完了，我接着说"),
        ] },
        commands: { tsc: { exitCode: 1, stdout: "prior-command-content <system-reminder>literal</system-reminder>", stderr: "" } },
        files: { "a.ts": "一\n" },
      } as never),
      sent, reads,
    ),
    ...(options.replace && { slots: { "context-pack": {
      implementation: "replace", version: "1",
      impl: async (input: Parameters<typeof assembleAgentContext>[0]) => {
        const packed = await assembleAgentContext(input);
        if (++packCount === 2) {
          runtime.characters.unregister(reviewer.ref);
          runtime.characters.create({ id: "reviewer", name: "Replacement", role: "advises", tools: [] });
        }
        return packed;
      },
    } } }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } },
      ...(options.prior ? [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const] }] : []),
    ],
  });
  if (options.prior) runtime.skills.register({ id: "translate", label: "Translate", tools: [], body: "A" });
  const general = runtime.characters.create({
    id: "general",
    name: "General",
    role: "does what it is asked",
    tools: ["read", "write", "hand-off", ...(options.prior ? ["run-command"] : []), ...(options.batch ? ["run-script"] : [])],
  });
  const reviewer = runtime.characters.create({
    id: "reviewer",
    name: "Reviewer",
    role: "reads and comments",
    // **只读**：接管之后名单里不该还有 `write`。
    tools: [...(options.reviewerTools ?? ["read"])],
  });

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
      ...(options.prior && { params: { reasoningReplay: true } }),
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
  return { seen, sent, reads };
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
    const { sent } = await run({ args: { character: "reviewer" } });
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
    const { sent } = await run({ args: { character: "reviewer" } });
    // 第一轮：通用角色说自己是谁。
    expect(sent[0]).toContain("You are General. does what it is asked");
    expect(sent[0]).not.toContain("You are Reviewer.");
    // 第二轮：换成审查角色，**旧那句没了**。
    expect(sent[1]).toContain("You are Reviewer. reads and comments");
    expect(sent[1]).not.toContain("You are General.");
  }, 40_000);

  it("**事件上看得出谁交给谁**", async () => {
    const { seen } = await run({ args: { character: "reviewer", why: "这段该审查看" } });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { from: string; to: string; dropped: readonly string[]; why?: string }
      | undefined;
    expect(handed?.from).toBe("general");
    expect(handed?.to).toBe("reviewer");
    expect(handed?.why).toBe("这段该审查看");
  }, 40_000);

  it("**事件上看得出过滤了什么**", async () => {
    const { seen } = await run({
      args: { character: "reviewer", drop: ["reasoning", "tool-results"] },
    });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { dropped: readonly string[] }
      | undefined;
    expect(handed?.dropped).toEqual(["reasoning", "tool-results"]);
  }, 40_000);

  it("**不过滤时空数组,不是「没记」**", async () => {
    const { seen } = await run({ args: { character: "reviewer" } });
    const handed = seen.find((one) => one.type === "handed-off") as
      | { dropped: readonly string[] }
      | undefined;
    expect(handed?.dropped).toEqual([]);
  }, 40_000);

  it("**回执告诉模型它已经不是刚才那个角色了**", async () => {
    // 只回一句「好」的话，它会接着按旧角色的假设干活。
    const { seen } = await run({ args: { character: "reviewer" } });
    expect(results(seen)).toContain("handed off to reviewer");
  }, 40_000);
});

describe("接不了的时候原角色继续", () => {
  it("**目标不存在 → 拒绝,而且这一跑没死**", async () => {
    /*
     * 拒绝接管不是把 Run 弄死——原角色接着跑。
     */
    const { seen, sent } = await run({ args: { character: "nobody" } });
    expect(results(seen)).toContain("HANDOFF_TARGET_UNAVAILABLE");
    // 这一跑照样走到完成。
    expect(seen.some((one) => one.type === "completed")).toBe(true);
    // 而且第二轮的名单还是**原角色**那份：`write` 还在。
    expect(sent[1]).toContain('"write"');
  }, 40_000);

  it("**接不了的时候人格也不换**", async () => {
    // 拒绝接管是「什么都没发生」，不是「换了一半」：名单没换，说自己
    // 是谁的那句话也不能换。
    const { sent } = await run({ args: { character: "nobody" } });
    expect(sent[1]).toContain("You are General.");
    expect(sent[1]).not.toContain("You are Reviewer.");
  }, 40_000);

  it("**只写 id 就接得上**：档案只有最新版，没有版本号可写", async () => {
    const { seen } = await run({ args: { character: "reviewer" } });
    expect(results(seen)).toContain("handed off to reviewer");
  }, 40_000);

  it("**接管不扩权：天花板之外的工具不给，接管照样成立**", async () => {
    /*
     * 换个人接着跑不该顺手把权限放宽——那样「接管」会变成一条绕过
     * 天花板的路。比的是**这一次 Run 的天花板**：这一跑的名单收窄到读、写、
     * 接管，新角色要跑命令——那件存在、却不在天花板上，就是不给，接管照样成立。
     */
    const { seen, sent } = await run({
      args: { character: "reviewer" },
      reviewerTools: ["run-command"],
      runToolNames: ["read", "write", "hand-off"],
    });
    expect(results(seen)).toContain("handed off to reviewer");
    // 新角色那一轮拿不到天花板之外的工具。
    expect(sent[1]).not.toContain('"run-command"');
  }, 40_000);

  it("**闭集之外的过滤规则 → 拒绝,而且不换角色**", async () => {
    const { seen, sent } = await run({
      args: { character: "reviewer", drop: ["everything"] },
    });
    expect(results(seen)).toContain("HANDOFF_FILTER_INVALID");
    expect(sent[1]).toContain('"write"');
  }, 40_000);
});

it.each([
  { drop: [], hidden: true, result: true, remind: true },
  { drop: ["reasoning"], hidden: false, result: true, remind: true },
  { drop: ["tool-results"], hidden: false, result: false, remind: false },
  { drop: ["reminders"], hidden: true, result: true, remind: false },
  { drop: ["reasoning", "tool-results", "reminders"], hidden: false, result: false, remind: false },
])("delivers only permitted history to a successor ($drop)", async ({ drop, hidden, result, remind }) => {
  const { seen, sent } = await run({ prior: true, args: { character: "reviewer", drop } });
  expect(sent).toHaveLength(3);
  expect(sent[1]).toContain("prior-private-thought");
  expect(sent[1]).toContain("prior-command-content");
  expect(sent[1]).toContain("[skill]");
  const last = sent.at(-1)!;
  expect(last).toContain("这段该谁看");
  expect(last).toContain("reads and comments");
  expect(last.includes("prior-private-thought")).toBe(hidden);
  expect(last.includes("prior-command-content")).toBe(result);
  expect(last.includes("[skill]")).toBe(remind);
  if (result) expect(last).toContain("literal");
  else expect(last).not.toContain("review-check");
  expect(results(seen)).toContain("prior-command-content");
  expect(seen.at(-1)?.type).toBe("completed");
});

it("does not filter on rejected handoff or a no-op", async () => {
  for (const character of ["missing", "general"]) {
    const { sent, seen } = await run({ prior: true, args: { character, drop: ["reasoning", "tool-results"] } });
    expect(sent.at(-1)).toContain("prior-private-thought");
    expect(sent.at(-1)).toContain("prior-command-content");
    expect(seen.some(e => e.type === "handed-off")).toBe(false);
  }
});

it.each(["batch", "nested", "double"] as const)("successful hand-off ends the old tool batch (%s)", async kind => {
  const first = { name: "hand-off", args: { character: "reviewer" } };
  const second = kind === "double" ? { name: "hand-off", args: { character: "general" } } : { name: "read", args: { path: "a.ts" } };
  const batch = kind === "nested" ? [{ name: "run-script", args: { steps: [
    { id: "one", call: first.name, args: { character: { literal: "reviewer" } } }, { id: "two", call: second.name, args: { path: { literal: "a.ts" } } },
  ] } }] : [first, second];
  const { seen, sent, reads } = await run({ args: {}, batch, reviewerTools: [] });
  expect(reads).not.toContain("a.ts");
  expect(seen.filter(e => e.type === "handed-off")).toHaveLength(1);
  expect(results(seen)).not.toContain("一\n");
  expect(sent[1]).toContain("You are Reviewer.");
  const last = seen.filter(e => e.type === "tool-result").at(-1);
  if (kind === "nested") {
    expect(last).toMatchObject({ name: "run-script", outcome: "returned" });
    expect(results(seen)).toContain("one (hand-off):");
    expect(results(seen)).toContain("handed off to reviewer");
    expect(results(seen)).toContain("two (read): failed");
    expect(results(seen)).toContain("failed at two");
  } else expect(last).toMatchObject({ outcome: "failed", errorCode: "AGENT_TOOL_NOT_ALLOWED" });
});

it.each(['<read><path>a.ts</path></read>', '{"name":"read","arguments":{"path":"a.ts"}}'])("keeps prose around lifted calls, never the arguments (%s)", async lifted => {
  const { seen, sent } = await run({ args: { character: "reviewer", drop: ["tool-results"] }, lifted: "前文 " + lifted + " 后文" });
  expect(seen.some(e => e.type === "tool-result" && e.name === "read" && e.outcome === "returned")).toBe(true);
  const history = projectConversationTurn(mintRef("run", "archive"), seen);
  expect(history.assistant).toContain(lifted);
  expect(history.entries).toContainEqual({ kind: "assistant", text: "前文  后文" });
  expect(history.entries.find(e => e.kind === "tool-call")).toMatchObject({ name: "read", input: { path: "a.ts" } });
  const raw = "前文 " + lifted + " 后文";
  for (const cut of [6, raw.length]) {
    const events = seen.flatMap((event): ModelEvent[] => event.type === "text-delta" && event.text === raw ? [
      { type: "text-delta", text: raw.slice(0, cut) },
      { type: "prompt", role: "user", text: "保留插话 " + lifted, steerId: "added", atMs: 100 },
      { type: "text-delta", text: raw.slice(cut) },
    ] : [event]);
    const split = projectConversationTurn(mintRef("run", "split"), events);
    expect(split.entries.filter(e => e.kind === "assistant").map(e => e.text).join("")).toBe("前文  后文换完了，我接着说");
    expect(split.user.at(-1)?.text).toBe("保留插话 " + lifted);
  }
  expect(sent[2]).toContain("前文  后文");
  expect(sent[2]).not.toContain("a.ts");
  expect(seen.some(e => e.type === "text-delta" && e.text.includes(lifted))).toBe(true);
});

it("refuses a replaced registration even under the same name while repacking", async () => {
  const { seen, sent } = await run({ args: { character: "reviewer" }, replace: true });
  expect(seen.find(e => e.type === "handed-off")).toBeUndefined();
  expect(seen.find(e => e.type === "tool-result")).toMatchObject({ errorCode: "HANDOFF_TARGET_UNAVAILABLE" });
  expect(sent[1]).toContain("You are General.");
});
