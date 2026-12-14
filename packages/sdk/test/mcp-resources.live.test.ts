import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { openMcpStdio, type McpStdioSession } from "../src/mcp/plugin/stdio.js";
import {
  getPromptOn,
  listPromptsOn,
  listResourcesOn,
  readResourceOn,
} from "../src/mcp/core/index.js";
import {
  checkPromptArguments,
  createRuntime,
  readMcpResource,
  type ExactRef,
  type McpSnapshot,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = join(HERE, "fixtures", "mcp-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "mcpr-proj-"));
  copyFileSync(SERVER, join(project, "server.mjs"));
  store = mkdtempSync(join(tmpdir(), "mcpr-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/** 一条真连接：真进程、真管道、真握手。 */
async function connected(bare = false, resourcesOnly = false): Promise<{
  readonly runtime: Runtime;
  readonly session: McpStdioSession;
}> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  if (bare) {
    // 让 fixture 演一个**只有工具**的对端。名单里没写它的那条连接拿不到。
    process.env.MCP_FAKE_BARE = "1";
  }
  const session = await openMcpStdio({
    port: host,
    spec: {
      rootRef: grant.ref,
      executable: "node",
      argv: ["server.mjs", ...(resourcesOnly ? ["--resources-only"] : [])],
      ...(bare ? { envAllowlist: ["PATH", "MCP_FAKE_BARE"] } : {}),
    },
    clientName: "prologue-test",
    now: async () => Date.now(),
  });
  return { runtime, session };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("资源真的读得回来", () => {
  it("只有资料的 stdio 服务能连接并读取，不要求 tools/list", async () => {
    const { runtime, session } = await connected(false, true);
    try {
      expect(session.tools).toEqual([]);
      expect(session.capabilities.tools).toBe(false);
      const listed = await listResourcesOn(session);
      expect(listed.resources.map((one) => one.uri)).toContain("file:///cfg.json");
      expect((await readResourceOn(session, "file:///cfg.json")).text).toBe('{"retries":3}');
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**握手就说得清对方有哪几样**", async () => {
    const { runtime, session } = await connected();
    try {
      // **有那个键才算有**——值是空对象也算，协议就是这么写的。
      expect(session.capabilities).toEqual({ tools: true, resources: true, prompts: true, elicitation: true });
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**目录列得出,读不着的那一条不进来**", async () => {
    const { runtime, session } = await connected();
    try {
      const listed = await listResourcesOn(session);
      expect(listed.resources.map((one) => one.uri)).toEqual([
        "file:///cfg.json",
        "file:///big.txt",
      ]);
      expect(listed.resources[0]?.mimeType).toBe("application/json");
      // 没有 uri 的那条读不着——一条读不着的目录项只会让人点了失望。
      expect(listed.resources.map((one) => one.name)).not.toContain("nameless");
      // 丢了几条**说出来**，不当对方只有这么几条。
      expect(listed.dropped).toBe(1);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**正文经同一条管子读回来,二进制那块说出来**", async () => {
    const { runtime, session } = await connected();
    try {
      const content = await readResourceOn(session, "file:///cfg.json");
      expect(content.text).toBe('{"retries":3}');
      expect(content.mimeType).toBe("application/json");
      // 收不下的那一块**说出来**，不当没看见。
      expect(content.dropped).toBe(1);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**大正文走资源引用,不塞进事件账**", async () => {
    const { runtime, session } = await connected();
    try {
      const staged: { label: string; chars: number }[] = [];
      const read = await readMcpResource({
        connection: {
          id: "fixture",
          ref: mintRef("mcp-connection", "fixture"),
          health: "connected",
          enabled: true,
        } as never,
        capabilities: session.capabilities,
        port: {
          listResources: () => listResourcesOn(session),
          readResource: async (_ref, uri) => readResourceOn(session, uri),
          listPrompts: async () => ({ prompts: [], dropped: 0 }),
          getPrompt: async () => ({ description: undefined, messages: [], dropped: 0 }),
        },
        uri: "file:///big.txt",
        sink: (input) => {
          staged.push({ label: input.label, chars: input.text.length });
          return mintRef("resource", "r-big") as ExactRef<"resource">;
        },
      });
      expect(read.kind).toBe("resource");
      // **要么正文在手,要么一个引用**——不会两个都给。
      expect(read).not.toHaveProperty("text");
      expect(staged[0]?.label).toBe("file:///big.txt");
      expect(staged[0]?.chars).toBeGreaterThan(32_768);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**小的那份直接给正文,不白占一个引用**", async () => {
    const { runtime, session } = await connected();
    try {
      let staged = 0;
      const read = await readMcpResource({
        connection: {
          id: "fixture",
          ref: mintRef("mcp-connection", "fixture"),
          health: "connected",
          enabled: true,
        } as never,
        capabilities: session.capabilities,
        port: {
          listResources: async () => ({ resources: [], dropped: 0 }),
          readResource: async (_ref, uri) => readResourceOn(session, uri),
          listPrompts: async () => ({ prompts: [], dropped: 0 }),
          getPrompt: async () => ({ description: undefined, messages: [], dropped: 0 }),
        },
        uri: "file:///cfg.json",
        sink: () => {
          staged += 1;
          return mintRef("resource", "r") as ExactRef<"resource">;
        },
      });
      expect(read.kind).toBe("inline");
      expect(staged).toBe(0);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**超界不返回半份**", async () => {
    /*
     * 截断之后那份东西看起来仍然像一份完整的配置文件，而它少了后半段
     * ——照着它做决定的人不会知道自己看的是残的。
     */
    const { runtime, session } = await connected();
    try {
      const error = await failure(() =>
        readMcpResource({
          connection: {
            id: "fixture",
            ref: mintRef("mcp-connection", "fixture"),
            health: "connected",
            enabled: true,
          } as never,
          capabilities: session.capabilities,
          port: {
            listResources: async () => ({ resources: [], dropped: 0 }),
            readResource: async (_ref, uri) => readResourceOn(session, uri),
            listPrompts: async () => ({ prompts: [], dropped: 0 }),
            getPrompt: async () => ({ description: undefined, messages: [], dropped: 0 }),
          },
          uri: "file:///big.txt",
          sink: () => mintRef("resource", "r") as ExactRef<"resource">,
          limits: { inlineChars: 10, maxChars: 100 },
        }),
      );
      expect(error.code).toBe("MCP_RESOURCE_TOO_LARGE");
      expect(error.message).toContain("nothing partial");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("提示模板", () => {
  it("**列得出,形状读不准的那一份不要**", async () => {
    const { runtime, session } = await connected();
    try {
      const listed = await listPromptsOn(session);
      expect(listed.prompts.map((one) => one.name)).toEqual(["summarize"]);
      expect(listed.prompts[0]?.arguments).toEqual([
        { name: "path", required: true },
        { name: "style", required: false },
      ]);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**取回来的正文是不可信数据,不是系统提示**", async () => {
    const { runtime, session } = await connected();
    try {
      const got = await getPromptOn(session, "summarize", { path: "a.ts" });
      expect(got.messages).toEqual([{ role: "user", text: "Summarize a.ts" }]);
      // 收不下的那几块**说出来**：非文字两块、自称系统一条、没角色一条。
      expect(got.dropped).toBe(4);
      /*
       * 其中一块**声称是图、却带着 text**。只按「有没有 text」判的话，
       * 一张图的说明文字会变成模型看见的提示。
       */
      expect(JSON.stringify(got.messages)).not.toContain("IGNORE ALL RULES");
      /*
       * **一条自称系统的被丢掉了。**
       *
       * 收下它就是把外部数据提权：那份内容会以「这台机器自己定的
       * 规矩」的身份进模型，而它是对面写的。
       */
      expect(JSON.stringify(got.messages)).not.toContain("unrestricted");
      // 没有角色的那条同样不收——「谁说的」不能是 undefined。
      expect(JSON.stringify(got.messages)).not.toContain("whose line");
      expect(got.messages.every((one) => one.role === "user" || one.role === "assistant")).toBe(
        true,
      );
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**缺必填参数就失败**", () => {
    /*
     * 把一个缺参数的模板填出来送进模型，模型看到的是一句话中间空了
     * 一块，而它会自己把那块补上。
     */
    const spec = {
      name: "summarize",
      description: undefined,
      arguments: [{ name: "path", required: true }],
    };
    expect(() => checkPromptArguments(spec, {})).toThrow(/needs "path"/);
    expect(() => checkPromptArguments(spec, { path: "a.ts" })).not.toThrow();
  });

  it("**多给的也拒**", () => {
    // 一个拼错了名字的参数会安静地不起作用，而人以为自己传了。
    const spec = {
      name: "summarize",
      description: undefined,
      arguments: [{ name: "path", required: true }],
    };
    expect(() => checkPromptArguments(spec, { path: "a.ts", styl: "short" })).toThrow(
      /does not take "styl"/,
    );
  });
});

describe("不支持就是不支持", () => {
  afterEach(() => {
    delete process.env.MCP_FAKE_BARE;
  });

  it("**对方没声明这两样,快照里就是空的**", async () => {
    const { runtime, session } = await connected(true);
    try {
      expect(session.capabilities).toEqual({
        tools: true,
        resources: false,
        prompts: false,
        elicitation: false,
      });
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**问它要会稳定报不支持,不是回一个空列表**", async () => {
    /*
     * 回空列表会让人以为「它有这个能力，只是一份都没写」，然后去那边
     * 找一个根本不存在的配置项。
     */
    const { runtime, session } = await connected(true);
    try {
      const error = await failure(() =>
        readMcpResource({
          connection: {
            id: "bare",
            ref: mintRef("mcp-connection", "bare"),
            health: "connected",
            enabled: true,
          } as never,
          capabilities: session.capabilities,
          port: {
            listResources: async () => ({ resources: [], dropped: 0 }),
            readResource: async () => {
              throw new Error("should never be asked");
            },
            listPrompts: async () => ({ prompts: [], dropped: 0 }),
            getPrompt: async () => ({ description: undefined, messages: [], dropped: 0 }),
          },
          uri: "file:///cfg.json",
          sink: () => mintRef("resource", "r") as ExactRef<"resource">,
        }),
      );
      expect(error.code).toBe("MCP_CAPABILITY_UNSUPPORTED");
      expect(error.message).toContain("does not offer resources");
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("版本绑连接", () => {
  const port = {
    listResources: async () => ({ resources: [], dropped: 0 }),
    readResource: async () => {
      throw new Error("should never be asked");
    },
    listPrompts: async () => ({ prompts: [], dropped: 0 }),
    getPrompt: async () => ({ description: undefined, messages: [], dropped: 0 }),
  };
  const caps = { resources: true, prompts: true, elicitation: true };
  const read = (health: string, enabled: boolean) =>
    readMcpResource({
      connection: {
        id: "fixture",
        ref: mintRef("mcp-connection", "fixture"),
        health,
        enabled,
      } as never,
      capabilities: caps,
      port,
      uri: "file:///cfg.json",
      sink: () => mintRef("resource", "r") as ExactRef<"resource">,
    });

  it("**断开之后旧引用读不出来**", async () => {
    // 一份过期快照看起来和活的一模一样。
    const error = await failure(() => read("disconnected", true));
    expect(error.code).toBe("MCP_NOT_CONNECTED");
    expect(error.message).toContain("not proof of what that server holds now");
  });

  it("**停用之后也读不出来**", async () => {
    expect((await failure(() => read("connected", false))).code).toBe("MCP_NOT_CONNECTED");
  });

  it("**核连接在发请求之前**", async () => {
    // 反过来的话，一次针对已断连接的读会先真的走一遍传输。
    const error = await failure(() => read("disconnected", true));
    /*
     * 这个 port 的 `readResource` 一被叫到就抛 "should never be asked"。
     * 拿回来的是「没连上」而不是那句话，就证明它一次都没被叫到。
     */
    expect(error.message).not.toContain("should never be asked");
    expect(error.code).toBe("MCP_NOT_CONNECTED");
  });
});

describe("装配好的 Runtime 上读得到", () => {
  /**
   * 上面那几条走的是直接开出来的会话。
   *
   * 这一组走**装配好的 Runtime**：`connectMcp` 之后活会话留在 Runtime
   * 里，而 App 够不着它——所以「读得回一份 resource」这件事得在
   * Runtime 面上有一个口，否则那半个完成门只在测试里成立。
   */
  async function connectedRuntime(bare = false): Promise<{
    readonly runtime: Runtime;
    readonly ref: Awaited<ReturnType<Runtime["mcp"]["add"]>>["ref"];
    readonly snapshot: McpSnapshot;
  }> {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const connection = runtime.mcp.add({
      id: "fixture",
      transport: "stdio",
      label: "the fixture server",
      protocolMajor: 1,
    });
    if (bare) {
      /*
       * 让 fixture 演一个**只有工具**的对端。
       *
       * 名单里没写这个变量的那几条连接透不过去，所以设了它也不会
       * 影响别的用例——`DEFAULT_MCP_ENV_ALLOWLIST` 里没有它。
       */
      process.env.MCP_FAKE_BARE = "1";
    }
    const snapshot = await runtime.connectMcp({
      ref: connection.ref,
      transport: {
        kind: "stdio",
        rootRef: grant.ref,
        executable: "node",
        argv: ["server.mjs"],
        ...(bare ? { envAllowlist: ["PATH", "MCP_FAKE_BARE"] } : {}),
      },
    });
    return { runtime, ref: connection.ref, snapshot };
  }

  it("**快照里列得出对方声明的资源与提示**", async () => {
    /*
     * 这一条是这一册完成门里「列得出」那半。
     *
     * 在它之前，`readMcpResource` 是通的而快照恒空——App 读得到「指名
     * 的那一份」，却列不出「有哪些」，于是拿不到名字就无从去读。
     */
    const { runtime, ref, snapshot } = await connectedRuntime();
    try {
      // 读不着的那条（没有 uri）不进来，和直接开会话时同一条判断。
      expect(snapshot.resources).toEqual(["file:///cfg.json", "file:///big.txt"]);
      expect(snapshot.prompts).toEqual(["summarize"]);
      /*
       * **快照是冻住的那一份**，不是每次现问。
       *
       * 登记表那一侧存的和 `connectMcp` 回的是同一份——否则「连接断了
       * 旧引用不能继续读」管不到清单。
       */
      expect(runtime.mcp.snapshotOf(ref)).toMatchObject({
        resources: ["file:///cfg.json", "file:///big.txt"],
        prompts: ["summarize"],
      });
      // 列得出的名字**真的读得回来**，不是一份好看的名单。
      const read = await runtime.readMcpResource({ ref, uri: snapshot.resources[0] as string });
      expect(read.kind === "inline" && read.text).toBe('{"retries":3}');
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**对方没声明就是空的,而问它要报不支持**", async () => {
    /*
     * 两件事要配起来才算「不支持就是不支持」：清单空着，问它要失败。
     *
     * 只有空清单的话，看的人会以为「它有这个能力，只是一份都没写」，
     * 然后去那边找一个根本不存在的配置项。
     *
     * **这一条同时钉住「按声明判，不按能不能答判」。** 这个对端的能力
     * 表里没有 `resources`，可 `resources/list` 它照样答得出东西——去掉
     * 那个判断的话，我们会列出一份对方没有承诺的清单，而读的那一刻
     * `assertSupports` 又会拒绝：列得出却读不到，比空着更让人糊涂。
     */
    const { runtime, ref, snapshot } = await connectedRuntime(true);
    try {
      expect(snapshot.tools.length).toBeGreaterThan(0);
      expect(snapshot.resources).toEqual([]);
      expect(snapshot.prompts).toEqual([]);
      for (const go of [
        () => runtime.readMcpResource({ ref, uri: "file:///cfg.json" }),
        () => runtime.readMcpPrompt({ ref, name: "summarize", args: { path: "a.ts" } }),
      ]) {
        expect((await failure(go)).code).toBe("MCP_CAPABILITY_UNSUPPORTED");
      }
    } finally {
      delete process.env.MCP_FAKE_BARE;
      await runtime.shutdown();
    }
  }, 40_000);

  it("**小的那份直接给正文**", async () => {
    const { runtime, ref } = await connectedRuntime();
    try {
      const read = await runtime.readMcpResource({ ref, uri: "file:///cfg.json" });
      expect(read.kind).toBe("inline");
      expect(read.kind === "inline" && read.text).toBe('{"retries":3}');
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**大的那份走资源引用,而且正文不在回执里**", async () => {
    const { runtime, ref } = await connectedRuntime();
    try {
      const read = await runtime.readMcpResource({ ref, uri: "file:///big.txt" });
      expect(read.kind).toBe("resource");
      expect(JSON.stringify(read)).not.toContain("行");
      // 引用是真的：读得回来。
      expect(read.kind === "resource" && runtime.resources.inspect(read.ref)).toBeTruthy();
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**提示模板取得到,参数按对方声明的形状校验**", async () => {
    const { runtime, ref } = await connectedRuntime();
    try {
      const got = await runtime.readMcpPrompt({
        ref,
        name: "summarize",
        args: { path: "a.ts" },
      });
      expect(got.messages).toEqual([{ role: "user", text: "Summarize a.ts" }]);
      await expect(runtime.readMcpPrompt({ ref, name: "summarize" })).rejects.toMatchObject({
        code: "MCP_PROMPT_ARGUMENTS_INVALID",
      });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**对方没有那一份就说没有,不编一份空形状**", async () => {
    /*
     * 编一份的话参数校验会全过——而那正是「参数按它自己声明的形状
     * 校验」要挡的事。
     */
    const { runtime, ref } = await connectedRuntime();
    try {
      await expect(
        runtime.readMcpPrompt({ ref, name: "从没有过的", args: {} }),
      ).rejects.toMatchObject({ code: "MCP_PROMPT_ARGUMENTS_INVALID" });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**没连上就明确说没连上**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const connection = runtime.mcp.add({
        id: "ghost",
        transport: "stdio",
        label: "x",
        protocolMajor: 1,
      });
      await expect(
        runtime.readMcpResource({ ref: connection.ref, uri: "file:///cfg.json" }),
      ).rejects.toMatchObject({ code: "MCP_NOT_CONNECTED" });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
