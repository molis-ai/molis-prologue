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
  const runtime = await createRuntime({ app: APP, host });
  runtimes.push(runtime);
  return { dir, host, runtime };
}

describe("候选决定与正式记忆的持久关联", () => {
  it("原始输入按字段内容比较，更新不改原键，清除后重开也不能复活", async () => {
    const { runtime, dir } = await ready();
    const original = { ...OWNER, idempotencyKey: "once", text: "Use pnpm", origin: "conversation", meta: { kind: "preference", source: "manual" } };
    const entry = await runtime.memory.write(original);
    const reordered = await runtime.memory.write({ ...original, meta: { source: "manual", kind: "preference" } });
    expect(reordered.ref).toEqual(entry.ref);
    await runtime.memory.update(entry.ref, "Updated preference");
    expect((await runtime.memory.write(original)).text).toBe("Updated preference");
    await runtime.memory.remove(entry.ref);
    await expect(runtime.memory.write(original)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await runtime.memory.purge(entry.ref);
    const reopened = await ready(dir);
    await expect(reopened.runtime.memory.write(original)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(reopened.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("相同候选并发提议只产生一个候选，并发接受只生成一条正式记忆", async () => {
    const { runtime } = await ready();
    const request = { ...OWNER, text: "Use pnpm", origin: "conversation" };
    const proposed = await Promise.all([runtime.memoryCandidates.propose(request), runtime.memoryCandidates.propose(request)]);
    expect(proposed[0]!.ref).toEqual(proposed[1]!.ref);
    const accepted = await Promise.allSettled(proposed.map((one) => runtime.memoryCandidates.accept(one.ref)));
    expect(accepted.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect(runtime.memory.list(OWNER)).toHaveLength(1);
    expect(runtime.memoryCandidates.get(proposed[0]!.ref)?.state).toBe("accepted");
  });

  it("正式记录已写而候选保存失败，重开补交原关联且不重复创建", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" });
    const commit = first.host.storage.commit.bind(first.host.storage);
    let fail = true;
    first.host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).state === "accepted") { fail = false; throw new Error("candidate commit failed"); }
      return commit(input);
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref)).rejects.toThrow("candidate commit failed");
    const original = first.runtime.memory.list(OWNER);
    expect(original).toHaveLength(1);
    expect(first.runtime.memoryCandidates.get(candidate.ref)?.state).toBe("pending");
    const reopened = await ready(first.dir);
    await reopened.runtime.memory.hydrate([OWNER]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const accepted = await reopened.runtime.memoryCandidates.accept(candidate.ref);
    expect(accepted.ref).toEqual(original[0]!.ref);
    expect(accepted.meta.approvedBy).toEqual({ by: "person" });
    expect(reopened.runtime.memory.list(OWNER)).toHaveLength(1);
    expect(reopened.runtime.memoryCandidates.get(candidate.ref)?.entry).toEqual(accepted.ref);
    const again = await ready(first.dir);
    await again.runtime.memory.hydrate([OWNER]);
    await again.runtime.memoryCandidates.hydrate([OWNER]);
    expect(again.runtime.memory.list(OWNER)).toHaveLength(1);
    expect(again.runtime.memoryCandidates.get(candidate.ref)?.state).toBe("accepted");
  });

  it("部分提交后改正文或批准来源重试明确拒绝，保留原正式记录", async () => {
    const { host, runtime } = await ready();
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" });
    const commit = host.storage.commit.bind(host.storage);
    let fail = true;
    host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).state === "accepted") { fail = false; throw new Error("candidate commit failed"); }
      return commit(input);
    };
    await expect(runtime.memoryCandidates.accept(candidate.ref)).rejects.toThrow("candidate commit failed");
    await expect(runtime.memoryCandidates.accept(candidate.ref, { text: "Use npm" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(runtime.memoryCandidates.promote(candidate.ref, { policy: "auto", version: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(runtime.memory.list(OWNER).map((one) => [one.text, one.meta.approvedBy])).toEqual([["Use pnpm", { by: "person" }]]);
    await runtime.memoryCandidates.accept(candidate.ref);
    expect(runtime.memory.list(OWNER)).toHaveLength(1);
  });

  it("同一候选并发接受只有一个提交，其他决定明确失败", async () => {
    const { runtime } = await ready();
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" });
    const results = await Promise.allSettled([runtime.memoryCandidates.accept(candidate.ref), runtime.memoryCandidates.accept(candidate.ref)]);
    expect(results.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect(runtime.memory.list(OWNER)).toHaveLength(1);
    expect(runtime.memoryCandidates.get(candidate.ref)?.state).toBe("accepted");
  });

  it("跨 Runtime：接受已开始但正式记录还在提交，丢弃/过期不能插入覆盖", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" });
    const second = await ready(first.dir);
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    let release!: () => void;
    let reached!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const writing = new Promise<void>((resolve) => { reached = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (input) => {
      if (input.kind.endsWith("~memories")) { reached(); await barrier; }
      return commit(input);
    };
    const accepting = first.runtime.memoryCandidates.accept(candidate.ref);
    try {
      await writing;
      await expect(second.runtime.memoryCandidates.discard(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(second.runtime.memoryCandidates.expire(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } finally {
      release();
      await accepting;
    }
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    await second.runtime.memory.hydrate([OWNER]);
    expect(second.runtime.memoryCandidates.get(candidate.ref)?.state).toBe("accepted");
    expect(second.runtime.memory.list(OWNER)).toHaveLength(1);
  });
});
