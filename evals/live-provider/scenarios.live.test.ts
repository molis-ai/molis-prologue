import { createNodeHost } from "../../packages/sdk/src/node.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PrologueError,
  type Runtime,
} from "../../packages/sdk/src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../.env.local", import.meta.url));

function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("MINIMAX_API_KEY=")) {
      const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

const KEY = loadKey();
const MINIMAX = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
  model: process.env.MINIMAX_MODEL ?? "MiniMax-M4",
};

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function terminal(run: { subscribe: (l: (e: ModelEvent) => void) => unknown }): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

/**
 * 场景验收：**只调模型**。
 *
 * 「没有密钥时标明未跑，不得用 Mock 充完成」——所以这一组是 `skipIf`，
 * 不是「拿 Memory Host 跑一遍算过」。
 */
describe.skipIf(KEY === undefined)("✅ 只调模型", { retry: 1 }, () => {
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-s-model-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "model-only",
      require: ["secrets", "network", "clock"],
    });
  });

  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
  });

  async function credential() {
    return (
      await runtime.credentials.write({
        label: "minimax",
        secret: { plaintext: new TextEncoder().encode(KEY as string) },
      })
    ).ref;
  }

  it("真实地址上看到流式文本", async () => {
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      ...MINIMAX,
      credentialRef: await credential(),
      messages: [{ role: "user", text: "Reply with exactly the word: pineapple" }],
    });
    let text = "";
    let deltas = 0;
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        text += event.text;
        deltas += 1;
      }
    });
    const end = await terminal(run);
    expect(end.type).toBe("completed");
    // **流式**：不是一整块回来的。
    expect(deltas).toBeGreaterThan(0);
    expect(text.toLowerCase()).toContain("pineapple");
  }, 90_000);

  it("一次取消：终态是取消，不是失败也不是成功", async () => {
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      ...MINIMAX,
      credentialRef: await credential(),
      messages: [{ role: "user", text: "Count slowly from one to two hundred, one number per line." }],
    });
    const first = Promise.withResolvers<string>();
    const end = terminal(run);
    const terminals = new Set(["cancelled", "completed", "failed"]);
    run.subscribe(event => {
      if (event.type === "text-delta" && event.text.length) first.resolve(event.text);
      if (terminals.has(event.type)) first.resolve("");
    });
    expect((await first.promise).length).toBeGreaterThan(0);
    await run.cancel();
    expect((await end).type).toBe("cancelled");
    expect(run.state).toBe("cancelled");
    const stored = await session.replay(run.ref);
    expect(stored.some(e => e.type === "text-delta" && e.text.length > 0)).toBe(true);
    expect(stored.filter(e => terminals.has(e.type)).map(e => e.type)).toEqual(["cancelled"]);
  }, 90_000);

  it("一次失败：错误里没有密钥，而且不是「成功但空」", async () => {
    const session = await runtime.sessions.create();
    // 真实地址、真实服务，但密钥是错的——对方会用 401 拒掉。
    //
    // 第一版拿一个不存在的模型名当失败源，结果 MiniMax **照样答了**。
    // 那说明「假模型名」不是一条可靠的失败路径，而一条不可靠的失败路径
    // 会让这条测试有时绿有时红——比测不到更坏。
    const wrong = await runtime.credentials.write({
      label: "wrong",
      secret: { plaintext: new TextEncoder().encode("sk-this-key-is-not-valid-at-all") },
    });
    const run = await session.startRun({
      ...MINIMAX,
      credentialRef: wrong.ref,
      messages: [{ role: "user", text: "hello" }],
    });
    const end = await terminal(run);
    expect(end.type).toBe("failed");
    // **公开错误不含密钥**——错的那个也不能回显出来。
    const blob = JSON.stringify(end);
    expect(blob).not.toContain(KEY as string);
    expect(blob).not.toContain("sk-this-key-is-not-valid-at-all");
  }, 90_000);
});

/**
 * 场景验收：**编码 Agent**。主干完成点。
 *
 * 「Mock 不计入完成」——所以这一组也是真实 MiniMax + 真实磁盘 + 真实进程。
 */
describe.skipIf(KEY === undefined)("✅ 编码 Agent", { retry: 1 }, () => {
  let project: string;
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "prologue-s-agent-"));
    store = mkdtempSync(join(tmpdir(), "prologue-s-agent-store-"));
    mkdirSync(join(project, "src"), { recursive: true });
    // 答案只在文件里——**不读项目文件就答不对**。
    writeFileSync(
      join(project, "src", "config.ts"),
      "export const RETRY_BUDGET = 7; // the number nobody could guess\n",
    );
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      require: ["workspace.read", "workspace.write", "workspace.command"],
      // 工具、路径、命令三类目标各自放行。**只放行 `tool:` 是不够的**：
      // 一次写文件的目标是 `path:...`，一条命令的目标是 `command:...`
      // ——它们是不同的动作，所以要分别说。
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" as const } },
        { source: "user", effect: "allow", match: { what: "path" as const, under: [] } },
        { source: "user", effect: "allow", match: { what: "command" as const, executable: "echo" } },
        { source: "user", effect: "allow", match: { what: "command" as const, executable: "false" } },
      ],
    });
  });

  afterEach(async () => {
    await runtime.shutdown();
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  async function credential() {
    return (
      await runtime.credentials.write({
        label: "minimax",
        secret: { plaintext: new TextEncoder().encode(KEY as string) },
      })
    ).ref;
  }

  it("必须读项目文件才答得对", async () => {
    const root = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: root.ref,
      start: {
        ...MINIMAX,
        credentialRef: await credential(),
        messages: [
          {
            role: "user",
            text:
              "What is RETRY_BUDGET set to in this project? You must inspect the files with tools. " +
              "Reply with just the number.",
          },
        ],
      },
      agent: { idempotencyKey: "s-agent-read", mode: "plan" },
    });
    let answer = "";
    const tools: string[] = [];
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        answer += event.text;
      }
      if (event.type === "tool-call") {
        tools.push(event.call.name);
      }
    });
    expect((await terminal(run)).type).toBe("completed");
    // 真的用了工具，而且答出了只在文件里的那个数。
    expect(tools.length).toBeGreaterThan(0);
    expect(answer).toContain("7");
  }, 120_000);

  it("一次批准的写入改到磁盘；拒绝零写入；冲突不覆盖", async () => {
    const root = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const now = await runtime.readClock();

    // 一、批准之后真的改到磁盘。
    const proposal = await mutator.preparePatch({
      path: "src/config.ts",
      nextText: "export const RETRY_BUDGET = 9;\n",
    });
    await mutator.applyPatch(proposal, now);
    expect(readFileSync(join(project, "src", "config.ts"), "utf8")).toContain("= 9");

    // 二、拒绝零写入。
    const strict = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-s-deny-")) }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      require: ["workspace.write"],
      // 一条也不放行 → 默认拒绝。
      rules: [],
    });
    const strictRoot = await strict.workspace.authorize({ path: project });
    const strictMutator = strict.createMutator({ rootRef: strictRoot.ref, mode: "build" });
    const denied = await failure(async () =>
      strictMutator.applyPatch(
        await strictMutator.preparePatch({ path: "src/config.ts", nextText: "clobbered\n" }),
        await strict.readClock(),
      ),
    );
    expect(denied.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(readFileSync(join(project, "src", "config.ts"), "utf8")).toContain("= 9");
    await strict.shutdown();

    // 三、冲突不覆盖：拿一份旧基础内容去写。
    const stale = await mutator.preparePatch({
      path: "src/config.ts",
      nextText: "export const RETRY_BUDGET = 11;\n",
    });
    writeFileSync(join(project, "src", "config.ts"), "someone else wrote this\n");
    const conflict = await failure(() => mutator.applyPatch(stale, now));
    expect(conflict.code).toBe("PATCH_BASE_CHANGED");
    // **盘上留的是人手那份。**
    expect(readFileSync(join(project, "src", "config.ts"), "utf8")).toBe("someone else wrote this\n");
  }, 60_000);

  it("真实命令成功和失败都能回到 Agent", async () => {
    const root = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const now = await runtime.readClock();

    const ok = await mutator.runCommand(
      {
        executable: "echo",
        argv: ["ready"],
        cwd: ".",
        envAllowlist: [],
        timeoutMs: 5_000,
        commandId: "cmd-echo-1",
        fingerprint: "cmd-echo",
      },
      now,
    );
    expect(ok.exitCode).toBe(0);
    expect(ok.stdout).toContain("ready");

    const bad = await mutator.runCommand(
      {
        executable: "false",
        argv: [],
        cwd: ".",
        envAllowlist: [],
        timeoutMs: 5_000,
        commandId: "cmd-false-1",
        fingerprint: "cmd-false",
      },
      now,
    );
    // **失败也回得来**，而且是「跑完了但失败」，不是「没跑」。
    expect(bad.exitCode).toBe(1);
    expect(bad.timedOut).toBe(false);
  }, 60_000);
});
