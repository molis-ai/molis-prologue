import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryPromoted, type MemoryPromotionPolicy, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryPromotion: promotion,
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
    await b.runtime.memory.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toEqual(entry);
    expect(b.state).toMatchObject({ decide: 0, writes: 0 });
    expect(await b.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    expect(await b.runtime.memory.get(candidate.ref)).toMatchObject({ status: "active", version: 2 });
  });
  it("固定替换由策略批准后改写原目标；后继人工编辑沿公开 CAS 保护", async () => {
    const a = await ready(), old = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" }), candidate = await a.propose();
    const entry = await a.runtime.memoryCandidates.settleInto(candidate.ref, { ref: old.ref, expectedVersion: 1,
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
    const b = await ready({ dir: a.dir }); await b.runtime.memory.hydrate([OWNER]);
    const pending = a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP).catch((error: unknown) => error);
    await entered.promise; const winner = await b.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP); release.resolve(); await pending;
    const c = await ready({ dir: a.dir }); await c.runtime.memory.hydrate([OWNER]);
    expect(await c.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)).toMatchObject({ ref: winner.ref, version: 2 });
    expect(await c.runtime.memory.list(OWNER)).toHaveLength(1);
  });
});
