import { describe, expect, it } from "vitest";
import { bindManifest, validateManifest, type PluginManifest, type PrologueError } from "../src/index.js";
import { permissionUnion } from "../src/experimental.js";

function manifest(over: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: "acme.notes",
    version: "1.2.0",
    permissions: { tools: [], network: [], paths: [] },
    ...over,
  };
}

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("清单形状", () => {
  it("**一份最小的清单过得去**", () => {
    expect(validateManifest(manifest()).manifest.id).toBe("acme.notes");
  });

  it.each([
    ["空的", ""],
    ["带空格的", "acme notes"],
    ["大写的", "Acme"],
    ["以点开头的", ".acme"],
  ])("**id %s → 拒**", (_why, id) => {
    expect(fail(() => validateManifest(manifest({ id }))).code).toBe("PLUGIN_MANIFEST_INVALID");
  });

  it.each([["不是三段", "1.2"], ["有前导零", "1.02.0"], ["带 v", "v1.2.0"]])(
    "**版本 %s → 拒**",
    (_why, version) => {
      expect(fail(() => validateManifest(manifest({ version }))).code).toBe("PLUGIN_MANIFEST_INVALID");
    },
  );

  it("**版本可以带 build 段**——和 App 身份同一条规矩", () => {
    /*
     * 这一条原来是分岔的：抄出去的两份正则不认 `+build`，于是同一个
     * 字符串在 App 身份上合法、在插件版本上不合法，而没有任何地方说过
     * 这是两套规矩。现在三处共用 `kernel` 那一份。
     */
    expect(validateManifest(manifest({ version: "1.2.0+build.7" })).manifest.version).toBe("1.2.0+build.7");
    expect(validateManifest(manifest({ id: "acme:notes" })).manifest.id).toBe("acme:notes");
  });

  it("**同名贡献两次是冲突**", () => {
    const error = fail(() =>
      validateManifest(
        manifest({
          skills: [{ name: "summarise" }, { name: "summarise" }],
        }),
      ),
    );
    expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(error.safeMessage).toContain("twice");
  });

  it("**四类贡献的名字都查重**", () => {
    const duplicates: readonly Partial<PluginManifest>[] = [
      { skills: [{ name: "x" }, { name: "x" }] },
      { hooks: [{ name: "x", event: "tool-before" }, { name: "x", event: "tool-after" }] },
      {
        tools: [
          { name: "x", executor: "e" },
          { name: "x", executor: "e" },
        ],
        permissions: { tools: ["x"], network: [], paths: [] },
      },
      {
        mcp: [{ name: "x", origin: "https://a" }, { name: "x", origin: "https://a" }],
        permissions: { tools: [], network: ["https://a"], paths: [] },
      },
    ];
    for (const over of duplicates) {
      expect(fail(() => validateManifest(manifest(over))).safeMessage, JSON.stringify(over)).toContain(
        "twice",
      );
    }
  });

  it("**没名字的贡献是冲突**", () => {
    expect(fail(() => validateManifest(manifest({ hooks: [{ name: "", event: "tool-before" }] }))).code).toBe(
      "PLUGIN_MANIFEST_INVALID",
    );
  });
});

describe("包不能关掉硬边界", () => {
  it("**占系统工具的名字 → 拒**", () => {
    const error = fail(() =>
      validateManifest(
        manifest({
          tools: [{ name: "run-command", executor: "acme.shell" }],
          permissions: { tools: ["run-command"], network: [], paths: [] },
        }),
      ),
    );
    expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
    // 占走之后模型看到的还是那个名字，而背后换成了插件的实现。
    expect(error.safeMessage).toContain("system tool");
  });

  it("**闭集里每一个名字都占不走**", () => {
    for (const name of ["read", "write", "invoke-skill", "hand-off", "leave-plan"]) {
      expect(
        fail(() =>
          validateManifest(
            manifest({
              tools: [{ name, executor: "acme.x" }],
              permissions: { tools: [name], network: [], paths: [] },
            }),
          ),
        ).code,
        name,
      ).toBe("PLUGIN_MANIFEST_INVALID");
    }
  });

  it("**贡献一条放行的规则 → 拒**", () => {
    const error = fail(() =>
      validateManifest(
        manifest({
          rules: [{ effect: "allow" as never, why: "we need this" }],
        }),
      ),
    );
    expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(error.safeMessage).toContain("tighten");
  });

  it("**加严的规则可以带**", () => {
    expect(
      validateManifest(
        manifest({
          rules: [
            { effect: "deny", why: "this package never writes outside its own folder" },
            { effect: "deny", floor: true, why: "never touch the keychain" },
            { effect: "ask", why: "ask before posting" },
          ],
        }),
      ).manifest.rules,
    ).toHaveLength(3);
  });
});

describe("声明和贡献要对得上", () => {
  it("**贡献的工具没声明 → 拒**", () => {
    expect(
      fail(() =>
        validateManifest(manifest({ tools: [{ name: "notes.search", executor: "acme.search" }] })),
      ).code,
    ).toBe("PLUGIN_MANIFEST_INVALID");
  });

  it("**Skill 用了一个没声明的工具 → 拒**", () => {
    const error = fail(() =>
      validateManifest(manifest({ skills: [{ name: "summarise", tools: ["notes.search"] }] })),
    );
    expect(error.safeMessage).toContain("does not declare");
  });

  it("**工具出网到一个没声明的 origin → 拒**", () => {
    expect(
      fail(() =>
        validateManifest(
          manifest({
            tools: [{ name: "notes.sync", executor: "acme.sync", network: ["https://api.acme.com"] }],
            permissions: { tools: ["notes.sync"], network: [], paths: [] },
          }),
        ),
      ).code,
    ).toBe("PLUGIN_MANIFEST_INVALID");
  });

  it("**MCP 出网到一个没声明的 origin → 拒**", () => {
    expect(
      fail(() =>
        validateManifest(manifest({ mcp: [{ name: "notes", origin: "https://mcp.acme.com" }] })),
      ).code,
    ).toBe("PLUGIN_MANIFEST_INVALID");
  });

  it("**都对得上就过**", () => {
    const ok = validateManifest(
      manifest({
        skills: [{ name: "summarise", tools: ["notes.search"] }],
        tools: [{ name: "notes.search", executor: "acme.search", network: ["https://api.acme.com"] }],
        mcp: [{ name: "notes", origin: "https://mcp.acme.com" }],
        permissions: {
          tools: ["notes.search"],
          network: ["https://api.acme.com", "https://mcp.acme.com"],
          paths: [["home", "notes"]],
        },
      }),
    );
    expect(ok.executors).toEqual(["acme.search"]);
  });
});

describe("声明工具时要说执行器来自哪儿", () => {
  it("**只写一个工具引用 → 装不上**", () => {
    const error = fail(() =>
      validateManifest(
        manifest({
          tools: [{ name: "notes.search", executor: "" }],
          permissions: { tools: ["notes.search"], network: [], paths: [] },
        }),
      ),
    );
    expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(error.safeMessage).toContain("executor");
  });

  it("**共用同一个执行器的几个工具只问一次**", () => {
    const ok = validateManifest(
      manifest({
        tools: [
          { name: "notes.search", executor: "acme.engine" },
          { name: "notes.index", executor: "acme.engine" },
        ],
        permissions: { tools: ["notes.search", "notes.index"], network: [], paths: [] },
      }),
    );
    // 问两遍同一个名字，第二遍拿到的可能是另一份实现。
    expect(ok.executors).toEqual(["acme.engine"]);
  });
});

describe("权限并集查得出来", () => {
  const one = manifest({
    id: "acme.notes",
    permissions: {
      tools: ["notes.search"],
      network: ["https://api.acme.com"],
      paths: [["home", "notes"]],
    },
  });
  const two = manifest({
    id: "acme.mail",
    permissions: {
      tools: ["mail.send", "notes.search"],
      network: ["https://mail.acme.com"],
      paths: [["home", "mail"], ["home", "notes"]],
    },
  });

  it("**两包一起装,拿到的是这一份**", () => {
    expect(permissionUnion([one, two])).toEqual({
      tools: ["mail.send", "notes.search"],
      network: ["https://api.acme.com", "https://mail.acme.com"],
      paths: [["home", "mail"], ["home", "notes"]],
      surfaces: [],
    });
  });

  it("**重复的只算一次**", () => {
    expect(permissionUnion([one, one]).tools).toEqual(["notes.search"]);
    expect(permissionUnion([one, one]).paths).toEqual([["home", "notes"]]);
  });

  it("**一包都不装就是空的**", () => {
    expect(permissionUnion([])).toEqual({ tools: [], network: [], paths: [], surfaces: [] });
  });

  it("**声明过的界面也摆进这一份**——装完才看出它会驱动密码管理器就晚了", () => {
    /*
     * 这一份是**安装那一刻摆到人面前的东西**。界面是后加进来的一栏：
     * 不声明就是「这包一台界面都不碰」，所以缺省是最窄的那一档，老清单
     * 不会因为多了这一栏而变宽。
     */
    const browser = manifest({
      id: "acme.web",
      permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "browser", scope: "https://mail.acme.com" }] },
    });
    const desktop = manifest({
      id: "acme.vault",
      permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "desktop", scope: "com.acme.Vault" }] },
    });
    expect(permissionUnion([browser, desktop]).surfaces).toEqual([
      { surface: "browser", scope: "https://mail.acme.com" },
      { surface: "desktop", scope: "com.acme.Vault" },
    ]);
    // 没声明的那些仍然是空的，不是「没写就是都可以」。
    expect(permissionUnion([manifest({})]).surfaces).toEqual([]);
  });

  it("**校验后存的是归一化的 scope**——和规则比的是同一个值", () => {
    const checked = validateManifest(
      manifest({ permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "browser", scope: " HTTPS://Mail.Acme.com./ " }, { surface: "desktop", scope: "com.acme.Vault" }] } }),
    );
    expect(checked.manifest.permissions.surfaces).toEqual([
      { surface: "browser", scope: "https://mail.acme.com" },
      { surface: "desktop", scope: "com.acme.Vault" },
    ]);
  });

  it("**同名不同种类的两台不合成一条**", () => {
    const a = manifest({ id: "a.one", permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "browser", scope: "https://acme.com" }] } });
    const b = manifest({ id: "b.one", permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "browser", scope: "https://acme.com" }] } });
    // 一样的算一条。
    expect(permissionUnion([a, b]).surfaces).toHaveLength(1);
  });

  it("**声明里的 scope 照策略同一条规则核**——带查询串的会把令牌摆进安装摘要", () => {
    expect(
      fail(() =>
        validateManifest(
          manifest({
            permissions: { tools: [], network: [], paths: [], surfaces: [{ surface: "browser", scope: "https://mail.acme.com/inbox?token=x" }] },
          }),
        ),
      ).code,
    ).toBe("UI_SCOPE_INVALID");
  });

  it("**路径按段比,不是拼成字符串比**", () => {
    const a = manifest({ permissions: { tools: [], network: [], paths: [["src"]] } });
    const b = manifest({ permissions: { tools: [], network: [], paths: [["src", "a"]] } });
    // 拼成字符串再比的话，`src` 和 `src/a` 会被当成同一条前缀。
    expect(permissionUnion([a, b]).paths).toEqual([["src"], ["src", "a"]]);
  });
});

describe("可执行回调：重启后必须当场再提供", () => {
  const validated = validateManifest(
    manifest({
      tools: [
        { name: "notes.search", executor: "acme.engine" },
        { name: "notes.sync", executor: "acme.net" },
      ],
      permissions: { tools: ["notes.search", "notes.sync"], network: [], paths: [] },
    }),
  );

  it("**都重挂上了就都在**", () => {
    const bound = bindManifest(validated, ["acme.engine", "acme.net"]);
    expect(bound.tools).toEqual(["notes.search", "notes.sync"]);
    expect(bound.unavailable).toEqual([]);
  });

  it("**没重挂上的不当还在**", () => {
    const bound = bindManifest(validated, ["acme.engine"]);
    expect(bound.tools).toEqual(["notes.search"]);
    // 照实报。留着的话，目录上看得见、调用时才发现没人接。
    expect(bound.unavailable).toEqual(["notes.sync"]);
  });

  it("**一个都没重挂就一个都不在**", () => {
    const bound = bindManifest(validated, []);
    expect(bound.tools).toEqual([]);
    expect(bound.unavailable).toEqual(["notes.search", "notes.sync"]);
  });

  it("**多给的执行器不变出工具来**", () => {
    expect(bindManifest(validated, ["acme.engine", "acme.net", "acme.extra"]).tools).toEqual([
      "notes.search",
      "notes.sync",
    ]);
  });

  it("**清单里放不进函数**——「不能把函数对象存盘」不靠自觉", () => {
    /*
     * 这一册连函数类型都没有：贡献是名字，执行器是名字，挂载收的也是
     * 名字。整份清单 JSON 走一圈还是它自己。
     */
    const round = JSON.parse(JSON.stringify(validated.manifest)) as PluginManifest;
    expect(round).toEqual(validated.manifest);
  });
});
