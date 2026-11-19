import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryExtractionDraft, type MemoryFormationSlot, type MemoryPromotionLatch, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
  prepare?: () => Promise<void>; record?: () => Promise<void>; extract?: () => Promise<void> } = {}) {
  const dir = input.dir ?? mkdtempSync(join(tmpdir(), "prologue-formation-intent-")); if (!directories.includes(dir)) directories.push(dir);
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "promote", "read", "manage-read", "delete"]);
  const state = { grant: true, source: true, formFact: true, read: true, writes: 0, decisions: 0, calls: 0 };
  const promotion: MemoryPromotionLatch = { ...POLICY, decide: () => { state.decisions += 1; return input.hold ? "hold" : "promote"; }, undo: {
    async prepare() { await input.prepare?.(); }, async record({ signal: _signal, entry, ...identity }) { await input.record?.(); return { ...identity, entry: { ref: entry.ref, version: entry.version }, changeId: "change-1" }; },
  } };
  const policy = fixture.config.memory;
  const host = createNodeHost({ storageRoot: dir });
  const runtime = await createRuntime({ app: APP, host, config: { memory: { ...policy, preset: "assisted", keyDomains: ["toolchain"],
    taxonomy: { ...policy.taxonomy, kinds: { ...policy.taxonomy.kinds, values: [...policy.taxonomy.kinds.values, { id: "decision", label: "Decision" }, { id: "fact", label: "Fact" }] } },
    matrix: { default: { ...policy.matrix.default!, formation: ["run-end"], write: { approval: "person-or-policy", keyDomains: ["toolchain"], modes: ["append", "reject", "replace"] } } } } },
    memoryAuthority: { ...fixture.memoryAuthority, authorize: async (requests) => state.grant && requests.every((request) =>
      (state.read || !["read", "manage-read"].includes(request.action))
      && (state.formFact || request.action !== "propose" || (request.target.kind !== "fact" && request.before?.kind !== "fact")))
      && fixture.memoryAuthority.authorize(requests) }, memoryPromotion: promotion,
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
    const entry = await b.runtime.memoryCandidates.settleInto(candidate!.ref, { ...replacement, change: { text: candidate!.text, meta: candidate!.meta } }, { by: "person" }, OP);
    expect(entry).toMatchObject({ ref: before.ref, version: 2, text: "Use pnpm", meta: { kind: "convention" } });
    expect(entry.meta.basis).toBeUndefined(); expect(entry).not.toHaveProperty("suggestedBasis");
    expect(await b.runtime.memory.list(OWNER)).toHaveLength(1);
  });
  it("提炼等待中只关闭原 fact 形成时，convention 替换候选不得落盘", async () => {
    const entered = deferred(), release = deferred();
    const a = await ready({ extract: async () => { entered.resolve(); await release.promise; } });
    const original = await a.runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person", meta: { kind: "fact" } });
    const forming = a.form({ ...SLOT, replacement: { ref: original.ref, expectedVersion: original.version } });
    await entered.promise;
    a.state.formFact = false;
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
    a.state.formFact = false;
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
    const requests = a.authorizations.filter((request) => request.action === "propose");
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((request) => request.before?.kind === "fact"
      && request.before.key?.key === key.key && request.target.key?.key === key.key)).toBe(true);
    a.state.read = true;
    const reopened = await ready({ dir: a.dir }), [candidate] = await reopened.runtime.memoryCandidates.list(OWNER);
    expect(candidate).not.toHaveProperty("key");
    const entry = await reopened.runtime.memoryCandidates.settleInto(candidate!.ref, {
      ref: original.ref, expectedVersion: original.version, change: { text: candidate!.text, meta: candidate!.meta },
    }, { by: "person" }, OP);
    expect(entry).toMatchObject({ ref: original.ref, version: 2, key, text: "Use pnpm", meta: { kind: "convention" } });
  });
  it.each(["different-task", "structural-task"])("草稿 %s 不能扩大 slot 条件，整批零候选", async (reason) => {
    const extra = reason === "different-task" ? { task: "anything" } : { task: "migration", goals: ["another-goal"] };
    const a = await ready({ draft: draft({ appliesWhen: extra }) });
    expect(await a.form({ ...SLOT, meta: { ...SLOT.meta, appliesWhen: { task: "migration" } } })).toMatchObject({ outcome: "failed", code: "MEMORY_NOT_ACCEPTED" });
    expect(await a.runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });
  it("相同 task 保留 slot 的其它结构条件，模型不替代可信条件", async () => {
    const a = await ready({ draft: draft({ appliesWhen: { task: "migration" } }) });
    const appliesWhen = { task: "migration", plugins: ["coding"], goals: ["goal-1"] };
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
      await expect(a.runtime.memoryCandidates.settleInto(candidate.ref, { ...target, change: { text: candidate.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
    await expect(a.runtime.memoryCandidates.settleInto(candidate.ref, { ...replacement, change: { text: candidate.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(a.state.writes).toBe(written); expect((await a.runtime.memory.get(before.ref))?.text).toBe("Use yarn");
    expect((await a.runtime.memoryCandidates.get(candidate.ref))?.version).toBe(1);
  });
  it.each(["create", "replace"] as const)("inferred 阻止新的 %s 策略晋升，即使 App 传 explicit；人工仍可接受", async (kind) => {
    const a = await ready(), before = await a.write(), replacement = { ref: before.ref, expectedVersion: 1 };
    const candidate = await a.propose({ suggestedBasis: "inferred", ...(kind === "replace" ? { replacement } : {}) });
    const written = a.state.writes;
    const attempt = kind === "create" ? a.runtime.memoryCandidates.promote(candidate.ref, POLICY, OP)
      : a.runtime.memoryCandidates.settleInto(candidate.ref, { ...replacement, change: { text: candidate.text, meta: { ...candidate.meta, basis: "explicit" } } }, { by: "policy", ...POLICY }, OP);
    await expect(attempt).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(a.state.writes).toBe(written); expect(a.state.decisions).toBe(0);
    const accepted = kind === "create" ? await a.runtime.memoryCandidates.accept(candidate.ref, OP)
      : await a.runtime.memoryCandidates.settleInto(candidate.ref, { ...replacement, change: { text: candidate.text } }, { by: "person" }, OP);
    expect(accepted.text).toBe(candidate.text);
  });
  it("explicit 提示不能绕独立策略 hold，也不能自动生成 meta.basis", async () => {
    const a = await ready({ hold: true, draft: draft({ suggestedBasis: "explicit" }) });
    expect(await a.form()).toMatchObject({ outcome: "completed" }); const [candidate] = await a.runtime.memoryCandidates.list(OWNER);
    await expect(a.runtime.memoryCandidates.promote(candidate!.ref, POLICY, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(a.runtime.memoryCandidates.promote(candidate!.ref, POLICY, OP, { meta: { ...candidate!.meta, basis: "explicit" } })).rejects.toMatchObject({ code: "MEMORY_PROMOTION_HELD" });
    expect(a.state.writes).toBe(0); expect(a.state.decisions).toBe(1);
  });
  it.each(["missing-target", "different-version", "missing-hint", "different-hint", "old-shape"])("持久坏行 %s 不得丢掉创建时的意图", async (corruption) => {
    const a = await ready(), before = await a.write(), candidate = await a.propose({ replacement: { ref: before.ref, expectedVersion: 1 }, suggestedBasis: "inferred" });
    const stored = (await a.runtime.store.list({ kind: "memory-candidates" })).records[0]!;
    const raw = JSON.parse(new TextDecoder().decode(await a.runtime.store.readSecure({ kind: "memory-candidates", id: stored.id })));
    if (corruption === "missing-target") delete raw.replacement;
    if (corruption === "different-version") raw.replacement.expectedVersion = 2;
    if (corruption === "missing-hint") delete raw.suggestedBasis;
    if (corruption === "different-hint") raw.suggestedBasis = "explicit";
    await a.runtime.store.commit({ kind: "memory-candidates", id: stored.id, expectedVersion: stored.version,
      metadata: { ...stored.metadata, ...(corruption === "old-shape" ? { shape: 4 } : {}) }, secureBody: new TextEncoder().encode(JSON.stringify(raw)) });
    const b = await ready({ dir: a.dir });
    await expect(b.runtime.memoryCandidates.hydrate([OWNER])).rejects.toMatchObject({ code: corruption === "old-shape" ? "REGISTRY_SHAPE_AHEAD" : "MEMORY_NOT_ACCEPTED" });
    expect(b.state.writes).toBe(0);
  });
  it("显式清除移除新字段及创建正文，重放不能复活候选", async () => {
    const a = await ready(), before = await a.write(), replacement = { ref: before.ref, expectedVersion: 1 };
    const candidate = await a.propose({ replacement, suggestedBasis: "inferred" });
    await a.runtime.memoryCandidates.purge(candidate.ref, { operationId: "purge", expectedVersion: 1 });
    const rows = (await a.runtime.store.list({ kind: "memory-candidates" })).records;
    expect(rows).toHaveLength(1);
    await expect(a.runtime.store.readSecure({ kind: "memory-candidates", id: rows[0]!.id })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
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
    const b = await ready({ dir: a.dir }); await b.runtime.memoryCandidates.hydrate([OWNER]);
    const target = { ...replacement, change: { text: candidate.text } };
    const results = await Promise.allSettled([a.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, OP),
      b.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, OP)]);
    expect(results.some((one) => one.status === "fulfilled")).toBe(true);
    const c = await ready({ dir: a.dir }); await c.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await c.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, OP)).toMatchObject({ ref: before.ref, version: 2 });
    const doomed = await c.propose({ replacement: { ref: before.ref, expectedVersion: 2 } }, "doomed");
    await c.runtime.memory.remove(before.ref, { operationId: "delete", expectedVersion: 2 }); const written = c.state.writes;
    await expect(c.runtime.memoryCandidates.settleInto(doomed.ref, { ref: before.ref, expectedVersion: 2, change: { text: doomed.text } }, { by: "person" }, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(c.runtime.memoryCandidates.accept(doomed.ref, OP)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(c.state.writes).toBe(written); expect(await c.runtime.memory.list(OWNER)).toEqual([]);
  });
  it.each(["source", "permission", "cancel"] as const)("替换准备中 %s 变化不提交；取消证明和显式清理保持原语义", async (reason) => {
    const entered = deferred(), release = deferred(), controller = new AbortController();
    const a = await ready({ prepare: async () => { entered.resolve(); await release.promise; } }), before = await a.write();
    const replacement = { ref: before.ref, expectedVersion: 1 }, candidate = await a.propose({ replacement, suggestedBasis: "explicit" });
    const pending = a.runtime.memoryCandidates.settleInto(candidate.ref, { ...replacement, change: { text: candidate.text, meta: candidate.meta } },
      { by: "policy", ...POLICY }, { ...OP, signal: controller.signal });
    const observed = pending.catch((error: unknown) => error); await entered.promise;
    if (reason === "source") a.state.source = false;
    if (reason === "permission") a.state.grant = false;
    if (reason === "cancel") controller.abort();
    release.resolve(); expect(await observed).toMatchObject({ code: { source: "MEMORY_NOT_ACCEPTED", permission: "MEMORY_SCOPE_DENIED", cancel: "CANCELLED" }[reason] });
    a.state.grant = true;
    expect((await a.runtime.memory.get(before.ref))?.text).toBe("Use npm");
    const closed = await a.runtime.memoryCandidates.reconcileDecision(candidate.ref, { expectedVersion: 1, operationId: "cancel-decision" });
    expect(closed).toMatchObject({ outcome: "closed", futureCommit: "blocked" });
    expect(await a.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "cancelled", text: candidate.text, replacement, suggestedBasis: "explicit" });
    await a.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: closed.candidate.version, operationId: "purge" });
    const b = await ready({ dir: a.dir }); expect(await b.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    expect((await b.runtime.memory.list(OWNER))[0]!.text).toBe("Use npm");
  });
  it("已提交替换的 record 故障可重启补账，不重新批准或使用已撤回来源", async () => {
    const a = await ready({ record: async () => { throw new Error("journal temporarily unavailable"); } }), before = await a.write();
    const replacement = { ref: before.ref, expectedVersion: 1 }, candidate = await a.propose({ replacement, suggestedBasis: "explicit" });
    const target = { ...replacement, change: { text: candidate.text, meta: candidate.meta } };
    await expect(a.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "policy", ...POLICY }, OP)).rejects.toMatchObject({ code: "MEMORY_PROMOTION_RECORD_PENDING" });
    const b = await ready({ dir: a.dir, hold: true }); b.state.source = false; await b.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await b.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "policy", ...POLICY }, OP)).toMatchObject({ ref: before.ref, version: 2 });
    expect(b.state.decisions).toBe(0); expect(b.state.writes).toBe(0);
    expect(await b.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "promoted", replacement, suggestedBasis: "explicit" });
  });
});
