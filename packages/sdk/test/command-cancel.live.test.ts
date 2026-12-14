import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime, type WorkspaceCommandProgress } from "../src/index.js";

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

describe("foreground progress", () => {
  it("observes process start, split UTF-8, both streams and a bounded scrubbed tail without altering the receipt", async () => {
    const { runtime, rootRef } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const events: WorkspaceCommandProgress[] = [];
      const script = [
        'const b = Buffer.from("报告📘\\n");',
        'process.stdout.write(b.subarray(0,2));',
        'setTimeout(()=>{process.stdout.write(b.subarray(2));}, 230);',
        'setTimeout(()=>{process.stderr.write("Bearer placeholder-value\\n");process.stdout.write("/private/tmp/hidden/file.txt\\n");}, 525);',
      ].join("");
      const plan = mutator.prepareCommand({ executable: "node", argv: ["-e", script] });
      const receipt = await mutator.runCommand(plan, await runtime.readClock(), undefined, progress => {
        events.push(progress);
        if (progress.bytes === 0) throw new Error("closed display");
      });
      expect(receipt.exitCode).toBe(0);
      expect(receipt.stdout).toContain("报告📘");
      expect(receipt.stderr).toContain("placeholder-value");
      expect(events.slice(0, 3).map(e => e.phase)).toEqual(["authorized", "dispatched", "running"]);
      expect(events.at(-1)).toMatchObject({ phase: "finished", bytes: Buffer.byteLength(receipt.stdout + receipt.stderr) });
      expect(events.flatMap(e => e.tail ?? [])).toContain("报告📘");
      expect(events.every(e => !e.tail || e.tail.length <= 3)).toBe(true);
      expect(JSON.stringify(events)).not.toMatch(/placeholder-value|hidden|\\uFFFD|�/);
      expect(events.every(e => e.commandId === plan.commandId)).toBe(true);
    } finally { await runtime.shutdown(); }
  }, 30_000);
  it("cancels a silent running child without waiting for its first line", async () => {
    const { runtime, rootRef } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "sleep 30"] });
      const events: WorkspaceCommandProgress[] = [];
      const receipt = await mutator.runCommand(plan, await runtime.readClock(), undefined, event => {
        events.push(event);
        if (event.phase === "running") void mutator.cancelCommand(event.commandId);
      });
      expect(receipt.cancelled).toBe(true);
      expect(events.map(e => e.phase)).toEqual(["authorized", "dispatched", "running", "finished"]);
      expect(events.flatMap(e => e.tail ?? [])).toEqual([]);
    } finally { await runtime.shutdown(); }
  }, 20_000);
});

it.each([0, 16_384])("hides a multiline private block after %i bytes without muting the other stream", async prefix => {
  const { runtime, rootRef } = await ready();
  try {
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const script = [
      `process.stdout.write("x".repeat(${prefix})+"-----BE");`,
      'setTimeout(()=>process.stdout.write("GIN PRIVATE KEY-----\\n"+"test\\n".repeat(15)+"sample-hidden-marker\\n"), 30);',
      'setTimeout(()=>process.stderr.write("on-stderr\\n"), 70);',
      'setTimeout(()=>process.stdout.write("another-hidden-marker\\n-----END PRIVATE KEY-----\\nafter\\n"), 530);',
    ].join("");
    const events: WorkspaceCommandProgress[] = [];
    const plan = mutator.prepareCommand({ executable: "node", argv: ["-e", script] });
    const receipt = await mutator.runCommand(plan, await runtime.readClock(), undefined, p => events.push(p));
    expect(receipt.exitCode).toBe(0);
    expect(receipt.stdout).toContain("sample-hidden-marker");
    const shown = events.flatMap(e => e.tail ?? []);
    expect(shown).toContain("on-stderr");
    expect(shown).toContain("after");
    expect(shown.join(" ")).not.toMatch(/hidden-marker|PRIVATE KEY/);
  } finally { await runtime.shutdown(); }
}, 20000);

it("coalesces a burst from an injected Host and ignores late reports", async () => {
  const host = createNodeHost({ storageRoot: store });
  let late!: () => void;
  const runtime = await createRuntime({ app: APP, host: { ...host, async runCommand(request, progress) {
    progress?.({ bytes: 0, tail: [] });
    for (let bytes = 1; bytes <= 500; bytes++) progress?.({ bytes, tail: [String(bytes)] });
    late = () => progress?.({ bytes: 999, tail: ["late"] });
    return host.runCommand(request);
  } }, preset: "local-agent", posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", kinds: ["exec"] }] });
  try {
    const rootRef = (await runtime.workspace.authorize({ path: project })).ref;
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "echo", argv: ["done"] });
    const events: WorkspaceCommandProgress[] = [];
    const receipt = await mutator.runCommand(plan, await runtime.readClock(), undefined, p => events.push(p));
    expect(receipt.exitCode).toBe(0);
    late();
    expect(events.filter(e => e.phase === "running").map(e => e.bytes)).toEqual([0, 1, 500]);
    expect(events.at(-1)).toMatchObject({ phase: "finished", bytes: 500 });
  } finally { await runtime.shutdown(); }
}, 15000);
