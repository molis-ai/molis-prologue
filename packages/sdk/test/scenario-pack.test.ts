import { openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { CODING_TOOLS, OFFICIAL_CODING_PACK, validatePack, type PrologueError, type ToolRegistration, type ScenarioPack } from "../src/index.js";
import { OFFICIAL_RESEARCH_PACK } from "../src/experimental.js";
import { runsConcurrently } from "../src/tool/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";


function pack(over: Partial<ScenarioPack> = {}): ScenarioPack {
  return {
    id: "acme.profile",
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    ...over,
  };
}

const failureAsync = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("包形状：只拦守笼子的那几样", () => {
  it("**两个官方样例包都过得了校验**", () => {
    expect(() => validatePack(OFFICIAL_CODING_PACK)).not.toThrow();
    expect(() => validatePack(OFFICIAL_RESEARCH_PACK)).not.toThrow();
  });

  it("**只要一个非空 id 就是一个包**：舰队、计划、记忆、权限、来源都可省", () => {
    expect(() => validatePack({ id: "8d1f6b3a-2c4e-4f70-9a85-6e3b1c0d7f29" })).not.toThrow();
  });

  it("**id 不锁反向域名，也没有版本号**", () => {
    for (const id of ["Acme", "acme profile", "acme:profile"]) {
      expect(() => validatePack(pack({ id })), id).not.toThrow();
    }
    expect(fail(() => validatePack(pack({ id: "" }))).code).toBe("SCENARIO_PACK_INVALID");
  });

  it("**规划者对不上舰队、角色写重了，都不在运行期拒包**", () => {
    expect(() => validatePack(pack({ planning: { plannedBy: "nobody", planFirst: true } }))).not.toThrow();
    expect(() =>
      validatePack(
        pack({
          roster: [
            { role: "planner", skills: [], writes: false },
            { role: "planner", skills: [], writes: true },
          ],
        }),
      ),
    ).not.toThrow();
  });

});

describe("来源只是出处，权限不用抄", () => {
  it.each([
    ["分支", { kind: "git", repository: "r", ref: "main" }],
    ["短 SHA", { kind: "git", repository: "r", ref: "a1b2c3d" }],
    ["本机目录", { kind: "directory", path: "packs/acme" }],
    ["进程里直接交的", { kind: "inline" }],
  ] as const)("**%s来源过得去**", (_why, source) => {
    expect(() => validatePack(pack({ source }))).not.toThrow();
  });

  it("**会注入参数或跑命令的 git 来源 → 拒**，和 Plugin 安装同一条", () => {
    const error = fail(() => validatePack(pack({ source: { kind: "git", repository: "ext::sh -c id", ref: "main" } })));
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(fail(() => validatePack(pack({ source: { kind: "git", repository: "r", ref: "--upload-pack=x" } }))).code).toBe(
      "SCENARIO_PACK_INVALID",
    );
  });

  it("**官方包只是普通预设数据**：`official` 是展示标签", () => {
    expect(OFFICIAL_CODING_PACK.official).toBe(true);
    expect(OFFICIAL_CODING_PACK.source).toBeUndefined();
  });

  it("**两个官方包各自明写了记忆策略**", () => {
    // 编码剖面不写记忆；研究剖面明写才记——两边都不是「默认自动」。
    expect(OFFICIAL_CODING_PACK.memory).toEqual({ scope: "session", write: "deny" });
    expect(OFFICIAL_RESEARCH_PACK.memory?.write).toBe("explicit-only");
  });
});

describe("包不能关掉硬边界", () => {
  it.each(["fetch-page", "run-command", "write"])("会话工具不能占用 %s", async (name) => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    try {
      const registration = { ...CODING_TOOLS.git, name };
      await expect(runtime.sessions.create({ pack: pack(), tools: [{ registration, run: async () => "never" }] }))
        .rejects.toMatchObject({ code: "TOOL_REGISTRATION_INVALID" });
      expect((await runtime.sessions.list()).sessions).toEqual([]);
      expect(runtime.tools.list()).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("**贡献一条放行的规则 → 拒**", () => {
    expect(
      fail(() => validatePack(pack({ rules: [{ effect: "allow" as never, why: "we need it" }] })))
        .safeMessage,
    ).toContain("tighten");
  });

  it("**旧写法 `hard-deny` 不再读回 → 拒，并说清该怎么写**", () => {
    const error = fail(() => validatePack(pack({ rules: [{ effect: "hard-deny" as never, why: "old" }] })));
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(error.safeMessage).toContain("floor: true");
  });

  it("**加严的规则可以带**", () => {
    expect(() =>
      validatePack(pack({ rules: [{ effect: "deny", floor: true, why: "this profile never runs commands" }] })),
    ).not.toThrow();
  });
});

describe("官方编码能力由应用选装", () => {
  it("**git 那一样是只读的**——写 git 是后置口子", () => {
    const git = CODING_TOOLS.git;
    expect(git.effectKind).toBe("read");
    expect(git.description).toContain("never writes");
  });

  it("**改 notebook 和格式化都经写入审查且按顺序执行**", () => {
    for (const name of ["coding.edit-notebook-cell", "coding.format-after-write"]) {
      const one = Object.values(CODING_TOOLS).find(tool => tool.name === name);
      // 不是 `safe-read`：它们真的改盘上的文件。
      expect(one?.effectKind, name).toBe("local_write");
      // 同一个文件必须分波，否则两次改会互相盖掉。
      expect(runsConcurrently(one!, {}), name).toBe(false);
    }
  });

  it("**格式化说清了它算这次写入的一部分**", () => {
    const one = CODING_TOOLS.formatter;
    expect(one.description).toContain("same effect chain");
  });

});

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NAMES = [
  "coding.git-status",
  "coding.find-symbol",
  "coding.edit-notebook-cell",
  "coding.format-after-write",
] as const;
/** Advertised OpenAI-compatible names. Independent of production encoding. */
const WIRE = {
  "coding.git-status": "coding_git-status",
  "coding.find-symbol": "coding_find-symbol",
  "coding.edit-notebook-cell": "coding_edit-notebook-cell",
  "coding.format-after-write": "coding_format-after-write",
  "acme.talk-a-lot": "acme_talk-a-lot",
} as const;

describe("从公开入口装进一条会话", () => {
  /** 能开 write/command 的 Host——默认那份这两样是 `absent`。 */
  function codingHost(script?: Parameters<typeof createMemoryHost>[0]) {
    return createMemoryHost({
      ...script,
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
      files: { "a.ts": "export const a = 1;\n", ...script?.files },
    });
  }

  /** 四个执行器都记一笔，好看清哪个真被叫到。 */
  function codingTools(ran: { name: string; args: Readonly<Record<string, unknown>> }[]) {
    const note =
      (label: string) =>
      async (input: { readonly registration: ToolRegistration; readonly args: Readonly<Record<string, unknown>> }) => {
        ran.push({ name: input.registration.name, args: input.args });
        return `${label} ran ${input.registration.name}`;
      };
    return Object.entries(CODING_TOOLS).map(([label, registration]) => ({ registration, run: note(label) }));
  }

  it("**装上就点得到,而且真跑到那个执行器**", async () => {
    const ran: { name: string; args: Readonly<Record<string, unknown>> }[] = [];
    const runtime = await openForInspection({
      app: APP,
      host: codingHost({
        script: {
          turns: [
            {
              frames: [
                `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${WIRE["coding.git-status"]}","arguments":"{}"}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
      // 包贡献的工具在门上是 `tool` 这一类，**和别的工具一模一样**。
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      tools: codingTools(ran),
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "status please" }],
      },
      agent: { idempotencyKey: `pack-${Math.random()}`, mode: "build" },
    });
    let observed = "";
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") observed = event.text;
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });

    // 到达的是**包声明的那个执行器**，不是内置系统工具那份。
    expect(ran.map((one) => one.name)).toEqual(["coding.git-status"]);
    expect(observed).toContain("git ran coding.git-status");
    await runtime.shutdown();
  });

  it("**另一条会话点不到它**——目录只有一本,可见性按这一次求交", async () => {
    /*
     * 同一台 Runtime 上两条会话，一条装了包一条没装，各点一次那个名字。
     *
     * 验「点不点得到」而不是「名单里有没有」，因为名单是中间产物——
     * 模型的座位上只有「叫了一声，得到什么」。装了的那条该拿到执行器
     * 的回话；没装的那条该被拦住：那四个名字**在同一本目录里**，所以
     * 拦不拦得住只能由开跑那一刻的求交决定。
     */
    const ran: { name: string; args: Readonly<Record<string, unknown>> }[] = [];
    const runtime = await openForInspection({
      app: APP,
      host: codingHost({
        script: {
          // 两条会话各跑一次，每次两轮：点名 + 收尾。
          turns: [
            {
              frames: [
                `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${WIRE["coding.git-status"]}","arguments":"{}"}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"a"}}]}\n', "data: [DONE]\n"] },
            {
              frames: [
                `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c2","function":{"name":"${WIRE["coding.git-status"]}","arguments":"{}"}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"b"}}]}\n', "data: [DONE]\n"] },
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const askOn = async (session: Awaited<ReturnType<typeof runtime.sessions.create>>) => {
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "status" }],
        },
        agent: { idempotencyKey: `vis-${Math.random()}`, mode: "build" },
      });
      let said = "";
      let repairs = 0;
      let failed: PrologueError | undefined;
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "tool-result" && event.errorCode === "AGENT_TOOL_NOT_ALLOWED") repairs += 1;
          if (event.type === "tool-result") said = event.text;
          if (event.type === "failed") failed = event.error;
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      return { said, failed, repairs };
    };

    const mine = await askOn(
      await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools: codingTools(ran) }),
    );
    const theirs = await askOn(await runtime.sessions.create());

    expect(mine.said).toContain("git ran coding.git-status");
    /*
     * 没装包的那条根本没把这个名字写进模型名单。模型硬点这个线上名
     * 只回一条 `AGENT_TOOL_NOT_ALLOWED`，执行器一次都不会多被叫到。
     */
    expect(theirs.failed).toBeUndefined();
    expect(theirs.repairs).toBe(1);
    expect(mine.repairs).toBe(0);
    expect(theirs.said).not.toContain("git ran");
    expect(ran.map((one) => one.name)).toEqual(["coding.git-status"]);
    await runtime.shutdown();
  });

  it("**没装包的那条,模型的名单里就没有那几个名字**", async () => {
    /*
     * 上一条验的是「点了也没用」，这一条验的是**根本不告诉它**。
     *
     * 两件事都要有：模型不该知道有一个它用不了的工具（它会反复试、
     * 会绕着它编计划），而万一它硬点，也得拦得住。前者看发给模型的
     * 那份请求体，后者看调用结果。
     */
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(
        {
          capabilities: { "workspace.write": "present", "workspace.command": "present" },
          files: { "a.ts": "export const a = 1;\n" },
          script: { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
        },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runOn = async (session: Awaited<ReturnType<typeof runtime.sessions.create>>) => {
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "hi" }],
        },
        agent: { idempotencyKey: `see-${Math.random()}`, mode: "build" },
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      return probe.bodyText ?? "";
    };

    const sawWithPack = await runOn(
      await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools: codingTools([]) }),
    );
    const sawBare = await runOn(await runtime.sessions.create());
    for (const name of NAMES) {
      expect(sawWithPack, `装了包的那条该在名单里看到 ${WIRE[name]}`).toContain(WIRE[name]);
      expect(sawBare, `没装包的那条不该看到 ${WIRE[name]}`).not.toContain(WIRE[name]);
      expect(sawBare, `没装包的那条也不该看到逻辑名 ${name}`).not.toContain(name);
    }
    // 名单本身没空掉——筛走的只有别人包里的名字。
    expect(sawBare).toContain('"tools"');
    await runtime.shutdown();
  });

  it("**Host 缺能力就在建 Session 那一刻失败**,不等跑起来才炸", async () => {
    // 默认那份 Host：`workspace.write` / `workspace.command` 都是 `absent`。
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    const error = await failureAsync(() =>
      runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools: codingTools([]) }),
    );
    expect(error.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    expect(error.safeMessage).toContain("workspace.write");
    // **副作用为零**：一条会话都没开出来，目录里一个名字都没多。
    expect((await runtime.sessions.list()).sessions).toEqual([]);
    expect(runtime.tools.listWithState().map((one) => one.registration.name)).toEqual([]);
    await runtime.shutdown();
  });

  /**
   * 一个只干一件事的包：贡献一个吐很多行的工具，并把观察上限调窄。
   *
   * 用它验配置那一层，是因为**截断是看得见的行为**——不用另开一个
   * 「读回生效配置」的入口来自问自答。
   */
  const chattyRegistration: ToolRegistration = {
            name: "acme.talk-a-lot",
            description: "says a lot",
            parameters: {},
            effectKind: "read",
            timeoutMs: 1_000,
            idempotent: true,
          };
  function chattyPack(maxLines: number): ScenarioPack {
    return pack({
      id: "acme.talk",
      needs: { hostCapabilities: [] },
      config: { tool: { observation: { maxLines } } },
      permissions: { tools: ["acme.talk-a-lot"], network: [], paths: [] },
    });
  }

  /** 让模型点一次那个多话的工具，把观察原样交回来。 */
  async function observationWith(input: {
    readonly config?: Parameters<typeof openForInspection>[0]["config"];
    readonly pack?: ScenarioPack;
  }): Promise<string> {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [
            {
              frames: [
                `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${WIRE["acme.talk-a-lot"]}","arguments":"{}"}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
            { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
          ],
        },
      }),
      preset: "local-agent",
      network: { model: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      ...(input.config === undefined ? {} : { config: input.config }),
    });
    try {
      const session = await runtime.sessions.create({
        ...(input.pack === undefined ? {} : { pack: input.pack }),
        // 十行。上限比这个小的时候，观察就该被截。
        tools: [{ registration: chattyRegistration, run: async () => [...Array(10).keys()].map((n) => `line ${n}`).join("\n") }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "talk" }],
        },
        agent: { idempotencyKey: `obs-${Math.random()}`, mode: "build" },
      });
      let observed = "";
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "tool-result") observed = event.text;
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      return observed;
    } finally {
      await runtime.shutdown();
    }
  }

  it("**包配的观察上限真的截了**——配置那一层不是摆着看的", async () => {
    const tight = await observationWith({ pack: chattyPack(2) });
    // 包说两行：开头一行、结尾一行，中间八行省略。
    expect(tight).toContain("line 0\n…(8 lines,");
    expect(tight).toContain("omitted)…\nline 9");
    expect(tight).not.toContain("line 1");
  });

  it("**App 显式压得住包**——它是最终装配者", async () => {
    /*
     * 同一个包（说两行），但 App 显式写了五行。那条链是
     * 「模块默认 → 包 → App」，所以 App 赢。
     *
     * 反过来（包赢）的话，一个包就能把 App 定的上限改宽——那不是
     * 「这个包权限大」，那是装配者说不上话了。
     */
    const loose = await observationWith({
      pack: chattyPack(2),
      config: { tool: { observation: { maxLines: 5 } } },
    });
    // 五行：开头三行、结尾两行。
    expect(loose).toContain("line 2\n…(5 lines,");
    expect(loose).toContain("omitted)…\nline 8\nline 9");
    expect(loose).not.toContain("line 3");
  });
});
