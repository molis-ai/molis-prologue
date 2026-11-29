import { createIgnoreRules } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  SYSTEM_TOOL_NAMES,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("接线：钩子挂在工具那道门上", () => {
  let project: string;
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "prologue-wire-"));
    store = mkdtempSync(join(tmpdir(), "prologue-wire-store-"));
    mkdirSync(join(project, "src"), { recursive: true });
    writeFileSync(join(project, "src", "a.ts"), "original\n");
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      require: ["workspace.write"],
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
  });

  afterEach(async () => {
    await runtime.shutdown();
    for (const dir of [project, store] ) rmSync(dir, { recursive: true, force: true });
  });

  async function startRun() {
    const root = await runtime.workspace.authorize({ path: project });
    const { control, pack } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: (
          await runtime.credentials.write({
            label: "k",
            secret: { plaintext: new TextEncoder().encode("secret-value") },
          })
        ).ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: "wire-1", mode: "build" },
    });
    void control;
    void pack;
    return root;
  }

  it("闭集里现在有派子 Agent 和调用 Skill，而且它们在场", () => {
    expect([...SYSTEM_TOOL_NAMES]).toContain("dispatch-subagent");
    expect([...SYSTEM_TOOL_NAMES]).toContain("invoke-skill");
    // **在场**：名字在清单里，各自标可用与否。
    const names = runtime.systemTools.map((tool) => tool.name);
    expect(names).toEqual([...SYSTEM_TOOL_NAMES]);
  });

  it("不装 agent 时这两项标不可用，不是消失", async () => {
    const bare = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-bare-")) }),
      preset: "model-only",
    });
    const dispatch = bare.systemTools.find((tool) => tool.name === "dispatch-subagent");
    expect(dispatch).toBeDefined();
    expect(dispatch?.available).toBe(false);
    expect(dispatch?.unavailableBecause).toContain("agent");
    await bare.shutdown();
  });

  it("钩子挡住一次真实写入：磁盘一个字节没变", async () => {
    const root = await startRun();
    runtime.hooks.register({
      id: "no-writes-today",
      event: "tool-before",
      handler: () => ({ kind: "deny", why: "writes are frozen during the release" }),
    });

    // 直接走工具那道门——和 Agent 循环调它是同一条路。
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    const registration = runtime.systemTools.find((tool) => tool.name === "write")?.registration;
    const error = await failure(() =>
      invoker.invoke({
        request: { name: "write", args: { path: "src/a.ts", text: "changed by the model" } },
        run: async () => {
          // 走到这里就说明钩子没挡住。**它应该到不了这一步。**
          await mutator.applyPatch(
            await mutator.preparePatch({ path: "src/a.ts", nextText: "changed by the model" }),
            now,
          );
          return "written";
        },
        recheck: () => true,
        now,
      }),
    );
    void registration;
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(error.message).toContain("writes are frozen");
    // 磁盘上还是原来那份。
    const read = await runtime.workspace.reader(root.ref, createIgnoreRules()).read({ path: "src/a.ts" });
    expect(read.text).toContain("original");
  });

  it("Run 之外派不了子 Agent、也跑不了 Skill——而且理由说得清", async () => {
    const root = await startRun();
    const invoker = runtime.createToolInvoker();
    const runner = runtime.createSystemToolRunner(root.ref);
    const now = await runtime.readClock();

    for (const name of ["dispatch-subagent", "invoke-skill"] as const) {
      const error = await failure(() =>
        invoker.invoke({
          request: {
            name,
            args:
              name === "invoke-skill"
                ? { skill: "commit@1" }
                : { instruction: "x", idempotencyKey: "k", tools: [] },
          },
          run: runner,
          recheck: () => true,
          now,
        }),
      );
      // **不是「工具不存在」**——它在闭集里。是「这一份执行器没接它」。
      expect(error.code).toBe("TOOL_UNAVAILABLE");
      expect(error.message).toContain("no executor wired");
    }
  });

  it("文件类工具在 Run 之外照常能用", async () => {
    const root = await startRun();
    const invoker = runtime.createToolInvoker();
    const observation = await invoker.invoke({
      request: { name: "read", args: { path: "src/a.ts" } },
      run: runtime.createSystemToolRunner(root.ref),
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observation.text).toContain("original");
    // 工具观察一律标不可信。
    expect(observation.untrusted).toBe(true);
  });
});

/** 让模型要一次指定工具，再给答案。 */
function callThen(name: string, args: Record<string, unknown>) {
  return {
    turns: [
      {
        frames: [
          `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
            JSON.stringify(args),
          )}}}]}}]}\n`,
          "data: [DONE]\n",
        ],
      },
      { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
    ],
  };
}

describe("接线：Run 里模型真的调得到这两件工具", () => {
  let project: string;
  let store: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "prologue-inrun-"));
    store = mkdtempSync(join(tmpdir(), "prologue-inrun-store-"));
    mkdirSync(join(project, "src"), { recursive: true });
    writeFileSync(join(project, "src", "a.ts"), "original\n");
  });
  afterEach(() => {
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  async function runWith(script: ReturnType<typeof callThen>) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script, files: { "src/a.ts": "original\n" } }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    runtime.skills.register({
      id: "commit",
      version: 1,
      label: "Write a commit message",
      shape: "bounded",
      tools: ["read"],
      // **正文才是 Skill 本身。** 没有正文的 Skill 调不动。
      body: "Write a commit message for $scope. Keep it to one line.",
      parameters: {
        type: "object",
        properties: { scope: { type: "string" } },
        required: ["scope"],
      },
    });
    const root = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: root.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: (
          await runtime.credentials.write({
            label: "k",
            secret: { plaintext: new TextEncoder().encode("secret-value") },
          })
        ).ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: "inrun-1", mode: "build" },
    });

    const events: string[] = [];
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        events.push(JSON.stringify(event));
      }
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    return { runtime, events };
  }

  it("模型调 invoke-skill：**正文真的填好回来**，不是一句「准备好了」", async () => {
    const { runtime, events } = await runWith(
      callThen("invoke-skill", {
        skill: "commit@1",
        mode: "inline",
        parameters: { scope: "the parser" },
      }),
    );
    const blob = events.join("\n");
    expect(blob).toContain("skill commit@1");
    // 回来的是**填好的正文**。以前这里只回一句 `prepared with tools [...]`
    // ——工具名字叫 invoke，而它从不 invoke。
    expect(blob).toContain("Write a commit message for");
    expect(blob).toContain("the parser");
    expect(blob).not.toContain("prepared with tools");
    await runtime.shutdown();
  });

  it("模型调 invoke-skill 但只给名字不给版本：失败，且说得出没有「同名最新」", async () => {
    const { runtime, events } = await runWith(callThen("invoke-skill", { skill: "commit" }));
    expect(events.join("\n")).toContain("latest by name");
    await runtime.shutdown();
  });

  it("模型调 dispatch-subagent 且省略工具名单：失败，省略不等于继承", async () => {
    const { runtime, events } = await runWith(
      callThen("dispatch-subagent", { instruction: "find the tests", idempotencyKey: "k1" }),
    );
    // 闭集蓝图把 tools 标成必填，所以这一层就拦住了。
    expect(events.join("\n")).toContain("tools");
    await runtime.shutdown();
  });

  it("模型调 dispatch-subagent 且给了空名单：派得出去，子循环真的跑完", async () => {
    const { runtime, events } = await runWith(
      callThen("dispatch-subagent", { instruction: "look around", idempotencyKey: "k1", tools: [] }),
    );
    const blob = events.join("\n");
    // 子循环走完了，父亲收到的是**子 Agent 自己说的话**。
    //
    // 这里以前断言的是 `tools [none]`——那是子循环还没接上时那份占位
    // 摘要里的字。现在摘要是子 Agent 真的说出来的东西，所以那句话不该
    // 再出现。**「空名单是什么都不要」这条由 orchestration 的单测和
    // workstation-wiring 里「盘上什么也没被写」那条守着。**
    expect(blob).toContain("subagent completed");
    expect(blob).not.toContain("tools [none]");
    await runtime.shutdown();
  });
});

describe("接线：MCP 工具并进同一本目录", () => {
  async function bare() {
    return createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true } }),
      network: { model: true },
      preset: "local-agent",
    });
  }

  const handshake = (fingerprint: string) => async () => ({
    protocolMajor: 1,
    tools: [
      {
        name: "search-docs",
        description: "Search the docs",
        shapeFingerprint: fingerprint,
        inputShape: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
      },
    ],
    resources: [],
    prompts: [],
  });

  it("并进来之后就在同一本目录里，名字带出处", async () => {
    const runtime = await bare();
    const connection = runtime.mcp.add({
      id: "official",
      transport: "http",
      label: "Official docs",
      protocolMajor: 1,
    });
    await runtime.mcp.connect(connection.ref, handshake("shape-a"));

    const adopted = runtime.adoptMcpTools(connection.ref);
    expect(adopted).toEqual(["mcp:official/search-docs"]);
    // **同一本目录**——查得到，而且带着出处。
    const entry = runtime.tools.get("mcp:official/search-docs");
    expect(entry?.description).toBe("Search the docs");
    // **按最坏的算**：外部工具一律要过门，不声明成安全只读。
    expect(entry?.effectKind).toBe("mutate-external");
    // 对方幂等不幂等我们不知道，所以不声明幂等——不会按参数自动重放。
    expect(entry?.idempotent).toBeUndefined();
    await runtime.shutdown();
  });

  it("对方改了形状，再并一次目录里就是新形状——同一个名字原地更新", async () => {
    const runtime = await bare();
    const connection = runtime.mcp.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    await runtime.mcp.connect(connection.ref, handshake("shape-a"));
    runtime.adoptMcpTools(connection.ref);
    expect(runtime.tools.get("mcp:official/search-docs")?.description).toBe("Search the docs");

    // 重新握手，对方换了参数形状。
    await runtime.mcp.connect(connection.ref, async () => ({
      protocolMajor: 1,
      tools: [{ name: "search-docs", description: "Search the docs", shapeFingerprint: "shape-b",
        inputShape: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } }],
      resources: [],
      prompts: [],
    }));
    runtime.adoptMcpTools(connection.ref);
    expect(JSON.stringify(runtime.tools.get("mcp:official/search-docs")?.parameters)).toContain("query");
    await runtime.shutdown();
  });

  it("断开的连接并不进目录", async () => {
    const runtime = await bare();
    const connection = runtime.mcp.add({ id: "official", transport: "http", label: "l", protocolMajor: 1 });
    await runtime.mcp.connect(connection.ref, handshake("shape-a"));
    runtime.mcp.disconnect(connection.ref);
    // 并进一批调不通的工具，比不并更坏。
    const error = await failure(async () => runtime.adoptMcpTools(connection.ref));
    expect(error.code).toBe("MCP_NOT_CONNECTED");
    await runtime.shutdown();
  });
});
