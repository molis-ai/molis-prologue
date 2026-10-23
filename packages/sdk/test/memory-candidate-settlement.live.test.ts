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
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const policy = { ...fixture.config.memory, taxonomy: { ...fixture.config.memory.taxonomy,
    kinds: { values: [{ id: "convention", label: "Convention" }, { id: "preference", label: "Preference" }], default: "convention" } } };
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryAuthority: {
    ...fixture.memoryAuthority, authorize: async (requests) => requests.filter((request) => request.target.namespace === "private").every((request) =>
      request.appId === APP.appId && request.target.scope === OWNER.scope && request.target.owner === OWNER.owner
        && request.context.consumer === "test-person" && ["save", "propose", "manage-read", "delete", "accept"].includes(request.action))
      && fixture.memoryAuthority.authorize(requests.filter((request) => request.target.namespace !== "private")),
  } });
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

  it("相同候选并发提议只产生一个候选，并发接受只生成一条正式记忆", async () => {
    const { runtime } = await ready();
    const request = { ...OWNER, text: "Use pnpm", origin: "conversation" };
    const proposed = await Promise.all([runtime.memoryCandidates.propose(request, { expectedVersion: 0, operationId: "propose-54" }), runtime.memoryCandidates.propose(request, { expectedVersion: 0, operationId: "propose-54" })]);
    expect(proposed[0]!.ref).toEqual(proposed[1]!.ref);
    const accepted = await Promise.allSettled(proposed.map((one, at) => runtime.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: `accept-${at}` })));
    expect(accepted.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect((await runtime.memory.list(OWNER))).toHaveLength(1);
    expect((await runtime.memoryCandidates.get(proposed[0]!.ref))?.state).toBe("accepted");
  });

  it("正式记录已写而候选保存失败，重开补交原关联且不重复创建", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-64" });
    const commit = first.host.storage.commit.bind(first.host.storage);
    let fail = true;
    first.host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).state === "accepted") { fail = false; throw new Error("candidate commit failed"); }
      return commit(input);
    };
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("candidate commit failed");
    const original = (await first.runtime.memory.list(OWNER));
    expect(original).toHaveLength(1);
    expect((await first.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("pending");
    const reopened = await ready(first.dir);
    await reopened.runtime.memory.hydrate([OWNER]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const accepted = await reopened.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
    expect(accepted.ref).toEqual(original[0]!.ref);
    expect(accepted.meta.approvedBy).toEqual({ by: "person" });
    expect((await reopened.runtime.memory.list(OWNER))).toHaveLength(1);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))?.entry).toEqual(accepted.ref);
    const again = await ready(first.dir);
    await again.runtime.memory.hydrate([OWNER]);
    await again.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await again.runtime.memory.list(OWNER))).toHaveLength(1);
    expect((await again.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("accepted");
  });

  it("部分提交后改正文或批准来源重试明确拒绝，保留原正式记录", async () => {
    const { host, runtime } = await ready();
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-92" });
    const commit = host.storage.commit.bind(host.storage);
    let fail = true;
    host.storage.commit = async (input) => {
      if (fail && input.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(input.secureBody)).state === "accepted") { fail = false; throw new Error("candidate commit failed"); }
      return commit(input);
    };
    await expect(runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("candidate commit failed");
    await expect(runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }, { text: "Use npm" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(runtime.memoryCandidates.promote(candidate.ref, { policy: "auto", version: 1 }, { expectedVersion: 1, operationId: "promote" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await runtime.memory.list(OWNER)).map((one) => [one.text, one.meta.approvedBy])).toEqual([["Use pnpm", { by: "person" }]]);
    await runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
    expect((await runtime.memory.list(OWNER))).toHaveLength(1);
  });

  it("同一候选并发接受只有一个提交，其他决定明确失败", async () => {
    const { runtime } = await ready();
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-109" });
    const results = await Promise.allSettled([runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "first" }), runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "second" })]);
    expect(results.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect((await runtime.memory.list(OWNER))).toHaveLength(1);
    expect((await runtime.memoryCandidates.get(candidate.ref))?.state).toBe("accepted");
  });

  it("跨 Runtime：接受已开始但正式记录还在提交，丢弃/过期不能插入覆盖", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use pnpm", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-118" });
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
    const accepting = first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" });
    try {
      await writing;
      await expect(second.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(second.runtime.memoryCandidates.expire(candidate.ref, { expectedVersion: 1, operationId: "expire" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } finally {
      release();
      await accepting;
    }
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    await second.runtime.memory.hydrate([OWNER]);
    expect((await second.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("accepted");
    expect((await second.runtime.memory.list(OWNER))).toHaveLength(1);
  });

  it.each(["candidate-before-queue", "target-after-reservation"] as const)("settleInto 在异步边界前固定引用：%s", async (mutation) => {
    const first = await ready();
    const original = await first.runtime.memory.write({ ...OWNER, text: "Original target", origin: "conversation" });
    const other = await first.runtime.memory.write({ ...OWNER, text: "Other target", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Correct target", origin: "user correction" }, { expectedVersion: 0, operationId: "propose-149" });
    const otherCandidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Other candidate", origin: "user correction" }, { expectedVersion: 0, operationId: "propose-150" });
    const candidateRef = { ...candidate.ref };
    const targetRef = { ...original.ref };
    const commit = first.host.storage.commit.bind(first.host.storage);
    let reserved = false;
    first.host.storage.commit = async (input) => {
      const result = await commit(input);
      if (!reserved && input.kind.endsWith("~memory-candidates")) {
        reserved = true;
        if (mutation === "target-after-reservation") targetRef.id = other.ref.id;
      }
      return result;
    };
    const settling = first.runtime.memoryCandidates.settleInto(candidateRef,
      { ref: targetRef, expectedVersion: original.version, change: { text: "Correct target" } },
      { by: "person" }, { expectedVersion: candidate.version, operationId: "fixed-settlement" });
    if (mutation === "candidate-before-queue") candidateRef.id = otherCandidate.ref.id;
    const settled = await settling;
    expect(reserved).toBe(true);
    expect(settled).toMatchObject({ ref: original.ref, version: 2, text: "Correct target" });
    const reopened = await ready(first.dir);
    await reopened.runtime.memory.hydrate([OWNER]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(original.ref)).toMatchObject({ version: 2, text: "Correct target" });
    expect(await reopened.runtime.memory.get(other.ref)).toMatchObject({ version: 1, text: "Other target" });
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "accepted", entry: original.ref });
    expect(await reopened.runtime.memoryCandidates.get(otherCandidate.ref)).toMatchObject({ state: "pending" });
    expect(await first.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "accepted", entry: original.ref });
  });

  it("合并的正文与批准一次提交；候选补交失败后重开重试不再改版本", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "before", origin: "conversation", meta: { source: "said" } });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "user correction" }, { expectedVersion: 0, operationId: "propose-183" });
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "after", origin: "correction", meta: { ...entry.meta, source: "accepted" } } };
    const options = { expectedVersion: candidate.version, operationId: "correct" };
    const commit = first.host.storage.commit.bind(first.host.storage);
    let fail = true;
    first.host.storage.commit = async (request) => {
      if (fail && request.kind.endsWith("~memory-candidates") && JSON.parse(new TextDecoder().decode(request.secureBody)).state === "accepted") {
        fail = false; throw new Error("candidate settlement failed");
      }
      return commit(request);
    };
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)).rejects.toThrow("candidate settlement failed");
    expect((await first.runtime.memory.get(entry.ref))).toMatchObject({ text: "after", version: 2, meta: { source: "accepted", approvedBy: { by: "person" } } });
    const reopened = await ready(first.dir);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    const settled = await reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options);
    expect(settled.version).toBe(2);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 2 });
    expect((await reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)).version).toBe(2);
    await reopened.runtime.memory.update(entry.ref, { text: "later human edit" }, { expectedVersion: 2, operationId: "later" });
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await reopened.runtime.memory.get(entry.ref))?.text).toBe("later human edit");
  });

  it("目标版本已过期时不占用候选；重开后可用当前版本作新决定", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "user correction" }, { expectedVersion: 0, operationId: "propose-210" });
    await first.runtime.memory.update(entry.ref, { text: "newer edit" }, { expectedVersion: 1, operationId: "edit" });
    const commit = first.host.storage.commit.bind(first.host.storage);
    let candidateWrites = 0;
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memory-candidates")) candidateWrites += 1;
      return commit(request);
    };
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref,
      { ref: entry.ref, expectedVersion: 1, change: { text: "stale correction" } },
      { by: "person" }, { expectedVersion: 1, operationId: "stale-decision" }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(candidateWrites).toBe(0);
    expect((await first.runtime.memory.get(entry.ref))).toMatchObject({ text: "newer edit", version: 2 });
    const reopened = await ready(first.dir);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
    const accepted = await reopened.runtime.memoryCandidates.settleInto(candidate.ref,
      { ref: entry.ref, expectedVersion: 2, change: { text: "current correction" } },
      { by: "person" }, { expectedVersion: 1, operationId: "current-decision" });
    expect(accepted).toMatchObject({ text: "current correction", version: 3 });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 2 });
  });

  it.each([
    { text: " " },
    { text: "correction", origin: " " },
    { text: "correction", meta: { namespace: "other" } },
  ])("确定性非法变更在占用前拒绝：%j", async (change) => {
    const { runtime, host } = await ready();
    const entry = await runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-241" });
    const commit = host.storage.commit.bind(host.storage);
    let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 1, change },
      { by: "person" }, { expectedVersion: 1, operationId: "invalid" })).rejects.toMatchObject({ name: "PrologueError" });
    expect(writes).toBe(0);
    expect((await runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
    await runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard" });
    expect((await runtime.memoryCandidates.get(candidate.ref))?.state).toBe("discarded");
  });

  it("另一操作赢得下一版后释放占用；旧同操作在途提交不能覆盖新决定", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-256" });
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "original correction" } };
    const options = { expectedVersion: 1, operationId: "merge" };
    let release!: () => void;
    let reached!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const writing = new Promise<void>((resolve) => { reached = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { reached(); await barrier; }
      return commit(request);
    };
    const late = first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)
      .then(() => undefined, (error: unknown) => error);
    try {
      await writing;
      const second = await ready(first.dir);
      await second.runtime.memory.hydrate([OWNER]);
      await second.runtime.memoryCandidates.hydrate([OWNER]);
      await second.runtime.memory.update(entry.ref, { text: "winner" }, { expectedVersion: 1, operationId: "winner" });
      await expect(second.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect((await second.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 2 });
      const reopened = await ready(first.dir);
      await reopened.runtime.memoryCandidates.hydrate([OWNER]);
      await expect(reopened.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "old-version" }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await reopened.runtime.memoryCandidates.settleInto(candidate.ref,
        { ref: entry.ref, expectedVersion: 2, change: { text: "current correction" } },
        { by: "person" }, { expectedVersion: 2, operationId: "new-decision" });
      release();
      expect(await late).toMatchObject({ code: "STORAGE_CONFLICT" });
      await reopened.runtime.memory.hydrate([OWNER]);
      await reopened.runtime.memoryCandidates.hydrate([OWNER]);
      expect((await reopened.runtime.memory.get(entry.ref))).toMatchObject({ text: "current correction", version: 3 });
      expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 3 });
      await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 3, operationId: "purge" });
      expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toBeUndefined();
    } finally {
      release();
      await late;
    }
  });

  it("释放只用原占用的存储版本，不能擦掉另一进程已完成的新决定", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-303" });
    const second = await ready(first.dir);
    await second.runtime.memory.hydrate([OWNER]);
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    let release!: () => void;
    let reached!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const releasing = new Promise<void>((resolve) => { reached = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    let reserved = false;
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memory-candidates")) {
        const body = JSON.parse(new TextDecoder().decode(request.secureBody));
        if (!reserved && body.decision !== undefined) {
          reserved = true;
          const receipt = await commit(request);
          await second.runtime.memory.update(entry.ref, { text: "winner" }, { expectedVersion: 1, operationId: "winner" });
          return receipt;
        }
        if (body.decision === undefined) { reached(); await barrier; }
      }
      return commit(request);
    };
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "original correction" } };
    const options = { expectedVersion: 1, operationId: "merge" };
    const late = first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)
      .then(() => undefined, (error: unknown) => error);
    try {
      await releasing;
      await expect(second.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await second.runtime.memoryCandidates.settleInto(candidate.ref,
        { ref: entry.ref, expectedVersion: 2, change: { text: "new decision" } },
        { by: "person" }, { expectedVersion: 2, operationId: "new-decision" });
      release();
      expect(await late).toMatchObject({ code: "STORAGE_CONFLICT" });
      expect((await first.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 3 });
      const reopened = await ready(first.dir);
      await reopened.runtime.memoryCandidates.hydrate([OWNER]);
      expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 3 });
    } finally {
      release();
      await late;
    }
  });

  it("同一操作由另一 Runtime 先完成时，迟到者不能释放已完成的候选", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-352" });
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "correction" } };
    const options = { expectedVersion: 1, operationId: "same-decision" };
    let release!: () => void;
    let reached!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const writing = new Promise<void>((resolve) => { reached = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { reached(); await barrier; }
      return commit(request);
    };
    const late = first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)
      .then((result) => ({ result }), (error: unknown) => ({ error }));
    try {
      await writing;
      const second = await ready(first.dir);
      await second.runtime.memoryCandidates.hydrate([OWNER]);
      const accepted = await second.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options);
      expect(accepted.version).toBe(2);
      release();
      const outcome = await late;
      if ("result" in outcome) expect(outcome.result.version).toBe(2);
      else expect(outcome.error).toMatchObject({ code: "STORAGE_CONFLICT" });
      await first.runtime.memoryCandidates.hydrate([OWNER]);
      expect((await first.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "accepted", version: 2 });
      expect((await first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options)).version).toBe(2);
    } finally {
      release();
      await late;
    }
  });

  it("占用后重启且目标 meta 已改变，省略 meta 的原请求仍按首次决定对账", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation", meta: { source: "manual" } });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-388" });
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "correction" } };
    const options = { expectedVersion: 1, operationId: "merge" };
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memory-candidates")) throw new Error("reservation receipt unavailable");
      return receipt;
    };
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toThrow("reservation receipt unavailable");
    const reopened = await ready(first.dir);
    await reopened.runtime.memory.hydrate([OWNER]);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    await reopened.runtime.memory.setMeta(entry.ref, { ...entry.meta, source: "new-source" }, { expectedVersion: 1, operationId: "meta-winner" });
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref,
      { ...target, change: { text: "correction", meta: { source: "new-source" } } }, { by: "person" }, options))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 2 });
    expect((await reopened.runtime.memory.get(entry.ref))).toMatchObject({ text: "original", meta: { source: "new-source" }, version: 2 });
    await reopened.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 2, operationId: "discard" });
  });

  it.each([false, true])("占用后目标被删除：逻辑墓碑可证明未提交，物理清除保留未知（purge=%s）", async (purge) => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation", meta: { namespace: "private" } });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation", meta: { namespace: "private" } }, { expectedVersion: 0, operationId: "propose-417" });
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "correction" } };
    const options = { expectedVersion: 1, operationId: "merge" };
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memory-candidates")) throw new Error("reservation receipt unavailable");
      return receipt;
    };
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toThrow("reservation receipt unavailable");
    const second = await ready(first.dir);
    await second.runtime.memory.hydrate([OWNER]);
    await second.runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: "delete-winner" });
    if (purge) await second.runtime.memory.purge(entry.ref, { expectedVersion: 2, operationId: "purge-target" });
    const reopened = await ready(first.dir);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref,
      { ...target, change: { text: "different correction" } }, { by: "person" }, options))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toMatchObject({ code: purge ? "MEMORY_NOT_FOUND" : "STORAGE_CONFLICT" });
    expect((await reopened.runtime.memory.get(entry.ref))).toBeUndefined();
    expect((await reopened.runtime.memory.list(OWNER))).toEqual([]);
    if (purge) {
      expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
      await expect(reopened.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard" }))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    } else {
      expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 2 });
      await reopened.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 2, operationId: "discard" });
      await reopened.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: 3, operationId: "purge-candidate" });
      const final = await ready(first.dir);
      await final.runtime.memoryCandidates.hydrate([OWNER]);
      expect((await final.runtime.memoryCandidates.list(OWNER))).toEqual([]);
    }
  });

  it("正式提交后又被后续修改且回执丢失，不能把历史未知误判为未提交", async () => {
    const first = await ready();
    const entry = await first.runtime.memory.write({ ...OWNER, text: "original", origin: "conversation" });
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "correction", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-458" });
    const second = await ready(first.dir);
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (request.kind.endsWith("~memories")) {
        await second.runtime.memory.hydrate([OWNER]);
        await second.runtime.memory.update(entry.ref, { text: "later edit" }, { expectedVersion: 2, operationId: "later" });
        throw new Error("target receipt unavailable");
      }
      return receipt;
    };
    const target = { ref: entry.ref, expectedVersion: 1, change: { text: "correction" } };
    const options = { expectedVersion: 1, operationId: "merge" };
    await expect(first.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toThrow("target receipt unavailable");
    const reopened = await ready(first.dir);
    await reopened.runtime.memoryCandidates.hydrate([OWNER]);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect((await reopened.runtime.memory.get(entry.ref))).toMatchObject({ text: "later edit", version: 3 });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
    await expect(reopened.runtime.memoryCandidates.settleInto(candidate.ref, target, { by: "person" }, options))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await expect(reopened.runtime.memoryCandidates.discard(candidate.ref, { expectedVersion: 1, operationId: "discard" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))).toMatchObject({ state: "pending", version: 1 });
  });

  it("未知候选 shape 不得读取或批准，也不产生正式记忆", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "candidate", origin: "conversation" }, { expectedVersion: 0, operationId: "propose-488" });
    const record = (await first.runtime.store.list({ kind: "memory-candidates" })).records[0]!;
    const secureBody = await first.runtime.store.readSecure({ kind: "memory-candidates", id: record.id });
    await first.runtime.store.commit({ kind: "memory-candidates", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, shape: 99 }, secureBody });
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" }))
      .rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    const fresh = await ready(first.dir);
    await expect(fresh.runtime.memoryCandidates.hydrate([OWNER])).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    await expect(fresh.runtime.memoryCandidates.list(OWNER)).rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
    expect((await first.runtime.store.list({ kind: "memories" })).records).toEqual([]);
  });

  it("候选占用回执迟到，不能把本owner已读取的完成决定降回pending", async () => {
    const first = await ready();
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Candidate", origin: "person" }, { expectedVersion: 0, operationId: "propose-503" });
    let entered!: () => void, release!: () => void, armed = true;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      const receipt = await commit(request);
      if (armed && request.kind.endsWith("~memory-candidates")) { armed = false; entered(); await blocked; }
      return receipt;
    };
    const options = { expectedVersion: 1, operationId: "discard" };
    const pending = first.runtime.memoryCandidates.discard(candidate.ref, options);
    const observed = pending.then((value) => ({ value }), (error: unknown) => ({ error }));
    await started;
    const second = await ready(first.dir);
    await second.runtime.memoryCandidates.hydrate([OWNER]);
    await second.runtime.memoryCandidates.discard(candidate.ref, options);
    expect(await first.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "discarded", version: 2 });
    release();
    expect(await observed).toMatchObject({ error: { code: "STORAGE_CONFLICT" } });
    expect(await first.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "discarded", version: 2 });
  });

});
