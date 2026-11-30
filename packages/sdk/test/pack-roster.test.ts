import { describe, expect, it } from "vitest";
import {
  CODING_EXECUTORS,
  createRuntime,
  OFFICIAL_CODING_PACK,
  type ScenarioPack,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
// 直接调落成档案那一步，不经 `sessions.create`。
import { registerPackRoster } from "../src/scenario-pack/core/session-bindings.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const nothing: ToolRunner = async () => "ok";
const EXECUTORS: Readonly<Record<string, ToolRunner>> = {
  [CODING_EXECUTORS.git]: nothing,
  [CODING_EXECUTORS.symbols]: nothing,
  [CODING_EXECUTORS.notebook]: nothing,
  [CODING_EXECUTORS.formatter]: nothing,
};

async function ready() {
  return createRuntime({
    app: APP,
    host: createMemoryHost({
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
    }),
    preset: "local-agent",
  });
}

/**
 * **舰队落成的是档案，不是一串纯数据。**
 *
 * 分册第 3 步写的是「多角色槽，每槽独立技能集，**实体仍是 Character**」。
 * 在这之前 `roster()` 回的是 `RosterSlot[]`，一份档案都没有——于是
 * 「分配角色和任务」这件事**没有可分配的对象**。消费 App 点名要过这一条。
 */
describe("场景包的舰队落成档案", () => {
  it("**每一槽一份，名字对得上**", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const roster = runtime.sessions.rosterOf(session.ref);
    expect([...(roster?.byRole.keys() ?? [])]).toEqual(["planner", "implementer", "reviewer"]);
    // 真的在档案表上，不是一个凭空的引用。
    for (const ref of roster?.byRole.values() ?? []) {
      expect(runtime.characters.resolve(ref).ref).toEqual(ref);
    }
    await runtime.shutdown();
  });

  it("**`writes: false` 落成只读那一档**——不为「只读的工人」另发明一个词", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const roster = runtime.sessions.rosterOf(session.ref);
    const reviewer = runtime.characters.resolve(roster!.byRole.get("reviewer")!);
    const implementer = runtime.characters.resolve(roster!.byRole.get("implementer")!);
    expect(reviewer.input.posture?.sandbox).toBe("read-only");
    // 会写的那一位不被这一步收窄——收窄仍归开跑那一刻的求交。
    expect(implementer.input.posture).toBeUndefined();
    await runtime.shutdown();
  });

  it("**档案上那句话说得出这一槽是干什么的**", async () => {
    /*
     * 那句话**要进这一轮的提示**。少了它，「审查者」和「实现者」的区别
     * 只剩工具名单，而档案上那句自我介绍是死字段。
     */
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const roster = runtime.sessions.rosterOf(session.ref);
    const reviewer = runtime.characters.resolve(roster!.byRole.get("reviewer")!);
    expect(reviewer.input.role).toContain("reads only");
    expect(reviewer.input.role).toContain(OFFICIAL_CODING_PACK.id);
    await runtime.shutdown();
  });

  it("**身份按包分：两个包各带一个 `planner`，表上是两份**", async () => {
    /*
     * 合成一份的话，后装的那个包会把前一个的技能集和只读档静默换掉，
     * 而界面上那句「这次由 planner 在干活」指的已经是另一个人了。
     * 消费 App 的 runtime 分册点名要这一条。
     */
    const runtime = await ready();
    const other: ScenarioPack = {
      ...OFFICIAL_CODING_PACK,
      id: "acme.other-pack",
      tools: [],
      needs: { hostCapabilities: [] },
      permissions: { tools: [], network: [], paths: [] },
      roster: [{ role: "planner", skills: [], writes: true }],
      planning: { plannedBy: "planner", planFirst: true },
    };
    const a = await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, executors: EXECUTORS });
    const b = await runtime.sessions.create({ pack: other });
    const one = runtime.sessions.rosterOf(a.ref)!.byRole.get("planner")!;
    const two = runtime.sessions.rosterOf(b.ref)!.byRole.get("planner")!;
    expect(one.id).not.toBe(two.id);
    // 而且各自带着自己那一档：一个只读，一个能写。
    expect(runtime.characters.resolve(one).input.posture?.sandbox).toBe("read-only");
    expect(runtime.characters.resolve(two).input.posture).toBeUndefined();
    await runtime.shutdown();
  });

  it("**规划者对不上舰队里任何一槽：照常绑上，只是没有指定规划者**", async () => {
    const runtime = await ready();
    const wrong: ScenarioPack = {
      ...OFFICIAL_CODING_PACK,
      id: "acme.bad-plan",
      tools: [],
      needs: { hostCapabilities: [] },
      roster: [{ role: "worker", skills: [], writes: false }],
      planning: { plannedBy: "nobody", planFirst: true },
    };
    const session = await runtime.sessions.create({ pack: wrong });
    const roster = runtime.sessions.rosterOf(session.ref);
    expect(roster?.plannedBy).toBeUndefined();
    expect([...(roster?.byRole.keys() ?? [])]).toEqual(["worker"]);
    await runtime.shutdown();
  });

  it("**不带舰队的包也绑得上：舰队是空的，默认先计划**", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create({ pack: { id: "acme.no-roster" } });
    const roster = runtime.sessions.rosterOf(session.ref);
    expect(roster?.byRole.size).toBe(0);
    expect(roster?.plannedBy).toBeUndefined();
    expect(roster?.planFirst).toBe(true);
    await runtime.shutdown();
  });

  it("**还认不出的技能名照实报出来，不静默丢掉**", async () => {
    /*
     * 不为它失败：包的依赖那一栏只有 Host 能力和执行器，技能不在里面
     * ——技能由 Skill 那一册装，可能装在绑包之后。但也不能静默：一个
     * 说「实现者带 `edit-code`」的包，在那份技能还没装的时候，那位实现
     * 者**就是少了那一样**，而模型会照着档案那句话去干它干不了的事。
     */
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const roster = runtime.sessions.rosterOf(session.ref);
    expect(roster?.missingSkills.get("implementer")).toEqual(["edit-code", "run-tests"]);
    expect(roster?.missingSkills.get("planner")).toEqual(["decompose"]);
    await runtime.shutdown();
  });

  it("**没装包的会话就是没有舰队**", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create();
    expect(runtime.sessions.rosterOf(session.ref)).toBeUndefined();
    await runtime.shutdown();
  });

  it("**拿到手的是副本，改它碰不到这条会话**", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const first = runtime.sessions.rosterOf(session.ref)!;
    (first.byRole as Map<string, never>).clear();
    expect(runtime.sessions.rosterOf(session.ref)?.byRole.size).toBe(3);
    await runtime.shutdown();
  });

  it("**规划者那一位就是舰队里的那一份**，不是另一个引用", async () => {
    const runtime = await ready();
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: EXECUTORS,
    });
    const roster = runtime.sessions.rosterOf(session.ref)!;
    expect(roster.plannedBy).toEqual(roster.byRole.get("planner"));
    expect(roster.planFirst).toBe(true);
    await runtime.shutdown();
  });
});

/**
 * **直接调那一步。**
 *
 * 上面那条走的是 `sessions.create`，而包那一侧先校验了一次规划者
 * ——所以走那条路永远到不了这一步的检查。但这一步**仍然要有**：
 * `byRole.get()` 回的是 `T | undefined`，不判它就得写一个非空断言，
 * 而那等于让一个不在舰队里的名字冒充成档案引用往下走。
 */
describe("舰队落成那一步自己也站得住", () => {
  it("**同一个包绑第二条会话：档案更新，不是当场失败**", async () => {
    /*
     * `create` 撞到同名会抛。跳过也不行——跳过会让改过 roster 的新版本
     * 静默用着旧档案。
     */
    const runtime = await ready();
    const pack: ScenarioPack = {
      ...OFFICIAL_CODING_PACK,
      id: "acme.rebind",
      tools: [],
      needs: { hostCapabilities: [] },
      permissions: { tools: [], network: [], paths: [] },
      roster: [{ role: "worker", skills: [], writes: false }],
      planning: { plannedBy: "worker", planFirst: true },
    };
    const first = registerPackRoster({
      pack,
      characters: runtime.characters,
      skillRefOf: () => undefined,
    });
    const changed: ScenarioPack = { ...pack, roster: [{ role: "worker", skills: [], writes: true }] };
    const second = registerPackRoster({
      pack: changed,
      characters: runtime.characters,
      skillRefOf: () => undefined,
    });
    expect(second.byRole.get("worker")).toEqual(first.byRole.get("worker"));
    // **跟着新版本走**：原来只读，现在能写。
    expect(runtime.characters.resolve(second.byRole.get("worker")!).input.posture).toBeUndefined();
    await runtime.shutdown();
  });
});

/**
 * **`planFirst` 真的改得动这一次的默认模式。**
 *
 * 这一项原来也只到「registry 报得出」：包里写着 `planFirst`，而没有
 * 任何一处读它。
 */
describe("包说的「先不先计划」生效", () => {
  const call = (id: string, name: string, args: unknown) => ({
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });
  const say = (text: string) => ({
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  });

  const bare = (id: string, planFirst: boolean): ScenarioPack => ({
    ...OFFICIAL_CODING_PACK,
    id,
    tools: [],
    needs: { hostCapabilities: [] },
    permissions: { tools: [], network: [], paths: [] },
    roster: [{ role: "worker", skills: [], writes: true }],
    planning: { plannedBy: "worker", planFirst },
  });

  /** 不点名模式跑一轮，回工具结果那几行。 */
  async function runWith(planFirst: boolean, named?: "plan" | "build"): Promise<readonly string[]> {
    const turns: { readonly frames: readonly string[] }[] = [];
    const host = createMemoryHost({
      network: { model: true },
      capabilities: { "workspace.write": "present", "workspace.command": "present" },
      script: { turns },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", kinds: ["local_write"] },
      ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create({ pack: bare(`acme.plan-${String(planFirst)}`, planFirst) });
    turns.push(call("t1", "write", { path: "note.md", text: "hi" }), say("done"));
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "write it" }],
      },
      // 不给 `named` 就是**不点名**——那几条测的正是「不点名时用哪一档」。
      agent: {
        idempotencyKey: `plan-${String(planFirst)}-${Math.random()}`,
        ...(named === undefined ? {} : { mode: named }),
      },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") {
          results.push(event.text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    await runtime.shutdown();
    return results;
  }

  it("**`planFirst: true` 时不点名就是计划态：那一笔写不成**", async () => {
    // plan 那一档 `mayMutateFiles` 是 false，而且**理由说得出来**。
    expect((await runWith(true)).join("\n")).toContain('The "read-only" mode may not change files');
  }, 30_000);

  it("**点了名的照点的算**——包配的是默认，不是天花板", async () => {
    /*
     * 包说「不必先计划」，而这一次明写了 `plan`。**明写的赢**：包那一层
     * 配的是「不点名时用哪一档」，不是「只能用哪一档」。反过来的话，一个
     * 想先想清楚的人会被他装的包剥夺这个选择。
     */
    expect((await runWith(false, "plan")).join("\n")).toContain('The "read-only" mode may not change files');
  }, 30_000);

  it("**`planFirst: false` 时不点名就是建造态：真的落盘了**", async () => {
    /*
     * 两条合起来才算数：一条绿另一条也绿，可能只是「两次都没写成」。
     * 这一条核的是**真的写了**，不是「没被拒」。
     */
    expect((await runWith(false)).join("\n")).toContain("wrote note.md");
  }, 30_000);
});

describe("包身份是任意字符串：落成档案身份时既出不了界，也撞不上别人", () => {
  it("**带 `/`、`..`、`:`、空格、NUL 的包身份和角色名照样落得成档案，身份只在引用收得下的字符里**", async () => {
    const runtime = await ready();
    const odd: ScenarioPack = {
      id: "../../etc/passwd \u0000 C:\\pack:x",
      roster: [{ role: "../worker /:x", skills: [], writes: false }],
    };
    const roster = registerPackRoster({ pack: odd, characters: runtime.characters, skillRefOf: () => undefined });
    const ref = roster.byRole.get("../worker /:x")!;
    expect(ref.id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/);
    expect(ref.id).not.toContain("/");
    expect(ref.id).not.toContain("\\");
    expect(ref.id).not.toContain("\u0000");
    expect(runtime.characters.resolve(ref).input.name).toBe("../worker /:x");
    await runtime.shutdown();
  });

  it("**`包 a:b + 角色 c` 和 `包 a + 角色 b:c` 是两份档案**；原样形和编码形也撞不上", async () => {
    const runtime = await ready();
    const one = registerPackRoster({ pack: { id: "a:b", roster: [{ role: "c", skills: [], writes: false }] }, characters: runtime.characters, skillRefOf: () => undefined });
    const two = registerPackRoster({ pack: { id: "a", roster: [{ role: "b:c", skills: [], writes: false }] }, characters: runtime.characters, skillRefOf: () => undefined });
    const plain = registerPackRoster({ pack: { id: "pack..x", roster: [{ role: "y", skills: [], writes: false }] }, characters: runtime.characters, skillRefOf: () => undefined });
    const dotted = registerPackRoster({ pack: { id: ".x", roster: [{ role: "y", skills: [], writes: false }] }, characters: runtime.characters, skillRefOf: () => undefined });
    const ids = [one.byRole.get("c")!.id, two.byRole.get("b:c")!.id, plain.byRole.get("y")!.id, dotted.byRole.get("y")!.id];
    expect(new Set(ids).size).toBe(4);
    // 普通的身份照原样拼，不改形状。
    expect(plain.byRole.get("y")!.id).toBe("pack..x:y");
    await runtime.shutdown();
  });

  it("**太长的身份落成定长摘要**，照样是一个收得下的引用", async () => {
    const runtime = await ready();
    const roster = registerPackRoster({ pack: { id: "p".repeat(400), roster: [{ role: "r", skills: [], writes: false }] }, characters: runtime.characters, skillRefOf: () => undefined });
    expect(roster.byRole.get("r")!.id.length).toBeLessThanOrEqual(256);
    await runtime.shutdown();
  });
});
