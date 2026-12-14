import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureIsAlive } from "./support/process-lifetime.js";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

/**
 * **不等它做完的那条路，模型也点得到。**
 *
 * Host 那一侧早就有后台和交互两套；缺的一直是模型这边的按钮。一台开发
 * 服务器、一次十分钟的构建、一个要回答问题的 REPL——在 `run-command`
 * 下面只有一个结局：等到超时被掐。
 *
 * 真实 Host 证据：真进程、真管道、真 kill。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cmdbtn-"));
  store = mkdtempSync(join(tmpdir(), "cmdbtn-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function bench(hostOptions: { readonly processOutputWindowBytes?: number } = {}) {
  const host = createNodeHost({ storageRoot: store, ...hostOptions });
  const runtime: Runtime = await createRuntime({
    app: APP, host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["exec", "external_send"] },
    ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
  });
  const grant = await runtime.workspace.authorize({ path: project });
  const runner = runtime.createSystemToolRunner(grant.ref);
  return { runtime, grant, runner, host };
}

/** 直接点一次按钮。**走的是真执行器**，不是自己拼一份。 */
async function press(
  kit: Awaited<ReturnType<typeof bench>>,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const out = await kit.runner({
    registration: kit.runtime.systemTools.find((one) => one.name === name)!.registration,
    args,
  });
  return typeof out === "string" ? out : JSON.stringify(out);
}

it("真实仓库的只读状态、差异与历史不写索引，也不给普通命令元数据写权限", async () => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: project, encoding: "utf8" });
  git("init", "--quiet", ".");
  const file = join(project, "note");
  writeFileSync(file, "original\n");
  git("add", "note");
  git("-c", "user.email=sample@example.com", "-c", "user.name=Example", "-c", "commit.gpgSign=false",
    "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "project opening");
  writeFileSync(file, "changed\n");
  const index = join(project, ".git", "index");
  const before = readFileSync(index);
  const kit = await bench();
  try {
    const inspect = (...argv: string[]) => press(kit, "run-command", { executable: "git", argv });
    expect(await inspect("status", "--short")).toContain("M note");
    expect(await inspect("diff", "--", "note")).toContain("+changed");
    expect(await inspect("log", "-1", "--oneline")).toContain("project opening");
    const reader = kit.runtime.createMutator({rootRef: kit.grant.ref, mode: "read-only"});
    for (const {argv, expected} of [
      { argv: ["status", "--short"], expected: "M note" },
      { argv: ["log", "-1", "--oneline"], expected: "project opening" },
      { argv: ["diff", "--", "note"], expected: "+changed" },
    ]) {
      const request = reader.prepareCommand({ executable: "git", argv });
      const receipt = await reader.runCommand(request, await kit.runtime.readClock());
      expect(receipt.exitCode, receipt.stderr).toEqual(0);
      expect(receipt.stdout).toContain(expected);
    }
    expect(readFileSync(index)).toEqual(before);
    expect(readFileSync(file, "utf8")).toBe("changed\n");
    if (kit.runtime.capabilities.sandbox === "present") {
      const result = await press(kit, "run-command", {executable:"node",
        argv:["-e","try {require('fs').writeFileSync('.git/blocked','x')} catch {console.log('protected')}"]});
      expect(result).toContain("protected");
    }
  } finally { await kit.runtime.shutdown(); }
});

describe("起一条不等它做完的命令", () => {
  it("**起完立刻回来，而且给得出句柄**", async () => {
    const kit = await bench();
    const began = Date.now();
    const said = await press(kit, "start-command", {
      executable: "sh",
      argv: ["-c", "sleep 5; echo late"],
    });
    // 五秒的命令，起完这里就回来了。
    expect(Date.now() - began).toBeLessThan(3000);
    expect(said).toContain("in the background");
    const handle = said.split(" ")[1] ?? "";
    expect(handle.length).toBeGreaterThan(0);
    await press(kit, "command-stop", { handle });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**读得到输出，而且游标续得上**", async () => {
    const kit = await bench();
    const said = await press(kit, "start-command", {
      executable: "node",
      argv: ["-e", `
        require('fs').writeSync(2, Buffer.from([255]));
        console.log('first-record');
        const tick = setInterval(() => {
          if (!require('fs').existsSync('continue.txt')) return;
          clearInterval(tick);
          console.log('next-record');
          console.error('new-error');
        }, 10);
      `],
    });
    const handle = said.split(" ")[1] ?? "";
    let first = "";
    await vi.waitFor(async () => {
      first = await press(kit, "command-output", { handle });
      expect(first).toContain("first-record");
      expect(first).toContain("stderrCursor 1");
    }, { timeout: 5000 });
    writeFileSync(join(project, "continue.txt"), "");
    expect(first).toContain("first-record");
    expect(first).toContain("stderrCursor 1");
    expect(first).toContain("\uFFFD");
    const cursor = Number(/cursor (\d+)/.exec(first)?.[1] ?? "0");
    let second = "";
    await vi.waitFor(async () => {
      second = await press(kit, "command-output", { handle, cursor, stderrCursor: 1 });
      expect(second).toContain("done true");
    }, { timeout: 5000 });
    // 续取只给新的那一段——**再给一遍旧的，模型会以为它又打印了一次**。
    expect(second).toContain("next-record");
    expect(second).toContain("new-error");
    expect(second).toContain("stderrCursor 11 droppedBytes 0 stderrDroppedBytes 0 done true");
    expect(second).not.toContain("first-record");
    expect(second).not.toContain("\uFFFD");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**结束了就说结束了，还说得出退出码**", async () => {
    const kit = await bench();
    const said = await press(kit, "start-command", { executable: "sh", argv: ["-c", "exit 3"] });
    const handle = said.split(" ")[1] ?? "";
    await vi.waitFor(async () => {
      expect(await press(kit, "command-output", { handle })).toContain("finished with exit 3");
    }, { timeout: 5000 });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**输出因为总量放掉了就照实说**，不说成「没有这条命令」", async () => {
    // 窗口 4 KiB：已结束的合起来最多 32 KiB，十二条各 8 KiB 的，最早那一条一定被放掉。
    const kit = await bench({ processOutputWindowBytes: 4096 });
    const handles: string[] = [];
    for (let n = 0; n < 12; n += 1) {
      const said = await press(kit, "start-command", { executable: "node", argv: ["-e", "process.stdout.write('z'.repeat(8192))"] });
      const handle = said.split(" ")[1] ?? "";
      await vi.waitFor(async () => {
        expect(await press(kit, "command-output", { handle })).toContain("finished with exit 0");
      }, { timeout: 5000 });
      handles.push(handle);
    }
    const first = await press(kit, "command-output", { handle: handles[0] as string }).then(
      (text) => text,
      (error: unknown) => (error as { safeMessage?: string }).safeMessage ?? String(error),
    );
    expect(first).toContain("finished and its output was released");
    await kit.runtime.shutdown();
  }, 60_000);

  it("**掐得掉**", async () => {
    const kit = await bench();
    const said = await press(kit, "start-command", {
      executable: "sh",
      argv: ["-c", "sleep 30"],
    });
    const handle = said.split(" ")[1] ?? "";
    expect(await press(kit, "command-stop", { handle })).toContain("stopped");
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("run-command 真实退出回执", () => {
  it("信号终止时保留启动器实际交回的退出状态", async () => {
    const kit = await bench();
    const said = await press(kit, "run-command", { executable: "sh", argv: ["-c", "kill -KILL $$"] });
    const numeric = process.platform === "linux" && kit.runtime.capabilities.sandbox === "present";
    expect(said).toBe(numeric ? "exit 137" : "exit none (a signal ended it)");
    await kit.runtime.shutdown();
  }, 30_000);

  it("正常退出 137 时保留数字，不推断信号", async () => {
    const kit = await bench();
    expect(await press(kit, "run-command", { executable: "sh", argv: ["-c", "exit 137"] })).toBe("exit 137");
    await kit.runtime.shutdown();
  }, 30_000);

  it("**起不来（PATH 上没有它）：这一步失败，`COMMAND_FAILED`**，不交一张没有退出码的回执", async () => {
    const kit = await bench();
    await expect(
      press(kit, "run-command", { executable: "prologue-no-such-command", argv: [] }),
    ).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    await kit.runtime.shutdown();
  }, 30_000);
});

describe("同一个进程来回说话", () => {
  it("**`cd` 之后下一条还在那个目录**——这就是它和后台的区别", async () => {
    /*
     * 每次拉一个新进程给不了这个。而「人的直觉」正是这一条：改完目录
     * 接着干活。
     */
    const kit = await bench();
    const said = await press(kit, "start-command", {
      executable: "sh",
      argv: [],
      interactive: true,
    });
    expect(said).toContain("interactive session");
    const handle = said.split("session ")[1]?.split(";")[0] ?? "";
    await press(kit, "command-input", { handle, text: "cd /tmp\n" });
    await press(kit, "command-input", { handle, text: "pwd\n" });
    await vi.waitFor(async () => {
      expect(await press(kit, "command-output", { handle })).toContain("/tmp");
    }, { timeout: 5000 });
    await press(kit, "command-stop", { handle });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**停掉交互进程是真的把它杀了**", async () => {
    /*
     * 这一条要的不是那句「stopped」，是那个进程真的不在了。两种停法在
     * 回执上长得一模一样，而用错那一种的后果是**一个 shell 留在那儿**
     * ——还占着端口、还在写文件，而没有任何地方记着它。
     */
    const kit = await bench();
    const said = await press(kit, "start-command", {
      executable: "sh",
      argv: [],
      interactive: true,
    });
    const handle = said.split("session ")[1]?.split(";")[0] ?? "";
    try {
      const lock = join(project, "interactive.lock");
      const hold = process.platform === "linux" ? "exec 9>interactive.lock && flock -n 9 && " : "";
      await press(kit, "command-input", { handle, text: `${hold}echo pid=$$\n` });
      const pid = await vi.waitFor(async () => {
        const out = await press(kit, "command-output", { handle });
        const value = Number(/pid=(\d+)/.exec(out)?.[1] ?? "0");
        expect(value).toBeGreaterThan(0);
        return value;
      }, { timeout: 5000 });
      expect(fixtureIsAlive(pid, lock)).toBe(true);

      await press(kit, "command-stop", { handle });
      await expect(kit.host.readInteractive({ sessionId: handle })).rejects.toMatchObject({ code: "COMMAND_FAILED" });
      await vi.waitFor(() => expect(fixtureIsAlive(pid, lock)).toBe(false), { timeout: 5000 });
    } finally {
      await kit.runtime.shutdown();
    }
  }, 30_000);

  it("**往后台那条写 stdin：当场说清楚**，不是静默的空操作", async () => {
    // 静默的话模型会一直等一个永远不会来的回答。
    const kit = await bench();
    const said = await press(kit, "start-command", {
      executable: "sh",
      argv: ["-c", "sleep 5"],
    });
    const handle = said.split(" ")[1] ?? "";
    await expect(press(kit, "command-input", { handle, text: "hi\n" })).rejects.toMatchObject({
      code: "TOOL_ARGUMENTS_INVALID",
    });
    await press(kit, "command-stop", { handle });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**不是这一条 Run 发的句柄就明确失败**，不去猜是哪一种", async () => {
    /*
     * 猜错那一次的错误说的是「没有这个 id」，而真正的原因是问错了地方
     * ——两句话指向两种完全不同的修法。
     */
    const kit = await bench();
    await expect(press(kit, "command-output", { handle: "made-up" })).rejects.toMatchObject({
      code: "TOOL_ARGUMENTS_INVALID",
    });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**每一次写单独过门**：策略不放行就写不进去", async () => {
    /*
     * 一个开着的 shell 是这套里最容易变成「不过门的通用执行器」的东西：
     * 开的时候批过一次 `sh`，之后写进去什么都不再看。
     */
    const runtime: Runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] as NonNullable<
        Parameters<typeof createRuntime>[0]["rules"]
      >,
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const runner = runtime.createSystemToolRunner(grant.ref);
    // 连开都开不起来：没有放行 `mutate-external` 的规则。
    await expect(
      runner({
        registration: runtime.systemTools.find((one) => one.name === "start-command")!.registration,
        args: { executable: "sh", argv: [], interactive: true },
      }),
    ).rejects.toBeDefined();
    await runtime.shutdown();
  }, 30_000);
});
