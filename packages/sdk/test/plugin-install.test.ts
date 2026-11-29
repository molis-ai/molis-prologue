import { describe, expect, it } from "vitest";
import { createRuntime, createToolCatalog, type BoundPlugin, type PolicyRule, type DomainRegistrar, type FetchedPlugin, type PluginInstaller, type PluginManifest, type PluginSource, type PrologueError, type ScanVerdict, type SkillSource, type ToolCatalog } from "../src/index.js";
import { createPluginInstaller } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const COMMIT = "a".repeat(40);

const MANIFEST: PluginManifest = {
  id: "acme.notes",
  version: "1.0.0",
  skills: [{ name: "summarise" }],
  tools: [{ name: "notes.search", executor: "acme.engine" }],
  permissions: { tools: ["notes.search"], network: [], paths: [] },
};

const PINNED: SkillSource = { kind: "git", repository: "https://git.acme.com/notes", commit: COMMIT };
const SOURCE: PluginSource = { from: PINNED, digest: "sha-1" };

/** 一域登记的账：收下过什么、撤过几次。 */
interface Ledger {
  admitted: BoundPlugin[];
  withdrawn: string[];
}

function registrar(over: Partial<{ domain: string; ledger: Ledger; admitThrows: unknown; withdrawThrows: unknown }> = {}): DomainRegistrar {
  const ledger = over.ledger;
  return {
    domain: over.domain ?? "skill",
    admit: async (bound) => {
      if (over.admitThrows !== undefined) {
        throw over.admitThrows;
      }
      ledger?.admitted.push(bound);
    },
    withdraw: async (id) => {
      ledger?.withdrawn.push(`${over.domain ?? "skill"}:${id}`);
      if (over.withdrawThrows !== undefined) {
        throw over.withdrawThrows;
      }
    },
  };
}

const ledger = (): Ledger => ({ admitted: [], withdrawn: [] });

interface Bench {
  installer: PluginInstaller;
  fetches: PluginSource[];
  scans: FetchedPlugin[];
}

function bench(over: Partial<{
  registrars: readonly DomainRegistrar[];
  manifest: PluginManifest;
  digest: string;
  fetchThrows: unknown;
  scan: (fetched: FetchedPlugin) => Promise<ScanVerdict>;
}> = {}): Bench {
  const fetches: PluginSource[] = [];
  const scans: FetchedPlugin[] = [];
  const installer = createPluginInstaller({
    fetch: async (source) => {
      fetches.push(source);
      if (over.fetchThrows !== undefined) {
        throw over.fetchThrows;
      }
      return { digest: over.digest ?? "sha-1", manifest: over.manifest ?? MANIFEST };
    },
    ...(over.scan === undefined
      ? {}
      : {
          scan: async (fetched: FetchedPlugin) => {
            scans.push(fetched);
            return over.scan!(fetched);
          },
        }),
    registrars: over.registrars ?? [],
  });
  return { installer, fetches, scans };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("流水线：全程零执行 payload", () => {
  it("**装完是 installed,贡献一个都还没进各域**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ domain: "skill", ledger: skill })] });
    const one = await kit.installer.install({ source: SOURCE });
    expect(one.state).toBe("installed");
    expect(one.id).toBe("acme.notes");
    // 装 ≠ 启用。
    expect(skill.admitted).toEqual([]);
  });

  it("**摘要对不上整包不装**", async () => {
    const kit = bench({ digest: "sha-other" });
    const error = await failure(() => kit.installer.install({ source: SOURCE }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(kit.installer.list()).toEqual([]);
  });

  it("**清单不合法就不装**", async () => {
    const kit = bench({
      manifest: { ...MANIFEST, tools: [{ name: "notes.search", executor: "" }] },
    });
    expect((await failure(() => kit.installer.install({ source: SOURCE }))).code).toBe(
      "PLUGIN_MANIFEST_INVALID",
    );
    expect(kit.installer.list()).toEqual([]);
  });

  it("**扫描器说不安全就不装**", async () => {
    const kit = bench({ scan: async () => ({ safe: false, why: "it shells out on load" }) });
    const error = await failure(() => kit.installer.install({ source: SOURCE }));
    expect(error.safeMessage).toContain("shells out");
    expect(kit.installer.list()).toEqual([]);
  });

  it("**扫描器说安全就装得上,而且它看到的是取回来那一份**", async () => {
    const kit = bench({ scan: async () => ({ safe: true, why: "" }) });
    await kit.installer.install({ source: SOURCE });
    expect(kit.scans[0]?.manifest.id).toBe("acme.notes");
  });

  it("**摘要和扫描不能互相替代**：摘要对得上也照样过扫描", async () => {
    let scanned = 0;
    const kit = bench({
      scan: async () => {
        scanned += 1;
        return { safe: true, why: "" };
      },
    });
    await kit.installer.install({ source: SOURCE });
    // 摘要对得上只说明「拿到的是发布者发的那一份」。
    expect(scanned).toBe(1);
  });
});

describe("来源要钉死", () => {
  it("**分支名装不上,而且一个字节都没取**", async () => {
    const kit = bench();
    const error = await failure(() =>
      kit.installer.install({
        source: { from: { kind: "git", repository: "r", commit: "main" }, digest: "sha-1" },
      }),
    );
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    // 判断在取包**之前**：网络一次都没走。
    expect(kit.fetches).toEqual([]);
  });

  it("**短 SHA 也不收**", async () => {
    const kit = bench();
    const error = await failure(() =>
      kit.installer.install({
        source: { from: { kind: "git", repository: "r", commit: "a1b2c3d" }, digest: "sha-1" },
      }),
    );
    // 借的是 Skill 那一册那条规则，理由原样带过来。
    expect(error.safeMessage).toContain("full commit sha");
  });

  it("**本机目录来源装得上**", async () => {
    const kit = bench();
    const one = await kit.installer.install({
      source: { from: { kind: "directory", path: "packages/acme-notes" }, digest: "sha-1" },
    });
    expect(one.state).toBe("installed");
  });
});

describe("启用：失败不得半启用", () => {
  it("**都收下了就启用**", async () => {
    const skill = ledger();
    const tool = ledger();
    const kit = bench({
      registrars: [registrar({ domain: "skill", ledger: skill }), registrar({ domain: "tool", ledger: tool })],
    });
    await kit.installer.install({ source: SOURCE });
    const on = await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    expect(on.state).toBe("enabled");
    expect(on.bound?.tools).toEqual(["notes.search"]);
    expect(skill.admitted).toHaveLength(1);
    expect(tool.admitted).toHaveLength(1);
  });

  it("**第二域没收成 → 整包回滚,状态退回 installed**", async () => {
    const skill = ledger();
    const tool = ledger();
    const kit = bench({
      registrars: [
        registrar({ domain: "skill", ledger: skill }),
        registrar({ domain: "tool", ledger: tool, admitThrows: new Error("the tool catalog was locked") }),
      ],
    });
    await kit.installer.install({ source: SOURCE });
    const error = await failure(() => kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(error.safeMessage).toContain("rolled back");
    // **每一域都撤过**——包括那个其实还没收下的。
    expect(skill.withdrawn).toEqual(["skill:acme.notes"]);
    expect(tool.withdrawn).toEqual(["tool:acme.notes"]);
    expect(kit.installer.get("acme.notes")?.state).toBe("installed");
    expect(kit.installer.get("acme.notes")?.bound).toBeUndefined();
  });

  it("**第一域就没收成也照样每一域都撤**", async () => {
    const skill = ledger();
    const tool = ledger();
    const kit = bench({
      registrars: [
        registrar({ domain: "skill", ledger: skill, admitThrows: new Error("nope") }),
        registrar({ domain: "tool", ledger: tool }),
      ],
    });
    await kit.installer.install({ source: SOURCE });
    await failure(() => kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] }));
    // 一个 `admit` 可能在抛出之前已经写了一半，所以每一域都撤一遍。
    expect(tool.withdrawn).toEqual(["tool:acme.notes"]);
  });

  it("**一域撤不掉不挡住别的域**", async () => {
    const tool = ledger();
    const kit = bench({
      registrars: [
        registrar({ domain: "skill", admitThrows: new Error("nope"), withdrawThrows: new Error("stuck") }),
        registrar({ domain: "tool", ledger: tool }),
      ],
    });
    await kit.installer.install({ source: SOURCE });
    await failure(() => kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] }));
    // 撤到一半停下来的话，剩下那几域会永远留着这一包的贡献。
    expect(tool.withdrawn).toEqual(["tool:acme.notes"]);
  });

  it("**停用着的包启用失败,还是停用着**——不悄悄提一档", async () => {
    let broken = false;
    const kit = bench({
      registrars: [
        {
          domain: "skill",
          admit: async () => {
            if (broken) {
              throw new Error("the catalog was locked");
            }
          },
          withdraw: async () => undefined,
        },
      ],
    });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    await kit.installer.disable("acme.notes");
    expect(kit.installer.get("acme.notes")?.state).toBe("disabled");

    broken = true;
    await failure(() => kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] }));
    // 没成功就是没成功——它该留在原来那一档，不该被提成 `installed`。
    expect(kit.installer.get("acme.notes")?.state).toBe("disabled");
  });

  it("**没重挂上的执行器不当还在**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    const on = await kit.installer.enable({ id: "acme.notes", executors: [] });
    expect(on.state).toBe("enabled");
    expect(on.bound?.tools).toEqual([]);
    expect(on.bound?.unavailable).toEqual(["notes.search"]);
  });

  it("**再启用一次是同一个,不重复登记**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    expect(skill.admitted).toHaveLength(1);
  });

  it("**没装过的启用不了**", async () => {
    const kit = bench();
    expect((await failure(() => kit.installer.enable({ id: "nope", executors: [] }))).code).toBe(
      "PLUGIN_INSTALL_FAILED",
    );
  });

  it("**启用着的时候不许直接覆盖装**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    const error = await failure(() => kit.installer.install({ source: SOURCE }));
    expect(error.safeMessage).toContain("disable it");
  });
});

describe("停用与卸载：贡献必须消失", () => {
  it("**停用之后贡献从各域撤掉,包还在**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    const off = await kit.installer.disable("acme.notes");
    expect(off.state).toBe("disabled");
    expect(off.bound).toBeUndefined();
    expect(skill.withdrawn).toEqual(["skill:acme.notes"]);
    expect(kit.installer.get("acme.notes")?.state).toBe("disabled");
  });

  it("**卸载之后贡献消失,包也不在清单上了**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    const gone = await kit.installer.uninstall("acme.notes");
    expect(gone.state).toBe("uninstalled");
    expect(skill.withdrawn).toEqual(["skill:acme.notes"]);
    expect(kit.installer.get("acme.notes")).toBeUndefined();
    expect(kit.installer.list()).toEqual([]);
  });

  it("**停用、卸载、同一个 id 重装只动运行时注册，不碰人给过的授权**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    // 人在 App 里给过的长期授权：权限层不是一域，安装器够不着它。
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host: createMemoryHost() });
    const grant: PolicyRule = { source: "user", effect: "allow", standing: true, match: { what: "tool", name: "notes.search" } };
    runtime.effects.remember(grant);
    try {
      await kit.installer.install({ source: SOURCE });
      await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
      await kit.installer.disable("acme.notes");
      await kit.installer.uninstall("acme.notes");
      expect(skill.withdrawn).toEqual(["skill:acme.notes", "skill:acme.notes"]);
      expect(runtime.effects.remembered()).toEqual([grant]);
      // 同一个 id 装回来：注册重新进各域，授权一直都在。
      await kit.installer.install({ source: SOURCE });
      const back = await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
      expect(back.state).toBe("enabled");
      expect(skill.admitted).toHaveLength(2);
      expect(runtime.effects.remembered()).toEqual([grant]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**停用之后可以再启用**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    await kit.installer.disable("acme.notes");
    const again = await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    expect(again.state).toBe("enabled");
    expect(again.bound?.tools).toEqual(["notes.search"]);
  });
});

describe("取消：半包能卸干净", () => {
  it("**开始之前就放弃 → 一个字节都没取**", async () => {
    const kit = bench();
    const error = await failure(() =>
      kit.installer.install({ source: SOURCE, cancelled: () => true }),
    );
    expect(error.code).toBe("CANCELLED");
    expect(kit.fetches).toEqual([]);
    expect(kit.installer.list()).toEqual([]);
  });

  it("**取回来之后放弃 → 什么都没登记,清单上也没有它**", async () => {
    const skill = ledger();
    let asked = 0;
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    const error = await failure(() =>
      kit.installer.install({
        source: SOURCE,
        // 第一次问（取包之前）说没取消，第二次问（取完之后）说取消了。
        cancelled: () => (asked += 1) > 1,
      }),
    );
    expect(error.code).toBe("CANCELLED");
    expect(kit.fetches).toHaveLength(1);
    expect(kit.installer.list()).toEqual([]);
    expect(skill.admitted).toEqual([]);
  });
});

describe("重启：按已启用集合重新挂接", () => {
  it("**重挂之后贡献回到各域**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });

    const back = await kit.installer.rehydrate({
      enabled: [{ id: "acme.notes", executors: ["acme.engine"] }],
    });
    expect(back).toHaveLength(1);
    expect(back[0]?.state).toBe("enabled");
    expect(back[0]?.bound?.tools).toEqual(["notes.search"]);
  });

  it("**重挂时没提供执行器的照实报不可用**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    const back = await kit.installer.rehydrate({ enabled: [{ id: "acme.notes", executors: [] }] });
    // 「读回来就算在」是假的：回调要当场再提供一次。
    expect(back[0]?.bound?.unavailable).toEqual(["notes.search"]);
    expect(back[0]?.bound?.tools).toEqual([]);
  });

  it("**上次启用过、这次这包不在了 → 跳过,不报还在**", async () => {
    const kit = bench({ registrars: [registrar()] });
    const back = await kit.installer.rehydrate({ enabled: [{ id: "gone.away", executors: [] }] });
    expect(back).toEqual([]);
    expect(kit.installer.get("gone.away")).toBeUndefined();
  });
});

describe("贡献真的出现在各模块（不是只叫了一次登记口）", () => {
  /**
   * 一个**真登记器**：收下的工具进真的 `tool/` 目录。
   *
   * 上面那几组用的是假登记器——那测的是这一册自己的合同（收下、回滚、
   * 撤掉）。但完成门写的是「启用后贡献**出现在各模块**」，那句话只有
   * 拿一个真的域接上才验得了。
   */
  function toolDomain(catalog: ToolCatalog): DomainRegistrar {
    const mine = new Map<string, readonly string[]>();
    return {
      domain: "tool",
      admit: async (bound) => {
        for (const name of bound.tools) {
          catalog.register({
            name,
            version: "1",
            description: `contributed by ${bound.manifest.id}`,
            parameters: { type: "object", properties: {}, additionalProperties: false },
            effectKind: "read",
            timeoutMs: 5_000,
            idempotency: "pure",
          });
        }
        mine.set(bound.manifest.id, bound.tools);
      },
      withdraw: async (id) => {
        for (const name of mine.get(id) ?? []) {
          // 停用不是摘掉：标成不可调，闭集里还看得见。
          catalog.setDisabled(name, true);
        }
        mine.delete(id);
      },
    };
  }

  it("**启用之后，贡献的工具真的在目录里而且可调**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({ registrars: [toolDomain(catalog)] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    expect(catalog.list().map((one) => one.name)).toEqual(["notes.search"]);
    expect(catalog.freeze().get("notes.search")).toBeDefined();
  });

  it("**停用之后它不可调,但没从闭集里消失**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({ registrars: [toolDomain(catalog)] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] });
    await kit.installer.disable("acme.notes");
    expect(catalog.list()).toEqual([]);
    // 还在清单上，标着不可调——和「从来没有过」是两回事。
    expect(catalog.listWithState().map((one) => one.state)).toEqual(["disabled"]);
    expect(catalog.freeze().unavailable("notes.search")).toContain("disabled");
  });

  it("**没重挂上执行器的那一样,压根不会进目录**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({ registrars: [toolDomain(catalog)] });
    await kit.installer.install({ source: SOURCE });
    const on = await kit.installer.enable({ id: "acme.notes", executors: [] });
    expect(on.bound?.unavailable).toEqual(["notes.search"]);
    // 「声明了」和「在」是两件事——没执行器的那一样不算在。
    expect(catalog.listWithState()).toEqual([]);
  });

  it("**第二域没收成时，第一域那本真目录也被撤干净**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({
      registrars: [
        toolDomain(catalog),
        registrar({ domain: "skill", admitThrows: new Error("the skill index was locked") }),
      ],
    });
    await kit.installer.install({ source: SOURCE });
    await failure(() => kit.installer.enable({ id: "acme.notes", executors: ["acme.engine"] }));
    // 回滚是真回滚：目录里那一条被标成不可调，没有留一个「半装上」的工具。
    expect(catalog.list()).toEqual([]);
    expect(kit.installer.get("acme.notes")?.state).toBe("installed");
  });
});
