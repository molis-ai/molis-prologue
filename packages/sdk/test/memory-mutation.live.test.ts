import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { createMemoryStore } from "./support/owners.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Runtime,
  type MemoryMutationOptions,
  type MemoryPackage,
  type MemoryAuthorizationRequest,
  type MemoryRecord,
  type MemoryInput,
  type MemoryScope,
  type MemoryMeta,
  type MemoryPolicyLimits,
} from "../src/index.js";
import { exportMemories, importMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations, storeSnapshot } from "./support/node-host.js";
import { createHash } from "node:crypto";

describe("memory-mutation", () => {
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
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const runtime = await openForInspection({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority });
    runtimes.push(runtime);
    return { root, host, runtime };
  }
  async function persisted(runtime: Runtime) {
    const records = (await hostRows(runtime).list({ kind: "memories" })).records;
    return Promise.all(records.map(async (record) => ({ record, value: JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: record.id }))) })));
  }

  describe("记忆条件修改与最后操作恢复", () => {
    it("两个真实 Host 观察同一版本；一个已准备提交时另一个先提交，陈旧正文不能覆盖", async () => {
      const first = await ready();
      const original = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
      const second = await ready(first.root);
      await second.runtime.memory.listScopes({ scopes: [OWNER] });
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
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await reopened.runtime.memory.get(original.ref))).toMatchObject({ text: "winner", version: 2 });
    });

    it("正文、meta、暂停、恢复和删除分别推进版本；删除不保留正文、证据或旧操作副本", async () => {
      const { runtime } = await ready();
      const original = await runtime.memory.write({ ...OWNER, idempotencyKey: "opaque-key", text: "private original", origin: "private origin",
        meta: { evidence: [{ kind: "user", text: "private evidence" }] } });
      const changed = await runtime.memory.update(original.ref, { text: "private replacement", meta: { ...original.meta, source: "manual" } }, condition(1, "edit"));
      const meta = await runtime.memory.setMeta(original.ref, { ...original.meta, source: "accepted", approvedBy: { by: "person" } }, condition(2, "meta"));
      const paused = await runtime.memory.disable(original.ref, "user paused", condition(3, "pause"));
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
      const record = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
      expect(record.tombstoned).toBe(true);
      await expect(hostRows(runtime).readSecure({ kind: "memories", id: record.id })).rejects.toBeDefined();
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
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await reopened.runtime.memory.update(entry.ref, change, condition(1, "edit"))).version).toBe(2);
      await expect(reopened.runtime.memory.update(entry.ref, { ...change, text: "different" }, condition(1, "edit")))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(reopened.runtime.memory.update(entry.ref, { ...change, meta: { source: "auto", approvedBy: { by: "policy", policy: "p", version: 1 } } }, condition(1, "edit")))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await reopened.runtime.memory.disable(entry.ref, "later action", condition(2, "pause"));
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

    it("较新 shape 的行在整范围读取中单独跳过；修改、幂等创建与 purge 均拒绝，原行未被降版", async () => {
      const first = await ready();
      const request = { ...OWNER, idempotencyKey: "future", text: "future data", origin: "conversation" };
      const entry = await first.runtime.memory.write(request);
      const { record, value } = (await persisted(first.runtime))[0]!;
      await hostRows(first.runtime).commit({ kind: "memories", id: record!.id, expectedVersion: record!.version,
        metadata: { ...record!.metadata, shape: 99 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
      const fresh = await ready(first.root);
      await fresh.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([]);
      await expect(first.runtime.memory.update(entry.ref, { text: "old writer" }, condition(1, "edit"))).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      await expect(first.runtime.memory.write(request)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      await expect(first.runtime.memory.purge(entry.ref, condition(1, "purge"))).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      expect((await hostRows(first.runtime).get({ kind: "memories", id: record!.id }))?.version).toBe(2);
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
      await expect(reader.runtime.memory.listScopes({ scopes: [OWNER] })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect((await reader.runtime.memory.list(OWNER))[0]).toMatchObject({ text: "after", version: 2 });
      await reader.runtime.memory.listScopes({ scopes: [OWNER] });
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
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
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
        config:${JSON.stringify(memoryFixture(APP.appId, [OWNER], ["write", "read"]).config)},
        memoryAuthority:{defaultContext:{consumer:'test-person',currentScene:'coding',purpose:'management'},authorize:async r=>({allowed:r.appId===${JSON.stringify(APP.appId)}&&r.scopes.every(s=>s.scope==='user'&&s.owner==='alice')&&['write','read'].includes(r.action)})}});
      await runtime.memory.listScopes({ scopes: [${JSON.stringify(OWNER)}] });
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
        await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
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
});

describe("memory-business-key", () => {
  const APP = { appId: "prologue.memory-key", appVersion: "0.1.0" };
  const OWNER = { scope: "project" as const, owner: "7c179f84-6b93-4f46-a05f-132833670e41" };
  const KEY = { domain: "project-toolchain", key: "package-manager" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(options: { root?: string; modes?: readonly ("append" | "reject" | "replace")[];
    authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-key-"));
    if (!roots.includes(root)) roots.push(root);
    const host = createNodeHost({ storageRoot: root });
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const policy = { ...fixture.config.memory, keyDomains: [KEY.domain, "assistant-toolchain"],
      matrix: { default: { ...fixture.config.memory.matrix.default, write: {
        keyDomains: [KEY.domain, "assistant-toolchain"], modes: options.modes ?? ["append", "reject", "replace"] as const,
      } } } };
    const requests: MemoryAuthorizationRequest[] = [];
    const runtime = await openForInspection({ app: APP, host, config: { memory: policy }, memoryAuthority: {
      defaultContext: fixture.memoryAuthority.defaultContext!,
      async authorize(request) {
        requests.push(request);
        if (request.appId !== APP.appId || !request.scopes.every((one) => one.scope === OWNER.scope && one.owner === OWNER.owner)
          || request.context.consumer !== "test-person" || request.context.purpose !== "management") return { allowed: false };
        return { allowed: options.authorize === undefined || await options.authorize(request) };
      },
    } });
    runtimes.push(runtime);
    return { root, host, runtime, requests };
  }
  function create(operationId = "create"): Extract<MemoryInput, { mode: "reject" }> {
    return { ...OWNER, mode: "reject", key: KEY, expectedVersion: 0, operationId, text: "Use pnpm", origin: "person" };
  }
  function replace(entry: MemoryRecord, operationId = "replace", text = "Use npm"): Extract<MemoryInput, { mode: "replace" }> {
    return { ...OWNER, mode: "replace", ref: entry.ref, key: entry.key!, expectedVersion: entry.version, operationId,
      text, origin: "person correction", tags: [...entry.tags], meta: entry.meta };
  }
  function barrier() {
    let release!: () => void, arrive!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const reached = new Promise<void>((resolve) => { arrive = resolve; });
    return { release, arrive, waiting, reached };
  }

  // MEM-03/04: public Runtime, real Node disk and explicit interleavings; no model or real Home.
  describe("business-key conditional writes", () => {
    it("keeps one canonical ref for a UUID owner, reopens without hydration and fences old retries", async () => {
      const first = await ready();
      const one = await first.runtime.memory.write(create());
      expect(one.key).toEqual(KEY);
      const rows = (await hostRows(first.runtime).list({ kind: "memories" })).records;
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id.length).toBeLessThanOrEqual(128);
      expect(await first.runtime.memory.write(create())).toEqual(one);
      await expect(first.runtime.memory.write(create("another"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      const reopened = await ready({ root: first.root });
      expect(await reopened.runtime.memory.write(create())).toEqual(one);
      const command = replace(one);
      const two = await reopened.runtime.memory.write(command);
      expect(two).toMatchObject({ ref: one.ref, version: 2, text: "Use npm", createdAtMs: one.createdAtMs,
        supersedes: { ref: one.ref, version: 1 } });
      expect(await reopened.runtime.memory.write(command)).toEqual(two);
      await expect(reopened.runtime.memory.write({ ...command, meta: { ...command.meta, source: "changed" } }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await reopened.runtime.memory.update(one.ref, { text: "Use bun" }, { expectedVersion: 2, operationId: "later-human-edit" });
      await expect(reopened.runtime.memory.write(command)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect((await first.runtime.memory.list(OWNER)).map((entry) => [entry.ref, entry.version, entry.text])).toEqual([[one.ref, 3, "Use bun"]]);
    });

    it("does not conflate delimiters, namespaces, case, Unicode or declared domains", async () => {
      const { runtime } = await ready();
      const inputs: MemoryInput[] = [create(), { ...create("empty-namespace"), meta: { namespace: "" } },
        { ...create("namespace"), meta: { namespace: "plugin" } }, { ...create("domain"), key: { ...KEY, domain: "assistant-toolchain" } },
        { ...create("case"), key: { ...KEY, key: "Package-Manager" } }, { ...create("unicode-one"), key: { ...KEY, key: "é" } },
        { ...create("unicode-two"), key: { ...KEY, key: "e\u0301" } }, { ...create("delimiter-one"), key: { ...KEY, key: "a.b_c" } },
        { ...create("delimiter-two"), key: { ...KEY, key: "a_b.c" } }];
      const entries = await Promise.all(inputs.map((input) => runtime.memory.write(input)));
      expect(new Set(entries.map((entry) => entry.ref.id)).size).toBe(inputs.length);
      await expect(runtime.memory.write({ ...replace(entries[0]!), key: { ...KEY, key: "other" } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(runtime.memory.write({ ...replace(entries[0]!), meta: { ...entries[0]!.meta, namespace: "plugin" } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(runtime.memory.write({ ...create(), idempotencyKey: "second-identity" } as unknown as MemoryInput)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(runtime.memory.write({ ...create(), mode: "append" } as unknown as MemoryInput)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("rejects complete identity mismatches even when the addressing digest collides", async () => {
      const first = await ready();
      const digest = vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(32).buffer);
      try {
        const one = await first.runtime.memory.write(create());
        const requests: MemoryInput[] = [
          { ...create("namespace-collision"), meta: { namespace: "plugin" } },
          { ...replace(one), meta: { ...one.meta, namespace: "plugin" } },
          { ...create("key-collision"), key: { ...KEY, key: "different" } },
          { ...replace(one), key: { ...KEY, domain: "assistant-toolchain" } },
        ];
        for (const runtime of [first.runtime, (await ready({ root: first.root })).runtime]) {
          for (const request of requests) await expect(runtime.memory.write(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
          expect((await runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual([["Use pnpm", 1]]);
        }
      } finally { digest.mockRestore(); }
    });

    it("enforces replacement permission through update, setMeta and candidate settlement before reservation", async () => {
      const first = await ready();
      const one = await first.runtime.memory.write(create());
      const restricted = await ready({ root: first.root, modes: ["append", "reject"] });
      await restricted.runtime.memory.listScopes({ scopes: [OWNER] });
      const candidate = await restricted.runtime.memoryCandidates.propose({ ...OWNER, text: "Use yarn", origin: "person" }, { expectedVersion: 0, operationId: "propose-122" });
      const commit = restricted.host.storage.commit.bind(restricted.host.storage); let writes = 0;
      restricted.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(restricted.runtime.memory.write(replace(one))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(restricted.runtime.memory.update(one.ref, { text: "Bypass" }, { expectedVersion: 1, operationId: "update" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(restricted.runtime.memory.setMeta(one.ref, { ...one.meta, source: "changed" }, { expectedVersion: 1, operationId: "meta" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(restricted.runtime.memoryCandidates.merge(candidate, { ref: one.ref, expectedVersion: 1, change: { text: candidate.text } },
        { by: "person" }, { expectedVersion: 1, operationId: "settle" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect((await restricted.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard" })).tombstoned).toBe(true);
      expect((await restricted.runtime.memory.get(one.ref))?.text).toBe("Use pnpm");
    });

    it.each(["update", "setMeta", "merge"] as const)("rejects a noncanonical ref before %s can commit or reserve", async (action) => {
      const first = await ready(), one = await first.runtime.memory.write(create());
      const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use yarn", origin: "person" }, { expectedVersion: 0, operationId: "propose-137" });
      const commit = first.host.storage.commit.bind(first.host.storage); let writes = 0;
      first.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      for (const [ref, code] of [
        [{ ...one.ref, revision: 2 }, "MEMORY_NOT_ACCEPTED"],
        [{ ...one.ref, kind: "session" } as unknown as typeof one.ref, "RUNTIME_OPTIONS_INVALID"],
      ] as const) {
        const options = { expectedVersion: 1, operationId: `invalid-${action}` };
        const pending = action === "update" ? first.runtime.memory.update(ref, { text: "Use yarn" }, options)
          : action === "setMeta" ? first.runtime.memory.setMeta(ref, { ...one.meta, source: "changed" }, options)
          : first.runtime.memoryCandidates.merge(candidate, { ref, expectedVersion: 1, change: { text: candidate.text } }, { by: "person" }, options);
        await expect(pending).rejects.toMatchObject({ code });
      }
      expect(writes).toBe(0);
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.get(one.ref)).toEqual(one);
      expect((await first.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard-after-invalid-ref" })).tombstoned).toBe(true);
      const two = await first.runtime.memory.update(one.ref, { text: "Use npm" }, { expectedVersion: 1, operationId: "valid-ref" });
      expect(two.supersedes).toEqual({ ref: one.ref, version: 1 });
      expect(await reopened.runtime.memory.get(one.ref)).toEqual(two);
    });

    it("fixes the caller ref before an asynchronous update enters the owner queue", async () => {
      const { runtime } = await ready(), one = await runtime.memory.write(create());
      const other = await runtime.memory.write({ ...create("other"), key: { ...KEY, key: "test-runner" }, text: "Use vitest" });
      const ref = { ...one.ref };
      const pending = runtime.memory.update(ref, { text: "Use npm" }, { expectedVersion: 1, operationId: "fixed-ref" });
      ref.id = other.ref.id;
      ref.revision = 2;
      const two = await pending;
      expect(two).toMatchObject({ ref: one.ref, text: "Use npm", version: 2, supersedes: { ref: one.ref, version: 1 } });
      expect(await runtime.memory.get(one.ref)).toEqual(two);
      expect(await runtime.memory.get(other.ref)).toEqual(other);
    });

    it("allows only one overlapping replacement of the same version across real Hosts", async () => {
      const first = await ready(), one = await first.runtime.memory.write(create());
      const second = await ready({ root: first.root });
      const gate = barrier(), commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = async (request) => {
        if (request.kind.endsWith("~memories")) { gate.arrive(); await gate.waiting; }
        return commit(request);
      };
      const pending = first.runtime.memory.write(replace(one, "loser", "stale"));
      const rejected = expect(pending).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      try {
        await gate.reached;
        expect((await second.runtime.memory.write(replace(one, "winner", "winner"))).version).toBe(2);
      } finally { gate.release(); }
      await rejected;
      expect((await first.runtime.memory.list(OWNER)).map((entry) => [entry.ref.id, entry.text, entry.version])).toEqual([[one.ref.id, "winner", 2]]);
    });

    it("reconciles overlapping identical creates, while a different command cannot claim the key", async () => {
      const first = await ready(), second = await ready({ root: first.root });
      const gate = barrier(), commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = async (request) => {
        if (request.kind.endsWith("~memories")) { gate.arrive(); await gate.waiting; }
        return commit(request);
      };
      const pending = first.runtime.memory.write(create());
      try {
        await gate.reached;
        const winner = await second.runtime.memory.write(create());
        gate.release();
        expect(await pending).toEqual(winner);
      } finally { gate.release(); }
      expect(await first.runtime.memory.list(OWNER)).toHaveLength(1);
      await expect(first.runtime.memory.write({ ...create(), text: "different command" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    // A whole-scope load skips or tolerates the row; a keyed write that must use it still refuses it, with zero writes.
    it.each(["future-shape", "forged-key"] as const)("rejects %s without rewriting the stored row", async (variant) => {
      const first = await ready(), one = await first.runtime.memory.write(create());
      const record = (await hostRows(first.runtime).list({ kind: "memories" })).records[0]!;
      const body = JSON.parse(new TextDecoder().decode(await hostRows(first.runtime).readSecure({ kind: "memories", id: record.id })));
      if (variant === "forged-key") body.key.key = "different identity";
      const shape = variant === "future-shape" ? 99 : 2;
      const written = await hostRows(first.runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: { ...record.metadata, shape }, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      const reopened = await ready({ root: first.root });
      const commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
      reopened.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      const code = variant === "future-shape" ? "REGISTRY_SHAPE_AHEAD" : "MEMORY_NOT_ACCEPTED";
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code });
      await expect(reopened.runtime.memory.write(replace(one))).rejects.toMatchObject({ code });
      expect(writes).toBe(0);
      expect((await hostRows(reopened.runtime).get({ kind: "memories", id: record.id }))?.version).toBe(written.version);
    });

    it("reconciles a lost creation or replacement receipt without a second commit", async () => {
      const { runtime, host } = await ready();
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => {
        const result = await commit(request);
        if (request.kind.endsWith("~memories")) { writes += 1; throw new Error("receipt disconnected"); }
        return result;
      };
      const one = await runtime.memory.write(create());
      const two = await runtime.memory.write(replace(one));
      expect([one.version, two.version, writes]).toEqual([1, 2, 2]);
      expect(await runtime.memory.write(replace(one))).toEqual(two);
      expect(writes).toBe(2);
    });

    it("cancels in the final commit guard and keeps disabled state across replacement", async () => {
      const abort = new AbortController(); let armed = false;
      // Cancelled after the replacement's one App decision: only the final commit guard can still stop it.
      const { runtime, host } = await ready({ authorize: async (request) => {
        if (armed && request.action === "write") { armed = false; abort.abort(); }
        return true;
      } });
      const one = await runtime.memory.write(create());
      armed = true;
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memory.write({ ...replace(one), signal: abort.signal })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(writes).toBe(0);
      expect((await runtime.memory.get(one.ref))?.version).toBe(1);
      const paused = await runtime.memory.disable(one.ref, "person paused", { expectedVersion: 1, operationId: "pause" });
      const changed = await runtime.memory.write(replace(paused, "replace-paused"));
      expect(changed).toMatchObject({ status: "disabled", disabled: paused.disabled });
      const resumed = await runtime.memory.resume(one.ref, { expectedVersion: changed.version, operationId: "resume" });
      expect(resumed).toMatchObject({ status: "active" }); expect(resumed.disabled).toBeUndefined();
    });

    it.each(["remove", "purge"] as const)("never resurrects a %s key after reopening", async (action) => {
      const first = await ready(), one = await first.runtime.memory.write(create());
      await first.runtime.memory[action](one.ref, { expectedVersion: 1, operationId: action });
      const reopened = await ready({ root: first.root });
      await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await expect(reopened.runtime.memory.write(replace(one))).rejects.toMatchObject({ code: action === "remove" ? "STORAGE_CONFLICT" : "MEMORY_NOT_FOUND" });
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
      if (action === "remove") {
        const row = (await hostRows(reopened.runtime).list({ kind: "memories" })).records[0]!;
        const body = JSON.parse(new TextDecoder().decode(await hostRows(reopened.runtime).readSecure({ kind: "memories", id: row.id })));
        expect(body).toMatchObject({ text: "", origin: "", tags: [], meta: {}, key: KEY });
        expect(body.supersedes).toBeUndefined();
        expect(JSON.stringify(body)).not.toContain("Use pnpm");
      }
    });
  });
});

describe("memory-append-identity", () => {
  const APP = { appId: "prologue.memory-append-identity", appVersion: "1.0.0" };
  const CHARACTER = { scope: "character" as const, owner: `pc-${createHash("sha256").update("a\nreviewer").digest("hex").slice(0, 40)}` };
  const SHORT = { scope: "user" as const, owner: "alice" };
  const PROJECT = { scope: "project" as const, owner: "e74cb036-2310-4c49-9990-61c87071d599" };
  const UNREPRESENTABLE = { scope: "project" as const, owner: "x".repeat(100) };
  const OTHER = { scope: "character" as const, owner: CHARACTER.owner.slice(0, -1) + "z" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(root = mkdtempSync(join(tmpdir(), "prologue-append-id-"))) {
    if (!roots.includes(root)) roots.push(root);
    const fixture = memoryFixture(APP.appId, [SHORT, CHARACTER, PROJECT, OTHER, UNREPRESENTABLE], ["write", "read"]);
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority });
    runtimes.push(runtime);
    return { root, host, runtime };
  }
  const write = (scope: { scope: MemoryScope; owner: string }, idempotencyKey: string, text = "Keep focused changes") =>
    ({ ...scope, idempotencyKey, text, origin: "person" });

  describe("正式 append 的稳定有界地址", () => {
    it("keeps the existing short identity and first input across edits and restart", async () => {
      const first = await ready(), request = write(SHORT, "short-op"), entry = await first.runtime.memory.write(request);
      expect(entry.ref.id).toBe("once.user.5.alice.short-op");
      expect((await hostRows(first.runtime).list({ kind: "memories" })).records[0]!.id)
        .toBe("g.owner.user-alice.once.user.5.alice.short-op");
      const edited = await first.runtime.memory.update(entry.ref, { text: "A later correction" }, { expectedVersion: 1, operationId: "edit" });
      const reopened = await ready(first.root);
      expect(await reopened.runtime.memory.write(request)).toEqual(edited);
      await expect(reopened.runtime.memory.write({ ...request, text: "Different initial input" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect((await hostRows(reopened.runtime).list({ kind: "memories" })).records).toHaveLength(1);
    });

    it.each([[CHARACTER, "character"], [PROJECT, "work:".repeat(80)]] as const)("writes and reopens the complete %s owner without shortening it", async (scope, key) => {
      const first = await ready(), request = write(scope, key), entry = await first.runtime.memory.write(request);
      expect(entry.owner).toBe(scope.owner);
      const records = (await hostRows(first.runtime).list({ kind: "memories" })).records;
      expect(records).toHaveLength(1);
      expect(records[0]!.id.length).toBeLessThanOrEqual(128);
      const body = JSON.parse(new TextDecoder().decode(await hostRows(first.runtime).readSecure({ kind: "memories", id: records[0]!.id })));
      expect(JSON.parse(body.creationInput).idempotencyKey).toBe(key);
      const reopened = await ready(first.root);
      expect(await reopened.runtime.memory.write(request)).toEqual(entry);
      await reopened.runtime.memory.listScopes({ scopes: [scope] });
      expect(await reopened.runtime.memory.get(entry.ref)).toEqual(entry);
    });

    it("separates the same operation across full owners and rejects digest collisions", async () => {
      const { runtime } = await ready(), a = await runtime.memory.write(write(CHARACTER, "same-op")), b = await runtime.memory.write(write(OTHER, "same-op"));
      expect(a.ref.id).not.toBe(b.ref.id);
      const digest = vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(32).buffer);
      const original = await runtime.memory.write(write(PROJECT, "long-first-".repeat(30)));
      await expect(runtime.memory.write(write(PROJECT, "long-other-".repeat(30)))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      digest.mockRestore();
      expect(await runtime.memory.get(original.ref)).toMatchObject({ text: "Keep focused changes", version: 1 });
      expect((await hostRows(runtime).list({ kind: "memories" })).records).toHaveLength(3);
    });

    it("concurrent Runtime creation uses one CAS winner and rejects different input", async () => {
      const first = await ready(), second = await ready(first.root), request = write(CHARACTER, "concurrent");
      let entered!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { entered = resolve; }), wait = new Promise<void>(resolve => { release = resolve; });
      const commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = async input => {
        if (input.kind.endsWith("~memories")) { entered(); await wait; }
        return commit(input);
      };
      const pending = first.runtime.memory.write(request);
      await reached;
      try {
        const winner = await second.runtime.memory.write(request);
        release();
        expect(await pending).toEqual(winner);
      } finally { release(); }
      await expect(second.runtime.memory.write({ ...request, origin: "different approval" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const reopened = await ready(first.root);
      expect((await hostRows(reopened.runtime).list({ kind: "memories" })).records).toHaveLength(1);
      expect((await reopened.runtime.memory.write(request)).version).toBe(1);
    });

    it("cancellation while calculating a long address cannot dispatch a creation", async () => {
      const { runtime, host } = await ready(), controller = new AbortController();
      const realDigest = crypto.subtle.digest.bind(crypto.subtle);
      let entered!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { entered = resolve; }), wait = new Promise<void>(resolve => { release = resolve; });
      vi.spyOn(crypto.subtle, "digest").mockImplementation(async (...args) => { entered(); await wait; return realDigest(...args); });
      const commit = vi.spyOn(host.storage, "commit");
      const pending = runtime.memory.write({ ...write(CHARACTER, "cancelled-long-op"), signal: controller.signal });
      const rejected = expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
      await reached; controller.abort(); release(); await rejected;
      expect(commit.mock.calls.filter(([request]) => request.kind.endsWith("~memories"))).toHaveLength(0);
      expect((await hostRows(runtime).list({ kind: "memories" })).records).toHaveLength(0);
    });

    it("still rejects a full owner that cannot fit after shortening, without writing", async () => {
      const { runtime, host } = await ready(), commit = vi.spyOn(host.storage, "commit");
      await expect(runtime.memory.write(write(UNREPRESENTABLE, "operation"))).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
      expect(commit.mock.calls.filter(([request]) => request.kind.endsWith("~memories"))).toHaveLength(0);
      expect((await hostRows(runtime).list({ kind: "memories" })).records).toHaveLength(0);
    });

    it("purge clears the complete creation input and rejects replay after restart", async () => {
      const first = await ready(), request = write(CHARACTER, "private-operation"), entry = await first.runtime.memory.write(request);
      await first.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "purge" });
      const reopened = await ready(first.root);
      await expect(reopened.runtime.memory.write(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const rows = (await hostRows(reopened.runtime).list({ kind: "memories" })).records;
      expect(rows).toHaveLength(1); expect(rows[0]!.tombstoned).toBe(true);
      await expect(hostRows(reopened.runtime).readSecure({ kind: "memories", id: rows[0]!.id })).rejects.toBeDefined();
      expect(JSON.stringify(rows[0]!.metadata)).not.toContain("private-operation");
    });
  });
});

describe("memory-edit-replay", () => {
  const APP = { appId: "prologue.memory-edit-replay", appVersion: "0.1.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const START = 1_900_000_000_000, EXPIRY = START + 1_000;
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  async function ready(root = mkdtempSync(join(tmpdir(), "prologue-edit-replay-")), at = START, restriction?: "kind" | "retention" | "key-mode") {
    if (!roots.includes(root)) roots.push(root);
    const host = createNodeHost({ storageRoot: root }), clock = host.readClock.bind(host);
    // `onClock` runs once at the next Host clock read: inside a local check, after its Session proof was captured.
    const time = { now: at, onClock: undefined as (() => Promise<void>) | undefined };
    host.readClock = async () => { const reading = await clock(), hook = time.onClock; time.onClock = undefined; await hook?.(); return { ...reading, wallTimeMs: time.now }; };
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    // Setting `current` false revokes every decision already handed out (their revoked signal aborts).
    let revocation = new AbortController(), current = true;
    const grants = { allowed: true, afterAuthorize: undefined as (() => Promise<void>) | undefined,
      get current() { return current; },
      set current(value: boolean) { if (!value) revocation.abort(); else if (!current) revocation = new AbortController(); current = value; } };
    const runtime = await openForInspection({ app: APP, host, memoryAuthority: { ...fixture.memoryAuthority,
      async authorize(request) {
        const allowed = grants.allowed && (await fixture.memoryAuthority.authorize(request)).allowed, revoked = revocation.signal;
        await grants.afterAuthorize?.();
        return { allowed: allowed && current, revoked };
      },
    },
      config: { memory: { ...fixture.config.memory, keyDomains: ["preferences"],
        matrix: { default: { ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: restriction === "key-mode" ? ["append"] : ["append", "reject", "replace"] },
          ...(restriction === "retention" ? { retention: { mode: "expiry", maxTtlMs: 1 } } : {}),
        } }, taxonomy: { ...fixture.config.memory.taxonomy,
        kinds: { values: [{ id: "convention", label: "Convention" }, { id: "preference", label: "Preference", enabled: restriction !== "kind" }], default: "convention" },
        lifecycles: { values: [{ id: "short-term", label: "Short term", retention: "expiry" }], default: "short-term" },
      } } } });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage), writes = { memories: 0 };
    host.storage.commit = async request => {
      if (request.kind.endsWith("~memories")) writes.memories += 1;
      return commit(request);
    };
    return { root, host, runtime, time, writes, grants };
  }

  async function seed(memory: Runtime["memory"], meta: MemoryMeta = {}, keyed = false) {
    const input = { ...OWNER, text: "A person's classification correction", origin: "person", meta: { ...meta, expiresAtMs: EXPIRY } };
    const entry = await memory.write(keyed
      ? { ...input, mode: "reject", key: { domain: "preferences", key: "format" }, expectedVersion: 0, operationId: "create" } : input);
    return { entry, meta: { ...entry.meta, kind: "preference", source: "manual", approvedBy: { by: "person" as const } },
      options: { expectedVersion: entry.version, operationId: "person-classification" } };
  }

  type Edit = Omit<Awaited<ReturnType<typeof seed>>, "meta"> & { readonly meta: MemoryMeta };
  const edit = (memory: Runtime["memory"], method: "setMeta" | "update", request: Edit) => method === "setMeta"
    ? memory.setMeta(request.entry.ref, request.meta, request.options)
    : memory.update(request.entry.ref, { text: "Corrected body and classification", origin: "person correction", meta: request.meta }, request.options);

  describe.each(["setMeta", "update"] as const)("committed %s replay on real Node storage", method => {
    it("confirms the original committed correction after caller ledger failure, expiry and restart without another write", async () => {
      const first = await ready(), request = await seed(first.runtime.memory), { entry, meta } = request;
      await expect((async () => {
        await edit(first.runtime.memory, method, request);
        throw new Error("caller ledger unavailable after SDK commit");
      })()).rejects.toThrow("caller ledger unavailable after SDK commit");
      const committed = await first.runtime.memory.get(entry.ref);
      expect(committed).toMatchObject({ ref: entry.ref, version: 2, meta });
      await first.runtime.shutdown();

      const reopened = await ready(first.root, EXPIRY + 1);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await edit(reopened.runtime.memory, method, request)).toEqual(committed);
      expect(await edit(reopened.runtime.memory, method, request)).toEqual(committed);
      expect(reopened.writes.memories).toBe(0);
      const task = reopened.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" });
      await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await reopened.runtime.shutdown();
      const third = await ready(first.root, EXPIRY + 2);
      await third.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await third.runtime.memory.get(entry.ref)).toEqual(committed);
    });

    it("confirms a real Host commit when its receipt is lost after the deadline without dispatching another commit", async () => {
      const { host, runtime, time, writes } = await ready(), request = await seed(runtime.memory), { entry, meta } = request;
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async request => {
        const result = await commit(request);
        if (request.kind.endsWith("~memories")) { time.now = EXPIRY + 1; throw new Error("Host receipt lost after commit"); }
        return result;
      };
      const before = writes.memories;
      expect(await edit(runtime.memory, method, request)).toMatchObject({ ref: entry.ref, version: 2, meta });
      expect(writes.memories - before).toBe(1);
      expect(await runtime.memory.get(entry.ref)).toMatchObject({ version: 2, meta });
    });

    it("refuses an uncommitted expired request, including changed expiry, with no target write", async () => {
      const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
      time.now = EXPIRY + 1;
      const before = writes.memories;
      await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(edit(runtime.memory, method, { ...request, meta: { ...request.meta, expiresAtMs: EXPIRY + 10_000 } }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes.memories).toBe(before);
      expect(await runtime.memory.get(request.entry.ref)).toEqual(request.entry);
    });

    it("cancels before a new write but returns the proven committed result for an aborted replay", async () => {
      const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
      const controller = new AbortController(); controller.abort();
      const cancelled = { ...request, options: { ...request.options, signal: controller.signal } };
      const before = writes.memories;
      await expect(edit(runtime.memory, method, cancelled)).rejects.toMatchObject({ code: "CANCELLED" });
      expect(writes.memories).toBe(before);
      expect(await runtime.memory.get(request.entry.ref)).toEqual(request.entry);
      const committed = await edit(runtime.memory, method, request);
      time.now = EXPIRY + 1;
      expect(await edit(runtime.memory, method, cancelled)).toEqual(committed);
      expect(writes.memories - before).toBe(1);
    });

    it("keeps the complete original command, operation kind and expected version fixed", async () => {
      const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
      const committed = await edit(runtime.memory, method, request);
      time.now = EXPIRY + 1;
      const before = writes.memories;
      for (const altered of [
        { ...request, meta: { ...request.meta, kind: "convention" } },
        { ...request, meta: { ...request.meta, namespace: "other" } },
        { ...request, meta: { ...request.meta, approvedBy: { by: "policy" as const, policy: "different-decision", version: 1 } } },
        { ...request, meta: { ...request.meta, appliesWhen: { tags: { milestone: ["different-goal"] } } } },
        { ...request, options: { ...request.options, expectedVersion: 2 } },
      ]) await expect(edit(runtime.memory, method, altered)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(edit(runtime.memory, method === "setMeta" ? "update" : "setMeta", request))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      if (method === "update") {
        await expect(runtime.memory.update(request.entry.ref, { text: "Different body", origin: "person correction", meta: request.meta }, request.options))
          .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        await expect(runtime.memory.update(request.entry.ref, { text: "Corrected body and classification", origin: "different origin", meta: request.meta }, request.options))
          .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      }
      expect(writes.memories).toBe(before);
      expect(await runtime.memory.get(request.entry.ref)).toEqual(committed);
    });

    it.each(["grant", "final-grant", "caller", "task"] as const)("refuses replay after expiry when %s no longer permits it", async failure => {
      const { runtime, time, writes, grants } = await ready(), request = await seed(runtime.memory);
      const committed = await edit(runtime.memory, method, request);
      time.now = EXPIRY + 1;
      const before = writes.memories;
      if (failure === "grant") grants.allowed = false;
      if (failure === "final-grant") grants.afterAuthorize = async () => { grants.current = false; };
      const memory = failure === "caller" || failure === "task" ? runtime.bindMemory({
        consumer: failure === "caller" ? "other-person" : "test-agent", currentScene: "coding",
        purpose: failure === "task" ? "task" : "management",
      }).memory : runtime.memory;
      await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      if (failure === "final-grant") expect(grants.current).toBe(false);
      expect(writes.memories).toBe(before);
      grants.allowed = true; grants.current = true; grants.afterAuthorize = undefined;
      expect(await runtime.memory.get(request.entry.ref)).toEqual(committed);
    });

    it.each(["kind", "retention", "key-mode"] as const)("rechecks the current %s policy after expiry and restart", async restriction => {
      const first = await ready(), request = await seed(first.runtime.memory, {}, true);
      const committed = await edit(first.runtime.memory, method, request);
      await first.runtime.shutdown();
      const reopened = await ready(first.root, EXPIRY + 1, restriction);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      await expect(edit(reopened.runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(reopened.writes.memories).toBe(0);
      expect(await reopened.runtime.memory.get(request.entry.ref)).toEqual(committed);
    });

    it("does not disclose a committed result after a lost Host receipt when the final grant was withdrawn", async () => {
      const { host, runtime, time, writes, grants } = await ready(), request = await seed(runtime.memory);
      const commit = host.storage.commit.bind(host.storage), before = writes.memories;
      host.storage.commit = async input => {
        const result = await commit(input);
        if (input.kind.endsWith("~memories")) {
          time.now = EXPIRY + 1; grants.current = false;
          throw new Error("Host receipt lost with withdrawn grant");
        }
        return result;
      };
      await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes.memories - before).toBe(1);
      grants.current = true;
      const committed = await runtime.memory.get(request.entry.ref);
      expect(committed).toMatchObject({ version: 2, meta: request.meta });
      expect(await edit(runtime.memory, method, request)).toEqual(committed);
      expect(writes.memories - before).toBe(1);
    });

    it.each(["successor", "removed", "purged"] as const)("does not treat a %s result as the original committed correction", async state => {
      const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
      const committed = await edit(runtime.memory, method, request);
      if (state === "successor") await runtime.memory.update(request.entry.ref, { text: "A later person's edit" }, { expectedVersion: committed.version, operationId: "successor" });
      else {
        const removed = await runtime.memory.remove(request.entry.ref, { expectedVersion: committed.version, operationId: "remove" });
        if (state === "purged") await runtime.memory.purge(request.entry.ref, { expectedVersion: removed.version, operationId: "purge" });
      }
      time.now = EXPIRY + 1;
      const before = writes.memories, current = await runtime.memory.get(request.entry.ref);
      await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: state === "purged" ? "MEMORY_NOT_FOUND" : "STORAGE_CONFLICT" });
      expect(writes.memories).toBe(before);
      expect(await runtime.memory.get(request.entry.ref)).toEqual(current);
    });

    describe.each(["replay", "lost-receipt"] as const)("%s result after authorization waits", exit => {
      it.each(["updated", "removed", "purged"] as const)("rejects after this owner observes a concurrently %s successor", async state => {
        const a = await ready(), request = await seed(a.runtime.memory), b = await ready(a.root);
        await b.runtime.memory.listScopes({ scopes: [OWNER] });
        let entered!: () => void, release!: () => void;
        const waiting = new Promise<void>(resolve => { entered = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const blockAuthorization = async () => { a.grants.afterAuthorize = undefined; entered(); await held; };
        if (exit === "replay") {
          await edit(a.runtime.memory, method, request);
          a.time.now = EXPIRY + 1;
          a.grants.afterAuthorize = blockAuthorization;
        } else {
          const commit = a.host.storage.commit.bind(a.host.storage);
          // The lost receipt is reconciled under the operation's own decision: wait inside that local recheck.
          a.host.storage.commit = async input => {
            const result = await commit(input);
            if (input.kind.endsWith("~memories")) {
              a.time.now = EXPIRY + 1; a.time.onClock = async () => { entered(); await held; };
              throw new Error("Host receipt lost before concurrent observation");
            }
            return result;
          };
        }
        const before = a.writes.memories;
        const pending = edit(a.runtime.memory, method, request).then(
          entry => ({ status: "fulfilled" as const, entry }),
          error => ({ status: "rejected" as const, code: error.code }),
        );
        try {
          await waiting;
          b.time.now = EXPIRY + 1;
          if (state === "updated") {
            const renewed = await b.runtime.memory.renew(request.entry.ref, EXPIRY + 10_000,
              { expectedVersion: 2, operationId: "successor-renewal" });
            const successor = await b.runtime.memory.update(request.entry.ref, { text: "A later person's correction" },
              { expectedVersion: renewed.version, operationId: "successor-update" });
            expect(successor.version).toBe(4);
            expect(await a.runtime.memory.get(request.entry.ref)).toEqual(successor);
          } else {
            const removed = await b.runtime.memory.remove(request.entry.ref, { expectedVersion: 2, operationId: "successor-removal" });
            expect(removed.version).toBe(3);
            if (state === "purged") await b.runtime.memory.purge(request.entry.ref, { expectedVersion: removed.version, operationId: "successor-purge" });
            expect(await a.runtime.memory.get(request.entry.ref)).toBeUndefined();
          }
        } finally { release(); }
        expect(await pending).toEqual({ status: "rejected", code: "MEMORY_NOT_ACCEPTED" });
        expect(a.writes.memories - before).toBe(exit === "replay" ? 0 : 1);
        expect(await a.runtime.memory.get(request.entry.ref)).toEqual(await b.runtime.memory.get(request.entry.ref));
        const reopened = await ready(a.root, EXPIRY + 2);
        await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
        expect(await reopened.runtime.memory.get(request.entry.ref)).toEqual(await b.runtime.memory.get(request.entry.ref));
      });
    });

    it("keeps the Session proof across the waits of the final check", async () => {
      const { runtime, time, writes, grants } = await ready(), session = await runtime.sessions.create();
      const memory = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref }).memory;
      const request = await seed(memory, { sessionRef: session.ref });
      const committed = await edit(memory, method, request);
      time.now = EXPIRY + 1;
      const before = writes.memories;
      let transitioned = false;
      grants.afterAuthorize = async () => {
        grants.afterAuthorize = undefined;
        time.onClock = async () => { await session.archive(); await session.restore(); transitioned = true; };
      };
      await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(transitioned).toBe(true);
      expect(writes.memories).toBe(before);
      grants.afterAuthorize = undefined;
      expect(await memory.get(request.entry.ref)).toEqual(committed);
      await session.archive();
      await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes.memories).toBe(before);
    });
  });
});

describe("memory-content-gate", () => {
  const APP = { appId: "memory.content-gate", appVersion: "0.1.0" };
  const OWNER = { scope: "project" as const, owner: "project" };
  const SECRET = "sk-proj-" + "s".repeat(24); // Synthetic pattern, never a credential.
  const KEY = { domain: "tools", key: "package-manager" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  const clean = () => ({ ...OWNER, text: "Use pnpm", origin: "person", tags: ["tooling"] });
  const condition = (operationId = "edit") => ({ expectedVersion: 1, operationId });
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(limits: Partial<MemoryPolicyLimits> = {}, root = mkdtempSync(join(tmpdir(), "memory-content-"))) {
    if (!roots.includes(root)) roots.push(root);
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const runtime = await openForInspection({ app: APP, host: withoutObservations(createNodeHost({ storageRoot: root })),
      memoryAuthority: fixture.memoryAuthority, config: { memory: { ...fixture.config.memory, limits,
        keyDomains: [KEY.domain], matrix: { default: { ...fixture.config.memory.matrix.default,
          write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] } } } } } });
    runtimes.push(runtime);
    return { root, runtime };
  }
  const disk = (root: string) => storeSnapshot(root);
  async function zeroWrite(root: string, action: () => Promise<unknown>) {
    const before = disk(root);
    const error: unknown = await action().then(() => undefined, (error: unknown) => error);
    expect(error).toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(JSON.stringify(error)).not.toContain(SECRET);
    expect(disk(root)).toEqual(before);
  }
  function pack(entries: MemoryPackage["entries"]): MemoryPackage {
    return { version: 2, scopes: [OWNER.scope], entries, ownerMapping: {}, redactions: [] };
  }

  // MEM-01: public Runtime and actual encrypted Node storage; no model or real Home.
  describe("Memory pre-serialization content gate", () => {
    it.each([
      "-----BEGIN PRIVATE KEY-----", "AKIA" + "A".repeat(16), "ghp_" + "g".repeat(36), "sk-" + "a1f0".repeat(8),
      "xoxb-" + "s".repeat(12), SECRET, "AIza" + "g".repeat(35), "sk_live_" + "s".repeat(20),
    ])("keeps each shared high-precision secret family blocked", async (text) => {
      const { runtime, root } = await ready();
      await zeroWrite(root, () => runtime.memory.write({ ...clean(), text }));
    });
    it.each([
      ["body", { text: SECRET }], ["origin", { origin: SECRET }], ["tags", { tags: [SECRET] }],
      ["evidence", { meta: { evidence: [{ kind: "quote", text: SECRET }] } }],
      ["nested key", { meta: { classification: { scenes: ["coding"], lifecycle: "long-term", extra: { [SECRET]: "value" } } } }],
      ["owner", { owner: SECRET }], ["idempotency identity", { idempotencyKey: SECRET }],
    ])("rejects %s before formal or candidate persistence", async (_label, poison) => {
      const { runtime, root } = await ready();
      await zeroWrite(root, () => runtime.memory.write({ ...clean(), ...poison } as MemoryInput));
      await zeroWrite(root, () => runtime.memoryCandidates.propose({ ...clean(), ...poison }, { expectedVersion: 0, operationId: "propose-69" }));
      expect(await runtime.memory.list(OWNER)).toEqual([]);
      expect(await runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });

    it("checks edits, metadata, key replace, reasons and operation IDs without changing the old record", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write({ ...clean(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
      const actions = [
        () => runtime.memory.update(entry.ref, { text: SECRET }, condition()),
        () => runtime.memory.setMeta(entry.ref, { ...entry.meta, evidence: [{ kind: "quote", ref: SECRET }] }, condition()),
        () => runtime.memory.write({ ...clean(), mode: "replace" as const, key: KEY, ref: entry.ref, meta: entry.meta,
          expectedVersion: 1, operationId: "replace", tags: [SECRET] }),
        () => runtime.memory.disable(entry.ref, SECRET, condition()),
        () => runtime.memory.disable(entry.ref, SECRET, condition()),
        () => runtime.memory.resume(entry.ref, condition(SECRET)),
        () => runtime.memory.remove(entry.ref, condition(SECRET)),
        () => runtime.memory.purge(entry.ref, condition(SECRET)),
      ];
      for (const action of actions) await zeroWrite(root, action);
      expect(await runtime.memory.get(entry.ref)).toEqual(entry);
      const reopened = await ready({}, root);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([entry]);
    });

    it("rejects candidate acceptance, policy approval and merge before reserving the decision", async () => {
      const { runtime, root } = await ready();
      const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-96" });
      const entry = await runtime.memory.write({ ...clean(), text: "Use npm" });
      for (const action of [
        () => runtime.memoryCandidates.accept(candidate.ref, condition(), { text: SECRET }),
        () => runtime.memoryCandidates.accept(candidate.ref, condition(), { origin: SECRET }),
        () => runtime.memoryCandidates.promote(candidate.ref, { policy: SECRET, version: 1 }, condition()),
        () => runtime.memoryCandidates.promote(candidate.ref, { policy: "policy", version: 1 }, condition(), { meta: { source: SECRET } }),
        () => runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 1,
          change: { text: "Use bun", meta: { ...entry.meta, appliesWhen: { tags: { milestone: [SECRET] } } } } }, { by: "person" }, condition()),
        () => runtime.memory.remove(candidate.ref, condition(SECRET)),
      ]) await zeroWrite(root, action);
      expect(await runtime.memoryCandidates.get(candidate.ref)).toEqual(candidate);
      expect(await runtime.memory.get(entry.ref)).toEqual(entry);
      const accepted = await runtime.memoryCandidates.accept(candidate.ref, condition("safe"));
      expect(accepted.text).toBe(clean().text);
    });

    it("checks scope removal before reading accessors or dispatching any deletion", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write(clean());
      const preview = await runtime.memory.previewScope(OWNER);
      const request = { ...OWNER, fingerprint: preview.fingerprint, operationId: "remove-scope" };
      let invoked = 0;
      const accessor = Object.defineProperty({ ...request }, "operationId", {
        enumerable: true, get() { invoked++; return "remove-scope"; },
      });
      await zeroWrite(root, () => runtime.memory.removeScope(accessor));
      await zeroWrite(root, () => runtime.memory.removeScope({ ...request, operationId: SECRET }));
      expect(invoked).toBe(0);
      expect(await runtime.memory.get(entry.ref)).toEqual(entry);
      expect(await runtime.memory.removeScope(request)).toEqual([entry.ref]);
      expect(await runtime.memory.list(OWNER)).toEqual([]);
    });

    it("rejects a later secret in an import before writing any earlier entry; normal multi-entry packages still import", async () => {
      const { runtime, root } = await ready();
      await zeroWrite(root, () => importMemories({ store: runtime.memory,
        pack: pack([clean(), { ...clean(), text: SECRET }]), operationId: "import" }));
      const bulk = pack(Array.from({ length: 8 }, (_, at) => ({ ...clean(), text: `${at} ${"a".repeat(5000)}` })));
      expect(await importMemories({ store: runtime.memory, pack: bulk, operationId: "safe-import" }))
        .toMatchObject({ written: 8, cancelled: false });
    });

    it("does not invoke getters or toJSON at create, edit, candidate, import or batch envelopes", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write(clean());
      const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-142" });
      let invoked = 0;
      const trap = Object.defineProperty({}, "source", { enumerable: true, get() { invoked++; return "unsafe"; } }) as MemoryMeta;
      const hook = { source: "manual", toJSON() { invoked++; return {}; } } as MemoryMeta;
      const importInput = Object.defineProperty({ store: runtime.memory, operationId: "import" }, "pack",
        { enumerable: true, get() { invoked++; return pack([]); } });
      const closingOptions = Object.defineProperty({ expectedVersion: candidate.version }, "operationId",
        { enumerable: true, get() { invoked++; return "close"; } }) as ReturnType<typeof condition>;
      const actions = [
        () => runtime.memory.remove(candidate.ref, closingOptions),
        () => runtime.memoryCandidates.reject(candidate, closingOptions),
        () => runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 1,
          change: { text: "safe" } }, { by: "person" }, closingOptions),
        () => runtime.memory.write({ ...clean(), meta: trap }),
        () => runtime.memory.setMeta(entry.ref, hook, condition()),
        () => runtime.memory.update(entry.ref, { text: "safe", meta: trap }, condition()),
        () => runtime.memoryCandidates.propose({ ...clean(), meta: hook }, { expectedVersion: 0, operationId: "propose-156" }),
        () => runtime.memoryCandidates.accept(candidate.ref, condition(), { meta: trap }),
        () => runtime.memoryCandidates.promote(candidate.ref, { policy: "safe", version: 1 }, condition(), { meta: trap }),
        () => runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 1,
          change: { text: "safe", meta: trap } }, { by: "person" }, condition()),
        () => importMemories(importInput as Parameters<typeof importMemories>[0]),
        () => importMemories({ store: runtime.memory, operationId: "import", pack: pack([{ ...clean(), tags: hook as never }]) }),
        () => runtime.memory.preview({ ...OWNER, items: [{ ref: entry.ref, ...condition(), mutation: { kind: "setMeta", meta: trap } }] }),
      ];
      for (const action of actions) await zeroWrite(root, action);
      expect(invoked).toBe(0);
      const preview = await runtime.memory.preview({ ...OWNER,
        items: [{ ref: entry.ref, ...condition(), mutation: { kind: "update", change: { text: "safe" } } }] });
      await zeroWrite(root, () => runtime.memory.mutateBatch({ preview: { ...preview,
        items: [{ ...preview.items[0]!, mutation: { kind: "setMeta", meta: trap } }] } }));
      expect(invoked).toBe(0);
    });

    it("rejects cycles, non-JSON data, deep and wide input without serializing it", async () => {
      const { runtime, root } = await ready();
      const cycle: Record<string, unknown> = {}; cycle.next = cycle;
      let deep: unknown = "safe"; for (let at = 0; at < 1000; at++) deep = { next: deep };
      for (const meta of [cycle, deep, new Date(), { evidence: Array(5000).fill(null) }]) {
        await zeroWrite(root, () => runtime.memory.write({ ...clean(), meta: meta as MemoryMeta }));
      }
      await zeroWrite(root, () => runtime.memory.write({ ...clean(), text: "a".repeat(32769) }));
      await zeroWrite(root, () => runtime.memory.write({ ...clean(), text: "\ud800".repeat(6000) }));
    });

    it("round-trips a single large memory, with no borrowing from a second entry", async () => {
      const wide = { maxContentChars: 70000 };
      const from = await ready(wide), into = await ready(wide);
      const text = "墨".repeat(40000);
      await from.runtime.memory.write({ ...clean(), text });
      const bundle = await exportMemories({ store: from.runtime.memory, scopes: [OWNER], ownerMapping: { [OWNER.owner]: OWNER.owner } });
      expect(bundle.entries).toHaveLength(1);
      expect((await importMemories({ store: into.runtime.memory, pack: bundle, operationId: "large" })).written).toBe(1);
      expect((await into.runtime.memory.list(OWNER))[0]?.text).toBe(text);
      const strict = await ready();
      await zeroWrite(strict.root, () => importMemories({ store: strict.runtime.memory,
        pack: { ...bundle, entries: [clean(), ...bundle.entries] }, operationId: "pair" }));
    });
    it("uses current quote limits on acceptance and preserves historical reads", async () => {
      const first = await ready();
      const candidate = await first.runtime.memoryCandidates.propose({ ...clean(), meta: { evidence: [{ kind: "said", text: "q".repeat(201) }] } },
        { expectedVersion: 0, operationId: "proposal" });
      await first.runtime.shutdown();
      const { runtime } = await ready({ maxEvidenceText: 200 }, first.root);
      const options = { ...condition("decide"), identity: OWNER };
      await expect(runtime.memoryCandidates.accept(candidate.ref, options)).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
      const entry = await runtime.memoryCandidates.accept(candidate.ref, options, { meta: { ...candidate.meta, evidence: [{ kind: "said", text: "short" }] } });
      expect(entry.meta.evidence?.[0]?.text).toBe("short");
      expect((await runtime.memory.history(entry.ref))?.revisions[0]?.meta.evidence?.[0]?.text).toHaveLength(201);
    });

    it("uses the same content allowance for creation, editing and disabling", async () => {
      const { runtime } = await ready({ maxContentChars: 600 });
      const text = "X".repeat(300);
      const entry = await runtime.memory.write({ ...clean(), text });
      const changed = await runtime.memory.update(entry.ref, { text }, condition());
      const stopped = await runtime.memory.disable(entry.ref, "review", { expectedVersion: changed.version, operationId: "stop" });
      expect(stopped.status).toBe("disabled");
      expect(stopped.text).toBe(text);
    });

    it("honors configured content bounds for the entire record without a second metadata cap", async () => {
      const strict = await ready({ maxContentChars: 600, maxContentDepth: 8, maxContentNodes: 50 });
      await strict.runtime.memory.write(clean());
      await zeroWrite(strict.root, () => strict.runtime.memory.write({ ...clean(), text: "a".repeat(601) }));
      await zeroWrite(strict.root, () => strict.runtime.memory.write({ ...clean(), tags: Array(60).fill("x") }));
      const roomy = await ready({ maxContentChars: 70000 });
      const large = await roomy.runtime.memory.write({ ...clean(), text: "a".repeat(40000) });
      expect(large.text.length).toBe(40000);
      await zeroWrite(roomy.root, () => roomy.runtime.memory.write({ ...clean(), text: SECRET }));
      const evidence = Array.from({ length: 28 }, () => ({ kind: "quote", text: "a".repeat(200), ref: "b".repeat(201) }));
      const updated = await roomy.runtime.memory.setMeta(large.ref, { ...large.meta, evidence,
        source: "c".repeat(401) }, condition());
      expect((await roomy.runtime.memory.get(large.ref))?.meta.evidence).toEqual(evidence);
      expect(updated.meta.source).toHaveLength(401);
      const before = disk(roomy.root);
      await expect(roomy.runtime.memory.setMeta(large.ref, { ...updated.meta,
        appliesWhen: { tags: { milestone: ["c".repeat(32000)] } } }, { expectedVersion: updated.version, operationId: "merged" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(disk(roomy.root)).toEqual(before);
    });

    it("replays an accepted candidate without charging its encoded decision a second time", async () => {
      const { runtime, root } = await ready();
      const text = '"'.repeat(9000);
      const candidate = await runtime.memoryCandidates.propose({ ...clean(), text }, { expectedVersion: 0, operationId: "propose-204" });
      const options = condition("quoted-accept");
      const accepted = await runtime.memoryCandidates.accept(candidate.ref, options);
      const before = disk(root);
      expect(await runtime.memoryCandidates.accept(candidate.ref, options)).toEqual(accepted);
      expect(disk(root)).toEqual(before);
      const fresh = await ready({}, root);
      await fresh.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await fresh.runtime.memoryCandidates.accept(candidate.ref, options)).toEqual(accepted);
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([accepted]);
      expect(accepted).toMatchObject({ ref: candidate.ref, status: "active" });
      expect(await fresh.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    });

    it("edits an idempotent creation without charging its encoded input a second time", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write({ ...clean(), text: '"'.repeat(9000), idempotencyKey: "quoted-create" });
      const edited = await runtime.memory.update(entry.ref, { text: "A safe correction" }, condition("quoted-edit"));
      expect(edited).toMatchObject({ ref: entry.ref, version: 2, text: "A safe correction" });
      const before = disk(root);
      expect(await runtime.memory.update(entry.ref, { text: "A safe correction" }, condition("quoted-edit"))).toEqual(edited);
      expect(disk(root)).toEqual(before);
      const fresh = await ready({}, root);
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([edited]);
    });

    it.each([
      ["invalid JSON", "{\"text\":"],
      ["escaped secret", JSON.stringify({ ...clean(), text: SECRET }).replace("sk-", "\\u0073k-")],
      ["oversized encoding", JSON.stringify({ text: "a".repeat(32768) })],
    ])("rejects stored %s before copying creation input into another write", async (_label, encoded) => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write({ ...clean(), idempotencyKey: "encoded-fixture" });
      const record = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
      const body = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: record.id })));
      body.creationInput = encoded;
      await hostRows(runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      const fresh = await ready({}, root);
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([entry]);
      await zeroWrite(root, () => fresh.runtime.memory.update(entry.ref, { text: "A safe correction" }, condition()));
      await fresh.runtime.memory.remove(entry.ref, condition("forget"));
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([]);
    });

    it("keeps legacy secret-bearing data readable and deletable without copying it into a new operation", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write(clean());
      const record = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
      const body = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: record.id })));
      body.text = SECRET;
      // Public storage seeds an older-format fixture, not a second Memory writer in production.
      await hostRows(runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      const fresh = await ready({}, root);
      expect((await fresh.runtime.memory.list(OWNER))[0]!.text).toBe(SECRET);
      await zeroWrite(root, () => fresh.runtime.memory.setMeta(entry.ref, entry.meta, condition()));
      await zeroWrite(root, () => fresh.runtime.memory.disable(entry.ref, "unused", condition()));
      await fresh.runtime.memory.remove(entry.ref, condition("forget"));
      const erased = new TextDecoder().decode(await hostRows(fresh.runtime).readSecure({ kind: "memories", id: record.id }));
      expect(erased).not.toContain(SECRET);
    });

    it("does not copy legacy creation input or candidate content into a new non-clearing write", async () => {
      const { runtime, root } = await ready();
      const entry = await runtime.memory.write({ ...clean(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
      const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-269" });
      for (const id of [entry.ref.id, candidate.ref.id]) {
        const kind = "memories" as const;
        const record = (await hostRows(runtime).list({ kind })).records.find((one) => one.id.includes(id))!;
        const body = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind, id: record.id })));
        if (id === entry.ref.id) body.creationInput = JSON.stringify({ ...clean(), text: SECRET });
        else body.text = SECRET;
        await hostRows(runtime).commit({ kind, id: record.id, expectedVersion: record.version,
          metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      }
      const fresh = await ready({}, root);
      await fresh.runtime.memory.list(OWNER);
      await fresh.runtime.memoryCandidates.list(OWNER);
      await zeroWrite(root, () => fresh.runtime.memory.update(entry.ref, { text: "A safe correction" }, condition()));
      await zeroWrite(root, () => fresh.runtime.memoryCandidates.accept(candidate.ref, condition(), { text: "A safe correction" }));
      await zeroWrite(root, () => fresh.runtime.memoryCandidates.merge(candidate,
        { ref: entry.ref, expectedVersion: 1, change: { text: "A safe correction" } }, { by: "person" }, condition()));
      await fresh.runtime.memory.remove(entry.ref, condition("forget"));
      const closed = await fresh.runtime.memory.remove(candidate.ref, condition("discard"));
      expect(closed).toMatchObject({ tombstoned: true, text: "" });
      await fresh.runtime.memory.purge(candidate.ref, { expectedVersion: closed.version, operationId: "purge" });
      expect(await fresh.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      const record = (await hostRows(fresh.runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(entry.ref.id))!;
      expect(new TextDecoder().decode(await hostRows(fresh.runtime).readSecure({ kind: "memories", id: record.id }))).not.toContain(SECRET);
    });
  });
});

describe("memory-state-lifecycle", () => {
  const APP = { appId: "prologue.memory-state", appVersion: "0.1.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const KEY = { domain: "preferences", key: "package-manager" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  async function ready(options: { root?: string; atMs?: number; now?: () => number; maxTtlMs?: number; maxRevisionsPerEntry?: number; authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-state-"));
    if (!roots.includes(root)) roots.push(root);
    const host = withoutObservations(createNodeHost({ storageRoot: root }));
    if (options.atMs !== undefined || options.now !== undefined) { const clock = host.readClock.bind(host); host.readClock = async () => ({ ...await clock(), wallTimeMs: options.now?.() ?? options.atMs! }); }
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const policy = { ...fixture.config.memory,
      ...(options.maxRevisionsPerEntry === undefined ? {} : { maxRevisionsPerEntry: options.maxRevisionsPerEntry }),
      ...(options.maxTtlMs === undefined ? {} : { taxonomy: { ...fixture.config.memory.taxonomy,
        lifecycles: { values: [{ id: "short-term", label: "Short term", retention: "expiry" as const }], default: "short-term" },
      } }), keyDomains: [KEY.domain], matrix: { default: {
      ...fixture.config.memory.matrix.default, ...(options.maxTtlMs === undefined ? {} : { retention: { mode: "expiry" as const, maxTtlMs: options.maxTtlMs } }), write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] as const },
    } } };
    // `revoke()` aborts every decision already handed out, as an App's unified permission service would on a manual revoke.
    let revocation = new AbortController();
    const runtime = await openForInspection({ app: APP, host, config: { memory: policy }, memoryAuthority: {
      defaultContext: fixture.memoryAuthority.defaultContext!,
      authorize: async (request) => ({ revoked: revocation.signal,
        allowed: (await fixture.memoryAuthority.authorize(request)).allowed && (await options.authorize?.(request) ?? true) }),
    } });
    runtimes.push(runtime);
    const task = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" });
    const revoke = () => { revocation.abort(); revocation = new AbortController(); };
    return { root, host, runtime, task, revoke };
  }
  const input = (text = "Use pnpm") => ({ ...OWNER, text, origin: "person" });
  const condition = (entry: MemoryRecord, operationId: string) => ({ expectedVersion: entry.version, operationId });
  async function persisted(runtime: Runtime) {
    const record = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
    const value = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: record.id })));
    return { record, value };
  }

  // MEM-04/15/28/29/34/40: public Runtime and real Node storage; no model calls or real Home.
  describe("memory disable and explicit recovery", () => {
    it.each(["disable"] as const)("allows management %s after expiry without renewing, editing or restoring the memory", async (action) => {
      const atMs = 1_900_000_000_000, first = await ready({ atMs });
      const entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create-expiring",
        meta: { expiresAtMs: atMs + 1 } });
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root, atMs: atMs + 2 });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      const stopped = await reopened.runtime.memory[action](entry.ref, "expired basis", condition(entry, "stop-expired"));
      expect(stopped).toMatchObject({ ref: entry.ref, text: entry.text, key: KEY, version: 2, meta: entry.meta });
      expect(stopped.disabled).toEqual({ reason: "expired basis", atMs: atMs + 2 });
      await reopened.runtime.shutdown();
      const third = await ready({ root: first.root, atMs: atMs + 3 });
      await third.runtime.memory.listScopes({ scopes: [OWNER] });
      const commit = third.host.storage.commit.bind(third.host.storage); let writes = 0;
      third.host.storage.commit = async request => { writes++; return commit(request); };
      expect(await third.runtime.memory.get(entry.ref)).toEqual(stopped);
      expect(await third.runtime.memory[action](entry.ref, "expired basis", condition(entry, "stop-expired"))).toEqual(stopped);
      expect((await third.task.memory.recall({ receiptId: `expired-${action}`, scopes: [OWNER] })).hits).toEqual([]);
      await expect(third.task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const { expiresAtMs: _expiry, ...withoutExpiry } = stopped.meta;
      for (const operation of [
        () => third.runtime.memory.resume(entry.ref, condition(stopped, "resume-expired")),
        () => third.runtime.memory.update(entry.ref, { text: "new body" }, condition(stopped, "edit-expired")),
        () => third.runtime.memory.setMeta(entry.ref, { ...stopped.meta, source: "manual" }, condition(stopped, "meta-expired")),
        () => third.runtime.memory.setMeta(entry.ref, withoutExpiry, condition(stopped, "clear-expiry")),
        () => third.runtime.memory.update(entry.ref, { text: "renewed body", meta: { ...stopped.meta, expiresAtMs: atMs + 100_000 } }, condition(stopped, "renew-expiry")),
        () => third.runtime.memory.write({ ...input("new keyed body"), mode: "replace", ref: entry.ref, key: KEY,
          ...condition(stopped, "replace-expired"), tags: [...stopped.tags], meta: stopped.meta }),
      ]) await expect(operation()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect((await persisted(third.runtime)).value).toMatchObject({ version: 2, meta: { expiresAtMs: atMs + 1 } });
      expect(await third.runtime.memory.get(entry.ref)).toEqual(stopped);
    });

    it("refuses clearing or extending the original expiry before a deactivation has happened", async () => {
      const first = await ready({ atMs: 1_900_000_000_000 });
      const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
      await first.runtime.shutdown();
      const current = await ready({ root: first.root, atMs: 1_900_000_000_002 });
      await current.runtime.memory.listScopes({ scopes: [OWNER] });
      const commit = current.host.storage.commit.bind(current.host.storage); let writes = 0;
      current.host.storage.commit = async request => { writes++; return commit(request); };
      const { expiresAtMs: _expiry, ...withoutExpiry } = entry.meta;
      await expect(current.runtime.memory.setMeta(entry.ref, withoutExpiry, condition(entry, "remove-expiry")))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(current.runtime.memory.update(entry.ref, { text: "renewed", meta: { ...entry.meta, expiresAtMs: 1_900_000_100_000 } }, condition(entry, "renew-expiry")))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0); expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
    });

    it.each(["disable"] as const)("keeps current save permission and CAS for expired %s", async (action) => {
      let allowed = true;
      const first = await ready({ atMs: 1_900_000_000_000 });
      const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
      await first.runtime.shutdown();
      const current = await ready({ root: first.root, atMs: 1_900_000_000_002,
        authorize: async request => request.action !== "write" || allowed });
      await current.runtime.memory.listScopes({ scopes: [OWNER] });
      const commit = current.host.storage.commit.bind(current.host.storage); let writes = 0;
      current.host.storage.commit = async request => { writes++; return commit(request); };
      allowed = false;
      await expect(current.runtime.memory[action](entry.ref, "expiry", condition(entry, "denied"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      allowed = true;
      const outsider = current.runtime.bindMemory({ consumer: "other-person", currentScene: "coding", purpose: "management" });
      await expect(outsider.memory[action](entry.ref, "expiry", condition(entry, "foreign"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(current.task.memory[action](entry.ref, "expiry", condition(entry, "task"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const aborted = new AbortController(); aborted.abort();
      await expect(current.runtime.memory[action](entry.ref, "expiry", { ...condition(entry, "cancelled"), signal: aborted.signal })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(writes).toBe(0); expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
      const stopped = await current.runtime.memory[action](entry.ref, "expiry", condition(entry, "allowed"));
      expect(writes).toBe(1);
      await expect(current.runtime.memory[action](entry.ref, "stale", condition(entry, "stale"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(writes).toBe(1); expect((await persisted(current.runtime)).value.version).toBe(stopped.version);
    });

    it.each(["cancel", "revoke"] as const)("rechecks %s at the final expired-disable commit guard", async (failure) => {
      let allowed = true;
      const first = await ready({ atMs: 1_900_000_000_000 });
      const entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: 1_900_000_000_001 } });
      await first.runtime.shutdown();
      let decided = false;
      const current = await ready({ root: first.root, atMs: 1_900_000_000_002, authorize: async request => { if (request.action === "write") decided = true; return allowed; } });
      await current.runtime.memory.listScopes({ scopes: [OWNER] });
      const controller = new AbortController(), clock = current.host.readClock.bind(current.host), commit = current.host.storage.commit.bind(current.host.storage);
      let writes = 0;
      // After the one App decision and before dispatch: only the commit fence can still stop it.
      current.host.readClock = async () => {
        const reading = await clock();
        if (decided) { decided = false; if (failure === "cancel") controller.abort(); else { allowed = false; current.revoke(); } }
        return reading;
      };
      current.host.storage.commit = async request => { writes++; return commit(request); };
      await expect(current.runtime.memory.disable(entry.ref, "expired", { ...condition(entry, "expired-final"), signal: controller.signal }))
        .rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0); allowed = true;
      expect(await current.runtime.memory.get(entry.ref)).toEqual(entry);
      expect((await persisted(current.runtime)).value.version).toBe(1);
    });

    it("disables without deleting the body, blocks task use and restores only by explicit resume", async () => {
      const { runtime, task } = await ready();
      const entry = await runtime.memory.write(input());
      const recall = await task.memory.recall({ receiptId: "memory-state-lifecycle-recall-1", scopes: [OWNER] });
      const disabled = await runtime.memory.disable(entry.ref, "person opted out", condition(entry, "disable"));
      expect(disabled).toMatchObject({ text: entry.text, tombstoned: false, version: 2, disabled: { reason: "person opted out" } });
      expect(disabled.status).toBe("disabled");
      expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
      await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(task.memory.getMany([entry.ref])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await task.memory.list(OWNER)).toEqual([]);
      expect((await task.memory.recall({ receiptId: "memory-state-lifecycle-recall-2", scopes: [OWNER] })).hits).toEqual([]);
      await expect(task.memory.toContextItems(recall, 1000)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const resumed = await runtime.memory.resume(entry.ref, condition(disabled, "resume"));
      expect(resumed.disabled).toBeUndefined();
      expect((await task.memory.get(entry.ref))?.text).toBe(entry.text);
    });

    // A replay must ask exactly what its first call asked, whatever the entry's state was before it: the operation keeps that state.
    it.each([
      { start: "active", action: "disable" },
      { start: "disabled", action: "disable" },
    ] as const)("MEM-20 a replayed $action of a $start memory asks the Authority its first question, before and after reopening", async ({ start, action }) => {
      const asked: MemoryAuthorizationRequest[] = [];
      const record = async (request: MemoryAuthorizationRequest) => { if (request.operation === "save") asked.push(request); return true; };
      const first = await ready({ authorize: record });
      const entry = await first.runtime.memory.write(input());
      const from = start === "active" ? entry : await first.runtime.memory.disable(entry.ref, "earlier", condition(entry, "earlier"));
      asked.length = 0;
      const stopped = await first.runtime.memory[action](entry.ref, "person opted out", condition(from, "stop"));
      const original = asked.splice(0);
      expect(original).toHaveLength(1);
      expect(original[0]).toMatchObject({ action: "write", operation: "save", origin: "app", scopes: [OWNER], refs: [entry.ref] });
      const replayedOn = async (runtime: Runtime) => {
        expect(await runtime.memory[action](entry.ref, "person opted out", condition(from, "stop"))).toEqual(stopped);
        const replay = asked.splice(0);
        expect(replay).toHaveLength(1);
        expect({ ...replay[0], context: undefined }).toEqual({ ...original[0], context: undefined });
      };
      await replayedOn(first.runtime);
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root, authorize: record });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      await replayedOn(reopened.runtime);
    });

    it("a stored disable written without its earlier status still replays", async () => {
      const first = await ready();
      const entry = await first.runtime.memory.write(input());
      const paused = await first.runtime.memory.disable(entry.ref, "review", condition(entry, "pause"));
      const { record: row, value } = await persisted(first.runtime);
      expect(value.lastOperation).toMatchObject({ kind: "disable", before: { status: "active" } });
      const { before: _before, ...older } = value.lastOperation;
      await hostRows(first.runtime).commit({ kind: "memories", id: row.id, expectedVersion: row.version,
        metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify({ ...value, lastOperation: older })) });
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.disable(entry.ref, "review", condition(entry, "pause"))).toEqual(paused);
    });

    it("keeps disabled across edits and keyed replacement, and reopens unchanged", async () => {
      const first = await ready();
      const entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
      const earlier = await first.runtime.memory.disable(entry.ref, "basis under review", condition(entry, "pause"));
      // Disabling again only replaces the reason; there is one switched-off state.
      const disabled = await first.runtime.memory.disable(entry.ref, "person opted out", condition(earlier, "disable"));
      expect(disabled.status).toBe("disabled");
      expect(disabled.disabled).toEqual({ reason: "person opted out", atMs: disabled.updatedAtMs });
      const edited = await first.runtime.memory.update(entry.ref, { text: "Use npm" }, condition(disabled, "edit"));
      const classified = await first.runtime.memory.setMeta(entry.ref, { ...edited.meta, source: "manual" }, condition(edited, "meta"));
      const replaced = await first.runtime.memory.write({ ...input("Use bun"), mode: "replace", ref: entry.ref, key: KEY,
        ...condition(classified, "replace"), tags: [], meta: classified.meta });
      for (const changed of [edited, classified, replaced]) {
        expect(changed.disabled).toEqual(disabled.disabled);
        expect(changed.status).toBe("disabled");
        expect(changed.ref).toEqual(entry.ref);
        expect(changed.key).toEqual(KEY);
      }
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.get(entry.ref)).toEqual(replaced);
      expect((await persisted(reopened.runtime)).record.metadata.shape).toBe(2);
      const resumed = await reopened.runtime.memory.resume(entry.ref, condition(replaced, "resume"));
      expect(resumed).toMatchObject({ version: 7, key: KEY, text: "Use bun", status: "active" });
      expect(resumed.disabled).toBeUndefined();
      expect((await reopened.task.memory.get(entry.ref))?.ref).toEqual(entry.ref);
    });

    it("filters each real state and freezes batch disable/resume without expanding to later records", async () => {
      const { runtime } = await ready();
      const a = await runtime.memory.write(input("Active A")), b = await runtime.memory.write(input("Active B"));
      const preview = await runtime.memory.preview({ ...OWNER, items: [
        { ref: a.ref, ...condition(a, "disable-a"), mutation: { kind: "disable", reason: "person decision" } },
      ] });
      const later = await runtime.memory.write(input("Later"));
      expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
      for (const [state, expected] of [["active", [b.ref, later.ref]], ["disabled", [a.ref]]] as const) {
        const page = await runtime.memory.page({ ...OWNER, filter: { states: [state] } });
        expect(page.items.map((entry) => entry.ref)).toEqual(expected);
        expect(page.total).toEqual({ kind: "exact", value: expected.length });
      }
      const disabled = (await runtime.memory.get(a.ref))!;
      const restore = await runtime.memory.preview({ ...OWNER, items: [{ ref: a.ref, ...condition(disabled, "resume-a"), mutation: { kind: "resume" } }] });
      expect((await runtime.memory.mutateBatch({ preview: restore })).results).toMatchObject([{ status: "completed", version: 3 }]);
      expect((await runtime.memory.page({ ...OWNER, filter: { states: ["disabled"] } })).total).toEqual({ kind: "exact", value: 0 });
    });

    it.each(["expiry", "revocation"] as const)("refuses resume after %s without changing the stored version", async (failure) => {
      let allowed = true;
      const { host, runtime } = await ready({ authorize: async () => allowed });
      const clock = host.readClock.bind(host); let now = (await clock()).wallTimeMs;
      host.readClock = async () => ({ ...await clock(), wallTimeMs: now });
      const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 60_000 } });
      const disabled = await runtime.memory.disable(entry.ref, "hold", condition(entry, "disable"));
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      if (failure === "expiry") now += 60_001; else allowed = false;
      await expect(runtime.memory.resume(entry.ref, condition(disabled, "resume"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      allowed = true;
      expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
      expect((await persisted(runtime)).value.version).toBe(2);
    });

    it("rejects an oversized reason before writing and freezes a valid reason in the record", async () => {
      const { runtime, host } = await ready(), entry = await runtime.memory.write(input());
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memory.disable(entry.ref, "x".repeat(32769), condition(entry, "invalid"))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(writes).toBe(0);
      expect(await runtime.memory.get(entry.ref)).toEqual(entry);
      const disabled = await runtime.memory.disable(entry.ref, "x".repeat(2001), condition(entry, "valid"));
      expect(Object.isFrozen(disabled.disabled)).toBe(true);
      expect(disabled.disabled?.reason).toHaveLength(2001);
    });

    it.each(["cancel", "revoke"] as const)("rechecks %s after asynchronous Registry preparation and before dispatch", async (failure) => {
      let allowed = true, armed = false, decided = false;
      const { runtime, host, revoke } = await ready({ authorize: async (request) => { if (armed && request.action === "write") decided = true; return allowed; } });
      const entry = await runtime.memory.write(input());
      const disabled = await runtime.memory.disable(entry.ref, "hold", condition(entry, "disable"));
      const controller = new AbortController(), clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage);
      let writes = 0;
      host.readClock = async () => {
        const reading = await clock();
        if (decided) { decided = false; if (failure === "cancel") controller.abort(); else { allowed = false; revoke(); } }
        return reading;
      };
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      armed = true;
      await expect(runtime.memory.resume(entry.ref, { ...condition(disabled, "resume"), signal: controller.signal }))
        .rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
      armed = false; expect(writes).toBe(0);
      allowed = true;
      expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
    });

    it("preserves the winning disable when an overlapping edit tries to commit its old version", async () => {
      const first = await ready(), entry = await first.runtime.memory.write(input());
      const second = await ready({ root: first.root });
      await second.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await second.runtime.memory.get(entry.ref)).toEqual(entry);
      let release!: () => void, arrive!: () => void;
      const waiting = new Promise<void>((resolve) => { release = resolve; });
      const reached = new Promise<void>((resolve) => { arrive = resolve; });
      const commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) { arrive(); await waiting; } return commit(request); };
      const stale = first.runtime.memory.update(entry.ref, { text: "stale body" }, condition(entry, "stale"));
      const rejected = expect(stale).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      let winner!: MemoryRecord;
      try { await reached; winner = await second.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable")); }
      finally { release(); }
      await rejected;
      await expect(second.runtime.memory.resume(entry.ref, condition(entry, "stale-resume"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.get(entry.ref)).toEqual(winner);
    });

    it("keeps an unknown committed disable, reopens to reconcile it, and does not repeat a completed resume", async () => {
      const first = await ready(), entry = await first.runtime.memory.write(input());
      const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
      let lost = false;
      first.host.storage.commit = async (request) => {
        const receipt = await commit(request);
        if (request.kind.endsWith("~memories")) { lost = true; throw new Error("Lost state receipt"); }
        return receipt;
      };
      first.host.storage.get = async (request) => { if (lost && request.kind.endsWith("~memories")) throw new Error("Reconciliation unavailable"); return get(request); };
      await expect(first.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"))).rejects.toThrow("Reconciliation unavailable");
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      const secondCommit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
      reopened.host.storage.commit = async (request) => { writes += 1; return secondCommit(request); };
      const disabled = await reopened.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"));
      expect(disabled).toMatchObject({ text: entry.text, version: 2, disabled: { reason: "person decision" } });
      expect(writes).toBe(0);
      await expect(reopened.runtime.memory.disable(entry.ref, "changed decision", condition(entry, "disable"))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const resumed = await reopened.runtime.memory.resume(entry.ref, condition(disabled, "resume"));
      expect(await reopened.runtime.memory.resume(entry.ref, condition(disabled, "resume"))).toEqual(resumed);
      expect(writes).toBe(1);
      await expect(reopened.runtime.memory.disable(entry.ref, "person decision", condition(entry, "disable"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    });

    it("reports a committed disable when cancellation arrives with its receipt", async () => {
      const { runtime, host } = await ready(), entry = await runtime.memory.write(input());
      const controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => {
        const receipt = await commit(request);
        if (request.kind.endsWith("~memories")) { writes += 1; controller.abort(); }
        return receipt;
      };
      const disabled = await runtime.memory.disable(entry.ref, "person decision", { ...condition(entry, "disable"), signal: controller.signal });
      expect(controller.signal.aborted).toBe(true);
      expect(writes).toBe(1);
      expect(await runtime.memory.get(entry.ref)).toEqual(disabled);
      expect((await persisted(runtime)).value).toMatchObject({ version: 2, disabled: { reason: "person decision" } });
    });

    it.each(["remove", "purge"] as const)("%s erases the disabled reason and cannot be resumed", async (action) => {
      const { runtime } = await ready();
      const entry = await runtime.memory.write(input("private body"));
      const disabled = await runtime.memory.disable(entry.ref, "private reason", condition(entry, "disable"));
      await runtime.memory[action](entry.ref, condition(disabled, action));
      expect(await runtime.memory.get(entry.ref)).toBeUndefined();
      await expect(runtime.memory.resume(entry.ref, { expectedVersion: 3, operationId: "resume-deleted" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });
      const row = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
      if (action === "purge") await expect(hostRows(runtime).readSecure({ kind: "memories", id: row.id })).rejects.toBeDefined();
      else {
        const { value } = await persisted(runtime);
        expect(value.disabled).toBeUndefined(); expect(value.tombstoned).toBe(true);
        expect(JSON.stringify(value)).not.toContain("private");
      }
    });

    it("skips a row this writer cannot read without rewriting it; the other rows still load", async () => {
      const first = await ready(), entry = await first.runtime.memory.write(input()), healthy = await first.runtime.memory.write(input("Healthy"));
      const record = (await hostRows(first.runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(entry.ref.id))!;
      const value = JSON.parse(new TextDecoder().decode(await hostRows(first.runtime).readSecure({ kind: "memories", id: record.id })));
      const written = await hostRows(first.runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: { ...record.metadata, shape: 99 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
      const reopened = await ready({ root: first.root }), commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
      reopened.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await reopened.runtime.memory.list(OWNER)).map((one) => one.ref.id)).toEqual([healthy.ref.id]);
      expect(writes).toBe(0);
      expect((await hostRows(reopened.runtime).get({ kind: "memories", id: record.id }))?.version).toBe(written.version);
    });
  });


  describe("explicit expired memory renewal", () => {
    it.each(["active", "disabled"] as const)("renews the original %s entry, preserves its fields and replays after restart", async (state) => {
      let now = 1_900_000_000_000;
      const first = await ready({ now: () => now });
      let entry = await first.runtime.memory.write({ ...input(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create",
        tags: ["original"], meta: { expiresAtMs: now + 1, source: "manual", basis: "explicit", approvedBy: { by: "person" } } });
      if (state !== "active") entry = await first.runtime.memory.disable(entry.ref, "person choice", condition(entry, "state"));
      now += 2;
      expect((await first.task.memory.recall({ receiptId: "before-renewal", scopes: [OWNER] })).hits).toEqual([]);
      const expiresAtMs = now + 1000, options = condition(entry, "renew");
      const renewed = await first.runtime.memory.renew(entry.ref, expiresAtMs, options);
      expect(renewed).toEqual({ ...entry, version: entry.version + 1, updatedAtMs: now, meta: { ...entry.meta, expiresAtMs } });
      if (state === "active") expect(await first.task.memory.get(entry.ref)).toEqual(renewed);
      else expect((await first.task.memory.recall({ receiptId: "after-renewal", scopes: [OWNER] })).hits).toEqual([]);
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root, now: () => now });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      const commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
      reopened.host.storage.commit = async request => { writes++; return commit(request); };
      expect(await reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).toEqual(renewed);
      await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs + 1, options)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(writes).toBe(0);
      expect(await reopened.runtime.memory.get(entry.ref)).toEqual(renewed);
      const stored = await persisted(reopened.runtime);
      expect(stored.record.metadata.shape).toBe(2);
      expect(stored.value.lastOperation).toMatchObject({ id: "renew", kind: "renew", expectedVersion: entry.version });
      now = expiresAtMs;
      await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
    });

    it("rejects invalid deadlines, live or timeless entries, task/foreign callers, current denial and batch renewal without writes", async () => {
      let now = 1_900_000_000_000, allowed = true;
      const { runtime, host, task } = await ready({ now: () => now, authorize: async () => allowed, maxTtlMs: 100 });
      const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
      const timelessContext = await ready({ now: () => now });
      const timeless = await timelessContext.runtime.memory.write(input("No expiry"));
      const timelessCommit = timelessContext.host.storage.commit.bind(timelessContext.host.storage); let timelessWrites = 0;
      timelessContext.host.storage.commit = async request => { timelessWrites++; return timelessCommit(request); };
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async request => { writes++; return commit(request); };
      await expect(runtime.memory.renew(entry.ref, now + 50, condition(entry, "still-live"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      now += 2;
      for (const expiry of [NaN, Infinity, -1, 1.5, null, "later"]) {
        await expect(runtime.memory.renew(entry.ref, expiry as number, condition(entry, "invalid"))).rejects.toBeDefined();
      }
      for (const expiry of [now, now - 1, now + 100]) {
        await expect(runtime.memory.renew(entry.ref, expiry, condition(entry, "out-of-policy"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      }
      await expect(timelessContext.runtime.memory.renew(timeless.ref, now + 50, condition(timeless, "no-original-expiry"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(task.memory.renew(entry.ref, now + 50, condition(entry, "task"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const foreign = runtime.bindMemory({ consumer: "other-person", currentScene: "coding", purpose: "management" });
      await expect(foreign.memory.renew(entry.ref, now + 50, condition(entry, "foreign"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      allowed = false;
      await expect(runtime.memory.renew(entry.ref, now + 50, condition(entry, "denied"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      allowed = true;
      await expect(runtime.memory.preview({ ...OWNER, items: [{ ref: entry.ref, ...condition(entry, "batch"),
        // @ts-expect-error Renewal is deliberately not a batch operation.
        mutation: { kind: "renew", expiresAtMs: now + 50 } }] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(writes).toBe(0); expect(await runtime.memory.get(entry.ref)).toEqual(entry);
      expect(timelessWrites).toBe(0); expect(await timelessContext.runtime.memory.get(timeless.ref)).toEqual(timeless);
      const renewed = await runtime.memory.renew(entry.ref, entry.createdAtMs + 100, condition(entry, "within-original-limit"));
      expect(renewed.createdAtMs).toBe(entry.createdAtMs);
      expect(renewed.meta.expiresAtMs).toBe(entry.createdAtMs + 100); expect(writes).toBe(1);
    });

    it.each(["cancel", "revoke", "expiry", "session"] as const)("rejects %s while the final renewal authorization waits", async failure => {
      let now = 1_900_000_000_000, allowed = true, armed = false, saveChecks = 0;
      let arrive!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
      const { runtime, host } = await ready({ now: () => now, authorize: async request => {
        if (armed && request.action === "write" && ++saveChecks === 1) { arrive(); await waiting; }
        return allowed;
      } });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
      now += 2;
      const expiresAtMs = now + 100, controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
      armed = true;
      const pending = manager.memory.renew(entry.ref, expiresAtMs, { ...condition(entry, "waiting"), signal: controller.signal });
      const rejected = expect(pending).rejects.toMatchObject({ code: failure === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
      try {
        await reached;
        if (failure === "cancel") controller.abort();
        else if (failure === "revoke") allowed = false;
        else if (failure === "expiry") now = expiresAtMs;
        else await session.archive();
      } finally { release(); }
      await rejected; allowed = true;
      expect(writes).toBe(0); expect(await manager.memory.get(entry.ref)).toEqual(entry);
      expect((await persisted(runtime)).value.version).toBe(1);
    });

    it("keeps the final synchronous grant check after the asynchronous renewal grant", async () => {
      let now = 1_900_000_000_000, allowed = true, armed = false, saveChecks = 0, waitClock = false;
      let arrive!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
      const { runtime, host, revoke } = await ready({ now: () => now, authorize: async request => {
        if (armed && request.action === "write" && ++saveChecks === 1) waitClock = true;
        return allowed;
      } });
      const entry = await runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
      now += 2;
      const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.readClock = async () => { const reading = await clock(); if (waitClock) { waitClock = false; arrive(); await waiting; } return reading; };
      host.storage.commit = async request => { writes++; return commit(request); };
      armed = true;
      const pending = runtime.memory.renew(entry.ref, now + 100, condition(entry, "final"));
      const rejected = expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      try { await reached; allowed = false; revoke(); } finally { release(); }
      await rejected;
      allowed = true; expect(writes).toBe(0);
      expect(await runtime.memory.get(entry.ref)).toEqual(entry); expect((await persisted(runtime)).value.version).toBe(1);
    });

    it("rejects Session archival during the final renewal clock wait with zero writes", async () => {
      let now = 1_900_000_000_000, armed = false, saveChecks = 0, waitClock = false;
      let arrive!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
      const { runtime, host } = await ready({ now: () => now, authorize: async request => {
        if (armed && request.action === "write" && ++saveChecks === 1) waitClock = true;
        return true;
      } });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
      now += 2;
      const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.readClock = async () => { const reading = await clock(); if (waitClock) { waitClock = false; arrive(); await waiting; } return reading; };
      host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
      armed = true;
      const outcome = manager.memory.renew(entry.ref, now + 100, condition(entry, "archive-after-session-check"))
        .then(value => ({ value }), error => ({ error }));
      try { await reached; await session.archive(); } finally { release(); }
      expect.soft(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      expect.soft(writes).toBe(0);
      expect.soft(await manager.memory.get(entry.ref)).toEqual(entry);
      expect((await persisted(runtime)).value.version).toBe(1);
    });

    it.each(["archive", "purge", "archive-restore", "failed-archive"] as const)("invalidates the renewal proof across another handle %s", async action => {
      let now = 1_900_000_000_000, armed = false, saveChecks = 0, clockReads = -1, waitClock = false;
      let arrive!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
      // Wait inside the commit guard's clock read, after it captured its Session proof.
      const { runtime, host } = await ready({ now: () => now, authorize: async request => {
        if (armed && request.action === "write" && ++saveChecks === 1) clockReads = 0;
        return true;
      } });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
      const other = (await runtime.sessions.open(session.ref))!;
      const preview = await other.previewPurge();
      now += 2;
      const clock = host.readClock.bind(host), commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.readClock = async () => {
        const reading = await clock();
        if (clockReads >= 0 && ++clockReads === 2) { clockReads = -1; waitClock = true; }
        if (waitClock) { waitClock = false; arrive(); await waiting; }
        return reading;
      };
      host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
      armed = true;
      const outcome = manager.memory.renew(entry.ref, now + 100, condition(entry, "archive-after-session-check"))
        .then(value => ({ value }), error => ({ error }));
      try {
        await reached;
        if (action === "purge") await other.purge(preview);
        else if (action === "failed-archive") {
          host.storage.commit = async request => { if (request.kind.endsWith("~sessions")) throw new Error("Session commit failed"); return commit(request); };
          await expect(other.archive()).rejects.toThrow("Session commit failed");
          host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
        } else {
          await other.archive();
          if (action === "archive-restore") await other.restore();
        }
      } finally { release(); }
      expect.soft(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      expect.soft(writes).toBe(0);
      if (action === "purge") await expect(manager.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      else expect.soft(await manager.memory.get(entry.ref)).toEqual(entry);
      expect((await persisted(runtime)).value.version).toBe(1);
      armed = false;
      if (action === "archive-restore" || action === "failed-archive") {
        expect((await manager.memory.renew(entry.ref, now + 100, condition(entry, "fresh-session-proof"))).version).toBe(2);
        expect(writes).toBe(1);
      }
    });

    it("does not renew across a different or ended Session and never reconstructs removed entries", async () => {
      let now = 1_900_000_000_000;
      const { runtime, host } = await ready({ now: () => now });
      const session = await runtime.sessions.create(), other = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const foreign = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: other.ref });
      const entry = await manager.memory.write({ ...input(), meta: { sessionRef: session.ref, expiresAtMs: now + 1 } });
      now += 2;
      await expect(foreign.memory.renew(entry.ref, now + 100, condition(entry, "foreign-session"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await session.archive();
      await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "archived"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await session.restore();
      await session.purge(await session.previewPurge());
      await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "purged-session"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const removed = await runtime.memory.remove(entry.ref, condition(entry, "remove"));
      // A mutation authorizes the purged Session's retained identity before inspecting its tombstone.
      // An unrelated tombstone independently retains the original not-found/no-reconstruction contract.
      const unrelated = await runtime.memory.write({ ...input("unrelated expired memory"), meta: { expiresAtMs: now + 1 } });
      now += 2;
      const unrelatedRemoved = await runtime.memory.remove(unrelated.ref, condition(unrelated, "remove-unrelated"));
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async request => { writes++; return commit(request); };
      await expect(runtime.memory.renew(entry.ref, now + 100, condition(removed, "removed"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await runtime.memory.get(entry.ref)).toBeUndefined();
      await expect(runtime.memory.renew(unrelated.ref, now + 100, condition(unrelatedRemoved, "removed-unrelated"))).rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });
      expect(await runtime.memory.get(unrelated.ref)).toBeUndefined(); expect(writes).toBe(0);
    });

    it("denies new renewal checks until every queued Session transition has settled", async () => {
      let now = 1_900_000_000_000;
      const { runtime, host } = await ready({ now: () => now });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const entry = await manager.memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
      now += 2;
      let firstArrive!: () => void, firstRelease!: () => void, secondArrive!: () => void, secondRelease!: () => void;
      const firstReached = new Promise<void>(resolve => { firstArrive = resolve; });
      const firstWait = new Promise<void>(resolve => { firstRelease = resolve; });
      const secondReached = new Promise<void>(resolve => { secondArrive = resolve; });
      const secondWait = new Promise<void>(resolve => { secondRelease = resolve; });
      const commit = host.storage.commit.bind(host.storage); let transitions = 0, writes = 0;
      host.storage.commit = async request => {
        if (request.kind.endsWith("~memories")) writes++;
        if (request.kind.endsWith("~sessions")) {
          if (++transitions === 1) { firstArrive(); await firstWait; throw new Error("First transition failed"); }
          secondArrive(); await secondWait;
        }
        return commit(request);
      };
      const first = session.archive().then(() => undefined, error => error);
      let second: Promise<void> | undefined;
      try {
        await firstReached;
        second = session.restore();
        await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "during-first"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        firstRelease();
        expect(await first).toMatchObject({ message: "First transition failed" });
        await secondReached;
        await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "during-second"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        expect(writes).toBe(0);
        expect((await persisted(runtime)).value.version).toBe(1);
      } finally { firstRelease(); secondRelease(); await second; }
      expect((await manager.memory.renew(entry.ref, now + 100, condition(entry, "after-transitions"))).version).toBe(2);
      expect(writes).toBe(1);
    });

    it("preserves standalone Session state observation through its public binding", async () => {
      const now = 1_900_000_000_000, { runtime } = await ready({ atMs: now });
      const session = await runtime.sessions.create();
      const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
      // The standalone store uses its public in-memory owner; Session state is read from real Node storage.
      const memory = createMemoryStore({ newId: () => "standalone-session-memory", now: async () => now,
        binding: { ...fixture.binding, context: { ...fixture.binding.context, sessionRef: session.ref },
          sessionState: async ref => (await runtime.sessions.open(ref))?.state } });
      const entry = await memory.write({ ...input(), meta: { sessionRef: session.ref } });
      expect(entry.version).toBe(1);
      const other = (await runtime.sessions.open(session.ref))!;
      await other.archive();
      await expect(memory.update(entry.ref, { text: "Must not persist" }, condition(entry, "standalone-archived")))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await memory.get(entry.ref)).toEqual(entry);
      await other.restore();
      const updated = await memory.update(entry.ref, { text: "After restore" }, condition(entry, "standalone-restored"));
      expect(updated).toMatchObject({ ref: entry.ref, version: 2, text: "After restore" });
      await other.purge(await other.previewPurge());
      await expect(memory.update(entry.ref, { text: "After purge" }, condition(updated, "standalone-purged")))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("observes completed Session changes after restart and from another Runtime without caching state", async () => {
      const now = 1_900_000_000_000, first = await ready({ atMs: now });
      const session = await first.runtime.sessions.create();
      const context = { consumer: "test-person", currentScene: "coding", purpose: "management" as const, sessionRef: session.ref };
      const entry = await first.runtime.bindMemory(context).memory.write({ ...input(), meta: { expiresAtMs: now + 1, sessionRef: session.ref } });
      await session.archive(); await first.runtime.shutdown();
      const second = await ready({ root: first.root, atMs: now + 2 });
      const manager = second.runtime.bindMemory(context);
      await manager.memory.listScopes({ scopes: [OWNER] });
      const commit = second.host.storage.commit.bind(second.host.storage); let writes = 0;
      second.host.storage.commit = async request => { if (request.kind.endsWith("~memories")) writes++; return commit(request); };
      await expect(manager.memory.renew(entry.ref, now + 100, condition(entry, "restarted-archived"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      const third = await ready({ root: first.root, atMs: now + 2 });
      const other = (await third.runtime.sessions.open(session.ref))!;
      await other.restore();
      const renewed = await manager.memory.renew(entry.ref, now + 100, condition(entry, "observed-restored"));
      expect(renewed.version).toBe(2); expect(writes).toBe(1);
      await other.purge(await other.previewPurge());
      const task = second.runtime.bindMemory({ ...context, consumer: "test-agent", purpose: "task" });
      await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(manager.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(1);
      await manager.memory.purge(entry.ref, condition(renewed, "management-delete-after-session"));
      expect(await manager.memory.get(entry.ref)).toBeUndefined();
    });

    it("reconciles a lost renewal receipt after restart without overwriting a later edit", async () => {
      let now = 1_900_000_000_000;
      const first = await ready({ now: () => now }), entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
      now += 2;
      const options = condition(entry, "lost-renewal"), expiresAtMs = now + 1000;
      const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage); let lost = false;
      first.host.storage.commit = async request => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) { lost = true; throw new Error("Lost renewal receipt"); } return receipt; };
      first.host.storage.get = async request => { if (lost && request.kind.endsWith("~memories")) throw new Error("Reconciliation unavailable"); return get(request); };
      await expect(first.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toThrow("Reconciliation unavailable");
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root, now: () => now });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      const retryCommit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
      reopened.host.storage.commit = async request => { writes++; return retryCommit(request); };
      const renewed = await reopened.runtime.memory.renew(entry.ref, expiresAtMs, options);
      expect(renewed).toMatchObject({ ref: entry.ref, version: 2, meta: { expiresAtMs } }); expect(writes).toBe(0);
      const edited = await reopened.runtime.memory.update(entry.ref, { text: "Later personal edit" }, condition(renewed, "later-edit"));
      await expect(reopened.runtime.memory.renew(entry.ref, expiresAtMs, options)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(writes).toBe(1); expect(await reopened.runtime.memory.get(entry.ref)).toEqual(edited);
    });

    it("keeps the winning CAS when two runtimes renew the same expired version", async () => {
      let now = 1_900_000_000_000;
      const first = await ready({ now: () => now }), entry = await first.runtime.memory.write({ ...input(), meta: { expiresAtMs: now + 1 } });
      now += 2;
      const second = await ready({ root: first.root, now: () => now }); await second.runtime.memory.listScopes({ scopes: [OWNER] });
      let arrive!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrive = resolve; }), waiting = new Promise<void>(resolve => { release = resolve; });
      const commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = async request => { if (request.kind.endsWith("~memories")) { arrive(); await waiting; } return commit(request); };
      const stale = first.runtime.memory.renew(entry.ref, now + 100, condition(entry, "first"));
      const rejected = expect(stale).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      let winner!: MemoryRecord;
      try { await reached; winner = await second.runtime.memory.renew(entry.ref, now + 200, condition(entry, "second")); }
      finally { release(); }
      await rejected;
      expect(await second.runtime.memory.get(entry.ref)).toEqual(winner);
    });
  });

  describe("MEM-10 & MEM-19: bounded revision history and restore", () => {
    it("retains bounded revisions, advances prunedThroughVersion, restores retained versions, and rejects pruned or missing versions", async () => {
      let now = 1_900_000_000_000;
      const first = await ready({ now: () => (now += 10), maxRevisionsPerEntry: 3 });
      const v1 = await first.runtime.memory.write({ ...input("v1 text"), tags: ["t1"], meta: { kind: "convention", source: "said", basis: "explicit" } });
      const v2 = await first.runtime.memory.update(v1.ref, { text: "v2 text" }, condition(v1, "to-v2"));
      const v3 = await first.runtime.memory.update(v1.ref, { text: "v3 text" }, condition(v2, "to-v3"));
      const v4 = await first.runtime.memory.update(v1.ref, { text: "v4 text" }, condition(v3, "to-v4"));

      const history = await first.runtime.memory.history(v1.ref);
      expect(history).toMatchObject({
        ref: v1.ref,
        scope: OWNER.scope,
        owner: OWNER.owner,
        currentVersion: 4,
        prunedThroughVersion: 1,
      });
      expect(history?.revisions.map((r) => ({ version: r.version, text: r.text }))).toEqual([
        { version: 2, text: "v2 text" },
        { version: 3, text: "v3 text" },
        { version: 4, text: "v4 text" },
      ]);

      await expect(first.task.memory.history(v1.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(first.runtime.memory.restore(v1.ref, { version: 1, ...condition(v4, "restore-pruned") }))
        .rejects.toMatchObject({ code: "MEMORY_REVISION_PRUNED" });
      await expect(first.runtime.memory.restore(v1.ref, { version: 5, ...condition(v4, "restore-missing") }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_FOUND" });

      const v5 = await first.runtime.memory.restore(v1.ref, { version: 2, note: "rollback to v2", ...condition(v4, "restore-v2") });
      expect(v5).toMatchObject({ ref: v1.ref, version: 5, text: "v2 text", tags: ["t1"] });

      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root, now: () => now, maxRevisionsPerEntry: 3 });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.restore(v1.ref, { version: 2, note: "rollback to v2", expectedVersion: 4, operationId: "restore-v2" }))
        .toEqual(v5);
      await expect(reopened.runtime.memory.restore(v1.ref, { version: 3, note: "rollback to v2", expectedVersion: 4, operationId: "restore-v2" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("preserves disabled state across restore, supports batch restore, and leaves zero historical body on remove or purge (MEM-19)", async () => {
      const { runtime } = await ready({ maxRevisionsPerEntry: 5 });
      const v1 = await runtime.memory.write(input("secret v1 body"));
      const v2 = await runtime.memory.update(v1.ref, { text: "secret v2 body" }, condition(v1, "edit-v2"));
      const v3 = await runtime.memory.disable(v1.ref, "hold", condition(v2, "disable-v3"));
      const preview = await runtime.memory.preview({
        ...OWNER,
        items: [{ ref: v1.ref, ...condition(v3, "batch-restore"), mutation: { kind: "restore", version: 1, note: "restore v1" } }],
      });
      const batch = await runtime.memory.mutateBatch({ preview });
      expect(batch.results).toMatchObject([{ status: "completed", version: 4 }]);
      const v4 = (await runtime.memory.get(v1.ref))!;
      expect(v4).toMatchObject({ version: 4, text: "secret v1 body", status: "disabled", disabled: v3.disabled });

      await runtime.memory.remove(v1.ref, condition(v4, "remove-v5"));
      expect(await runtime.memory.history(v1.ref)).toBeUndefined();
      const { value } = await persisted(runtime);
      expect(value.revisions).toBeUndefined();
      expect(value.prunedThroughVersion).toBeUndefined();
      expect(JSON.stringify(value)).not.toContain("secret v1 body");
      expect(JSON.stringify(value)).not.toContain("secret v2 body");
    });
  });
});
