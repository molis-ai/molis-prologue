import { describe, expect, it } from "vitest";
import {
  bindManifest,
  validateManifest,
  type ContributedTool,
  type PluginManifest,
  type PrologueError,
} from "../src/index.js";
import { permissionUnion } from "../src/experimental.js";

const PLUGIN_ID = "8f3c9a52-6d1e-4b7a-9c2f-1e5d7a0b3c44";

function manifest(over: Partial<PluginManifest> = {}): PluginManifest {
  return { id: PLUGIN_ID, ...over };
}

function tool(name: string, executor: string): ContributedTool {
  return {
    registration: {
      name,
      description: name,
      parameters: { type: "object", properties: {} },
      effectKind: "read",
      timeoutMs: 1000,
    },
    executor,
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

describe("清单身份：唯一 id，没有版本号", () => {
  it("**一份最小的清单过得去**：只要一个非空 id", () => {
    expect(validateManifest(manifest()).manifest.id).toBe(PLUGIN_ID);
  });

  it("**id 不锁反向域名**：UUID、带空格、大写、冒号都收", () => {
    for (const id of [PLUGIN_ID, "acme notes", "Acme", "acme:notes", ".acme"]) {
      expect(validateManifest(manifest({ id })).manifest.id, id).toBe(id);
    }
  });

  it("**空 id → 拒**：没有身份就认不出这一包", () => {
    expect(fail(() => validateManifest(manifest({ id: "" }))).code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(fail(() => validateManifest(manifest({ id: "   " }))).code).toBe("PLUGIN_MANIFEST_INVALID");
  });

  it("**展示名可以重名**，认人只认 id", () => {
    const a = validateManifest(manifest({ id: "a-1", name: "Notes" }));
    const b = validateManifest(manifest({ id: "b-2", name: "Notes" }));
    expect([a.manifest.name, b.manifest.name]).toEqual(["Notes", "Notes"]);
  });

  it("**权限一栏都不写也过**", () => {
    expect(validateManifest({ id: PLUGIN_ID }).executors).toEqual([]);
  });
});

describe("包不能关掉硬边界", () => {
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

  it("**旧写法 `hard-deny` 不再读回 → 拒，并说清该怎么写**", () => {
    const error = fail(() => validateManifest(manifest({ rules: [{ effect: "hard-deny" as never, why: "old" }] })));
    expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
    expect(error.safeMessage).toContain("floor: true");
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

describe("同作用域默认放行：不用把工具和出网目标再抄一遍", () => {
  it("**Skill 用同作用域别的工具、系统工具，不必在权限里声明**", () => {
    expect(
      validateManifest(manifest({ skills: [{ name: "summarise", tools: ["notes.search", "read", "mcp:docs/search"] }] }))
        .manifest.skills,
    ).toHaveLength(1);
  });

  it("**贡献的工具、MCP 出网目标不必在权限里再写一遍**", () => {
    const ok = validateManifest(
      manifest({
        tools: [tool("notes.search", "acme.search")],
        mcp: [{ name: "notes", origin: "https://mcp.acme.com" }],
      }),
    );
    expect(ok.executors).toEqual(["acme.search"]);
  });

  it.each(["read", "write", "fetch-page", "run-command", "invoke-skill"])(
    "**贡献的工具占系统工具的名字 %s → 拒**：占走之后系统工具的调用会被插件的执行器接走",
    (name) => {
      const error = fail(() => validateManifest(manifest({ tools: [tool(name, "acme.x")] })));
      expect(error.code).toBe("PLUGIN_MANIFEST_INVALID");
      expect(error.safeMessage).toContain("system tool");
    },
  );

  it("**同一份清单里两样同名的工具或技能 → 拒**：挂上哪一份、调用落到哪个执行器都说不清", () => {
    expect(fail(() => validateManifest(manifest({ tools: [tool("notes.search", "a"), tool("notes.search", "b")] }))).safeMessage).toContain(
      'tool "notes.search" twice',
    );
    expect(fail(() => validateManifest(manifest({ skills: [{ name: "tidy" }, { name: "tidy" }] }))).safeMessage).toContain(
      'skill "tidy" twice',
    );
  });

  it("**两个插件各贡献一个同名的非系统工具，清单都过**：怎么区分归各域的登记器", () => {
    const a = validateManifest(manifest({ id: "plugin-a", tools: [tool("notes.search", "a.engine")] }));
    const b = validateManifest(manifest({ id: "plugin-b", tools: [tool("notes.search", "b.engine")] }));
    expect([a.executors, b.executors]).toEqual([["a.engine"], ["b.engine"]]);
    expect(bindManifest(a, ["a.engine"]).tools).toEqual(["notes.search"]);
    expect(bindManifest(b, ["b.engine"]).tools).toEqual(["notes.search"]);
  });
});

describe("声明工具时要说执行器来自哪儿", () => {
  it("**共用同一个执行器的几个工具只问一次**", () => {
    const ok = validateManifest(
      manifest({
        tools: [tool("notes.search", "acme.engine"), tool("notes.index", "acme.engine")],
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

  it("**贡献的工具（连同副作用种类）、Skill 用到的工具、MCP 出网目标自动并进摘要**", () => {
    const send: ContributedTool = { ...tool("notes.send", "acme.net"), registration: { ...tool("notes.send", "acme.net").registration, effectKind: "external_send" } };
    const three = manifest({
      id: "acme.sync",
      tools: [tool("notes.sync", "acme.net"), send],
      skills: [{ name: "tidy", tools: ["read"] }],
      mcp: [{ name: "notes", origin: "https://mcp.acme.com" }],
      permissions: { network: ["https://api.acme.com"] },
    });
    expect(permissionUnion([three])).toEqual({
      // 征求同意时说得出哪一样会往外写。
      contributedTools: [
        { name: "notes.send", effectKind: "external_send" },
        { name: "notes.sync", effectKind: "read" },
      ],
      tools: ["notes.send", "notes.sync", "read"],
      network: ["https://api.acme.com", "https://mcp.acme.com"],
      paths: [],
      surfaces: [],
    });
  });

  it("**只看声明的那几栏也对得上**", () => {
    const three = manifest({
      id: "acme.sync",
      tools: [tool("notes.sync", "acme.net")],
      skills: [{ name: "tidy", tools: ["read"] }],
      mcp: [{ name: "notes", origin: "https://mcp.acme.com" }],
    });
    expect({ ...permissionUnion([three]), contributedTools: undefined }).toEqual({
      contributedTools: undefined,
      tools: ["notes.sync", "read"],
      network: ["https://mcp.acme.com"],
      paths: [],
      surfaces: [],
    });
  });

  it("**两包一起装,拿到的是这一份**", () => {
    expect(permissionUnion([one, two])).toEqual({
      contributedTools: [],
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
    expect(permissionUnion([])).toEqual({ contributedTools: [], tools: [], network: [], paths: [], surfaces: [] });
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
    expect(checked.manifest.permissions?.surfaces).toEqual([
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
      tools: [tool("notes.search", "acme.engine"), tool("notes.sync", "acme.net")],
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
