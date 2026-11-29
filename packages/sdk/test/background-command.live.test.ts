import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "bg-"));
  store = mkdtempSync(join(tmpdir(), "bg-store-"));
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

describe("后台命令", () => {
  it("**循环不等它**：起完立刻回来", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "sleep 5; echo late"],
    });
    const started = Date.now();
    const handle = await mutator.startBackground(plan, await runtime.readClock());
    // 五秒的命令，起完这里就回来了。
    expect(Date.now() - started).toBeLessThan(3000);
    expect(handle.commandId).toBeDefined();
    await mutator.cancelCommand(handle.commandId);
  }, 20_000);

  it("按句柄取输出，游标能续取", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "echo one; while [ ! -f continue-output ]; do sleep 0.01; done; echo two"],
    });
    const handle = await mutator.startBackground(plan, await runtime.readClock());

    try {
      let first = await mutator.backgroundOutput(handle.commandId);
      const deadline = Date.now() + 5000;
      while (!first.stdout.includes("one") && Date.now() < deadline) {
        await settle(20);
        first = await mutator.backgroundOutput(handle.commandId);
      }
      expect(first.stdout).toContain("one");
      expect(first.stdout).not.toContain("two");
      // 先取得第一段游标，再释放真实子进程；机器负载不能让第二段抢跑。
      writeFileSync(join(project, "continue-output"), "continue\n");
      await mutator.waitBackground(handle.commandId);
      const second = await mutator.backgroundOutput(handle.commandId, first.cursor);
      expect(second.stdout).toContain("two");
      expect(second.stdout).not.toContain("one");
      expect(second.done).toBe(true);
    } finally {
      await mutator.cancelCommand(handle.commandId);
      await runtime.shutdown();
    }
  }, 20_000);

  it("能显式等它结束，**已经结束的立刻返回**", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo hi"] });
    const handle = await mutator.startBackground(plan, await runtime.readClock());

    const receipt = await mutator.waitBackground(handle.commandId);
    expect(receipt.exitCode).toBe(0);
    expect(receipt.stdout).toContain("hi");

    const again = Date.now();
    await mutator.waitBackground(handle.commandId);
    expect(Date.now() - again).toBeLessThan(2000);
  }, 20_000);

  it("**放后台不降低门槛**：策略不放行就起不来", async () => {
    // 后台和前台过同一道门。绕过去的话，「放后台」就成了一条绕开
    // 审批的路。
    const { runtime, mutator } = await ready(false);
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo nope"] });
    const now = await runtime.readClock();
    expect((await failure(() => mutator.startBackground(plan, now))).code).toBe(
      "EFFECT_NOT_AUTHORIZED",
    );
  }, 20_000);

  it("起不来就是起不来，**句柄不发**", async () => {
    // 发一个指向不存在进程的句柄，调用方会一直等一个永远不来的结束。
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "definitely-not-a-real-binary", argv: [] });
    const now = await runtime.readClock();
    await failure(() => mutator.startBackground(plan, now));
  }, 20_000);

  it("取消掐整棵进程树", async () => {
    const { runtime, mutator } = await ready();
    const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] });
    const handle = await mutator.startBackground(plan, await runtime.readClock());
    await settle(200);
    expect(await mutator.cancelCommand(handle.commandId)).toBe(true);

    const started = Date.now();
    await mutator.waitBackground(handle.commandId);
    // 真的被掐了：等的不是三十秒。
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 25_000);

  it("**Run 结束时还活着的一起收掉**", async () => {
    // 不收的话，一次跑完的会话会留下一堆还在占端口的进程，而没有
    // 任何地方记着它们。
    const { runtime, mutator } = await ready();
    const one = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] }),
      await runtime.readClock(),
    );
    await settle(200);
    const killed = await mutator.reapBackground();
    expect(killed).toContain(one.commandId);
    // 收过一次就没了——再收是空的，不是又杀一遍。
    expect(await mutator.reapBackground()).toEqual([]);
  }, 25_000);

  it("已经结束的不在收场名单里", async () => {
    const { runtime, mutator } = await ready();
    const done = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo quick"] }),
      await runtime.readClock(),
    );
    await mutator.waitBackground(done.commandId);
    expect(await mutator.reapBackground()).toEqual([]);
  }, 20_000);

  it("**重启之后不自动复活**", async () => {
    // 进程退出后后台命令就是没了。重启后它是「未知」——句柄查不到，
    // 而不是悄悄重开一条：重开的那条跑的是旧命令、旧参数，而人以为
    // 那是这次会话起的。
    const { runtime, mutator } = await ready();
    const handle = await mutator.startBackground(
      mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30 & wait"] }),
      await runtime.readClock(),
    );
    await settle(200);
    await runtime.shutdown();

    // 换一个 Runtime，同一个落盘位置。
    const again = await ready();
    expect((await failure(() => again.mutator.backgroundOutput(handle.commandId))).code).toBe(
      "COMMAND_FAILED",
    );
    // 也没有谁替它重开一条。
    expect(await again.mutator.reapBackground()).toEqual([]);
  }, 25_000);

  it("没见过的句柄取输出直接拒", async () => {
    const { mutator } = await ready();
    expect((await failure(() => mutator.backgroundOutput("bg-never"))).code).toBe("COMMAND_FAILED");
  });
});
