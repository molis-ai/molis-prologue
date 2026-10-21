import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const app = { appId: "prologue.harness", appVersion: "0.1.0" };
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function storageRoot() { const root = mkdtempSync(join(tmpdir(), "stale-handles-")); roots.push(root); return root; }
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

it("旧 Session 和集合在关闭后拒绝写入，重开磁盘内容不变", async () => {
  const root = storageRoot();
  const runtime = await createRuntime({ app, host: createNodeHost({ storageRoot: root }) });
  const session = await runtime.sessions.create();
  runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
  const collection = runtime.collections.open("notes");
  await session.appendEntry({ key: "before", data: "kept" });
  await runtime.shutdown();
  for (const mutate of [
    () => session.appendEntry({ key: "after", data: "forbidden" }),
    () => session.archive(), () => session.restore(),
    () => session.updateMetadata({ title: "after" }),
    () => session.setQueuedInputCarry("auto"),
    () => collection.create({ id: "after", header: { title: "forbidden" } }),
  ]) await expect(mutate()).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  const reopened = await createRuntime({ app, host: createNodeHost({ storageRoot: root }) });
  const held = await reopened.sessions.open(session.ref);
  expect(held?.state).toBe("active");
  expect((await held!.entries()).map(one => one.key)).toEqual(["before"]);
  reopened.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
  expect((await reopened.collections.open("notes").list()).rows).toEqual([]);
  await reopened.shutdown();
});

it("条目等时钟时关机：恢复等待后拒绝提交，重开没有迟到条目", async () => {
  const root = storageRoot();
  const host = createNodeHost({ storageRoot: root });
  const entered = gate(); const resume = gate();
  let pause = false;
  const runtime = await createRuntime({ app, host: { ...host, async readClock() {
    if (pause) { pause = false; entered.release(); await resume.wait; }
    return host.readClock();
  } } });
  const session = await runtime.sessions.create();
  pause = true;
  const pending = session.appendEntry({ key: "late", data: null });
  const rejected = expect(pending).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await entered.wait;
  await runtime.shutdown();
  resume.release();
  await rejected;
  const reopened = await createRuntime({ app, host: createNodeHost({ storageRoot: root }) });
  expect(await (await reopened.sessions.open(session.ref))!.entries()).toEqual([]);
  await reopened.shutdown();
});

it("归档读完旧版本后关机：恢复等待后不派出写入，磁盘仍为 active", async () => {
  const root = storageRoot();
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app, host });
  const session = await runtime.sessions.create();
  const entered = gate(); const resume = gate();
  const originalGet = host.storage.get.bind(host.storage);
  const originalCommit = host.storage.commit.bind(host.storage);
  let pause = true; let writes = 0;
  host.storage.get = async input => {
    const record = await originalGet(input);
    if (pause && input.id === session.ref.id) {
      pause = false; entered.release(); await resume.wait;
    }
    return record;
  };
  host.storage.commit = async input => { writes++; return originalCommit(input); };
  const rejected = expect(session.archive()).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await entered.wait;
  await runtime.shutdown();
  resume.release();
  await rejected;
  expect(writes).toBe(0);
  expect(session.state).toBe("active");
  const reopened = await createRuntime({ app, host: createNodeHost({ storageRoot: root }) });
  expect((await reopened.sessions.open(session.ref))?.state).toBe("active");
  await reopened.shutdown();
});
