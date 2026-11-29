import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type Runtime, type MemoryMutationOptions, type MemoryPackage } from "../src/index.js";
import { importMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const APP = { appId: "prologue.memory-mutation", appVersion: "0.1.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const roots: string[] = [];
const runtimes: Runtime[] = [];
const condition = (expectedVersion: number, operationId: string): MemoryMutationOptions => ({ expectedVersion, operationId });
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(root = mkdtempSync(join(tmpdir(), "prologue-memory-mutation-"))) {
  if (!roots.includes(root)) roots.push(root);
  const host = withoutObservations(createNodeHost({ storageRoot: root }));
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]);
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority });
  runtimes.push(runtime);
  return { root, host, runtime };
}
async function persisted(runtime: Runtime) {
  const records = (await runtime.store.list({ kind: "memories" })).records;
  return Promise.all(records.map(async (record) => ({ record, value: JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: record.id }))) })));
}

describe("记忆条件修改与最后操作恢复", () => {
  it("两个真实 Host 观察同一版本；一个已准备提交时另一个先提交，陈旧正文不能覆盖", async () => {
    const first = await ready();
    const original = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const second = await ready(first.root);
    await second.runtime.memory.hydrate([OWNER]);
    let release!: () => void, reached!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const prepared = new Promise<void>((resolve) => { reached = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { reached(); await hold; }
      return commit(request);
    };
    const stale = first.runtime.memory.update(original.ref, { text: "stale" }, condition(1, "first"));
    const rejected = expect(stale).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    try {
      await prepared;
      const winner = await second.runtime.memory.update(original.ref, { text: "winner" }, condition(1, "second"));
      expect(winner.version).toBe(2);
    } finally { release(); }
    await rejected;
    const reopened = await ready(first.root);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect((await reopened.runtime.memory.get(original.ref))).toMatchObject({ text: "winner", version: 2 });
  });

  it("正文、meta、暂停、恢复和删除分别推进版本；删除不保留正文、证据或旧操作副本", async () => {
    const { runtime } = await ready();
    const original = await runtime.memory.write({ ...OWNER, idempotencyKey: "opaque-key", text: "private original", origin: "private origin",
      meta: { evidence: [{ kind: "user", text: "private evidence" }] } });
    const changed = await runtime.memory.update(original.ref, { text: "private replacement", meta: { ...original.meta, source: "manual" } }, condition(1, "edit"));
    const meta = await runtime.memory.setMeta(original.ref, { ...original.meta, source: "accepted", approvedBy: { by: "person" } }, condition(2, "meta"));
    const paused = await runtime.memory.pause(original.ref, "user paused", condition(3, "pause"));
    const resumed = await runtime.memory.resume(original.ref, condition(4, "resume"));
    const removed = await runtime.memory.remove(original.ref, condition(5, "remove"));
    expect([changed.version, meta.version, paused.version, resumed.version, removed.version]).toEqual([2, 3, 4, 5, 6]);
    expect((await runtime.memory.get(original.ref))).toBeUndefined();
    expect((await runtime.memory.recall({ receiptId: "memory-mutation-recall-1", scopes: [OWNER] })).hits).toEqual([]);
    const rows = await persisted(runtime);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.value).toMatchObject({ text: "", origin: "", meta: {}, tags: [], tombstoned: true, version: 6,
      lastOperation: { id: "remove", input: '{"kind":"remove"}' } });
    expect(JSON.stringify(rows[0]!.value)).not.toContain("private");
    expect(rows[0]!.value.creationInput).toBeUndefined();
    expect((await runtime.memory.remove(original.ref, condition(5, "remove"))).version).toBe(6);
    await runtime.memory.purge(original.ref, condition(6, "purge"));
    const record = (await runtime.store.list({ kind: "memories" })).records[0]!;
    expect(record.tombstoned).toBe(true);
    await expect(runtime.store.readSecure({ kind: "memories", id: record.id })).rejects.toBeDefined();
    await expect(runtime.memory.write({ ...OWNER, idempotencyKey: "opaque-key", text: "private original", origin: "private origin" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("回执丢失后重开沿最后操作确认；改正文或批准来源拒绝，后续修改后旧重试冲突", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "before", origin: "conversation" });
    const commit = first.host.storage.commit.bind(first.host.storage);
    let loseReceipt = true;
    first.host.storage.commit = async (request) => {
      const result = await commit(request);
      if (loseReceipt && request.kind.endsWith("~memories")) { loseReceipt = false; throw new Error("receipt lost"); }
      return result;
    };
    const change = { text: "after", origin: "user correction", meta: { ...entry.meta, source: "manual", approvedBy: { by: "person" as const } } };
    expect((await first.runtime.memory.update(entry.ref, change, condition(1, "edit"))).version).toBe(2);
    const reopened = await ready(first.root);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect((await reopened.runtime.memory.update(entry.ref, change, condition(1, "edit"))).version).toBe(2);
    await expect(reopened.runtime.memory.update(entry.ref, { ...change, text: "different" }, condition(1, "edit")))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(reopened.runtime.memory.update(entry.ref, { ...change, meta: { source: "auto", approvedBy: { by: "policy", policy: "p", version: 1 } } }, condition(1, "edit")))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await reopened.runtime.memory.pause(entry.ref, "later action", condition(2, "pause"));
    await expect(reopened.runtime.memory.update(entry.ref, change, condition(1, "edit"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await persisted(reopened.runtime))[0]!.value.version).toBe(3);
  });

  it("取消发生在提交前时零目标写；发生在真实提交后仍返回已提交事实", async () => {
    const { host, runtime } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "before", origin: "conversation" });
    const before = new AbortController();
    const readClock = host.readClock.bind(host);
    host.readClock = async () => { before.abort(); return readClock(); };
    await expect(runtime.memory.update(entry.ref, { text: "cancelled" }, { ...condition(1, "before"), signal: before.signal }))
      .rejects.toMatchObject({ code: "CANCELLED" });
    expect((await persisted(runtime))[0]!.record.version).toBe(1);
    host.readClock = readClock;
    const after = new AbortController();
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { const result = await commit(request); if (request.kind.endsWith("~memories")) after.abort(); return result; };
    expect(await runtime.memory.update(entry.ref, { text: "committed" }, { ...condition(1, "after"), signal: after.signal }))
      .toMatchObject({ text: "committed", version: 2 });
    expect((await persisted(runtime))[0]!.value.text).toBe("committed");
  });

  it("Registry 异步准备期间取消，在最终 Host commit 派发前阻止目标写", async () => {
    const { host, runtime } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "before", origin: "conversation" });
    const controller = new AbortController();
    const readClock = host.readClock.bind(host), get = host.storage.get.bind(host.storage);
    let prepared = false;
    host.readClock = async () => { prepared = true; return readClock(); };
    host.storage.get = async (request) => {
      if (prepared && request.kind.endsWith("~memories")) { prepared = false; controller.abort(); }
      return get(request);
    };
    await expect(runtime.memory.update(entry.ref, { text: "must not commit" }, { ...condition(1, "preparation"), signal: controller.signal }))
      .rejects.toMatchObject({ code: "CANCELLED" });
    expect((await persisted(runtime))[0]).toMatchObject({ record: { version: 1 }, value: { text: "before", version: 1 } });
  });

  it("异步提交前固定调用输入，不让调用方后来改正文或批准来源", async () => {
    const { runtime } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "before", origin: "conversation" });
    const change = { text: "intended", meta: { ...entry.meta, source: "manual" } };
    const options = { expectedVersion: 1, operationId: "fixed" };
    const saving = runtime.memory.update(entry.ref, change, options);
    change.text = "late replacement"; change.meta.source = "auto"; options.operationId = "late operation";
    expect(await saving).toMatchObject({ text: "intended", meta: { source: "manual" }, version: 2 });
    expect((await persisted(runtime))[0]!.value.lastOperation.id).toBe("fixed");
    await expect(runtime.memory.update(entry.ref, { text: "no condition" }, undefined as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("较新 shape 的 hydrate、修改、幂等创建与 purge 均拒绝，原行未被降版", async () => {
    const first = await ready();
    const request = { ...OWNER, idempotencyKey: "future", text: "future data", origin: "conversation" };
    const entry = await first.runtime.memory.write(request);
    const { record, value } = (await persisted(first.runtime))[0]!;
    await first.runtime.store.commit({ kind: "memories", id: record!.id, expectedVersion: record!.version,
      metadata: { ...record!.metadata, shape: 99 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    const fresh = await ready(first.root);
    await expect(fresh.runtime.memory.hydrate([OWNER])).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    await expect(fresh.runtime.memory.list(OWNER)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    await expect(first.runtime.memory.update(entry.ref, { text: "old writer" }, condition(1, "edit"))).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    await expect(first.runtime.memory.write(request)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    await expect(first.runtime.memory.purge(entry.ref, condition(1, "purge"))).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    expect((await first.runtime.store.get({ kind: "memories", id: record!.id }))?.version).toBe(2);
  });

  it("读取正文期间另一 Host 更新，不能混用旧索引和新正文装入缓存", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "before", origin: "conversation" });
    const reader = await ready(first.root);
    const readSecure = reader.host.storage.readSecure.bind(reader.host.storage);
    let change = true;
    reader.host.storage.readSecure = async (request) => {
      if (change && request.kind.endsWith("~memories")) {
        change = false;
        await first.runtime.memory.update(entry.ref, { text: "after" }, condition(1, "other"));
      }
      return readSecure(request);
    };
    await expect(reader.runtime.memory.hydrate([OWNER])).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await reader.runtime.memory.list(OWNER))[0]).toMatchObject({ text: "after", version: 2 });
    await reader.runtime.memory.hydrate([OWNER]);
    expect((await reader.runtime.memory.get(entry.ref))).toMatchObject({ text: "after", version: 2 });
  });

  it("导入按作业和条目幂等；取消保留已提交项，重开只补剩余项且不覆盖", async () => {
    const first = await ready();
    const pack: MemoryPackage = { version: 2, scopes: ["user"], ownerMapping: {}, redactions: [], entries: [
      { ...OWNER, text: "first", origin: "import", tags: [] },
      { ...OWNER, text: "second", origin: "import", tags: [] },
    ] };
    const controller = new AbortController();
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      const result = await commit(request);
      if (request.kind.endsWith("~memories")) controller.abort();
      return result;
    };
    expect(await importMemories({ store: first.runtime.memory, pack, operationId: "job", signal: controller.signal }))
      .toEqual({ written: 1, skipped: 0, unreadable: [], cancelled: true, stoppedAt: 1 });
    const reopened = await ready(first.root);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await importMemories({ store: reopened.runtime.memory, pack, operationId: "job" }))
      .toEqual({ written: 1, skipped: 1, unreadable: [], cancelled: false, stoppedAt: 2 });
    expect((await importMemories({ store: reopened.runtime.memory, pack, operationId: "job" })).written).toBe(0);
    const changed = { ...pack, entries: [{ ...pack.entries[0]!, text: "replacement" }, pack.entries[1]!] };
    await expect(importMemories({ store: reopened.runtime.memory, pack: changed, operationId: "job" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await reopened.runtime.memory.list(OWNER)).map((entry) => entry.text).sort()).toEqual(["first", "second"]);
  });

  // 子进程必须消费当前 build；不能以测试进程内的同步队列冒充跨进程证据。
  it("跨进程：两个公开 Runtime 都观察 v1，后提交的陈旧编辑明确冲突", async () => {
    const first = await ready();
    const original = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const sdk = new URL("../dist/index.js", import.meta.url).href;
    const nodeSdk = new URL("../dist/node.js", import.meta.url).href;
    const script = `
      import {createRuntime} from ${JSON.stringify(sdk)};
      import {createNodeHost} from ${JSON.stringify(nodeSdk)};
      const runtime=await createRuntime({app:${JSON.stringify(APP)},host:createNodeHost({storageRoot:process.argv[1]}),
        config:${JSON.stringify(memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]).config)},
        memoryAuthority:{defaultContext:{consumer:'test-person',currentScene:'coding',purpose:'management'},authorize:async rows=>rows.every(r=>r.appId===${JSON.stringify(APP.appId)}&&r.target.scope==='user'&&r.target.owner==='alice'&&r.target.namespace===undefined&&['save','read','manage-read','delete'].includes(r.action))}});
      await runtime.memory.hydrate([${JSON.stringify(OWNER)}]);
      const entry=(await runtime.memory.list(${JSON.stringify(OWNER)}))[0];
      process.send({kind:'ready',version:entry.version});
      process.once('message',async()=>{
        try { const result=await runtime.memory.update(entry.ref,{text:process.argv[2]},{expectedVersion:entry.version,operationId:process.argv[2]});
          process.send({kind:'done',code:'committed',version:result.version});
        } catch(error){process.send({kind:'done',code:error.code??String(error)});}
        await runtime.shutdown();process.disconnect();
      });`;
    const children: ReturnType<typeof spawn>[] = [];
    const worker = (name: string) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", script, first.root, name], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
      children.push(child);
      let onReady!: (version: number) => void, onDone!: (result: { code: string; version?: number }) => void;
      let failReady!: (error: Error) => void, failDone!: (error: Error) => void;
      const ready = new Promise<number>((resolve, reject) => { onReady = resolve; failReady = reject; });
      const done = new Promise<{ code: string; version?: number }>((resolve, reject) => { onDone = resolve; failDone = reject; });
      void done.catch(() => undefined);
      let errors = "";
      const timer = setTimeout(() => { const error = new Error("memory worker timed out"); failReady(error); failDone(error); child.kill("SIGKILL"); }, 10_000);
      child.stderr!.on("data", (data: Buffer) => { errors += data.toString(); });
      child.on("message", (message: { kind: string; version: number; code: string }) => {
        if (message.kind === "ready") onReady(message.version); else onDone(message);
      });
      child.once("error", (error) => { clearTimeout(timer); failReady(error); failDone(error); });
      const exited = new Promise<void>((resolve) => child.once("exit", (code) => {
        clearTimeout(timer); if (code !== 0) { const error = new Error(errors || `worker exited ${code}`); failReady(error); failDone(error); } resolve();
      }));
      return { child, ready, done, exited };
    };
    try {
      const a = worker("winner"), b = worker("stale");
      expect(await Promise.all([a.ready, b.ready])).toEqual([1, 1]);
      a.child.send("go");
      expect(await a.done).toMatchObject({ code: "committed", version: 2 });
      b.child.send("go");
      expect(await b.done).toMatchObject({ code: "STORAGE_CONFLICT" });
      await Promise.all([a.exited, b.exited]);
      const reopened = await ready(first.root);
      await reopened.runtime.memory.hydrate([OWNER]);
      expect((await reopened.runtime.memory.get(original.ref))).toMatchObject({ text: "winner", version: 2 });
    } finally {
      await Promise.all(children.map(async (child) => {
        if (child.exitCode === null && child.signalCode === null) {
          const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
          child.kill("SIGKILL"); await exited;
        }
      }));
    }
  }, 20_000);
});
