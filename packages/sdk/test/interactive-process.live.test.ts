import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "pty-"));
  store = mkdtempSync(join(tmpdir(), "pty-store-"));
  mkdirSync(join(project, "sub"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(allowCommands = true) {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: allowCommands
      ? [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }]
      : [],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }) };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 等到输出里出现某段字，或者等腻了。 */
async function until(
  read: () => Promise<{ stdout: string }>,
  needle: string,
  tries = 40,
): Promise<string> {
  let all = "";
  for (let n = 0; n < tries; n += 1) {
    all += (await read()).stdout;
    if (all.includes(needle)) {
      return all;
    }
    await settle(100);
  }
  return all;
}

describe("交互进程", () => {
  it("连续读取超过保留上限的中文输出，确认过的前缀不重放", async () => {
    const { runtime, mutator } = await ready();
    const expected = "资料🌲\n".repeat(30_000);
    const plan = mutator.prepareCommand({ executable: "node",
      argv: ["-e", 'process.stdout.write("资料🌲\\n".repeat(30000))'] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    try {
      let cursor = 0;
      let all = "";
      let done = false;
      for (let n = 0; n < 200 && !done; n++) {
        const page = await mutator.readInteractive(held.sessionId, cursor);
        expect(page.truncated).toBe(false);
        expect(page.cursor).toBeGreaterThanOrEqual(cursor);
        all += page.stdout;
        cursor = page.cursor;
        done = page.done;
        if (!done) await settle(20);
      }
      expect(done).toBe(true);
      expect(all).toBe(expected);
      expect((await mutator.readInteractive(held.sessionId, cursor)).stdout).toBe("");
      // 读过的放掉了（`HP-27`）：回头从 0 读，明说少了多少。
      const replay = await mutator.readInteractive(held.sessionId, 0);
      expect(replay.truncated).toBe(true);
      expect(replay.droppedBytes).toBe(cursor);
      // 游标超过末尾按末尾读，不报错（和 Tauri Host 同一条）。
      expect((await mutator.readInteractive(held.sessionId, cursor + 1)).stdout).toBe("");
    } finally {
      await mutator.closeInteractive(held.sessionId);
      await runtime.shutdown();
    }
  }, 30_000);

  it("**同一个进程活着**：`cd` 之后下一条还在新目录", async () => {
    // 这是人的直觉，而每次新进程给不了。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    let cursor = 0;
    const read = async () => {
      const one = await mutator.readInteractive(held.sessionId, cursor);
      cursor = one.cursor;
      return one;
    };

    await mutator.writeInteractive({ sessionId: held.sessionId, text: "cd sub\n" }, await runtime.readClock());
    await mutator.writeInteractive({ sessionId: held.sessionId, text: "pwd\n" }, await runtime.readClock());
    const seen = await until(read, "sub");
    expect(seen).toContain("/sub");

    await mutator.closeInteractive(held.sessionId);
  }, 30_000);

  it("**往 stdin 写也过门**：策略不放行就写不进去", async () => {
    // 开的时候批的是 `sh`；之后往里写什么都不再问的话，交互进程就成了
    // 一个不过门的通用执行器。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());

    // 换一个不放行的 Runtime 打开同一条路：写那一笔照样要过门。
    const strict = await ready(false);
    const now = await runtime.readClock();
    const failed = await failure(() =>
      strict.mutator.writeInteractive({ sessionId: held.sessionId, text: "echo nope\n" }, now),
    );
    expect(failed.code).toBe("EFFECT_NOT_AUTHORIZED");

    await mutator.closeInteractive(held.sessionId);
  }, 30_000);

  it("**进程死了句柄失效，不自动重开**", async () => {
    // 重开会丢掉之前建立的状态（cwd、环境、变量），而调用方不知道
    // ——它以为还在同一个 shell 里。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    try {
      await mutator.writeInteractive({ sessionId: held.sessionId, text: "exit 17\n" }, await runtime.readClock());
      const ended = await mutator.readInteractive(held.sessionId, 0, 0, 5_000);
      expect(ended).toMatchObject({ done: true, exitCode: 17 });

      const now = await runtime.readClock();
      const failed = await failure(() =>
        mutator.writeInteractive({ sessionId: held.sessionId, text: "pwd\n" }, now),
      );
      expect(failed.code).toBe("COMMAND_FAILED");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("Run 结束时一起关掉", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    const reaped = await mutator.reapBackground();
    expect(reaped).toContain(held.sessionId);
    // 收过之后写不进去了。
    const now = await runtime.readClock();
    await failure(() =>
      mutator.writeInteractive({ sessionId: held.sessionId, text: "pwd\n" }, now),
    );
  }, 30_000);

  it("已经关掉的**再关一次不是错误**", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    await mutator.closeInteractive(held.sessionId);
    await mutator.closeInteractive(held.sessionId);
  }, 30_000);

  it("**不跨重启**：重启后句柄一律失效", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    await runtime.shutdown();

    const again = await ready();
    expect((await failure(() => again.mutator.readInteractive(held.sessionId))).code).toBe(
      "COMMAND_FAILED",
    );
  }, 30_000);

  it("关掉是**真的把进程杀了**，不只是收回句柄", async () => {
    // 只收句柄的话，那个 shell 还在跑、还在写文件——而没有任何地方
    // 记着它。让它一直往一个文件里追加，关掉之后那个文件就该不再长。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: [] });
    const held = await mutator.openInteractive(plan, await runtime.readClock());
    try {
      const ticks = join(project, "ticks.txt");
      await mutator.writeInteractive(
        { sessionId: held.sessionId, text: "while true; do echo tick >> ticks.txt && echo tick; sleep 0.1; done\n" },
        await runtime.readClock(),
      );
      const started = await mutator.readInteractive(held.sessionId, 0, 0, 5_000);
      expect(started.stdout).toContain("tick");
      expect(started.done).toBe(false);
      expect(readFileSync(ticks, "utf8")).toContain("tick");

      await mutator.closeInteractive(held.sessionId);
      const afterClose = readFileSync(ticks, "utf8");
      // 从 closeInteractive 返回时开始观察，跨过多轮写入间隔。
      await settle(600);
      expect(readFileSync(ticks, "utf8")).toBe(afterClose);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("没见过的句柄写不进去", async () => {
    const { runtime, mutator } = await ready();
    const now = await runtime.readClock();
    expect(
      (await failure(() => mutator.writeInteractive({ sessionId: "pty-never", text: "x" }, now)))
        .code,
    ).toBe("COMMAND_FAILED");
  });
});
