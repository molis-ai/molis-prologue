import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  collectRun,
  createIgnoreRules,
  type PrologueError,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

// Dispatch is checked exhaustively in the runner. This test follows the public call all the way to a write.
describe("闭集里每个名字都有人干活", () => {
  it("dispatches apply_patch through the Agent and records a single applied file", async () => {
    const args = { files: [{ path: "value.ts", edits: [{ find: "one", replace: "three" }, { find: "two", replace: "$&" }] }] };
    const request = { choices: [{ delta: { tool_calls: [{ index: 0, id: "p1", function: {
      name: "apply_patch", arguments: JSON.stringify(args),
    } }] }, finish_reason: "tool_calls" }] };
    const host = createMemoryHost({ files: { "value.ts": "one two" }, script: { turns: [
      { frames: ["data: " + JSON.stringify(request) + "\n", "data: [DONE]\n"] },
      { frames: ['data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n', "data: [DONE]\n"] },
    ] } });
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } }],
    });
    try {
      const session = await runtime.sessions.create();
      const root = await runtime.workspace.authorize({ path: "/project" });
      const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } });
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
          model: "test", credentialRef: credential.ref, messages: [{ role: "user", text: "Update both values" }] },
        agent: { idempotencyKey: "apply", mode: "build", toolNames: ["apply_patch"] },
      });
      await collectRun(run, { maxEvents: 100, maxTextChars: 2000, signal: AbortSignal.timeout(8000) });
      const events = await session.replay(run.ref);
      expect(events.filter(e => e.type === "tool-result")).toMatchObject([{ name: "apply_patch", outcome: "returned", callId: "p1" }]);
      const reader = runtime.workspace.reader(root.ref, createIgnoreRules());
      expect((await reader.read({ path: "value.ts" })).text).toBe("three $&");
    } finally { await runtime.shutdown(); }
  });

  it("never permits a blind write merely because a batch preflight inspected the file", async () => {
    const call = (id: string, name: string, args: object) => ({
      index: Number(id), id, function: { name, arguments: JSON.stringify(args) },
    });
    const tool_calls = [
      call("0", "apply_patch", { files: [
        { path: "a.ts", edits: [{ find: "before", replace: "after" }] },
        { path: "b.ts", edits: [{ find: "absent", replace: "x" }] },
      ] }),
      call("1", "write", { path: "a.ts", text: "blind" }),
    ];
    const host = createMemoryHost({ files: { "a.ts": "before", "b.ts": "other" }, script: { turns: [
      { frames: ["data: " + JSON.stringify({ choices: [{ delta: { tool_calls }, finish_reason: "tool_calls" }] }) + "\n", "data: [DONE]\n"] },
      { frames: ['data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n', "data: [DONE]\n"] },
    ] } });
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } }],
    });
    try {
      const session = await runtime.sessions.create();
      const root = await runtime.workspace.authorize({ path: "/project" });
      const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test") } });
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions",
          model: "test", credentialRef: credential.ref, messages: [{ role: "user", text: "Update values" }] },
        agent: { idempotencyKey: "apply", mode: "build", toolNames: ["apply_patch", "write"] },
      });
      await collectRun(run, { maxEvents: 100, maxTextChars: 2000, signal: AbortSignal.timeout(8000) });
      expect((await session.replay(run.ref)).filter(e => e.type === "tool-result")).toMatchObject([
        { name: "apply_patch", errorCode: "TOOL_ARGUMENTS_INVALID" },
        { name: "write", errorCode: "WORKSPACE_NOT_OBSERVED" },
      ]);
      const reader = runtime.workspace.reader(root.ref, createIgnoreRules());
      expect((await reader.read({ path: "a.ts" })).text).toBe("before");
      expect((await reader.read({ path: "b.ts" })).text).toBe("other");
    } finally { await runtime.shutdown(); }
  });

  it("没接执行器的名字**仍在闭集里**，报不可用而不是消失", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      // 只调模型：Agent 和工作区都没装。
      preset: "model-only",
      network: { model: true },
    });
    const names = runtime.systemTools.map((one) => one.name);
    // 一个都不许少——从清单消失就等于假装它从来没有过。
    const declared = [
      "list", "search", "read", "read-image", "write", "edit", "apply_patch", "run-command", "fetch-page",
      "ask-user", "dispatch-subagent", "await-subagents", "steer-subagent", "invoke-skill", "run-script", "hand-off",
      "session-list", "session-create", "session-fork", "session-send", "session-wait", "session-archive", "session-inject",
      "update-todo", "leave-plan", "board-plan", "board-read", "board-revise", "board-open", "board-report", "board-wait",
      "surface-list", "surface-observe", "surface-act", "generate-image", "web-search", "speak", "transcribe", "find-tools", "find-skills", "read-skill",
      "start-command", "command-output", "command-input", "command-stop", "await-commands", "list-mcp-resources",
      "read-mcp-resource", "read-resource", "grep-resource", "context-remaining", "sleep",
    ];
    expect(names.sort()).toEqual(declared.sort());
    expect(runtime.systemTools.every((one) => one.unavailableBecause !== undefined || one.available)).toBe(
      true,
    );
    // 而且不可用的说得出为什么。
    const off = runtime.systemTools.filter((one) => !one.available);
    expect(off.map(one => one.name)).toEqual(expect.arrayContaining(["write", "run-command", "read"]));
    expect(off.every((one) => (one.unavailableBecause ?? "").length > 0)).toBe(true);
    await runtime.shutdown();
  });
});

describe("离开计划", () => {
  it("落成一笔确认等待，而且说清点头不等于批准任何写入", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "leave-plan");
    const text = await runner({ registration: registration!.registration, args: {} });

    // 走的是同一个等待实体，不另开一条「离开计划」的路。
    expect(text).toContain("waiting on");
    const open = await runtime.restorePendings();
    expect(text).toContain(open[0]?.ref.id ?? "no-pending");
    expect(open[0]?.kind).toBe("confirmation");
    // **点头不等于批准后续任何写入**——这句话要在人看得到的地方。
    expect(open[0]?.why).toContain("not approval for any specific write");
  });
});

/**
 * 抓一页公开网页。**只读、有界、不是通用 HTTP 后门。**
 */
describe("网页只读抓取", () => {
  async function ready(network: { model?: boolean; web?: boolean; loopback?: boolean } = { model: true, web: true }) {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["<html>hello</html>"] } }),
      preset: "local-agent",
      network,
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    const fetch = (url: unknown) =>
      runner({ registration: registration!.registration, args: { url } });
    return { runtime, fetch };
  }

  it("抓得回正文", async () => {
    const { fetch } = await ready();
    expect(await fetch("https://example.com/page")).toContain("hello");
  });

  it("http 与 https 过同一道网页地址闸（113-7 A-10 / R4-01 M1）：公网明文、回环、私网、云元数据都拒——App 为本机模型开了回环也一样", async () => {
    for (const network of [{ model: true, web: true }, { model: true, web: true, loopback: true }]) {
      const { fetch } = await ready(network);
      for (const url of [
        "http://example.com/page", "http://127.0.0.1:8080/page", "https://127.0.0.1:8080/page", "http://localhost/page", "https://localhost/page",
        "http://10.0.0.5/page", "https://10.0.0.5/page", "http://192.168.1.2/page", "http://169.254.169.254/latest/meta-data", "https://169.254.169.254/latest/meta-data",
      ]) {
        let failure: PrologueError | undefined;
        await fetch(url).catch((caught) => {
          failure = caught as PrologueError;
        });
        expect(failure?.code, `${url} ${JSON.stringify(network)}`).toBe("NETWORK_TARGET_DENIED");
      }
    }
    // 不是网址的照旧在工具这一层拒。
    const { fetch } = await ready();
    let bad: PrologueError | undefined;
    await fetch("ftp://example.com/x").catch((caught) => { bad = caught as PrologueError; });
    expect(bad?.code).toBe("TOOL_ARGUMENTS_INVALID");
  });

  it("App 连同端口点名的回环主机 fetch-page 到得了；同一台主机没点名的端口照旧拒（113-7 R4-01，Memory Host 同一条规则）", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["<html>hello</html>"] }, allowedPrivateHosts: ["127.0.0.1:8888"] }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page")!.registration;
    expect(await runner({ registration, args: { url: "http://127.0.0.1:8888/page" } })).toContain("hello");
    let failure: PrologueError | undefined;
    await runner({ registration, args: { url: "http://127.0.0.1:8889/page" } }).catch((caught) => { failure = caught as PrologueError; });
    expect(failure?.code).toBe("NETWORK_TARGET_DENIED");
    await runtime.shutdown();
  });

  it("出网放行没开 `web` 就发不出去——**它不蹭模型那条通道**", async () => {
    const { fetch } = await ready({ model: true });
    let failure: PrologueError | undefined;
    await fetch("https://example.com/page").catch((caught) => {
      failure = caught as PrologueError;
    });
    // 蹭 model 通道的话，一个只开了模型出网的 App 会被顺带开了网页抓取。
    expect(failure?.code).toBe("NETWORK_CHANNEL_DENIED");
  });

  it("原始抓取向统一观察器交付整页", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["x".repeat(5000)] } }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      config: { tool: { observation: { maxBytes: 100 } } },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    const text = await runner({ registration: registration!.registration, args: { url: "https://example.com/big" } });
    if (typeof text !== "string") throw new Error("a page is text");
    expect(text === "x".repeat(5000)).toBe(true);
  });

  it("真实无法存放的网页超出容量，停止抓取并明确报错", async () => {
    const host = createMemoryHost({ script: { frames: ["y".repeat(5000)] } });
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      config: { resource: { publish: { maxBytes: 256 } }, tool: { observation: { maxBytes: 64 } } },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    await expect(runner({
      registration: registration!.registration,
      args: { url: "https://example.com/big" },
    })).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
  });

  it("**一个认证头都不加**——公开网页没有钥匙", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { frames: ["<html/>"] } }, probe);
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    await runner({ registration: registration!.registration, args: { url: "https://example.com/p" } });
    /*
     * 带 `bearer` 的话，一把模型的钥匙会被送到任意一个网页地址去
     * ——那是把凭证漏给第三方，不是抓网页。
     */
    expect(probe.authScheme).toBe("none");
  });

  it("执行器没接就明确不可用——**不静默返回空**", async () => {
    const { createSystemToolRunner } = await import("../src/index.js");
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    // 拿真依赖建一份，**但故意不给 `fetchPage`**。
    const runner = createSystemToolRunner({
      workspace: runtime.workspace,
      rootRef: grant.ref,
      mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }),
      pendings: effectOwner(runtime).pendings,
      ignore: createIgnoreRules(),
      now: () => runtime.readClock(),
    });
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    let failure: PrologueError | undefined;
    await runner({ registration: registration!.registration, args: { url: "https://example.com/p" } }).catch(
      (caught) => {
        failure = caught as PrologueError;
      },
    );
    // 返回空字符串的话，模型会以为那一页真的是空的。
    expect(failure?.code).toBe("TOOL_UNAVAILABLE");
  });

  it("URL 必须给，而且是字符串", async () => {
    const { fetch } = await ready();
    for (const bad of [undefined, "", 42]) {
      await expect(fetch(bad)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
    }
  });
});
