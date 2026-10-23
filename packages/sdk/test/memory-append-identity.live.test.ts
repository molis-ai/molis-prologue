import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type MemoryScope, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-append-identity", appVersion: "1.0.0" };
const CHARACTER = { scope: "character" as const, owner: `pc-${createHash("sha256").update("a\nreviewer").digest("hex").slice(0, 40)}` };
const SHORT = { scope: "user" as const, owner: "alice" };
const PROJECT = { scope: "project" as const, owner: "e74cb036-2310-4c49-9990-61c87071d599" };
const UNREPRESENTABLE = { scope: "project" as const, owner: "x".repeat(100) };
const OTHER = { scope: "character" as const, owner: CHARACTER.owner.slice(0, -1) + "z" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(root = mkdtempSync(join(tmpdir(), "prologue-append-id-"))) {
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(APP.appId, [SHORT, CHARACTER, PROJECT, OTHER, UNREPRESENTABLE], ["save", "read", "manage-read", "delete"]);
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: fixture.memoryAuthority });
  runtimes.push(runtime);
  return { root, host, runtime };
}
const write = (scope: { scope: MemoryScope; owner: string }, idempotencyKey: string, text = "Keep focused changes") =>
  ({ ...scope, idempotencyKey, text, origin: "person" });

describe("正式 append 的稳定有界地址", () => {
  it("keeps the existing short identity and first input across edits and restart", async () => {
    const first = await ready(), request = write(SHORT, "short-op"), entry = await first.runtime.memory.write(request);
    expect(entry.ref.id).toBe("once.user.5.alice.short-op");
    expect((await first.runtime.store.list({ kind: "memories" })).records[0]!.id)
      .toBe("owner.user-alice.once.user.5.alice.short-op.v1");
    const edited = await first.runtime.memory.update(entry.ref, { text: "A later correction" }, { expectedVersion: 1, operationId: "edit" });
    const reopened = await ready(first.root);
    expect(await reopened.runtime.memory.write(request)).toEqual(edited);
    await expect(reopened.runtime.memory.write({ ...request, text: "Different initial input" }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect((await reopened.runtime.store.list({ kind: "memories" })).records).toHaveLength(1);
  });

  it.each([[CHARACTER, "character"], [PROJECT, "work:".repeat(80)]] as const)("writes and reopens the complete %s owner without shortening it", async (scope, key) => {
    const first = await ready(), request = write(scope, key), entry = await first.runtime.memory.write(request);
    expect(entry.owner).toBe(scope.owner);
    const records = (await first.runtime.store.list({ kind: "memories" })).records;
    expect(records).toHaveLength(1);
    expect(records[0]!.id.length).toBeLessThanOrEqual(128);
    const body = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind: "memories", id: records[0]!.id })));
    expect(JSON.parse(body.creationInput).idempotencyKey).toBe(key);
    const reopened = await ready(first.root);
    expect(await reopened.runtime.memory.write(request)).toEqual(entry);
    await reopened.runtime.memory.hydrate([scope]);
    expect(await reopened.runtime.memory.get(entry.ref)).toEqual(entry);
  });

  it("separates the same operation across full owners and rejects digest collisions", async () => {
    const { runtime } = await ready(), a = await runtime.memory.write(write(CHARACTER, "same-op")), b = await runtime.memory.write(write(OTHER, "same-op"));
    expect(a.ref.id).not.toBe(b.ref.id);
    const digest = vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(32).buffer);
    const original = await runtime.memory.write(write(PROJECT, "long-first-".repeat(30)));
    await expect(runtime.memory.write(write(PROJECT, "long-other-".repeat(30)))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    digest.mockRestore();
    expect(await runtime.memory.get(original.ref)).toMatchObject({ text: "Keep focused changes", version: 1 });
    expect((await runtime.store.list({ kind: "memories" })).records).toHaveLength(3);
  });

  it("concurrent Runtime creation uses one CAS winner and rejects different input", async () => {
    const first = await ready(), second = await ready(first.root), request = write(CHARACTER, "concurrent");
    let entered!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { entered = resolve; }), wait = new Promise<void>(resolve => { release = resolve; });
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async input => {
      if (input.kind.endsWith("~memories")) { entered(); await wait; }
      return commit(input);
    };
    const pending = first.runtime.memory.write(request);
    await reached;
    try {
      const winner = await second.runtime.memory.write(request);
      release();
      expect(await pending).toEqual(winner);
    } finally { release(); }
    await expect(second.runtime.memory.write({ ...request, origin: "different approval" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const reopened = await ready(first.root);
    expect((await reopened.runtime.store.list({ kind: "memories" })).records).toHaveLength(1);
    expect((await reopened.runtime.memory.write(request)).version).toBe(1);
  });

  it("cancellation while calculating a long address cannot dispatch a creation", async () => {
    const { runtime, host } = await ready(), controller = new AbortController();
    const realDigest = crypto.subtle.digest.bind(crypto.subtle);
    let entered!: () => void, release!: () => void;
    const reached = new Promise<void>(resolve => { entered = resolve; }), wait = new Promise<void>(resolve => { release = resolve; });
    vi.spyOn(crypto.subtle, "digest").mockImplementation(async (...args) => { entered(); await wait; return realDigest(...args); });
    const commit = vi.spyOn(host.storage, "commit");
    const pending = runtime.memory.write({ ...write(CHARACTER, "cancelled-long-op"), signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    await reached; controller.abort(); release(); await rejected;
    expect(commit.mock.calls.filter(([request]) => request.kind.endsWith("~memories"))).toHaveLength(0);
    expect((await runtime.store.list({ kind: "memories" })).records).toHaveLength(0);
  });

  it("still rejects a full owner that cannot fit after shortening, without writing", async () => {
    const { runtime, host } = await ready(), commit = vi.spyOn(host.storage, "commit");
    await expect(runtime.memory.write(write(UNREPRESENTABLE, "operation"))).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect(commit.mock.calls.filter(([request]) => request.kind.endsWith("~memories"))).toHaveLength(0);
    expect((await runtime.store.list({ kind: "memories" })).records).toHaveLength(0);
  });

  it("purge clears the complete creation input and rejects replay after restart", async () => {
    const first = await ready(), request = write(CHARACTER, "private-operation"), entry = await first.runtime.memory.write(request);
    await first.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "purge" });
    const reopened = await ready(first.root);
    await expect(reopened.runtime.memory.write(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const rows = (await reopened.runtime.store.list({ kind: "memories" })).records;
    expect(rows).toHaveLength(1); expect(rows[0]!.tombstoned).toBe(true);
    await expect(reopened.runtime.store.readSecure({ kind: "memories", id: rows[0]!.id })).rejects.toBeDefined();
    expect(JSON.stringify(rows[0]!.metadata)).not.toContain("private-operation");
  });
});
