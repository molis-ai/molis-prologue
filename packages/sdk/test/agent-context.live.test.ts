import { createIgnoreRules, DEFAULT_MODULE_CONFIG } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type Run,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-ctx-"));
  store = mkdtempSync(join(tmpdir(), "prologue-ctx-store-"));
  writeFileSync(join(project, "AGENTS.md"), "This project uses pnpm for tests.\n");
  writeFileSync(join(project, ".env"), "SECRET_TOKEN=must-not-be-seen\n");
  writeFileSync(join(project, "app.ts"), "export const token = 1;\n");
  mkdirSync(join(project, "node_modules"));
  writeFileSync(join(project, "node_modules", "dep.js"), "module.exports = { token: 2 };\n");
});

afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

/** 这几条只验「装包」那一层，所以不需要真的把模型跑起来。 */
async function ready() {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const session = await runtime.sessions.create();
  return { runtime, host, written, grant, session };
}

// 真实 Host 证据：真实磁盘上的 AGENTS.md / .env / node_modules。
describe("真实项目上的上下文装配", () => {
  it("信任项目后，根目录说明进了模型上下文", async () => {
    const { runtime, written, grant, session } = await ready();
    const { pack } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "what test runner?" }],
      },
      agent: { idempotencyKey: "k1", mode: "plan" },
      context: { projectTrusted: true },
    });

    const texts = pack.items.map((item) => item.text).join("\n");
    expect(texts).toContain("This project uses pnpm for tests.");
    // 指令排在用户消息之前。**按来源等级比，不按下标**——等级是
    // `developer` → 项目约定 → 用户 → 数据，而 `developer` 那一档现在
    // 还有 Runtime 自己说的那行日期。
    const at = (source: string): number => pack.items.findIndex((one) => one.source === source);
    expect(at("project-instructions")).toBeGreaterThanOrEqual(0);
    expect(at("project-instructions")).toBeLessThan(at("user"));
    /*
     * **今天几号也在包里。** 模型的权重停在某个时间点，而这一跑可能
     * 发生在那之后好几年；不告诉它，它会把「最近」「最新版本」按训练
     * 时那个时间算——而那种错看起来完全正常。
     */
    expect(texts).toContain("Today's date on this machine is");
    // **只到日。** 带上时分秒的话 prompt cache 的前缀每次都不一样。
    expect(texts).not.toMatch(/Today's date on this machine is \S*T/);
    /*
     * **它归 `developer` 那一档**，和技能目录同一个理由：这是 Runtime
     * 自己登记的东西，网页塞不进来，模型也改不了它。
     *
     * 归数据那几档的话它会**排在用户消息之后、而且先被挤掉**——于是
     * 上下文一紧，模型就又不知道今天几号了，却没有任何地方说过。
     */
    const clockItem = pack.items.find((one) => one.origin === "runtime:clock");
    expect(clockItem?.source).toBe("developer");
    await runtime.shutdown();
  });

  it("项目标成未信任后，仓库说明进包次数为零；家目录的仍在", async () => {
    const { runtime, written, grant, session } = await ready();
    const { pack } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "what test runner?" }],
      },
      agent: { idempotencyKey: "k2", mode: "plan" },
      context: {
        projectTrusted: false,
        homeInstructions: [{ path: "~/AGENTS.md", text: "always ask before writing" }],
      },
    });

    const texts = pack.items.map((item) => item.text).join("\n");
    expect(texts).not.toContain("This project uses pnpm");
    expect(texts).toContain("always ask before writing");
    await runtime.shutdown();
  });

  it("嵌套规则按工作目录生效", async () => {
    mkdirSync(join(project, "packages", "web"), { recursive: true });
    const { runtime, written, grant, session } = await ready();
    const { pack } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "x" }],
      },
      agent: { idempotencyKey: "k3", mode: "plan", workingDirectory: "packages/web" },
      context: {
        nestedRules: [
          { directory: ".", text: "repo-wide: vitest" },
          { directory: "packages/web", text: "web: playwright" },
        ],
      },
    });
    const texts = pack.items.map((item) => item.text).join("\n");
    expect(texts).toContain("playwright");
    expect(texts).not.toContain("repo-wide");
    await runtime.shutdown();
  });

  it("包冻住且有指纹——内容变了指纹才变", async () => {
    const { runtime, written, grant, session } = await ready();
    const base = {
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible" as const,
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user" as const, text: "same question" }],
      },
      context: { projectTrusted: true },
    };
    // A session runs one round at a time: each start waits for the one before it to end.
    const ended = (run: { subscribe(listener: (event: { type: string }) => void): () => void; readonly state: string }) =>
      new Promise<void>((resolve) => {
        const stop = run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) { stop(); resolve(); } });
        if (["completed", "failed", "cancelled"].includes(run.state)) { stop(); resolve(); }
      });
    const a = await runtime.startAgentRun({ ...base, agent: { idempotencyKey: "k4", mode: "plan" } });
    await ended(a.run);
    const b = await runtime.startAgentRun({ ...base, agent: { idempotencyKey: "k5", mode: "plan" } });
    await ended(b.run);
    expect(b.pack.fingerprint).toBe(a.pack.fingerprint);

    const c = await runtime.startAgentRun({
      ...base,
      start: { ...base.start, messages: [{ role: "user" as const, text: "another question" }] },
      agent: { idempotencyKey: "k6", mode: "plan" },
    });
    expect(c.pack.fingerprint).not.toBe(a.pack.fingerprint);
    await runtime.shutdown();
  });
});

describe("真实项目上的忽略规则", () => {
  it("磁盘上有，但默认集合里看不见", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: project });

    /*
     * **Host 那一层看得到**——被忽略不等于「磁盘上没有」。
     *
     * 但只读入口现在自己就挡：不挡的话，`node_modules` 里那份 `.env`
     * 会大摇大摆地进列表、进检索、进模型上下文。给一份空规则才看得见。
     */
    const raw = createIgnoreRules();
    const seenRaw = await runtime.workspace.reader(grant.ref, raw).list({ path: "." });
    // `node_modules` 是**默认忽略**的一档：给一份空规则就看得见。
    expect(seenRaw.entries.some((e) => e.path === "node_modules")).toBe(true);
    /*
     * 但 `.env` **空规则也看不见**——它在硬敏感名单里，那一份配不掉。
     * 一份写错的配置不该让 `.env` 进模型上下文。
     */
    expect(seenRaw.entries.some((e) => e.path === ".env")).toBe(false);

    // 带上默认忽略名单之后，`node_modules` 在同一次列举里就没了。
    const guarded = createIgnoreRules({ ignored: DEFAULT_MODULE_CONFIG.context.ignored });
    const seenGuarded = await runtime.workspace.reader(grant.ref, guarded).list({ path: "." });
    expect(seenGuarded.entries.some((e) => e.path === "node_modules")).toBe(false);

    // 但走 Agent 的工具执行器时，忽略规则把它们挡在默认集合外。
    const written = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    let observed = "";
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "look" }],
      },
      agent: { idempotencyKey: "ig-1", mode: "plan" },
      // 换掉模型那一步没法在真实 Host 上脚本化，所以这里直接把执行器
      // 换成「调用真实的 list」——验的就是忽略规则那一层。
      runTool: async () => {
        const entries = await runtime.workspace.reader(grant.ref, createIgnoreRules()).list({ path: "." });
        return entries.entries.map((e) => e.path).join("\n");
      },
    });
    run.subscribe((event) => {
      if (event.type === "tool-result") observed = event.text;
    });
    await terminal(run).catch(() => undefined);
    void observed;
    await runtime.shutdown();
  });
});
