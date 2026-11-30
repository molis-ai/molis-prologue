import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cmd-"));
  store = mkdtempSync(join(tmpdir(), "cmd-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

describe("取消与进程树杀掉", () => {
  it("超时把**整棵子进程树**杀掉", async () => {
    // `sh -c 'sleep 30 & wait'` 起一个孙子进程。只杀直接子进程的话，
    // 那个 `sleep` 还在跑——「已经停了」就成了一句假话。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "sleep 30 & wait"],
      timeoutMs: 300,
    });
    const started = Date.now();
    const receipt = await mutator.runCommand(plan, await runtime.readClock());
    expect(receipt.timedOut).toBe(true);
    expect(receipt.cancelled).toBe(false);
    // 真的被掐了：等的是超时那点时间，不是三十秒。
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 20_000);

  it("跑到一半能取消，回执标着超时/被掐", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({
      executable: "sh",
      argv: ["-c", "sleep 30 & wait"],
      timeoutMs: 60_000,
    });
    const running = mutator.runCommand(plan, await runtime.readClock());
    // 给它一点时间真的起来。
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await mutator.cancelCommand(plan.commandId)).toBe(true);

    const started = Date.now();
    const receipt = await running;
    // 掐完就回来了，不是等六十秒。
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(receipt.cancelled).toBe(true);
    expect(receipt.timedOut).toBe(false);
    expect(receipt.exitCode).toBeUndefined();
  }, 20_000);

  it("已经跑完的**掐不动，但那不是失败**", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "echo", argv: ["done"], timeoutMs: 5_000 });
    await mutator.runCommand(plan, await runtime.readClock());
    expect(await mutator.cancelCommand(plan.commandId)).toBe(false);
  }, 15_000);

  it("没见过的 id 也是「没有可掐的」", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    expect(await mutator.cancelCommand("cmd-never")).toBe(false);
  });

  it("每一笔各有各的取消凭据，但**指纹不受它影响**", async () => {
    // 指纹回答的是「这是不是同一笔」；两次同样的命令就该是同一笔，
    // 而它们各有各的取消凭据。混进去的话幂等和批准永远对不上。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const one = mutator.prepareCommand({ executable: "echo", argv: ["x"] });
    const two = mutator.prepareCommand({ executable: "echo", argv: ["x"] });
    expect(one.commandId).not.toBe(two.commandId);
    expect(one.fingerprint).toBe(two.fingerprint);
  });
});
