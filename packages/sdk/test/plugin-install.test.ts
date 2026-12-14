import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createToolCatalog, type BoundPlugin, type DomainRegistrar, type PackageSource, type PermissionAnswer, type PermissionCoverage, type PermissionIdentity, type PermissionPort, type PluginInstaller, type PluginManifest, type PluginSource, type PrologueError, type ToolCatalog } from "../src/index.js";
import { createPluginInstaller } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";

const PLUGIN_ID = "4b8e2f10-93a7-4c5d-8e61-0f2a9b7c3d18";

const MANIFEST: PluginManifest = {
  id: PLUGIN_ID,
  name: "Notes",
  skills: [{ name: "summarise" }],
  tools: [{
    registration: { name: "notes.search", description: "search notes", parameters: { type: "object", properties: {} }, effectKind: "read", timeoutMs: 1000 },
    executor: "acme.engine",
  }],
};

const GIT: PackageSource = { kind: "git", repository: "https://git.acme.com/notes", ref: "main" };
const SOURCE: PluginSource = { from: GIT };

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
}

function bench(over: Partial<{
  registrars: readonly DomainRegistrar[];
  manifest: () => PluginManifest;
  digest: string;
  fetchThrows: unknown;
}> = {}): Bench {
  const fetches: PluginSource[] = [];
  const installer = createPluginInstaller({
    fetch: async (source) => {
      fetches.push(source);
      if (over.fetchThrows !== undefined) {
        throw over.fetchThrows;
      }
      return { ...(over.digest === undefined ? {} : { digest: over.digest }), manifest: over.manifest?.() ?? MANIFEST };
    },
    registrars: over.registrars ?? [],
  });
  return { installer, fetches };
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
    expect(one.id).toBe(PLUGIN_ID);
    // 装 ≠ 启用。
    expect(skill.admitted).toEqual([]);
  });

  it("**不给摘要就不核**：没有强制摘要门", async () => {
    const kit = bench({ digest: "whatever" });
    expect((await kit.installer.install({ source: SOURCE })).state).toBe("installed");
  });

  it("**App 自己给了摘要、取回来对不上就不装**", async () => {
    const kit = bench({ digest: "sha-other" });
    const error = await failure(() => kit.installer.install({ source: { ...SOURCE, digest: "sha-1" } }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(kit.installer.list()).toEqual([]);
  });

  it("**App 给的摘要对得上就装**", async () => {
    const kit = bench({ digest: "sha-1" });
    expect((await kit.installer.install({ source: { ...SOURCE, digest: "sha-1" } })).state).toBe("installed");
  });

  it("**清单没有身份就不装**", async () => {
    const kit = bench({ manifest: () => ({ ...MANIFEST, id: "" }) });
    expect((await failure(() => kit.installer.install({ source: SOURCE }))).code).toBe(
      "PLUGIN_MANIFEST_INVALID",
    );
    expect(kit.installer.list()).toEqual([]);
  });
});

describe("来源：只是出处，不钉死、不分信任档", () => {
  it.each<[string, PackageSource]>([
    ["会跑命令的传输", { kind: "git", repository: "ext::sh -c touch% /tmp/pwned", ref: "main" }],
    ["参数注入的仓库", { kind: "git", repository: "--upload-pack=touch /tmp/pwned", ref: "main" }],
    ["参数注入的引用", { kind: "git", repository: "https://git.acme.com/notes", ref: "--output=/tmp/x" }],
    ["跳出仓库的子目录", { kind: "git", repository: "https://git.acme.com/notes", ref: "main", subdirectory: "../outside" }],
  ])("**%s → 装不上,而且一个字节都没取**", async (_why, from) => {
    const kit = bench();
    const error = await failure(() => kit.installer.install({ source: { from } }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(kit.fetches).toEqual([]);
  });

  it.each<[string, PackageSource]>([
    ["分支", { kind: "git", repository: "r", ref: "main" }],
    ["标签", { kind: "git", repository: "r", ref: "v1.2.0" }],
    ["短 SHA", { kind: "git", repository: "r", ref: "a1b2c3d" }],
    ["完整提交", { kind: "git", repository: "r", ref: "a".repeat(40), subdirectory: "plugins/notes" }],
    ["本机目录", { kind: "directory", path: "packages/acme-notes" }],
    ["App 随应用带着的", { kind: "inline" }],
  ])("**%s来源装得上**", async (_why, from) => {
    const kit = bench();
    const one = await kit.installer.install({ source: { from } });
    expect(one.state).toBe("installed");
    expect(kit.fetches).toEqual([{ from }]);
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
    const on = await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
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
    const error = await failure(() => kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(error.safeMessage).toContain("rolled back");
    // **每一域都撤过**——包括那个其实还没收下的。
    expect(skill.withdrawn).toEqual([`skill:${PLUGIN_ID}`]);
    expect(tool.withdrawn).toEqual([`tool:${PLUGIN_ID}`]);
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("installed");
    expect(kit.installer.get(PLUGIN_ID)?.bound).toBeUndefined();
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
    await failure(() => kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] }));
    // 一个 `admit` 可能在抛出之前已经写了一半，所以每一域都撤一遍。
    expect(tool.withdrawn).toEqual([`tool:${PLUGIN_ID}`]);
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
    await failure(() => kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] }));
    // 撤到一半停下来的话，剩下那几域会永远留着这一包的贡献。
    expect(tool.withdrawn).toEqual([`tool:${PLUGIN_ID}`]);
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
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    await kit.installer.disable(PLUGIN_ID);
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("disabled");

    broken = true;
    await failure(() => kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] }));
    // 没成功就是没成功——它该留在原来那一档，不该被提成 `installed`。
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("disabled");
  });

  it("**没重挂上的执行器不当还在**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    const on = await kit.installer.enable({ id: PLUGIN_ID, executors: [] });
    expect(on.state).toBe("enabled");
    expect(on.bound?.tools).toEqual([]);
    expect(on.bound?.unavailable).toEqual(["notes.search"]);
  });

  it("**再启用一次是同一个,不重复登记**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    expect(skill.admitted).toHaveLength(1);
  });

  it("**没装过的启用不了**", async () => {
    const kit = bench();
    expect((await failure(() => kit.installer.enable({ id: "nope", executors: [] }))).code).toBe(
      "PLUGIN_INSTALL_FAILED",
    );
  });

  it("**同一个 id 重装:换上新清单,启用着的按上次那几个执行器重新挂上**", async () => {
    const skill = ledger();
    let manifest: PluginManifest = MANIFEST;
    const kit = bench({ registrars: [registrar({ ledger: skill })], manifest: () => manifest });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });

    manifest = { ...MANIFEST, name: "Notes (reinstalled)" };
    const again = await kit.installer.install({ source: SOURCE });
    // 平滑接上：仍是启用着的，贡献按新清单重新进了各域。
    expect(again.state).toBe("enabled");
    expect(again.bound?.manifest.name).toBe("Notes (reinstalled)");
    expect(again.bound?.tools).toEqual(["notes.search"]);
    expect(skill.withdrawn).toEqual([`skill:${PLUGIN_ID}`]);
    expect(skill.admitted).toHaveLength(2);
  });

  it("**同一个 id 重装、新清单启用不起来 → 放回原来那一包,按原来的执行器重新挂上**", async () => {
    let failNext = false;
    const admitted: string[] = [];
    let manifest: PluginManifest = MANIFEST;
    const kit = bench({
      manifest: () => manifest,
      registrars: [{
        domain: "skill",
        admit: async (bound) => {
          if (failNext) {
            failNext = false;
            throw new Error("the new manifest does not fit");
          }
          admitted.push(bound.manifest.name ?? "");
        },
        withdraw: async () => undefined,
      }],
    });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });

    manifest = { ...MANIFEST, name: "Notes v2" };
    failNext = true;
    const error = await failure(() => kit.installer.install({ source: SOURCE }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    const back = kit.installer.get(PLUGIN_ID);
    expect(back?.state).toBe("enabled");
    expect(back?.bound?.manifest.name).toBe("Notes");
    expect(back?.bound?.tools).toEqual(["notes.search"]);
    expect(admitted).toEqual(["Notes", "Notes"]);
  });

  it("**新清单启用不起来、原来那一版也挂不回去 → 照实说原来那一版现在停用着**", async () => {
    let failing = false;
    const kit = bench({
      registrars: [{
        domain: "skill",
        admit: async () => {
          if (failing) throw new Error("the skill index is locked");
        },
        withdraw: async () => undefined,
      }],
    });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    failing = true;
    const error = await failure(() => kit.installer.install({ source: SOURCE }));
    expect(error.code).toBe("PLUGIN_INSTALL_FAILED");
    expect(error.safeMessage).toContain("previous version could not be re-enabled");
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("disabled");
  });

  it("**方法解构出来单独用也成**：重装时内部互相叫不靠 `this`", async () => {
    const kit = bench({ registrars: [registrar()] });
    const { install, enable } = kit.installer;
    await install({ source: SOURCE });
    await enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    expect((await install({ source: SOURCE })).state).toBe("enabled");
  });

  it("**两个插件各贡献同名的非系统工具：都装得上、都启用得了**，按插件 id 分开登记", async () => {
    const byPlugin = new Map<string, readonly string[]>();
    const manifests: PluginManifest[] = [
      { ...MANIFEST, id: "plugin-a" },
      { ...MANIFEST, id: "plugin-b", tools: [{ ...MANIFEST.tools![0]!, executor: "b.engine" }] },
    ];
    let next = 0;
    const kit = bench({
      manifest: () => manifests[next++]!,
      registrars: [{ domain: "tool", admit: async (bound) => { byPlugin.set(bound.manifest.id, bound.tools); }, withdraw: async (id) => { byPlugin.delete(id); } }],
    });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: "plugin-a", executors: ["acme.engine"] });
    await kit.installer.enable({ id: "plugin-b", executors: ["b.engine"] });
    expect(Object.fromEntries(byPlugin)).toEqual({ "plugin-a": ["notes.search"], "plugin-b": ["notes.search"] });
  });

  it("**清单里两样同名的工具 → 装不上,一域都没收下**", async () => {
    const skill = ledger();
    const one = MANIFEST.tools![0]!;
    const kit = bench({ registrars: [registrar({ ledger: skill })], manifest: () => ({ ...MANIFEST, tools: [one, { ...one, executor: "other.engine" }] }) });
    expect((await failure(() => kit.installer.install({ source: SOURCE }))).code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(kit.installer.list()).toEqual([]);
    expect(skill.admitted).toEqual([]);
  });

  it("**贡献的工具占系统工具的名字 → 装不上**", async () => {
    const kit = bench({ manifest: () => ({ ...MANIFEST, tools: [{ ...MANIFEST.tools![0]!, registration: { ...MANIFEST.tools![0]!.registration, name: "fetch-page" } }] }) });
    expect((await failure(() => kit.installer.install({ source: SOURCE }))).code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(kit.installer.list()).toEqual([]);
  });

  it("**没启用过的同一个 id 重装:换上新清单,仍是 installed**", async () => {
    const kit = bench();
    await kit.installer.install({ source: SOURCE });
    const again = await kit.installer.install({ source: { from: { kind: "directory", path: "notes" } } });
    expect(again.state).toBe("installed");
    expect(kit.installer.list()).toHaveLength(1);
  });
});

describe("停用与卸载：贡献必须消失", () => {
  it("**停用之后贡献从各域撤掉,包还在**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    const off = await kit.installer.disable(PLUGIN_ID);
    expect(off.state).toBe("disabled");
    expect(off.bound).toBeUndefined();
    expect(skill.withdrawn).toEqual([`skill:${PLUGIN_ID}`]);
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("disabled");
  });

  it("**卸载之后贡献消失,包也不在清单上了**", async () => {
    const skill = ledger();
    const kit = bench({ registrars: [registrar({ ledger: skill })] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    const gone = await kit.installer.uninstall(PLUGIN_ID);
    expect(gone.state).toBe("uninstalled");
    expect(skill.withdrawn).toEqual([`skill:${PLUGIN_ID}`]);
    expect(kit.installer.get(PLUGIN_ID)).toBeUndefined();
    expect(kit.installer.list()).toEqual([]);
  });

  it("**停用、卸载、真实重启、同一个 UUID 重装后长期权限保留；撤销后立刻零执行阻断（NodeHost SQLite 端到端）**", async () => {
    const storageRoot = mkdtempSync(join(tmpdir(), "prologue-plugin-perm-"));
    const WHO: PermissionIdentity = { scope: "workspace-1", principal: "person-1" };
    const WRITE_MANIFEST: PluginManifest = {
      id: PLUGIN_ID,
      name: "Notes",
      skills: [{ name: "summarise" }],
      tools: [{
        registration: {
          name: "notes.write",
          description: "write notes",
          parameters: { type: "object", properties: { body: { type: "string" } }, required: ["body"] },
          effectKind: "external_send",
          timeoutMs: 1_000,
        },
        executor: "acme.engine",
      }],
    };

    // 模拟消费 App 的持久统一权限服务（跨 Runtime 重启持久化），只经 PermissionPort 与 SDK 交互。
    const persistedGrants = new Map<string, { readonly grantId: string; readonly coverage: PermissionCoverage }>();
    const revokeListeners = new Set<(event: { readonly grantId: string }) => void>();
    let nextGrant = 0;
    const permissionPort: PermissionPort = {
      check(request): PermissionAnswer | undefined {
        const target = request.target;
        if (target.what !== "tool") return undefined;
        const matched = [...persistedGrants.values()].filter(
          (g) => g.coverage.match.what === "tool" && (g.coverage.match.name === undefined || g.coverage.match.name === target.name),
        );
        if (matched.length === 0) return undefined;
        return {
          outcome: "candidates",
          candidates: matched.map((g) => ({ grantId: g.grantId, via: "persistent_grant", coverage: g.coverage })),
        };
      },
      recordGrant(grant) {
        const grantId = `perm-${(nextGrant += 1)}`;
        persistedGrants.set(grantId, { grantId, coverage: grant.coverage });
        return { grantId };
      },
      onRevoked(listener) {
        revokeListeners.add(listener);
        return () => { revokeListeners.delete(listener); };
      },
    };
    const revoke = (grantId: string): void => {
      persistedGrants.delete(grantId);
      for (const listener of [...revokeListeners]) listener({ grantId });
    };

    const boot = async () => {
      const host = createNodeHost({ storageRoot });
      const runtime = await openForInspection({
        app: { appId: "prologue.harness", appVersion: "0.1.0" },
        host,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        permissions: { port: permissionPort, identity: WHO },
      });
      // 把安装器的工具域真正接到 Runtime 的工具目录上。
      const installedTools = new Map<string, readonly string[]>();
      const toolRegistrar: DomainRegistrar = {
        domain: "tool",
        admit: async (bound) => {
          const names: string[] = [];
          for (const tool of bound.manifest.tools ?? []) {
            runtime.tools.register(tool.registration);
            names.push(tool.registration.name);
          }
          installedTools.set(bound.manifest.id, names);
        },
        withdraw: async (id) => {
          for (const name of installedTools.get(id) ?? []) {
            runtime.tools.unregister(name);
          }
          installedTools.delete(id);
        },
      };
      const installer = createPluginInstaller({
        fetch: async () => ({ manifest: WRITE_MANIFEST }),
        registrars: [toolRegistrar],
      });
      return { host, runtime, installer };
    };

    let runs = 0;
    const runner = async () => {
      runs += 1;
      return `written-${runs}`;
    };

    try {
      // 一、首次启动：安装并启用插件，人批准并记住长期授权（落入 PermissionPort）。
      const first = await boot();
      let grantedId = "";
      try {
        await first.installer.install({ source: SOURCE });
        await first.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
        const invoker = first.runtime.createToolInvoker();
        let prompts = 0;
        const firstCall = await invoker.invoke({
          request: { name: "notes.write", args: { body: "v1" } },
          run: runner,
          recheck: () => true,
          now: await first.runtime.readClock(),
          onAwaiting: (effect) => {
            prompts += 1;
            const pending = effect.pending!;
            void first.runtime.readClock().then((now) =>
              first.runtime.effects.answer(pending.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } }),
            );
          },
        });
        expect(firstCall.text).toBe("written-1");
        expect(prompts).toBe(1);
        expect(runs).toBe(1);
        expect(persistedGrants.size).toBe(1);
        grantedId = [...persistedGrants.keys()][0]!;

        // 同一启动内二次调用直接走长期授权，不再弹窗。
        const secondCall = await invoker.invoke({
          request: { name: "notes.write", args: { body: "v2" } },
          run: runner,
          recheck: () => true,
          now: await first.runtime.readClock(),
          onAwaiting: () => { throw new Error("unexpected prompt"); },
        });
        expect(secondCall.text).toBe("written-2");
        expect(runs).toBe(2);

        // 停用 → 工具立刻从目录撤掉，新调用器零执行拒之门外。
        await first.installer.disable(PLUGIN_ID);
        expect(first.runtime.tools.get("notes.write")).toBeUndefined();
        const disabledInvoker = first.runtime.createToolInvoker();
        const disabledErr = await failure(async () =>
          disabledInvoker.invoke({
            request: { name: "notes.write", args: { body: "blocked-disabled" } },
            run: runner,
            recheck: () => true,
            now: await first.runtime.readClock(),
          }),
        );
        expect(disabledErr.code).toBe("TOOL_UNKNOWN");
        expect(runs).toBe(2);

        // 卸载 → 插件记录清空，但长期授权仍留在权限服务里。
        await first.installer.uninstall(PLUGIN_ID);
        expect(first.installer.list()).toEqual([]);
        expect(persistedGrants.has(grantedId)).toBe(true);
      } finally {
        await first.runtime.shutdown();
        await first.host.closeStorage();
      }

      // 二、真实重启（新 NodeHost SQLite 实例 + 新 Runtime + 新 PluginInstaller），用同一个 UUID 重装并启用。
      const second = await boot();
      try {
        await second.installer.install({ source: SOURCE });
        const back = await second.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
        expect(back.state).toBe("enabled");
        expect(second.runtime.tools.get("notes.write")).toBeDefined();

        const invoker = second.runtime.createToolInvoker();
        // 长期授权跨越停用 → 卸载 → 重启 → 同 UUID 重装保持有效，零弹窗直接执行。
        const afterReinstall = await invoker.invoke({
          request: { name: "notes.write", args: { body: "v3" } },
          run: runner,
          recheck: () => true,
          now: await second.runtime.readClock(),
          onAwaiting: () => { throw new Error("long-lived grant must survive reinstall"); },
        });
        expect(afterReinstall.text).toBe("written-3");
        expect(runs).toBe(3);

        // 三、手动撤销该长期授权：已批未派的效果立即转拒，后续调用不再自动放行、零执行。
        const prepared = await effectOwner(second.runtime).prepare(
          {
            kind: "external_send",
            subject: { what: "tool", name: "notes.write", input: '{"body":"pending"}' },
            summary: "pending write before revoke",
            inputFingerprint: "notes-write-before-revoke",
          },
          await second.runtime.readClock(),
        );
        expect(prepared.state).toBe("authorized");
        expect(prepared.grantId).toBe(grantedId);

        revoke(grantedId);
        // 撤销后对已批未派出的效果立即阻断，零执行。
        const dispatchErr = await failure(() =>
          effectOwner(second.runtime).dispatch(prepared.ref, {
            recheck: () => true,
            run: async () => { runs += 1; },
          }),
        );
        expect(dispatchErr.code).toBe("EFFECT_NOT_AUTHORIZED");
        expect(runs).toBe(3);

        // 撤销后新调用也不再被旧授权放行（审批拒绝后抛错，零执行）。
        let promptedAfterRevoke = 0;
        const revokeErr = await failure(async () =>
          invoker.invoke({
            request: { name: "notes.write", args: { body: "v4" } },
            run: runner,
            recheck: () => true,
            now: await second.runtime.readClock(),
            onAwaiting: (effect) => {
              promptedAfterRevoke += 1;
              void second.runtime.readClock().then((now) =>
                second.runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "deny" }),
              );
            },
          }),
        );
        expect(promptedAfterRevoke).toBe(1);
        expect(revokeErr.code).toBe("EFFECT_NOT_AUTHORIZED");
        expect(runs).toBe(3);
      } finally {
        await second.runtime.shutdown();
        await second.host.closeStorage();
      }
    } finally {
      rmSync(storageRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it("**停用之后可以再启用**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    await kit.installer.disable(PLUGIN_ID);
    const again = await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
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
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });

    const back = await kit.installer.rehydrate({
      enabled: [{ id: PLUGIN_ID, executors: ["acme.engine"] }],
    });
    expect(back).toHaveLength(1);
    expect(back[0]?.state).toBe("enabled");
    expect(back[0]?.bound?.tools).toEqual(["notes.search"]);
  });

  it("**重挂时没提供执行器的照实报不可用**", async () => {
    const kit = bench({ registrars: [registrar()] });
    await kit.installer.install({ source: SOURCE });
    const back = await kit.installer.rehydrate({ enabled: [{ id: PLUGIN_ID, executors: [] }] });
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
            description: `contributed by ${bound.manifest.id}`,
            parameters: { type: "object", properties: {}, additionalProperties: false },
            effectKind: "read",
            timeoutMs: 5_000,
            idempotent: true,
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
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    expect(catalog.list().map((one) => one.name)).toEqual(["notes.search"]);
    expect(catalog.freeze().get("notes.search")).toBeDefined();
  });

  it("**停用之后它不可调,但没从闭集里消失**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({ registrars: [toolDomain(catalog)] });
    await kit.installer.install({ source: SOURCE });
    await kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] });
    await kit.installer.disable(PLUGIN_ID);
    expect(catalog.list()).toEqual([]);
    // 还在清单上，标着不可调——和「从来没有过」是两回事。
    expect(catalog.listWithState().map((one) => one.state)).toEqual(["disabled"]);
    expect(catalog.freeze().unavailable("notes.search")).toContain("disabled");
  });

  it("**没重挂上执行器的那一样,压根不会进目录**", async () => {
    const catalog = createToolCatalog();
    const kit = bench({ registrars: [toolDomain(catalog)] });
    await kit.installer.install({ source: SOURCE });
    const on = await kit.installer.enable({ id: PLUGIN_ID, executors: [] });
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
    await failure(() => kit.installer.enable({ id: PLUGIN_ID, executors: ["acme.engine"] }));
    // 回滚是真回滚：目录里那一条被标成不可调，没有留一个「半装上」的工具。
    expect(catalog.list()).toEqual([]);
    expect(kit.installer.get(PLUGIN_ID)?.state).toBe("installed");
  });
});

describe("部分撤下和热更新", () => {
  const enabled = { id: PLUGIN_ID, executors: ["acme.engine"] };
  it.each(["sync", "async"])("撤下 %s 失败 后续域继续，清理成功才能删除", async (mode) => {
    const tool = ledger();
    let blocked = true;
    const visible = new Set<string>();
    const { installer } = bench({ registrars: [{
      domain: "skill",
      admit: async bound => { visible.add(bound.manifest.id); },
      withdraw(id) {
        if (blocked && mode === "sync") throw new Error("busy");
        if (blocked) return Promise.reject(new Error("busy"));
        visible.delete(id);
        return Promise.resolve();
      },
    }, registrar({ domain: "tool", ledger: tool })] });
    await installer.install({ source: SOURCE });
    await installer.enable(enabled);
    await expect(installer.uninstall(PLUGIN_ID)).rejects.toMatchObject({ code: "PLUGIN_INSTALL_FAILED" });
    expect(visible.has(PLUGIN_ID)).toBe(true);
    expect(tool.withdrawn).toEqual(["tool:" + PLUGIN_ID]);
    expect(installer.get(PLUGIN_ID)).toMatchObject({ state: "withdrawal-pending", bound: undefined });
    await expect(installer.enable(enabled)).rejects.toMatchObject({ code: "PLUGIN_INSTALL_FAILED" });
    await expect(installer.install({ source: SOURCE })).rejects.toMatchObject({ code: "PLUGIN_INSTALL_FAILED" });
    expect(await installer.rehydrate({ enabled: [enabled] })).toEqual([]);
    expect(tool.admitted).toHaveLength(1);
    blocked = false;
    expect((await installer.uninstall(PLUGIN_ID)).state).toBe("uninstalled");
    expect(visible.size).toBe(0);
    expect(installer.get(PLUGIN_ID)).toBeUndefined();
  });

  it.each(["withdraw", "admit"])("热更新在 %s 取消，不留下新贡献", async (stage) => {
    let manifest = MANIFEST;
    let stopped = false;
    let active: string | undefined;
    const { installer } = bench({ manifest: () => manifest, registrars: [{
      domain: "tool",
      async admit(bound) {
        active = bound.manifest.name;
        if (active === "new" && stage === "admit") stopped = true;
      },
      async withdraw() {
        active = undefined;
        if (stage === "withdraw") stopped = true;
      },
    }] });
    await installer.install({ source: SOURCE });
    await installer.enable(enabled);
    manifest = { ...MANIFEST, name: "new" };
    await expect(installer.install({ source: SOURCE, cancelled: () => stopped })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(active).toBeUndefined();
    expect(installer.get(PLUGIN_ID)?.state).toBe("disabled");
    expect((await installer.enable(enabled)).bound?.manifest.name).toBe("Notes");
    expect(active).toBe("Notes");
  });

  it("取包时的摘要、清单和启用时的执行器不受调用者后续修改", async () => {
    const manifest = { ...MANIFEST };
    const source = { ...SOURCE, digest: "requested" };
    const { installer } = bench({ manifest: () => manifest, digest: "requested" });
    const pending = installer.install({ source });
    source.digest = "later";
    await pending;
    manifest.name = "renamed";
    const executors = ["acme.engine"];
    const enabling = installer.enable({ id: PLUGIN_ID, executors });
    executors.pop();
    const result = await enabling;
    expect(result.bound).toMatchObject({ tools: ["notes.search"], manifest: { name: "Notes" } });
    Object.assign(result.bound!.manifest, { name: "edited" });
    expect(installer.get(PLUGIN_ID)?.bound?.manifest.name).toBe("Notes");
  });
});
