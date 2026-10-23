import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryPromotionLatch, type MemoryPromotionPreparation, type MemoryPromotionApplied,
  type MemoryPromotionReceipt, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "policy.promotion", appVersion: "1.0.0" }, OWNER = { scope: "project" as const, owner: "repo" };
const POLICY = { policy: "person-preference", version: 1 }, OP = { operationId: "apply-1", expectedVersion: 1 };
const SOURCE = { eventId: "person.input-1", version: "1", speaker: { kind: "person" as const, id: "alice" },
  derivation: "original" as const, occurredAtMs: 500, text: "For this project I want pnpm. This is my own preference." };
const dirs: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
type Journal = { prepare: MemoryPromotionPreparation; applied?: MemoryPromotionApplied; receipt?: MemoryPromotionReceipt };

async function ready(input: { dir?: string; policyVersion?: number;
  decide?: MemoryPromotionLatch["decide"];
  prepare?: (request: MemoryPromotionPreparation) => Promise<void>;
  record?: (request: MemoryPromotionApplied) => Promise<void>;
  badReceipt?: boolean;
} = {}) {
  const dir = input.dir ?? mkdtempSync(join(tmpdir(), "prologue-policy-promotion-"));
  if (!dirs.includes(dir)) dirs.push(dir);
  const state = { grant: true, source: true, time: 1000, decide: 0, prepare: 0, record: 0, writes: 0 };
  const journalFile = join(dir, "app-existing-history.json");
  const read = (): Record<string, Journal> => { try { return JSON.parse(readFileSync(journalFile, "utf8")) as Record<string, Journal>; } catch { return {}; } };
  const save = (value: Record<string, Journal>) => writeFileSync(journalFile, JSON.stringify(value));
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "promote", "read", "manage-read", "delete"]);
  const policy = { ...fixture.config.memory, preset: "assisted" as const, matrix: { default: { ...fixture.config.memory.matrix!.default,
    write: { approval: "person-or-policy" as const } } } };
  const promotion: MemoryPromotionLatch = { ...POLICY, version: input.policyVersion ?? 1,
    decide(request) { state.decide += 1; return input.decide?.(request) ?? "promote"; },
    undo: {
      prepare(request) {
        state.prepare += 1;
        return Promise.resolve(input.prepare?.(request)).then(() => {
          const all = read(), key = request.operationId;
          if (all[key] === undefined) { const { signal: _signal, ...prepared } = request; all[key] = { prepare: prepared }; save(all); }
        });
      },
      async record(request) {
        state.record += 1; await input.record?.(request);
        const all = read(), prior = all[request.operationId];
        if (prior === undefined) throw new Error("undo was not durably prepared");
        expect(request.entry.ref).toEqual(prior.prepare.after.ref);
        expect(request.entry.version).toBe(prior.prepare.after.version);
        const { signal: _signal, entry, ...identity } = request;
        const receipt = { ...identity, entry: { ref: entry.ref, version: entry.version }, changeId: `change-${request.operationId}` };
        all[request.operationId] = { ...prior, applied: { ...identity, entry }, receipt }; save(all);
        return input.badReceipt ? { ...receipt, entry: { ...receipt.entry, version: entry.version + 1 } } : receipt;
      },
    },
  };
  const host = createNodeHost({ storageRoot: join(dir, "sdk") }), clock = host.readClock.bind(host);
  host.readClock = async () => ({ ...await clock(), wallTimeMs: state.time });
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryPromotion: promotion,
    memoryAuthority: { ...fixture.memoryAuthority, authorize: async (requests) => state.grant && fixture.memoryAuthority.authorize(requests) },
    memorySources: {
      resolve: async () => state.source ? [SOURCE] : [],
      check: async (request) => state.source && request.identities.every((one) => one.eventId === SOURCE.eventId && one.version === SOURCE.version),
    } });
  runtimes.push(runtime);
  const commit = host.storage.commit.bind(host.storage);
  host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) state.writes += 1; return commit(request); };
  const propose = (withSource = true, expiry?: number, basis: "explicit" | "repeated" | "inferred" | null = "explicit") => runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "person preference",
    ...(withSource ? { sources: [{ eventId: SOURCE.eventId, version: SOURCE.version }] } : {}),
    meta: { ...(basis === null ? {} : { basis }), ...(expiry === undefined ? {} : { expiresAtMs: expiry }) } }, { operationId: "draft-1", expectedVersion: 0 });
  return { dir, state, runtime, host, propose, read, promotion };
}

describe("版本化 App 晋升与真实磁盘历史", () => {
  it("创建走一次策略/准备/记录；重启同操作只补当前事实，公开 CAS 可以撤销", async () => {
    const a = await ready(), candidate = await a.propose();
    const entry = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP);
    expect(a.state).toMatchObject({ decide: 1, prepare: 1, record: 1, writes: 1 });
    expect(a.read()[OP.operationId]!.receipt).toMatchObject({ candidate: { ref: candidate.ref, version: 1 }, entry: { ref: entry.ref, version: 1 } });
    const b = await ready({ dir: a.dir, policyVersion: 2 }); b.state.source = false;
    await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toEqual(entry);
    expect(b.state).toMatchObject({ decide: 0, prepare: 0, record: 1, writes: 0 });
    await b.runtime.memory.remove(entry.ref, { operationId: "undo-1", expectedVersion: entry.version });
    const reopened = await ready({ dir: a.dir }); await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(entry.ref)).toBeUndefined();
  });
  it("替换持久保存 exact before，撤销保护后继人工编辑", async () => {
    const a = await ready(), old = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" }), candidate = await a.propose();
    const target = { ref: old.ref, expectedVersion: 1, change: { text: candidate.text, meta: candidate.meta } };
    const entry = await a.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "policy", ...POLICY }, OP);
    const prepared = a.read()[OP.operationId]!.prepare;
    expect(prepared.before).toEqual(old); expect(prepared.after).toEqual(entry);
    await a.runtime.memory.update(entry.ref, { text: "Use yarn" }, { operationId: "human", expectedVersion: 2 });
    await expect(a.runtime.memory.update(entry.ref, { text: old.text, origin: old.origin, meta: old.meta }, { operationId: "undo", expectedVersion: 2 }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const b = await ready({ dir: a.dir }); await b.runtime.memory.hydrate([OWNER]);
    expect(await b.runtime.memory.get(entry.ref)).toMatchObject({ text: "Use yarn", version: 3 });
  });
  it("替换后从 App 持久 before 用公开 CAS 撤销，重开保留原正文/分类", async () => {
    const a = await ready(), old = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" }), candidate = await a.propose();
    const applied = await a.runtime.memoryCandidates.settleInto(candidate.ref, { ref: old.ref, expectedVersion: 1,
      change: { text: candidate.text, meta: candidate.meta } }, { by: "policy", ...POLICY }, OP);
    const b = await ready({ dir: a.dir }); await b.runtime.memory.hydrate([OWNER]);
    const before = b.read()[OP.operationId]!.prepare.before!;
    await b.runtime.memory.update(applied.ref, { text: before.text, origin: before.origin, meta: before.meta },
      { operationId: "undo-replace", expectedVersion: applied.version });
    const c = await ready({ dir: a.dir }); await c.runtime.memory.hydrate([OWNER]);
    expect(await c.runtime.memory.get(applied.ref)).toMatchObject({ text: old.text, meta: old.meta, version: 3 });
  });
  it("record 中后继人工修改不以旧结果收尾或覆盖", async () => {
    let edit!: (entry: MemoryPromotionApplied["entry"]) => Promise<void>;
    const a = await ready({ record: async ({ entry }) => edit(entry) }), candidate = await a.propose();
    edit = async (entry) => { await a.runtime.memory.update(entry.ref, { text: "Use yarn" }, { operationId: "later-person", expectedVersion: entry.version }); };
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_RECORD_PENDING" });
    expect((await a.runtime.memory.list(OWNER))[0]).toMatchObject({ text: "Use yarn", version: 2 });
    const b = await ready({ dir: a.dir }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(b.state.record).toBe(0);
  });
  it("hold 不占用候选；来源身份和完整上下文只来自可信 Port", async () => {
    const a = await ready({ decide: async (request) => { expect(request.sources).toEqual([SOURCE]); expect(request.proposed.sources![0]!.speaker.kind).toBe("person"); return "hold" as const; } });
    const candidate = await a.propose();
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
    expect(a.state).toMatchObject({ prepare: 0, record: 0, writes: 0 });
    await a.runtime.memoryCandidates.discard(candidate.ref, { operationId: "discard", expectedVersion: 1 });
    expect((await a.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
  });
  it.each(["source", "policy", "permission"] as const)("%s 不满足时不调用 App 准备、不 reserve", async (reason) => {
    const a = await ready(), candidate = await a.propose(reason !== "source");
    if (reason === "permission") a.state.grant = false;
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, { ...POLICY, version: reason === "policy" ? 2 : 1 }, OP))
      .rejects.toMatchObject({ code: reason === "permission" ? "MEMORY_SCOPE_DENIED" : "MEMORY_NOT_ACCEPTED" });
    expect(a.state.prepare).toBe(0); expect(a.state.writes).toBe(0); a.state.grant = true;
    await a.runtime.memoryCandidates.discard(candidate.ref, { operationId: "discard", expectedVersion: 1 });
  });
  it.each(["source", "permission", "expiry", "cancel"] as const)("准备中 %s 变化不继续正式提交", async (reason) => {
    const entered = deferred(), release = deferred(), control = new AbortController();
    const a = await ready({ prepare: async () => { entered.resolve(); await release.promise; } }), candidate = await a.propose(true, 2000);
    const { expiresAtMs: _expiry, ...meta } = candidate.meta;
    const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, { ...OP, signal: control.signal }, { meta });
    const observed = pending.catch((error: unknown) => error); await entered.promise;
    if (reason === "source") a.state.source = false;
    if (reason === "permission") a.state.grant = false;
    if (reason === "expiry") a.state.time = 2000;
    if (reason === "cancel") control.abort();
    release.resolve(); expect(await observed).toMatchObject({ code: { source: "MEMORY_NOT_ACCEPTED", permission: "MEMORY_SCOPE_DENIED", expiry: "MEMORY_CANDIDATE_EXPIRED", cancel: "CANCELLED" }[reason] });
    expect(a.state.writes).toBe(0);
  });
  it.each([null, "inferred"] as const)("basis %s 不可新晋升，显式 replacement 由真实策略核准后可提交", async (basis) => {
    const a = await ready(), candidate = await a.propose(true, undefined, basis);
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(a.state).toMatchObject({ decide: 0, prepare: 0, writes: 0 });
    const old = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
    const entry = await a.runtime.memoryCandidates.settleInto(candidate.ref, { ref: old.ref, expectedVersion: 1,
      change: { text: candidate.text, meta: { ...candidate.meta, basis: "explicit" } } }, { by: "policy", ...POLICY }, OP);
    expect(entry.meta.basis).toBe("explicit"); expect(a.state.decide).toBe(1);
  });
  it("decide 等待内撤权不向 App 写撤销准备", async () => {
    const entered = deferred(), release = deferred();
    const a = await ready({ decide: async () => { entered.resolve(); await release.promise; return "promote" as const; } }), candidate = await a.propose();
    const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP).catch((error: unknown) => error);
    await entered.promise; a.state.grant = false; release.resolve();
    expect(await pending).toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(a.state).toMatchObject({ prepare: 0, record: 0, writes: 0 });
  });
  it("prepare 故障不提交正式记录；同操作可恢复", async () => {
    const a = await ready({ prepare: async () => { throw new Error("journal unavailable"); } }), candidate = await a.propose();
    await expect(a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(a.state.writes).toBe(0);
    const b = await ready({ dir: a.dir }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ text: "Use pnpm", version: 1 });
  });
  it.each([
    ["decide", "sync", false], ["decide", "async", false], ["prepare", "sync", false], ["prepare", "async", false],
    ["decide", "sync", true], ["decide", "async", true], ["prepare", "sync", true], ["prepare", "async", true],
  ] as const)("%s 的 %s 故障（signal=%s）不泄露回调错误且零正式提交", async (stage, timing, withSignal) => {
    const privateValue = "private-callback-marker:/private/customer/home; unpublished preference";
    const callbackError = Object.assign(new Error(privateValue, { cause: privateValue }), {
      name: "PrologueError", code: "CANCELLED", safeMessage: privateValue, stack: privateValue,
    });
    const fail = () => { if (timing === "sync") throw callbackError; return Promise.reject(callbackError); };
    const a = await ready({ [stage]: fail }), candidate = await a.propose();
    const result = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY,
      { ...OP, ...(withSignal ? { signal: new AbortController().signal } : {}) }).catch((error: unknown) => error);
    expect(result).toMatchObject({ name: "PrologueError", code: "MEMORY_NOT_ACCEPTED" });
    expect(JSON.stringify(result, Object.getOwnPropertyNames(result))).not.toContain(privateValue);
    expect(result).not.toHaveProperty("cause");
    expect(a.state).toMatchObject({ writes: 0, record: 0 });
    const b = await ready({ dir: a.dir });
    await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memory.list(OWNER)).toEqual([]);
    expect((await b.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
  });
  it.each(["throw", "receipt", "cancel"] as const)("正式提交后 %s 明确待补，重启与来源撤回不重新批准", async (fault) => {
    const control = new AbortController();
    const a = await ready({ badReceipt: fault === "receipt", record: async () => {
      if (fault === "throw") throw new Error("private-path-not-public");
      if (fault === "cancel") control.abort();
    } }), candidate = await a.propose();
    const error = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY, { ...OP, signal: control.signal }).catch((error: unknown) => error);
    expect(error).toMatchObject({ code: "MEMORY_PROMOTION_RECORD_PENDING", operationId: OP.operationId, committed: { version: 1 } });
    expect(JSON.stringify(error)).not.toMatch(/Use pnpm|private-path/);
    expect(a.state.writes).toBe(1); expect((await a.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    const b = await ready({ dir: a.dir, policyVersion: 2 }); b.state.source = false;
    await b.runtime.memoryCandidates.hydrate([OWNER]);
    const restored = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP);
    expect(restored.version).toBe(1); expect(b.state).toMatchObject({ decide: 0, prepare: 0, record: 1, writes: 0 });
    expect((await b.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("promoted");
  });
  it("来源在正式提交回执前撤回只允许原已提交关联恢复", async () => {
    const a = await ready(), candidate = await a.propose(), commit = a.host.storage.commit.bind(a.host.storage);
    a.host.storage.commit = async (request) => { const receipt = await commit(request); if (request.kind.endsWith("~memories")) a.state.source = false; return receipt; };
    const entry = await a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP);
    expect(entry.version).toBe(1); expect(a.state.writes).toBe(1);
  });
  it("decide 支持取消，迟到 promote 不产生占用或准备", async () => {
    const entered = deferred(), release = deferred(), control = new AbortController();
    const a = await ready({ decide: async () => { entered.resolve(); await release.promise; return "promote" as const; } }), candidate = await a.propose();
    const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, { ...OP, signal: control.signal });
    const observed = pending.catch((error: unknown) => error); await entered.promise; control.abort();
    expect(await observed).toMatchObject({ code: "CANCELLED" }); release.resolve();
    await a.runtime.memoryCandidates.discard(candidate.ref, { operationId: "discard", expectedVersion: 1 });
    expect(a.state).toMatchObject({ writes: 0, prepare: 0 });
  });
  it("同操作跨 Runtime 在途竞争只有一个正式版本，候选终态可重启补齐", async () => {
    const entered = deferred(), release = deferred();
    const a = await ready({ prepare: async () => { entered.resolve(); await release.promise; } }), candidate = await a.propose();
    const b = await ready({ dir: a.dir }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP).catch((error: unknown) => error);
    await entered.promise; const winner = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP); release.resolve(); await pending;
    const c = await ready({ dir: a.dir }); await c.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await c.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ ref: winner.ref, version: 1 });
    expect(await c.runtime.memory.list(OWNER)).toHaveLength(1);
    expect(c.read()[OP.operationId]!.receipt!.candidate.version).toBe(1);
  });
});
