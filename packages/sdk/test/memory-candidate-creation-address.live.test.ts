import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type MemoryPromotionPreparation, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "candidate.creation-address", appVersion: "1.0.0" };
const LONG = { scope: "project" as const, owner: "project-onboarding-9bf55a12-a25f-4ba7-ad25-8cda541f178b" };
const SHORT = { scope: "project" as const, owner: "repo" };
const SOURCE = { eventId: "person.input-1", version: "1", speaker: { kind: "person" as const, id: "alice" },
  derivation: "original" as const, occurredAtMs: 1, text: "Use pnpm for this project" };
const POLICY = { policy: "person-preference", version: 1 }, DECIDE = { operationId: "accept-one", expectedVersion: 1 };
const CANCEL = { operationId: "cancel-one", expectedVersion: 1 };
const dirs: string[] = [], runtimes: Runtime[] = [];
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
afterEach(async () => {
  vi.restoreAllMocks();
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function ready(dir = mkdtempSync(join(tmpdir(), "prologue-candidate-address-"))) {
  if (!dirs.includes(dir)) dirs.push(dir);
  const fixture = memoryFixture(APP.appId, [LONG, SHORT], ["save", "propose", "accept", "promote", "read", "manage-read", "delete"]);
  const journal = join(dir, "app-promotion.json"), host = createNodeHost({ storageRoot: join(dir, "sdk") });
  const state = { writes: 0 };
  const commit = host.storage.commit.bind(host.storage);
  host.storage.commit = async request => { if (request.kind.endsWith("~memories")) state.writes += 1; return commit(request); };
  const runtime = await createRuntime({ app: APP, host, memoryAuthority: fixture.memoryAuthority,
    config: { memory: { ...fixture.config.memory, preset: "assisted", matrix: { default: {
      ...fixture.config.memory.matrix.default, write: { approval: "person-or-policy" },
    } } } },
    memorySources: { resolve: async () => [SOURCE], check: async () => true },
    memoryPromotion: { ...POLICY, decide: () => "promote", undo: {
      prepare: async request => { const { signal: _signal, ...value } = request; writeFileSync(journal, JSON.stringify(value)); },
      record: async request => {
        const prepared = JSON.parse(readFileSync(journal, "utf8")) as MemoryPromotionPreparation;
        expect(request.entry.ref).toEqual(prepared.after.ref);
        expect(request.entry.version).toBe(prepared.after.version);
        const { signal: _signal, entry, ...identity } = request;
        const receipt = { ...identity, entry: { ref: entry.ref, version: entry.version }, changeId: "app-change-1" };
        writeFileSync(journal + ".receipt", JSON.stringify(receipt)); return receipt;
      },
    } },
  });
  runtimes.push(runtime);
  const propose = (owner = LONG, operationId = "draft-one") => runtime.memoryCandidates.propose({ ...owner, text: SOURCE.text,
    origin: "conversation", meta: { basis: "explicit" }, sources: [{ eventId: SOURCE.eventId, version: SOURCE.version }] },
  { operationId, expectedVersion: 0 });
  return { dir, host, runtime, state, propose };
}
function loseAssociation(setup: Awaited<ReturnType<typeof ready>>) {
  const commit = setup.host.storage.commit.bind(setup.host.storage);
  setup.host.storage.commit = async input => {
    const body = input.secureBody === undefined ? {} : JSON.parse(new TextDecoder().decode(input.secureBody));
    if (input.kind.endsWith("~memory-candidates") && body.state === "accepted") throw new Error("association unavailable");
    return commit(input);
  };
}

describe("候选正式创建使用完整 Registry 地址约束", () => {
  it.each(["accept", "promote"] as const)("长项目 owner 的 %s 保留原身份并可重启重放", async mode => {
    const first = await ready(), candidate = await first.propose();
    expect(LONG.owner).toHaveLength(55); expect(candidate.ref.id).toHaveLength(53);
    const entry = mode === "accept" ? await first.runtime.memoryCandidates.accept(candidate.ref, DECIDE)
      : await first.runtime.memoryCandidates.promote(candidate.ref, POLICY, DECIDE);
    expect(entry.owner).toBe(LONG.owner);
    const rows = (await first.runtime.store.list({ kind: "memories" })).records;
    expect(rows).toHaveLength(1); expect(rows[0]!.id.length).toBeLessThanOrEqual(128);
    const raw = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind: "memories", id: rows[0]!.id })));
    expect(JSON.parse(raw.creationInput).idempotencyKey).toBe(`candidate.${candidate.ref.id}`);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([LONG]);
    const replay = mode === "accept" ? await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)
      : await reopened.runtime.memoryCandidates.promote(candidate.ref, POLICY, DECIDE);
    expect(replay).toEqual(entry); expect(reopened.state.writes).toBe(0);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: mode === "accept" ? "accepted" : "promoted", entry: entry.ref, sources: candidate.sources });
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(entry);
  });

  it("合法历史 candidate 地址不变，重开不创建第二条正式记忆", async () => {
    const first = await ready(), candidate = await first.propose(SHORT);
    const entry = await first.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
    expect(entry.ref.id).toBe(`candidate.${candidate.ref.id}`);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([SHORT]);
    expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).toEqual(entry);
    expect(reopened.state.writes).toBe(0);
    expect((await reopened.runtime.store.list({ kind: "memories" })).records).toHaveLength(1);
  });

  it("正式提交后关联失败，原操作重启仅补候选关联", async () => {
    const first = await ready(), candidate = await first.propose(); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toThrow("association unavailable");
    const [entry] = await first.runtime.memory.list(LONG);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([LONG]);
    expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).toEqual(entry);
    expect(reopened.state.writes).toBe(0);
    expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toMatchObject({ state: "accepted", entry: entry!.ref });
  });

  it("创建已提交的取消对账核完整短址身份，保留正式正文", async () => {
    const first = await ready(), candidate = await first.propose(); loseAssociation(first);
    await expect(first.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).rejects.toThrow("association unavailable");
    const [entry] = await first.runtime.memory.list(LONG);
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([LONG]);
    expect(await reopened.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ outcome: "closed",
      futureCommit: "blocked", pastCommit: "committed", target: { ref: entry!.ref, observedVersion: 1, state: "present" } });
    expect(reopened.state.writes).toBe(0);
    await reopened.runtime.memoryCandidates.purge(candidate.ref, { operationId: "purge", expectedVersion: 2 });
    expect((await reopened.runtime.memory.get(entry!.ref))?.text).toBe(SOURCE.text);
  });

  it.each(["accept", "cancel"] as const)("另一 Runtime 的 %s 先赢，迟到创建不能新增或复活", async winner => {
    const first = await ready(), candidate = await first.propose(), second = await ready(first.dir);
    await second.runtime.memoryCandidates.hydrate([LONG]);
    const entered = deferred(), release = deferred(), commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async input => { if (input.kind.endsWith("~memories")) { entered.resolve(); await release.promise; } return commit(input); };
    const pending = first.runtime.memoryCandidates.accept(candidate.ref, DECIDE).catch((error: unknown) => error);
    await entered.promise;
    try {
      if (winner === "accept") await second.runtime.memoryCandidates.accept(candidate.ref, DECIDE);
      else expect(await second.runtime.memoryCandidates.reconcileDecision(candidate.ref, CANCEL)).toMatchObject({ outcome: "closed", pastCommit: "not-committed", futureCommit: "blocked" });
    } finally { release.resolve(); }
    const result = await pending;
    if (winner === "cancel") expect(result).toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const reopened = await ready(first.dir); await reopened.runtime.memoryCandidates.hydrate([LONG]);
    const entries = await reopened.runtime.memory.list(LONG);
    expect(entries).toHaveLength(winner === "accept" ? 1 : 0);
    expect((await reopened.runtime.memoryCandidates.get(candidate.ref))?.state).toBe(winner === "accept" ? "accepted" : "cancelled");
    if (winner === "accept") {
      expect(result).toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await reopened.runtime.memoryCandidates.accept(candidate.ref, DECIDE)).toEqual(entries[0]);
      expect(reopened.state.writes).toBe(0);
    }
    expect((await reopened.runtime.store.list({ kind: "memories" })).records).toHaveLength(1);
  });

  it("摘要碰撞不能把相同正文的不同候选当作同一操作", async () => {
    const setup = await ready(), first = await setup.propose(), second = await setup.propose(LONG, "draft-two");
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, "digest").mockImplementation((algorithm, data) => {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return new TextDecoder().decode(bytes).startsWith('["memory-append-create",') ? Promise.resolve(new Uint8Array(32).buffer) : digest(algorithm, data);
    });
    const entry = await setup.runtime.memoryCandidates.accept(first.ref, DECIDE);
    await expect(setup.runtime.memoryCandidates.accept(second.ref, DECIDE)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await setup.runtime.memory.get(entry.ref))?.text).toBe(SOURCE.text);
    expect((await setup.runtime.store.list({ kind: "memories" })).records).toHaveLength(1);
    expect((await setup.runtime.memoryCandidates.get(second.ref))?.state).toBe("pending");
  });
});
