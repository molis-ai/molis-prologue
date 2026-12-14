import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "trust-"));
  store = mkdtempSync(join(tmpdir(), "trust-store-"));
  // 一个「从网上克隆来的」仓库，里面自带一份 Skill。
  mkdirSync(join(project, "skills", "commit"), { recursive: true });
  writeFileSync(
    join(project, "skills", "commit", "SKILL.md"),
    "---\nname: commit\ndescription: Write a commit message\n---\n\nWrite a commit message.\n",
  );
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

const node = (): Promise<Runtime> =>
  createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });

describe("仓库信任门", () => {
  it("freezes cwd and roots once, skips unreadable siblings and respects the root's ignore rules", async () => {
    for (const name of ["a", "b", "c", "d", "e"]) mkdirSync(join(project, "sub/skills", name), { recursive: true });
    writeFileSync(join(project, ".gitignore"), "sub/skills/e/\n");
    writeFileSync(join(project, "sub/skills/a/SKILL.md"), "# Alpha");
    writeFileSync(join(project, "sub/skills/b/SKILL.md"), Buffer.from([0xff, 0]));
    writeFileSync(join(project, "sub/skills/c/SKILL.md"), "# Charlie");
    writeFileSync(join(project, "sub/skills/d/SKILL.md"), "# Large\n" + "a".repeat(2 * 1024 * 1024));
    writeFileSync(join(project, "sub/skills/e/SKILL.md"), "ignored");
    const runtime = await node();
    try {
      const root = await runtime.workspace.authorize({ path: project });
      runtime.workspace.changeWorkingDirectory(root.ref, "sub");
      const dirs = ["skills"];
      const pending = runtime.discoverSkillsIn(root.ref, { dirs });
      dirs.push(".");
      runtime.workspace.changeWorkingDirectory(root.ref, ".");
      const found = await pending;
      expect(found.candidates.map(c => [c.path, c.summary])).toEqual([
        ["sub/skills/a/SKILL.md", "Alpha"], ["sub/skills/c/SKILL.md", "Charlie"], ["sub/skills/d/SKILL.md", "Large"],
      ]);
      expect(found.problems?.map(problem => problem.path).sort()).toEqual(["sub/skills/b/SKILL.md"]);
    } finally { await runtime.shutdown(); }
  });

  it("stops discovery when shutdown wins during a real file read", async () => {
    mkdirSync(join(project, "skills/other"));
    writeFileSync(join(project, "skills/other/SKILL.md"), "# Other");
    const host = createNodeHost({ storageRoot: store });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let arrived!: () => void;
    const reading = new Promise<void>(resolve => { arrived = resolve; });
    let files = 0;
    const runtime = await createRuntime({ app: APP, preset: "local-agent", host: { ...host, async readFile(input) {
      const read = await host.readFile(input);
      if (input.path.endsWith("SKILL.md")) {
        files++;
        arrived();
        await pending;
      }
      return read;
    } } });
    try {
      const root = await runtime.workspace.authorize({ path: project });
      const scan = runtime.discoverSkillsIn(root.ref, { dirs: ["skills"] });
      await reading;
      await runtime.shutdown();
      release();
      await expect(scan).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
      expect(files).toBe(1);
    } finally { release(); await runtime.shutdown(); }
  });

  it("**新授权的根默认不信任**", async () => {
    // 从网上克隆的仓库和自己写了三年的那个，在这一刻看起来一模一样。
    const runtime = await node();
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      expect(grant.trusted).toBe(false);
      expect(runtime.workspace.get(grant.ref)?.trusted).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**未信任也列得出它带了什么**——人得先看见自己在信任什么", async () => {
    const runtime = await node();
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const found = await runtime.discoverSkillsIn(grant.ref, { dirs: ["skills"] });
      expect(found.candidates.map((one) => one.name)).toContain("commit");
      // 发现只读：**结构上就跑不了 payload**。
      expect(grant.trusted).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**人点了才信任,取消立即生效**", async () => {
    // 模型点不了这里：让模型信任一个仓库，等于让不可信输入给自己开门。
    const runtime = await node();
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      expect(runtime.workspace.setTrusted(grant.ref, true).trusted).toBe(true);
      expect(runtime.workspace.get(grant.ref)?.trusted).toBe(true);
      expect(runtime.workspace.setTrusted(grant.ref, false).trusted).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**未信任时报的是「未信任」,不是「没找到」**", async () => {
    // 后者会让人以为自己配错了，然后去改一个根本没问题的配置。
    const runtime = await node();
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      expect(() => runtime.workspace.assertTrusted(grant.ref, "That hook")).toThrow(
        /has not|trusted/i,
      );
      try {
        runtime.workspace.assertTrusted(grant.ref, "That hook");
      } catch (error) {
        expect((error as { code: string }).code).toBe("WORKSPACE_NOT_TRUSTED");
      }
      runtime.workspace.setTrusted(grant.ref, true);
      expect(() => runtime.workspace.assertTrusted(grant.ref, "That hook")).not.toThrow();
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("仓库自带的 Skill：列得出，跑不起来", () => {
  const calls = (name: string, args: unknown) => ({
    frames: [
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
        JSON.stringify(args),
      )}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  });
  const says = (text: string) => ({
    frames: [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ],
  });

  async function run(trusted: boolean): Promise<string> {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [calls("invoke-skill", { skill: "commit", mode: "inline" }), says("好")],
        },
        files: { "a.ts": "一\n" },
      } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    if (trusted) {
      runtime.workspace.setTrusted(grant.ref, true);
    }
    // 一份**从那个仓库里发现来的** Skill。
    runtime.skills.register({
      id: "commit",
      label: "Write a commit message",
      tools: [],
      body: "Write a commit message.",
      fromRoot: grant.ref,
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const seen: ModelEvent[] = [];
    const { run: started } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "跑那个" }],
      },
      agent: { idempotencyKey: `t-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    await new Promise<void>((resolve) => {
      started.subscribe((event) => {
        seen.push(event);
        if (["completed", "failed", "cancelled"].includes(event.type)) {
          resolve();
        }
      });
    });
    await runtime.shutdown();
    return seen
      .filter((one) => one.type === "tool-result")
      .map((one) => (one as { text: string }).text)
      .join("\n");
  }

  it("**没信任之前执行次数为零**", async () => {
    const text = await run(false);
    expect(text).toContain("WORKSPACE_NOT_TRUSTED");
    // 正文一个字都没回来。
    expect(text).not.toContain("Write a commit message.");
  }, 30_000);

  it("信任之后才跑得起来", async () => {
    const text = await run(true);
    expect(text).toContain("Write a commit message.");
    expect(text).not.toContain("WORKSPACE_NOT_TRUSTED");
  }, 30_000);

  it("**App 自己写死的 Skill 和信任门无关**", async () => {
    /*
     * 不带 `fromRoot` 的那种不是仓库带来的东西——它是 App 自己登记的，
     * 拿仓库的信任状态去拦它，会让一个和仓库毫无关系的能力莫名失效。
     */
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        script: {
          turns: [calls("invoke-skill", { skill: "own", mode: "inline" }), says("好")],
        },
        files: {},
      } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      expect(grant.trusted).toBe(false);
      runtime.skills.register({
        id: "own",
        label: "the app's own",
        tools: [],
        body: "the app wrote this",
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const seen: ModelEvent[] = [];
      const { run: started } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "跑那个" }],
        },
        agent: { idempotencyKey: "own-1", mode: "build" },
      });
      await new Promise<void>((resolve) => {
        started.subscribe((event) => {
          seen.push(event);
          if (["completed", "failed", "cancelled"].includes(event.type)) {
            resolve();
          }
        });
      });
      const text = seen
        .filter((one) => one.type === "tool-result")
        .map((one) => (one as { text: string }).text)
        .join("\n");
      // 根没被信任，但这一份跑得起来。
      expect(text).toContain("the app wrote this");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});
