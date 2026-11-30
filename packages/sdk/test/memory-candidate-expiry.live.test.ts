import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthorizationRequest, type MemoryMeta, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: {
    ...fixture.memoryAuthority,
    authorize: async (request) => ({ allowed: await options.authorize?.(request) !== false && (await fixture.memoryAuthority.authorize(request)).allowed }),
  } });
  runtimes.push(runtime);
  return { dir, host, runtime, time };
}

// MEM-21/29/34: Only the Host clock is controlled. The public Runtime uses real Node storage,
// encrypted records, Registry preparation, current grants and conditional writes.
async function scenario(mode: "accept" | "settleInto", setup: Awaited<ReturnType<typeof ready>>, keepExpiry = false) {
  const { runtime } = setup;
  const target = mode === "settleInto" ? await runtime.memory.write({ ...OWNER, text: "Old value", origin: "person" }) : undefined;
  const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "New value", origin: "conversation", meta: { expiresAtMs: 2000 } }, { expectedVersion: 0, operationId: "propose-42" });
  const { expiresAtMs: _expiry, ...lasting } = candidate.meta;
  const meta: MemoryMeta = keepExpiry ? candidate.meta : lasting;
  const options = { expectedVersion: 1, operationId: `decide-${mode}` };
  const decide = (on = runtime, signal?: AbortSignal) => mode === "accept"
    ? on.memoryCandidates.accept(candidate.ref, { ...options, ...(signal === undefined ? {} : { signal }) }, { meta })
    : on.memoryCandidates.settleInto(candidate.ref, { ref: target!.ref, expectedVersion: 1, change: { text: candidate.text, meta } },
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
  const runtime = await createRuntime({ app: APP, host: setup.host, config: { memory: policy }, memoryAuthority: {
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

  it.each(["accept", "settleInto"] as const)("%s 无当前权限时不以到期错误暴露候选状态", async (mode) => {
    let allowed = true;
    const setup = await ready({ authorize: async () => allowed });
    const { decide } = await scenario(mode, setup);
    allowed = false; setup.time.now = 2000;
    const count = writesOf(setup);
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(count.writes).toBe(0);
  });

  it.each(["accept", "settleInto"] as const)("%s 不能用长期 meta 复活已到期候选，零写且仍可删除", async (mode) => {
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
    { mode: "accept", stop: "expiry" }, { mode: "settleInto", stop: "expiry" },
    { mode: "accept", stop: "cancel" }, { mode: "settleInto", stop: "cancel" },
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

  it.each(["accept", "settleInto"] as const)("%s 已提交后到期：同操作重放返回原结果，不再写", async (mode) => {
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

  it.each(["accept", "settleInto"] as const)("%s 已提交的重放仍服从当前许可：撤权时拒绝", async (mode) => {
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
