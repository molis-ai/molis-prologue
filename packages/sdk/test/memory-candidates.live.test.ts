import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import {
  isTerminalEventType,
  memoryKeywords,
  type MemorySourceIdentity,
  type MemorySourcePort,
  type MemorySourceSnapshot,
  type Runtime,
  type MemoryAuthorizationRequest,
  type MemoryMeta,
  type MemoryAuthority,
  type MemoryPromotionPolicy,
  type MemoryExtractor,
  type MemoryFormationInput,
  type MemoryFormationSlot,
  type MemoryExtractionDraft,
  type MemoryPromoted,
  type MemoryScope,
  type ModelEvent,
  type PrologueHost,
  type PrologueError,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { createMemoryHost } from "../src/testing/api/index.js";

describe("memory-candidate-sources", () => {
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
    const fixture = memoryFixture(APP.appId, options.owners ?? [OWNER], ["write", "approve", "read"]);
    const runtime = await openForInspection({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      ...(options.sources === "none" ? {} : { memorySources: options.sources?.(original.port) ?? original.port }) });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage); let commits = 0;
    host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) commits += 1; return commit(request); };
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
      // The same record became active and keeps its source identities as provenance.
      expect(entry).toMatchObject({ ref: replay.ref, status: "active", sources: candidate.sources });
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
      await reopened.runtime.memory.listScopes({ scopes: [OWNER, second] });
      expect((await reopened.runtime.memory.get(one.ref))?.owner).toBe(OWNER.owner);
      expect((await reopened.runtime.memory.get(two.ref))?.owner).toBe(second.owner);
    });

    it("an unknown-shape candidate is never read or accepted; a whole-scope load skips it alone", async () => {
      const setup = await ready(), candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
      const stored = (await hostRows(setup.runtime).list({ kind: "memories" })).records[0]!;
      const secureBody = await hostRows(setup.runtime).readSecure({ kind: "memories", id: stored.id });
      await hostRows(setup.runtime).commit({ kind: "memories", id: stored.id, expectedVersion: stored.version,
        metadata: { ...stored.metadata, shape: 99 }, secureBody });
      const committed = setup.commits();
      await expect(setup.runtime.memoryCandidates.get(candidate.ref)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      await expect(setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      expect(setup.commits()).toBe(committed);
      const reopened = await ready({ dir: setup.dir });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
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
      await closed.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await closed.runtime.memoryCandidates.get(one.ref))?.sources).toEqual(one.sources);
      await expect(closed.runtime.memoryCandidates.accept(one.ref, DECIDE)).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
      await closed.runtime.memory.remove(one.ref, { expectedVersion: 1, operationId: "discard" });
    });

    it("来源改版后旧候选不能接受，新版保留同事件身份；about 不自动覆盖", async () => {
      const setup = await ready(), candidate = await setup.runtime.memoryCandidates.propose(INPUT, CREATE);
      setup.original.change({ version: "v2", about: { eventId: "other-input", version: "1" } });
      await expect(setup.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.status).toBe("candidate");
      const next = await setup.runtime.memoryCandidates.propose({ ...INPUT, sources: [{ ...REF, version: "v2" }] }, { expectedVersion: 0, operationId: "next-version" });
      expect(next.sources?.[0]).toMatchObject({ eventId: REF.eventId, version: "v2", about: { eventId: "other-input", version: "1" } });
      expect(await setup.runtime.memory.list(OWNER)).toEqual([]);
    });

    it("遗忘抑制先持久保存，删除后不同 job/版本重放均拒绝且重启不复活", async () => {
      const first = await ready(), candidate = await first.runtime.memoryCandidates.propose(INPUT, CREATE);
      const entry = await first.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
      first.original.forget();
      // The accepted candidate is the record itself: one purge forgets it.
      await first.runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "forget-entry" });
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
        if (request.kind.endsWith("~memories") && setup.original.counts().checks > 0) setup.original.change({ state: "withdrawn" });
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
        if (!failed && request.kind.endsWith("~memories")) { failed = true; throw new Error("lost receipt"); }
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
        if (accepting) now = 2000;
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
      expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.status).toBe("candidate");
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
      await setup.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard-cancelled" });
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
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).toEqual(entry);
      expect(formalWrites).toBe(1); expect(reopened.commits()).toBe(0);
      expect(entry).toMatchObject({ ref: candidate.ref, status: "active", sources: candidate.sources });
      await reopened.runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "clear-formal" });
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
});

describe("memory-candidate-settlement", () => {
  const APP = { appId: "prologue.candidate-settlement", appVersion: "0.1.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const dirs: string[] = [];
  const runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  async function ready(dir = mkdtempSync(join(tmpdir(), "prologue-candidate-settlement-"))) {
    if (!dirs.includes(dir)) dirs.push(dir);
    const host = createNodeHost({ storageRoot: join(dir, "store") });
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const policy = { ...fixture.config.memory, taxonomy: { ...fixture.config.memory.taxonomy,
      kinds: { values: [{ id: "convention", label: "Convention" }, { id: "preference", label: "Preference" }], default: "convention" } } };
    const runtime = await openForInspection({ app: APP, host, config: { memory: policy }, memoryAuthority: fixture.memoryAuthority });
    runtimes.push(runtime);
    return { dir, host, runtime };
  }

  describe("候选与正式记忆同一条记录：一次 CAS 的决定", () => {
    it("原始输入按字段内容比较，更新不改原键，清除后重开也不能复活", async () => {
      const { runtime, dir } = await ready();
      const original = { ...OWNER, idempotencyKey: "once", text: "Use pnpm", origin: "conversation", meta: { kind: "preference", source: "manual" } };
      const entry = await runtime.memory.write(original);
      const reordered = await runtime.memory.write({ ...original, meta: { source: "manual", kind: "preference" } });
      expect(reordered.ref).toEqual(entry.ref);
      await runtime.memory.update(entry.ref, { text: "Updated preference" }, { expectedVersion: 1, operationId: "update-31" });
      expect((await runtime.memory.write(original)).text).toBe("Updated preference");
      await runtime.memory.remove(entry.ref, { expectedVersion: 2, operationId: "remove-33" });
      await expect(runtime.memory.write(original)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await runtime.memory.purge(entry.ref, { expectedVersion: 3, operationId: "purge-35" });
      const reopened = await ready(dir);
      await expect(reopened.runtime.memory.write(original)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await reopened.runtime.memory.list(OWNER))).toEqual([]);
    });

    it("相同候选并发提议只产生一个候选，并发接受只有一个提交", async () => {
      const { runtime } = await ready();
      const request = { ...OWNER, text: "Use pnpm", origin: "conversation" };
      const proposed = await Promise.all([runtime.memoryCandidates.propose(request, { expectedVersion: 0, operationId: "propose-54" }), runtime.memoryCandidates.propose(request, { expectedVersion: 0, operationId: "propose-54" })]);
      expect(proposed[0]!.ref).toEqual(proposed[1]!.ref);
      const accepted = await Promise.allSettled(proposed.map((one, at) => runtime.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: `accept-${at}` })));
      expect(accepted.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      expect(accepted.find((one) => one.status === "rejected")).toMatchObject({ reason: { code: "MEMORY_NOT_ACCEPTED" } });
      expect(await runtime.memory.list(OWNER)).toMatchObject([{ ref: proposed[0]!.ref, status: "active", version: 2 }]);
      expect(await runtime.memoryCandidates.get(proposed[0]!.ref)).toBeUndefined();
    });

    it("接受回执丢失：同操作重试与重开都只确认原提交，不重写；改内容或改批准来源的重试明确拒绝", async () => {
      const first = await ready();
      const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-64" });
      const commit = first.host.storage.commit.bind(first.host.storage);
      let lose = true, writes = 0;
      first.host.storage.commit = async (input) => {
        const receipt = await commit(input); writes += 1;
        if (lose) { lose = false; throw new Error("receipt lost"); }
        return receipt;
      };
      const accepted = await first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
      expect(accepted).toMatchObject({ ref: candidate.ref, status: "active", version: 2, meta: { approvedBy: { by: "person" } } });
      expect(writes).toBe(1);
      expect(await first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).toEqual(accepted);
      await expect(first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }, { text: "Use npm" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(first.runtime.memoryCandidates.promote(candidate.ref, { policy: "auto", version: 1 }, { expectedVersion: 1, operationId: "promote" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(writes).toBe(1);
      const reopened = await ready(first.dir);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).toEqual(accepted);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([accepted]);
    });

    it("merge 一次原子提交目标的正文与批准并消费候选；回执丢失后重试不再改目标版本", async () => {
      const first = await ready();
      const entry = await first.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "preference" } });
      const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation",
        replacement: { ref: entry.ref, expectedVersion: 1 } }, { expectedVersion: 0, operationId: "propose-merge" });
      const batch = first.host.storage.commitBatch.bind(first.host.storage);
      let commits = 0;
      first.host.storage.commitBatch = async (inputs) => {
        // Target and candidate land together in one batch; its receipt is lost.
        const receipts = await batch(inputs); commits += 1;
        expect(inputs).toHaveLength(2);
        if (commits === 1) throw new Error("settle receipt lost");
        return receipts;
      };
      const target = { ref: entry.ref, expectedVersion: 1, change: { text: "Use pnpm" } }, options = { expectedVersion: 1, operationId: "settle" };
      const settled = await first.runtime.memoryCandidates.merge(candidate, target, { by: "person" }, options);
      expect(settled).toMatchObject({ ref: entry.ref, version: 2, text: "Use pnpm", meta: { kind: "preference", approvedBy: { by: "person" } } });
      expect(commits).toBe(1);
      expect(await first.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
      const reopened = await ready(first.dir);
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memoryCandidates.merge(candidate, target, { by: "person" }, options)).toEqual(settled);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([settled]);
      await expect(reopened.runtime.memoryCandidates.merge(candidate, { ...target, change: { text: "Use bun" } }, { by: "person" }, options))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it.each(["replay", "lost-ack"])("合并须绑定同文的具体候选和目标，不能拿另一次操作作成功凭据 (%s)", async mode => {
      const first = await ready();
      const entry = await first.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
      const propose = (operationId: string) => first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" },
        { expectedVersion: 0, operationId });
      const a = await propose("first-proposal"), b = await propose("second-proposal");
      expect(a.ref).not.toEqual(b.ref);
      const target = { ref: entry.ref, expectedVersion: 1, change: { text: "Use pnpm" } };
      const options = { expectedVersion: 1, operationId: "one-decision" };
      const other = await ready(first.dir);
      const applyA = () => first.runtime.memoryCandidates.merge(a, target, { by: "person" }, options);
      let landed = 0;
      if (mode === "replay") { await applyA(); landed++; }
      else {
        const storage = other.host.storage, batch = storage.commitBatch.bind(storage);
        storage.commitBatch = async inputs => {
          if (inputs.some(row => row.kind.endsWith("~memories"))) {
            await applyA();
            landed++;
            throw new Error("No confirmation of second commit");
          }
          return batch(inputs);
        };
      }
      await expect(other.runtime.memoryCandidates.merge(b, target, { by: "person" }, options))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(landed).toBe(1);
      const reopened = await ready(first.dir);
      const retry = await reopened.runtime.memoryCandidates.merge(a, target, { by: "person" }, options);
      expect(retry).toMatchObject({ ref: entry.ref, version: 2, text: "Use pnpm" });
      await expect(reopened.runtime.memoryCandidates.merge(b, target, { by: "person" }, options))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([b]);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([retry]);
    });

    it("目标版本已过期时冲突且候选仍待定；用当前版本作新决定", async () => {
      const { runtime } = await ready();
      const entry = await runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
      const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-201" });
      await runtime.memory.update(entry.ref, { text: "Use yarn" }, { expectedVersion: 1, operationId: "edit" });
      await expect(runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 1, change: { text: "Use pnpm" } }, { by: "person" }, { expectedVersion: 1, operationId: "stale" }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
      expect(await runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 2, change: { text: "Use pnpm" } }, { by: "person" }, { expectedVersion: 1, operationId: "current" }))
        .toMatchObject({ ref: entry.ref, version: 3, text: "Use pnpm" });
    });

    it.each([
      { text: " " },
      { text: "correction", origin: " " },
      { text: "correction", meta: { namespace: "other" } },
    ])("确定性非法变更在任何写入前拒绝：%j", async (change) => {
      const { runtime, host } = await ready();
      const entry = await runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
      const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-241" });
      const commit = host.storage.commit.bind(host.storage);
      let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memoryCandidates.merge(candidate, { ref: entry.ref, expectedVersion: 1, change },
        { by: "person" }, { expectedVersion: 1, operationId: "invalid" })).rejects.toMatchObject({ name: "PrologueError" });
      expect(writes).toBe(0);
      expect(await runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
    });

    it("本版本读不了的候选行不得读取或批准；整范围读取只跳过它", async () => {
      const first = await ready();
      const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "candidate", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-488" });
      const record = (await hostRows(first.runtime).list({ kind: "memories" })).records[0]!;
      const secureBody = await hostRows(first.runtime).readSecure({ kind: "memories", id: record.id });
      await hostRows(first.runtime).commit({ kind: "memories", id: record.id, expectedVersion: record.version,
        metadata: { ...record.metadata, shape: 99 }, secureBody });
      await expect(first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }))
        .rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      const fresh = await ready(first.dir);
      await fresh.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await fresh.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      expect(await fresh.runtime.memory.list(OWNER)).toEqual([]);
    });
  });
});

describe("memory-candidate-expiry", () => {
  const APP = { appId: "prologue.candidate-expiry", appVersion: "0.1.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const dirs: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  async function ready(options: { dir?: string; now?: number; authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean | void> } = {}) {
    const dir = options.dir ?? mkdtempSync(join(tmpdir(), "prologue-candidate-expiry-"));
    if (!dirs.includes(dir)) dirs.push(dir);
    const host = createNodeHost({ storageRoot: join(dir, "store") });
    const readClock = host.readClock.bind(host), time = { now: options.now ?? 1000 };
    host.readClock = async () => ({ ...await readClock(), wallTimeMs: time.now });
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const runtime = await openForInspection({ app: APP, host, config: fixture.config, memoryAuthority: {
      ...fixture.memoryAuthority,
      authorize: async (request) => ({ allowed: await options.authorize?.(request) !== false && (await fixture.memoryAuthority.authorize(request)).allowed }),
    } });
    runtimes.push(runtime);
    return { dir, host, runtime, time };
  }

  // MEM-21/29/34: Only the Host clock is controlled. The public Runtime uses real Node storage,
  // encrypted records, Registry preparation, current grants and conditional writes.
  async function scenario(mode: "accept" | "merge", setup: Awaited<ReturnType<typeof ready>>, keepExpiry = false) {
    const { runtime } = setup;
    const target = mode === "merge" ? await runtime.memory.write({ ...OWNER, text: "Old value", origin: "person" }) : undefined;
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "New value", origin: "conversation", meta: { expiresAtMs: 2000 } }, { expectedVersion: 0, operationId: "propose-42" });
    const { expiresAtMs: _expiry, ...lasting } = candidate.meta;
    const meta: MemoryMeta = keepExpiry ? candidate.meta : lasting;
    const options = { expectedVersion: 1, operationId: `decide-${mode}` };
    const decide = (on = runtime, signal?: AbortSignal) => mode === "accept"
      ? on.memoryCandidates.accept(candidate.ref, { ...options, ...(signal === undefined ? {} : { signal }) }, { meta })
      : on.memoryCandidates.merge(candidate, { ref: target!.ref, expectedVersion: 1, change: { text: candidate.text, meta } },
        { by: "person" }, { ...options, ...(signal === undefined ? {} : { signal }) });
    return { candidate, target, decide };
  }

  // The same public Runtime now supplies real policy and durable App journal ports.
  const promotionSource = { eventId: "person-expiry", version: "1", speaker: { kind: "person" as const, id: "alice" },
    derivation: "original" as const, occurredAtMs: 500, text: "I prefer this policy candidate." };
  async function promotionCore(setup: Awaited<ReturnType<typeof ready>>, onAuthorize?: (request: MemoryAuthorizationRequest) => Promise<void>) {
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const policy = { ...fixture.config.memory, matrix: { default: {
      ...fixture.config.memory.matrix!.default, write: { approval: "person-or-policy" as const },
    } } };
    const runtime = await openForInspection({ app: APP, host: setup.host, config: { memory: policy }, memoryAuthority: {
      ...fixture.memoryAuthority, authorize: async (request) => { await onAuthorize?.(request); return fixture.memoryAuthority.authorize(request); },
    }, memorySources: { resolve: async () => [promotionSource], check: async () => true }, memoryPromotion: {
      policy: "reviewed-rule", version: 1, decide: () => "promote",
    } });
    runtimes.push(runtime); return { memory: runtime.memory, candidates: runtime.memoryCandidates };
  }

  describe("候选自身期限：单表一次 CAS 的批准", () => {
    const writesOf = (setup: Awaited<ReturnType<typeof ready>>) => {
      const commit = setup.host.storage.commit.bind(setup.host.storage), count = { writes: 0 };
      setup.host.storage.commit = async (request) => { count.writes += 1; return commit(request); };
      return count;
    };

    it.each(["accept", "merge"] as const)("%s 无当前权限时不以到期错误暴露候选状态", async (mode) => {
      let allowed = true;
      const setup = await ready({ authorize: async () => allowed });
      const { decide } = await scenario(mode, setup);
      allowed = false; setup.time.now = 2000;
      const count = writesOf(setup);
      await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(count.writes).toBe(0);
    });

    it.each(["accept", "merge"] as const)("%s 不能用长期 meta 复活已到期候选，零写且仍可删除", async (mode) => {
      const setup = await ready(), { candidate, target, decide } = await scenario(mode, setup);
      setup.time.now = 2000;
      const count = writesOf(setup);
      await expect(decide()).rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
      expect(count.writes).toBe(0);
      expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1, meta: { expiresAtMs: 2000 } });
      expect((await setup.runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Old value", 1]]);
      expect(await setup.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard-expired" })).toMatchObject({ tombstoned: true });
      expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    });

    it.each([
      { mode: "accept", stop: "expiry" }, { mode: "merge", stop: "expiry" },
      { mode: "accept", stop: "cancel" }, { mode: "merge", stop: "cancel" },
    ] as const)("$mode 在 App 决定之后、提交之前遇到 $stop：零写，重试照实拒绝", async ({ mode, stop }) => {
      const controller = new AbortController();
      let arm = false, stopNow: () => void = () => undefined;
      const setup = await ready({ authorize: async (request) => { if (arm && request.action === "approve") { arm = false; stopNow(); } } });
      const { candidate, target, decide } = await scenario(mode, setup);
      stopNow = () => { if (stop === "expiry") setup.time.now = 2000; else controller.abort(); };
      const count = writesOf(setup);
      arm = true;
      await expect(decide(setup.runtime, controller.signal)).rejects.toMatchObject({ code: stop === "expiry" ? "MEMORY_CANDIDATE_EXPIRED" : "CANCELLED" });
      expect(count.writes).toBe(0);
      if (stop === "expiry") await expect(decide()).rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
      expect(count.writes).toBe(0);
      expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
      expect((await setup.runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Old value", 1]]);
    });

    it.each(["accept", "merge"] as const)("%s 已提交后到期：同操作重放返回原结果，不再写", async (mode) => {
      const setup = await ready(), { candidate, target, decide } = await scenario(mode, setup, true);
      const result = await decide();
      expect(result).toMatchObject(mode === "accept"
        ? { ref: candidate.ref, status: "active", text: "New value", version: 2, meta: { expiresAtMs: 2000 } }
        : { ref: target!.ref, status: "active", text: "New value", version: 2, meta: { expiresAtMs: 2000 } });
      setup.time.now = 2000;
      const count = writesOf(setup);
      expect(await decide()).toEqual(result);
      expect(count.writes).toBe(0);
      // A replay is a confirmation, never a new formal write with an expired body.
      await expect(setup.runtime.memory.write({ ...OWNER, text: result.text, origin: result.origin, meta: result.meta }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(count.writes).toBe(0);
    });

    it.each(["accept", "merge"] as const)("%s 已提交的重放仍服从当前许可：撤权时拒绝", async (mode) => {
      let allowed = true;
      const setup = await ready({ authorize: async () => allowed }), { decide } = await scenario(mode, setup, true);
      await decide();
      allowed = false; setup.time.now = 2000;
      const count = writesOf(setup);
      await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(count.writes).toBe(0);
    });

    it("公共 Runtime 不因期限修复开放尚未装配的 promotion", async () => {
      const { runtime, host, time } = await ready();
      const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Candidate", origin: "conversation", meta: { expiresAtMs: 2000 } }, { expectedVersion: 0, operationId: "propose-268" });
      const { expiresAtMs: _expiry, ...lasting } = candidate.meta;
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async (request) => { writes += 1; return commit(request); };
      await expect(runtime.memoryCandidates.promote(candidate.ref, { policy: "test", version: 1 }, { expectedVersion: 1, operationId: "unsupported" }, { meta: lasting }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      time.now = 2000;
      await expect(runtime.memoryCandidates.promote(candidate.ref, { policy: "test", version: 1 }, { expectedVersion: 1, operationId: "unsupported" }, { meta: lasting }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
    });

    it.each(["expired", "authority"] as const)("promote：%s 到期不能通过替换 meta 写成 active", async (phase) => {
      const setup = await ready(); let armed = false, writes = 0;
      const core = await promotionCore(setup, async (request) => {
        if (armed && request.action === "approve" && phase === "authority") setup.time.now = 2000;
      });
      const candidate = await core.candidates.propose({ ...OWNER, text: "Policy candidate", origin: "conversation", sources: [{ eventId: promotionSource.eventId, version: "1" }], meta: { expiresAtMs: 2000, basis: "explicit" } }, { expectedVersion: 0, operationId: "propose-287" });
      const { expiresAtMs: _expiry, ...meta } = candidate.meta;
      const commit = setup.host.storage.commit.bind(setup.host.storage);
      setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      armed = true; if (phase === "expired") setup.time.now = 2000;
      await expect(core.candidates.promote(candidate.ref, { policy: "reviewed-rule", version: 1 }, { expectedVersion: 1, operationId: "promote" }, { meta }))
        .rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
      expect(writes).toBe(0);
      expect(await core.memory.list(OWNER)).toEqual([]);
    });

    it("promote：已提交后到期，重放返回原结果且不再决定或写", async () => {
      const setup = await ready(), core = await promotionCore(setup);
      const candidate = await core.candidates.propose({ ...OWNER, text: "Policy candidate", origin: "conversation", sources: [{ eventId: promotionSource.eventId, version: "1" }], meta: { expiresAtMs: 2000, basis: "explicit" } }, { expectedVersion: 0, operationId: "propose-310" });
      const decide = () => core.candidates.promote(candidate.ref, { policy: "reviewed-rule", version: 1 }, { expectedVersion: 1, operationId: "promote" });
      const entry = await decide();
      expect(entry).toMatchObject({ ref: candidate.ref, status: "active", version: 2 });
      setup.time.now = 2000;
      const commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
      setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
      expect(await decide()).toEqual(entry);
      expect(writes).toBe(0);
    });
  });
});

describe("memory-decision-race", () => {
  const APP = { appId: "memory.decision-race", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
  const OTHER = { scope: "project" as const, owner: "elsewhere" };
  const POLICY = { policy: "app-rule", version: 1 }, OP = { operationId: "decide", expectedVersion: 1 };
  const dirs: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

  async function ready(dir?: string, options: { decide?: MemoryPromotionPolicy["decide"]; authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean>;
    revoked?: AbortSignal } = {}) {
    const root = dir ?? mkdtempSync(join(tmpdir(), "prologue-decision-race-")); if (!dirs.includes(root)) dirs.push(root);
    const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
    const host = createNodeHost({ storageRoot: root });
    const memoryAuthority: MemoryAuthority = { ...fixture.memoryAuthority,
      ...(options.authorize === undefined && options.revoked === undefined ? {} : { authorize: async (request) => ({
        allowed: (await options.authorize?.(request) ?? true) && (await fixture.memoryAuthority.authorize(request)).allowed,
        ...(options.revoked === undefined ? {} : { revoked: options.revoked }) }) }) };
    const runtime = await openForInspection({ app: APP, host, memoryAuthority,
      config: { memory: { ...fixture.config.memory, preset: "assisted", matrix: { default: { ...fixture.config.memory.matrix.default!, write: { approval: "person-or-policy" } } } } },
      memoryPromotion: { ...POLICY, decide: options.decide ?? (() => "promote") } });
    runtimes.push(runtime);
    return { root, host, runtime, fixture, memoryAuthority };
  }
  /** Hold every memories write (single or batch) until released. */
  function holdFormalCommit(setup: Awaited<ReturnType<typeof ready>>) {
    const entered = deferred(), release = deferred(), storage = setup.host.storage;
    const commit = storage.commit.bind(storage), batch = storage.commitBatch.bind(storage);
    storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { entered.resolve(); await release.promise; }
      return commit(request);
    };
    storage.commitBatch = async (requests) => {
      if (requests.some((request) => request.kind.endsWith("~memories"))) { entered.resolve(); await release.promise; }
      return batch(requests);
    };
    return { entered: entered.promise, release: release.resolve };
  }
  /** Run `after` once, right after the first memories write (single or batch) has landed. */
  function afterFirstWrite(setup: Awaited<ReturnType<typeof ready>>, after: () => void) {
    const storage = setup.host.storage, commit = storage.commit.bind(storage), batch = storage.commitBatch.bind(storage);
    let fired = false, writes = 0;
    const once = () => { writes += 1; if (!fired) { fired = true; after(); } };
    storage.commit = async (request) => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) once(); return receipt; };
    storage.commitBatch = async (requests) => { const receipts = await batch(requests); if (requests.some((request) => request.kind.endsWith("~memories"))) once(); return receipts; };
    return { writes: () => writes };
  }

  it("authorizes the named references before reading and reads only those rows on a fresh Host", async () => {
    const a = await ready();
    const one = await a.runtime.memory.write({ ...OWNER, text: "Keep the original", origin: "person" });
    const two = await a.runtime.memory.write({ ...OWNER, text: "Use pen", origin: "person" });
    await a.runtime.memory.write({ ...OWNER, text: "Unrelated", origin: "person" });
    const requests: MemoryAuthorizationRequest[] = [];
    let allowed = false;
    const b = await ready(a.root, { authorize: async r => { requests.push(r); return allowed; } });
    const storage = b.host.storage, lists = vi.spyOn(storage, "list");
    const observations = storage.observations!.bind(storage), reads: string[] = [];
    storage.observations = kind => {
      const reader = observations(kind);
      if (!reader || !kind.endsWith("~memories")) return reader;
      return { ...reader, async capture(ids) { reads.push(...ids); return reader.capture(ids); },
        async page() { throw new Error("A point read must not enumerate memory"); } };
    };
    const load = () => b.runtime.memory.getMany([one.ref, two.ref, one.ref], OWNER);
    await expect(load()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(reads).toEqual([]);
    expect(requests[0]).toMatchObject({ scopes: [OWNER], refs: [one.ref, two.ref] });
    allowed = true;
    expect(await load()).toEqual([one, two]);
    expect(requests).toHaveLength(2);
    expect(lists).not.toHaveBeenCalled();
    expect(reads).toHaveLength(2);
    expect(new Set(reads).size).toBe(2);
    await expect(b.runtime.memory.get(one.ref, OTHER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const edited = await (await ready(a.root)).runtime.memory.update(one.ref, { text: "Corrected" }, { ...OP, identity: OWNER });
    expect(await b.runtime.memory.get(one.ref, OWNER)).toEqual(edited);
  });

  it("reject closes only pending candidates and a repeated decision cannot remove an accepted entry", async () => {
    const a = await ready();
    const propose = (text: string) => a.runtime.memoryCandidates.propose({ ...OWNER, text, origin: "person" }, { operationId: text, expectedVersion: 0 });
    const kept = await propose("Kept"), refused = await propose("Refused");
    const b = await ready(a.root);
    const accepted = await b.runtime.memoryCandidates.accept(kept.ref, { ...OP, identity: OWNER });
    await expect(a.runtime.memoryCandidates.reject(kept, { operationId: "late", expectedVersion: accepted.version }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const removed = await b.runtime.memoryCandidates.reject(refused, OP);
    expect(removed.tombstoned).toBe(true);
    const c = await ready(a.root);
    expect(await c.runtime.memoryCandidates.reject(refused, OP)).toEqual(removed);
    expect(await c.runtime.memoryCandidates.get(refused.ref, OWNER)).toBeUndefined();
    expect(await c.runtime.memory.list(OWNER)).toEqual([accepted]);
  });

  describe("one record, compare-and-set status transitions (no last write wins)", () => {
    it("cross-Runtime: a settle racing another Runtime's decision on the candidate lands nowhere; the candidate is applied once", async () => {
      const a = await ready(), target = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
      const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      const b = await ready(a.root); await b.runtime.memory.listScopes({ scopes: [OWNER] });
      const held = holdFormalCommit(b);
      const settling = b.runtime.memoryCandidates.merge(candidate, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } },
        { by: "person" }, { operationId: "settle", expectedVersion: 1 }).catch((error: unknown) => error);
      await held.entered;
      const accepted = await a.runtime.memoryCandidates.accept(candidate.ref, OP);
      held.release();
      expect(await settling).toMatchObject({ code: "STORAGE_CONFLICT" });
      const c = await ready(a.root); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      // The settle wrote nothing: the target is untouched and the candidate was applied once, by the accept.
      expect(await c.runtime.memory.get(target.ref)).toMatchObject({ version: 1, text: "Use npm" });
      expect(await c.runtime.memory.get(candidate.ref)).toEqual(accepted);
    });

    it.each(["cancel", "revoke"] as const)("settle is one commit: a %s right after the first storage write leaves both records written or neither", async (stop) => {
      const control = new AbortController(), revoke = new AbortController();
      const a = await ready(undefined, { revoked: revoke.signal }), target = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
      const candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      afterFirstWrite(a, () => (stop === "cancel" ? control : revoke).abort());
      const result = await a.runtime.memoryCandidates.merge(candidate, { ref: target.ref, expectedVersion: 1, change: { text: "Use pnpm" } },
        { by: "person" }, { operationId: "settle", expectedVersion: 1, signal: control.signal }).catch((error: unknown) => error);
      const c = await ready(a.root); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      const after = await c.runtime.memory.get(target.ref), pending = await c.runtime.memoryCandidates.get(candidate.ref);
      // Never half: the change is in the target exactly when the candidate is consumed, and a failure reported nothing written.
      if (after!.version === 2) {
        expect(after).toMatchObject({ text: "Use pnpm", meta: { approvedBy: { by: "person" } } });
        expect(pending).toBeUndefined();
        expect(result).toMatchObject({ ref: target.ref, version: 2 });
      } else {
        expect(after).toMatchObject({ version: 1, text: "Use npm" });
        expect(pending).toMatchObject({ status: "candidate", version: 1 });
        expect(result).toMatchObject({ code: stop === "cancel" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
      }
    });

    it("candidate rows are written in the shape that older single-status readers refuse", async () => {
      const a = await ready();
      await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      const [row] = (await hostRows(a.runtime).list({ kind: "memories" })).records;
      // Shape 1 readers ignore `status` and would read a candidate as approved memory; shape 2 makes them refuse it.
      expect(row!.metadata.shape).toBe(2);
    });

    it("cross-Runtime: a late accept fails its CAS after another Runtime removed the candidate; nothing becomes active", async () => {
      const a = await ready(), candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      const b = await ready(a.root); await b.runtime.memory.listScopes({ scopes: [OWNER] });
      const held = holdFormalCommit(a);
      const accepting = a.runtime.memoryCandidates.accept(candidate.ref, OP).catch((error: unknown) => error);
      await held.entered;
      expect(await b.runtime.memory.remove(candidate.ref, { operationId: "remove", expectedVersion: 1 })).toMatchObject({ tombstoned: true, version: 2 });
      held.release();
      expect(await accepting).toMatchObject({ code: "STORAGE_CONFLICT" });
      const c = await ready(a.root); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await c.runtime.memory.list(OWNER)).toEqual([]);
      expect(await c.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });

    it("cross-Runtime: two approvals of the same candidate commit once; the loser is refused, never overwrites", async () => {
      const a = await ready(), candidate = await a.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      const b = await ready(a.root); await b.runtime.memory.listScopes({ scopes: [OWNER] });
      const held = holdFormalCommit(a);
      const late = a.runtime.memoryCandidates.accept(candidate.ref, { operationId: "a-accept", expectedVersion: 1 }, { text: "Use pnpm (A)" }).catch((error: unknown) => error);
      await held.entered;
      const winner = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, { operationId: "b-promote", expectedVersion: 1 });
      held.release();
      expect(await late).toMatchObject({ code: "STORAGE_CONFLICT" });
      const c = await ready(a.root); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await c.runtime.memory.list(OWNER)).toEqual([winner]);
      expect(winner).toMatchObject({ ref: candidate.ref, status: "active", version: 2, text: "Use pnpm", meta: { approvedBy: { by: "policy", ...POLICY } } });
    });
  });

  describe("authority and identity edges", () => {
    it("the App authority sees the exact operation and can refuse deletes while allowing edits", async () => {
      const { runtime } = await ready(undefined, { authorize: async (request) => request.operation !== "delete" });
      const entry = await runtime.memory.write({ ...OWNER, text: "Keep me", origin: "person" });
      const edited = await runtime.memory.update(entry.ref, { text: "Keep me, edited" }, { operationId: "edit", expectedVersion: 1 });
      expect(edited.version).toBe(2);
      await expect(runtime.memory.remove(entry.ref, { operationId: "remove", expectedVersion: 2 })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("a purge naming the wrong scope/owner identity is not found, never already-absent", async () => {
      const { runtime } = await ready();
      const entry = await runtime.memory.write({ ...OWNER, text: "Mine", origin: "person" });
      const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Mine too", origin: "person" }, { operationId: "propose", expectedVersion: 0 });
      const refused = { code: expect.stringMatching(/^(STORAGE_NOT_FOUND|MEMORY_SCOPE_DENIED)$/) };
      await expect(runtime.memory.purge(entry.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject(refused);
      await expect(runtime.memory.purge(candidate.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject(refused);
      // A fresh owner that never saw the row: nothing at the named identity is not-found.
      const fresh = await ready((await ready()).root);
      await expect(fresh.runtime.memory.purge(entry.ref, { operationId: "wrong", expectedVersion: 1, identity: OTHER })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
      expect((await runtime.memory.get(entry.ref))?.text).toBe("Mine");
      await runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER });
      // The retained cleared identity at the right address proves the earlier completion.
      await expect(runtime.memory.purge(entry.ref, { operationId: "right", expectedVersion: 1, identity: OWNER })).resolves.toBeUndefined();
    });
  });
});

describe("memory-formation", () => {
  const APP = { appId: "memory.formation", appVersion: "1.0.0" };
  const PROJECT = { scope: "project" as const, owner: "d9795585-4c47-4dca-8845-1757888ddf16" };
  const PERSON = { scope: "user" as const, owner: "alice" };
  const SOURCE = { eventId: "work.1.round.1.input.1", version: "1" };
  const slots: readonly MemoryFormationSlot[] = [
    { id: "project-convention-1", ...PROJECT, origin: "work.1", meta: { kind: "convention", source: "extraction", classification: { scenes: ["coding"], lifecycle: "long-term" } } },
    { id: "person-preference-1", ...PERSON, origin: "work.1", meta: { kind: "preference", source: "extraction", classification: { scenes: ["coding"], lifecycle: "long-term" } } },
  ];
  const original = { ...SOURCE, speaker: { kind: "person" as const, id: "alice" }, derivation: "original" as const, occurredAtMs: 1,
    text: "Use pnpm in this repository. Prefer concise answers, except when explaining a difficult change. This is my preference, not the quoted example below." };
  const draft = (slotId = slots[0]!.id, value = "Use pnpm") => ({ slotId, text: value, evidence: [{ source: SOURCE, quote: "Use pnpm in this repository." }] });
  const command = (patch: Partial<MemoryFormationInput> = {}): MemoryFormationInput => ({ operationId: "learn.work.1.round.1", trigger: "run-end", sources: [SOURCE], slots, ...patch });
  const directories: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

  async function ready(options: { dir?: string; extractor?: MemoryExtractor | "none"; disabled?: boolean; sources?: "none"; formation?: readonly "run-end"[];
    limits?: { timeoutMs?: number; maxDrafts?: number; maxDraftChars?: number; maxQuoteChars?: number; maxSlots?: number; maxSourceChars?: number };
    policyLimits?: { maxContentChars?: number; maxEvidenceText?: number };
    sourceText?: string; allowed?: () => boolean; vary?: boolean } = {}) {
    const dir = options.dir ?? mkdtempSync(join(tmpdir(), "prologue-formation-"));
    if (!directories.includes(dir)) directories.push(dir);
    const host = createNodeHost({ storageRoot: dir });
    const fixture = memoryFixture(APP.appId, [PROJECT, PERSON], ["write", "approve", "read"]);
    const sourceSnapshot = options.sourceText === undefined ? original : { ...original, text: options.sourceText };
    let current = true, resolves = 0, checks = 0, calls = 0, commits = 0;
    const sources: MemorySourcePort = {
      async resolve(request) { resolves += 1;
        if (options.vary && request.target.owner === PERSON.owner) return [{ ...sourceSnapshot, text: sourceSnapshot.text + " (person view)" }];
        return current && request.refs.every((ref) => ref.eventId === SOURCE.eventId && ref.version === SOURCE.version) ? [sourceSnapshot] : []; },
      async check() { checks += 1; return current; },
    };
    const implementation = options.extractor === "none" ? undefined : options.extractor ?? { async extract() { return { drafts: [draft()], usage: { inputTokens: 40, outputTokens: 12 } }; } };
    const policy = fixture.config.memory;
    const config = { memory: { ...policy, ...(options.limits === undefined ? {} : { formation: options.limits }),
      ...(options.policyLimits === undefined ? {} : { limits: { ...policy.limits, ...options.policyLimits } }),
      taxonomy: { ...policy.taxonomy, kinds: { ...policy.taxonomy.kinds, values: [...policy.taxonomy.kinds.values, { id: "preference", label: "Preference" }] } },
      matrix: { default: { ...policy.matrix.default!, formation: options.formation ?? (implementation === undefined ? [] : ["run-end"] as const) } } } };
    const runtime = await openForInspection({ app: APP, host, config,
      memoryAuthority: { ...fixture.memoryAuthority, async authorize(request) { return { allowed: (options.allowed?.() ?? true) && (await fixture.memoryAuthority.authorize(request)).allowed }; } },
      ...(options.sources === "none" ? {} : { memorySources: sources }),
      ...(implementation === undefined ? {} : { slots: { "memory-extractor": { implementation: "scripted", version: "1", ...(options.disabled === true ? { disabled: true } : {}), impl: {
        async extract(input) { calls += 1; return implementation.extract(input); },
      } } } }),
    });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) commits += 1; return commit(request); };
    return { runtime, host, dir, withdraw: () => { current = false; }, counts: () => ({ resolves, checks, calls, commits }) };
  }

  describe("有信号形成只沿持久候选写主人", () => {
    it("无信号在权限、原件、时钟和模型之前返回 skipped", async () => {
      const setup = await ready({ allowed: () => false });
      const originalClock = setup.host.readClock;
      let clocks = 0; setup.host.readClock = async () => { clocks += 1; throw new Error("must not read"); };
      expect(await setup.runtime.memoryCandidates.form({ operationId: "none", trigger: "none" })).toMatchObject({ outcome: "skipped", extraction: { calls: 0 }, items: [] });
      expect(setup.counts()).toEqual({ resolves: 0, checks: 0, calls: 0, commits: 0 }); expect(clocks).toBe(0); setup.host.readClock = originalClock;
    });
    it.each(["extractor", "sources"] as const)("缺少 %s 明确 unavailable，零原件和模型调用", async (missing) => {
      const setup = await ready(missing === "extractor" ? { extractor: "none" } : { sources: "none" });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "unavailable", extraction: { calls: 0 } });
      expect(setup.counts()).toEqual({ resolves: 0, checks: 0, calls: 0, commits: 0 });
    });
    it("App 显式关掉 memory-extractor：照实 unavailable，挂着的提炼器零调用", async () => {
      // 和「没挂提炼器」一样：策略里不再声明形成触发（声明了而提炼器关着，装配当场报策略无效）。
      const setup = await ready({ disabled: true, formation: [] });
      expect(setup.runtime.assembly.slots["memory-extractor"].state).toBe("disabled");
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "unavailable", extraction: { calls: 0 } });
      expect(setup.counts()).toEqual({ resolves: 0, checks: 0, calls: 0, commits: 0 });
    });
    it.each(["grant", "trigger"] as const)("%s 不许可先于来源曝光，零提取", async (denial) => {
      const setup = await ready(denial === "grant" ? { allowed: () => false } : { formation: [] });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", code: "MEMORY_SCOPE_DENIED", extraction: { calls: 0 } });
      expect(setup.counts().resolves).toBe(0); expect(setup.counts().commits).toBe(0);
    });
    it("一次调用覆盖多个固定分类目标；重启按槽 replay、独立事件仍只有一个", async () => {
      const extractor: MemoryExtractor = { async extract(input) {
        expect(input.sources).toEqual([original]); expect(input.slots).toEqual(slots);
        expect(Object.isFrozen(input.sources[0])).toBe(true);
        return { drafts: [draft(), draft(slots[1]!.id, "Prefer concise answers")], usage: { inputTokens: 50, outputTokens: 20 } };
      } };
      const first = await ready({ extractor }), result = await first.runtime.memoryCandidates.form(command());
      expect(result).toMatchObject({ outcome: "completed", extraction: { calls: 1, usage: { inputTokens: 50, outputTokens: 20 } }, items: [{ outcome: "created" }, { outcome: "created" }] });
      const stored = [...await first.runtime.memoryCandidates.list(PROJECT), ...await first.runtime.memoryCandidates.list(PERSON)];
      expect(stored).toHaveLength(2); expect(stored.map((one) => one.meta.basis)).toEqual([undefined, undefined]);
      expect(new Set(stored.flatMap((one) => one.sources!.map((source) => source.eventId))).size).toBe(1);
      expect(await first.runtime.memory.list(PROJECT)).toHaveLength(0);
      const reopened = await ready({ dir: first.dir, extractor });
      const replay = await reopened.runtime.memoryCandidates.form(command());
      expect(replay.items.map((item) => item.outcome)).toEqual(["replayed", "replayed"]); expect(reopened.counts().commits).toBe(0);
      expect(replay.items.map((item) => item.candidate)).toEqual(result.items.map((item) => item.candidate));
    });
    it.each(["unknown-slot", "fake-speaker", "bad-quote", "secret", "too-many"] as const)("无效草稿 %s 只拒这一条，合法兄弟照常落候选并保留用量", async (bad) => {
      const invalid = bad === "unknown-slot" ? { ...draft(), slotId: "other-owner" }
        : bad === "fake-speaker" ? { ...draft(slots[1]!.id), speaker: "person" }
        : bad === "bad-quote" ? { ...draft(slots[1]!.id), evidence: [{ source: SOURCE, quote: "I prefer yarn" }] }
        : bad === "secret" ? draft(slots[1]!.id, "sk-proj-" + "s".repeat(24)) : draft(slots[1]!.id);
      const setup = await ready({ limits: bad === "too-many" ? { maxDrafts: 1 } : {}, extractor: { async extract() { return { drafts: [draft(), invalid], usage: { outputTokens: 42 } }; } } });
      const result = await setup.runtime.memoryCandidates.form(command());
      expect(result).toMatchObject({ outcome: "partial", code: expect.any(String), extraction: { calls: 1, usage: { outputTokens: 42 } } });
      expect(result.items.find((item) => item.slotId === slots[0]!.id)).toMatchObject({ outcome: "created" });
      // Every rejected draft is a visible item; an undeclared slot is named by position, never by model text.
      expect(result.items.filter((item) => item.outcome === "rejected").map((item) => item.slotId)).toEqual(bad === "unknown-slot" ? ["#1"] : [slots[1]!.id]);
      expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1);
      expect(await setup.runtime.memoryCandidates.list(PERSON)).toHaveLength(0);
    });
    it("来源按目标逐个解析；不同目标拿到的原件不一致时拒绝，零提取零写入", async () => {
      const setup = await ready({ vary: true });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", code: "MEMORY_NOT_ACCEPTED", extraction: { calls: 0 } });
      expect(setup.counts()).toMatchObject({ resolves: 2, calls: 0, commits: 0 });
    });
    it("引文按空白与全半角归一后比对", async () => {
      const setup = await ready({ extractor: { async extract() {
        return { drafts: [{ ...draft(), evidence: [{ source: SOURCE, quote: "Use  pnpm\nin this repository." }] }] };
      } } });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "completed", items: [{ outcome: "created" }] });
    });
    it("草稿条数、草稿字数与引文字数默认不设业务上限，由调用方按需声明（Decision 70）", async () => {
      const longQuote = "Q".repeat(5000);
      const longDraft = "D".repeat(1500);
      const manySlots: readonly MemoryFormationSlot[] = Array.from({ length: 18 }, (_, i) => ({
        id: `slot-${i}`, ...PROJECT, origin: "work.1", meta: slots[0]!.meta,
      }));
      const setup = await ready({
        sourceText: longQuote,
        policyLimits: { maxContentChars: 65536 },
        extractor: { async extract(input) {
          expect(input.limits.maxDrafts).toBeUndefined();
          expect(input.limits.maxDraftChars).toBeUndefined();
          expect(input.limits.maxQuoteChars).toBeUndefined();
          return { drafts: manySlots.map((slot, i) => ({
            slotId: slot.id,
            text: i === 0 ? longDraft : `Fact ${i}`,
            evidence: [{ source: SOURCE, quote: i === 0 ? longQuote : longQuote.slice(0, 300) }],
          })) };
        } },
      });
      const result = await setup.runtime.memoryCandidates.form({
        operationId: "form-uncapped-1", trigger: "run-end", sources: [SOURCE], slots: manySlots,
      });
      expect(result.outcome).toBe("completed");
      expect(result.items).toHaveLength(18);
      expect(result.items.every((item) => item.outcome === "created")).toBe(true);
      const stored = await setup.runtime.memoryCandidates.list(PROJECT);
      expect(stored).toHaveLength(18);
      const first = stored.find((one) => one.text === longDraft)!;
      expect(first.meta.evidence?.[0]?.text).toBe(longQuote);
      // Accepting and reading history preserve the long quote cleanly.
      const accepted = await setup.runtime.memoryCandidates.accept(first.ref, { expectedVersion: 1, operationId: "accept-uncapped-1" });
      expect(accepted.meta.evidence?.[0]?.text).toBe(longQuote);
      const history = await setup.runtime.memory.history(accepted.ref);
      expect(history?.revisions[0]?.meta.evidence?.[0]?.text).toBe(longQuote);

      // When the caller explicitly sets formation caps, only drafts exceeding them are rejected individually.
      const capped = await ready({
        sourceText: longQuote,
        limits: { maxDraftChars: 100, maxQuoteChars: 200 },
        extractor: { async extract() {
          return { drafts: [
            { slotId: slots[0]!.id, text: "ok", evidence: [{ source: SOURCE, quote: longQuote.slice(0, 200) }] },
            { slotId: slots[1]!.id, text: "x".repeat(101), evidence: [{ source: SOURCE, quote: longQuote.slice(0, 50) }] },
          ] };
        } },
      });
      const cappedDraft = await capped.runtime.memoryCandidates.form(command({ operationId: "form-capped-draft" }));
      expect(cappedDraft.outcome).toBe("partial");
      expect(cappedDraft.items).toEqual([
        { slotId: slots[1]!.id, outcome: "rejected", code: "MEMORY_NOT_ACCEPTED" },
        expect.objectContaining({ slotId: slots[0]!.id, outcome: "created" }),
      ]);
      const cappedQuote = await ready({
        sourceText: longQuote,
        limits: { maxQuoteChars: 200 },
        extractor: { async extract() {
          return { drafts: [
            { slotId: slots[0]!.id, text: "ok", evidence: [{ source: SOURCE, quote: longQuote.slice(0, 200) }] },
            { slotId: slots[1]!.id, text: "ok2", evidence: [{ source: SOURCE, quote: longQuote.slice(0, 201) }] },
          ] };
        } },
      });
      const cappedQuoteRes = await cappedQuote.runtime.memoryCandidates.form(command({ operationId: "form-capped-quote" }));
      expect(cappedQuoteRes.outcome).toBe("partial");
      expect(cappedQuoteRes.items).toEqual([
        { slotId: slots[1]!.id, outcome: "rejected", code: "MEMORY_NOT_ACCEPTED" },
        expect.objectContaining({ slotId: slots[0]!.id, outcome: "created" }),
      ]);
      // Caller-configured policy.limits.maxEvidenceText is also enforced on direct memory writes.
      const cappedMeta = await ready({ policyLimits: { maxEvidenceText: 200 } });
      await expect(cappedMeta.runtime.memory.write({ ...PROJECT, text: "x", origin: "o",
        meta: { ...slots[0]!.meta, evidence: [{ kind: "said", text: "q".repeat(201) }] } })).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
    });
    it("真实两 Runtime 同槽竞争只留一份候选", async () => {
      const one = await ready(), two = await ready({ dir: one.dir });
      const results = await Promise.all([one.runtime.memoryCandidates.form(command()), two.runtime.memoryCandidates.form(command())]);
      expect(results.map((one) => one.outcome)).toEqual(["completed", "completed"]);
      expect(results[0]!.items[0]!.candidate).toEqual(results[1]!.items[0]!.candidate);
      expect(await two.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1);
    });
    it("持久回执丢失沿同槽恢复，不发送第二次写", async () => {
      const setup = await ready(), commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
      setup.host.storage.commit = async (request) => {
        const reply = await commit(request);
        if (request.kind.endsWith("~memories") && ++writes === 1) throw new Error("lost receipt");
        return reply;
      };
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "completed", items: [{ outcome: "replayed" }] });
      expect(writes).toBe(1); expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1);
    });
    it("提取等待内撤权或到期，不发生候选提交", async () => {
      let allowed = true;
      const setup = await ready({ allowed: () => allowed, extractor: { async extract() { allowed = false; return { drafts: [draft()] }; } } });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", code: "MEMORY_SCOPE_DENIED" });
      expect(setup.counts().commits).toBe(0);
      allowed = true;
      let wall = 1000;
      const expired = await ready({ extractor: { async extract() { wall = 2000; return { drafts: [draft()] }; } } });
      const clock = expired.host.readClock.bind(expired.host);
      expired.host.readClock = async () => ({ ...await clock(), wallTimeMs: wall });
      expect(await expired.runtime.memoryCandidates.form(command({ slots: slots.map((slot) => ({ ...slot, meta: { ...slot.meta, expiresAtMs: 1500 } })) }))).toMatchObject({ outcome: "failed", code: "MEMORY_SCOPE_DENIED" });
      expect(expired.counts().commits).toBe(0);
    });
    it("无候选也是完整结果，Provider 未报告的 token 不补零", async () => {
      const setup = await ready({ extractor: { async extract() { return { drafts: [] }; } } });
      expect(await setup.runtime.memoryCandidates.form(command())).toEqual({ operationId: command().operationId, outcome: "completed", items: [], extraction: { calls: 1 } });
      expect(setup.counts().commits).toBe(0);
    });
    it("缓存输入不能超过已知总输入，非法用量在任何候选写入前拒绝", async () => {
      const setup = await ready({ extractor: { async extract() { return { drafts: [draft()], usage: { inputTokens: 10, cachedInputTokens: 11 } }; } } });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", code: "MEMORY_NOT_ACCEPTED", extraction: { calls: 1 } });
      expect(setup.counts().commits).toBe(0);
      expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(0);
    });
    it.each([{ inputTokens: 10, cachedInputTokens: 10 }, { cachedInputTokens: 11 }])("合法缓存用量保留原始已知字段 %j", async (usage) => {
      const setup = await ready({ extractor: { async extract() { return { drafts: [draft()], usage }; } } });
      const result = await setup.runtime.memoryCandidates.form(command());
      expect(result).toMatchObject({ outcome: "completed", items: [{ outcome: "created" }] });
      expect(result.extraction).toEqual({ calls: 1, usage });
      expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1);
    });
    it("取消关闭模型等待，迟到草稿不写入", async () => {
      const entered = deferred(), release = deferred(), controller = new AbortController();
      const setup = await ready({ extractor: { async extract(input) { entered.resolve(); await release.promise; expect(input.signal.aborted).toBe(true); return { drafts: [draft()] }; } } });
      const pending = setup.runtime.memoryCandidates.form(command({ signal: controller.signal }));
      await entered.promise; controller.abort();
      expect(await pending).toMatchObject({ outcome: "cancelled", extraction: { calls: 1 }, items: [] });
      release.resolve(); await Promise.resolve(); expect(setup.counts().commits).toBe(0);
    });
    it("有限超时关闭提取，迟到结果不能恢复窗口", async () => {
      const release = deferred(); const setup = await ready({ limits: { timeoutMs: 30 }, extractor: { async extract() { await release.promise; return { drafts: [draft()] }; } } });
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "timeout", items: [] });
      release.resolve(); await Promise.resolve(); expect(setup.counts().commits).toBe(0);
    });
    it("模型期间来源撤回后，新的候选提交被阻止", async () => {
      let withdraw!: () => void;
      const setup = await ready({ extractor: { async extract() { withdraw(); return { drafts: [draft()] }; } } }); withdraw = setup.withdraw;
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", items: [{ outcome: "unknown", code: "MEMORY_NOT_ACCEPTED" }] });
      expect(setup.counts().commits).toBe(0); expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(0);
    });
    it("第二槽 I/O 失败如实交还第一槽，重启按原操作补齐", async () => {
      const extractor: MemoryExtractor = { async extract() { return { drafts: [draft(), draft(slots[1]!.id)] }; } };
      const first = await ready({ extractor }), realCommit = first.host.storage.commit.bind(first.host.storage); let seen = 0;
      first.host.storage.commit = async (request) => { if (request.kind.endsWith("~memories") && ++seen === 2) throw new Error("injected storage failure"); return realCommit(request); };
      const partial = await first.runtime.memoryCandidates.form(command());
      expect(partial).toMatchObject({ outcome: "partial", items: [{ outcome: "created" }, { outcome: "unknown" }] });
      expect(await first.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1); expect(await first.runtime.memoryCandidates.list(PERSON)).toHaveLength(0);
      const reopened = await ready({ dir: first.dir, extractor });
      expect(await reopened.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "completed", items: [{ outcome: "replayed" }, { outcome: "created" }] });
      expect(reopened.counts().commits).toBe(1);
    });
    it("提交已发生后取消保留未知回执，重启仍能按槽对账", async () => {
      const controller = new AbortController();
      const extractor: MemoryExtractor = { async extract() { return { drafts: [draft(), draft(slots[1]!.id)] }; } };
      const first = await ready({ extractor }), commit = first.host.storage.commit.bind(first.host.storage); let written = 0;
      first.host.storage.commit = async (request) => {
        const receipt = await commit(request);
        if (request.kind.endsWith("~memories") && ++written === 1) controller.abort();
        return receipt;
      };
      const stopped = await first.runtime.memoryCandidates.form(command({ signal: controller.signal }));
      expect(stopped).toMatchObject({ outcome: "cancelled", items: [{ outcome: "unknown" }] });
      const reopened = await ready({ dir: first.dir, extractor });
      expect(await reopened.runtime.memoryCandidates.list(PROJECT)).toHaveLength(1);
      expect(await reopened.runtime.memoryCandidates.list(PERSON)).toHaveLength(0);
      expect(await reopened.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "completed", items: [{ outcome: "replayed" }, { outcome: "created" }] });
    });
    it("候选清除且原件被抑制，旧作业不再调用模型或复活候选", async () => {
      const setup = await ready();
      const formed = await setup.runtime.memoryCandidates.form(command()), candidate = formed.items[0]!.candidate!;
      await setup.runtime.memory.purge(candidate.ref, { expectedVersion: candidate.version, operationId: "forget.1" });
      setup.withdraw();
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", extraction: { calls: 0 } });
      expect(await setup.runtime.memoryCandidates.list(PROJECT)).toHaveLength(0); expect(setup.counts().calls).toBe(1);
    });
    it("已填槽换正文不能换 key 再建，空槽后来首次填写明确 created", async () => {
      let generation = 0;
      const setup = await ready({ extractor: { async extract() { generation += 1; return { drafts: generation === 1 ? [draft()] : generation === 2 ? [draft(slots[0]!.id, "Use yarn")] : [draft(), draft(slots[1]!.id)] }; } } });
      await setup.runtime.memoryCandidates.form(command());
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "failed", code: "MEMORY_NOT_ACCEPTED" });
      expect((await setup.runtime.memoryCandidates.list(PROJECT)).map((one) => one.text)).toEqual(["Use pnpm"]);
      expect(await setup.runtime.memoryCandidates.form(command())).toMatchObject({ outcome: "completed", items: [{ outcome: "replayed" }, { outcome: "created" }] });
      expect(setup.counts().calls).toBe(3);
    });
  });
});

describe("memory-formation-intent", () => {
  const APP = { appId: "formation.intent", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
  const SOURCE = { eventId: "person.input.1", version: "1", speaker: { kind: "person" as const, id: "alice" },
    derivation: "original" as const, occurredAtMs: 1, text: "Use pnpm for workspace migrations." };
  const SLOT: MemoryFormationSlot = { id: "correction", ...OWNER, origin: "person.input.1", meta: { kind: "convention", source: "extraction" } };
  const POLICY = { policy: "person-policy", version: 1 }, OP = { operationId: "accept", expectedVersion: 1 };
  const directories: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  const draft = (extra: Partial<MemoryExtractionDraft> = {}): MemoryExtractionDraft => ({ slotId: SLOT.id, text: "Use pnpm", evidence: [{ source: { eventId: SOURCE.eventId, version: SOURCE.version }, quote: SOURCE.text }], ...extra });
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
  async function ready(input: { dir?: string; draft?: MemoryExtractionDraft; hold?: boolean; resolve?: () => Promise<void>;
    decide?: () => Promise<void>; extract?: () => Promise<void> } = {}) {
    const dir = input.dir ?? mkdtempSync(join(tmpdir(), "prologue-formation-intent-")); if (!directories.includes(dir)) directories.push(dir);
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const state = { grant: true, source: true, closed: new Set<string>(), read: true, writes: 0, decisions: 0, calls: 0, revoke: new AbortController() };
    const promotion: MemoryPromotionPolicy = { ...POLICY, decide: async () => { state.decisions += 1; await input.decide?.(); return input.hold ? "hold" : "promote"; } };
    const policy = fixture.config.memory;
    const host = createNodeHost({ storageRoot: dir });
    const runtime = await openForInspection({ app: APP, host, config: { memory: { ...policy, preset: "assisted", keyDomains: ["toolchain"],
      taxonomy: { ...policy.taxonomy, kinds: { ...policy.taxonomy.kinds, values: [...policy.taxonomy.kinds.values, { id: "decision", label: "Decision" }, { id: "fact", label: "Fact" }] } },
      matrix: { default: { ...policy.matrix.default!, formation: ["run-end"], write: { approval: "person-or-policy", keyDomains: ["toolchain"], modes: ["append", "reject", "replace"] } } } } },
      // The App closes new writes that touch a closed entry (refs carry the replacement target too).
      memoryAuthority: { ...fixture.memoryAuthority, authorize: async (request) => ({ allowed: state.grant
        && (state.read || request.action !== "read")
        && !(request.action === "write" && (request.refs ?? []).some((ref) => state.closed.has(ref.id)))
        && (await fixture.memoryAuthority.authorize(request)).allowed, revoked: state.revoke.signal }) }, memoryPromotion: promotion,
      memorySources: { resolve: async () => { await input.resolve?.(); return state.source ? [SOURCE] : []; }, check: async () => state.source },
      slots: { "memory-extractor": { implementation: "fixture", version: "1", impl: { async extract() { state.calls += 1; await input.extract?.(); return { drafts: [input.draft ?? draft()], usage: { outputTokens: 8 } }; } } } },
    });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) state.writes += 1; return commit(request); };
    const form = (slot: MemoryFormationSlot = SLOT, operationId = "form") => runtime.memoryCandidates.form({ operationId, trigger: "run-end", sources: [{ eventId: SOURCE.eventId, version: "1" }], slots: [slot] });
    const propose = (extra: Partial<Parameters<typeof runtime.memoryCandidates.propose>[0]> = {}, operationId = "proposal") => runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person.input.1", meta: { basis: "explicit" }, sources: [{ eventId: SOURCE.eventId, version: "1" }], ...extra }, { operationId, expectedVersion: 0 });
    const write = (text = "Use npm") => runtime.memory.write({ ...OWNER, text, origin: "person", meta: { kind: "decision" } });
    return { runtime, host, state, dir, form, propose, write, authorizations: fixture.authorizations };
  }

  describe("形成候选的持久决定意图", () => {
    it("形成后重启保留固定目标/任务/建议，跨 kind 只能替换原条目", async () => {
      const a = await ready({ draft: draft({ appliesWhen: { task: "workspace migrations" }, suggestedBasis: "explicit" }) });
      const before = await a.write(), replacement = { ref: before.ref, expectedVersion: before.version };
      const formed = await a.form({ ...SLOT, replacement });
      expect(formed).toMatchObject({ outcome: "completed", items: [{ outcome: "created" }] });
      const b = await ready({ dir: a.dir, draft: draft({ appliesWhen: { task: "workspace migrations" }, suggestedBasis: "explicit" }) });
      const [candidate] = await b.runtime.memoryCandidates.list(OWNER);
      expect(candidate).toMatchObject({ replacement, suggestedBasis: "explicit", meta: { appliesWhen: { task: "workspace migrations" } } });
      expect(candidate!.meta.basis).toBeUndefined();
      expect(await b.form({ ...SLOT, replacement })).toMatchObject({ items: [{ outcome: "replayed" }] });
      await expect(b.runtime.memoryCandidates.accept(candidate!.ref, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(b.runtime.memoryCandidates.promote(candidate!.ref, POLICY, OP, { meta: { ...candidate!.meta, basis: "explicit" } })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(b.state.writes).toBe(0);
      const entry = await b.runtime.memoryCandidates.merge(candidate!, { ...replacement, change: { text: candidate!.text, meta: candidate!.meta } }, { by: "person" }, OP);
      expect(entry).toMatchObject({ ref: before.ref, version: 2, text: "Use pnpm", meta: { kind: "convention" } });
      expect(entry.meta.basis).toBeUndefined(); expect(entry).not.toHaveProperty("suggestedBasis");
      expect(await b.runtime.memory.list(OWNER)).toHaveLength(1);
    });
    it("提炼等待中 App 关闭原 fact 的写入时，convention 替换候选不得落盘", async () => {
      const entered = deferred(), release = deferred();
      const a = await ready({ extract: async () => { entered.resolve(); await release.promise; } });
      const original = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "fact" } });
      const forming = a.form({ ...SLOT, replacement: { ref: original.ref, expectedVersion: original.version } });
      await entered.promise;
      a.state.closed.add(original.ref.id);
      release.resolve();
      expect(await forming).toMatchObject({ outcome: "failed", code: "MEMORY_SCOPE_DENIED" });
      expect(a.state.calls).toBe(1);
      const reopened = await ready({ dir: a.dir });
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([original]);
      expect(await a.form(SLOT, "allowed-convention")).toMatchObject({ outcome: "completed" });
    });
    it("提炼等待中原版本变化不能跟随最新版本创建替换候选", async () => {
      const entered = deferred(), release = deferred();
      const a = await ready({ extract: async () => { entered.resolve(); await release.promise; } });
      const original = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "fact" } });
      const forming = a.form({ ...SLOT, replacement: { ref: original.ref, expectedVersion: original.version } });
      await entered.promise;
      const updated = await a.runtime.memory.update(original.ref, { text: "Use yarn" }, { operationId: "manual-edit", expectedVersion: original.version });
      release.resolve();
      expect(await forming).toMatchObject({ outcome: "failed", code: "STORAGE_CONFLICT" });
      const reopened = await ready({ dir: a.dir });
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([updated]);
    });
    it("原 fact 已关闭时在提炼前拒绝固定替换目标", async () => {
      const a = await ready();
      const original = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "fact" } });
      a.state.closed.add(original.ref.id);
      expect(await a.form({ ...SLOT, replacement: { ref: original.ref, expectedVersion: original.version } }))
        .toMatchObject({ outcome: "failed", code: "MEMORY_SCOPE_DENIED" });
      expect(a.state.calls).toBe(0);
      expect(await a.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });
    it("keyed 替换只以原 key 授权投影，无正文读取权限仍可形成并人工替换", async () => {
      const a = await ready(), key = { domain: "toolchain", key: "package-manager" };
      const original = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "fact" },
        mode: "reject", key, expectedVersion: 0, operationId: "create-keyed" });
      a.state.read = false;
      expect(await a.form({ ...SLOT, replacement: { ref: original.ref, expectedVersion: original.version } }))
        .toMatchObject({ outcome: "completed", items: [{ outcome: "created" }] });
      const requests = a.authorizations.filter((request) => request.operation === "propose");
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.every((request) => (request.refs ?? []).some((ref) => ref.id === original.ref.id)
        && JSON.stringify(request).indexOf("Use npm") === -1)).toBe(true);
      a.state.read = true;
      const reopened = await ready({ dir: a.dir }), [candidate] = await reopened.runtime.memoryCandidates.list(OWNER);
      expect(candidate).not.toHaveProperty("key");
      const entry = await reopened.runtime.memoryCandidates.merge(candidate!, {
        ref: original.ref, expectedVersion: original.version, change: { text: candidate!.text, meta: candidate!.meta },
      }, { by: "person" }, OP);
      expect(entry).toMatchObject({ ref: original.ref, version: 2, key, text: "Use pnpm", meta: { kind: "convention" } });
    });
    it.each(["different-task", "structural-task"])("草稿 %s 不能扩大 slot 条件，整批零候选", async (reason) => {
      const extra = reason === "different-task" ? { task: "anything" } : { task: "migration", tags: { milestone: ["another-goal"] } };
      const a = await ready({ draft: draft({ appliesWhen: extra }) });
      expect(await a.form({ ...SLOT, meta: { ...SLOT.meta, appliesWhen: { task: "migration" } } })).toMatchObject({ outcome: "failed", code: "MEMORY_NOT_ACCEPTED" });
      expect(await a.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });
    it("相同 task 保留 slot 的其它结构条件，模型不替代可信条件", async () => {
      const a = await ready({ draft: draft({ appliesWhen: { task: "migration" } }) });
      const appliesWhen = { task: "migration", tags: { workspace: ["coding"], milestone: ["goal-1"] } };
      expect(await a.form({ ...SLOT, meta: { ...SLOT.meta, appliesWhen } })).toMatchObject({ outcome: "completed" });
      expect((await a.runtime.memoryCandidates.list(OWNER))[0]!.meta.appliesWhen).toEqual(appliesWhen);
    });
    it("同一操作不得改变固定目标或提示，也不接受最新版本代替原版本", async () => {
      const a = await ready(), before = await a.write(), another = await a.write("Use bun");
      const replacement = { ref: before.ref, expectedVersion: 1 }, candidate = await a.propose({ replacement, suggestedBasis: "explicit" });
      await expect(a.propose({ replacement: { ...replacement, ref: another.ref }, suggestedBasis: "explicit" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(a.propose({ replacement, suggestedBasis: "inferred" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await a.runtime.memory.update(before.ref, { text: "Use yarn" }, { operationId: "person-edit", expectedVersion: 1 });
      const written = a.state.writes;
      for (const target of [{ ref: another.ref, expectedVersion: 1 }, { ref: before.ref, expectedVersion: 2 }]) {
        await expect(a.runtime.memoryCandidates.merge(candidate, { ...target, change: { text: candidate.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      }
      await expect(a.runtime.memoryCandidates.merge(candidate, { ...replacement, change: { text: candidate.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(a.state.writes).toBe(written); expect((await a.runtime.memory.get(before.ref))?.text).toBe("Use yarn");
      expect((await a.runtime.memoryCandidates.get(candidate.ref))?.version).toBe(1);
    });
    it.each(["create", "replace"] as const)("inferred 的 %s 能否策略晋升由 App decide 判断（这里 hold）；人工仍可接受", async (kind) => {
      const a = await ready({ hold: true }), before = await a.write(), replacement = { ref: before.ref, expectedVersion: 1 };
      const candidate = await a.propose({ suggestedBasis: "inferred", ...(kind === "replace" ? { replacement } : {}) });
      const written = a.state.writes;
      const attempt = kind === "create" ? a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)
        : a.runtime.memoryCandidates.merge(candidate, { ...replacement, change: { text: candidate.text, meta: { ...candidate.meta, basis: "explicit" } } }, { by: "policy", ...POLICY }, OP);
      await expect(attempt).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
      expect(a.state.writes).toBe(written); expect(a.state.decisions).toBe(1);
      const accepted = kind === "create" ? await a.runtime.memoryCandidates.accept(candidate.ref, OP)
        : await a.runtime.memoryCandidates.merge(candidate, { ...replacement, change: { text: candidate.text } }, { by: "person" }, OP);
      expect(accepted.text).toBe(candidate.text);
    });
    it("explicit 提示不能绕独立策略 hold，也不能自动生成 meta.basis", async () => {
      const a = await ready({ hold: true, draft: draft({ suggestedBasis: "explicit" }) });
      expect(await a.form()).toMatchObject({ outcome: "completed" }); const [candidate] = await a.runtime.memoryCandidates.list(OWNER);
      expect(candidate!.meta.basis).toBeUndefined(); a.state.writes = 0;
      await expect(a.runtime.memoryCandidates.promote(candidate!.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
      await expect(a.runtime.memoryCandidates.promote(candidate!.ref, POLICY, OP, { meta: { ...candidate!.meta, basis: "explicit" } })).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
      expect(a.state.writes).toBe(0); expect(a.state.decisions).toBe(2);
    });
    it("本版本读不了的候选行单独跳过、不改写，其余候选照常", async () => {
      const a = await ready(), before = await a.write(), candidate = await a.propose({ replacement: { ref: before.ref, expectedVersion: 1 }, suggestedBasis: "inferred" });
      const other = await a.propose({ text: "Use bun" }, "proposal-2");
      const stored = (await hostRows(a.runtime).list({ kind: "memories" })).records.find((one) => one.id.includes(candidate.ref.id))!;
      const raw = JSON.parse(new TextDecoder().decode(await hostRows(a.runtime).readSecure({ kind: "memories", id: stored.id })));
      await hostRows(a.runtime).commit({ kind: "memories", id: stored.id, expectedVersion: stored.version,
        metadata: { ...stored.metadata, shape: 4 }, secureBody: new TextEncoder().encode(JSON.stringify(raw)) });
      const b = await ready({ dir: a.dir });
      await b.runtime.memory.listScopes({ scopes: [OWNER] });
      expect((await b.runtime.memoryCandidates.list(OWNER)).map((one) => one.ref.id)).toEqual([other.ref.id]);
      expect(b.state.writes).toBe(0);
    });
    it("显式清除移除新字段及创建正文，重放不能复活候选", async () => {
      const a = await ready(), before = await a.write(), replacement = { ref: before.ref, expectedVersion: 1 };
      const candidate = await a.propose({ replacement, suggestedBasis: "inferred" });
      await a.runtime.memory.purge(candidate.ref, { operationId: "purge", expectedVersion: 1 });
      const rows = (await hostRows(a.runtime).list({ kind: "memories" })).records.filter((one) => one.id.includes(candidate.ref.id));
      expect(rows).toHaveLength(1);
      await expect(hostRows(a.runtime).readSecure({ kind: "memories", id: rows[0]!.id })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
      const b = await ready({ dir: a.dir });
      expect(await b.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      await expect(b.propose({ replacement, suggestedBasis: "inferred" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    });
    it.each(["revision", "zero-version", "extra-field"])("替换目标 %s 非 canonical 输入在任何写入前拒绝", async (reason) => {
      const a = await ready(), before = await a.write();
      const replacement = { ref: { ...before.ref, revision: reason === "revision" ? 2 : 1 }, expectedVersion: reason === "zero-version" ? 0 : 1,
        ...(reason === "extra-field" ? { text: "not an identity" } : {}) };
      await expect(a.propose({ replacement })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(await a.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    });
    it("来源等待期间修改外部 ref 不改变已冻结 slot 的持久目标", async () => {
      const entered = deferred(), release = deferred();
      const a = await ready({ resolve: async () => { entered.resolve(); await release.promise; } });
      const before = await a.write(), another = await a.write("Use bun");
      const replacement = { ref: { ...before.ref }, expectedVersion: 1 };
      const pending = a.form({ ...SLOT, replacement }); await entered.promise;
      replacement.ref.id = another.ref.id; replacement.expectedVersion = 99; release.resolve();
      expect(await pending).toMatchObject({ outcome: "completed" });
      const b = await ready({ dir: a.dir });
      expect((await b.runtime.memoryCandidates.list(OWNER))[0]!.replacement).toEqual({ ref: before.ref, expectedVersion: 1 });
    });
    it("目标删除不能转创建；两 Runtime 同决定只修改一次并能按原版本补账", async () => {
      const a = await ready(), before = await a.write(), replacement = { ref: before.ref, expectedVersion: 1 };
      const candidate = await a.propose({ replacement });
      const b = await ready({ dir: a.dir }); await b.runtime.memory.listScopes({ scopes: [OWNER] });
      const target = { ...replacement, change: { text: candidate.text } };
      const results = await Promise.allSettled([a.runtime.memoryCandidates.merge(candidate, target, { by: "person" }, OP),
        b.runtime.memoryCandidates.merge(candidate, target, { by: "person" }, OP)]);
      expect(results.some((one) => one.status === "fulfilled")).toBe(true);
      const c = await ready({ dir: a.dir }); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await c.runtime.memoryCandidates.merge(candidate, target, { by: "person" }, OP)).toMatchObject({ ref: before.ref, version: 2 });
      const doomed = await c.propose({ replacement: { ref: before.ref, expectedVersion: 2 } }, "doomed");
      await c.runtime.memory.remove(before.ref, { operationId: "delete", expectedVersion: 2 }); const written = c.state.writes;
      await expect(c.runtime.memoryCandidates.merge(doomed, { ref: before.ref, expectedVersion: 2, change: { text: doomed.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(c.runtime.memoryCandidates.accept(doomed.ref, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(c.state.writes).toBe(written); expect(await c.runtime.memory.list(OWNER)).toEqual([]);
    });
    it.each(["source", "permission", "cancel"] as const)("替换准备中 %s 变化不提交；取消证明和显式清理保持原语义", async (reason) => {
      const entered = deferred(), release = deferred(), controller = new AbortController();
      const a = await ready({ decide: async () => { entered.resolve(); await release.promise; } }), before = await a.write();
      const replacement = { ref: before.ref, expectedVersion: 1 }, candidate = await a.propose({ replacement, suggestedBasis: "explicit" });
      const pending = a.runtime.memoryCandidates.merge(candidate, { ...replacement, change: { text: candidate.text, meta: candidate.meta } },
        { by: "policy", ...POLICY }, { ...OP, signal: controller.signal });
      const observed = pending.catch((error: unknown) => error); await entered.promise;
      if (reason === "source") a.state.source = false;
      // The App withdraws the operation's one decision while the policy is still thinking (C-09).
      if (reason === "permission") { a.state.grant = false; a.state.revoke.abort(); }
      if (reason === "cancel") controller.abort();
      release.resolve(); expect(await observed).toMatchObject({ code: { source: "MEMORY_NOT_ACCEPTED", permission: "MEMORY_SCOPE_DENIED", cancel: "CANCELLED" }[reason] });
      a.state.grant = true; a.state.revoke = new AbortController();
      expect((await a.runtime.memory.get(before.ref))?.text).toBe("Use npm");
      const closed = await a.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "cancel-decision" });
      // The undecided candidate is simply removed: no body stays, and the target was never written.
      expect(closed).toMatchObject({ ref: candidate.ref, status: "candidate", tombstoned: true, version: 2, text: "" });
      await a.runtime.memory.purge(candidate.ref, { expectedVersion: closed.version, operationId: "purge" });
      const b = await ready({ dir: a.dir }); expect(await b.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      expect((await b.runtime.memory.list(OWNER))[0]!.text).toBe("Use npm");
    });
  });
});

describe("memory-policy-promotion", () => {
  const APP = { appId: "policy.promotion", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
  const POLICY = { policy: "person-preference", version: 1 }, OP = { operationId: "apply-1", expectedVersion: 1 };
  const SOURCE = { eventId: "person.input-1", version: "1", speaker: { kind: "person" as const, id: "alice" },
    derivation: "original" as const, occurredAtMs: 500, text: "For this project I want pnpm. This is my own preference." };
  const dirs: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };

  async function ready(input: { dir?: string; decide?: MemoryPromotionPolicy["decide"]; onPromoted?: MemoryPromotionPolicy["onPromoted"] } = {}) {
    const dir = input.dir ?? mkdtempSync(join(tmpdir(), "prologue-policy-promotion-"));
    if (!dirs.includes(dir)) dirs.push(dir);
    const state = { grant: true, source: true, time: 1000, decide: 0, writes: 0, promoted: [] as MemoryPromoted[], revoke: new AbortController() };
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const policy = { ...fixture.config.memory, preset: "assisted" as const, matrix: { default: { ...fixture.config.memory.matrix!.default,
      write: { approval: "person-or-policy" as const } } } };
    const promotion: MemoryPromotionPolicy = { ...POLICY,
      decide(request) { state.decide += 1; return input.decide?.(request) ?? "promote"; },
      onPromoted: input.onPromoted ?? ((event) => { state.promoted.push(event); }),
    };
    const host = createNodeHost({ storageRoot: join(dir, "sdk") }), clock = host.readClock.bind(host);
    host.readClock = async () => ({ ...await clock(), wallTimeMs: state.time });
    const runtime = await openForInspection({ app: APP, host, config: { memory: policy }, memoryPromotion: promotion,
      memoryAuthority: { ...fixture.memoryAuthority, authorize: async (request) => ({ allowed: state.grant && (await fixture.memoryAuthority.authorize(request)).allowed, revoked: state.revoke.signal }) },
      memorySources: {
        resolve: async () => state.source ? [SOURCE] : [],
        check: async (request) => state.source && request.identities.every((one) => one.eventId === SOURCE.eventId && one.version === SOURCE.version),
      } });
    runtimes.push(runtime);
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) state.writes += 1; return commit(request); };
    const propose = async (withSource = true, expiry?: number, basis: "explicit" | "repeated" | "inferred" | null = "explicit") => { const proposed = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person preference",
      ...(withSource ? { sources: [{ eventId: SOURCE.eventId, version: SOURCE.version }] } : {}),
      meta: { ...(basis === null ? {} : { basis }), ...(expiry === undefined ? {} : { expiresAtMs: expiry }) } }, { operationId: "draft-1", expectedVersion: 0 });
      // Count only what a decision writes: the proposal itself is the candidate record.
      state.writes = 0; return proposed; };
    return { dir, state, runtime, host, propose };
  }

  describe("App 策略晋升：一次决定、一次原子 candidate → active 提交", () => {
    it("decide 一次、正式写一次、事后通知；重启同操作直接回放，不再决定", async () => {
      const a = await ready(), candidate = await a.propose();
      const entry = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP);
      expect(entry.meta.approvedBy).toEqual({ by: "policy", ...POLICY });
      expect(a.state).toMatchObject({ decide: 1, writes: 1 });
      await expect.poll(() => a.state.promoted).toEqual([{ appId: APP.appId, operationId: OP.operationId,
        candidate: { ref: candidate.ref, version: 1 }, ...POLICY, entry: { ref: candidate.ref, version: 2 } }]);
      const b = await ready({ dir: a.dir }); b.state.source = false;
      await b.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toEqual(entry);
      expect(b.state).toMatchObject({ decide: 0, writes: 0 });
      expect(await b.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
      expect(await b.runtime.memory.get(candidate.ref)).toMatchObject({ status: "active", version: 2 });
    });
    it("固定替换由策略批准后改写原目标；后继人工编辑沿公开 CAS 保护", async () => {
      const a = await ready(), old = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" }), candidate = await a.propose();
      const entry = await a.runtime.memoryCandidates.merge(candidate, { ref: old.ref, expectedVersion: 1,
        change: { text: candidate.text, meta: candidate.meta } }, { by: "policy", ...POLICY }, OP);
      expect(entry).toMatchObject({ ref: old.ref, version: 2, text: "Use pnpm" });
      await a.runtime.memory.update(entry.ref, { text: "Use yarn" }, { operationId: "human", expectedVersion: 2 });
      await expect(a.runtime.memory.update(entry.ref, { text: old.text }, { operationId: "undo", expectedVersion: 2 }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    });
    it("hold 不占用候选；来源与完整上下文只来自可信 Port", async () => {
      const a = await ready({ decide: async (request) => { expect(request.sources).toEqual([SOURCE]); expect(request.proposed.sources![0]!.speaker.kind).toBe("person"); return "hold" as const; } });
      const candidate = await a.propose();
      await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
      expect(a.state.writes).toBe(0);
      await a.runtime.memory.remove(candidate.ref, { operationId: "discard", expectedVersion: 1 });
      expect(await a.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    });
    it.each([null, "inferred"] as const)("basis %s 能否晋升由 App decide 决定", async (basis) => {
      const a = await ready({ decide: (request) => request.proposed.meta.basis === undefined || request.proposed.meta.basis === "inferred" ? "hold" : "promote" });
      const held = await a.propose(false, undefined, basis);
      await expect(a.runtime.memoryCandidates.promote(held.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
      const b = await ready(), candidate = await b.propose(false, undefined, basis);
      expect(await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ text: "Use pnpm", version: 2, status: "active" });
    });
    it.each(["source", "policy", "permission"] as const)("%s 不满足时不调用 decide、零正式写", async (reason) => {
      const a = await ready(), candidate = await a.propose();
      if (reason === "permission") a.state.grant = false;
      if (reason === "source") a.state.source = false;
      await expect(a.runtime.memoryCandidates.promote(candidate.ref, { ...POLICY, version: reason === "policy" ? 2 : 1 }, OP))
        .rejects.toMatchObject({ code: reason === "permission" ? "MEMORY_SCOPE_DENIED" : "MEMORY_NOT_ACCEPTED" });
      expect(a.state).toMatchObject({ decide: 0, writes: 0 }); a.state.grant = true;
    });
    it.each(["source", "permission", "expiry", "cancel"] as const)("decide 等待中 %s 变化不继续正式提交", async (reason) => {
      const entered = deferred(), release = deferred(), control = new AbortController();
      const a = await ready({ decide: async () => { entered.resolve(); await release.promise; return "promote" as const; } }), candidate = await a.propose(true, 2000);
      const { expiresAtMs: _expiry, ...meta } = candidate.meta;
      const observed = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, { ...OP, signal: control.signal }, { meta }).catch((error: unknown) => error);
      await entered.promise;
      if (reason === "source") a.state.source = false;
      // The App withdraws the operation's one decision while the policy is still thinking (C-09).
      if (reason === "permission") { a.state.grant = false; a.state.revoke.abort(); }
      if (reason === "expiry") a.state.time = 2000;
      if (reason === "cancel") control.abort();
      release.resolve(); expect(await observed).toMatchObject({ code: { source: "MEMORY_NOT_ACCEPTED", permission: "MEMORY_SCOPE_DENIED", expiry: "MEMORY_CANDIDATE_EXPIRED", cancel: "CANCELLED" }[reason] });
      expect(a.state.writes).toBe(0);
    });
    it.each([["sync", false], ["async", false], ["sync", true], ["async", true]] as const)("decide 的 %s 故障（signal=%s）不泄露回调错误且零正式提交", async (timing, withSignal) => {
      const privateValue = "private-callback-marker:/private/customer/home; unpublished preference";
      const callbackError = Object.assign(new Error(privateValue, { cause: privateValue }), { name: "PrologueError", code: "CANCELLED", safeMessage: privateValue, stack: privateValue });
      const a = await ready({ decide: () => { if (timing === "sync") throw callbackError; return Promise.reject(callbackError); } }), candidate = await a.propose();
      const result = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY,
        { ...OP, ...(withSignal ? { signal: new AbortController().signal } : {}) }).catch((error: unknown) => error);
      expect(result).toMatchObject({ name: "PrologueError", code: "MEMORY_NOT_ACCEPTED" });
      expect(JSON.stringify(result, Object.getOwnPropertyNames(result))).not.toContain(privateValue);
      expect(result).not.toHaveProperty("cause");
      expect(a.state.writes).toBe(0);
      expect(await a.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
    });
    it("onPromoted 失败不改已提交结果，也不重做", async () => {
      const a = await ready({ onPromoted: () => { throw new Error("history service down"); } }), candidate = await a.propose();
      expect(await a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ version: 2, status: "active" });
      expect(await a.runtime.memory.get(candidate.ref)).toMatchObject({ version: 2, status: "active" });
      const b = await ready({ onPromoted: async () => { throw new Error("history service down"); } }), other = await b.propose();
      expect(await b.runtime.memoryCandidates.promote(other.ref, POLICY, OP)).toMatchObject({ version: 2 });
    });
    it("同操作跨 Runtime 在途竞争只有一个正式版本", async () => {
      const entered = deferred(), release = deferred();
      const a = await ready({ decide: async () => { entered.resolve(); await release.promise; return "promote" as const; } }), candidate = await a.propose();
      const b = await ready({ dir: a.dir }); await b.runtime.memory.listScopes({ scopes: [OWNER] });
      const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP).catch((error: unknown) => error);
      await entered.promise; const winner = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP); release.resolve(); await pending;
      const c = await ready({ dir: a.dir }); await c.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await c.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ ref: winner.ref, version: 2 });
      expect(await c.runtime.memory.list(OWNER)).toHaveLength(1);
    });
  });
});

describe("memory-auto-promotion", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const dirs: string[] = [];
  const runtimes: Runtime[] = [];
  afterEach(async () => {
    while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });
  const temp = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  };
  const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];

  function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
    const node = createNodeHost({ storageRoot });
    const probe = { prepared: 0, executed: 0 };
    const host: PrologueHost = {
      ...node,
      async prepareModelNetwork() {
        return { id: `scripted-${++probe.prepared}` };
      },
      async executeModelNetwork(exec) {
        for (const frame of turns[probe.executed] ?? []) exec.onFrame(frame);
        probe.executed += 1;
        return "completed";
      },
      async cancelModelNetwork() { return; },
    };
    return { host, probe };
  }

  const isMemoryKind = (kind: string) => kind === `${APP.appId}~memories`;

  describe("移除自动晋升（真实 Node Host 和磁盘，脚本化模型协议）", () => {
    it("装配 App 晋升策略不调用 decide、不请求模型、不提交磁盘记录；缺 decide 的配置明确拒绝", async () => {
      const { host, probe } = scriptedNodeHost(temp("removed-promo-options-"), []);
      const commit = vi.spyOn(host.storage, "commit");
      const commitBatch = vi.spyOn(host.storage, "commitBatch");
      const decide = vi.fn(() => "promote" as const);
      runtimes.push(await openForInspection({ app: APP, host, memoryPromotion: { policy: "app-policy", version: 1, decide } }));
      await expect(openForInspection({ app: APP, host,
        memoryPromotion: { policy: "broken", version: 1 } as unknown as import("../src/index.js").MemoryPromotionPolicy,
      })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(decide).not.toHaveBeenCalled();
      expect(probe).toEqual({ prepared: 0, executed: 0 });
      expect(commit).not.toHaveBeenCalled();
      expect(commitBatch).not.toHaveBeenCalled();
    });

    it("正常 Agent 完成不形成或改写记忆，重启后仍只有人工保存的原件", async () => {
      const storageRoot = temp("no-auto-promo-store-");
      const scopes: { scope: MemoryScope; owner: string }[] = [{ scope: "app", owner: APP.appId }];
      const fixture = memoryFixture(APP.appId, scopes, ["write", "read"]);
      const { host, probe } = scriptedNodeHost(storageRoot, [says("This project runs tests with vitest, never jest.")]);
      const commit = vi.spyOn(host.storage, "commit");
      const commitBatch = vi.spyOn(host.storage, "commitBatch");
      const runtime = await openForInspection({
        app: APP, host, preset: "local-agent", network: { model: true },
        config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      });
      runtimes.push(runtime);
      const original = await runtime.memory.write({
        scope: "app", owner: APP.appId, text: "The user explicitly chose jest.", origin: "user confirmation",
      });
      expect(commit.mock.calls.some(([input]) => isMemoryKind(input.kind))).toBe(true);
      commit.mockClear();
      commitBatch.mockClear();
      fixture.authorizations.length = 0;
      const grant = await runtime.workspace.authorize({ path: temp("no-auto-promo-proj-") });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const session = await runtime.sessions.create();
      scopes.push({ scope: "session", owner: session.ref.id });
      const { run } = await runtime.startAgentRun({
        session, rootRef: grant.ref,
        start: {
          protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "how do we test" }],
        },
        agent: { idempotencyKey: "no-auto-promotion-live", mode: "build" },
      });
      const end = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
      });
      expect(end.type).toBe("completed");
      expect(probe).toEqual({ prepared: 1, executed: 1 });
      expect(runtime).not.toHaveProperty("memoryInbox");
      expect(runtime.ledgerFailures).toEqual([]);
      expect(await runtime.memory.list(scopes[0]!)).toEqual([original]);
      expect(await runtime.memory.list(scopes[1]!)).toEqual([]);
      for (const scope of scopes) expect(await runtime.memoryCandidates.list(scope)).toEqual([]);
      await runtime.shutdown();
      runtimes.pop();
      expect(commit.mock.calls.filter(([input]) => isMemoryKind(input.kind))).toEqual([]);
      expect(commitBatch.mock.calls.flatMap(([inputs]) => inputs).filter((input) => isMemoryKind(input.kind))).toEqual([]);
      expect(fixture.authorizations.filter((request) => request.action !== "read")).toEqual([]);

      const again = await openForInspection({
        app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent",
        config: fixture.config, memoryAuthority: fixture.memoryAuthority,
      });
      runtimes.push(again);
      expect(await again.memory.list(scopes[0]!)).toEqual([original]);
      expect(await again.memory.list(scopes[1]!)).toEqual([]);
      for (const scope of scopes) expect(await again.memoryCandidates.list(scope)).toEqual([]);
    }, 30_000);
  });
});

describe("memory-platform", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const SAYS_OK = { turns: [{ frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] }] };
  let root: string;
  let clockOffset = 0;
  const configured = () => {
    const f = memoryFixture(APP.appId, [
      { scope: "user", owner: "alice" }, ...["p", "q", "p1", "p2"].map(owner => ({ scope: "project" as const, owner })),
    ], ["write", "approve", "read"]);
    return { memoryAuthority: f.memoryAuthority, config: { memory: { ...f.config.memory, taxonomy: {
      ...f.config.memory.taxonomy, kinds: { values: ["convention", "preference", "fact"].map(id => ({ id, label: id })), default: "convention" },
    } } } };
  };

  beforeEach(() => {
    clockOffset = 0;
    root = mkdtempSync(join(tmpdir(), "mem-platform-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const onDisk = (): Promise<Runtime> => {
    const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host);
    host.readClock = async () => { const now = await readClock(); return { ...now, wallTimeMs: now.wallTimeMs + clockOffset }; };
    return openForInspection({ app: APP, host, preset: "local-agent", ...configured() });
  };
  const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
    run().then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as PrologueError);

  describe("记忆条目的结构化信息、暂停与到期", () => {
    it("**结构化信息随条目落盘；超界或不认识的字段整条不写；暂停与到期的不召回，恢复后又召回**", async () => {
      const first = await onDisk();
      const user = { scope: "user" as const, owner: "alice" };
      const kept = await first.memory.write({ ...user, text: "周报用要点列表", origin: "你说的", meta: {
        kind: "preference", source: "said", basis: "explicit", approvedBy: { by: "person" },
        appliesWhen: { task: "写周报时" }, evidence: [{ kind: "said", text: "以后周报都用要点列表" }] } });
      expect(kept.meta.kind).toBe("preference");
      expect(kept.createdAtMs).toBeGreaterThan(0);
      expect((await failure(() => first.memory.write({ ...user, text: "x", origin: "o", meta: { mood: "happy" } as never }))).code).toBe("MEMORY_META_INVALID");
      const longEvidence = await first.memory.write({ ...user, text: "长引文允许保存", origin: "o", meta: { evidence: [{ kind: "said", text: "长".repeat(201) }] } });
      expect(longEvidence.meta.evidence?.[0]?.text).toHaveLength(201);
      expect((await failure(() => first.memory.write({ ...user, text: "x", origin: "o", meta: { approvedBy: { by: "model" } as never } }))).code).toBe("MEMORY_META_INVALID");
      const expired = await first.memory.write({ ...user, text: "周报九月底前发给王总", origin: "你说的", meta: { kind: "fact", expiresAtMs: Date.now() + 1000 } });
      clockOffset = 2000;
      expect((await first.memory.recall({ receiptId: "memory-platform-recall-1", scopes: [user], text: "写周报" })).hits.map((hit) => hit.entry.text)).toEqual(["周报用要点列表"]);
      expect((await first.memory.list(user)).map((entry) => entry.ref.id)).toContain(expired.ref.id);

      await first.memory.disable(kept.ref, "用户停用了", { expectedVersion: 1, operationId: "pause-40" });
      expect((await first.memory.recall({ receiptId: "memory-platform-recall-2", scopes: [user], text: "写周报" })).hits).toEqual([]);
      expect(await first.memory.get(kept.ref)).toMatchObject({ status: "disabled", disabled: { reason: "用户停用了" } });
      const withMeta = await first.memory.setMeta(kept.ref, { ...kept.meta, kind: "convention" }, { expectedVersion: 2, operationId: "setMeta-43" });
      expect(withMeta.version).toBe(kept.version + 2);
      await first.shutdown();

      const second = await onDisk();
      try {
        await second.memory.listScopes({ scopes: [user] });
        const back = (await second.memory.get(kept.ref))!;
        expect(back.meta.kind).toBe("convention");
        expect(back).toMatchObject({ status: "disabled", disabled: { reason: "用户停用了" } });
        await second.memory.resume(kept.ref, { expectedVersion: 3, operationId: "resume-53" });
        expect((await second.memory.recall({ receiptId: "memory-platform-recall-3", scopes: [user], text: "写周报", filter: { kinds: ["convention"] } })).hits.map((hit) => hit.entry.text)).toEqual(["周报用要点列表"]);
        expect((await second.memory.recall({ receiptId: "memory-platform-recall-4", scopes: [user], text: "写周报", filter: { kinds: ["fact"] } })).hits).toEqual([]);
      } finally {
        await second.shutdown();
      }
    });

    it("**中文按两字切：一句没有空格的话也能召回，回执写明切法**", async () => {
      const runtime = await onDisk();
      try {
        const project = { scope: "project" as const, owner: "p" };
        await runtime.memory.write({ ...project, text: "北极星指标叫 NSM", origin: "o" });
        const byText = (await runtime.memory.recall({ receiptId: "memory-platform-recall-5", scopes: [project], text: "这周北极星指标怎么样" }));
        expect(byText.segmentation).toBe("cjk-bigram");
        expect(byText.hits.map((hit) => hit.entry.text)).toEqual(["北极星指标叫 NSM"]);
        // 旧的做法（按空格切）：整句是一个词，一条也召不回。
        expect((await runtime.memory.recall({ receiptId: "memory-platform-recall-6", scopes: [project], keywords: ["这周北极星指标怎么样"] })).hits).toEqual([]);
        expect(memoryKeywords("NSM 这周")).toEqual(["nsm", "这周"]);
        expect(memoryKeywords("Fix the CI and UI in Go TS for a PR to the DB")).toEqual(["fix", "ci", "ui", "go", "ts", "pr", "db"]);
        expect(memoryKeywords("alpha beta gamma", 2)).toEqual(["alpha", "beta"]);
      } finally {
        await runtime.shutdown();
      }
    });
  });

  describe("落盘的候选箱", () => {
    it("**同一操作只算一条；人接受时批准者是人，未装配的策略晋升拒绝；重启后候选还在**", async () => {
      const first = await onDisk();
      const project = { scope: "project" as const, owner: "p" };
      const one = await first.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "工作「周报」", meta: { kind: "convention", basis: "repeated" } }, { expectedVersion: 0, operationId: "propose-98" });
      const again = await first.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "工作「周报」", meta: { kind: "convention", basis: "repeated" } }, { expectedVersion: 0, operationId: "propose-98" });
      expect(again.ref.id).toBe(one.ref.id);
      // 候选不是记忆：不召回。
      expect((await first.memory.recall({ receiptId: "memory-platform-recall-7", scopes: [project], text: "写周报" })).hits).toEqual([]);
      // 候选想自己带批准者：不算数，由候选箱写。
      const sneaky = await first.memoryCandidates.propose({ ...project, text: "发布前先跑回归", origin: "o", meta: { approvedBy: { by: "person" } } }, { expectedVersion: 0, operationId: "propose-104" });
      expect(sneaky.meta.approvedBy).toBeUndefined();
      const other = await first.memoryCandidates.propose({ ...project, text: "会议纪要当天发", origin: "o" }, { expectedVersion: 0, operationId: "propose-106" });
      await first.shutdown();

      const second = await onDisk();
      try {
        await second.memory.listScopes({ scopes: [project] });
        await second.memory.listScopes({ scopes: [project] });
        expect((await second.memoryCandidates.list(project)).map((item) => item.status)).toEqual(["candidate", "candidate", "candidate"]);
        await expect(second.memoryCandidates.promote(one.ref, { policy: "molis.write-gate", version: 1 }, { expectedVersion: 1, operationId: "promote" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
        expect((await second.memoryCandidates.get(one.ref))?.status).toBe("candidate");
        const remembered = await second.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: "remember" });
        expect(remembered.meta.approvedBy).toEqual({ by: "person" });
        // The same record became active; it is no longer a candidate.
        expect(remembered).toMatchObject({ ref: one.ref, status: "active", version: 2 });
        expect(await second.memoryCandidates.get(one.ref)).toBeUndefined();
        const accepted = await second.memoryCandidates.accept(sneaky.ref, { expectedVersion: 1, operationId: "accept" }, { text: "发布前先跑全量回归" });
        expect(accepted.meta.approvedBy).toEqual({ by: "person" });
        expect(accepted.text).toBe("发布前先跑全量回归");
        await second.memory.remove(other.ref, { expectedVersion: 1, operationId: "discard" });
        expect((await failure(() => second.memoryCandidates.accept(other.ref, { expectedVersion: 1, operationId: "accept" }))).code).toBe("MEMORY_NOT_ACCEPTED");
        expect((await failure(() => second.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: "different" }, { text: "different" }))).code).toBe("MEMORY_NOT_ACCEPTED");
      } finally {
        await second.shutdown();
      }
    });
  });

  describe("开跑时按引用注入记忆", () => {
    async function ready(budgets?: { maxItems: number; maxChars: number }) {
      const memoryConfig = configured();
      const runtime = await openForInspection({ app: APP, host: createMemoryHost({ script: SAYS_OK, files: { "a.ts": "export const a = 1;\n" } }),
        preset: "local-agent", ...memoryConfig,
        ...(budgets === undefined ? {} : { config: { memory: { ...memoryConfig.config.memory, budgets } } }),
        network: { model: true }, posture: { sandbox: "workspace-write" } });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const character = runtime.characters.create({ id: "reader", name: "reader", role: "reads", memoryPolicy: { recall: true, write: false } });
      return { runtime, cred: cred.ref, root: grant.ref, characterRef: character.ref };
    }
    const events = (run: { subscribe(listener: (event: ModelEvent) => void): () => void }): Promise<ModelEvent[]> => new Promise((resolve) => {
      const seen: ModelEvent[] = [];
      run.subscribe((event) => { seen.push(event); if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen); });
    });

    it("**点名的才注入，删了的不注入，暂停的拒绝使用；放不下的记成没放下；Run 事件只有引用和版本**", async () => {
      const ctx = await ready();
      const user = { scope: "user" as const, owner: "alice" };
      const style = await ctx.runtime.memory.write({ ...user, text: "回答用要点列表", origin: "你说的" });
      const long = await ctx.runtime.memory.write({ ...user, text: "很长的背景：" + "项目细节".repeat(80), origin: "你说的" });
      const paused = await ctx.runtime.memory.write({ ...user, text: "已经停用的偏好", origin: "你说的" });
      await ctx.runtime.memory.disable(paused.ref, "停用", { expectedVersion: 1, operationId: "pause-135" });
      const gone = await ctx.runtime.memory.write({ ...user, text: "删掉的那条", origin: "你说的" });
      await ctx.runtime.memory.purge(gone.ref, { expectedVersion: 1, operationId: "purge-137" });
      const { pack, run } = await ctx.runtime.startAgentRun({
        session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "写周报" }] },
        agent: { idempotencyKey: "m1", mode: "plan", characterRef: ctx.characterRef, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [style.ref, long.ref, gone.ref], budgetChars: 200 } },
      });
      const seen = await events(run);
      const recalled = pack.items.filter((item) => item.source === "memory-recall");
      expect(recalled.map((item) => item.text)).toEqual(["回答用要点列表"]);
      expect(recalled[0]!.origin).toBe("你说的");
      expect(recalled[0]!.memory).toEqual({ receiptId: expect.any(String), ref: style.ref, version: style.version });
      const receipt = seen.find((event) => event.type === "memory-recalled");
      expect(receipt).toEqual({ type: "memory-recalled", method: "pinned", segmentation: "given", injected: [{ id: style.ref.id, version: 1 }],
        omitted: [{ id: long.ref.id, version: 1 }], unavailable: [gone.ref.id] });
      expect(JSON.stringify(receipt)).not.toContain("回答用要点列表");
      await expect(ctx.runtime.startAgentRun({
        session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "写周报" }] },
        agent: { idempotencyKey: "paused", mode: "plan", characterRef: ctx.characterRef,
          memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [paused.ref] } },
      })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await ctx.runtime.shutdown();
    });

    it("**按几个格子召回：个人和本项目都查，别的项目不查；中文按两字切**", async () => {
      const ctx = await ready();
      await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报用要点列表", origin: "个人" });
      await ctx.runtime.memory.write({ scope: "project", owner: "p1", text: "周报先写风险", origin: "项目一" });
      await ctx.runtime.memory.write({ scope: "project", owner: "p2", text: "周报用表格", origin: "项目二" });
      const { pack, run } = await ctx.runtime.startAgentRun({
        session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "帮我写这周的周报" }] },
        agent: { idempotencyKey: "m2", mode: "plan", characterRef: ctx.characterRef, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", scopes: [{ scope: "user", owner: "alice" }, { scope: "project", owner: "p1" }] } },
      });
      const seen = await events(run);
      expect(pack.items.filter((item) => item.source === "memory-recall").map((item) => item.text).sort()).toEqual(["周报先写风险", "周报用要点列表"]);
      const receipt = seen.find((event) => event.type === "memory-recalled") as Extract<ModelEvent, { type: "memory-recalled" }>;
      expect(receipt.method).toBe("recall");
      expect(receipt.segmentation).toBe("cjk-bigram");
      await ctx.runtime.shutdown();
    });

    it("**档案写明不读记忆时，点名也是扩权，直接失败**", async () => {
      const ctx = await ready();
      const character = ctx.runtime.characters.create({ id: "silent", name: "silent", role: "no memory", memoryPolicy: { recall: false, write: false } });
      const kept = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "x", origin: "o" });
      const session = await ctx.runtime.sessions.create();
      const failed = await failure(() => ctx.runtime.startAgentRun({
        session, rootRef: ctx.root,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "hi" }] },
        agent: { idempotencyKey: "m3", mode: "plan", characterRef: character.ref, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [kept.ref] } },
      }));
      expect(failed.code).toBe("AGENT_START_WIDENS_ACCESS");
      await ctx.runtime.shutdown();
    });

    it("**pinned 和跨范围合并都受 App 整批条数与字符预算约束，重复引用只注入一次**", async () => {
      const ctx = await ready({ maxItems: 1, maxChars: 8 });
      try {
        const large = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报背景".repeat(20), origin: "large" });
        const one = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报风险", origin: "personal" });
        const two = await ctx.runtime.memory.write({ scope: "project", owner: "p1", text: "周报进度", origin: "project" });
        for (const selection of [{ pinned: [large.ref, one.ref, one.ref, two.ref] },
          { scopes: [{ scope: "user" as const, owner: "alice" }, { scope: "project" as const, owner: "p1" }] }]) {
          const { pack, run } = await ctx.runtime.startAgentRun({
            session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
            start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "周报" }] },
            agent: { idempotencyKey: "pinned" in selection ? "budget-pinned" : "budget-scopes", mode: "plan", characterRef: ctx.characterRef,
              memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", budgetChars: 999, ...selection } },
          });
          await events(run);
          const recalled = pack.items.filter((item) => item.source === "memory-recall");
          expect(recalled).toHaveLength(1);
          expect(recalled.reduce((total, item) => total + item.text.length, 0)).toBeLessThanOrEqual(8);
          if ("pinned" in selection) expect(recalled[0]!.text).toBe("周报风险");
        }
      } finally { await ctx.runtime.shutdown(); }
    });
  });

  describe("候选进库时 App 写上出处；纠正型候选并入已有那一条", () => {
    it("**接受可带最终出处和信息，批准者仍由候选箱写；并入已有条目时不另写一条**", async () => {
      const runtime = await onDisk();
      try {
        const project = { scope: "project" as const, owner: "p" };
        const first = await runtime.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "建议", meta: { kind: "convention" } }, { expectedVersion: 0, operationId: "propose-242" });
        const kept = await runtime.memoryCandidates.accept(first.ref, { expectedVersion: 1, operationId: "accept" },
          { origin: "人工接受 · 依据：两次", meta: { ...first.meta, kind: "convention", source: "manual", basis: "repeated", approvedBy: { by: "policy", policy: "forged", version: 1 } } });
        expect(kept.origin).toBe("人工接受 · 依据：两次");
        expect(kept.meta.approvedBy).toEqual({ by: "person" });
        expect(kept.meta.source).toBe("manual");
        const old = await runtime.memory.write({ ...project, text: "周报用表格", origin: "你说的", meta: { kind: "convention", source: "said" } });
        const fix = await runtime.memoryCandidates.propose({ ...project, text: "周报用要点列表", origin: "建议" }, { expectedVersion: 0, operationId: "propose-249" });
        const settled = await runtime.memoryCandidates.merge(fix, { ref: old.ref, expectedVersion: 1, change: { text: "周报用要点列表" } }, { by: "person" }, { expectedVersion: 1, operationId: "settle" });
        expect(settled.ref.id).toBe(old.ref.id);
        expect(settled.meta.approvedBy).toEqual({ by: "person" });
        // The settled candidate is consumed; its target carries the change.
        expect(await runtime.memoryCandidates.get(fix.ref)).toBeUndefined();
        expect((await runtime.memory.list(project)).length).toBe(2);
        const other = await runtime.memoryCandidates.propose({ ...project, text: "别处的", origin: "o" }, { expectedVersion: 0, operationId: "propose-255" });
        const elsewhere = await runtime.memory.write({ scope: "project", owner: "q", text: "别的项目", origin: "o" });
        expect((await failure(() => runtime.memoryCandidates.merge(other, { ref: elsewhere.ref, expectedVersion: 1, change: { text: "周报用要点列表" } }, { by: "person" }, { expectedVersion: 1, operationId: "settle" }))).code).toBe("MEMORY_NOT_ACCEPTED");
      } finally {
        await runtime.shutdown();
      }
    });
  });
});
