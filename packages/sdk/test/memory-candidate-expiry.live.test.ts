import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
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

async function ready(options: { dir?: string; now?: number; authorize?: (requests: readonly MemoryAuthorizationRequest[]) => Promise<boolean | void> } = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "prologue-candidate-expiry-"));
  if (!dirs.includes(dir)) dirs.push(dir);
  const host = createNodeHost({ storageRoot: join(dir, "store") });
  const readClock = host.readClock.bind(host), time = { now: options.now ?? 1000 };
  host.readClock = async () => ({ ...await readClock(), wallTimeMs: time.now });
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: {
    ...fixture.memoryAuthority,
    authorize: async (requests) => await options.authorize?.(requests) !== false && fixture.memoryAuthority.authorize(requests),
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
async function promotionCore(setup: Awaited<ReturnType<typeof ready>>, onAuthorize?: (requests: readonly MemoryAuthorizationRequest[]) => Promise<void>) {
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "promote", "read", "manage-read", "delete"]);
  const policy = { ...fixture.config.memory, matrix: { default: {
    ...fixture.config.memory.matrix!.default, write: { approval: "person-or-policy" as const },
  } } };
  const prepared = join(setup.dir, "undo-prepared.json"), applied = join(setup.dir, "undo-applied.json");
  const runtime = await createRuntime({ app: APP, host: setup.host, config: { memory: policy }, memoryAuthority: {
    ...fixture.memoryAuthority, authorize: async (requests) => { await onAuthorize?.(requests); return fixture.memoryAuthority.authorize(requests); },
  }, memorySources: { resolve: async () => [promotionSource], check: async () => true }, memoryPromotion: {
    policy: "reviewed-rule", version: 1, decide: () => "promote", undo: {
      prepare: async ({ signal: _signal, ...request }) => { writeFileSync(prepared, JSON.stringify(request)); },
      record: async ({ signal: _signal, entry, ...identity }) => {
        expect(JSON.parse(readFileSync(prepared, "utf8")).operationId).toBe(identity.operationId);
        const receipt = { ...identity, entry: { ref: entry.ref, version: entry.version }, changeId: "change-expiry" };
        writeFileSync(applied, JSON.stringify({ receipt, entry })); return receipt;
      },
    },
  } });
  runtimes.push(runtime); return { memory: runtime.memory, candidates: runtime.memoryCandidates };
}

describe("候选自身期限与正式提交对账", () => {
  it.each(["accept", "settleInto"] as const)("%s 无当前权限时不以到期错误暴露候选状态", async (mode) => {
    let allowed = true;
    const setup = await ready({ authorize: async () => allowed });
    const { decide } = await scenario(mode, setup);
    allowed = false; setup.time.now = 2000;
    const commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
    setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
  });

  it("候选同操作可补账不赋予普通 formal write 过期重放权限", async () => {
    const setup = await ready(), { candidate, decide } = await scenario("accept", setup, true);
    const accepted = await decide();
    setup.time.now = 2000;
    const commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
    setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(setup.runtime.memory.write({ ...OWNER, idempotencyKey: `candidate.${candidate.ref.id}`,
      text: accepted.text, origin: accepted.origin, tags: accepted.tags, meta: accepted.meta }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await decide()).toMatchObject({ ref: accepted.ref, version: accepted.version });
    expect(writes).toBe(0);
  });

  it.each(["accept", "settleInto"] as const)("%s 不能用长期 meta 复活已到期候选，首次决定零写", async (mode) => {
    const setup = await ready(), { candidate, target, decide } = await scenario(mode, setup);
    setup.time.now = 2000;
    const commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
    setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
    expect(writes).toBe(0);
    expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "pending", version: 1, meta: { expiresAtMs: 2000 } });
    expect((await setup.runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Old value", 1]]);
    await setup.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard-expired" });
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
  });

  it.each(["accept", "settleInto"] as const)("%s 等待候选许可期间到期，零候选占用和正式写", async (mode) => {
    let expire: (() => void) | undefined;
    const setup = await ready({ authorize: async (requests) => {
      if (requests.some((one) => one.action === "accept" && one.target.ref.kind === "memory-candidate")) expire?.();
    } });
    const { candidate, target, decide } = await scenario(mode, setup);
    expire = () => { setup.time.now = 2000; };
    const commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
    setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
    expect(writes).toBe(0);
    expect((await setup.runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Old value", 1]]);
    await setup.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard-after-wait" });
  });

  it.each([
    { mode: "accept", stop: "expiry" }, { mode: "settleInto", stop: "expiry" },
    { mode: "accept", stop: "cancel" }, { mode: "settleInto", stop: "cancel" },
  ] as const)("$mode 正式 Registry 准备期间 $stop，新正式提交为零且重试不能补写", async ({ mode, stop }) => {
    const setup = await ready(), { target, decide } = await scenario(mode, setup);
    const controller = new AbortController();
    let reserved = false, formalChecks = 0, readsAfterPreparation = 0, formalWrites = 0;
    // Once the reservation exists, the first formal authorization is preparation;
    // its following Host metadata read is the Registry's pre-commit preparation.
    const reopened = await ready({ dir: setup.dir, authorize: async (requests) => {
      if (reserved && requests.some((one) => one.action === "accept" && one.target.ref.kind === "memory")) formalChecks += 1;
    } });
    await reopened.runtime.memory.hydrate([OWNER]); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const realGet = reopened.host.storage.get.bind(reopened.host.storage), realCommit = reopened.host.storage.commit.bind(reopened.host.storage);
    reopened.host.storage.get = async (request) => {
      const result = await realGet(request);
      if (reserved && formalChecks > 0 && request.kind.endsWith("~memories")) {
        readsAfterPreparation += 1;
        if (stop === "expiry") reopened.time.now = 2000; else controller.abort();
      }
      return result;
    };
    reopened.host.storage.commit = async (request) => {
      const receipt = await realCommit(request);
      if (request.kind.endsWith("~memory-candidates")) reserved = true;
      if (request.kind.endsWith("~memories")) formalWrites += 1;
      return receipt;
    };
    const code = stop === "expiry" ? "MEMORY_CANDIDATE_EXPIRED" : "CANCELLED";
    await expect(decide(reopened.runtime, controller.signal)).rejects.toMatchObject({ code });
    expect(reserved).toBe(true); expect(readsAfterPreparation).toBeGreaterThan(0); expect(formalWrites).toBe(0);
    await expect(decide(reopened.runtime, controller.signal)).rejects.toMatchObject({ code });
    expect(formalWrites).toBe(0);
    expect((await reopened.runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Old value", 1]]);
  });

  it.each(["accept", "settleInto"] as const)("%s 候选占用的 Registry 准备期间到期，不能留下占用", async (mode) => {
    let armed = false, authorized = false;
    const setup = await ready({ authorize: async (requests) => {
      if (armed && requests.some((one) => one.action === "accept" && one.target.ref.kind === "memory-candidate")) authorized = true;
    } });
    const { candidate, decide } = await scenario(mode, setup);
    const get = setup.host.storage.get.bind(setup.host.storage), commit = setup.host.storage.commit.bind(setup.host.storage); let writes = 0;
    setup.host.storage.get = async (request) => {
      const result = await get(request);
      if (authorized && request.kind.endsWith("~memory-candidates")) setup.time.now = 2000;
      return result;
    };
    setup.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    armed = true;
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
    expect(authorized).toBe(true); expect(writes).toBe(0);
    await setup.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard-after-prepare" });
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
  });

  it.each(["accept", "settleInto"] as const)("%s 正式写已生效后到期，回执和候选关联照实收尾", async (mode) => {
    const setup = await ready(), { candidate, decide } = await scenario(mode, setup, true);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let formalWrites = 0;
    setup.host.storage.commit = async (request) => {
      const result = await commit(request);
      if (request.kind.endsWith("~memories")) { formalWrites += 1; setup.time.now = 2000; }
      return result;
    };
    const result = await decide();
    expect(result).toMatchObject({ text: "New value", version: mode === "accept" ? 1 : 2, meta: { expiresAtMs: 2000 } });
    expect(formalWrites).toBe(1);
    expect(await setup.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "accepted", entry: result.ref });
  });

  it.each(["accept", "settleInto"] as const)("%s 正式提交后候选关联失败，到期重开仍只补交原关联（包括正式条目自身到期）", async (mode) => {
    const setup = await ready(), { candidate, decide } = await scenario(mode, setup, true);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let failed = false;
    setup.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "accepted" && !failed) {
        failed = true; throw new Error("association unavailable");
      }
      return commit(request);
    };
    await expect(decide()).rejects.toThrow("association unavailable");
    const original = (await setup.runtime.memory.list(OWNER))[0]!;
    expect(original).toMatchObject({ text: "New value", version: mode === "accept" ? 1 : 2 });
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    const reopened = await ready({ dir: setup.dir, now: 2000 });
    await reopened.runtime.memory.hydrate([OWNER]); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const realCommit = reopened.host.storage.commit.bind(reopened.host.storage); let formalWrites = 0;
    reopened.host.storage.commit = async (request) => { if (request.kind.endsWith("~memories")) formalWrites += 1; return realCommit(request); };
    expect(await decide(reopened.runtime)).toMatchObject({ ref: original.ref, version: original.version, meta: { expiresAtMs: 2000 } });
    expect(await decide(reopened.runtime)).toMatchObject({ ref: original.ref, version: original.version });
    expect(formalWrites).toBe(0);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "accepted", version: 2, entry: original.ref });
    expect((await reopened.runtime.memory.list(OWNER)).map((entry) => entry.version)).toEqual([original.version]);
    expect(await reopened.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory.list(OWNER)).toEqual([]);
  });

  it.each(["accept", "settleInto"] as const)("%s 到期后的已提交对账仍服从当前 grant，撤权时不补写关联", async (mode) => {
    let allowed = true;
    const setup = await ready({ authorize: async (requests) => allowed || requests.every((one) => one.action !== "accept") });
    const { candidate, decide } = await scenario(mode, setup, true);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let fail = true, writes = 0;
    setup.host.storage.commit = async (request) => {
      if (fail && request.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "accepted") {
        fail = false; throw new Error("association unavailable");
      }
      writes += 1; return commit(request);
    };
    await expect(decide()).rejects.toThrow("association unavailable");
    allowed = false; setup.time.now = 2000; writes = 0;
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    allowed = true;
    expect(await decide()).toMatchObject({ version: mode === "accept" ? 1 : 2 });
    expect(writes).toBe(1); // Only the candidate association is completed.
  });

  it.each([false, true])("创建回执未知（实际提交=%s）保持原决定；到期重试只读确认，不重发", async (committed) => {
    const setup = await ready(), { candidate, decide } = await scenario("accept", setup, true);
    const commit = setup.host.storage.commit.bind(setup.host.storage); let attempts = 0;
    setup.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) {
        attempts += 1;
        if (committed) await commit(request);
        throw new Error("receipt unknown");
      }
      return commit(request);
    };
    await expect(decide()).rejects.toThrow("receipt unknown");
    expect(attempts).toBe(1);
    setup.time.now = 2000;
    await expect(setup.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "different" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    if (committed) expect(await decide()).toMatchObject({ text: "New value", version: 1 });
    else await expect(decide()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(attempts).toBe(1);
    expect((await setup.runtime.memoryCandidates.get(candidate.ref))?.state).toBe(committed ? "accepted" : "pending");
    expect(await setup.runtime.memory.list(OWNER)).toHaveLength(committed ? 1 : 0);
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

  it.each(["expired", "authority", "preparation"] as const)("promote 核心接缝：%s 到期不能通过替换 meta 新写正式条目", async (phase) => {
    const setup = await ready(); let armed = false, reserved = false, formalAuthorized = false, formalWrites = 0;
    const core = await promotionCore(setup, async (requests) => {
      if (armed && requests.some((one) => one.action === "promote" && one.target.ref.kind === "memory-candidate") && phase === "authority") setup.time.now = 2000;
      if (reserved && requests.some((one) => one.action === "promote" && one.target.ref.kind === "memory")) formalAuthorized = true;
    });
    const candidate = await core.candidates.propose({ ...OWNER, text: "Policy candidate", origin: "conversation", sources: [{ eventId: promotionSource.eventId, version: "1" }], meta: { expiresAtMs: 2000, basis: "explicit" } }, { expectedVersion: 0, operationId: "propose-287" });
    const { expiresAtMs: _expiry, ...meta } = candidate.meta;
    const get = setup.host.storage.get.bind(setup.host.storage), commit = setup.host.storage.commit.bind(setup.host.storage);
    setup.host.storage.get = async (request) => {
      const result = await get(request);
      if (phase === "preparation" && reserved && formalAuthorized && request.kind.endsWith("~memories")) setup.time.now = 2000;
      return result;
    };
    setup.host.storage.commit = async (request) => {
      const result = await commit(request);
      if (request.kind.endsWith("~memory-candidates")) reserved = true;
      if (request.kind.endsWith("~memories")) formalWrites += 1;
      return result;
    };
    armed = true; if (phase === "expired") setup.time.now = 2000;
    await expect(core.candidates.promote(candidate.ref, { policy: "reviewed-rule", version: 1 }, { expectedVersion: 1, operationId: "promote" }, { meta }))
      .rejects.toMatchObject({ code: "MEMORY_CANDIDATE_EXPIRED" });
    expect(formalWrites).toBe(0); expect(reserved).toBe(phase === "preparation");
    expect(await core.memory.list(OWNER)).toEqual([]);
  });

  it("promote 核心接缝：已提交原期限记忆到期后只补交关联", async () => {
    const setup = await ready(), core = await promotionCore(setup);
    const candidate = await core.candidates.propose({ ...OWNER, text: "Policy candidate", origin: "conversation", sources: [{ eventId: promotionSource.eventId, version: "1" }], meta: { expiresAtMs: 2000, basis: "explicit" } }, { expectedVersion: 0, operationId: "propose-310" });
    const commit = setup.host.storage.commit.bind(setup.host.storage); let fail = true, formalWrites = 0;
    setup.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "promoted" && fail) {
        fail = false; throw new Error("association unavailable");
      }
      if (request.kind.endsWith("~memories")) formalWrites += 1;
      return commit(request);
    };
    const decide = () => core.candidates.promote(candidate.ref, { policy: "reviewed-rule", version: 1 }, { expectedVersion: 1, operationId: "promote" });
    await expect(decide()).rejects.toMatchObject({ code: "MEMORY_PROMOTION_RECORD_PENDING" });
    const entry = (await core.memory.list(OWNER))[0]!;
    setup.time.now = 2000;
    expect(await decide()).toMatchObject({ ref: entry.ref, version: 1 });
    expect(formalWrites).toBe(1);
    expect(await core.candidates.get(candidate.ref)).toMatchObject({ state: "promoted", version: 2, entry: entry.ref });
  });
});
