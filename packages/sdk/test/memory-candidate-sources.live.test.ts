import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemorySourceIdentity, type MemorySourcePort, type MemorySourceSnapshot, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "source.candidates", appVersion: "1.0.0" };
const OWNER = { scope: "project" as const, owner: "0f3e9f32-98a1-4a45-8a0d-571bf3e9a3a9" };
const REF = { eventId: "session-1.input-1", version: "v1" };
const INPUT = { ...OWNER, text: "Use pnpm", origin: "verified conversation", sources: [REF] };
const CREATE = { expectedVersion: 0, operationId: "learn.round-1.draft-1" };
const DECIDE = { expectedVersion: 1, operationId: "accept.draft-1" };
type Original = MemorySourceSnapshot & { state: "current" | "withdrawn" | "forgotten" | "cancelled" };
const directories: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

/** The App's original and body-free forget marker live outside the SDK store. */
function sourceOwner(dir: string) {
  const file = join(dir, "input-original.json"), suppressed = join(dir, "forgotten-events.json");
  const save = (value: Original) => { writeFileSync(`${file}.tmp`, JSON.stringify(value)); renameSync(`${file}.tmp`, file); };
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Original;
  try { read(); } catch { save({ ...REF, speaker: { kind: "person", id: "alice" }, derivation: "original", occurredAtMs: 1000,
    text: "For this repository use pnpm, unless this is a quoted example.", state: "current" }); }
  const forgotten = () => { try { return (JSON.parse(readFileSync(suppressed, "utf8")) as string[]).includes(REF.eventId); } catch { return false; } };
  const change = (patch: Partial<Original>) => save({ ...read(), ...patch });
  const identity = (source: Original): MemorySourceIdentity => {
    const { text: _text, state: _state, ...facts } = source; return facts;
  };
  let resolves = 0, checks = 0;
  const port: MemorySourcePort = {
    async resolve(request) {
      resolves += 1;
      const source = read();
      if (request.appId !== APP.appId || request.target.scope !== OWNER.scope || request.target.owner !== OWNER.owner
        || request.refs.length !== 1 || request.refs[0]?.eventId !== source.eventId || request.refs[0]?.version !== source.version
        || source.state !== "current" || forgotten()) return [];
      const { state: _state, ...snapshot } = source; return [snapshot];
    },
    async check(request) {
      checks += 1;
      const source = read();
      return source.state === "current" && !forgotten() && request.identities.length === 1
        && isDeepStrictEqual(request.identities[0], identity(source));
    },
  };
  return { port, change, read, identity: () => identity(read()), counts: () => ({ resolves, checks }),
    forget: () => writeFileSync(suppressed, JSON.stringify([REF.eventId])) };
}

async function ready(options: { dir?: string; owners?: (typeof OWNER)[]; sources?: "none" | ((port: MemorySourcePort) => MemorySourcePort) } = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "prologue-source-candidate-"));
  if (!directories.includes(dir)) directories.push(dir);
  const original = sourceOwner(dir), host = createNodeHost({ storageRoot: join(dir, "store") });
  const fixture = memoryFixture(APP.appId, options.owners ?? [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority,
    ...(options.sources === "none" ? {} : { memorySources: options.sources?.(original.port) ?? original.port }) });
  runtimes.push(runtime);
  const commit = host.storage.commit.bind(host.storage); let commits = 0;
  host.storage.commit = async (request) => { if (request.kind.endsWith("~memory-candidates") || request.kind.endsWith("~memories")) commits += 1; return commit(request); };
  return { dir, host, runtime, original, commits: () => commits };
}

describe("可信来源候选的条件创建与决定", () => {
  it("真实 UUID owner、重启同操作复用来源身份，接受保留关联而不重复存原文", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose(INPUT, CREATE);
    expect(candidate.sources).toEqual([first.original.identity()]);
    expect(JSON.stringify(candidate)).not.toContain("quoted example");
    const reopened = await ready({ dir: first.dir });
    const replay = await reopened.runtime.memoryCandidates.propose(INPUT, CREATE);
    expect(replay).toEqual(candidate); expect(reopened.commits()).toBe(0);
    const entry = await reopened.runtime.memoryCandidates.accept(replay.ref, DECIDE);
    const settled = await reopened.runtime.memoryCandidates.get(replay.ref);
    expect(settled).toMatchObject({ state: "accepted", entry: entry.ref, sources: candidate.sources });
    expect((await reopened.runtime.memory.get(entry.ref))?.text).toBe(INPUT.text);
  });

  it("跨 Runtime 同操作竞争只创建一条，换内容不覆写", async () => {
    const first = await ready(), second = await ready({ dir: first.dir });
    const [one, two] = await Promise.all([first.runtime.memoryCandidates.propose(INPUT, CREATE), second.runtime.memoryCandidates.propose(INPUT, CREATE)]);
    expect(one.ref).toEqual(two.ref);
    expect(await second.runtime.memoryCandidates.list(OWNER)).toHaveLength(1);
    await expect(second.runtime.memoryCandidates.propose({ ...INPUT, text: "Use yarn" }, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await first.runtime.memoryCandidates.get(one.ref))?.text).toBe(INPUT.text);
  });

  it("不同作业不把同一来源升级为独立重复，也不按相同正文合并来源", async () => {
    const { runtime } = await ready();
    const one = await runtime.memoryCandidates.propose(INPUT, CREATE);
    const two = await runtime.memoryCandidates.propose(INPUT, { expectedVersion: 0, operationId: "another-job" });
    expect(one.ref).not.toEqual(two.ref);
    expect(new Set([...(one.sources ?? []), ...(two.sources ?? [])].map((source) => source.eventId)).size).toBe(1);
    expect(one.meta.basis).toBeUndefined(); expect(two.meta.basis).toBeUndefined();
  });

  it("同操作在不同 owner 各有独立候选与正式关联，不能跨 owner 重用", async () => {
    const second = { ...OWNER, owner: "178e89eb-07a2-4cf7-917b-491459944fba" };
    const setup = await ready({ owners: [OWNER, second] });
    const { sources: _sources, ...manual } = INPUT;
    const one = await setup.runtime.memoryCandidates.propose(manual, CREATE);
    const two = await setup.runtime.memoryCandidates.propose({ ...manual, ...second }, CREATE);
    expect(one.ref.id).not.toBe(two.ref.id);
    const firstEntry = await setup.runtime.memoryCandidates.accept(one.ref, DECIDE);
    const secondEntry = await setup.runtime.memoryCandidates.accept(two.ref, DECIDE);
    expect(firstEntry.ref.id).not.toBe(secondEntry.ref.id);
    const reopened = await ready({ dir: setup.dir, owners: [OWNER, second] });
    await reopened.runtime.memoryCandidates.hydrate([OWNER, second]);
    expect((await reopened.runtime.memoryCandidates.get(one.ref))?.entry).toEqual(firstEntry.ref);
    expect((await reopened.runtime.memoryCandidates.get(two.ref))?.entry).toEqual(secondEntry.ref);
  });

  it("正式写已生效而关联回执失败，重启保留来源并只补同一关联", async () => {
    const first = await ready(), candidate = await first.runtime.memoryCandidates.propose(INPUT, CREATE);
    const commit = first.host.storage.commit.bind(first.host.storage); let candidateWrites = 0;
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memory-candidates") && ++candidateWrites === 2) throw new Error("association unavailable");
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) first.original.change({ state: "withdrawn" });
      return receipt;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toThrow("association unavailable");
    const reopened = await ready({ dir: first.dir });
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const entry = await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
    expect(await reopened.runtime.memory.list(OWNER)).toHaveLength(1);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ entry: entry.ref, sources: candidate.sources, state: "accepted" });
    expect(reopened.commits()).toBe(1);
  });

  it("旧 shape 2 无来源候选仍可管理并沿原地址人工接受，不伪造来源", async () => {
    const owner = { scope: "project" as const, owner: "old" }, setup = await ready({ owners: [owner], sources: "none" });
    const id = "legacy-candidate";
    const row = { id, version: 1, ...owner, text: "Legacy preference", origin: "legacy conversation", tags: [], state: "pending",
      createdAtMs: 1000, meta: { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } } };
    await setup.runtime.store.commit({ kind: "memory-candidates", id: `owner.project-old.${id}.v1`, expectedVersion: 0,
      metadata: { scope: "owner.project-old", rowId: id, version: 1, state: "active", shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    await setup.runtime.memoryCandidates.hydrate([owner]);
    const ref = (await setup.runtime.memoryCandidates.list(owner))[0]!.ref;
    expect((await setup.runtime.memoryCandidates.get(ref))?.sources).toBeUndefined();
    const entry = await setup.runtime.memoryCandidates.accept(ref, DECIDE);
    expect(entry.ref.id).toBe("once.project.3.old.candidate.legacy-candidate");
    const reopened = await ready({ dir: setup.dir, owners: [owner], sources: "none" });
    await reopened.runtime.memoryCandidates.hydrate([owner]);
    expect((await reopened.runtime.memoryCandidates.accept(ref, DECIDE)).ref).toEqual(entry.ref);
    expect((await reopened.runtime.memoryCandidates.get(ref))?.sources).toBeUndefined();
  });

  it.each(["old-shape", "missing-identity", "missing-sources", "different-source-event", "different-source-version"])("%s 不得把带来源候选伪装成旧人工候选", async (corruption) => {
    const setup = await ready(), candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    const stored = (await setup.runtime.store.list({ kind: "memory-candidates" })).records[0]!;
    let secureBody = await setup.runtime.store.readSecure({ kind: "memory-candidates", id: stored.id });
    if (corruption !== "old-shape") {
      const raw = JSON.parse(new TextDecoder().decode(secureBody)) as Record<string, unknown> & { sources?: MemorySourceIdentity[] };
      if (corruption === "missing-identity") { delete raw.creation; delete raw.sources; }
      else if (corruption === "missing-sources") delete raw.sources;
      else raw.sources = [{ ...raw.sources![0]!, ...(corruption === "different-source-event" ? { eventId: "another-event" } : { version: "v2" }) }];
      secureBody = new TextEncoder().encode(JSON.stringify(raw));
    }
    await setup.runtime.store.commit({ kind: "memory-candidates", id: stored.id, expectedVersion: stored.version,
      metadata: { ...stored.metadata, ...(corruption === "old-shape" ? { shape: 2 } : {}) }, secureBody });
    const committed = setup.commits();
    await expect(setup.runtime.memoryCandidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(setup.commits()).toBe(committed);
    const reopened = await ready({ dir: setup.dir });
    await expect(reopened.runtime.memoryCandidates.hydrate([OWNER])).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(reopened.commits()).toBe(0);
    expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
  });

  it.each(["withdrawn", "cancelled"] as const)("%s 来源不产生候选，原人工候选仍可接受", async (state) => {
    const setup = await ready(); setup.original.change({ state });
    await expect(setup.runtime.memoryCandidates.propose(INPUT, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(setup.commits()).toBe(0);
    const { sources: _sources, ...manual } = INPUT;
    const candidate = await setup.runtime.memoryCandidates.propose(manual, { expectedVersion: 0, operationId: "manual" });
    expect((await setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).text).toBe(INPUT.text);
  });

  it("缺 Port 拒绝带来源创建且零写，当前已有候选仍可管理", async () => {
    const first = await ready(), one = await first.runtime.memoryCandidates.propose(INPUT, CREATE);
    const closed = await ready({ dir: first.dir, sources: "none" });
    await expect(closed.runtime.memoryCandidates.propose(INPUT, CREATE)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect(closed.commits()).toBe(0);
    await closed.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await closed.runtime.memoryCandidates.get(one.ref))?.sources).toEqual(one.sources);
    await expect(closed.runtime.memoryCandidates.accept(one.ref, DECIDE)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    await closed.runtime.memoryCandidates.discard(one.ref, { expectedVersion: 1, operationId: "discard" });
  });

  it("来源改版后旧候选不能接受，新版保留同事件身份；about 不自动覆盖", async () => {
    const setup = await ready(), candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    setup.original.change({ version: "v2", about: { eventId: "other-input", version: "1" } });
    await expect(setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    const next = await setup.runtime.memoryCandidates.propose({ ...INPUT, sources: [{ ...REF, version: "v2" }] }, { expectedVersion: 0, operationId: "next-version" });
    expect(next.sources?.[0]).toMatchObject({ eventId: REF.eventId, version: "v2", about: { eventId: "other-input", version: "1" } });
    expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("遗忘抑制先持久保存，删除后不同 job/版本重放均拒绝且重启不复活", async () => {
    const first = await ready(), candidate = await first.runtime.memoryCandidates.propose(INPUT, CREATE);
    const entry = await first.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
    first.original.forget();
    await first.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "forget-entry" });
    await first.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "forget-candidate" });
    const reopened = await ready({ dir: first.dir });
    await expect(reopened.runtime.memoryCandidates.propose(INPUT, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    reopened.original.change({ version: "v2" });
    await expect(reopened.runtime.memoryCandidates.propose({ ...INPUT, sources: [{ ...REF, version: "v2" }] }, { expectedVersion: 0, operationId: "new-job" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(reopened.commits()).toBe(0); expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("Registry 准备期间撤回来源，最终提交门阻止候选写入", async () => {
    const setup = await ready();
    const get = setup.host.storage.get.bind(setup.host.storage);
    setup.host.storage.get = async (request) => {
      const result = await get(request);
      if (request.kind.endsWith("~memory-candidates") && setup.original.counts().checks > 0) setup.original.change({ state: "withdrawn" });
      return result;
    };
    await expect(setup.runtime.memoryCandidates.propose(INPUT, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(setup.commits()).toBe(0); expect(await setup.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("来源 resolve 等待中取消，迟到结果不落盘且固定入参不被改写", async () => {
    const entered = deferred(), release = deferred();
    const setup = await ready({ sources: (port) => ({ ...port, resolve: async (request) => { entered.resolve(); await release.promise; return port.resolve(request); } }) });
    const controller = new AbortController(), request = { ...INPUT, sources: [{ ...REF }] };
    const operation = { ...CREATE, signal: controller.signal };
    const pending = setup.runtime.memoryCandidates.propose(request, operation);
    request.sources[0]!.eventId = "forged"; request.text = "Changed"; operation.operationId = "changed";
    await entered.promise; controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" }); release.resolve();
    expect(setup.commits()).toBe(0);
    expect(await setup.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    const candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    expect(candidate.text).toBe(INPUT.text); expect(candidate.sources?.[0]?.eventId).toBe(REF.eventId);
  });

  it("提交已生效但回执丢失，重读实际创建返回原候选", async () => {
    const setup = await ready(), commit = setup.host.storage.commit.bind(setup.host.storage); let failed = false;
    setup.host.storage.commit = async (request) => {
      const result = await commit(request);
      if (!failed && request.kind.endsWith("~memory-candidates")) { failed = true; throw new Error("lost receipt"); }
      return result;
    };
    const candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    expect(failed).toBe(true); expect(setup.commits()).toBe(1);
    expect((await setup.runtime.memoryCandidates.propose(INPUT, CREATE)).ref).toEqual(candidate.ref);
    expect(setup.commits()).toBe(1);
  });

  it.each([undefined, 1500])("来源等待跨过正式期限且候选期限为 %s，不写入已到期正文", async (candidateExpiry) => {
    let now = 1000, accepting = false, setup!: Awaited<ReturnType<typeof ready>>;
    setup = await ready({ sources: (port) => ({ ...port, check: async (request) => {
      if (accepting && setup.commits() >= 2) now = 2000;
      return port.check(request);
    } }) });
    const clock = setup.host.readClock.bind(setup.host);
    setup.host.readClock = async () => ({ ...await clock(), wallTimeMs: now });
    const candidate = await setup.runtime.memoryCandidates.propose({ ...INPUT,
      ...(candidateExpiry === undefined ? {} : { meta: { expiresAtMs: candidateExpiry } }) }, CREATE);
    accepting = true;
    await expect(setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE,
      { meta: { ...candidate.meta, expiresAtMs: 1500 } })).rejects.toMatchObject({ code: candidateExpiry === undefined ? "MEMORY_SCOPE_DENIED" : "MEMORY_CANDIDATE_EXPIRED" });
    expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
  });

  it("决定的来源检查等待中取消，不等待迟到来源且不占用候选", async () => {
    const entered = deferred(), release = deferred(); let deciding = false;
    const setup = await ready({ sources: (port) => ({ ...port, check: async (request) => {
      if (deciding) { entered.resolve(); await release.promise; }
      return port.check(request);
    } }) });
    const candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    deciding = true; const controller = new AbortController();
    const pending = setup.runtime.memoryCandidates.accept(candidate.ref, { ...DECIDE, signal: controller.signal });
    const result = pending.then(() => "committed", (error: { code?: string }) => error.code);
    await entered.promise; controller.abort();
    try { expect(await Promise.race([result, new Promise<string>((done) => setTimeout(() => done("still waiting"), 100))])).toBe("CANCELLED"); }
    finally { release.resolve(); await result; }
    expect(setup.commits()).toBe(1);
    await setup.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard-cancelled" });
  });

  it("创建重放的来源检查可取消，迟到结果不返回正文或改变原候选", async () => {
    const entered = deferred(), release = deferred(); let replaying = false;
    const setup = await ready({ sources: (port) => ({ ...port, check: async (request) => {
      if (replaying) { entered.resolve(); await release.promise; }
      return port.check(request);
    } }) });
    const candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    replaying = true; const controller = new AbortController();
    const result = setup.runtime.memoryCandidates.propose(INPUT, { ...CREATE, signal: controller.signal })
      .then(() => "returned", (error: { code?: string }) => error.code);
    await entered.promise; controller.abort();
    try { expect(await Promise.race([result, new Promise<string>((done) => setTimeout(() => done("still waiting"), 100))])).toBe("CANCELLED"); }
    finally { release.resolve(); await result; }
    expect(await result).toBe("CANCELLED"); expect(setup.commits()).toBe(1);
    expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toEqual(candidate);
  });

  it("正式提交后来源撤回只补关联，重启同操作不重写且仍可清除", async () => {
    const setup = await ready(), candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let formalWrites = 0;
    setup.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) { formalWrites += 1; setup.original.change({ state: "withdrawn" }); }
      return receipt;
    };
    const entry = await setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
    const reopened = await ready({ dir: setup.dir });
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).ref).toEqual(entry.ref);
    expect(formalWrites).toBe(1); expect(reopened.commits()).toBe(0);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", entry: entry.ref, sources: candidate.sources });
    await reopened.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "clear-formal" });
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear-candidate" });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]); expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("调用者不能自报说话者，重复引用或非零创建版本均在写前拒绝", async () => {
    const setup = await ready();
    await expect(setup.runtime.memoryCandidates.propose({ ...INPUT, sources: [{ ...REF, speaker: { kind: "person", id: "fake" } }] } as never, CREATE))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(setup.runtime.memoryCandidates.propose({ ...INPUT, sources: [REF, REF] }, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(setup.runtime.memoryCandidates.propose(INPUT, { ...CREATE, expectedVersion: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(setup.runtime.memoryCandidates.propose({ ...INPUT, tags: [1] } as never, CREATE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(setup.original.counts().resolves).toBe(0); expect(setup.commits()).toBe(0);
  });
});
