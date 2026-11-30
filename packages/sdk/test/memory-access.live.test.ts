import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLocalMemoryAuthority, createRuntime, type MemoryAuthorizationRequest, type MemoryPolicyConfig, type Runtime, type VectorBackend } from "../src/index.js";
import { exportMemories, importMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";

const OWNER = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
const indexedHosts: ReturnType<typeof createNodeHost>[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const host of indexedHosts.splice(0)) await host.closeStorage();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: {
    version: 1,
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
  const runtime = await createRuntime({ app: { appId, appVersion: "0.1.0" }, host, ...(options.vector === undefined ? {} : { vectorRecall: options.vector }), config: { memory: options.policy ?? policy() },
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

  it("App 显式传入 createLocalMemoryAuthority() 时，单用户本机记忆用默认分类开箱可用（读 explicit 与 task）", async () => {
    const root = mkdtempSync(join(tmpdir(), "prologue-memory-local-")); roots.push(root);
    const runtime = await createRuntime({ app: { appId: "prologue.memory-local", appVersion: "0.1.0" },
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
    const runtime = await createRuntime({ app: { appId: "prologue.memory-own", appVersion: "0.1.0" },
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
    const record = (await runtime.store.list({ kind: "memories" })).records.find((one) => one.id.includes(stale.ref.id))!;
    const body = await runtime.store.readSecure({ kind: "memories", id: record.id });
    await runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version, metadata: { ...record.metadata, shape: 99 }, secureBody: body });
    expect((await runtime.memory.list(OWNER)).map((entry) => entry.ref.id)).toEqual([healthy.ref.id]);
    expect((await task(runtime, "coding").memory.listScopes({ scopes: [OWNER] })).map((entry) => entry.ref.id)).toEqual([healthy.ref.id]);
    await expect(runtime.memory.get(stale.ref)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
  });

  it("整范围读取里形状坏的单行（适用条件、候选关联）单独跳过；点名读取仍报错", async () => {
    const { runtime } = await ready();
    const bad = await runtime.memory.write({ ...input("Bad applicability"), meta: { appliesWhen: { plugins: ["editor"] } } });
    const good = await runtime.memory.write(input("Good"));
    const record = (await runtime.store.list({ kind: "memories" })).records.find((one) => one.id.includes(bad.ref.id))!;
    const value = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: record.id })));
    await runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version, metadata: record.metadata,
      secureBody: new TextEncoder().encode(JSON.stringify({ ...value, meta: { ...value.meta, appliesWhen: { plugins: "editor" } } })) });
    const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", facts: { plugins: ["editor"] } }).memory;
    expect((await reader.list(OWNER)).map((entry) => entry.ref.id)).toEqual([good.ref.id]);
    await expect(reader.get(bad.ref)).rejects.toBeInstanceOf(TypeError);
    const broken = await runtime.memoryCandidates.propose(input("Broken candidate"), { expectedVersion: 0, operationId: "broken" });
    const kept = await runtime.memoryCandidates.propose(input("Kept candidate"), { expectedVersion: 0, operationId: "kept" });
    const row = (await runtime.store.list({ kind: "memory-candidates" })).records.find((one) => one.id.includes(broken.ref.id))!;
    const raw = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memory-candidates", id: row.id })));
    await runtime.store.commit({ kind: "memory-candidates", id: row.id, expectedVersion: row.version, metadata: row.metadata,
      secureBody: new TextEncoder().encode(JSON.stringify({ ...raw, state: "accepted", entryId: "not a valid id!", entryVersion: 1 })) });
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
    const row = (await runtime.store.list({ kind: "memories" })).records[0]!;
    const body = new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: row.id }));
    expect(body).not.toContain("Private");
    expect(JSON.parse(body).deletedIdentity.namespace).toBe("private");
    grants.enabled = true;
    await runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge" });
    await expect(runtime.store.readSecure({ kind: "memories", id: row.id })).rejects.toBeDefined();
  });

  it("候选批准两侧动作均为accept，重试撤权不会漏出已提交正文；导入导出走相同门", async () => {
    const { runtime, requests, grants } = await ready();
    const candidate = await runtime.memoryCandidates.propose(input("Approved habit"), { expectedVersion: 0, operationId: "propose-180" });
    requests.length = 0;
    const accepted = await runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
    const approvals = requests.filter((request) => request.action === "approve");
    expect(approvals.flatMap((request) => request.refs ?? []).map((ref) => ref.kind)).toEqual(expect.arrayContaining(["memory", "memory-candidate"]));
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
    const row = (await first.runtime.store.list({ kind: "memories" })).records[0]!;
    const value = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind: "memories", id: row.id })));
    await first.runtime.store.commit({ kind: "memories", id: row.id, expectedVersion: row.version,
      metadata: { ...row.metadata, shape: 1 }, secureBody: new TextEncoder().encode(JSON.stringify({ ...value, meta: {} })) });
    expect((await first.runtime.memory.get(entry.ref))?.meta).toEqual({});
    expect(await task(first.runtime, "coding").memory.list(OWNER)).toEqual([]);
    const deniedPolicy = policy();
    const denied = await ready({ root: first.root, policy: { ...deniedPolicy, matrix: { ...deniedPolicy.matrix,
      rows: [{ id: "deny-management", selector: { consumers: ["manager"] }, deniedActions: ["read", "write"] }] } } });
    await denied.runtime.memory.hydrate([OWNER]);
    await expect(denied.runtime.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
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
      classification: { scenes: ["coding"], lifecycle: "conversation" }, appliesWhen: { plugins: ["editor"] }, evidence: [{ kind: "said", text: "Evidence text" }],
    } });
    const reader = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref, facts: { plugins: ["editor"] } }).memory;
    seen.length = 0;
    expect(await reader.get(entry.ref)).toEqual(entry);
    expect(seen).toHaveLength(1);
    const [request] = seen;
    expect(Object.keys(request!).sort()).toEqual(["action", "appId", "context", "operation", "origin", "refs", "scopes"]);
    expect(request).toMatchObject({ action: "read", operation: "read", origin: "model", scopes: [OWNER], refs: [entry.ref],
      context: { consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session.ref, facts: { plugins: ["editor"] } } });
    expect(Object.isFrozen(request)).toBe(true);
    expect(Object.isFrozen(request!.context.facts!.plugins)).toBe(true);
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

  it("候选许可不能代替正式目标许可：创建或合并预检拒绝时零占用，仍可丢弃", async () => {
    let denyFormal = false;
    const { runtime, host, grants } = await ready({ onAuthorize: async (request) => {
      // A read-only permission service may answer differently for candidate and formal targets.
      grants.enabled = !(denyFormal && request.action === "approve" && (request.refs ?? []).some((ref) => ref.kind === "memory"));
    } });
    const target = await runtime.memory.write(input("Target"));
    const create = await runtime.memoryCandidates.propose(input("Candidate create"), { expectedVersion: 0, operationId: "propose-301" });
    const merge = await runtime.memoryCandidates.propose(input("Candidate merge"), { expectedVersion: 0, operationId: "propose-302" });
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    denyFormal = true;
    await expect(runtime.memoryCandidates.accept(create.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(runtime.memoryCandidates.settleInto(merge.ref, { ref: target.ref, expectedVersion: 1, change: { text: "After" } },
      { by: "person" }, { expectedVersion: 1, operationId: "merge" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    expect((await runtime.memoryCandidates.get(create.ref))?.version).toBe(1);
    expect((await runtime.memoryCandidates.get(merge.ref))?.version).toBe(1);
    await runtime.memoryCandidates.discard(create.ref, { expectedVersion: 1, operationId: "discard-create" });
    await runtime.memoryCandidates.discard(merge.ref, { expectedVersion: 1, operationId: "discard-merge" });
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
      let entered!: () => void, release!: () => void, armed = false;
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const blocked = new Promise<void>((resolve) => { release = resolve; });
      const { runtime } = await ready({ onAuthorize: async (request) => {
        if (armed && request.action === "read" && (request.refs ?? []).some((ref) => ref.kind === "memory-candidate")) {
          armed = false; entered(); await blocked;
        }
      } });
      const candidate = await runtime.memoryCandidates.propose(input("Deleted candidate body"), { expectedVersion: 0, operationId: "propose-340" });
      armed = true;
      const reading = runtime.memoryCandidates.get(candidate.ref);
      const observed = reading.then((value) => ({ value }), (error: unknown) => ({ error }));
      await started;
      await runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard" });
      if (purge) await runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "purge" });
      release();
      if (purge) {
        expect(await observed).toEqual({ value: undefined });
        expect(await runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
      } else {
        expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
        expect((await runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
      }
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
      const reading = mode === "hydrate-update" ? runtime.memory.hydrate([OWNER]) : runtime.memory.get(entry.ref);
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
      await first.runtime.memory.hydrate([OWNER]);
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
      await first.runtime.memory.hydrate([OWNER]);
      expect((await first.runtime.memory.get(committed.ref))?.version).toBe(1);
      await second.runtime.memory.purge(committed.ref, { expectedVersion: 1, operationId: "purge-before-receipt" });
      if (observeBy === "get") expect(await first.runtime.memory.get(committed.ref)).toBeUndefined();
      else await first.runtime.memory.hydrate([OWNER]);
      release();
      expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
      expect(await first.runtime.memory.get(committed.ref)).toBeUndefined();
      expect(await second.runtime.memory.list(OWNER)).toEqual([]);
    }
  });

});
