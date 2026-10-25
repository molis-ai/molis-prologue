import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemorySourcePort, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "decision.reconciliation", appVersion: "1.0.0" };
const OWNER = { scope: "project" as const, owner: "9bf55a12-a25f-4ba7-ad25-8cda541f178b" };
const SOURCE = { eventId: "input-one", version: "1", speaker: { kind: "person" as const, id: "alice" }, derivation: "original" as const, occurredAtMs: 1 };
const INPUT = { ...OWNER, text: "Use pnpm", origin: "conversation", sources: [{ eventId: SOURCE.eventId, version: SOURCE.version }] };
const ACCEPT = { expectedVersion: 1, operationId: "accept-original" };
const CANCEL = { expectedVersion: 1, operationId: "stop-original" };
const KEY = { domain: "toolchain", key: "package-manager" };
const directories: string[] = [], runtimes: Runtime[] = [];
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; };
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function ready(dir?: string, readCacheMaxBytes = 0) {
  dir ??= mkdtempSync(join(tmpdir(), "prologue-decision-reconciliation-"));
  if (!directories.includes(dir)) directories.push(dir);
  const host = createNodeHost({ storageRoot: join(dir, "store") });
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  let current = true, allowed = true;
  const sources: MemorySourcePort = { resolve: async () => [{ ...SOURCE, text: INPUT.text }], check: async () => current };
  const config = { memory: { ...fixture.config.memory, readCache: { maxBytes: readCacheMaxBytes }, keyDomains: [KEY.domain], matrix: {
    default: { ...fixture.config.memory.matrix.default, write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] as const } },
  } } };
  const runtime = await createRuntime({ app: APP, host, config, memoryAuthority: { ...fixture.memoryAuthority,
    authorize: async (requests) => allowed && fixture.memoryAuthority.authorize(requests) }, memorySources: sources });
  runtimes.push(runtime);
  return { dir, host, runtime, sources, withdraw: () => { current = false; }, deny: () => { allowed = false; } };
}
async function propose(runtime: Runtime) { return runtime.memoryCandidates.propose(INPUT, { expectedVersion: 0, operationId: "propose-one" }); }
function loseAssociation(setup: Awaited<ReturnType<typeof ready>>) {
  const commit = setup.host.storage.commit.bind(setup.host.storage);
  setup.host.storage.commit = async (input) => {
    const body = input.secureBody === undefined ? {} : JSON.parse(new TextDecoder().decode(input.secureBody));
    if (input.kind.endsWith("~memory-candidates") && ["accepted", "promoted"].includes(body.state)) throw new Error("association unavailable");
    return commit(input);
  };
}

describe("候选待定决定的取消对账", () => {
  it("旧 row 跨来源等待不得借用新 at 把已接受候选落盘降版", async () => {
    const first = await ready(), candidate = await propose(first.runtime), second = await ready(first.dir);
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    const entered = deferred(), release = deferred(); let once = true;
    first.sources.check = async () => { if (once) { once = false; entered.resolve(); await release.promise; } return true; };
    const accepting = first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT).catch((error: unknown) => error);
    await entered.promise;
    await second.runtime.memoryCandidates.accept(candidate.ref, ACCEPT);
    expect((await first.runtime.memoryCandidates.get(candidate.ref))?.version).toBe(2);
    release.resolve(); await accepting;
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ version: 2, state: "accepted" });
    expect(await reopened.runtime.memory.list(OWNER)).toHaveLength(1);
  });

  it("来源在占用后撤回：封住正式创建，重启清除候选且不复活", async () => {
    const first = await ready(), candidate = await propose(first.runtime);
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) first.withdraw();
      return result;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const receipt = await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    expect(receipt).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "not-committed", candidate: { version: 2 }, target: { state: "cleared" } });
    expect(JSON.stringify(receipt)).not.toContain(INPUT.text);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toEqual(receipt);
    await expect(reopened.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "purge-cancelled" });
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    await expect(reopened.runtime.memoryCandidates.propose(INPUT, { expectedVersion: 0, operationId: "propose-one" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
  });

  it.each(["create", "update"] as const)("取消 CAS 赢过另一个 Runtime 在途正式 %s", async (mode) => {
    const first = await ready(), candidate = await propose(first.runtime);
    const target = mode === "update" ? await first.runtime.memory.write({ ...OWNER, text: "Keep original", origin: "manual" }) : undefined;
    const second = await ready(first.dir, 1024 * 1024); await second.runtime.memoryCandidates.hydrate([OWNER]);
    const entered = deferred(), release = deferred(), commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => { if (input.kind.endsWith("~memories")) { entered.resolve(); await release.promise; } return commit(input); };
    const work = (target === undefined ? first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)
      : first.runtime.memoryCandidates.settleInto(candidate.ref, { ref: target.ref, expectedVersion: target.version, change: { text: INPUT.text } }, { by: "person" }, ACCEPT))
      .catch((error: unknown) => error);
    await entered.promise;
    const receipt = await second.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    expect(receipt).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "not-committed" });
    release.resolve(); expect(await work).toMatchObject({ code: mode === "create" ? "MEMORY_NOT_ACCEPTED" : "STORAGE_CONFLICT" });
    if (mode === "update") {
      const [held] = await second.runtime.memory.listScopes({ scopes: [OWNER], readMode: "explicit" });
      expect(Object.isFrozen(held)).toBe(true);
      expect(Object.isFrozen(held!.meta)).toBe(true);
      expect(Reflect.set(held!, "text", "caller-poisoned body")).toBe(false);
      expect(Reflect.set(held!.meta, "source", "caller-poisoned metadata")).toBe(false);
      expect(await second.runtime.memory.listScopes({ scopes: [OWNER], readMode: "explicit" }))
        .toMatchObject([{ text: "Keep original", version: 2 }]);
    }
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("cancelled");
    const entries = await reopened.runtime.memory.list(OWNER);
    expect(entries.map((entry) => [entry.text, entry.version])).toEqual(target === undefined ? [] : [["Keep original", 2]]);
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear" });
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
  });

  it("正式创建先赢：回执报告已提交，清候选不删除正式条目", async () => {
    const first = await ready(), candidate = await propose(first.runtime); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toThrow("association unavailable");
    const [entry] = await first.runtime.memory.list(OWNER);
    const receipt = await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    expect(receipt).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "committed", target: { ref: entry!.ref, observedVersion: 1, state: "present" } });
    await first.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear" });
    expect((await first.runtime.memory.get(entry!.ref))?.text).toBe(INPUT.text);
  });

  it("后续人工编辑不猜旧提交历史，保留正文、key 与停用状态", async () => {
    const first = await ready(), candidate = await propose(first.runtime);
    const original = await first.runtime.memory.write({ ...OWNER, mode: "reject", key: KEY, expectedVersion: 0,
      operationId: "create-keyed", text: "Initial", origin: "manual" });
    loseAssociation(first);
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref, { ref: original.ref, expectedVersion: 1, change: { text: INPUT.text } }, { by: "person" }, ACCEPT)).rejects.toThrow("association unavailable");
    await first.runtime.memory.update(original.ref, { text: "Later manual decision" }, { expectedVersion: 2, operationId: "later-edit" });
    await first.runtime.memory.disable(original.ref, "User disabled", { expectedVersion: 3, operationId: "disable" });
    const receipt = await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    expect(receipt).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "unknown", target: { ref: original.ref, observedVersion: 4 } });
    const entry = await first.runtime.memory.get(original.ref);
    expect(entry).toMatchObject({ text: "Later manual decision", version: 4, key: KEY, disabled: { reason: "User disabled" } });
    await first.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear" });
    expect(await first.runtime.memory.get(original.ref)).toEqual(entry);
  });

  it("Host 保留墓碑证明当前已清除，不虚报历史从未提交", async () => {
    const first = await ready(), candidate = await propose(first.runtime); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toThrow("association unavailable");
    const [entry] = await first.runtime.memory.list(OWNER);
    await first.runtime.memory.purge(entry!.ref, { expectedVersion: 1, operationId: "remove-formal" });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const receipt = await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    expect(receipt).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "unknown", target: { state: "cleared" } });
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear" });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("只有普通缺失、没有保留身份时不把历史未知升级为已封住", async () => {
    const first = await ready(), candidate = await propose(first.runtime);
    const original = await first.runtime.memory.write({ ...OWNER, text: "Initial", origin: "manual" });
    loseAssociation(first);
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref,
      { ref: original.ref, expectedVersion: 1, change: { text: INPUT.text } }, { by: "person" }, ACCEPT)).rejects.toThrow("association unavailable");
    await first.runtime.memory.purge(original.ref, { expectedVersion: 2, operationId: "clear-formal" });
    // Deliberately remove the retained Host identity to exercise the unsupported-writer boundary.
    const [record] = (await first.runtime.store.list({ kind: "memories" })).records;
    await first.runtime.store.purge({ kind: "memories", id: record!.id });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    let writes = 0; const commit = reopened.host.storage.commit.bind(reopened.host.storage);
    reopened.host.storage.commit = async (input) => { writes += 1; return commit(input); };
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL))
      .toMatchObject({ outcome: "needs-reconcile", futureCommit: "unknown", pastCommit: "unknown", target: { state: "unknown" } });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    expect(writes).toBe(0);
  });

  it("正式屏障回执丢失且读取失败保留待对账，重启同操作只补候选", async () => {
    const first = await ready(), candidate = await propose(first.runtime);
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) first.withdraw();
      return result;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const installed = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
    let unreadable = false, formalWrites = 0;
    first.host.storage.get = async (input) => { if (unreadable && input.kind.endsWith("~memories")) throw new Error("storage offline"); return get(input); };
    first.host.storage.commit = async (input) => {
      const result = await installed(input);
      if (input.kind.endsWith("~memories")) { formalWrites += 1; unreadable = true; throw new Error("receipt lost"); }
      return result;
    };
    expect(await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ outcome: "needs-reconcile", futureCommit: "unknown" });
    expect((await first.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    expect(formalWrites).toBe(1);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    let reopenedWrites = 0; const reopenedCommit = reopened.host.storage.commit.bind(reopened.host.storage);
    reopened.host.storage.commit = async (input) => { if (input.kind.endsWith("~memories")) reopenedWrites += 1; return reopenedCommit(input); };
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ outcome: "closed", futureCommit: "blocked", pastCommit: "not-committed" });
    expect(reopenedWrites).toBe(0);
    const stored = await reopened.host.storage.list({ kind: `${APP.appId}~memories`, limit: 10 });
    const body = new TextDecoder().decode(await reopened.host.storage.readSecure({ kind: stored.records[0]!.kind, id: stored.records[0]!.id }));
    expect(body).not.toContain(INPUT.text); expect(body).not.toContain("creationInput");
  });

  it("迟到 finish 不得覆盖另一 Runtime 的 cancelled 或清除墓碑", async () => {
    const first = await ready(), candidate = await propose(first.runtime), second = await ready(first.dir);
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    const entered = deferred(), release = deferred(), commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const body = input.secureBody === undefined ? {} : JSON.parse(new TextDecoder().decode(input.secureBody));
      if (input.kind.endsWith("~memory-candidates") && body.state === "accepted") { entered.resolve(); await release.promise; }
      return commit(input);
    };
    const work = first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT).catch((error: unknown) => error);
    await entered.promise;
    expect(await second.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ pastCommit: "committed", outcome: "closed" });
    await first.runtime.memoryCandidates.get(candidate.ref);
    await second.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear" });
    release.resolve(); expect(await work).toMatchObject({ code: "STORAGE_CONFLICT" });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    expect(await reopened.runtime.memory.list(OWNER)).toHaveLength(1);
  });

  it("候选收尾已提交但回执与读取都失联，重启返回同一终态而不重复正式写", async () => {
    const first = await ready(), candidate = await propose(first.runtime); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toThrow("association unavailable");
    const commit = first.host.storage.commit.bind(first.host.storage), get = first.host.storage.get.bind(first.host.storage);
    let unreadable = false;
    first.host.storage.get = async (input) => { if (unreadable && input.kind.endsWith("~memory-candidates")) throw new Error("read unavailable"); return get(input); };
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).state === "cancelled") {
        unreadable = true; throw new Error("receipt unavailable");
      }
      return result;
    };
    expect(await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL))
      .toMatchObject({ outcome: "needs-reconcile", futureCommit: "blocked", pastCommit: "committed" });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    let writes = 0; const reopenedCommit = reopened.host.storage.commit.bind(reopened.host.storage);
    reopened.host.storage.commit = async (input) => { writes += 1; return reopenedCommit(input); };
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL))
      .toMatchObject({ outcome: "closed", candidate: { version: 2 }, pastCommit: "committed" });
    expect(writes).toBe(0);
    expect(await reopened.runtime.memory.list(OWNER)).toHaveLength(1);
  });

  it("正式屏障后取消保留已发生事实，同操作重启只完成候选", async () => {
    const first = await ready(), candidate = await propose(first.runtime), abort = new AbortController();
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) first.withdraw();
      if (input.kind.endsWith("~memories")) abort.abort();
      return result;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, { ...CANCEL, signal: abort.signal }))
      .toMatchObject({ outcome: "needs-reconcile", futureCommit: "blocked", pastCommit: "not-committed" });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL))
      .toMatchObject({ outcome: "closed", candidate: { version: 2 }, target: { state: "cleared" } });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("旧候选含秘密也能取消再清除，正式屏障不复制旧决定内容", async () => {
    const first = await ready(), candidate = await propose(first.runtime);
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) first.withdraw();
      return result;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const record = (await first.runtime.store.list({ kind: "memory-candidates" })).records[0]!;
    const body = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind: "memory-candidates", id: record.id })));
    const secret = "sk-" + "s".repeat(24); // Synthetic pattern, never a credential.
    body.text = secret; body.decision.input = JSON.stringify({ ...JSON.parse(body.decision.input), text: secret });
    await first.runtime.store.commit({ kind: "memory-candidates", id: record.id, expectedVersion: record.version,
      metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ outcome: "closed" });
    const formal = (await reopened.runtime.store.list({ kind: "memories" })).records[0]!;
    const marker = new TextDecoder().decode(await reopened.runtime.store.readSecure({ kind: "memories", id: formal.id }));
    expect(marker).not.toContain(secret); expect(marker).not.toContain("creationInput");
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 2, operationId: "clear-legacy" });
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    const removed = await reopened.runtime.store.get({ kind: "memory-candidates", id: record.id });
    expect(removed).toMatchObject({ tombstoned: true, metadata: {} });
    await expect(reopened.runtime.store.readSecure({ kind: "memory-candidates", id: record.id })).rejects.toThrow();
  });

  it.each(["old-candidate-shape", "old-formal-shape", "candidate-body-in-receipt", "formal-body-in-marker"] as const)("拒绝 %s 持久伪装且零写", async (variant) => {
    const first = await ready(), candidate = await propose(first.runtime);
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).decision) first.withdraw();
      return result;
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL);
    const isCandidate = variant.includes("candidate"), kind = isCandidate ? "memory-candidates" : "memories";
    const [record] = (await first.runtime.store.list({ kind })).records;
    const body = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind, id: record!.id })));
    const metadata = { ...record!.metadata };
    if (variant === "old-candidate-shape") metadata.shape = 3;
    else if (variant === "old-formal-shape") metadata.shape = 6;
    else if (isCandidate) body.resolution.receipt.text = "Not an identity";
    else body.lastOperation.input = JSON.stringify({ ...JSON.parse(body.lastOperation.input), text: "Not an identity" });
    const corrupted = await first.runtime.store.commit({ kind, id: record!.id, expectedVersion: record!.version,
      metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const reopened = await ready(first.dir); let writes = 0; const reopenedCommit = reopened.host.storage.commit.bind(reopened.host.storage);
    reopened.host.storage.commit = async (input) => { writes += 1; return reopenedCommit(input); };
    await expect(isCandidate ? reopened.runtime.memoryCandidates.hydrate([OWNER]) : reopened.runtime.memory.hydrate([OWNER]))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(writes).toBe(0);
    expect(await reopened.runtime.store.get({ kind, id: record!.id })).toEqual(corrupted);
  });

  it("未派发的取消和撤权都不写正式屏障，也不改变候选", async () => {
    const first = await ready(), candidate = await propose(first.runtime); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, ACCEPT)).rejects.toThrow("association unavailable");
    let writes = 0; const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => { writes += 1; return commit(input); };
    const abort = new AbortController(); abort.abort();
    await expect(first.runtime.memoryCandidates.reconcileDecision(candidate.ref, { ...CANCEL, signal: abort.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    first.deny();
    await expect(first.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "pending", version: 1 });
  });
});
