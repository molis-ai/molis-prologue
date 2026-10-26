import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, type MemoryAuthorizationRequest, type MemoryEntry, type MemoryPolicyConfig, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.memory-read-throughput", appVersion: "0.1.0" };
const USER = { scope: "user" as const, owner: "alice" };
const PROJECT = { scope: "project" as const, owner: "alpha" };
const SCOPES = [USER, PROJECT] as const;
type NodeHost = ReturnType<typeof createNodeHost>;
type Observations = NonNullable<NodeHost["storage"]["readObservations"]>;
type Observed = NonNullable<Awaited<ReturnType<Observations["read"]>>>;
type Observation = Observed["observation"];
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: {
    version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }, { id: "assistant", label: "Assistant" }], default: ["coding"] },
    kinds: { values: [{ id: "habit", label: "Habit" }], default: "habit" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [],
    read: { modes: ["explicit", "task"] }, write: { classes: { scenes: ["coding", "assistant"] } } } } };
}

/** Transparent instrumentation: all observations and plaintext still come from the real Node Host. */
function observe(host: NodeHost) {
  const capability = host.storage.readObservations;
  if (capability === undefined) throw new Error("Node Host did not install read observations.");
  const original = new WeakMap<Observation, Observation>();
  const meter = { lists: 0, reads: 0, bodies: 0, directBodies: 0, metadataReads: 0, released: 0, liveBytes: 0,
    unchanged: [] as boolean[], onList: undefined as ((records: readonly Observed[]) => Promise<void>) | undefined,
    onRead: undefined as ((record: Observed | undefined) => Promise<void>) | undefined };
  const readSecure = host.storage.readSecure.bind(host.storage);
  host.storage.readSecure = async input => {
    if (input.kind.endsWith("~memories")) meter.directBodies += 1;
    return readSecure(input);
  };
  const unwrap = (value: Observation) => original.get(value) ?? value;
  const wrap = (value: Observed): Observed => {
    const observation = value.observation;
    let released = false;
    meter.liveBytes += observation.retainedBytes;
    meter.unchanged.push(value.unchanged);
    const watched: Observation = {
      retainedBytes: observation.retainedBytes,
      readSecure: async () => { meter.bodies += 1; return observation.readSecure(); },
      release: () => {
        if (!released) { released = true; meter.released += 1; meter.liveBytes -= observation.retainedBytes; }
        observation.release();
      },
    };
    original.set(watched, observation);
    return { ...value, observation: watched };
  };
  host.storage.readObservations = {
    read: async (input) => {
      const found = await capability.read({ ...input, ...(input.previous === undefined ? {} : { previous: unwrap(input.previous) }) });
      if (input.kind.endsWith("~memories")) {
        meter.reads += 1;
        const record = found === undefined ? undefined : wrap(found);
        await meter.onRead?.(record);
        return record;
      }
      return found;
    },
    list: async (input) => {
      const page = await capability.list({ ...input, ...(input.previous === undefined ? {} : {
        previous: input.previous.map((one) => ({ ...one, observation: unwrap(one.observation) })),
      }) });
      if (!input.kind.endsWith("~memories")) return page;
      meter.lists += 1;
      meter.metadataReads += page.cost.metadataReads;
      const records = page.records.map(wrap);
      await meter.onList?.(records);
      return { ...page, records };
    },
  };
  return meter;
}

async function ready(options: { root?: string; host?: NodeHost; maxBytes?: number; fallback?: boolean; defaultBudget?: boolean } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-read-throughput-"));
  if (!roots.includes(root)) roots.push(root);
  const host = options.host ?? createNodeHost({ storageRoot: root });
  if (options.fallback) delete host.storage.readObservations;
  const meter = options.fallback || options.host !== undefined ? undefined : observe(host);
  const state = { enabled: true, deniedIds: [] as string[], scenes: ["coding", "assistant"],
    beforeAuthorize: undefined as ((requests: readonly MemoryAuthorizationRequest[]) => Promise<void>) | undefined,
    beforeCurrent: undefined as ((requests: readonly MemoryAuthorizationRequest[]) => void) | undefined };
  const permitted = (requests: readonly MemoryAuthorizationRequest[]) => requests.every((request) => state.enabled
    && request.appId === APP.appId && !state.deniedIds.includes(request.target.ref.id)
    && SCOPES.some((scope) => scope.scope === request.target.scope && scope.owner === request.target.owner)
    && (request.target.classification?.scenes ?? []).every((scene) => state.scenes.includes(scene)));
  const runtime = await createRuntime({ app: APP, host,
    config: { memory: { ...policy(), ...(options.defaultBudget ? {} : { readCache: { maxBytes: options.maxBytes ?? 1024 * 1024 } }) } },
    memoryAuthority: {
      defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" },
      authorize: async (requests) => { await state.beforeAuthorize?.(requests); return permitted(requests); },
      assertCurrent: (requests) => {
        state.beforeCurrent?.(requests);
        if (!permitted(requests)) throw createPrologueError("MEMORY_SCOPE_DENIED", "The current test grant was withdrawn.");
      },
      authorizeManagement: async (request) => ({ allowed: state.enabled && request.appId === APP.appId
        && SCOPES.some((scope) => scope.scope === request.scope && scope.owner === request.owner) }),
      authorizeRecall: async (request) => ({ allowed: state.enabled && request.appId === APP.appId
        && request.scopes.every((target) => SCOPES.some((scope) => scope.scope === target.scope && scope.owner === target.owner)) }),
    },
  });
  runtimes.push(runtime);
  return { runtime, host, root, state, meter };
}
const write = (runtime: Runtime, text: string, scope = USER as typeof SCOPES[number]) => runtime.memory.write({ ...scope, text, origin: "person" });
const ids = (entries: readonly MemoryEntry[]) => entries.map((entry) => entry.ref.id);
const texts = (entries: readonly MemoryEntry[]) => entries.map((entry) => entry.text);
const list = (runtime: Runtime) => runtime.memory.listScopes({ scopes: SCOPES });

// These tests exercise public Runtime calls, real encrypted files, and actual Node observations.
describe("Memory 整集合读取与当前字节复用", () => {
  it("保留首次 scope 顺序和既有 held 顺序；去重不改变完整结果", async () => {
    const { runtime } = await ready();
    const first = await write(runtime, "user-first"), project = await write(runtime, "project", PROJECT), last = await write(runtime, "user-last");
    const oldUserOrder = ids(await runtime.memory.list(USER));
    expect(oldUserOrder).toEqual([first.ref.id, last.ref.id]);
    expect(ids(await runtime.memory.listScopes({ scopes: [PROJECT, USER, PROJECT, USER] })))
      .toEqual([project.ref.id, ...oldUserOrder]);
    expect(ids(await list(runtime))).toEqual([...oldUserOrder, project.ref.id]);
    expect(ids(await list(runtime))).toEqual([...oldUserOrder, project.ref.id]);
  });

  it("空集合与 resident 拒绝均零存储读取，输入在等待前快照", async () => {
    const { runtime, meter, state } = await ready();
    const entry = await write(runtime, "held");
    const before = [meter!.lists, meter!.reads];
    expect(await runtime.memory.listScopes({ scopes: [] })).toEqual([]);
    await expect(runtime.memory.listScopes({ scopes: [USER], readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect([meter!.lists, meter!.reads]).toEqual(before);
    const entered = deferred(), proceed = deferred();
    state.beforeAuthorize = async () => { state.beforeAuthorize = undefined; entered.resolve(); await proceed.promise; };
    const scopes = [{ ...USER }];
    const pending = runtime.memory.listScopes({ scopes });
    await entered.promise;
    scopes[0]!.owner = "someone-else";
    scopes.length = 0;
    proceed.resolve();
    expect(ids(await pending)).toEqual([entry.ref.id]);
  });

  it("冷读后连续三次暖读各有真实当前读取，并继承认证而不重解密", async () => {
    const { runtime, meter } = await ready();
    await write(runtime, "current body");
    expect(texts(await list(runtime))).toEqual(["current body"]);
    const bodies = meter!.bodies;
    expect(bodies).toBeGreaterThan(0);
    for (let round = 0; round < 3; round += 1) {
      const reads = meter!.metadataReads, observations = meter!.unchanged.length;
      expect(texts(await list(runtime))).toEqual(["current body"]);
      expect(meter!.metadataReads).toBeGreaterThan(reads);
      expect(meter!.unchanged.slice(observations)).toContain(true);
      expect(meter!.bodies).toBe(bodies);
    }
  });

  it("新记录与外部改动后的冷读均保留两次真实重读，稳定封套只解密一轮", async () => {
    const reader = await ready(), writer = await ready({ root: reader.root });
    const entry = await write(writer.runtime, "cold new record"), meter = reader.meter!;
    const readCurrent = async (text: string, version: number) => {
      const before = { lists: meter.lists, reads: meter.reads, metadata: meter.metadataReads,
        bodies: meter.bodies + meter.directBodies, observations: meter.unchanged.length };
      expect(await list(reader.runtime)).toMatchObject([{ ref: entry.ref, text, version }]);
      expect(meter.lists - before.lists).toBe(1);
      expect(meter.metadataReads - before.metadata).toBe(1);
      expect(meter.reads - before.reads).toBe(2);
      expect(meter.bodies + meter.directBodies - before.bodies).toBe(1);
      expect(meter.unchanged.slice(before.observations)).toEqual([false, true, true]);
    };
    await readCurrent("cold new record", 1);
    await writer.runtime.memory.update(entry.ref, { text: "external version two" }, { expectedVersion: 1, operationId: "cold-changed-record" });
    await readCurrent("external version two", 2);
  });

  it("authority 可改自己的深副本，最终授权仍核原始完整请求", async () => {
    const { runtime, state, root } = await ready();
    const first = await runtime.memory.write({ ...USER, text: "original user", origin: "person",
      meta: { appliesWhen: { plugins: ["review", "audit"], goals: ["g-1"] } } });
    const second = await write(runtime, "original project", PROJECT);
    await list(runtime);
    const supplied = { consumer: "manager", currentScene: "coding", purpose: "management" as const,
      facts: { plugins: ["review"] }, extra: { nested: { labels: ["original"] } } };
    const bound = runtime.bindMemory(supplied).memory;
    supplied.facts.plugins.push("caller-late"); supplied.extra.nested.labels.push("caller-late");
    let authorizations = 0, currentChecks = 0;
    state.beforeAuthorize = async requests => {
      authorizations += 1;
      expect(requests.map(request => request.target.ref.id)).toEqual([first.ref.id, second.ref.id]);
      const mutable = requests as unknown as { context: typeof supplied;
        target: { ref: { id: string }; classification: { scenes: string[] }; appliesWhen?: { plugins: string[]; goals: string[] } } }[];
      expect(mutable.map(request => request.context.extra.nested.labels)).toEqual([["original"], ["original"]]);
      mutable[0]!.context.consumer = "authority-local";
      mutable[0]!.context.currentScene = "assistant";
      mutable[0]!.context.facts.plugins.push("authority-local");
      mutable[0]!.context.extra.nested.labels.push("authority-local");
      mutable[0]!.target.ref.id = "authority-local-ref";
      mutable[0]!.target.classification.scenes.push("assistant");
      mutable[0]!.target.appliesWhen!.plugins[0] = "authority-local";
      mutable[0]!.target.appliesWhen!.goals.push("authority-local");
      expect(Object.hasOwn(mutable[1]!.target, "appliesWhen")).toBe(false);
      expect(mutable[1]!.context.consumer).toBe("manager");
      expect(mutable[1]!.context.currentScene).toBe("coding");
      expect(mutable[1]!.context.facts.plugins).toEqual(["review"]);
      expect(mutable[1]!.context.extra.nested.labels).toEqual(["original"]);
      expect(mutable[1]!.target.ref.id).toBe(second.ref.id);
      expect(mutable[1]!.target.classification.scenes).toEqual(["coding"]);
      await Promise.resolve();
      expect(mutable[0]!.target.ref.id).toBe("authority-local-ref");
      expect(mutable[0]!.context.extra.nested.labels).toEqual(["original", "authority-local"]);
    };
    state.beforeCurrent = requests => {
      currentChecks += 1;
      expect(requests.map(request => request.target.ref.id)).toEqual([first.ref.id, second.ref.id]);
      expect(Reflect.set(requests, "0", requests[1])).toBe(false);
      for (const request of requests) {
        const context = request.context as typeof supplied;
        expect(context).toEqual({ consumer: "manager", currentScene: "coding", purpose: "management",
          facts: { plugins: ["review"] }, extra: { nested: { labels: ["original"] } } });
        expect(request.target.classification?.scenes).toEqual(["coding"]);
        for (const key of ["key", "namespace", "sessionRef", "expiresAtMs"]) expect(Object.hasOwn(request.target, key)).toBe(false);
        if (request.target.ref.id === first.ref.id) {
          expect(request.target.appliesWhen).toEqual({ plugins: ["review", "audit"], goals: ["g-1"] });
          expect(Object.hasOwn(request.target.appliesWhen!, "fromMs")).toBe(false);
          expect(Reflect.set(request.target.appliesWhen!.plugins!, "0", "current-local")).toBe(false);
          expect(Reflect.set(request.target.appliesWhen!.goals!, "0", "current-local")).toBe(false);
        } else expect(Object.hasOwn(request.target, "appliesWhen")).toBe(false);
        expect(Reflect.set(request, "action", "delete")).toBe(false);
        expect(Reflect.set(request.target.ref, "id", "current-local-ref")).toBe(false);
        expect(Reflect.set(request.target.classification!.scenes, "0", "assistant")).toBe(false);
        expect(Reflect.set(context.extra.nested, "labels", ["current-local"])).toBe(false);
        expect(Reflect.set(context.extra.nested.labels, "0", "current-local")).toBe(false);
        expect(Reflect.set(context.facts.plugins, "0", "current-local")).toBe(false);
        expect(Object.isFrozen(context)).toBe(true);
        expect(Object.isFrozen(context.extra)).toBe(true);
        expect(Object.isFrozen(request.target)).toBe(true);
        expect(Object.isFrozen(request.target.classification?.scenes)).toBe(true);
      }
    };
    expect(ids(await bound.listScopes({ scopes: SCOPES }))).toEqual([first.ref.id, second.ref.id]);
    expect(authorizations).toBe(2);
    expect(currentChecks).toBe(3);
    state.beforeAuthorize = undefined; state.beforeCurrent = undefined;
    expect(texts(await bound.listScopes({ scopes: SCOPES }))).toEqual([first.text, second.text]);
    const reopened = await ready({ root });
    expect((await list(reopened.runtime)).find(entry => entry.ref.id === first.ref.id)?.meta.appliesWhen)
      .toEqual({ plugins: ["review", "audit"], goals: ["g-1"] });
  });

  it.each(["update", "remove", "same-domain-version"] as const)("首次重读后的授权等待中 %s，后续真实读取不能复用旧值", async change => {
    const reader = await ready();
    const entry = await write(reader.runtime, "before concurrent change");
    const writer = await ready({ root: reader.root, host: reader.host });
    await writer.runtime.memory.hydrate(SCOPES);
    const entered = deferred(), proceed = deferred(), meter = reader.meter!;
    const readsBefore = meter.reads;
    meter.onRead = async () => {
      meter.onRead = undefined;
      reader.state.beforeAuthorize = async () => {
        reader.state.beforeAuthorize = undefined; entered.resolve(); await proceed.promise;
      };
    };
    const pending = list(reader.runtime);
    await entered.promise;
    try {
      expect(meter.reads - readsBefore).toBe(1);
      if (change === "update") {
        await writer.runtime.memory.update(entry.ref, { text: "after concurrent change" }, { expectedVersion: 1, operationId: "between-observed-rereads" });
      } else if (change === "remove") {
        await writer.runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "remove-between-observed-rereads" });
      } else {
        const kind = readdirSync(join(reader.root, "records")).find(name => name.endsWith("~memories"))!;
        const record = (await writer.host.storage.list({ kind })).records[0]!;
        const body = JSON.parse(new TextDecoder().decode(await writer.host.storage.readSecure({ kind, id: record.id }))) as { text: string; version: number };
        expect(body.version).toBe(1);
        await writer.host.storage.commit({ kind, id: record.id, expectedVersion: record.version, metadata: record.metadata,
          secureBody: new TextEncoder().encode(JSON.stringify({ ...body, text: "after concurrent change" })) });
      }
    } finally { proceed.resolve(); }
    const result = await pending;
    expect(meter.reads - readsBefore).toBeGreaterThanOrEqual(2);
    if (change === "remove") expect(result).toEqual([]);
    else expect(result).toMatchObject([{ ref: entry.ref, text: "after concurrent change", version: change === "update" ? 2 : 1 }]);
    expect(await list(reader.runtime)).toEqual(result);
  });

  it("旧 seed 拒绝不会跳过另一 Host 已改为获准分类的当前条目", async () => {
    const first = await ready();
    const entry = await write(first.runtime, "reclassified");
    await list(first.runtime);
    const other = await ready({ root: first.root });
    await other.runtime.memory.hydrate(SCOPES);
    await other.runtime.memory.setMeta(entry.ref, { ...entry.meta, classification: { scenes: ["assistant"], lifecycle: "lasting" } },
      { expectedVersion: entry.version, operationId: "reclassify-from-other-host" });
    first.state.scenes = ["assistant"];
    expect(await list(first.runtime)).toMatchObject([{ ref: entry.ref, version: 2,
      meta: { classification: { scenes: ["assistant"], lifecycle: "lasting" } } }]);
  });

  it("首次单项拒绝只过滤该项；存储等待后最终撤权拒绝整批", async () => {
    const { runtime, state, meter } = await ready();
    const denied = await write(runtime, "denied"), allowed = await write(runtime, "allowed", PROJECT);
    await list(runtime);
    state.deniedIds = [denied.ref.id];
    expect(ids(await list(runtime))).toEqual([allowed.ref.id]);
    state.deniedIds = [];
    meter!.onList = async () => { meter!.onList = undefined; state.deniedIds = [allowed.ref.id]; };
    await expect(list(runtime)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(meter!.liveBytes).toBe(0);
    state.deniedIds = [];
    expect(ids(await list(runtime))).toEqual([denied.ref.id, allowed.ref.id]);
  });

  it("最终同步授权闭包在实际返回边界再执行，不能只依赖 Promise 内检查", async () => {
    const { runtime, state, meter } = await ready();
    await write(runtime, "final fence");
    await list(runtime);
    let finalChecks = 0;
    meter!.onList = async () => {
      meter!.onList = undefined;
      state.beforeCurrent = () => {
        finalChecks += 1;
        // checkCurrent checks once before resolving; the returned fence must check again.
        if (finalChecks === 2) state.enabled = false;
      };
    };
    await expect(list(runtime)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(finalChecks).toBe(2);
  });

  it("同 Host 两个 Runtime 与同根另一 Host 的编辑和删除均立即可见", async () => {
    const first = await ready();
    const entry = await write(first.runtime, "version one");
    await list(first.runtime);
    const shared = await ready({ root: first.root, host: first.host });
    await shared.runtime.memory.hydrate(SCOPES);
    await shared.runtime.memory.update(entry.ref, { text: "version two" }, { expectedVersion: 1, operationId: "shared-host-edit" });
    expect(await list(first.runtime)).toMatchObject([{ text: "version two", version: 2 }]);
    const other = await ready({ root: first.root });
    await other.runtime.memory.hydrate(SCOPES);
    await other.runtime.memory.remove(entry.ref, { expectedVersion: 2, operationId: "other-host-remove" });
    expect(await list(first.runtime)).toEqual([]);
    expect(first.meter!.liveBytes).toBe(0);
    await other.runtime.memory.purge(entry.ref, { expectedVersion: 3, operationId: "other-host-purge" });
    expect(await list(first.runtime)).toEqual([]);
  });

  it("同 version 密文遭改仍实际读盘并拒绝，绝不返回暖缓存正文", async () => {
    const { runtime, root } = await ready();
    await write(runtime, "authenticated body");
    await list(runtime);
    const directory = readdirSync(join(root, "records")).find((name) => name.endsWith("~memories"));
    expect(directory).toBeDefined();
    const file = join(root, "records", directory!, readdirSync(join(root, "records", directory!)).find((name) => name.endsWith(".json"))!);
    const envelope = JSON.parse(readFileSync(file, "utf8")) as { version: number; secure: { body: string } };
    const version = envelope.version, bytes = Buffer.from(envelope.secure.body, "base64");
    bytes[0] = bytes[0]! ^ 0xff;
    envelope.secure.body = bytes.toString("base64");
    writeFileSync(file, JSON.stringify(envelope));
    expect(JSON.parse(readFileSync(file, "utf8")).version).toBe(version);
    await expect(list(runtime)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
  });

  it("迟到 unchanged 不得复活本 owner 已清除的条目", async () => {
    const { runtime, meter } = await ready();
    const entry = await write(runtime, "must stay purged");
    await list(runtime);
    const captured = deferred(), proceed = deferred();
    meter!.onList = async (records) => {
      meter!.onList = undefined;
      expect(records.some((one) => one.unchanged)).toBe(true);
      captured.resolve(); await proceed.promise;
    };
    const pending = list(runtime);
    const outcome = pending.then(() => undefined, (error: unknown) => error);
    await captured.promise;
    await runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "purge-during-observation-remove" });
    await runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge-during-observation" });
    proceed.resolve();
    expect(await outcome).toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await list(runtime)).toEqual([]);
    const reopened = await ready({ root: roots[0]! });
    expect(await list(reopened.runtime)).toEqual([]);
  });

  it.each([0, 1])("预算 %s 仅回收证明，不裁结果、改变顺序或制造并发冲突", async (maxBytes) => {
    const { runtime, meter } = await ready({ maxBytes });
    const first = await write(runtime, "one"), second = await write(runtime, "two", PROJECT);
    const expected = [first.ref.id, second.ref.id];
    expect(ids(await list(runtime))).toEqual(expected);
    const bodies = meter!.bodies;
    const results = await Promise.all([list(runtime), list(runtime), list(runtime)]);
    expect(results.map(ids)).toEqual([expected, expected, expected]);
    expect(meter!.bodies).toBeGreaterThan(bodies);
    expect(meter!.released).toBeGreaterThan(0);
    expect(meter!.liveBytes).toBe(0);
  });

  it("shutdown 主动释放证明；共享 Host 上另一 Runtime 仍可继续读写", async () => {
    const first = await ready();
    const entry = await write(first.runtime, "shared host survives");
    await list(first.runtime);
    expect(first.meter!.liveBytes).toBeGreaterThan(0);
    const shared = await ready({ root: first.root, host: first.host });
    await first.runtime.shutdown();
    expect(first.meter!.liveBytes).toBe(0);
    expect(texts(await list(shared.runtime))).toEqual([entry.text]);
    const updated = await shared.runtime.memory.update(entry.ref, { text: "still writable" }, { expectedVersion: 1, operationId: "after-other-runtime-shutdown" });
    expect(updated.version).toBe(2);
    expect(texts(await list(shared.runtime))).toEqual(["still writable"]);
  });

  it("未配置预算沿模块默认不跨命令保留，完整集合仍可连续读取", async () => {
    const { runtime, meter } = await ready({ defaultBudget: true });
    await write(runtime, "default budget");
    expect(texts(await list(runtime))).toEqual(["default budget"]);
    const bodies = meter!.bodies;
    expect(texts(await list(runtime))).toEqual(["default budget"]);
    expect(meter!.bodies).toBeGreaterThan(bodies);
    expect(meter!.liveBytes).toBe(0);
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("拒绝非负安全整数以外的读取预算 %s", async (maxBytes) => {
    await expect(ready({ maxBytes })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("未装完整优化能力仍沿真实 Node 原读取保持整组语义", async () => {
    const { runtime } = await ready({ fallback: true });
    const first = await write(runtime, "fallback user"), second = await write(runtime, "fallback project", PROJECT);
    expect(ids(await runtime.memory.listScopes({ scopes: [PROJECT, USER, PROJECT] }))).toEqual([second.ref.id, first.ref.id]);
    expect(ids(await list(runtime))).toEqual([first.ref.id, second.ref.id]);
  });
});

describe("Node current-envelope observations", () => {
  function storage() {
    const root = mkdtempSync(join(tmpdir(), "prologue-storage-observations-")); roots.push(root);
    const host = createNodeHost({ storageRoot: root });
    return { root, host, reads: host.storage.readObservations!, address: { kind: "observations", id: "one" } };
  }
  it("snapshots each previous address once before validating its opaque proof", async () => {
    const { host, reads, address } = storage();
    await host.storage.commit({ ...address, expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("one") });
    await host.storage.commit({ ...address, id: "two", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("two") });
    const second = (await reads.read({ ...address, id: "two" }))!;
    await second.observation.readSecure();
    let accessed = 0;
    const previous = { get id() { accessed += 1; return accessed === 1 ? "one" : "two"; }, observation: second.observation };
    await expect(reads.list({ kind: address.kind, previous: [previous] })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect(accessed).toBe(1);
    second.observation.release();
  });
  it("uses the same captured kind for proof validation and the actual current page", async () => {
    const { host, reads, address } = storage();
    await host.storage.commit({ ...address, expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("original kind") });
    await host.storage.commit({ ...address, kind: "successor", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("other kind") });
    let accessed = 0;
    const page = await reads.list({ get kind() { accessed += 1; return accessed === 1 ? address.kind : "successor"; } });
    expect(page.records.map(one => one.record.kind)).toEqual([address.kind]);
    expect(accessed).toBe(1);
    for (const one of page.records) one.observation.release();
  });
  it("authenticates the captured envelope and rejects foreign, wrong-address, and forged proofs", async () => {
    const { root, host, reads, address } = storage();
    await host.storage.commit({ ...address, expectedVersion: 0, metadata: { nested: { value: "before" } }, secureBody: new TextEncoder().encode("before") });
    const original = (await reads.read(address))!;
    expect((await reads.read({ ...address, previous: original.observation }))!.unchanged).toBe(false);
    await host.storage.commit({ ...address, expectedVersion: 1, metadata: { nested: { value: "after" } }, secureBody: new TextEncoder().encode("after") });
    expect(new TextDecoder().decode(await original.observation.readSecure())).toBe("before");
    expect(original.record.metadata).toEqual({ nested: { value: "before" } });
    expect(Object.isFrozen(original.record.metadata)).toBe(true);
    expect(Object.isFrozen(original.record.metadata.nested)).toBe(true);
    await expect(reads.read({ ...address, id: "two", previous: original.observation })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    await expect(createNodeHost({ storageRoot: root }).storage.readObservations!.read({ ...address, previous: original.observation }))
      .rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    await expect(reads.read({ ...address, previous: { retainedBytes: 1, readSecure: async () => new Uint8Array(), release() {} } }))
      .rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    const changed = (await reads.read({ ...address, previous: original.observation }))!;
    expect(changed.unchanged).toBe(false);
    expect(new TextDecoder().decode(await changed.observation.readSecure())).toBe("after");
    changed.observation.release(); changed.observation.release(); original.observation.release();
    const released = (await reads.read({ ...address, previous: changed.observation }))!;
    expect(released.unchanged).toBe(false);
    expect(new TextDecoder().decode(await released.observation.readSecure())).toBe("after");
    released.observation.release();
  });
  it("compares raw bytes even when different bytes decode to identical UTF-8 metadata", async () => {
    const { root, host, reads, address } = storage();
    await host.storage.commit({ ...address, expectedVersion: 0, metadata: { marker: "x" }, secureBody: new TextEncoder().encode("body") });
    const file = join(root, "records", address.kind, `${address.id}.json`), bytes = readFileSync(file);
    const marker = bytes.indexOf(Buffer.from('"marker":"x"')) + '"marker":"'.length;
    expect(marker).toBeGreaterThan(0);
    bytes[marker] = 0xc0; writeFileSync(file, bytes);
    const first = (await reads.read(address))!;
    await first.observation.readSecure();
    const decoded = bytes.toString("utf8");
    bytes[marker] = 0xc1;
    expect(bytes.toString("utf8")).toBe(decoded);
    writeFileSync(file, bytes);
    const second = (await reads.read({ ...address, previous: first.observation }))!;
    expect(second.record.version).toBe(first.record.version);
    expect(second.record.metadata).toEqual(first.record.metadata);
    expect(second.unchanged).toBe(false);
    first.observation.release(); second.observation.release();
  });
});

describe("Memory observation failure and shutdown", () => {
  it.each(["same-facts", "creation-only"] as const)("第二次重读后的授权等待中 %s，保留原 creation 快照并独立处理 proof 回收", async change => {
    const { runtime, host, root, state, meter } = await ready();
    const request = { ...USER, text: "fixed canonical facts", origin: "person", idempotencyKey: "fixed-creation" };
    const written = await runtime.memory.write(request), original = await runtime.memory.get(written.ref);
    expect(original).toBeDefined();
    const kind = readdirSync(join(root, "records")).find(name => name.endsWith("~memories"))!;
    const record = (await host.storage.list({ kind })).records[0]!;
    const file = join(root, "records", kind, `${record.id}.json`);
    const envelope = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const body = JSON.parse(new TextDecoder().decode(await host.storage.readSecure({ kind, id: record.id }))) as { creationInput: string };
    expect(typeof body.creationInput).toBe("string");
    const entered = deferred(), proceed = deferred();
    let rereads = 0;
    meter!.onRead = async () => {
      rereads += 1;
      if (rereads !== 2) return;
      meter!.onRead = undefined;
      state.beforeAuthorize = async () => {
        state.beforeAuthorize = undefined; entered.resolve(); await proceed.promise;
      };
    };
    const reading = list(runtime);
    const outcome = reading.then(entries => ({ entries }), (error: unknown) => ({ error }));
    await entered.promise;
    let retained = 0;
    try {
      expect(rereads).toBe(2);
      const creationInput = change === "creation-only"
        ? JSON.stringify({ ...JSON.parse(body.creationInput), text: "different creation identity" }) : body.creationInput;
      await host.storage.commit({ kind, id: record.id, expectedVersion: record.version, metadata: record.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...body, creationInput })) });
      const sealed = JSON.parse(readFileSync(file, "utf8")) as { secure: unknown };
      // Keep every header/entry fact at its original value; the genuine Node seal
      // changes only private creationInput (or just ciphertext in the control).
      writeFileSync(file, JSON.stringify({ ...envelope, secure: sealed.secure }));
      expect(await host.storage.get({ kind, id: record.id })).toEqual(record);
      expect(JSON.parse(new TextDecoder().decode(await host.storage.readSecure({ kind, id: record.id }))))
        .toEqual({ ...body, creationInput });
      await runtime.memory.hydrate(SCOPES);
      // Public get preserves the exact entry object: an entry/at/version change
      // must not be the reason the creation-only case detects the conflict.
      expect(await runtime.memory.get(written.ref)).toBe(original);
      const released = meter!.released;
      expect(await list(runtime)).toEqual([original]);
      expect(meter!.released).toBeGreaterThan(released);
      retained = meter!.liveBytes;
      expect(retained).toBeGreaterThan(0);
    } finally { proceed.resolve(); }
    if (change === "creation-only") expect(await outcome).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
    else expect(await outcome).toEqual({ entries: [original] });
    // Failure cleanup must not release the concurrent query's replacement proof.
    expect(meter!.liveBytes).toBe(retained);
    expect(await list(runtime)).toEqual([original]);
    if (change === "creation-only") {
      await expect(runtime.memory.write(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } else expect(await runtime.memory.write(request)).toBe(original);
  });

  it("a delayed acknowledgement of the already observed same commit does not replace its canonical", async () => {
    const { runtime, host, state } = await ready();
    const entry = await write(runtime, "before acknowledged update"); await list(runtime);
    const committed = deferred(), acknowledge = deferred(), commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async input => {
      const result = await commit(input);
      if (input.kind.endsWith("~memories")) { committed.resolve(); await acknowledge.promise; }
      return result;
    };
    const writing = runtime.memory.update(entry.ref, { text: "already committed" }, { expectedVersion: 1, operationId: "late-ack" });
    await committed.promise;
    const entered = deferred(), proceed = deferred();
    let currentVersionChecks = 0;
    state.beforeAuthorize = async requests => {
      if (!requests.some(request => request.target.version === 2)) return;
      currentVersionChecks += 1;
      if (currentVersionChecks !== 3) return;
      state.beforeAuthorize = undefined; entered.resolve(); await proceed.promise;
    };
    const reading = list(runtime);
    await entered.promise;
    acknowledge.resolve(); await writing;
    proceed.resolve();
    expect(await reading).toMatchObject([{ text: "already committed", version: 2 }]);
  });
  it("fallback cancellation stops before dispatching the next scope list", async () => {
    const { runtime, host } = await ready({ fallback: true });
    await write(runtime, "first scope"); await write(runtime, "second scope", PROJECT);
    const entered = deferred(), proceed = deferred(), controller = new AbortController();
    const listing = host.storage.list.bind(host.storage); let calls = 0;
    host.storage.list = async input => {
      if (input.kind.endsWith("~memories")) {
        calls += 1;
        if (calls > 1) throw new Error("The cancelled reader dispatched another scope.");
        const page = await listing(input); entered.resolve(); await proceed.promise; return page;
      }
      return listing(input);
    };
    const reading = runtime.memory.listScopes({ scopes: SCOPES, readMode: "explicit", signal: controller.signal });
    await entered.promise; controller.abort(); proceed.resolve();
    await expect(reading).rejects.toMatchObject({ code: "CANCELLED" });
    expect(calls).toBe(1);
  });
  it("unchanged concurrent hydrate and read do not conflict with a zero-budget collection read", async () => {
    const { runtime, state } = await ready({ maxBytes: 0 });
    const first = await write(runtime, "stable user"), second = await write(runtime, "stable project", PROJECT);
    await list(runtime);
    const entered = deferred(), proceed = deferred();
    let authorizations = 0;
    state.beforeAuthorize = async () => {
      authorizations += 1;
      if (authorizations !== 3) return;
      state.beforeAuthorize = undefined;
      entered.resolve(); await proceed.promise;
    };
    const pending = list(runtime);
    await entered.promise;
    await Promise.all([runtime.memory.hydrate(SCOPES), runtime.memory.hydrate(SCOPES), runtime.memory.get(first.ref)]);
    proceed.resolve();
    expect(ids(await pending)).toEqual([first.ref.id, second.ref.id]);
    expect(ids(await list(runtime))).toEqual([first.ref.id, second.ref.id]);
  });
  it("a later real Node page cannot turn final withdrawal into a partial successful collection", async () => {
    const root = mkdtempSync(join(tmpdir(), "prologue-memory-observation-pages-"));
    const host = createNodeHost({ storageRoot: root }), source = host.storage.readObservations!;
    let pages = 0, withdraw: (() => void) | undefined;
    host.storage.readObservations = { read: source.read.bind(source), list: async input => {
      const page = await source.list({ ...input, limit: 1 });
      pages += 1;
      if (pages === 2) withdraw?.();
      return page;
    } };
    const { runtime, state } = await ready({ root, host });
    await write(runtime, "first page"); await write(runtime, "second page", PROJECT);
    expect((await list(runtime)).length).toBe(2);
    expect(pages).toBe(2);
    pages = 0; withdraw = () => { state.enabled = false; };
    await expect(list(runtime)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(pages).toBe(2);
  });
  it("does not pair an older returned body with a newer same-domain-version canonical after authorization waits", async () => {
    const { runtime, host, root, state } = await ready({ maxBytes: 0 });
    await write(runtime, "older body"); await list(runtime);
    const kind = readdirSync(join(root, "records")).find(name => name.endsWith("~memories"))!;
    const record = (await host.storage.list({ kind })).records[0]!;
    const body = JSON.parse(new TextDecoder().decode(await host.storage.readSecure({ kind, id: record.id }))) as { text: string; version: number };
    let authorizations = 0;
    state.beforeAuthorize = async () => {
      authorizations += 1;
      if (authorizations !== 3) return;
      state.beforeAuthorize = undefined;
      await host.storage.commit({ kind, id: record.id, expectedVersion: record.version, metadata: record.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...body, text: "new canonical, same domain version" })) });
      await runtime.memory.hydrate(SCOPES);
    };
    await expect(list(runtime)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await list(runtime)).toMatchObject([{ text: "new canonical, same domain version", version: body.version }]);
  });
  it("releases cancelled in-flight observations while retaining only previously adopted proofs", async () => {
    const { runtime, meter } = await ready();
    await write(runtime, "cancelled read"); await list(runtime);
    const retained = meter!.liveBytes, started = deferred(), finish = deferred(), controller = new AbortController();
    meter!.onList = async () => { started.resolve(); await finish.promise; };
    const reading = runtime.memory.listScopes({ scopes: SCOPES, readMode: "explicit", signal: controller.signal });
    await started.promise;
    controller.abort(); finish.resolve();
    await expect(reading).rejects.toMatchObject({ code: "CANCELLED" });
    expect(meter!.liveBytes).toBe(retained);
    meter!.onList = undefined;
    expect(texts(await list(runtime))).toEqual(["cancelled read"]);
  });
  it("does not retain a late read after Runtime shutdown releases its cache", async () => {
    const { runtime, meter } = await ready();
    await write(runtime, "closing read"); await list(runtime);
    const started = deferred(), finish = deferred();
    meter!.onList = async () => { started.resolve(); await finish.promise; };
    const reading = list(runtime);
    await started.promise;
    await runtime.shutdown(); finish.resolve();
    expect(texts(await reading)).toEqual(["closing read"]);
    expect(meter!.liveBytes).toBe(0);
  });
  it("an unknown write acknowledgement cannot make an old proof hide the committed version", async () => {
    const { runtime, host } = await ready();
    const entry = await write(runtime, "before unknown acknowledgement"); await list(runtime);
    const commit = host.storage.commit.bind(host.storage), get = host.storage.get.bind(host.storage);
    let writes = 0, lost = false;
    host.storage.get = async input => {
      if (lost && input.kind.endsWith("~memories")) throw createPrologueError("STORAGE_UNAVAILABLE", "Confirmation is temporarily unavailable.");
      return get(input);
    };
    host.storage.commit = async input => {
      const result = await commit(input);
      if (input.kind.endsWith("~memories")) { writes += 1; lost = true; throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The write acknowledgement was lost."); }
      return result;
    };
    await expect(runtime.memory.update(entry.ref, { text: "committed despite lost acknowledgement" }, { expectedVersion: 1, operationId: "lost-ack" }))
      .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    host.storage.get = get;
    expect(await list(runtime)).toMatchObject([{ text: "committed despite lost acknowledgement", version: 2 }]);
    expect(await runtime.memory.update(entry.ref, { text: "committed despite lost acknowledgement" }, { expectedVersion: 1, operationId: "lost-ack" }))
      .toMatchObject({ version: 2 });
    expect(writes).toBe(1);
  });
  it("a valid rolled-back envelope cannot downgrade a newer canonical already observed by this owner", async () => {
    const { runtime, root } = await ready();
    const entry = await write(runtime, "before rollback"); await list(runtime);
    const directory = readdirSync(join(root, "records")).find(name => name.endsWith("~memories"))!;
    const file = join(root, "records", directory, readdirSync(join(root, "records", directory)).find(name => name.endsWith(".json"))!);
    const original = readFileSync(file);
    await runtime.memory.update(entry.ref, { text: "newer observed canonical" }, { expectedVersion: 1, operationId: "before-rollback" });
    await list(runtime);
    writeFileSync(file, original);
    await expect(list(runtime)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });
});
