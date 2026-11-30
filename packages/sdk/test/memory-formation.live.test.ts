import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryExtractor, type MemoryFormationInput, type MemoryFormationSlot, type MemorySourcePort, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
  limits?: { timeoutMs?: number; maxDrafts?: number }; allowed?: () => boolean; vary?: boolean } = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), "prologue-formation-"));
  if (!directories.includes(dir)) directories.push(dir);
  const host = createNodeHost({ storageRoot: dir });
  const fixture = memoryFixture(APP.appId, [PROJECT, PERSON], ["write", "approve", "read"]);
  let current = true, resolves = 0, checks = 0, calls = 0, commits = 0;
  const sources: MemorySourcePort = {
    async resolve(request) { resolves += 1;
      if (options.vary && request.target.owner === PERSON.owner) return [{ ...original, text: original.text + " (person view)" }];
      return current && request.refs.every((ref) => ref.eventId === SOURCE.eventId && ref.version === SOURCE.version) ? [original] : []; },
    async check() { checks += 1; return current; },
  };
  const implementation = options.extractor === "none" ? undefined : options.extractor ?? { async extract() { return { drafts: [draft()], usage: { inputTokens: 40, outputTokens: 12 } }; } };
  const policy = fixture.config.memory;
  const config = { memory: { ...policy, ...(options.limits === undefined ? {} : { formation: options.limits }),
    taxonomy: { ...policy.taxonomy, kinds: { ...policy.taxonomy.kinds, values: [...policy.taxonomy.kinds.values, { id: "preference", label: "Preference" }] } },
    matrix: { default: { ...policy.matrix.default!, formation: options.formation ?? (implementation === undefined ? [] : ["run-end"] as const) } } } };
  const runtime = await createRuntime({ app: APP, host, config,
    memoryAuthority: { ...fixture.memoryAuthority, async authorize(request) { return { allowed: (options.allowed?.() ?? true) && (await fixture.memoryAuthority.authorize(request)).allowed }; } },
    ...(options.sources === "none" ? {} : { memorySources: sources }),
    ...(implementation === undefined ? {} : { slots: { "memory-extractor": { implementation: "scripted", version: "1", ...(options.disabled === true ? { disabled: true } : {}), impl: {
      async extract(input) { calls += 1; return implementation.extract(input); },
    } } } }),
  });
  runtimes.push(runtime);
  const commit = host.storage.commit.bind(host.storage);
  host.storage.commit = async (request) => { if (request.kind.endsWith("~memory-candidates")) commits += 1; return commit(request); };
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
      if (request.kind.endsWith("~memory-candidates") && ++writes === 1) throw new Error("lost receipt");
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
    first.host.storage.commit = async (request) => { if (request.kind.endsWith("~memory-candidates") && ++seen === 2) throw new Error("injected storage failure"); return realCommit(request); };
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
      if (request.kind.endsWith("~memory-candidates") && ++written === 1) controller.abort();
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
    await setup.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: candidate.version, operationId: "forget.1" });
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
