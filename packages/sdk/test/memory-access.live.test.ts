import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { createMemoryStore } from "./support/owners.js";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, beforeEach } from "vitest";
import {
  createLocalMemoryAuthority,
  isTerminalEventType,
  
  type MemoryAuthorizationRequest,
  type MemoryPolicyConfig,
  type Runtime,
  type VectorBackend,
  type MemoryAuthority,
  type MemoryMeta,
  type MemoryRecallFilter,
  type ModelEvent,
  type MemoryReadMode,
  type MemoryReadRestriction,
  type MemoryScope,
  type MemoryBatchItem,
  type MemoryRecord,
} from "../src/index.js";
import { exportMemories, importMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { createServer } from "node:http";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { AsyncLocalStorage } from "node:async_hooks";

describe("memory-access", () => {
  const OWNER = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  const indexedHosts: ReturnType<typeof createNodeHost>[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const host of indexedHosts.splice(0)) await host.closeStorage();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }, { id: "assistant", label: "Assistant" }], default: ["coding"] },
      kinds: { values: [{ id: "habit", label: "Habit" }], default: "habit" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" },
        { id: "temporary", label: "Temporary", retention: "expiry" }, { id: "conversation", label: "Conversation", retention: "session" }], default: "lasting" },
    }, matrix: { default: { actions: ["write", "approve", "read"], formation: [],
      read: { modes: ["explicit", "task"] }, write: { classes: { scenes: ["coding", "assistant"] } } } } };
  }
  async function ready(options: { indexed?: boolean; root?: string; appId?: string; policy?: MemoryPolicyConfig; noAuthority?: boolean; vector?: VectorBackend;
    onAuthorize?: (request: MemoryAuthorizationRequest) => Promise<void> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-access-"));
    if (!roots.includes(root)) roots.push(root);
    const appId = options.appId ?? "prologue.memory-access";
    const host = options.indexed ? createNodeHost({ storageRoot: root }) : withoutObservations(createNodeHost({ storageRoot: root }));
    if (options.indexed) indexedHosts.push(host);
    // Turning `enabled` off revokes every decision already handed out (their `revoked` signal aborts).
    let enabled = true, revocation = new AbortController();
    const grants = { scenes: ["coding", "assistant"],
      get enabled() { return enabled; },
      set enabled(value: boolean) { if (!value) revocation.abort(); else if (!enabled) revocation = new AbortController(); enabled = value; } };
    const requests: MemoryAuthorizationRequest[] = [];
    const runtime = await openForInspection({ app: { appId, appVersion: "0.1.0" }, host, ...(options.vector === undefined ? {} : { vectorRecall: options.vector }), config: { memory: options.policy ?? policy() },
      ...(options.noAuthority ? {} : { memoryAuthority: {
        defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" as const },
        authorize: async (request: MemoryAuthorizationRequest) => {
          requests.push(request);
          await options.onAuthorize?.(request);
          return { revoked: revocation.signal, allowed: grants.enabled && request.appId === appId
            && request.scopes.every((target) => [OWNER, { scope: "project", owner: "alpha" }].some((scope) => scope.scope === target.scope && scope.owner === target.owner))
            && grants.scenes.includes(request.context.currentScene)
            && (request.context.purpose === "management" ? request.context.consumer === "manager" : request.context.consumer === "agent" && request.action === "read") };
        },
      } }),
    });
    runtimes.push(runtime);
    return { runtime, host, root, grants, requests };
  }
  const task = (runtime: Runtime, currentScene: string) => runtime.bindMemory({ consumer: "agent", currentScene, purpose: "task" });
  const input = (text: string) => ({ ...OWNER, text, origin: "person" });

  // Public Runtime and real Node storage. No model or real user Home is involved.
  describe("分类与统一记忆访问门", () => {
    it("并行场景视图固定身份；分类跨重启保存且不同 App 隔离", async () => {
      const first = await ready();
      const coding = await first.runtime.memory.write(input("Use pnpm"));
      const assistant = await first.runtime.memory.write({ ...input("Prefer morning meetings"), meta: { classification: { scenes: ["assistant"], lifecycle: "lasting" } } });
      const views = await Promise.all([task(first.runtime, "coding").memory.list(OWNER), task(first.runtime, "assistant").memory.list(OWNER)]);
      expect(views.map((entries) => entries.map((entry) => entry.ref.id))).toEqual([[coding.ref.id], [assistant.ref.id]]);
      const again = await ready({ root: first.root });
      expect((await task(again.runtime, "assistant").memory.list(OWNER))[0]?.meta.classification).toEqual({ scenes: ["assistant"], lifecycle: "lasting" });
      const another = await ready({ root: first.root, appId: "prologue.other-taxonomy", policy: {
        ...policy(), taxonomy: { ...policy().taxonomy, kinds: { values: [{ id: "profile", label: "Profile" }], default: "profile" } },
      } });
      expect(await another.runtime.memory.list(OWNER)).toEqual([]);
      expect((await another.runtime.memory.write(input("My profile"))).meta.kind).toBe("profile");
      expect((await first.runtime.memory.list(OWNER)).map((entry) => entry.meta.kind)).toEqual(["habit", "habit"]);
    });

    it("一次 App 许可，同批同类仍逐身份走 SDK 规则；不同kind、scene和extra不借用前项许可，失败不污染下次读取", async () => {
      const base = policy();
      const configured: MemoryPolicyConfig = { ...base, taxonomy: { ...base.taxonomy,
        kinds: { values: [{ id: "habit", label: "Habit" }, { id: "fact", label: "Fact" }], default: "habit" },
        extra: [{ id: "region", label: "Region", cardinality: "one", values: [{ id: "east", label: "East" }, { id: "west", label: "West" }] }],
      }, matrix: { ...base.matrix, rows: [
        { id: "west-read-off", selector: { extra: { region: ["west"] } }, read: { modes: [] } },
        { id: "fact-explicit", selector: { kinds: ["fact"] }, read: { modes: ["explicit"] } },
      ] } };
      const { runtime, host, root, requests } = await ready({ policy: configured, indexed: true });
      const observations = host.storage.observations!.bind(host.storage); let pages = 0;
      host.storage.observations = kind => {
        const reader = observations(kind);
        return reader === undefined ? undefined : { ...reader, page: async query => { pages++; return reader.page(query); },
          ...(reader.pagePrefix === undefined ? {} : {
            pagePrefix: async query => { pages++; return reader.pagePrefix!(query); },
          }),
        };
      };
      const classified = (text: string, kind = "habit", region = "east", scene = "coding") => ({ ...input(text), meta: { kind,
        classification: { scenes: [scene], lifecycle: "lasting", extra: { region } } } });
      for (const text of ["East A", "East B", "East C"]) await runtime.memory.write(classified(text));
      const originals = await runtime.memory.list(OWNER), expected = originals.map(entry => entry.ref.id).sort();
      const reading = task(runtime, "coding").memory;
      requests.length = 0;
      expect((await reading.list(OWNER)).map(entry => entry.ref.id).sort()).toEqual(expected);
      expect(pages).toBeGreaterThan(0);
      // One decision for the whole list: no per-entry App call, no repeated rounds.
      expect(requests).toEqual([expect.objectContaining({ action: "read", operation: "read", origin: "model", scopes: [OWNER] })]);
      expect(requests[0]!.refs).toBeUndefined();
      // Use the actual indexed order: one differing final member must not borrow an earlier recipe.
      const target = originals.at(-1)!; let current = target;
      for (const [dimension, kind, region, scene] of [
        ["extra", "habit", "west", "coding"], ["kind", "fact", "east", "coding"], ["scene", "habit", "east", "assistant"],
      ] as const) {
        current = await runtime.memory.setMeta(current.ref, classified("", kind, region, scene).meta,
          { expectedVersion: current.version, operationId: `mixed-${dimension}` });
        const returned = await reading.list(OWNER);
        expect(returned.map(entry => entry.ref.id).sort()).toEqual(expected.filter(id => id !== target.ref.id));
        expect(Object.isFrozen(returned[0]?.meta.classification?.extra)).toBe(true);
        if (dimension === "kind") expect((await reading.get(current.ref, { readMode: "explicit" }))?.ref.id).toBe(current.ref.id);
        else await expect(reading.get(current.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        current = await runtime.memory.setMeta(current.ref, target.meta, { expectedVersion: current.version, operationId: `restore-${dimension}` });
        expect((await reading.list(OWNER)).map(entry => entry.ref.id).sort()).toEqual(expected);
      }
      await runtime.shutdown(); await host.closeStorage();
      for (const kinds of [
        [{ id: "habit", label: "Habit", enabled: false }, { id: "fact", label: "Fact" }],
        [{ id: "fact", label: "Fact" }],
      ]) {
        const reopened = await ready({ root, indexed: true, policy: { ...configured,
          taxonomy: { ...configured.taxonomy, kinds: { values: kinds, default: "fact" } } } });
        expect(await task(reopened.runtime, "coding").memory.list(OWNER)).toEqual([]);
        expect((await reopened.runtime.memory.list(OWNER)).map(entry => [entry.ref.id, entry.meta.kind]).sort()).toEqual(
          originals.map(entry => [entry.ref.id, entry.meta.kind]).sort());
        await reopened.runtime.shutdown(); await reopened.host.closeStorage();
      }
    });

    it("无 authority 时记忆明确不可用、零写入；task 不能保存、批准或读候选", async () => {
      const closed = await ready({ noAuthority: true });
      const commit = closed.host.storage.commit.bind(closed.host.storage); let writes = 0;
      closed.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(closed.runtime.memory.list(OWNER)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      await expect(closed.runtime.memory.write(input("blocked"))).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      await expect(closed.runtime.memoryCandidates.propose(input("blocked"), { expectedVersion: 0, operationId: "propose-79" })).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      await expect(task(closed.runtime, "coding").memory.recall({ receiptId: "closed", scopes: [OWNER] })).resolves.toMatchObject({ outcome: "unavailable" });
      expect(writes).toBe(0);
      const open = await ready();
      const candidate = await open.runtime.memoryCandidates.propose(input("Candidate"), { expectedVersion: 0, operationId: "propose-82" });
      const view = task(open.runtime, "coding");
      await expect(view.memory.write(input("blocked"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(view.candidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(view.candidates.accept(candidate.ref, { expectedVersion: 1, operationId: "no" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await open.runtime.memoryCandidates.get(candidate.ref))?.version).toBe(1);
      expect(await open.runtime.memory.list(OWNER)).toEqual([]);
    });

    it("显式本地授权只给预算时保留默认分类并按调用方的预算召回", async () => {
      const root = mkdtempSync(join(tmpdir(), "prologue-memory-budget-")); roots.push(root);
      const runtime = await openForInspection({ app: { appId: "prologue.memory-budget", appVersion: "0.1.0" },
        host: createNodeHost({ storageRoot: root }), memoryAuthority: createLocalMemoryAuthority(),
        config: { memory: { budgets: { maxItems: 1 } } } });
      runtimes.push(runtime);
      for (const text of ["amber one", "amber two"]) await runtime.memory.write(input(text));
      expect(await runtime.memory.list(OWNER)).toHaveLength(2);
      const recall = await task(runtime, "general").memory.recall({ receiptId: "small", text: "amber", scopes: [OWNER] });
      expect(recall.hits).toHaveLength(1);
    });

    it("App 显式传入 createLocalMemoryAuthority() 时，单用户本机记忆用默认分类开箱可用（读 explicit 与 task）", async () => {
      const root = mkdtempSync(join(tmpdir(), "prologue-memory-local-")); roots.push(root);
      const runtime = await openForInspection({ app: { appId: "prologue.memory-local", appVersion: "0.1.0" },
        host: withoutObservations(createNodeHost({ storageRoot: root })), memoryAuthority: createLocalMemoryAuthority() });
      runtimes.push(runtime);
      const written = await runtime.memory.write(input("Local user memory"));
      expect(written.meta).toMatchObject({ kind: "note", classification: { scenes: ["general"], lifecycle: "long-term" } });
      expect((await runtime.memory.list(OWNER)).map((entry) => entry.ref.id)).toEqual([written.ref.id]);
      const proposed = await runtime.memoryCandidates.propose(input("Local candidate"), { expectedVersion: 0, operationId: "local-propose" });
      expect((await runtime.memoryCandidates.accept(proposed.ref, { expectedVersion: 1, operationId: "local-accept" })).text).toBe("Local candidate");
      const reader = runtime.bindMemory({ consumer: "agent", currentScene: "general", purpose: "task" }).memory;
      expect((await reader.get(written.ref))?.text).toBe("Local user memory");
    });

    it("App 自带 authority 但不给分类时照旧：管理读可用、写入不可用，不套用默认分类", async () => {
      const root = mkdtempSync(join(tmpdir(), "prologue-memory-own-")); roots.push(root);
      const runtime = await openForInspection({ app: { appId: "prologue.memory-own", appVersion: "0.1.0" },
        host: withoutObservations(createNodeHost({ storageRoot: root })), memoryAuthority: {
          defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" }, authorize: async () => ({ allowed: true }) } });
      runtimes.push(runtime);
      expect(await runtime.memory.list(OWNER)).toEqual([]);
      await expect(runtime.memory.write(input("no taxonomy"))).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    });

    it("没有 observations 的 Host 上，读不了的新行不再用旧缓存正文出现在整范围读取里；点名读取报错", async () => {
      const { runtime } = await ready();
      const stale = await runtime.memory.write(input("Old cached body")), healthy = await runtime.memory.write(input("Healthy"));
      expect((await runtime.memory.list(OWNER)).map((entry) => entry.ref.id).sort()).toEqual([stale.ref.id, healthy.ref.id].sort());
      const record = (await hostRows(runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(stale.ref.id))!;
      const body = await hostRows(runtime).readSecure({ kind: "memories", id: record.id });
      await hostRows(runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version, metadata: { ...record.metadata, shape: 99 }, secureBody: body });
      expect((await runtime.memory.list(OWNER)).map((entry) => entry.ref.id)).toEqual([healthy.ref.id]);
      expect((await task(runtime, "coding").memory.listScopes({ scopes: [OWNER] })).map((entry) => entry.ref.id)).toEqual([healthy.ref.id]);
      await expect(runtime.memory.get(stale.ref)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    });

    it("整范围读取里形状坏的单行（适用条件、候选状态）单独跳过；点名读取仍报错", async () => {
      const { runtime } = await ready();
      const bad = await runtime.memory.write({ ...input("Bad applicability"), meta: { appliesWhen: { tags: { plugins: ["editor"] } } } });
      const good = await runtime.memory.write(input("Good"));
      const record = (await hostRows(runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(bad.ref.id))!;
      const value = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: record.id })));
      await hostRows(runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version, metadata: record.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...value, meta: { ...value.meta, appliesWhen: { tags: { plugins: "editor" } } } })) });
      const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", facts: { tags: { plugins: ["editor"] } } }).memory;
      expect((await reader.list(OWNER)).map((entry) => entry.ref.id)).toEqual([good.ref.id]);
      await expect(reader.get(bad.ref)).rejects.toBeInstanceOf(TypeError);
      const broken = await runtime.memoryCandidates.propose(input("Broken candidate"), { expectedVersion: 0, operationId: "broken" });
      const kept = await runtime.memoryCandidates.propose(input("Kept candidate"), { expectedVersion: 0, operationId: "kept" });
      const row = (await hostRows(runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(broken.ref.id))!;
      const raw = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: row.id })));
      await hostRows(runtime).commit({ kind: "memories", id: row.id, expectedVersion: row.version, metadata: row.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...raw, status: "accepted" })) });
      expect((await runtime.memoryCandidates.list(OWNER)).map((one) => one.ref.id)).toEqual([kept.ref.id]);
      await expect(runtime.memoryCandidates.get(broken.ref)).rejects.toBeDefined();
    });

    it("保存需要当前 App 许可；未知分类不写，错误不能留下候选", async () => {
      const { runtime, host, grants } = await ready();
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      grants.enabled = false;
      await expect(runtime.memory.write({ ...input("Both"), meta: { classification: { scenes: ["coding", "assistant"], lifecycle: "lasting" } } }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      grants.enabled = true;
      await expect(runtime.memoryCandidates.propose({ ...input("Unknown"), meta: { classification: { scenes: ["unknown"], lifecycle: "lasting" } } }, { expectedVersion: 0, operationId: "propose-98" }))
        .rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
      expect(writes).toBe(0);
    });

    it("Registry 异步准备期间撤权，首次检查已通过仍零目标写；已返回结果不能再注入", async () => {
      const { runtime, host, grants } = await ready();
      const entry = await runtime.memory.write(input("Before"));
      const recalled = await task(runtime, "coding").memory.recall({ receiptId: "memory-access-recall-1", scopes: [OWNER] });
      const get = host.storage.get.bind(host.storage), commit = host.storage.commit.bind(host.storage);
      let armed = true, writes = 0;
      host.storage.get = async (request) => {
        const result = await get(request);
        if (armed && request.kind.endsWith("~memories")) { armed = false; grants.enabled = false; }
        return result;
      };
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memory.update(entry.ref, { text: "After" }, { expectedVersion: 1, operationId: "revoke" }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      await expect(task(runtime, "coding").memory.toContextItems(recalled, 1000)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      grants.enabled = true;
      expect(await runtime.memory.get(entry.ref)).toMatchObject({ text: "Before", version: 1 });
    });

    function onMemoryPages(host: ReturnType<typeof createNodeHost>, visit: () => Promise<void>) {
      const list = host.storage.list.bind(host.storage);
      host.storage.list = async request => {
        if (!request.kind.endsWith("~memories")) return list(request);
        await visit();
        return list({ ...request, limit: 1 });
      };
      const observe = host.storage.observations?.bind(host.storage);
      if (observe) host.storage.observations = kind => {
        const reader = observe(kind);
        if (!reader || !kind.endsWith("~memories")) return reader;
        return { ...reader,
          page: async query => { await visit(); return reader.page({ ...query, limit: 1 }); },
          ...(reader.pagePrefix && { pagePrefix: async query => { await visit(); return reader.pagePrefix!({ ...query, limit: 1 }); } }),
        };
      };
    }

    it.each([false, true])("管理扫描第二页时第一行绑定的会话被清除，不返回旧页正文 indexed=%s", async indexed => {
      const { runtime, host } = await ready({ indexed });
      const session = await runtime.sessions.create();
      const { memory } = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const expiresAtMs = (await host.readClock()).wallTimeMs + 60_000;
      for (const text of ["earlier", "later"]) await memory.write({ ...input(text),
        meta: { classification: { scenes: ["coding"], lifecycle: "conversation" }, expiresAtMs } });
      const preview = await session.previewPurge();
      let pages = 0;
      onMemoryPages(host, async () => {
        if (++pages === 2) await session.purge(preview);
      });
      await expect(memory.page({ ...OWNER, limit: 2 })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(pages).toBeGreaterThanOrEqual(2);
    });

    it.each([false, true])("跨作用域列表读取第二个范围时，第一行已被删除 indexed=%s", async indexed => {
      const { runtime, host } = await ready({ indexed });
      const entry = await runtime.memory.write(input("removed while reading"));
      let pages = 0;
      onMemoryPages(host, async () => {
        if (++pages === 2) await runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "during-read" });
      });
      await expect(runtime.memory.listScopes({ scopes: [OWNER, { scope: "project", owner: "alpha" }] }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(pages).toBeGreaterThanOrEqual(2);
    });

    it("停用分类的当前 grant 即时阻止旧视图；Session归档暂停、恢复不续期、清除终止", async () => {
      const { runtime, host, grants } = await ready();
      const session = await runtime.sessions.create();
      const management = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const reading = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref });
      const now = (await host.readClock()).wallTimeMs;
      const entry = await management.memory.write({ ...input("Session habit"), meta: { classification: { scenes: ["coding"], lifecycle: "conversation" }, expiresAtMs: now + 60_000 } });
      expect(entry.meta.sessionRef).toEqual(session.ref);
      expect((await reading.memory.get(entry.ref))?.text).toBe("Session habit");
      grants.scenes = [];
      await expect(reading.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      grants.scenes = ["coding", "assistant"];
      await session.archive();
      await expect(reading.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await session.restore();
      expect((await reading.memory.get(entry.ref))?.meta.expiresAtMs).toBe(now + 60_000);
      await session.purge(await session.previewPurge());
      await expect(reading.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(management.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("expiry必须显式提供，到期由Host时间决定，query.atMs不能倒退；管理仍能删除", async () => {
      const { runtime, host } = await ready();
      await expect(runtime.memory.write({ ...input("Missing expiry"), meta: { classification: { scenes: ["coding"], lifecycle: "temporary" } } }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const clock = await host.readClock();
      const entry = await runtime.memory.write({ ...input("Expires"), meta: { classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: clock.wallTimeMs + 10_000 } });
      host.readClock = async () => ({ ...clock, wallTimeMs: clock.wallTimeMs + 20_000 });
      await expect(task(runtime, "coding").memory.recall({ receiptId: "caller-clock-rejected", scopes: [OWNER], atMs: 0 } as never))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect((await task(runtime, "coding").memory.recall({ receiptId: "memory-access-recall-2", scopes: [OWNER] })).hits).toEqual([]);
      expect((await runtime.memory.get(entry.ref))?.text).toBe("Expires");
      await runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "expired-delete" });
      expect(await runtime.memory.get(entry.ref)).toBeUndefined();
    });

    it("删除墓碑保留分类命名空间身份，不保留正文；撤权后的物理清除被拒", async () => {
      const { runtime, host, grants, requests } = await ready();
      const entry = await runtime.memory.write({ ...input("Private text"), meta: { namespace: "private", evidence: [{ kind: "said", text: "Private evidence" }] } });
      await runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "remove" });
      grants.enabled = false;
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect(requests.at(-1)).toMatchObject({ action: "write", operation: "delete", scopes: [OWNER], refs: [entry.ref] });
      expect(JSON.stringify(requests.at(-1))).not.toContain("Private");
      const row = (await hostRows(runtime).list({ kind: "memories" })).records[0]!;
      const body = new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "memories", id: row.id }));
      expect(body).not.toContain("Private");
      expect(JSON.parse(body).deletedIdentity.namespace).toBe("private");
      grants.enabled = true;
      await runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge" });
      await expect(hostRows(runtime).readSecure({ kind: "memories", id: row.id })).rejects.toBeDefined();
    });

    it("候选批准两侧动作均为accept，重试撤权不会漏出已提交正文；导入导出走相同门", async () => {
      const { runtime, requests, grants } = await ready();
      const candidate = await runtime.memoryCandidates.propose(input("Approved habit"), { expectedVersion: 0, operationId: "propose-180" });
      requests.length = 0;
      const accepted = await runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
      const approvals = requests.filter((request) => request.action === "approve");
      // One record, one decision: the approval names the candidate itself, which becomes the active record.
      expect(approvals.map((request) => (request.refs ?? []).map((ref) => ref.id))).toEqual([[candidate.ref.id]]);
      expect(accepted).toMatchObject({ ref: candidate.ref, status: "active", version: 2 });
      expect(approvals.every((request) => request.operation === "accept" && request.origin === "app")).toBe(true);
      expect(requests.some((request) => request.action === "write")).toBe(false);
      const pack = await exportMemories({ store: runtime.memory, scopes: [OWNER], ownerMapping: {} });
      grants.enabled = false;
      await expect(runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(exportMemories({ store: runtime.memory, scopes: [OWNER], ownerMapping: {} })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(importMemories({ store: runtime.memory, pack: { ...pack, entries: [{ ...pack.entries[0]!, text: "Other" }] }, operationId: "import" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      grants.enabled = true;
      expect((await runtime.memory.list(OWNER)).map((entry) => entry.ref.id)).toEqual([accepted.ref.id]);
    });

    it("旧未分类条目不补默认；管理也受匹配矩阵deny，off保留合法管理", async () => {
      const first = await ready();
      const entry = await first.runtime.memory.write(input("Legacy"));
      const row = (await hostRows(first.runtime).list({ kind: "memories" })).records[0]!;
      const value = JSON.parse(new TextDecoder().decode(await hostRows(first.runtime).readSecure({ kind: "memories", id: row.id })));
      await hostRows(first.runtime).commit({ kind: "memories", id: row.id, expectedVersion: row.version,
        metadata: { ...row.metadata, shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify({ ...value, meta: {} })) });
      expect((await first.runtime.memory.get(entry.ref))?.meta).toEqual({});
      expect(await task(first.runtime, "coding").memory.list(OWNER)).toEqual([]);
      const deniedPolicy = policy();
      const denied = await ready({ root: first.root, policy: { ...deniedPolicy, matrix: { ...deniedPolicy.matrix,
        rows: [{ id: "deny-management", selector: { consumers: ["manager"] }, deniedActions: ["read", "write"] }] } } });
      await expect(denied.runtime.memory.get(entry.ref, OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      // Deletion is never a matrix action; only the App authority can refuse it.
      const off = await ready({ root: first.root, policy: { ...policy(), preset: "off" } });
      expect((await off.runtime.memory.list(OWNER))[0]?.meta).toEqual({});
      await off.runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "allowed" });
      expect(await off.runtime.memory.list(OWNER)).toEqual([]);
    });
    it("整批上下文先求交预算、去重，再跳过过大项；正文只能来自canonical行", async () => {
      const config = policy();
      const { runtime } = await ready({ policy: { ...config, taxonomy: { ...config.taxonomy,
        kinds: { values: [{ id: "habit", label: "Habit" }, { id: "brief", label: "Brief" }], default: "habit" } },
        matrix: { ...config.matrix, rows: [{ id: "brief-budget", selector: { kinds: ["brief"] }, budgets: { maxItems: 1, maxChars: 3 } }] } } });
      const large = await runtime.memory.write(input("12345"));
      const short = await runtime.memory.write({ scope: "project", owner: "alpha", text: "ok", origin: "canonical", meta: { kind: "brief" } });
      const extra = await runtime.memory.write({ ...input("yo"), meta: { kind: "brief" } });
      const result = { readMode: "task" as const, vectorised: false, segmentation: "given" as const, hits: [large, short, short, extra].map((entry) => ({
        entry: { ...entry, text: "FORGED", origin: "forged" }, score: 1, by: "keyword" as const,
      })) };
      expect(await task(runtime, "coding").memory.toContextItems(result, 1000)).toEqual([
        { ref: short.ref, version: 1, text: "ok", origin: "canonical", budgetTokens: 2048 },
      ]);
    });

    it("矩阵选择keyword不会调用已装vector；vector只接获授权的对应分类", async () => {
      const config = policy(); let calls = 0; const supplied: string[][] = [];
      const { runtime } = await ready({ policy: { ...config, taxonomy: { ...config.taxonomy,
        kinds: { values: [{ id: "habit", label: "Habit" }, { id: "brief", label: "Brief" }], default: "habit" } },
        matrix: { default: { ...config.matrix.default, read: { modes: ["task", "explicit"], algorithm: "keyword" } },
          rows: [{ id: "semantic-brief", selector: { kinds: ["brief"] }, read: { algorithm: "vector" } }] } },
        vector: (_query, entries) => { calls += 1; supplied.push(entries.map((entry) => entry.meta.kind!)); return entries.map((entry) => ({ entry, score: 1, by: "keyword" })); },
      });
      await runtime.memory.write(input("Use pnpm"));
      expect((await task(runtime, "coding").memory.recall({ receiptId: "memory-access-recall-3", scopes: [OWNER], text: "pnpm" })).vectorised).toBe(false);
      expect(calls).toBe(0);
      const brief = await runtime.memory.write({ ...input("Semantic content"), meta: { kind: "brief" } });
      const result = await task(runtime, "coding").memory.recall({ receiptId: "memory-access-recall-4", scopes: [OWNER], text: "pnpm" });
      expect(calls).toBe(1); expect(supplied).toEqual([["brief"]]);
      expect(result.hits.find((hit) => hit.entry.ref.id === brief.ref.id)?.by).toBe("vector");
      expect(result.vectorised).toBe(true);
    });

    it("返回值不能改写嵌套分类；同文不同分类候选各自管理", async () => {
      const { runtime } = await ready();
      const entry = await runtime.memory.write(input("Immutable"));
      expect(() => (entry.meta.classification!.scenes as string[]).push("assistant")).toThrow();
      const coding = await runtime.memoryCandidates.propose(input("Same words"), { expectedVersion: 0, operationId: "propose-253" });
      const assistant = await runtime.memoryCandidates.propose({ ...input("Same words"), meta: { classification: { scenes: ["assistant"], lifecycle: "lasting" } } }, { expectedVersion: 0, operationId: "propose-254" });
      expect(assistant.ref).not.toEqual(coding.ref);
      expect(() => (coding.meta.classification!.scenes as string[]).push("assistant")).toThrow();
      expect((await runtime.memoryCandidates.get(coding.ref))?.meta.classification?.scenes).toEqual(["coding"]);
    });

    it("异步许可等待内到期：读取拒绝，最终提交guard拒绝且正文和版本不变", async () => {
      let now = 1_000_000, expireRead = false, expireSave = false, writes = 0, saveChecks = 0;
      const { runtime, host } = await ready({ onAuthorize: async (request) => {
        if (request.action === "read" && expireRead) now = 1_001_001;
        if (request.action === "write" && expireSave) { saveChecks += 1; now = 1_002_001; }
      } });
      const clock = await host.readClock(); host.readClock = async () => ({ ...clock, wallTimeMs: now });
      const expiring = await runtime.memory.write({ ...input("Expires during authority"), meta: { classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: 1_001_000 } });
      expireRead = true;
      await expect(task(runtime, "coding").memory.get(expiring.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expireRead = false;
      const updating = await runtime.memory.write({ ...input("Before"), meta: { classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: 1_002_000 } });
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) writes += 1; return commit(request); };
      expireSave = true;
      await expect(runtime.memory.update(updating.ref, { text: "After" }, { expectedVersion: 1, operationId: "expire-during-save" }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expireSave = false;
      // One App decision for the update; its commit fence reuses it and still sees the expiry.
      expect(saveChecks).toBe(1); expect(writes).toBe(0);
      expect(await runtime.memory.get(updating.ref)).toMatchObject({ text: "Before", version: 1 });
    });

    it("授权等待内Session归档，不能返回之前通过生命周期检查的正文", async () => {
      let archive: (() => Promise<void>) | undefined;
      const { runtime } = await ready({ onAuthorize: async (request) => {
        if (request.action === "read" && archive !== undefined) { const change = archive; archive = undefined; await change(); }
      } });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref });
      const entry = await manager.memory.write({ ...input("Session body"), meta: { classification: { scenes: ["coding"], lifecycle: "conversation" } } });
      archive = () => session.archive();
      const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref });
      await expect(reader.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await runtime.sessions.open(session.ref))?.state).toBe("archived");
    });

    it("indexed list 的唯一许可等待内到期或Session归档，该条按 SDK 规则单独剔除", async () => {
      for (const mode of ["expiry", "session"] as const) {
        let change: (() => Promise<void>) | undefined, readChecks = 0, now = 1_000_000;
        const { runtime, host } = await ready({ indexed: true, onAuthorize: async request => {
          if (request.action === "read" && change !== undefined && ++readChecks === 1) await change();
        } });
        const clock = await host.readClock();
        host.readClock = async () => ({ ...clock, wallTimeMs: now });
        const session = await runtime.sessions.create();
        const manager = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref }).memory;
        const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref }).memory;
        const entry = await manager.write({ ...input("Current until final authority"), meta: {
          classification: { scenes: ["coding"], lifecycle: mode === "expiry" ? "temporary" : "conversation" },
          expiresAtMs: 1_001_000,
        } });
        change = async () => { await Promise.resolve(); if (mode === "expiry") now = 1_001_001; else await session.archive(); };
        expect(await reader.list(OWNER)).toEqual([]);
        expect(readChecks).toBe(1);
        expect(await manager.get(entry.ref)).toEqual(entry);
        if (mode === "session") expect((await runtime.sessions.open(session.ref))?.state).toBe("archived");
      }
    });

    it("App 收到封闭只读请求：只有身份与上下文，没有正文、分类或证据", async () => {
      const seen: MemoryAuthorizationRequest[] = [];
      const { runtime } = await ready({ onAuthorize: async request => { seen.push(request); } });
      const session = await runtime.sessions.create();
      const manager = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref }).memory;
      const entry = await manager.write({ ...input("Secret body text"), meta: {
        classification: { scenes: ["coding"], lifecycle: "conversation" }, appliesWhen: { tags: { plugins: ["editor"] } }, evidence: [{ kind: "said", text: "Evidence text" }],
      } });
      const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref, facts: { tags: { plugins: ["editor"] } } }).memory;
      seen.length = 0;
      expect(await reader.get(entry.ref)).toEqual(entry);
      expect(seen).toHaveLength(1);
      const [request] = seen;
      expect(Object.keys(request!).sort()).toEqual(["action", "appId", "context", "operation", "origin", "refs", "scopes"]);
      expect(request).toMatchObject({ action: "read", operation: "read", origin: "model", scopes: [OWNER], refs: [entry.ref],
        context: { consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref, facts: { tags: { plugins: ["editor"] } } } });
      expect(Object.isFrozen(request)).toBe(true);
      expect(Object.isFrozen(request!.context.facts!.tags!.plugins)).toBe(true);
      expect(JSON.stringify(request)).not.toMatch(/Secret|Evidence|conversation/);
    });

    it("App 策略异常原样抛出，下一次调用重新询问而不缓存许可", async () => {
      const failure = new TypeError("authority failed");
      let fail = false, calls = 0;
      const { runtime } = await ready({ onAuthorize: async () => { calls += 1; if (fail) throw failure; } });
      const entry = await runtime.memory.write(input("Authority exceptions are not grants"));
      const reader = task(runtime, "coding").memory;
      fail = true; calls = 0;
      await expect(reader.list(OWNER)).rejects.toBe(failure);
      expect(calls).toBe(1);
      fail = false;
      expect(await reader.list(OWNER)).toEqual([entry]);
      expect(calls).toBe(2);
    });

    it("提议许可不能代替批准许可：接受或合并被拒时零写入，仍可删除", async () => {
      let denyFormal = false;
      const { runtime, host, grants } = await ready({ onAuthorize: async (request) => {
        // A permission service may allow proposals and still refuse approvals.
        grants.enabled = !(denyFormal && request.action === "approve");
      } });
      const target = await runtime.memory.write(input("Target"));
      const create = await runtime.memoryCandidates.propose(input("Candidate create"), { expectedVersion: 0, operationId: "propose-301" });
      const merge = await runtime.memoryCandidates.propose(input("Candidate merge"), { expectedVersion: 0, operationId: "propose-302" });
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      denyFormal = true;
      await expect(runtime.memoryCandidates.accept(create.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(runtime.memoryCandidates.merge(merge, { ref: target.ref, expectedVersion: 1, change: { text: "After" } },
        { by: "person" }, { expectedVersion: 1, operationId: "merge" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect((await runtime.memoryCandidates.get(create.ref))?.version).toBe(1);
      expect((await runtime.memoryCandidates.get(merge.ref))?.version).toBe(1);
      await runtime.memory.remove(create.ref, { expectedVersion: 1, operationId: "discard-create" });
      await runtime.memory.remove(merge.ref, { expectedVersion: 1, operationId: "discard-merge" });
      expect((await runtime.memory.list(OWNER)).map((entry) => entry.text)).toEqual(["Target"]);
    });

    it("持久重读等待内撤权，不能返回首次许可时读到的正文", async () => {
      const { runtime, host, grants } = await ready();
      const entry = await runtime.memory.write(input("Restricted body"));
      const get = host.storage.get.bind(host.storage); let armed = true;
      host.storage.get = async (request) => {
        const result = await get(request);
        if (armed && request.kind.endsWith("~memories")) { armed = false; grants.enabled = false; }
        return result;
      };
      await expect(task(runtime, "coding").memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(grants.enabled).toBe(false);
    });

    it("候选授权等待内状态改变则冲突，被清除则不返回旧正文", async () => {
      for (const purge of [false, true]) {
        let entered!: () => void, release!: () => void, armed = false, candidateId = "";
        const started = new Promise<void>((resolve) => { entered = resolve; });
        const blocked = new Promise<void>((resolve) => { release = resolve; });
        const { runtime } = await ready({ onAuthorize: async (request) => {
          if (armed && request.operation === "manage-read" && (request.refs ?? []).some((ref) => ref.id === candidateId)) {
            armed = false; entered(); await blocked;
          }
        } });
        const candidate = await runtime.memoryCandidates.propose(input("Deleted candidate body"), { expectedVersion: 0, operationId: "propose-340" });
        candidateId = candidate.ref.id; armed = true;
        const reading = runtime.memoryCandidates.get(candidate.ref);
        const observed = reading.then((value) => ({ value }), (error: unknown) => ({ error }));
        await started;
        await runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard" });
        if (purge) await runtime.memory.purge(candidate.ref, { expectedVersion: 2, operationId: "purge" });
        release();
        // Removed or purged meanwhile: the old body is never returned.
        expect(await observed).toEqual({ value: undefined });
        expect(await runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
      }
    });

    it("recall limit拒绝负数和非安全整数，不能借slice负索引越过矩阵预算", async () => {
      const config = policy();
      const { runtime } = await ready({ policy: { ...config, matrix: { default: { ...config.matrix.default, budgets: { maxItems: 1 } } } } });
      for (const text of ["One", "Two", "Three"]) await runtime.memory.write(input(text));
      const reader = task(runtime, "coding").memory;
      for (const limit of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        await expect(reader.recall({ receiptId: "memory-access-recall-5", scopes: [OWNER], limits: { maxItems: limit } })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      }
      expect((await reader.recall({ receiptId: "memory-access-recall-6", scopes: [OWNER], limits: { maxItems: 0 } })).hits).toHaveLength(0);
      expect((await reader.recall({ receiptId: "memory-access-recall-7", scopes: [OWNER], limits: { maxItems: 20 } })).hits).toHaveLength(1);
    });

    it("迟到的持久读取和hydrate不得降回本owner已提交的新版本或恢复已清除正文", async () => {
      for (const mode of ["get-update", "get-purge", "hydrate-update"] as const) {
        const { runtime, host } = await ready();
        const entry = await runtime.memory.write(input("Old body"));
        let entered!: () => void, release!: () => void;
        const started = new Promise<void>((resolve) => { entered = resolve; });
        const blocked = new Promise<void>((resolve) => { release = resolve; });
        const get = host.storage.get.bind(host.storage); let armed = true;
        host.storage.get = async (request) => {
          const value = await get(request);
          // The old metadata and secure body are already a consistent snapshot.
          // Delay its response until the same owner commits v2.
          if (armed && request.kind.endsWith("~memories")) { armed = false; entered(); await blocked; }
          return value;
        };
        const reading = mode === "hydrate-update" ? runtime.memory.listScopes({ scopes: [OWNER] }) : runtime.memory.get(entry.ref);
        const observed = reading.then((value) => ({ value }), (error: unknown) => ({ error }));
        await started;
        if (mode === "get-purge") await runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "purge" });
        else await runtime.memory.update(entry.ref, { text: "New body" }, { expectedVersion: 1, operationId: "update" });
        release();
        expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
        const current = await runtime.memory.get(entry.ref);
        if (mode === "get-purge") expect(current).toBeUndefined();
        else expect(current).toMatchObject({ version: 2, text: "New body" });
      }
    });

    it("集合读取的唯一许可等待内撤权：所有读取和跨范围导出拒绝", async () => {
      for (const mode of ["getMany", "list", "recall", "context", "candidate-list", "export"] as const) {
        let armed = false;
        const { runtime, grants } = await ready({ onAuthorize: async (request) => {
          if (armed && request.action === "read") { armed = false; grants.enabled = false; }
        } });
        const first = await runtime.memory.write(input("First body"));
        const second = await runtime.memory.write({ ...input("Second body"), ...(mode === "export" ? { scope: "project", owner: "alpha" } : {}) });
        await runtime.memoryCandidates.propose(input("First candidate"), { expectedVersion: 0, operationId: "propose-408" });
        await runtime.memoryCandidates.propose(input("Second candidate"), { expectedVersion: 0, operationId: "propose-409" });
        const reader = task(runtime, "coding").memory;
        const recalled = await reader.recall({ receiptId: "memory-access-recall-8", scopes: [OWNER] });
        armed = true;
        const reading = mode === "getMany" ? reader.getMany([first.ref, second.ref])
          : mode === "list" ? reader.list(OWNER)
          : mode === "recall" ? reader.recall({ receiptId: "memory-access-recall-9", scopes: [OWNER] })
          : mode === "context" ? reader.toContextItems(recalled, 1000)
          : mode === "candidate-list" ? runtime.memoryCandidates.list(OWNER)
          : exportMemories({ store: runtime.memory, scopes: [OWNER, { scope: "project", owner: "alpha" }], ownerMapping: {} });
        await expect(reading).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        expect(grants.enabled).toBe(false);
      }
    });

    it("getMany 去重并省略缺失，授权等待内前项改变则整批失败", async () => {
      let change: (() => Promise<unknown>) | undefined, secondId: string | undefined;
      const { runtime } = await ready({ onAuthorize: async (request) => {
        if (request.action === "read" && (request.refs ?? []).some((ref) => ref.id === secondId) && change !== undefined) {
          const work = change; change = undefined; await work();
        }
      } });
      const first = await runtime.memory.write(input("First"));
      const second = await runtime.memory.write(input("Second"));
      const missing = await runtime.memory.write(input("Removed"));
      await runtime.memory.purge(missing.ref, { expectedVersion: 1, operationId: "purge" });
      const reader = task(runtime, "coding").memory;
      expect((await reader.getMany([first.ref, first.ref, missing.ref, second.ref])).map((entry) => entry.ref.id)).toEqual([first.ref.id, second.ref.id]);
      secondId = second.ref.id;
      change = () => runtime.memory.update(first.ref, { text: "Changed" }, { expectedVersion: 1, operationId: "change-during-batch" });
      await expect(reader.getMany([first.ref, second.ref])).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect((await runtime.memory.get(first.ref))?.text).toBe("Changed");
    });

    it("正式创建和修改的迟到写回执不得降低该owner已观察的新版本", async () => {
      for (const mode of ["create", "update"] as const) {
        const first = await ready();
        const original = mode === "update" ? await first.runtime.memory.write(input("Original")) : undefined;
        let entered!: () => void, release!: () => void, armed = true;
        const started = new Promise<void>((resolve) => { entered = resolve; });
        const blocked = new Promise<void>((resolve) => { release = resolve; });
        const commit = first.host.storage.commit.bind(first.host.storage);
        first.host.storage.commit = async (request) => {
          const receipt = await commit(request);
          if (armed && request.kind.endsWith("~memories")) { armed = false; entered(); await blocked; }
          return receipt;
        };
        const pending = original === undefined ? first.runtime.memory.write(input("Committed"))
          : first.runtime.memory.update(original.ref, { text: "Committed" }, { expectedVersion: 1, operationId: "first-update" });
        const observed = pending.then((value) => ({ value }), (error: unknown) => ({ error }));
        await started;
        const second = await ready({ root: first.root });
        const committed = (await second.runtime.memory.list(OWNER))[0]!;
        const newer = await second.runtime.memory.update(committed.ref, { text: "Newer" }, { expectedVersion: committed.version, operationId: "second-update" });
        await first.runtime.memory.listScopes({ scopes: [OWNER] });
        expect(await first.runtime.memory.get(newer.ref)).toMatchObject({ text: "Newer", version: newer.version });
        release();
        expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
        expect(await first.runtime.memory.get(newer.ref)).toMatchObject({ text: "Newer", version: newer.version });
      }
    });

    it("授权等待内到期由 SDK 在许可之后判定；App 收到的请求冻结，改不动 canonical 期限", async () => {
      let now = 1000, readChecks = 0, frozen = false;
      const { runtime, host } = await ready({ onAuthorize: async (request) => {
        if (request.action === "read" && request.context.purpose === "task" && ++readChecks === 1) {
          now = 2001;
          frozen = Object.isFrozen(request);
        }
      } });
      const clock = await host.readClock(); host.readClock = async () => ({ ...clock, wallTimeMs: now });
      const entry = await runtime.memory.write({ ...input("Expires"), meta: {
        classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: 2000,
      } });
      await expect(task(runtime, "coding").memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(readChecks).toBe(1); expect(frozen).toBe(true);
      expect((await runtime.memory.get(entry.ref))?.meta.expiresAtMs).toBe(2000);
    });

    it("首次写入回执迟到前已观察他方清除，不能返回或重新缓存被清除正文", async () => {
      for (const observeBy of ["get", "hydrate"] as const) {
        const first = await ready();
        let entered!: () => void, release!: () => void, armed = true;
        const started = new Promise<void>((resolve) => { entered = resolve; });
        const blocked = new Promise<void>((resolve) => { release = resolve; });
        const commit = first.host.storage.commit.bind(first.host.storage);
        first.host.storage.commit = async (request) => {
          const receipt = await commit(request);
          if (armed && request.kind.endsWith("~memories")) { armed = false; entered(); await blocked; }
          return receipt;
        };
        const pending = first.runtime.memory.write(input("Purged before receipt"));
        const observed = pending.then((value) => ({ value }), (error: unknown) => ({ error }));
        await started;
        const second = await ready({ root: first.root });
        const committed = (await second.runtime.memory.list(OWNER))[0]!;
        await first.runtime.memory.listScopes({ scopes: [OWNER] });
        expect((await first.runtime.memory.get(committed.ref))?.version).toBe(1);
        await second.runtime.memory.purge(committed.ref, { expectedVersion: 1, operationId: "purge-before-receipt" });
        if (observeBy === "get") expect(await first.runtime.memory.get(committed.ref)).toBeUndefined();
        else await first.runtime.memory.listScopes({ scopes: [OWNER] });
        release();
        expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
        expect(await first.runtime.memory.get(committed.ref)).toBeUndefined();
        expect(await second.runtime.memory.list(OWNER)).toEqual([]);
      }
    });

  });
});

describe("memory-unclassified-read", () => {
  const APP = { appId: "unclassified.read", appVersion: "1.0.0" }, SCOPE = { scope: "app" as const, owner: APP.appId };
  const MANAGER = { consumer: "person", currentScene: "coding", purpose: "management" } as const;
  const READER = { consumer: "agent", currentScene: "coding", purpose: "task" } as const;
  const TEXT = "The person chose amber-pine for this project.";
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }, { id: "other", label: "Other" }], default: ["coding"] },
      kinds: { values: [{ id: "convention", label: "Convention" }, { id: "retired", label: "Retired", enabled: false }], default: "convention" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
      extra: [{ id: "channel", label: "Channel", cardinality: "one", values: [{ id: "work", label: "Work" }] }],
    }, matrix: { default: { actions: ["write", "read"], formation: [],
      read: { modes: ["explicit", "task", "resident"] } } } };
  }
  type Options = { root?: string; config?: MemoryPolicyConfig; network?: boolean };
  async function ready(options: Options = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "memory-unclassified-read-"));
    if (!roots.includes(root)) roots.push(root);
    const state = { allow: true, now: 1000, reads: 0, onRead: undefined as undefined | (() => void | Promise<void>) };
    const inScope = (one: { scope: string; owner: string }) => one.scope === SCOPE.scope && one.owner === SCOPE.owner;
    const caller = (one: { consumer: string; currentScene: string; purpose: string }) => one.currentScene === "coding"
      && (one.purpose === "management" ? one.consumer === "person" : one.consumer === "agent");
    const authority: MemoryAuthority = {
      defaultContext: MANAGER,
      authorize: async (r: MemoryAuthorizationRequest) => {
        if (r.action === "read") { state.reads++; await state.onRead?.(); }
        return { allowed: state.allow && r.appId === APP.appId && caller(r.context) && r.scopes.every(inScope) };
      },
    };
    const host = createNodeHost({ storageRoot: join(root, "sdk") }), clock = host.readClock.bind(host);
    host.readClock = async () => ({ ...await clock(), wallTimeMs: state.now });
    const runtime = await openForInspection({ app: APP, host, config: { memory: options.config ?? policy() }, memoryAuthority: authority,
      ...(options.network ? { preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "read-only" } } as const : {}) });
    runtimes.push(runtime); await runtime.memory.listScopes({ scopes: [SCOPE] });
    return { root, runtime, host, state, reader: runtime.bindMemory(READER).memory };
  }
  function old(id = "old", meta: MemoryMeta = {}, state: Record<string, unknown> = {}) {
    return { id, ...SCOPE, text: TEXT, origin: "original-person", tags: ["retained"], version: 3,
      status: "active", tombstoned: false, meta: { kind: "convention", source: "said", ...meta } as MemoryMeta, createdAtMs: 100, updatedAtMs: 200, ...state };
  }
  async function seedOld(runtime: Runtime, rows: ReturnType<typeof old>[]) {
    for (const row of rows) {
      await hostRows(runtime).commit({ kind: "memories", id: ("owner.app-" + APP.appId).length.toString(36) + ".owner.app-" + APP.appId + "." + row.id, expectedVersion: 0,
        metadata: { scope: "owner.app-" + APP.appId, rowId: row.id, version: 1, state: "active", shape: 2 },
        secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    }
  }
  async function adopted(rows: ReturnType<typeof old>[] = [old()], options: Options = {}) {
    const first = await ready(options);
    await seedOld(first.runtime, rows);
    await first.runtime.shutdown();
    return ready({ ...options, root: first.root });
  }
  const ref = (id = "old") => ({ kind: "memory" as const, id, revision: 1 });
  const query = (filter?: MemoryRecallFilter) => ({ receiptId: "recall-old", scopes: [SCOPE], readMode: "task" as const, ...(filter === undefined ? {} : { filter }) });

  it("reads unclassified formal metadata through bounded recall and Context without inventing defaults", async () => {
    const a = await adopted();
    for (const readMode of ["task", "explicit"] as const) {
      const entry = await a.reader.get(ref(), { readMode });
      expect(entry).toMatchObject({ version: 3, meta: old().meta, text: TEXT });
      expect(entry!.meta).not.toHaveProperty("classification");
      const result = await a.reader.recall({ ...query(), readMode });
      expect(result).toMatchObject({ outcome: "ready", hits: [{ entry: { ref: ref(), version: 3 } }] });
      expect(await a.reader.toContextItems(result, 500)).toMatchObject([{ ref: ref(), text: TEXT, version: 3 }]);
    }
    const row = await hostRows(a.runtime).get({ kind: "memories", id: ("owner.app-" + APP.appId).length.toString(36) + ".owner.app-" + APP.appId + ".old" });
    expect(row?.metadata.shape).toBe(2);
    const value = JSON.parse(new TextDecoder().decode(await hostRows(a.runtime).readSecure({ kind: "memories", id: row!.id })));
    expect(value).toEqual(old());
  });

  it("reads under the recipe's explicit/task modes by default and never changes classified visible restrictions or permits resident", async () => {
    const config = policy();
    const first = await adopted([old()], { config: { ...config, matrix: { default: { ...config.matrix.default, read: { modes: ["task", "explicit"] } } } } });
    expect(await first.reader.get(ref())).toMatchObject({ text: TEXT });
    expect((await first.reader.recall(query())).hits).toHaveLength(1);
    const a = await adopted([old(), old("classified", { classification: { scenes: ["coding"], lifecycle: "lasting" } })],
      { config: { ...config, matrix: { default: { ...config.matrix.default, read: { ...config.matrix.default!.read, visible: { scenes: ["other"] } } } } } });
    expect(await a.reader.get(ref())).toMatchObject({ text: TEXT });
    await expect(a.reader.get(ref("classified"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(a.reader.get(ref(), { readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect((await a.reader.recall({ ...query(), readMode: "resident", references: [{ ...SCOPE, ref: ref() }] })).hits).toEqual([]);
  });

  it.each([{ scenes: ["coding"] }, { lifecycles: ["lasting"] }, { extra: { channel: ["work"] } }, { kinds: ["retired"] }, { namespace: "plugin.other" }])(
    "classification and identity query filter %j cannot fill missing metadata", async (filter) => {
      const a = await adopted();
      expect((await a.reader.recall(query(filter))).hits).toEqual([]);
      expect((await a.reader.recall(query({ kinds: ["convention"], namespace: null }))).hits).toHaveLength(1);
    });

  it.each([undefined, "unknown", "retired"])("missing, unknown or disabled kind %s never gains an unclassified grant", async (kind) => {
    const row = old(), { kind: _kind, ...meta } = row.meta;
    const a = await adopted([{ ...row, meta: { ...meta, ...(kind === undefined ? {} : { kind }) } }]);
    await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await a.runtime.memory.get(ref())).toBeDefined();
  });

  it("keeps raw expiry, appliesWhen and inactive-state boundaries", async () => {
    const a = await adopted([
      old("expired", { expiresAtMs: 999 }),
      old("applicable", { appliesWhen: { tags: { plugins: ["coding-plugin"], objectKinds: ["document"], goals: ["goal-1"] } } }),
      old("future", { appliesWhen: { fromMs: 2000 } }),
      old("paused", {}, { status: "disabled", disabled: { reason: "pending", atMs: 500 } }),
    ]);
    for (const id of ["expired", "applicable", "future", "paused"]) {
      await expect(a.reader.get(ref(id))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    }
    const scoped = a.runtime.bindMemory({ ...READER, facts: { tags: { plugins: ["coding-plugin"], objectKinds: ["document"], goals: ["goal-1"] } } }).memory;
    expect(await scoped.get(ref("applicable"))).toBeDefined();
    await expect(a.reader.recall({ ...query(), scopes: [{ scope: "user", owner: "bob" }] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it.each(["expiry", "grant"])("final %s change during asynchronous permission still rejects old body", async (reason) => {
    const a = await adopted([old("old", { expiresAtMs: 2000 })]);
    a.state.onRead = () => { if (reason === "expiry") a.state.now = 2000; else a.state.allow = false; };
    await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("one Context budget covers both classified and unclassified selections", async () => {
    const config = policy();
    const a = await adopted([old(), old("classified", { classification: { scenes: ["coding"], lifecycle: "lasting" } })],
      { config: { ...config, budgets: { maxItems: 1, maxChars: 500 } } });
    const entries = await a.reader.getMany([ref(), ref("classified")]);
    const selected = await a.reader.toContextItems({ readMode: "task", hits: entries.map((entry) => ({ entry, score: 1, by: "reference" })) }, 1000);
    expect(selected).toHaveLength(1); expect(selected[0]?.text).toBe(TEXT);
  });

  it("a present unknown classification cannot fall back to the unclassified permission; off still allows only management", async () => {
    const a = await adopted([old("old", { classification: { scenes: ["retired-scene"], lifecycle: "lasting" } })]);
    await expect(a.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const b = await adopted([old()], { config: { ...policy(), preset: "off" } });
    await expect(b.reader.get(ref())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await b.runtime.memory.get(ref())).toMatchObject({ text: TEXT });
    expect((await b.reader.recall(query())).hits).toEqual([]);
  });

  it("canonical version changes reject a previously selected unclassified body before Context use", async () => {
    const a = await adopted(), result = await a.reader.recall(query());
    await a.runtime.memory.update(ref(), { text: "A current person correction", meta: { ...old().meta, classification: { scenes: ["coding"], lifecycle: "lasting" } } },
      { expectedVersion: 3, operationId: "correct-before-context" });
    await expect(a.reader.toContextItems(result, 1000)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await a.reader.get(ref()))?.text).toBe("A current person correction");
  });

  it.each([false, true])("actual HTTP Run carries authorized old memory; final revoke=%s cannot dispatch it", async (revoke) => {
    const a = await adopted([old()], { network: true });
    const bodies: string[] = [];
    const server = createServer(async (request, response) => {
      let body = ""; for await (const chunk of request) body += chunk; bodies.push(body);
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end('data: {"choices":[{"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n');
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address(); if (!address || typeof address === "string") throw new Error("local endpoint missing");
      const prepare = a.host.prepareModelNetwork.bind(a.host);
      a.host.prepareModelNetwork = async (input) => { const result = await prepare(input); if (revoke) a.state.allow = false; return result; };
      mkdirSync(join(a.root, "project")); writeFileSync(join(a.root, "project", "readme.txt"), "project");
      const root = await a.runtime.workspace.authorize({ path: join(a.root, "project"), posture: "read-only" });
      const credentialRef = (await a.runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      const character = a.runtime.characters.create({ id: "reader", name: "Reader", role: "read", tools: ["read"], memoryPolicy: { recall: true, write: false } });
      const session = await a.runtime.sessions.create();
      const { run } = await a.runtime.startAgentRun({ session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "http://127.0.0.1:" + address.port + "/chat", credentialRef, model: "script", messages: [{ role: "user", text: "recall amber-pine" }] },
        agent: { idempotencyKey: "unclassified-run", mode: "build", toolNames: ["read"], characterRef: character.ref,
          memory: { recall: true, consumer: "agent", currentScene: "coding", readMode: "explicit" } } });
      const terminal = await new Promise<ModelEvent>((resolve) => run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); }));
      expect(terminal.type).toBe(revoke ? "failed" : "completed");
      expect(bodies).toHaveLength(revoke ? 0 : 1); if (!revoke) expect(bodies[0]).toContain(TEXT);
    } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
  }, 20_000);
});

describe("memory-read-restrictions", () => {
  const A = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function policy(modes: readonly MemoryReadMode[] = ["task", "explicit"]): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "habit", label: "Habit" }, { id: "health", label: "Health" }], default: "habit" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, matrix: { default: { actions: ["write", "read"], formation: [], read: { modes, algorithm: "keyword" } },
      // The SDK's own matrix keeps health out of task reads; an App restriction can never put it back.
      rows: [{ id: "health-named-only", selector: { kinds: ["health"] }, read: { modes: ["explicit"] } }] } };
  }

  /**
   * The App answers each task read with its current, user-set preferences. With `everywhere` it also attaches them to
   * every management answer, writes and deletes included, which the SDK must ignore for anything but a user-facing read.
   */
  async function setup(options: { policy?: MemoryPolicyConfig } = {}) {
    const root = mkdtempSync(join(tmpdir(), "prologue-read-restrictions-"));
    roots.push(root);
    const state: { restrictions?: unknown; everywhere?: boolean } = {};
    const asked: MemoryAuthorizationRequest[] = [];
    const authority: MemoryAuthority = {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      async authorize(request) {
        asked.push(request);
        const applies = state.everywhere === true || request.context.purpose === "task";
        return { allowed: true, ...(applies && state.restrictions !== undefined ? { restrictions: state.restrictions as readonly MemoryReadRestriction[] } : {}) };
      },
    };
    const runtime = await openForInspection({ app: { appId: "test.read-restrictions", appVersion: "0.1.0" },
      host: createNodeHost({ storageRoot: root }), config: { memory: options.policy ?? policy() }, memoryAuthority: authority });
    runtimes.push(runtime);
    const habit = await runtime.memory.write({ ...A, text: "prefers tabs", origin: "person", meta: { kind: "habit", source: "said" } });
    const imported = await runtime.memory.write({ ...A, text: "prefers short replies", origin: "person", meta: { kind: "habit", source: "imported" } });
    const health = await runtime.memory.write({ ...A, text: "prefers low sugar", origin: "person", meta: { kind: "health", source: "said" } });
    const task = () => runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
    return { runtime, task, state, asked, habit, imported, health };
  }
  const ids = (entries: readonly { readonly ref: { readonly id: string } }[]) => entries.map((one) => one.ref.id).sort();

  describe("an App decision's read restrictions narrow one operation", () => {
    it("hides a class marked none from list and recall, and refuses its named read", async () => {
      const { task, state, habit, imported, health } = await setup();
      // Without restrictions the matrix alone decides: health stays out of task reads but is readable when named explicitly.
      expect(ids(await task().list({ ...A }))).toEqual(ids([habit, imported]));
      expect(await task().get(health.ref, { readMode: "explicit" })).toMatchObject({ text: "prefers low sugar" });

      state.restrictions = [{ kinds: ["health"], read: "none" }, { sources: ["imported"], read: "none" }];
      expect(ids(await task().list({ ...A }))).toEqual(ids([habit]));
      expect(ids(await task().list({ ...A, readMode: "explicit" }))).toEqual(ids([habit]));
      const recalled = await task().recall({ receiptId: "r1", scopes: [A], text: "prefers" });
      expect(ids(recalled.hits.map((hit) => hit.entry))).toEqual(ids([habit]));
      await expect(task().get(health.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(task().getMany([habit.ref, imported.ref])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await task().get(habit.ref)).toMatchObject({ text: "prefers tabs" });
    });

    it("reads a class marked explicit only when the operation names it in the explicit read mode", async () => {
      const { task, state, habit, imported, health } = await setup();
      state.restrictions = [{ kinds: ["habit"], sources: ["imported"], read: "explicit" }];
      // Range reads skip it in any mode, because a range read does not name the entry (health is the matrix's explicit-only).
      expect(ids(await task().list({ ...A }))).toEqual(ids([habit]));
      expect(ids(await task().list({ ...A, readMode: "explicit" }))).toEqual(ids([habit, health]));
      expect(ids((await task().recall({ receiptId: "r2", scopes: [A], text: "prefers" })).hits.map((hit) => hit.entry))).toEqual(ids([habit]));
      // A named read in task mode is refused; named and explicit is read.
      await expect(task().get(imported.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await task().get(imported.ref, { readMode: "explicit" })).toMatchObject({ text: "prefers short replies" });
      const named = await task().recall({ receiptId: "r3", scopes: [A], readMode: "explicit",
        references: [{ ...A, ref: imported.ref }] });
      expect(ids(named.hits.map((hit) => hit.entry))).toEqual(ids([imported]));
    });

    it("applies a restriction only to the scopes it lists: one recall across a person's and a project's memory reads each by its own", async () => {
      const { runtime, task, state, habit, imported } = await setup();
      const P = { scope: "project" as const, owner: "proj-1" };
      const projectHabit = await runtime.memory.write({ ...P, text: "prefers spaces", origin: "person", meta: { kind: "habit", source: "said" } });
      const projectImported = await runtime.memory.write({ ...P, text: "prefers long replies", origin: "person", meta: { kind: "habit", source: "imported" } });
      const recalled = async (receiptId: string) =>
        ids((await task().recall({ receiptId, scopes: [A, P], text: "prefers" })).hits.map((hit) => hit.entry));

      // The person turned habit off for their own space; the project did not. One recall, one App answer, each space by its own.
      state.restrictions = [{ scopes: [A], kinds: ["habit"], read: "none" }];
      expect(await recalled("s1")).toEqual(ids([projectHabit, projectImported]));
      expect(await task().list({ ...A })).toEqual([]);
      await expect(task().get(habit.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await task().get(projectHabit.ref)).toMatchObject({ text: "prefers spaces" });

      // The other way round, and per space a different dimension.
      state.restrictions = [{ scopes: [P], kinds: ["habit"], read: "none" }, { scopes: [A], sources: ["imported"], read: "none" }];
      expect(await recalled("s2")).toEqual(ids([habit]));

      // A scope matches on scope and owner together; without scopes a restriction still covers every space.
      state.restrictions = [{ scopes: [{ scope: "user", owner: "bob" }, { scope: "project", owner: "alice" }], kinds: ["habit"], read: "none" }];
      expect(await recalled("s3")).toEqual(ids([habit, imported, projectHabit, projectImported]));
      state.restrictions = [{ sources: ["imported"], read: "none" }];
      expect(await recalled("s4")).toEqual(ids([habit, projectHabit]));
    });

    it("ignores anything that would widen: the stricter of the SDK matrix and the restriction wins", async () => {
      const { task, state, habit, imported, health } = await setup({ policy: policy(["task"]) });
      // The matrix allows only task reads for habit and explicit-only for health; "explicit" adds no explicit read to habit.
      state.restrictions = [{ kinds: ["habit"], read: "explicit" }, { kinds: ["health"], read: "explicit", allow: ["task", "resident"] }];
      expect(await task().list({ ...A })).toEqual([]);
      await expect(task().get(habit.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      // An unknown key is dropped; the rest still narrows health. A restriction for a kind the matrix hides adds nothing.
      await expect(task().get(health.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      state.restrictions = [{ kinds: ["health"], read: "explicit" }];
      expect(ids(await task().list({ ...A }))).toEqual(ids([habit, imported]));
    });

    it("refuses the whole operation when the restrictions are malformed, without asking twice or crashing", async () => {
      const { task, state, asked } = await setup();
      const sparse: unknown[] = [];
      sparse[1] = { kinds: ["health"], read: "none" };
      for (const malformed of [{ kinds: ["health"], read: "none" }, [{ kinds: ["health"], read: "task" }], [{ read: "none", kinds: "health" }],
        [null], [{ read: "explicit", extra: ["x"] }], sparse,
        // scopes: not a list, an unknown scope, a missing or blank owner.
        [{ read: "none", scopes: { ...A } }], [{ read: "none", scopes: [{ scope: "team", owner: "alice" }] }],
        [{ read: "none", scopes: [{ scope: "user" }] }], [{ read: "none", scopes: [{ scope: "user", owner: " " }] }], [{ read: "none", scopes: [null] }]]) {
        state.restrictions = malformed;
        const before = asked.length;
        await expect(task().list({ ...A })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        expect(asked.length - before).toBe(1);
      }
    });

    it("never narrows a write, delete or scope removal, even when the App attaches restrictions to every answer", async () => {
      const { runtime, state, habit, imported, health } = await setup();
      state.everywhere = true;
      state.restrictions = [{ kinds: ["health"], read: "none" }];
      // A management read is the App's choice: told so, the person's own list hides health too.
      expect(ids(await runtime.memory.list({ ...A }))).toEqual(ids([habit, imported]));
      // Writes and their own pre-reads are not narrowed: disable, resume, edit and remove the restricted entry.
      const paused = await runtime.memory.disable(health.ref, "user paused", { expectedVersion: health.version, operationId: "pause-health" });
      const resumed = await runtime.memory.resume(health.ref, { expectedVersion: paused.version, operationId: "resume-health" });
      const edited = await runtime.memory.update(health.ref, { text: "prefers no sugar" }, { expectedVersion: resumed.version, operationId: "edit-health" });
      expect(edited.text).toBe("prefers no sugar");
      // A scope removal previews and removes every entry, the restricted one included.
      const preview = await runtime.memory.previewScope({ ...A });
      expect(preview.count).toBe(3);
      expect(await runtime.memory.removeScope({ ...A, fingerprint: preview.fingerprint, operationId: "clear-alice" })).toHaveLength(3);
      state.restrictions = undefined;
      expect(await runtime.memory.list({ ...A })).toEqual([]);
      expect(await runtime.memory.get(health.ref)).toBeUndefined();
    });

    it("applies each operation's restrictions only to its own requests in a mixed batch", async () => {
      const appId = "test.read-restrictions";
      const asked: string[] = [];
      const access = createMemoryAccess({ appId, policy: compileMemoryPolicy(policy(), { appId, recallAlgorithms: ["keyword"] }), now: async () => 10,
        context: { consumer: "person", currentScene: "coding", purpose: "management" },
        authority: { authorize: async (request) => {
          asked.push(request.operation);
          // Only the management read carries a preference; the named explicit read carries none.
          return { allowed: true, ...(request.operation === "manage-read" ? { restrictions: [{ kinds: ["health"], read: "none" as const }] } : {}) };
        } } });
      const target = (id: string, kind: string) => ({ ref: { kind: "memory" as const, id, revision: 1 as const }, version: 1, status: "active" as const, ...A, kind,
        classification: { scenes: ["coding"], lifecycle: "lasting" }, createdAtMs: 1, identityKnown: true });
      const policies = await access.checkMany([{ action: "read", target: target("health-1", "health"), readMode: "explicit" },
        { action: "manage-read", target: target("habit-1", "habit") }]);
      expect(policies).toHaveLength(2);
      expect(asked.sort()).toEqual(["manage-read", "read"]);
      await expect(access.checkMany([{ action: "read", target: target("habit-2", "habit"), readMode: "explicit" },
        { action: "manage-read", target: target("health-2", "health") }])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("keeps floor #5: a model's formal write or approval is refused before the App is asked", async () => {
      const { runtime, state, asked, habit } = await setup();
      state.restrictions = [];
      const view = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
      const before = asked.length;
      await expect(view.write({ ...A, text: "model write", origin: "model" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(view.remove(habit.ref, { expectedVersion: habit.version, operationId: "model-remove" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(asked.length).toBe(before);
    });
  });
});

describe("memory-list-scopes", () => {
  const APP = { appId: "prologue.memory-list-scopes", appVersion: "1.0.0" };
  const USER = { scope: "user" as const, owner: "alice" };
  const PROJECT = { scope: "project" as const, owner: "e74cb036-2310-4c49-9990-61c87071d599" };
  const OTHER = { scope: "user" as const, owner: "bob" };
  const roots: string[] = [], runtimes: Runtime[] = [];

  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  async function ready() {
    const root = mkdtempSync(join(tmpdir(), "prologue-list-scopes-"));
    roots.push(root);
    const fixture = memoryFixture(APP.appId, [USER, PROJECT, OTHER], ["write", "read"]);
    const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }), config: fixture.config, memoryAuthority: fixture.memoryAuthority });
    runtimes.push(runtime);
    return runtime;
  }

  const write = (scope: { readonly scope: MemoryScope; readonly owner: string }, idempotencyKey: string, text: string) =>
    ({ ...scope, idempotencyKey, text, origin: "person" });

  describe("complete granted collection reads", () => {
    it("reads several scopes in one call, de-duplicated and in scope order, with a final authorization", async () => {
      const runtime = await ready();
      const user = await runtime.memory.write(write(USER, "u1", "keep the user note"));
      const project = await runtime.memory.write(write(PROJECT, "p1", "keep the project note"));
      const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
      const listed = await view.listScopes({ scopes: [USER, PROJECT, USER], readMode: "explicit" });
      expect(listed.map((one) => one.ref.id)).toEqual([user.ref.id, project.ref.id]);
      expect(listed.map((one) => one.text)).toEqual(["keep the user note", "keep the project note"]);
      expect(await view.listScopes({ scopes: [] })).toEqual([]);
      // Recall over no scopes is "nothing to look at", not an invalid query.
      expect(await view.recall({ receiptId: "empty", scopes: [] })).toMatchObject({ outcome: "none", hits: [] });
    });

    it("drops an entry whose scope is not granted, and refuses an invalid shape or resident mode", async () => {
      const runtime = await ready();
      const user = await runtime.memory.write(write(USER, "u1", "only the granted note"));
      const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
      const listed = await view.listScopes({ scopes: [USER, OTHER], readMode: "explicit" });
      expect(listed.map((one) => one.ref.id)).toEqual([user.ref.id]);
      await expect(view.listScopes({ scopes: [USER], readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(view.listScopes({ scopes: [{ scope: "user", owner: "  " }] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(view.listScopes({ scopes: [{ scope: "user", owner: "alice", extra: true } as never] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("refuses cancellation before returning the collection", async () => {
      const runtime = await ready();
      await runtime.memory.write(write(USER, "u1", "cancelled collection"));
      const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
      const controller = new AbortController();
      const pending = view.listScopes({ scopes: [USER], readMode: "explicit", signal: controller.signal });
      controller.abort();
      await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    });
  });
});

describe("memory-management-authorization", () => {
  const appId = "prologue.management-authorization", alice = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(options: { root?: string; off?: boolean } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-management-authorization-"));
    if (!roots.includes(root)) roots.push(root);
    const fixture = memoryFixture(appId, [alice, { ...alice, owner: "bob" }], ["write", "read"]);
    const revocation = new AbortController();
    const grants = { query: true, bob: true, calls: 0, revoke: () => revocation.abort(),
      hook: undefined as ((request: MemoryAuthorizationRequest, call: number) => Promise<void>) | undefined };
    const authority: MemoryAuthority = {
      ...fixture.memoryAuthority,
      async authorize(request) {
        if (request.operation === "manage-read") { grants.calls += 1; await grants.hook?.(request, grants.calls); }
        return { revoked: revocation.signal, allowed: grants.query && request.appId === appId && request.context.consumer === "test-person"
          && request.context.purpose === "management" && request.context.currentScene === "coding"
          && request.scopes.every((one) => one.scope === "user" && (one.owner === "alice" || grants.bob && one.owner === "bob"))
          && ["write", "read"].includes(request.action) };
      },
    };
    const host = withoutObservations(createNodeHost({ storageRoot: root }));
    const runtime = await openForInspection({ app: { appId, appVersion: "1.0.0" }, host, memoryAuthority: authority,
      config: options.off ? { memory: { ...fixture.config.memory, preset: "off", matrix: { default: { formation: [] } } } } : fixture.config });
    runtimes.push(runtime);
    const io = { list: 0, get: 0, body: 0, clock: 0 };
    const clock = host.readClock.bind(host);
    host.readClock = async () => { io.clock += 1; return clock(); };
    const list = host.storage.list.bind(host.storage), get = host.storage.get.bind(host.storage), read = host.storage.readSecure.bind(host.storage);
    host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) io.list += 1; return list(request); };
    host.storage.get = async (request) => { if (request.kind.endsWith("~memories")) io.get += 1; return get(request); };
    host.storage.readSecure = async (request) => { if (request.kind.endsWith("~memories")) io.body += 1; return read(request); };
    return { runtime, grants, io, root, host };
  }
  const write = (runtime: Runtime, owner = "alice", namespace?: string) => runtime.memory.write({ ...alice, owner, text: `Note for ${owner}`, origin: "person", ...(namespace === undefined ? {} : { meta: { namespace } }) });

  describe("management query authorization on real Node storage", () => {
    it("reports the measured physical cost after one App decision, and only the queried scope's entries", async () => {
      const { runtime, grants, io } = await ready();
      const visible = await write(runtime);
      for (let at = 0; at < 3; at += 1) await write(runtime, "bob");
      grants.bob = false; grants.calls = 0;
      const bodyBefore = io.body;
      const page = await runtime.memory.page(alice);
      expect(page.items.map((entry) => entry.ref)).toEqual([visible.ref]);
      expect(page.total).toEqual({ kind: "exact", value: 1 });
      // Physical work is reported as measured (no redaction); entries come only from the queried scope.
      expect(page.scanned).toBeGreaterThanOrEqual(1); expect(page.cost.directoryTraversal).toBe("bounded");
      expect(page.cost.bodyReads).toBe(io.body - bodyBefore); expect(page.stopped).toBe("end");
      expect(grants.calls).toBe(1);
    });

    it("refuses a denied query before any storage I/O", async () => {
      const { runtime, grants, io } = await ready();
      await write(runtime, "bob"); grants.bob = false;
      const before = { ...io };
      await expect(runtime.memory.page({ ...alice, owner: "bob" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(io).toEqual(before);
    });

    it("keeps authorized management available when the business preset is off", async () => {
      const seeded = await ready(); const saved = await write(seeded.runtime);
      const { runtime } = await ready({ root: seeded.root, off: true });
      const page = await runtime.memory.page(alice);
      expect(page.items.map((entry) => entry.ref)).toEqual([saved.ref]);
      expect(page.total).toEqual({ kind: "exact", value: 1 });
    });

    it("rejects a scope grant revoked during the scan, even for an empty result", async () => {
      const { runtime, grants, host } = await ready();
      const list = host.storage.list.bind(host.storage);
      host.storage.list = async (request) => { const page = await list(request); grants.revoke(); return page; };
      await expect(runtime.memory.page(alice)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(grants.calls).toBe(1);
    });

    it("fixes caller scope and filters before the App decision; the App receives a frozen request", async () => {
      const { runtime, grants } = await ready();
      const wanted = await write(runtime, "alice", "visible"); await write(runtime, "bob", "hidden");
      const query = { ...alice, filter: { namespace: "visible", kinds: ["convention"] } };
      let release!: () => void, entered!: () => void;
      const waiting = new Promise<void>((resolve) => { release = resolve; });
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const seen: MemoryAuthorizationRequest[] = [];
      grants.hook = async (request, call) => {
        seen.push(request);
        if (call === 1) { entered(); await waiting; }
      };
      const pending = runtime.memory.page(query);
      await started; query.owner = "bob"; query.filter.namespace = "hidden"; query.filter.kinds.push("other"); release();
      const page = await pending;
      expect(page.items.map((entry) => entry.ref)).toEqual([wanted.ref]);
      expect(seen).toHaveLength(1);
      expect(seen[0]!.scopes).toEqual([alice]);
      expect(Object.isFrozen(seen[0])).toBe(true); expect(Object.isFrozen(seen[0]!.scopes[0])).toBe(true);
    });
  });
});

describe("memory-management", () => {
  const scope = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }, { id: "assistant", label: "Assistant" }], default: ["coding"] },
      kinds: { values: [{ id: "habit", label: "Habit" }, { id: "fact", label: "Fact" }], default: "habit" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, matrix: { default: { actions: ["write", "read"], formation: [], read: { modes: ["explicit", "task"] },
      write: { classes: { scenes: ["coding", "assistant"] } } } } };
  }
  async function ready(options: { root?: string; limits?: MemoryPolicyConfig["limits"]; beforeWrite?: () => Promise<void>; revoked?: AbortSignal; authorize?: (request: MemoryAuthorizationRequest) => boolean | Promise<boolean> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-management-"));
    if (!roots.includes(root)) roots.push(root);
    const host = withoutObservations(createNodeHost({ storageRoot: root }));
    const grants = { enabled: true };
    const runtime = await openForInspection({ app: { appId: "prologue.management-test", appVersion: "0.1.0" }, host,
      ...(options.beforeWrite ? { storageGuard: { beforeWrite: options.beforeWrite } } : {}),
      config: { memory: { ...policy(), ...(options.limits === undefined ? {} : { limits: options.limits }) } }, memoryAuthority: {
      defaultContext: { consumer: "manager", currentScene: "coding", purpose: "management" },
      authorize: async (request) => ({ ...(options.revoked ? { revoked: options.revoked } : {}),
        allowed: grants.enabled && request.appId === "prologue.management-test"
        && ["manager", "other-manager"].includes(request.context.consumer) && request.context.purpose === "management"
        && request.context.currentScene === "coding"
        && request.scopes.every((one) => one.scope === "user" && ["alice", "bob"].includes(one.owner))
        && (await options.authorize?.(request) ?? true) }),
    } });
    runtimes.push(runtime);
    return { root, host, runtime, grants };
  }
  const input = (text: string) => ({ ...scope, text, origin: "person" });
  const item = (entry: MemoryRecord, mutation: MemoryBatchItem["mutation"], operationId = `op-${entry.ref.id}`): MemoryBatchItem =>
    ({ ref: entry.ref, expectedVersion: entry.version, operationId, mutation });

  // Public Runtime, real Node storage, isolated directories and no model calls.
  describe("bounded memory management", () => {
    it("rejects a noncanonical memory reference before preview or any batch dispatch", async () => {
      const { runtime, host } = await ready();
      const a = await runtime.memory.write(input("Keep A")), b = await runtime.memory.write(input("Keep B"));
      const items = [item(a, { kind: "remove" }), item(b, { kind: "remove" })];
      const preview = await runtime.memory.preview({ ...scope, items });
      const malformed = { ...preview, items: [items[0]!, { ...items[1]!, ref: { ...b.ref, revision: 2 } }] };
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memory.preview({ ...scope, items: malformed.items })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(runtime.memory.mutateBatch({ preview: malformed })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(writes).toBe(0);
      expect((await runtime.memory.get(a.ref))?.version).toBe(1);
      expect((await runtime.memory.get(b.ref))?.version).toBe(1);
    });

    it("consumes bounded record slots, crosses empty filtered pages and reports real body reads", async () => {
      const { runtime, host } = await ready();
      const wanted: string[] = [];
      for (let at = 0; at < 8; at += 1) {
        const entry = await runtime.memory.write({ ...input(`Record ${at}`), meta: { kind: at % 2 ? "fact" : "habit", source: "manual" } });
        if (at % 2 === 0) wanted.push(entry.ref.id);
      }
      await runtime.memory.write({ ...input("Another owner"), owner: "bob" });
      const list = host.storage.list.bind(host.storage), secure = host.storage.readSecure.bind(host.storage);
      const sizes: number[] = []; let bodies = 0;
      host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) sizes.push(request.limit!); return list(request); };
      host.storage.readSecure = async (request) => { if (request.kind.endsWith("~memories")) bodies += 1; return secure(request); };
      const seen: string[] = []; let cursor: string | undefined;
      for (let pageNumber = 0; pageNumber < 15; pageNumber += 1) {
        const before = bodies;
        const page = await runtime.memory.page({ ...scope, filter: { kinds: ["habit"] }, limit: 2, scanLimit: 2, ...(cursor ? { cursor } : {}) });
        expect(page.scanned).toBeLessThanOrEqual(2);
        expect(page.cost.bodyReads).toBe(bodies - before);
        expect(page.cost.directoryTraversal).toBe("bounded");
        expect(page.total.kind).toBe("unknown");
        seen.push(...page.items.map((entry) => entry.ref.id));
        if (page.exhausted) { cursor = undefined; break; }
        cursor = page.cursor;
        expect(cursor).toBeTruthy();
      }
      expect(cursor).toBeUndefined();
      expect(seen.sort()).toEqual(wanted.sort());
      expect(sizes.every((size) => size <= 2)).toBe(true);
      expect(new Set(seen).size).toBe(seen.length);
    });

    it("serializes its cursor and continues after deleting the consumed last row and restarting", async () => {
      const first = await ready();
      for (let at = 0; at < 5; at += 1) await first.runtime.memory.write(input(`Restart ${at}`));
      const page = await first.runtime.memory.page({ ...scope, limit: 2, scanLimit: 2 });
      const cursor = JSON.parse(JSON.stringify(page.cursor)) as string;
      const removed = page.items[1]!;
      await first.runtime.memory.purge(removed.ref, { expectedVersion: removed.version, operationId: "delete-last-consumed" });
      await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
      const again = await ready({ root: first.root });
      const next = await again.runtime.memory.page({ ...scope, limit: 10, scanLimit: 20, cursor });
      expect(next.exhausted).toBe(true);
      expect(next.total).toEqual({ kind: "unknown" });
      expect(next.items).toHaveLength(3);
      expect(next.items.some((entry) => page.items.some((old) => old.ref.id === entry.ref.id))).toBe(false);
    });

    it("binds continuation to scope, filters and trusted caller and rechecks live authorization", async () => {
      const first = await ready();
      await first.runtime.memory.write(input("One")); await first.runtime.memory.write(input("Two"));
      const page = await first.runtime.memory.page({ ...scope, limit: 1 });
      expect(page.cursor).toBeTypeOf("string");
      const cursor = page.cursor!;
      await expect(first.runtime.memory.page({ ...scope, owner: "bob", cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(first.runtime.memory.page({ ...scope, filter: { kinds: ["habit"] }, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const other = first.runtime.bindMemory({ consumer: "other-manager", currentScene: "coding", purpose: "management" });
      await expect(other.memory.page({ ...scope, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const changed = await ready({ root: first.root });
      changed.grants.enabled = false;
      await expect(changed.runtime.memory.page({ ...scope, cursor })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      changed.grants.enabled = true;
      const resumed = await changed.runtime.memory.page({ ...scope, cursor });
      expect(resumed.items).toHaveLength(1);
      expect(resumed.items[0]!.ref).not.toEqual(page.items[0]!.ref);
    });

    it("distinguishes an empty namespace from an absent namespace in exact filters", async () => {
      const { runtime } = await ready();
      const absent = await runtime.memory.write(input("Absent namespace"));
      const empty = await runtime.memory.write({ ...input("Empty namespace"), meta: { namespace: "" } });
      await runtime.memory.write({ ...input("Named namespace"), meta: { namespace: "named" } });
      expect((await runtime.memory.page({ ...scope, filter: { namespace: "" } })).items.map((entry) => entry.ref.id)).toEqual([empty.ref.id]);
      expect((await runtime.memory.page({ ...scope, filter: { namespace: null } })).items.map((entry) => entry.ref.id)).toEqual([absent.ref.id]);
      expect((await runtime.memory.page(scope)).items).toHaveLength(3);
    });

    it("uses one query-start Host clock for expiry filtering across internal pages", async () => {
      let armed = false, at = 0;
      const { runtime, host } = await ready();
      const clock = host.readClock.bind(host); at = (await clock()).wallTimeMs;
      host.readClock = async () => ({ ...await clock(), wallTimeMs: at });
      const a = await runtime.memory.write({ ...input("Expires A"), meta: { expiresAtMs: at + 1_000 } });
      const b = await runtime.memory.write({ ...input("Expires B"), meta: { expiresAtMs: at + 1_000 } });
      const list = host.storage.list.bind(host.storage);
      // Time moves on while the query reads its first internal page; filtering keeps the query-start instant.
      host.storage.list = async (request) => {
        const page = await list(request.kind.endsWith("~memories") ? { ...request, limit: 1 } : request);
        if (armed && request.kind.endsWith("~memories")) { armed = false; at += 2_000; }
        return page;
      };
      armed = true;
      const result = await runtime.memory.page({ ...scope, filter: { expired: false }, limit: 2, scanLimit: 2 });
      expect(result.items.map((entry) => entry.ref.id).sort()).toEqual([a.ref.id, b.ref.id].sort());
      expect(result.total).toEqual({ kind: "exact", value: 2 });
      expect((await runtime.memory.page({ ...scope, filter: { expired: false } })).items).toEqual([]);
      expect((await runtime.memory.page({ ...scope, filter: { expired: true } })).items).toHaveLength(2);
    });

    it("counts only a complete query and filters actual disable, expiry, source and tombstone state", async () => {
      const { runtime, host } = await ready();
      const active = await runtime.memory.write({ ...input("Active"), meta: { source: "manual" } });
      const paused = await runtime.memory.write({ ...input("Paused"), meta: { source: "imported" } });
      const expired = await runtime.memory.write({ ...input("Expires"), meta: { expiresAtMs: (await host.readClock()).wallTimeMs + 10_000 } });
      await runtime.memory.disable(paused.ref, "a reason", { expectedVersion: 1, operationId: "pause" });
      const clock = host.readClock.bind(host); host.readClock = async () => ({ ...await clock(), wallTimeMs: expired.meta.expiresAtMs! + 1 });
      const byState = await runtime.memory.page({ ...scope, filter: { states: ["disabled"], sources: ["imported"] } });
      expect(byState.items.map((entry) => entry.ref.id)).toEqual([paused.ref.id]);
      expect(byState.total).toEqual({ kind: "exact", value: 1 });
      expect((await runtime.memory.page({ ...scope, filter: { expired: true } })).items.map((entry) => entry.ref.id)).toEqual([expired.ref.id]);
      await runtime.memory.remove(active.ref, { expectedVersion: 1, operationId: "remove" });
      const tombstones = await runtime.memory.page({ ...scope, filter: { tombstone: true, kinds: ["habit"] } });
      expect(tombstones.items).toMatchObject([{ ref: active.ref, tombstoned: true, text: "", meta: {} }]);
      expect((await runtime.memory.page(scope)).items).toHaveLength(2);
    });

    it("disables without a reason, directly and in a batch; the state reads back after a restart and a blank reason records none", async () => {
      const first = await ready();
      const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B")), c = await first.runtime.memory.write(input("C"));
      const direct = await first.runtime.memory.disable(a.ref, undefined, { expectedVersion: 1, operationId: "bare" });
      expect(direct).toMatchObject({ status: "disabled", disabled: { atMs: expect.any(Number) } });
      expect(direct.disabled?.reason).toBeUndefined();
      const blank = await first.runtime.memory.disable(c.ref, " ".repeat(300), { expectedVersion: 1, operationId: "blank" });
      expect(blank.disabled?.reason).toBeUndefined();
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(b, { kind: "disable" })] });
      expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
      await expect(first.runtime.memory.disable(b.ref, "x".repeat(32769), { expectedVersion: 2, operationId: "too-long" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await first.runtime.shutdown();
      const again = await ready({ root: first.root });
      const page = await again.runtime.memory.page({ ...scope, filter: { states: ["disabled"] } });
      expect(page.items.map((one) => one.ref.id).sort()).toEqual([a.ref.id, b.ref.id, c.ref.id].sort());
      expect(page.items.every((one) => one.disabled !== undefined && one.disabled.reason === undefined)).toBe(true);
      const history = await again.runtime.memory.history(a.ref);
      expect(history?.revisions.at(-1)).toMatchObject({ status: "disabled" });
      expect((await again.runtime.memory.resume(a.ref, { expectedVersion: 2, operationId: "resume" })).status).toBe("active");
    });

    it("rejects a page the App refuses, and cannot expose task management", async () => {
      let rejectGroup = false;
      const { runtime } = await ready({ authorize: (request) => !rejectGroup || request.operation !== "manage-read" });
      await runtime.memory.write(input("First")); await runtime.memory.write(input("Second"));
      rejectGroup = true;
      await expect(runtime.memory.page(scope)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      const task = runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "task" });
      await expect(task.memory.page(scope)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("fixes each action and observed version, excludes later creations and resumes the same operation", async () => {
      const first = await ready();
      const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "person decided" }), item(b, { kind: "update", change: { text: "Edited B" } })] });
      const added = await first.runtime.memory.write(input("Later creation"));
      const serialized = JSON.parse(JSON.stringify(preview));
      const result = await first.runtime.memory.mutateBatch({ preview: serialized });
      expect(result.results.map((one) => one.status)).toEqual(["completed", "completed"]);
      expect((await first.runtime.memory.get(added.ref))?.version).toBe(1);
      const again = await ready({ root: first.root });
      const repeated = await again.runtime.memory.mutateBatch({ preview: serialized });
      expect(repeated.results).toEqual(result.results);
      expect((await again.runtime.memory.get(b.ref))?.version).toBe(2);
    });

    it("reports concurrent edits as conflicts without replacing the person's newer value", async () => {
      const { runtime } = await ready();
      const entry = await runtime.memory.write(input("Original"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(entry, { kind: "update", change: { text: "Batch edit" } })] });
      await runtime.memory.update(entry.ref, { text: "Person edit" }, { expectedVersion: 1, operationId: "person-edit" });
      expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "conflict" }]);
      expect((await runtime.memory.get(entry.ref))?.text).toBe("Person edit");
    });

    it("does not call a superseded committed operation a conflict when its batch is retried", async () => {
      const first = await ready();
      const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "update", change: { text: "Batch A" } }), item(b, { kind: "disable", reason: "Batch B" })] });
      expect((await first.runtime.memory.mutateBatch({ preview })).results.map((result) => result.status)).toEqual(["completed", "completed"]);
      await first.runtime.memory.update(a.ref, { text: "Later personal edit" }, { expectedVersion: 2, operationId: "later-edit" });
      await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
      const again = await ready({ root: first.root });
      let commits = 0;
      const commit = again.host.storage.commit.bind(again.host.storage);
      again.host.storage.commit = async (request) => { commits += 1; return commit(request); };
      expect((await again.runtime.memory.mutateBatch({ preview: JSON.parse(JSON.stringify(preview)) })).results).toMatchObject([
        { status: "unknown", code: "STORAGE_CONFLICT" },
        { status: "not-executed", reason: "stopped" },
      ]);
      expect(commits).toBe(0);
      expect((await again.runtime.memory.get(a.ref))?.text).toBe("Later personal edit");
      expect((await again.runtime.memory.page({ ...scope, filter: { states: ["disabled"] } })).items).toMatchObject([{ ref: b.ref, version: 2 }]);
    });

    it("复用读出的条目时，授权等待期间另一 Runtime 已写入的版本仍由 Host CAS 保护", async () => {
      let duringAuthorization: (() => Promise<void>) | undefined;
      const first = await ready({ authorize: async () => {
        const change = duringAuthorization;
        duringAuthorization = undefined;
        await change?.();
        return true;
      } });
      const a = await first.runtime.memory.write(input("A"));
      const b = await first.runtime.memory.write(input("B"));
      const preview = await first.runtime.memory.preview({ ...scope, items: [
        item(a, { kind: "update", change: { text: "stale" } }),
        item(b, { kind: "update", change: { text: "independent" } }),
      ] });
      const other = await ready({ root: first.root });
      await other.runtime.memory.listScopes({ scopes: [scope] });
      duringAuthorization = async () => {
        await other.runtime.memory.update(a.ref, { text: "winner" }, { expectedVersion: 1, operationId: "interleaving-update" });
      };
      const result = await first.runtime.memory.mutateBatch({ preview });
      expect(result.results).toMatchObject([{ status: "conflict", code: "STORAGE_CONFLICT" }, { status: "completed", version: 2 }]);
      const again = await ready({ root: first.root });
      await again.runtime.memory.listScopes({ scopes: [scope] });
      expect(await again.runtime.memory.get(a.ref)).toMatchObject({ text: "winner", version: 2 });
      expect(await again.runtime.memory.get(b.ref)).toMatchObject({ text: "independent", version: 2 });
    });

    it.each(["revoke", "cancel"] as const)("批改等待 App 存储检查时 %s，拒绝项和余项重开均无写入", async stop => {
      const controller = new AbortController(), revocation = new AbortController();
      let armed = false, attempts = 0;
      const { runtime, root } = await ready({ revoked: revocation.signal, beforeWrite: async () => {
        if (!armed) return;
        attempts++;
        await Promise.resolve();
        if (stop === "cancel") controller.abort();
        else revocation.abort();
      } });
      const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable" }), item(b, { kind: "disable" })] });
      armed = true;
      const result = await runtime.memory.mutateBatch({ preview, signal: controller.signal });
      expect(attempts).toBe(1);
      const again = await ready({ root });
      await again.runtime.memory.listScopes({ scopes: [scope] });
      for (const entry of [a, b]) {
        expect(await again.runtime.memory.get(entry.ref)).toMatchObject({ text: entry.text, version: 1, status: "active" });
      }
      const reason = stop === "cancel" ? "cancelled" : "stopped";
      expect(result.results).toMatchObject([
        { status: "not-executed", reason, code: stop === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" },
        { status: "not-executed", reason },
      ]);
    });

    it("keeps a completed mutation and does not dispatch remaining items after cancellation", async () => {
      const { runtime, host } = await ready();
      const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "pause A" }), item(b, { kind: "disable", reason: "pause B" })] });
      const controller = new AbortController(), commit = host.storage.commit.bind(host.storage); let commits = 0;
      host.storage.commit = async (request) => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) { commits += 1; controller.abort(); } return receipt; };
      const result = await runtime.memory.mutateBatch({ preview, signal: controller.signal });
      expect(result.results).toMatchObject([{ status: "completed", version: 2 }, { status: "not-executed", reason: "cancelled" }]);
      expect(commits).toBe(1);
      expect((await runtime.memory.get(b.ref))?.disabled).toBeUndefined();
    });

    it("retains unknown commit facts, stops remaining items and reconciles after a real restart", async () => {
      const first = await ready();
      const a = await first.runtime.memory.write(input("A")), b = await first.runtime.memory.write(input("B"));
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(a, { kind: "update", change: { text: "A committed" } }), item(b, { kind: "disable", reason: "pause B" })] });
      const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
      let lost = false, commits = 0;
      first.host.storage.commit = async (request) => {
        const receipt = await commit(request);
        if (request.kind.endsWith("~memories")) { lost = true; commits += 1; throw new Error("Lost commit receipt"); }
        return receipt;
      };
      first.host.storage.get = async (request) => { if (lost && request.kind.endsWith("~memories")) throw new Error("Read unavailable during reconciliation"); return get(request); };
      expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "unknown" }, { status: "not-executed", reason: "stopped" }]);
      expect(commits).toBe(1);
      await first.runtime.shutdown(); runtimes.splice(runtimes.indexOf(first.runtime), 1);
      const again = await ready({ root: first.root });
      const result = await again.runtime.memory.mutateBatch({ preview: JSON.parse(JSON.stringify(preview)) });
      expect(result.results).toMatchObject([{ status: "completed", version: 2 }, { status: "completed", version: 2 }]);
      expect((await again.runtime.memory.get(a.ref))?.text).toBe("A committed");
    });

    it("reports a missing non-purge retry as unknown and does not dispatch its remaining item", async () => {
      const { runtime, host } = await ready();
      const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "Pause A" }), item(b, { kind: "disable", reason: "Pause B" })] });
      await runtime.memory.purge(a.ref, { expectedVersion: 1, operationId: "separate-purge" });
      let commits = 0;
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async (request) => { commits += 1; return commit(request); };
      expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([
        { status: "unknown", code: "MEMORY_NOT_FOUND" }, { status: "not-executed", reason: "stopped" },
      ]);
      expect(commits).toBe(0);
      expect((await runtime.memory.get(b.ref))?.version).toBe(1);
    });

    it("rechecks grants after preview and validates the entire decision before any dispatch", async () => {
      const { runtime, host, grants } = await ready();
      const a = await runtime.memory.write(input("A")), b = await runtime.memory.write(input("B"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(a, { kind: "disable", reason: "Pause A" }), item(b, { kind: "disable", reason: "Pause B" })] });
      let commits = 0;
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async (request) => { commits += 1; return commit(request); };
      const malformed = JSON.parse(JSON.stringify(preview));
      malformed.items[1].mutation = { kind: "unexpected-delete" };
      await expect(runtime.memory.mutateBatch({ preview: malformed })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      grants.enabled = false;
      expect((await runtime.memory.mutateBatch({ preview })).results).toMatchObject([
        { status: "unknown", code: "MEMORY_SCOPE_DENIED" }, { status: "not-executed", reason: "stopped" },
      ]);
      expect(commits).toBe(0);
      grants.enabled = true;
      expect((await runtime.memory.get(a.ref))?.version).toBe(1);
      expect((await runtime.memory.get(b.ref))?.version).toBe(1);
    });

    it("freezes a query before asynchronous Host reads and preserves entries outside a partial page", async () => {
      const { runtime, host } = await ready();
      const a = await runtime.memory.write(input("Alice A")), b = await runtime.memory.write(input("Alice B"));
      await runtime.memory.write({ ...input("Bob"), owner: "bob" });
      // The shorter foreign scope sorts first. Cover it and the first allowed address.
      const query = { ...scope, owner: "alice", limit: 1, scanLimit: 2 };
      const list = host.storage.list.bind(host.storage);
      host.storage.list = async (request) => { query.owner = "bob"; return list(request); };
      const page = await runtime.memory.page(query);
      expect(query.owner).toBe("bob");
      expect(page.items.map((entry) => entry.owner)).toEqual(["alice"]);
      expect((await runtime.memory.get(a.ref))?.text).toBe("Alice A");
      expect((await runtime.memory.get(b.ref))?.text).toBe("Alice B");
    });

    it("leaves all items undispatched on cancellation before the batch starts", async () => {
      const { runtime, host } = await ready();
      const entry = await runtime.memory.write(input("Remains"));
      const preview = await runtime.memory.preview({ ...scope, items: [item(entry, { kind: "disable", reason: "Pause" })] });
      let commits = 0;
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async (request) => { commits += 1; return commit(request); };
      const controller = new AbortController(); controller.abort();
      expect((await runtime.memory.mutateBatch({ preview, signal: controller.signal })).results).toMatchObject([{ status: "not-executed", reason: "cancelled" }]);
      expect(commits).toBe(0);
      expect((await runtime.memory.get(entry.ref))?.version).toBe(1);
    });


    it.each(["purge", "update"] as const)("reads once after the App decides, so another Runtime's %s during the decision is what it sees", async (change) => {
      let effect: (() => Promise<void>) | undefined;
      const first = await ready({ authorize: async (request) => {
        if (effect !== undefined && request.action === "read") {
          const run = effect; effect = undefined; await run();
        }
        return true;
      } });
      const entry = await first.runtime.memory.write(input("Original selected body"));
      const other = await ready({ root: first.root });
      await other.runtime.memory.listScopes({ scopes: [scope] });
      effect = async () => {
        if (change === "purge") await other.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "other-purge" });
        else await other.runtime.memory.update(entry.ref, { text: "Another person's newer body" }, { expectedVersion: 1, operationId: "other-edit" });
      };
      if (change === "purge") {
        const result = await first.runtime.memory.page(scope);
        expect(result.items).toEqual([]);
        expect(result.total).toEqual({ kind: "exact", value: 0 });
        expect(await first.runtime.memory.get(entry.ref)).toBeUndefined();
      } else {
        expect((await first.runtime.memory.page(scope)).items.map((one) => one.text)).toEqual(["Another person's newer body"]);
        expect((await first.runtime.memory.get(entry.ref))?.text).toBe("Another person's newer body");
      }
    });

    /*
     * Crossing the Host page limit needs more records than one page holds, and that page is a fixed 1,000 per request
     * (not configurable), so 1,001 real writes are the least that proves it. Each write is fsync'd: about 15 s on a quiet
     * machine, past 60 s at a load average near 26. Nothing here claims a speed, so the limit only has to catch a hang.
     */
    it("honors a configured total budget above the Host page limit using bounded pages", async () => {
      const { runtime, host } = await ready({ limits: { maxPageItems: 2000, maxScanRecords: 2000 } });
      for (let at = 0; at < 1001; at += 1) await runtime.memory.write(input(`Bounded result ${at}`));
      const list = host.storage.list.bind(host.storage), sizes: number[] = [];
      host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) sizes.push(request.limit!); return list(request); };
      const result = await runtime.memory.page(scope);
      expect(result.items).toHaveLength(1001);
      expect(new Set(result.items.map((entry) => entry.ref.id)).size).toBe(1001);
      expect(result.total).toEqual({ kind: "exact", value: 1001 });
      expect(result.scanned).toBe(1001);
      expect(sizes).toHaveLength(2);
      expect(sizes.every((limit) => limit <= 1000)).toBe(true);
    }, 300_000);

    it("does not return a late creation receipt after a fixed batch has observed its purge", async () => {
      const first = await ready();
      let release!: () => void, arrived!: () => void;
      const barrier = new Promise<void>((resolve) => { release = resolve; });
      const committed = new Promise<void>((resolve) => { arrived = resolve; });
      const commit = first.host.storage.commit.bind(first.host.storage); let hold = true;
      first.host.storage.commit = async (request) => {
        const receipt = await commit(request);
        if (hold && request.kind.endsWith("~memories")) { hold = false; arrived(); await barrier; }
        return receipt;
      };
      const pending = first.runtime.memory.write(input("Purged before first receipt")).then(
        (entry) => ({ status: "returned" as const, entry }), (error: unknown) => ({ status: "rejected" as const, error }));
      try {
        await committed;
        const entry = (await first.runtime.memory.page(scope)).items[0]!;
        const preview = await first.runtime.memory.preview({ ...scope, items: [item(entry, { kind: "purge" }, "planned-purge")] });
        const other = await ready({ root: first.root }); await other.runtime.memory.listScopes({ scopes: [scope] });
        await other.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "other-purge" });
        expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "already-absent" }]);
        release();
        expect(await pending).toMatchObject({ status: "rejected", error: { code: "STORAGE_CONFLICT" } });
        expect(await first.runtime.memory.get(entry.ref)).toBeUndefined();
        expect((await other.runtime.memory.page(scope)).items).toEqual([]);
      } finally { release(); await pending; }
    });

    it.each(["scan", "read"] as const)("reports unavailable before I/O when a store lacks the %s management port", async (missing) => {
      let lists = 0, scans = 0;
      const memory = createMemoryStore({ newId: () => "one", store: {
        list: async () => { lists += 1; return []; }, get: async () => undefined,
        ...(missing === "read" ? { scan: async () => {
          scans += 1;
          return { rows: [], exhausted: true, scanned: 0, cost: { directoryEntries: 0, directoryEnumerations: 0,
            directoryTraversal: "bounded" as const, metadataReads: 0, bodyReads: 0 } };
        } } : {}),
        put: async () => { throw new Error("No write expected"); }, purge: async () => { throw new Error("No purge expected"); },
      }, binding: { appId: "prologue.management-test", context: { consumer: "manager", currentScene: "coding", purpose: "management" },
        policy: policy(), authority: {
          authorize: async (request) => ({ allowed: request.appId === "prologue.management-test"
            && request.scopes.every((one) => one.scope === "user" && one.owner === "alice") && request.context.consumer === "manager" }) } } });
      await expect(memory.page(scope)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      expect(lists).toBe(0);
      expect(scans).toBe(0);
    });

    it("does not equate an absent purged record with this operation committing", async () => {
      const first = await ready();
      const entry = await first.runtime.memory.write(input("Forget me"));
      const preview = await first.runtime.memory.preview({ ...scope, items: [item(entry, { kind: "purge" })] });
      expect((await first.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "completed", version: 2 }]);
      const again = await ready({ root: first.root });
      expect((await again.runtime.memory.mutateBatch({ preview })).results).toMatchObject([{ status: "already-absent" }]);
      expect((await again.runtime.memory.page(scope)).items).toEqual([]);
    });
  });
});

describe("memory-final-authority", () => {
  const APP = { appId: "memory.final-authority", appVersion: "1.0.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

  type WaitingCall = { consumer: string; armed: boolean; waitClock: boolean; waiting: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> };
  const waitingCall = (consumer: string): WaitingCall => ({ consumer, armed: true, waitClock: false, waiting: deferred(), release: deferred() });

  // The App revokes a caller as its unified permission service would: decisions already handed out abort, new ones are refused.
  async function ready(options: { root?: string } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-final-authority-"));
    if (!roots.includes(root)) roots.push(root);
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const allowed = new Set(["alpha", "beta", "test-person"]), calls = new AsyncLocalStorage<WaitingCall>();
    const revocations = new Map<string, AbortController>(), decided: MemoryAuthorizationRequest[] = [];
    const revoke = (consumer: string) => { allowed.delete(consumer); revocations.get(consumer)?.abort(); };
    const authority: MemoryAuthority = { ...fixture.memoryAuthority,
      authorize: async request => {
        const call = calls.getStore();
        // Wait at the first Host clock read after this decision: only the commit fence can still stop the write.
        if (call?.armed) { call.armed = false; call.waitClock = true; }
        decided.push(request);
        let controller = revocations.get(request.context.consumer);
        if (controller === undefined || controller.signal.aborted) revocations.set(request.context.consumer, controller = new AbortController());
        return { allowed: allowed.has(request.context.consumer), revoked: controller.signal };
      },
    };
    const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host);
    host.readClock = async () => {
      const reading = await readClock(), call = calls.getStore();
      if (call?.waitClock) { call.waitClock = false; call.waiting.resolve(); await call.release.promise; }
      return reading;
    };
    const runtime = await openForInspection({ app: APP, host, config: { memory: { ...fixture.config.memory,
      taxonomy: { ...fixture.config.memory.taxonomy, kinds: { values: [{ id: "fact", label: "Fact" }, { id: "convention", label: "Convention" }], default: "convention" } },
    } }, memoryAuthority: authority });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage), writes: string[] = [];
    host.storage.commit = async request => { writes.push(request.kind); return commit(request); };
    const bound = (consumer: string) => runtime.bindMemory({ consumer, currentScene: "coding", purpose: "management" });
    return { runtime, root, revoke, calls, decided, bound, writes };
  }
  const input = (text: string) => ({ ...OWNER, text, origin: "person" });

  describe("a revoke reaches the final Memory commit fence", () => {
    it.each(["formal", "candidate"] as const)("rejects a real Node %s write revoked during the final lifecycle clock wait", async kind => {
      const a = await ready(), call = waitingCall("alpha");
      const target = { ...input("must not persist"), meta: { kind: "fact" } };
      const writing = a.calls.run(call, () => kind === "formal" ? a.bound("alpha").memory.write(target)
        : a.bound("alpha").candidates.propose(target, { expectedVersion: 0, operationId: "revoked-candidate-target" }));
      const outcome = writing.then(value => ({ value }), error => ({ error }));
      await call.waiting.promise;
      a.revoke("alpha");
      call.release.resolve();
      expect(await outcome).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(a.writes).toEqual([]);
      const reopened = await ready({ root: a.root });
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });

    it("keeps two callers and targets separate on the one write queue", async () => {
      const a = await ready(), alpha = waitingCall("alpha"), beta = waitingCall("beta");
      const first = a.calls.run(alpha, () => a.bound("alpha").memory.write({ ...input("alpha formal"), meta: { kind: "fact" } }))
        .then(value => ({ value }), error => ({ error }));
      await alpha.waiting.promise;
      // One record owner serializes its writes: the second caller waits behind the first, and alpha's revoke stops only alpha.
      const second = a.calls.run(beta, () => a.bound("beta").candidates.propose(input("beta candidate"), { operationId: "beta", expectedVersion: 0 }));
      a.revoke("alpha"); alpha.release.resolve();
      expect(await first).toMatchObject({ error: { code: "MEMORY_SCOPE_DENIED" } });
      await beta.waiting.promise;
      beta.release.resolve();
      const candidate = await second;
      expect(a.decided.some(request => request.context.consumer === "beta" && (request.refs ?? []).some(ref => ref.id === candidate.ref.id))).toBe(true);
      expect(a.decided.some(request => request.context.consumer === "alpha" && (request.refs ?? []).some(ref => ref.kind === "memory"))).toBe(true);
      const reopened = await ready({ root: a.root });
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ text: "beta candidate" });
    });

    it("commits a write allowed at its decision point when nothing is revoked", async () => {
      const a = await ready(), call = waitingCall("alpha");
      const writing = a.calls.run(call, () => a.bound("alpha").memory.write({ ...input("allowed at decision point"), meta: { kind: "fact" } }));
      await call.waiting.promise;
      call.release.resolve();
      const entry = await writing;
      expect(entry.text).toBe("allowed at decision point");
      expect(a.writes.filter(kind => kind.endsWith("~memories"))).toHaveLength(1);
      const reopened = await ready({ root: a.root });
      expect((await reopened.runtime.memory.list(OWNER)).map(row => row.text)).toEqual([entry.text]);
    });

    it("also checks the revoke signal for a store without persistence", async () => {
      const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
      const revoked = new AbortController(); revoked.abort();
      const store = createMemoryStore({ newId: () => "no-store", binding: { ...fixture.binding, authority: {
        ...fixture.memoryAuthority, authorize: async () => ({ allowed: true, revoked: revoked.signal }),
      } } });
      await expect(store.write(input("no in-memory bypass"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });
  });
});

describe("memory-project-scope", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mem-project-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const ready = (): Promise<Runtime> => {
    const f = memoryFixture(APP.appId, [{ scope: "project", owner: "project-a" }, { scope: "project", owner: "project-b" }, { scope: "user", owner: "alice" }], ["write", "read"]);
    return openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }), preset: "local-agent", config: f.config, memoryAuthority: f.memoryAuthority });
  };

  describe("project 作用域的记忆", () => {
    it("**两个项目各在各的格子里：召回、列举、整格删除都不越界，重启后仍是如此**", async () => {
      const first = await ready();
      const a = { scope: "project" as const, owner: "project-a" };
      const b = { scope: "project" as const, owner: "project-b" };
      await first.memory.write({ ...a, text: "A 项目的术语：北极星指标叫 NSM", origin: "chat 2026-09-28" });
      await first.memory.write({ ...b, text: "B 项目的术语：北极星指标叫 KPI-1", origin: "chat 2026-09-28" });
      await first.memory.write({ scope: "user", owner: "alice", text: "回答用要点列表", origin: "chat 2026-09-28" });
      expect((await first.memory.recall({ receiptId: "memory-project-scope-recall-1", scopes: [a], keywords: ["北极星"] })).hits.map((hit) => hit.entry.text)).toEqual(["A 项目的术语：北极星指标叫 NSM"]);
      expect((await first.memory.list(b)).map((entry) => entry.text)).toEqual(["B 项目的术语：北极星指标叫 KPI-1"]);
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [a, b] });
        expect((await second.memory.list(a)).map((entry) => entry.scope)).toEqual(["project"]);
        const preview = (await second.memory.previewScope(a));
        await second.memory.removeScope({ operationId: "remove-scope", ...a, fingerprint: preview.fingerprint });
        expect((await second.memory.list(a))).toEqual([]);
        expect((await second.memory.list(b)).map((entry) => entry.text)).toEqual(["B 项目的术语：北极星指标叫 KPI-1"]);
      } finally {
        await second.shutdown();
      }
    });
  });
});
