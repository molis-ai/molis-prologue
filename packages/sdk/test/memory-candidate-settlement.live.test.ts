import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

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
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryAuthority: fixture.memoryAuthority });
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
    await reopened.runtime.memory.hydrate([OWNER]);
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
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).toEqual(accepted);
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([accepted]);
  });

  it("settleInto 一次原子提交目标的正文与批准并消费候选；回执丢失后重试不再改目标版本", async () => {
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
    const settled = await first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options);
    expect(settled).toMatchObject({ ref: entry.ref, version: 2, text: "Use pnpm", meta: { kind: "preference", approvedBy: { by: "person" } } });
    expect(commits).toBe(1);
    expect(await first.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    const reopened = await ready(first.dir);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)).toEqual(settled);
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([settled]);
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref, { ...target, change: { text: "Use bun" } }, { by: "person" }, options))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("目标版本已过期时冲突且候选仍待定；用当前版本作新决定", async () => {
    const { runtime } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "Use npm", origin: "person" });
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-201" });
    await runtime.memory.update(entry.ref, { text: "Use yarn" }, { expectedVersion: 1, operationId: "edit" });
    await expect(runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 1, change: { text: "Use pnpm" } }, { by: "person" }, { expectedVersion: 1, operationId: "stale" }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
    expect(await runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 2, change: { text: "Use pnpm" } }, { by: "person" }, { expectedVersion: 1, operationId: "current" }))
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
    await expect(runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 1, change },
      { by: "person" }, { expectedVersion: 1, operationId: "invalid" })).rejects.toMatchObject({ name: "PrologueError" });
    expect(writes).toBe(0);
    expect(await runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ status: "candidate", version: 1 });
  });

  it("本版本读不了的候选行不得读取或批准；整范围读取只跳过它", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "candidate", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-488" });
    const record = (await first.runtime.store.list({ kind: "memories" })).records[0]!;
    const secureBody = await first.runtime.store.readSecure({ kind: "memories", id: record.id });
    await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, shape: 99 }, secureBody });
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }))
      .rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    const fresh = await ready(first.dir);
    await fresh.runtime.memory.hydrate([OWNER]);
    expect(await fresh.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    expect(await fresh.runtime.memory.list(OWNER)).toEqual([]);
  });
});
