import { describe, expect, it } from "vitest";
import { CODING_EXECUTORS, createPackRegistry, createRuntime, createToolCatalog, OFFICIAL_CODING_PACK, RESEARCH_EXECUTORS, validatePack, type PackRegistry, type PolicyRule, type PrologueError, type ToolRegistration, type ScenarioPack, type ToolCatalog } from "../src/index.js";
import { OFFICIAL_RESEARCH_PACK, resolvePackConfig } from "../src/experimental.js";
import { createToolInvoker } from "../src/tool/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const ALL_CODING = Object.values(CODING_EXECUTORS);
const HOST = ["workspace.read", "workspace.write", "workspace.command", "network"];

function pack(over: Partial<ScenarioPack> = {}): ScenarioPack {
  return {
    id: "acme.profile",
    version: "1.0.0",
    source: { kind: "app-embedded" },
    permissions: { tools: [], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [], executors: [] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: {},
    tools: [],
    ...over,
  };
}

interface Bench {
  registry: PackRegistry;
  catalog: ToolCatalog;
}

function bench(over: Partial<{ host: readonly string[]; executors: readonly string[] }> = {}): Bench {
  const catalog = createToolCatalog();
  const registry = createPackRegistry({
    catalog,
    hostCapabilities: () => over.host ?? HOST,
    executors: () => over.executors ?? ALL_CODING,
  });
  return { registry, catalog };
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

describe("包形状", () => {
  it("**两个官方样例包都过得了校验**", () => {
    expect(() => validatePack(OFFICIAL_CODING_PACK)).not.toThrow();
    expect(() => validatePack(OFFICIAL_RESEARCH_PACK)).not.toThrow();
  });

  it("**没有舰队就不是场景包**——那只是个配置文件", () => {
    expect(fail(() => validatePack(pack({ roster: [] }))).safeMessage).toContain("config file");
  });

  it("**规划者得是舰队里的一槽**", () => {
    const error = fail(() =>
      validatePack(pack({ planning: { plannedBy: "nobody", planFirst: true } })),
    );
    // 不核的话，那一次 Run 会在要开始规划的那一刻才失败。
    expect(error.safeMessage).toContain("not one of its roles");
  });

  it("**同一个角色两槽是冲突**", () => {
    expect(
      fail(() =>
        validatePack(
          pack({
            roster: [
              { role: "planner", skills: [], writes: false },
              { role: "planner", skills: [], writes: true },
            ],
          }),
        ),
      ).code,
    ).toBe("SCENARIO_PACK_INVALID");
  });

  it.each([["空的", ""], ["大写的", "Acme"]])("**id %s → 拒**", (_why, id) => {
    expect(fail(() => validatePack(pack({ id }))).code).toBe("SCENARIO_PACK_INVALID");
  });

  it.each([["不是三段", "1.0"], ["有前导零", "1.02.0"], ["带 v", "v1.0.0"]])(
    "**版本 %s → 拒**",
    (_why, version) => {
      expect(fail(() => validatePack(pack({ version }))).code).toBe("SCENARIO_PACK_INVALID");
    },
  );

  it("**同一个工具贡献两次是冲突**", () => {
    const one = OFFICIAL_CODING_PACK.tools[0]!;
    const error = fail(() =>
      validatePack(
        pack({
          permissions: { tools: [one.registration.name], network: [], paths: [] },
          tools: [one, one],
        }),
      ),
    );
    // 不拦的话，登记那一步会撞上「同名已存在」，然后整包回滚——
    // 而人看到的是一次莫名的启用失败，而不是「你写重了」。
    expect(error.safeMessage).toContain("twice");
  });

  it("**一个包标了两样写后检查 → 拒**——一次写入只问一个执行器，问哪一个说不清", () => {
    const check = OFFICIAL_CODING_PACK.tools.find((one) => one.afterWriteCheck === true)!;
    const other = { ...check, registration: { ...check.registration, name: "acme.check-again" } };
    const error = fail(() =>
      validatePack(
        pack({
          permissions: { tools: [check.registration.name, other.registration.name], network: [], paths: [] },
          tools: [check, other],
        }),
      ),
    );
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(error.safeMessage).toContain(`"${check.registration.name}", "acme.check-again"`);
    expect(error.safeMessage).toContain("at most one after-write check");
  });

  it.each([['字符串 "true"', "true"], ["数字 1", 1], ["布尔 false", false]])(
    "**写后检查的标记写成 %s → 拒**——只收 true，不猜它想不想标",
    (_why, value) => {
      const check = OFFICIAL_CODING_PACK.tools.find((one) => one.afterWriteCheck === true)!;
      // 从 JSON 读进来的包：类型拦不住这几种写法。
      const odd = { ...check, afterWriteCheck: value as never };
      const error = fail(() =>
        validatePack(
          pack({ permissions: { tools: [check.registration.name], network: [], paths: [] }, tools: [odd] }),
        ),
      );
      expect(error.code).toBe("SCENARIO_PACK_INVALID");
      expect(error.safeMessage).toContain(`"${check.registration.name}"`);
      // 和记忆写策略那一条一样，把写错的值原样点出来，作者才看得出错在哪。
      expect(error.safeMessage).toContain(`sets afterWriteCheck to ${JSON.stringify(value)}, which is not a marker`);
      expect(error.safeMessage).toContain("mark the after-write check with true");
    },
  );
});

describe("形状里还得有：来源、权限、记忆", () => {
  it("**来源写分支名 → 拒**", () => {
    const error = fail(() =>
      validatePack(
        pack({ source: { kind: "pinned", at: { kind: "git", repository: "r", commit: "main" } } }),
      ),
    );
    // 借的是 Skill 那一册那条钉死规则，三处共用一份。
    expect(error.safeMessage).toContain("full commit sha");
  });

  it("**钉死的来源过得去**", () => {
    expect(() =>
      validatePack(
        pack({ source: { kind: "pinned", at: { kind: "git", repository: "r", commit: "a".repeat(40) } } }),
      ),
    ).not.toThrow();
  });

  it("**贡献的工具没在权限里声明 → 拒**", () => {
    const one = OFFICIAL_CODING_PACK.tools[0]!;
    const error = fail(() => validatePack(pack({ tools: [one] })));
    // 不核的话，「装上之后会拿到什么」和实际装进去的就是两回事——
    // 而人是照着前者点的头。
    expect(error.safeMessage).toContain("not declared in this pack's permissions");
  });

  it("**没有「默认自动记」这一档**", () => {
    const error = fail(() =>
      validatePack(pack({ memory: { scope: "session", write: "auto" as never } })),
    );
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(error.safeMessage).toContain("deny, explicit-only, or policy-governed");
  });

  it("**三档写策略都收**", () => {
    for (const write of ["deny", "explicit-only", "policy-governed"] as const) {
      expect(() => validatePack(pack({ memory: { scope: "app", write } })), write).not.toThrow();
    }
  });

  it("**两个官方包各自明写了记忆策略**", () => {
    // 编码剖面不写记忆；研究剖面明写才记——两边都不是「默认自动」。
    expect(OFFICIAL_CODING_PACK.memory).toEqual({ scope: "session", write: "deny" });
    expect(OFFICIAL_RESEARCH_PACK.memory.write).toBe("explicit-only");
  });

  it("**两个官方包的贡献都在自己声明的权限里**", () => {
    for (const one of [OFFICIAL_CODING_PACK, OFFICIAL_RESEARCH_PACK]) {
      for (const tool of one.tools) {
        expect(one.permissions.tools, `${one.id}/${tool.registration.name}`).toContain(
          tool.registration.name,
        );
      }
    }
  });
});

describe("包不能关掉硬边界", () => {
  it("**占系统工具的名字 → 拒**", () => {
    const error = fail(() =>
      validatePack(
        pack({
          permissions: { tools: ["run-command"], network: [], paths: [] },
          tools: [
            {
              registration: {
                name: "run-command",
                version: "1",
                description: "d",
                parameters: {},
                effectKind: "mutate-local",
                timeoutMs: 1_000,
                idempotency: "none",
              },
              executor: "acme.shell",
            },
          ],
        }),
      ),
    );
    expect(error.safeMessage).toContain("system tool");
  });

  it.each(["mutate-local", "mutate-external", "user-visible", "unknown"] as const)(
    "**写后检查标在 %s 的工具上 → 拒**——SDK 每次写入后直接调它，不过审批",
    (effectKind) => {
      const check = OFFICIAL_CODING_PACK.tools.find((one) => one.afterWriteCheck === true)!;
      const publish = { ...check, registration: { ...check.registration, name: "acme.publish", effectKind } };
      const error = fail(() =>
        validatePack(pack({ permissions: { tools: ["acme.publish"], network: [], paths: [] }, tools: [publish] })),
      );
      expect(error.code).toBe("SCENARIO_PACK_INVALID");
      expect(error.safeMessage).toContain('"acme.publish"');
      expect(error.safeMessage).toContain("must be safe-read");
    },
  );

  it("**贡献一条放行的规则 → 拒**", () => {
    expect(
      fail(() => validatePack(pack({ rules: [{ effect: "allow" as never, why: "we need it" }] })))
        .safeMessage,
    ).toContain("tighten");
  });

  it("**加严的规则可以带**", () => {
    expect(() =>
      validatePack(pack({ rules: [{ effect: "hard-deny", why: "this profile never runs commands" }] })),
    ).not.toThrow();
  });

  it("**没说执行器的工具 → 拒**", () => {
    expect(
      fail(() =>
        validatePack(
          pack({
            permissions: { tools: ["acme.thing"], network: [], paths: [] },
            tools: [
              {
                registration: {
                  name: "acme.thing",
                  version: "1",
                  description: "d",
                  parameters: {},
                  effectKind: "safe-read",
                  timeoutMs: 1_000,
                  idempotency: "pure",
                },
                executor: "",
              },
            ],
          }),
        ),
      ).code,
    ).toBe("SCENARIO_PACK_INVALID");
  });
});

describe("盖不盖得住：硬边界 › 地板 › App › 包 › 模块默认", () => {
  it("**包盖得住模块默认**", () => {
    expect(resolvePackConfig({ moduleDefault: { maxTurns: 20 }, pack: { maxTurns: 60 } })).toEqual({
      maxTurns: 60,
    });
  });

  it("**App 盖得住包**——App 是最终装配者", () => {
    expect(
      resolvePackConfig({ moduleDefault: { maxTurns: 20 }, pack: { maxTurns: 60 }, app: { maxTurns: 8 } }),
    ).toEqual({ maxTurns: 8 });
  });

  it("**地板盖得住 App,也就盖得住其余全部**", () => {
    expect(
      resolvePackConfig({
        moduleDefault: { maxTurns: 20 },
        pack: { maxTurns: 60 },
        app: { maxTurns: 8 },
        floor: { maxTurns: 4 },
      }),
    ).toEqual({ maxTurns: 4 });
  });

  it("**没人说的那几项照旧用模块默认**", () => {
    expect(resolvePackConfig({ moduleDefault: { a: 1, b: 2 }, pack: { b: 3 } })).toEqual({ a: 1, b: 3 });
  });
});

describe("启用：舰队与默认启动生效", () => {
  it("**启用之后舰队和计划配置查得到**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    expect(kit.registry.roster().map((one) => one.role)).toEqual(["planner", "implementer", "reviewer"]);
    // 只读的审查者：看得见全部，改不动任何一行。
    expect(kit.registry.roster().find((one) => one.role === "reviewer")?.writes).toBe(false);
    expect(kit.registry.planning()).toEqual({ plannedBy: "planner", planFirst: true });
  });

  it("**研究包默认先计划,探索者带搜索技能集**", () => {
    const kit = bench({ executors: [RESEARCH_EXECUTORS.extract] });
    kit.registry.prepare(OFFICIAL_RESEARCH_PACK);
    kit.registry.enable("prologue.research");
    expect(kit.registry.planning()?.planFirst).toBe(true);
    expect(kit.registry.roster().find((one) => one.role === "explorer")?.skills).toEqual([
      "web-search",
      "page-extract",
      "cite",
    ]);
    // 工人只读。
    expect(kit.registry.roster().every((one) => !one.writes)).toBe(true);
    // 网页抽取的默认配置也来自这个包。
    expect(kit.registry.packConfig().source).toEqual({ extractMaxChars: 4_000, extractOnEmpty: "fail" });
  });

  it("**准备完还没启用：目录里什么都没有**", () => {
    const kit = bench();
    const ready = kit.registry.prepare(OFFICIAL_CODING_PACK);
    expect(ready.state).toBe("prepared");
    expect(kit.catalog.listWithState()).toEqual([]);
  });

  it("**准备着但没启用的那一包,舰队不生效**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    // 准备 ≠ 启用：这时问舰队应该是空的。
    expect(kit.registry.roster()).toEqual([]);
    expect(kit.registry.planning()).toBeUndefined();
    expect(kit.registry.packConfig()).toEqual({});
  });

  it("**没准备过的启用不了**", () => {
    const kit = bench();
    expect(fail(() => kit.registry.enable("nope")).code).toBe("SCENARIO_PACK_INVALID");
  });
});

describe("官方编码包那四样：点得了名，也真跑得起来", () => {
  const NAMES = [
    "coding.git-status",
    "coding.find-symbol",
    "coding.edit-notebook-cell",
    "coding.format-after-write",
    "coding.diagnose-after-write",
  ];

  it("**四样都进了同一本目录,而且都可调**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const on = kit.registry.enable("prologue.coding");
    expect(on.state).toBe("enabled");
    expect(on.tools.slice().sort()).toEqual(NAMES.slice().sort());
    // **同一本目录**：包不给自己的工具另开一本，也就开不了旁路。
    expect(kit.catalog.list().map((one) => one.name).sort()).toEqual(NAMES.slice().sort());
  });

  it("**冻一份给这一次 Run,四样都在里面**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    const frozen = kit.catalog.freeze();
    for (const name of NAMES) {
      expect(frozen.get(name, "1"), name).toBeDefined();
    }
  });

  it("**git 那一样是只读的**——写 git 是后置口子", () => {
    const git = OFFICIAL_CODING_PACK.tools.find((one) => one.registration.name === "coding.git-status");
    expect(git?.registration.effectKind).toBe("safe-read");
    expect(git?.registration.description).toContain("never writes");
  });

  it("**改 notebook 和格式化都会过门,而且按文件上锁**", () => {
    for (const name of ["coding.edit-notebook-cell", "coding.format-after-write"]) {
      const one = OFFICIAL_CODING_PACK.tools.find((tool) => tool.registration.name === name);
      // 不是 `safe-read`：它们真的改盘上的文件。
      expect(one?.registration.effectKind, name).toBe("mutate-local");
      // 同一个文件必须分波，否则两次改会互相盖掉。
      expect(one?.registration.lockOn, name).toEqual(["path"]);
    }
  });

  it("**格式化说清了它算这次写入的一部分**", () => {
    const one = OFFICIAL_CODING_PACK.tools.find(
      (tool) => tool.registration.name === "coding.format-after-write",
    );
    expect(one?.registration.description).toContain("same effect chain");
  });

  it("**四样各指一个插件缝,SDK 自己一个执行器都不带**", () => {
    expect(OFFICIAL_CODING_PACK.tools.map((one) => one.executor).sort()).toEqual(
      ALL_CODING.slice().sort(),
    );
  });
});

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NAMES = [
  "coding.git-status",
  "coding.find-symbol",
  "coding.edit-notebook-cell",
  "coding.format-after-write",
  "coding.diagnose-after-write",
] as const;
/** Advertised OpenAI-compatible names. Independent of production encoding. */
const WIRE = {
  "coding.git-status": "coding_git-status",
  "coding.find-symbol": "coding_find-symbol",
  "coding.edit-notebook-cell": "coding_edit-notebook-cell",
  "coding.format-after-write": "coding_format-after-write",
  "coding.diagnose-after-write": "coding_diagnose-after-write",
  "acme.talk-a-lot": "acme_talk-a-lot",
} as const;

describe("那四样真的跑得起来，而且停掉之后不是「不存在」", () => {
  const ARGS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    "coding.git-status": {},
    "coding.find-symbol": { symbol: "createRuntime" },
    "coding.edit-notebook-cell": { path: "a.ipynb", cellId: "c1", source: "print(1)" },
    "coding.format-after-write": { path: "a.ts" },
    "coding.diagnose-after-write": { path: "a.ts" },
  };

  /** 装一台真 Runtime、一本真目录、一个真调用器，把包启用进去。 */
  async function wired(over: { readonly rules?: readonly PolicyRule[] } = {}) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      // 包贡献的工具照样过门；这里明写放行，好让「跑起来」这件事看得见。
      rules: over.rules ?? [
        // 包贡献的工具在门上是 `tool` 这一类——**和别的工具一模一样**。
        { source: "user", effect: "allow", match: { what: "tool" } },
      ],
    });
    const catalog = createToolCatalog();
    const registry = createPackRegistry({
      catalog,
      hostCapabilities: () => HOST,
      executors: () => ALL_CODING,
    });
    registry.prepare(OFFICIAL_CODING_PACK);
    registry.enable("prologue.coding");
    return { runtime, catalog, registry };
  }

  function invokerOn(kit: Awaited<ReturnType<typeof wired>>) {
    let n = 0;
    return createToolInvoker({
      // **冻住的那一份**，就是这一次 Run 用的那本。
      catalog: kit.catalog.freeze(),
      effects: kit.runtime.effects,
      resources: kit.runtime.resources,
      // 包贡献的不在系统闭集里，所以这份名单是空的——它们走目录那条路。
      allowed: [],
      observation: { maxLines: 50, maxBytes: 2_000 },
      newNonce: () => `n-${(n += 1)}`,
    });
  }

  it("**四样各自被点名一次,各自真的跑到了执行器**", async () => {
    const kit = await wired();
    const invoker = invokerOn(kit);
    const ran: { name: string; args: Readonly<Record<string, unknown>> }[] = [];
    const run = async (input: {
      readonly registration: ToolRegistration;
      readonly args: Readonly<Record<string, unknown>>;
    }): Promise<string> => {
      // 插件缝那一侧：真实执行器会在这儿干活。
      ran.push({ name: input.registration.name, args: input.args });
      return `${input.registration.name} ok`;
    };

    for (const name of NAMES) {
      const observation = await invoker.invoke({
        request: { name, args: ARGS[name] ?? {} },
        run,
        recheck: () => true,
        now: await kit.runtime.readClock(),
      });
      expect(observation.text, name).toContain(`${name} ok`);
      expect(observation.untrusted, name).toBe(true);
    }
    // **各自一次，参数原样到达。**
    expect(ran.map((one) => one.name)).toEqual([...NAMES]);
    expect(ran[2]?.args).toEqual({ path: "a.ipynb", cellId: "c1", source: "print(1)" });
    await kit.runtime.shutdown();
  });

  it("**参数不对就不跑**——形状是登记里那一份说了算", async () => {
    const kit = await wired();
    const invoker = invokerOn(kit);
    let ran = 0;
    const now = await kit.runtime.readClock();
    const error = await failureAsync(() =>
      invoker.invoke({
        // 少了 `cellId`：改哪一个单元格没说。
        request: { name: "coding.edit-notebook-cell", args: { path: "a.ipynb", source: "x" } },
        run: async () => {
          ran += 1;
          return "";
        },
        recheck: () => true,
        now,
      }),
    );
    expect(error.code).toBe("TOOL_ARGUMENTS_INVALID");
    expect(ran).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**把包停掉：报「不可用」,不是「没有这个名字」**", async () => {
    const kit = await wired();
    kit.registry.disable("prologue.coding");
    const invoker = invokerOn(kit);
    const now = await kit.runtime.readClock();
    for (const name of NAMES) {
      const error = await failureAsync(() =>
        invoker.invoke({
          request: { name, args: ARGS[name] ?? {} },
          run: async () => "",
          recheck: () => true,
          now,
        }),
      );
      /*
       * **这一条是这一格的完成门。**
       *
       * 报 `TOOL_UNKNOWN` 的话，模型会以为自己记错了名字，换个拼法
       * 再试一遍；而人看到的是一个凭空消失的工具。
       */
      expect(error.code, name).toBe("TOOL_UNAVAILABLE");
      expect(error.safeMessage, name).toContain("exists but is unavailable");
    }
    await kit.runtime.shutdown();
  });

  it("**真没有的名字仍然报「没有这个名字」**——两种要分得开", async () => {
    const kit = await wired();
    const invoker = invokerOn(kit);
    const now = await kit.runtime.readClock();
    const error = await failureAsync(() =>
      invoker.invoke({
        request: { name: "coding.nope", args: {} },
        run: async () => "",
        recheck: () => true,
        now,
      }),
    );
    expect(error.code).toBe("TOOL_UNKNOWN");
    await kit.runtime.shutdown();
  });

  it("**卸载之后报的是「退役了」**,和「停用」也分得开", async () => {
    const kit = await wired();
    kit.registry.uninstall("prologue.coding");
    const invoker = invokerOn(kit);
    const now = await kit.runtime.readClock();
    const error = await failureAsync(() =>
      invoker.invoke({
        request: { name: "coding.git-status", args: {} },
        run: async () => "",
        recheck: () => true,
        now,
      }),
    );
    expect(error.code).toBe("TOOL_UNAVAILABLE");
    expect(error.safeMessage).toContain("retired");
    await kit.runtime.shutdown();
  });
});

describe("执行器缺了：报不可用，不从目录里消失", () => {
  it("**少一个执行器 → 那一样留在目录里但不可调**", () => {
    const kit = bench({ executors: ALL_CODING.filter((one) => one !== CODING_EXECUTORS.symbols) });
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const on = kit.registry.enable("prologue.coding");
    expect(on.unavailable).toEqual(["coding.find-symbol"]);
    expect(on.tools).not.toContain("coding.find-symbol");

    // **还在清单上**，只是标着不可调——从清单里消失就等于假装它从来没有过。
    const listed = kit.catalog.listWithState().find((one) => one.registration.name === "coding.find-symbol");
    expect(listed?.state).toBe("disabled");
    // 冻给这一次 Run 的那一份里它不可调。
    expect(kit.catalog.freeze().get("coding.find-symbol")).toBeUndefined();
  });

  it("**一个执行器都没有 → 四样全在目录里,全不可调**", () => {
    const kit = bench({ executors: [] });
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const on = kit.registry.enable("prologue.coding");
    expect(on.tools).toEqual([]);
    expect(on.unavailable).toHaveLength(5);
    expect(kit.catalog.listWithState()).toHaveLength(5);
  });
});

describe("缺依赖：整体不可用，副作用为零", () => {
  it("**缺 Host 能力 → 不启用,而且说得出缺什么**", () => {
    const kit = bench({ host: ["workspace.read"] });
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const on = kit.registry.enable("prologue.coding");
    expect(on.state).toBe("prepared");
    expect(on.why).toContain("workspace.write");
    // **副作用为零**：一个工具都没写进目录。
    expect(kit.catalog.listWithState()).toEqual([]);
  });

  it("**不是「部分已开」**", () => {
    const kit = bench({ host: [] });
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const on = kit.registry.enable("prologue.coding");
    expect(on.tools).toEqual([]);
    expect(kit.registry.roster()).toEqual([]);
    expect(kit.registry.planning()).toBeUndefined();
  });
});

describe("停用与卸载", () => {
  it("**停用之后四样报不可用,但没从目录里消失**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    const off = kit.registry.disable("prologue.coding");
    expect(off.state).toBe("disabled");
    expect(off.tools).toEqual([]);
    expect(off.unavailable).toHaveLength(5);
    expect(kit.catalog.listWithState()).toHaveLength(5);
    expect(kit.catalog.listWithState().every((one) => one.state === "disabled")).toBe(true);
    // 舰队也跟着不生效了。
    expect(kit.registry.roster()).toEqual([]);
  });

  it("**停用之后可以再启用**——开的是那几条已有的登记,不是再登记一遍", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    kit.registry.disable("prologue.coding");
    const again = kit.registry.enable("prologue.coding");
    expect(again.state).toBe("enabled");
    expect(again.tools).toHaveLength(5);
    expect(kit.catalog.list()).toHaveLength(5);
    // 还是那四条，不是新的四条。
    expect(kit.catalog.listWithState()).toHaveLength(5);
  });

  it("**没启用过就卸载 → 目录里没有要退役的东西**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.uninstall("prologue.coding");
    expect(kit.catalog.listWithState()).toEqual([]);
  });

  it("**重新启用时执行器少了,那一样跟着变成不可调**", () => {
    const catalog = createToolCatalog();
    let executors: readonly string[] = ALL_CODING;
    const registry = createPackRegistry({
      catalog,
      hostCapabilities: () => HOST,
      executors: () => executors,
    });
    registry.prepare(OFFICIAL_CODING_PACK);
    expect(registry.enable("prologue.coding").tools).toHaveLength(5);
    registry.disable("prologue.coding");
    executors = ALL_CODING.filter((one) => one !== CODING_EXECUTORS.formatter);
    const again = registry.enable("prologue.coding");
    expect(again.unavailable).toEqual(["coding.format-after-write"]);
    expect(again.tools).toHaveLength(4);
  });

  it("**卸载是立墓碑,不是删掉**——退役的形状不能悄悄复活", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    kit.registry.uninstall("prologue.coding");
    const listed = kit.catalog.listWithState();
    expect(listed).toHaveLength(5);
    expect(listed.every((one) => one.state === "tombstoned")).toBe(true);
    expect(kit.registry.get("prologue.coding")).toBeUndefined();
  });
});

/*
 * 上面那几组测的是**包自己**：目录、状态机、回滚、覆盖链。它们各建
 * 一本目录、一个调用器，所以证明的是「这一册的行为对」。
 *
 * 这一组测的是另一件事：**从公开入口装进去，模型点得到、真跑到执行器**。
 * 分册第一行写着「在建 Session 时注入」，而在这条路通之前，`sessions
 * .create` 收不下一个包——App 无从注入。旁挂一本目录能让上面那几组
 * 全绿，却答不了「这台 Runtime 上到底能不能用」。
 */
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
  function codingExecutors(ran: { name: string; args: Readonly<Record<string, unknown>> }[]) {
    const note =
      (label: string) =>
      async (input: { readonly registration: ToolRegistration; readonly args: Readonly<Record<string, unknown>> }) => {
        ran.push({ name: input.registration.name, args: input.args });
        return `${label} ran ${input.registration.name}`;
      };
    return {
      [CODING_EXECUTORS.git]: note("git"),
      [CODING_EXECUTORS.symbols]: note("symbols"),
      [CODING_EXECUTORS.notebook]: note("notebook"),
      [CODING_EXECUTORS.formatter]: note("formatter"),
      [CODING_EXECUTORS.diagnostics]: note("diagnostics"),
    };
  }

  it("**装上就点得到,而且真跑到那个执行器**", async () => {
    const ran: { name: string; args: Readonly<Record<string, unknown>> }[] = [];
    const runtime = await createRuntime({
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
      executors: codingExecutors(ran),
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
    const runtime = await createRuntime({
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
          if (event.type === "model-response-repair") repairs += 1;
          if (event.type === "tool-result") said = event.text;
          if (event.type === "failed") failed = event.error;
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      return { said, failed, repairs };
    };

    const mine = await askOn(
      await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, executors: codingExecutors(ran) }),
    );
    const theirs = await askOn(await runtime.sessions.create());

    expect(mine.said).toContain("git ran coding.git-status");
    /*
     * 没装包的那条根本没把这个名字写进模型名单。模型硬点这个线上名
     * 会在协议边界被拒，执行器一次都不会多被叫到。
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
    const runtime = await createRuntime({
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
      await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, executors: codingExecutors([]) }),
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
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    const error = await failureAsync(() =>
      runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, executors: codingExecutors([]) }),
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
  const CHATTY = "acme.chatty";
  function chattyPack(maxLines: number): ScenarioPack {
    return pack({
      id: "acme.talk",
      needs: { hostCapabilities: [], executors: [CHATTY] },
      config: { tool: { observation: { maxLines } } },
      permissions: { tools: ["acme.talk-a-lot"], network: [], paths: [] },
      tools: [
        {
          registration: {
            name: "acme.talk-a-lot",
            version: "1",
            description: "says a lot",
            parameters: {},
            effectKind: "safe-read",
            timeoutMs: 1_000,
            idempotency: "pure",
          },
          executor: CHATTY,
        },
      ],
    });
  }

  /** 让模型点一次那个多话的工具，把观察原样交回来。 */
  async function observationWith(input: {
    readonly config?: Parameters<typeof createRuntime>[0]["config"];
    readonly pack?: ScenarioPack;
  }): Promise<string> {
    const runtime = await createRuntime({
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
        executors: { [CHATTY]: async () => [...Array(10).keys()].map((n) => `line ${n}`).join("\n") },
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
    // 包说两行，所以第三行往后不该在。
    expect(tight).toContain("line 0");
    expect(tight).toContain("line 1");
    expect(tight).not.toContain("line 2");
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
    expect(loose).toContain("line 4");
    expect(loose).not.toContain("line 5");
  });
});

describe("失败不半启用", () => {
  it("**第二个工具登记不上 → 已经写进目录的全撤掉**", () => {
    const kit = bench();
    // 先占掉第二个名字，让这一包在写到它的时候撞上。
    kit.catalog.register({
      name: "coding.find-symbol",
      version: "9",
      description: "someone else's",
      parameters: {},
      effectKind: "safe-read",
      timeoutMs: 1_000,
      idempotency: "pure",
    });
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    const error = fail(() => kit.registry.enable("prologue.coding"));
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(error.safeMessage).toContain("rolled back");
    // 目录里只剩本来就在的那一条——**这一包写进去的全撤了**。
    expect(kit.catalog.listWithState().map((one) => one.registration.name)).toEqual(["coding.find-symbol"]);
    expect(kit.catalog.listWithState()[0]?.registration.version).toBe("9");
    expect(kit.registry.get("prologue.coding")?.state).toBe("prepared");
  });
});

describe("兼容的同一包可复用，不冲掉已有登记", () => {
  it("**同一包 prepare/enable 两次 → 目录还是那四条**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    const again = kit.registry.prepare(OFFICIAL_CODING_PACK);
    expect(again.state).toBe("enabled");
    expect(kit.registry.enable("prologue.coding").tools).toHaveLength(5);
    expect(kit.catalog.listWithState()).toHaveLength(5);
  });

  it("**同一身份不同内容 → 拒，已启用的原样在**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    const error = fail(() =>
      kit.registry.prepare(
        pack({
          id: "prologue.coding",
          version: "1.0.0",
          needs: OFFICIAL_CODING_PACK.needs,
        }),
      ),
    );
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(error.safeMessage).toContain("not compatible");
    expect(kit.registry.get("prologue.coding")?.state).toBe("enabled");
    expect(kit.catalog.list()).toHaveLength(5);
  });

  it("**同一身份不同版本 → 拒，也不把原工具撤掉**", () => {
    const kit = bench();
    kit.registry.prepare(OFFICIAL_CODING_PACK);
    kit.registry.enable("prologue.coding");
    const error = fail(() => kit.registry.prepare({ ...OFFICIAL_CODING_PACK, version: "1.0.1" }));
    expect(error.code).toBe("SCENARIO_PACK_INVALID");
    expect(kit.catalog.listWithState().every((one) => one.state !== "tombstoned")).toBe(true);
    expect(kit.registry.get("prologue.coding")?.version).toBe("1.0.0");
  });
});
