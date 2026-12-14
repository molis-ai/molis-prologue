import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createRuntime, type PrologueError, type WorkspaceChange } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "watch-"));
  store = mkdtempSync(join(tmpdir(), "watch-store-"));
  writeFileSync(join(project, "a.ts"), "one\n");
  mkdirSync(join(project, "node_modules"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready() {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 等到收到至少一条事件，或者等腻了。 */
async function waitFor(seen: WorkspaceChange[], tries = 30): Promise<void> {
  for (let n = 0; n < tries && seen.length === 0; n += 1) {
    await settle(100);
  }
}

describe("文件监视", () => {
  it("外部改一个文件，发一条**带相对路径**的事件", async () => {
    const { runtime, rootRef } = await ready();
    const seen: WorkspaceChange[] = [];
    const watch = await runtime.workspace.watch(rootRef, (event) => seen.push(event));

    await settle(200);
    writeFileSync(join(project, "a.ts"), "two\n");
    await waitFor(seen);

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((one) => one.path === "a.ts")).toBe(true);
    // **不带绝对路径**——那会泄露本机布局。
    for (const one of seen) {
      expect(one.path.startsWith("/")).toBe(false);
      expect(one.path).not.toContain(project);
      // 也不该是**被监视目录自己**：这个平台会把根目录的变化报成一条
      // 名字等于根 basename 的事件，原样发出去就成了一条指向根外面的
      // 「相对路径」。
      expect(one.path).not.toBe(basename(project));
    }
    await watch.close();
  }, 20_000);

  it("被忽略规则排除的路径**不发**", async () => {
    // 发了的话，一次 `npm install` 会刷出几万条事件，而其中没有一条
    // 是人真正改的。
    const { runtime, rootRef } = await ready();
    const seen: WorkspaceChange[] = [];
    const watch = await runtime.workspace.watch(rootRef, (event) => seen.push(event));

    await settle(200);
    writeFileSync(join(project, "node_modules", "dep.js"), "module.exports = 1;\n");
    await settle(600);
    expect(seen.filter((one) => one.path.includes("node_modules"))).toEqual([]);

    // 而没被忽略的照常发——不然这条测试可能只是监视根本没起来。
    writeFileSync(join(project, "a.ts"), "three\n");
    await waitFor(seen);
    expect(seen.some((one) => one.path === "a.ts")).toBe(true);
    await watch.close();
  }, 20_000);

  it("根里装着 Host 自己的存储时，存储里的变动不发（M3）", async () => {
    const inside = join(project, ".prologue", "store");
    mkdirSync(inside, { recursive: true });
    const host = createNodeHost({ storageRoot: inside });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const seen: WorkspaceChange[] = [];
      const watch = await runtime.workspace.watch(grant.ref, (event) => seen.push(event));
      await settle(200);
      writeFileSync(join(inside, "probe.txt"), "host writes\n");
      // 大小写不敏感的盘上，变体路径写进的也是存储。
      if (existsSync(join(project, ".PROLOGUE"))) writeFileSync(join(project, ".Prologue", "Store", "probe2.txt"), "host writes\n");
      await settle(600);
      writeFileSync(join(project, "a.ts"), "four\n");
      await waitFor(seen);
      await settle(300);
      expect(seen.some((one) => one.path === "a.ts")).toBe(true);
      expect(seen.filter((one) => one.path.toLowerCase().includes("store"))).toEqual([]);
      await watch.close();
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("删掉一个文件发的是 `removed`", async () => {
    const { runtime, rootRef } = await ready();
    const seen: WorkspaceChange[] = [];
    const watch = await runtime.workspace.watch(rootRef, (event) => seen.push(event));

    await settle(200);
    rmSync(join(project, "a.ts"));
    await waitFor(seen);
    await settle(400);
    // 取最后一条：这个平台的监视会补发一小段监视开始之前的事件，
    // 那时文件还在。**最后一条才是现在的状态。**
    const forFile = seen.filter((one) => one.path === "a.ts");
    expect(forFile.at(-1)?.kind).toBe("removed");
    await watch.close();
  }, 20_000);

  it("洪水时合并，**并且标明合并了多少**", async () => {
    // 一条不说自己代表五十条的事件，会让上层以为只动过一次。
    const { runtime, rootRef } = await ready();
    const seen: WorkspaceChange[] = [];
    const watch = await runtime.workspace.watch(rootRef, (event) => seen.push(event));

    await settle(200);
    for (let n = 0; n < 30; n += 1) {
      writeFileSync(join(project, "a.ts"), `line ${n}\n`);
    }
    await waitFor(seen);
    await settle(400);

    // 三十次写不该变成三十条事件。
    expect(seen.length).toBeLessThan(30);
    // 合并了的那条说得出合并了几条。
    expect(seen.some((one) => one.coalesced > 0)).toBe(true);
    await watch.close();
  }, 20_000);

  it("取消之后不再发；**再取消一次不是错误**", async () => {
    const { runtime, rootRef } = await ready();
    const seen: WorkspaceChange[] = [];
    const watch = await runtime.workspace.watch(rootRef, (event) => seen.push(event));
    await settle(400);
    await watch.close();
    // 已经取消的再取消一次不是错误。
    await watch.close();

    // 关之前可能已经收到过补发的那几条，所以比的是**关之后有没有新的**。
    const atClose = seen.length;
    writeFileSync(join(project, "a.ts"), "after close\n");
    await settle(600);
    expect(seen.length).toBe(atClose);
  }, 20_000);

  it("**监视不可用时明确报，不静默退化成不发事件**", async () => {
    // 后者和「没人动过」在观感上一模一样，而那正好是最危险的误会：
    // 它正准备覆盖一份已经被别人改过的文件。
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ files: { "a.ts": "one\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    let failed: PrologueError | undefined;
    try {
      await runtime.workspace.watch(grant.ref, () => undefined);
    } catch (error) {
      failed = error as PrologueError;
    }
    expect(failed?.code).toBe("WORKSPACE_WATCH_UNAVAILABLE");
  });
});

it("shutdown drains an opening native subscription and disallows late callbacks", async () => {
  const host = createNodeHost({ storageRoot: store });
  const attach = host.watchWorkspace.bind(host);
  const opening = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  let closed = 0;
  host.watchWorkspace = async input => {
    const watch = await attach(input);
    opening.resolve();
    await resume.promise;
    return { async close() { await watch.close(); closed++; } };
  };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
  const { ref } = await runtime.workspace.authorize({ path: project });
  const seen: WorkspaceChange[] = [];
  const workspace = runtime.workspace;
  const openingWatch = workspace.watch(ref, change => seen.push(change));
  await opening.promise;
  const shutdown = runtime.shutdown();
  const result = expect(openingWatch).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  resume.resolve();
  await Promise.all([shutdown, result]);
  expect(closed).toBe(1);
  expect(seen).toEqual([]);
  await expect(workspace.watch(ref, () => {})).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
});

it("同名子项仍可观察，根名噪声不伪造子项", async () => {
  const {runtime, rootRef} = await ready();
  const name = basename(project), file = join(project,name);
  const seen: WorkspaceChange[] = [];
  const watch = await runtime.workspace.watch(rootRef, change => { if (change.path === name) seen.push(change); });
  try {
    for (const value of ["a", "b", undefined]) {
      seen.length = 0;
      if (value) writeFileSync(file, value);
      else rmSync(file);
      await waitFor(seen);
      expect(seen.at(-1)?.kind).toBe(value ? "changed" : "removed");
    }
  } finally { await watch.close(); await runtime.shutdown(); }
},15000);

it("一次观察关闭失败仍终止 Run 与其他订阅，可以重复关机完成清理", async () => {
  const host = createNodeHost({ storageRoot: store });
  const attach = host.watchWorkspace.bind(host);
  let attempts = 0;
  host.watchWorkspace = async input => {
    const watch = await attach(input);
    return { async close() { if (++attempts === 1) throw new Error("close failed"); await watch.close(); } };
  };
  const ready = Promise.withResolvers<void>();
  const server = createServer((_req, res) => { res.writeHead(200, { "Content-Type": "text/event-stream" }); res.flushHeaders(); ready.resolve(); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected a port");
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, loopback: true } });
  try {
  const grant = await runtime.workspace.authorize({ path: project });
  const session = await runtime.sessions.create();
  const run = await session.startRun({ protocol: "openai-compatible", model: "example", endpoint: "http://127.0.0.1:" + addr.port + "/v1", messages: [{role:"user",text:"wait"}] });
  await runtime.workspace.watch(grant.ref, () => {});
  await runtime.workspace.watch(grant.ref, () => {});
  await ready.promise;
  expect(run.state).toBe("running");
  await expect(runtime.shutdown()).rejects.toThrow("close failed");
  expect(runtime.state).toBe("stopped");
  expect(run.state).toBe("cancelled");
  expect(attempts).toBe(2);
  await runtime.shutdown();
  expect(attempts).toBe(3);
  } finally {
    server.closeAllConnections();
    server.close();
    await runtime.shutdown().catch(() => {});
  }
});
