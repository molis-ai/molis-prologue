import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type MemoryAuthorizationRequest, type MemoryRecord, type MemoryInput, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-key", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "7c179f84-6b93-4f46-a05f-132833670e41" };
const KEY = { domain: "project-toolchain", key: "package-manager" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(options: { root?: string; modes?: readonly ("append" | "reject" | "replace")[];
  authorize?: (request: MemoryAuthorizationRequest) => Promise<boolean> } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-key-"));
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
  const policy = { ...fixture.config.memory, keyDomains: [KEY.domain, "assistant-toolchain"],
    matrix: { default: { ...fixture.config.memory.matrix.default, write: {
      keyDomains: [KEY.domain, "assistant-toolchain"], modes: options.modes ?? ["append", "reject", "replace"] as const,
    } } } };
  const requests: MemoryAuthorizationRequest[] = [];
  const runtime = await createRuntime({ app: APP, host, config: { memory: policy }, memoryAuthority: {
    defaultContext: fixture.memoryAuthority.defaultContext!,
    async authorize(request) {
      requests.push(request);
      if (request.appId !== APP.appId || !request.scopes.every((one) => one.scope === OWNER.scope && one.owner === OWNER.owner)
        || request.context.consumer !== "test-person" || request.context.purpose !== "management") return { allowed: false };
      return { allowed: options.authorize === undefined || await options.authorize(request) };
    },
  } });
  runtimes.push(runtime);
  return { root, host, runtime, requests };
}
function create(operationId = "create"): Extract<MemoryInput, { mode: "reject" }> {
  return { ...OWNER, mode: "reject", key: KEY, expectedVersion: 0, operationId, text: "Use pnpm", origin: "person" };
}
function replace(entry: MemoryRecord, operationId = "replace", text = "Use npm"): Extract<MemoryInput, { mode: "replace" }> {
  return { ...OWNER, mode: "replace", ref: entry.ref, key: entry.key!, expectedVersion: entry.version, operationId,
    text, origin: "person correction", tags: [...entry.tags], meta: entry.meta };
}
function barrier() {
  let release!: () => void, arrive!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { arrive = resolve; });
  return { release, arrive, waiting, reached };
}

// MEM-03/04: public Runtime, real Node disk and explicit interleavings; no model or real Home.
describe("business-key conditional writes", () => {
  it("keeps one canonical ref for a UUID owner, reopens without hydration and fences old retries", async () => {
    const first = await ready();
    const one = await first.runtime.memory.write(create());
    expect(one.key).toEqual(KEY);
    const rows = (await first.runtime.store.list({ kind: "memories" })).records;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id.length).toBeLessThanOrEqual(128);
    expect(await first.runtime.memory.write(create())).toEqual(one);
    await expect(first.runtime.memory.write(create("another"))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const reopened = await ready({ root: first.root });
    expect(await reopened.runtime.memory.write(create())).toEqual(one);
    const command = replace(one);
    const two = await reopened.runtime.memory.write(command);
    expect(two).toMatchObject({ ref: one.ref, version: 2, text: "Use npm", createdAtMs: one.createdAtMs,
      supersedes: { ref: one.ref, version: 1 } });
    expect(await reopened.runtime.memory.write(command)).toEqual(two);
    await expect(reopened.runtime.memory.write({ ...command, meta: { ...command.meta, source: "changed" } }))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await reopened.runtime.memory.update(one.ref, { text: "Use bun" }, { expectedVersion: 2, operationId: "later-human-edit" });
    await expect(reopened.runtime.memory.write(command)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect((await first.runtime.memory.list(OWNER)).map((entry) => [entry.ref, entry.version, entry.text])).toEqual([[one.ref, 3, "Use bun"]]);
  });

  it("does not conflate delimiters, namespaces, case, Unicode or declared domains", async () => {
    const { runtime } = await ready();
    const inputs: MemoryInput[] = [create(), { ...create("empty-namespace"), meta: { namespace: "" } },
      { ...create("namespace"), meta: { namespace: "plugin" } }, { ...create("domain"), key: { ...KEY, domain: "assistant-toolchain" } },
      { ...create("case"), key: { ...KEY, key: "Package-Manager" } }, { ...create("unicode-one"), key: { ...KEY, key: "é" } },
      { ...create("unicode-two"), key: { ...KEY, key: "e\u0301" } }, { ...create("delimiter-one"), key: { ...KEY, key: "a.b_c" } },
      { ...create("delimiter-two"), key: { ...KEY, key: "a_b.c" } }];
    const entries = await Promise.all(inputs.map((input) => runtime.memory.write(input)));
    expect(new Set(entries.map((entry) => entry.ref.id)).size).toBe(inputs.length);
    await expect(runtime.memory.write({ ...replace(entries[0]!), key: { ...KEY, key: "other" } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(runtime.memory.write({ ...replace(entries[0]!), meta: { ...entries[0]!.meta, namespace: "plugin" } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(runtime.memory.write({ ...create(), idempotencyKey: "second-identity" } as unknown as MemoryInput)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(runtime.memory.write({ ...create(), mode: "append" } as unknown as MemoryInput)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("rejects complete identity mismatches even when the addressing digest collides", async () => {
    const first = await ready();
    const digest = vi.spyOn(crypto.subtle, "digest").mockResolvedValue(new Uint8Array(32).buffer);
    try {
      const one = await first.runtime.memory.write(create());
      const requests: MemoryInput[] = [
        { ...create("namespace-collision"), meta: { namespace: "plugin" } },
        { ...replace(one), meta: { ...one.meta, namespace: "plugin" } },
        { ...create("key-collision"), key: { ...KEY, key: "different" } },
        { ...replace(one), key: { ...KEY, domain: "assistant-toolchain" } },
      ];
      for (const runtime of [first.runtime, (await ready({ root: first.root })).runtime]) {
        for (const request of requests) await expect(runtime.memory.write(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        expect((await runtime.memory.list(OWNER)).map((entry) => [entry.text, entry.version])).toEqual([["Use pnpm", 1]]);
      }
    } finally { digest.mockRestore(); }
  });

  it("enforces replacement permission through update, setMeta and candidate settlement before reservation", async () => {
    const first = await ready();
    const one = await first.runtime.memory.write(create());
    const restricted = await ready({ root: first.root, modes: ["append", "reject"] });
    await restricted.runtime.memory.hydrate([OWNER]);
    const candidate = await restricted.runtime.memoryCandidates.propose({ ...OWNER, text: "Use yarn", origin: "person" }, { expectedVersion: 0, operationId: "propose-122" });
    const commit = restricted.host.storage.commit.bind(restricted.host.storage); let writes = 0;
    restricted.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(restricted.runtime.memory.write(replace(one))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(restricted.runtime.memory.update(one.ref, { text: "Bypass" }, { expectedVersion: 1, operationId: "update" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(restricted.runtime.memory.setMeta(one.ref, { ...one.meta, source: "changed" }, { expectedVersion: 1, operationId: "meta" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(restricted.runtime.memoryCandidates.settleInto(candidate.ref, { ref: one.ref, expectedVersion: 1, change: { text: candidate.text } },
      { by: "person" }, { expectedVersion: 1, operationId: "settle" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes).toBe(0);
    expect((await restricted.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard" })).tombstoned).toBe(true);
    expect((await restricted.runtime.memory.get(one.ref))?.text).toBe("Use pnpm");
  });

  it.each(["update", "setMeta", "settleInto"] as const)("rejects a noncanonical ref before %s can commit or reserve", async (action) => {
    const first = await ready(), one = await first.runtime.memory.write(create());
    const candidate = await first.runtime.memoryCandidates.propose({ ...OWNER, text: "Use yarn", origin: "person" }, { expectedVersion: 0, operationId: "propose-137" });
    const commit = first.host.storage.commit.bind(first.host.storage); let writes = 0;
    first.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    for (const [ref, code] of [
      [{ ...one.ref, revision: 2 }, "MEMORY_NOT_ACCEPTED"],
      [{ ...one.ref, kind: "session" } as unknown as typeof one.ref, "RUNTIME_OPTIONS_INVALID"],
    ] as const) {
      const options = { expectedVersion: 1, operationId: `invalid-${action}` };
      const pending = action === "update" ? first.runtime.memory.update(ref, { text: "Use yarn" }, options)
        : action === "setMeta" ? first.runtime.memory.setMeta(ref, { ...one.meta, source: "changed" }, options)
        : first.runtime.memoryCandidates.settleInto(candidate.ref, { ref, expectedVersion: 1, change: { text: candidate.text } }, { by: "person" }, options);
      await expect(pending).rejects.toMatchObject({ code });
    }
    expect(writes).toBe(0);
    const reopened = await ready({ root: first.root });
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await reopened.runtime.memory.get(one.ref)).toEqual(one);
    expect((await first.runtime.memory.remove(candidate.ref, { expectedVersion: 1, operationId: "discard-after-invalid-ref" })).tombstoned).toBe(true);
    const two = await first.runtime.memory.update(one.ref, { text: "Use npm" }, { expectedVersion: 1, operationId: "valid-ref" });
    expect(two.supersedes).toEqual({ ref: one.ref, version: 1 });
    expect(await reopened.runtime.memory.get(one.ref)).toEqual(two);
  });

  it("fixes the caller ref before an asynchronous update enters the owner queue", async () => {
    const { runtime } = await ready(), one = await runtime.memory.write(create());
    const other = await runtime.memory.write({ ...create("other"), key: { ...KEY, key: "test-runner" }, text: "Use vitest" });
    const ref = { ...one.ref };
    const pending = runtime.memory.update(ref, { text: "Use npm" }, { expectedVersion: 1, operationId: "fixed-ref" });
    ref.id = other.ref.id;
    ref.revision = 2;
    const two = await pending;
    expect(two).toMatchObject({ ref: one.ref, text: "Use npm", version: 2, supersedes: { ref: one.ref, version: 1 } });
    expect(await runtime.memory.get(one.ref)).toEqual(two);
    expect(await runtime.memory.get(other.ref)).toEqual(other);
  });

  it("allows only one overlapping replacement of the same version across real Hosts", async () => {
    const first = await ready(), one = await first.runtime.memory.write(create());
    const second = await ready({ root: first.root });
    const gate = barrier(), commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { gate.arrive(); await gate.waiting; }
      return commit(request);
    };
    const pending = first.runtime.memory.write(replace(one, "loser", "stale"));
    const rejected = expect(pending).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    try {
      await gate.reached;
      expect((await second.runtime.memory.write(replace(one, "winner", "winner"))).version).toBe(2);
    } finally { gate.release(); }
    await rejected;
    expect((await first.runtime.memory.list(OWNER)).map((entry) => [entry.ref.id, entry.text, entry.version])).toEqual([[one.ref.id, "winner", 2]]);
  });

  it("reconciles overlapping identical creates, while a different command cannot claim the key", async () => {
    const first = await ready(), second = await ready({ root: first.root });
    const gate = barrier(), commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = async (request) => {
      if (request.kind.endsWith("~memories")) { gate.arrive(); await gate.waiting; }
      return commit(request);
    };
    const pending = first.runtime.memory.write(create());
    try {
      await gate.reached;
      const winner = await second.runtime.memory.write(create());
      gate.release();
      expect(await pending).toEqual(winner);
    } finally { gate.release(); }
    expect(await first.runtime.memory.list(OWNER)).toHaveLength(1);
    await expect(first.runtime.memory.write({ ...create(), text: "different command" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  // A whole-scope load skips or tolerates the row; a keyed write that must use it still refuses it, with zero writes.
  it.each(["future-shape", "forged-key"] as const)("rejects %s without rewriting the stored row", async (variant) => {
    const first = await ready(), one = await first.runtime.memory.write(create());
    const record = (await first.runtime.store.list({ kind: "memories" })).records[0]!;
    const body = JSON.parse(new TextDecoder().decode(await first.runtime.store.readSecure({ kind: "memories", id: record.id })));
    if (variant === "forged-key") body.key.key = "different identity";
    const shape = variant === "future-shape" ? 99 : 2;
    const written = await first.runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: { ...record.metadata, shape }, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const reopened = await ready({ root: first.root });
    const commit = reopened.host.storage.commit.bind(reopened.host.storage); let writes = 0;
    reopened.host.storage.commit = async (request) => { writes += 1; return commit(request); };
    const code = variant === "future-shape" ? "REGISTRY_SHAPE_AHEAD" : "MEMORY_NOT_ACCEPTED";
    await reopened.runtime.memory.hydrate([OWNER]);
    await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code });
    await expect(reopened.runtime.memory.write(replace(one))).rejects.toMatchObject({ code });
    expect(writes).toBe(0);
    expect((await reopened.runtime.store.get({ kind: "memories", id: record.id }))?.version).toBe(written.version);
  });

  it("reconciles a lost creation or replacement receipt without a second commit", async () => {
    const { runtime, host } = await ready();
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => {
      const result = await commit(request);
      if (request.kind.endsWith("~memories")) { writes += 1; throw new Error("receipt disconnected"); }
      return result;
    };
    const one = await runtime.memory.write(create());
    const two = await runtime.memory.write(replace(one));
    expect([one.version, two.version, writes]).toEqual([1, 2, 2]);
    expect(await runtime.memory.write(replace(one))).toEqual(two);
    expect(writes).toBe(2);
  });

  it("cancels in the final commit guard and keeps disabled state across replacement", async () => {
    const abort = new AbortController(); let armed = false;
    // Cancelled after the replacement's one App decision: only the final commit guard can still stop it.
    const { runtime, host } = await ready({ authorize: async (request) => {
      if (armed && request.action === "write") { armed = false; abort.abort(); }
      return true;
    } });
    const one = await runtime.memory.write(create());
    armed = true;
    const commit = host.storage.commit.bind(host.storage); let writes = 0;
    host.storage.commit = async (request) => { writes += 1; return commit(request); };
    await expect(runtime.memory.write({ ...replace(one), signal: abort.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(writes).toBe(0);
    expect((await runtime.memory.get(one.ref))?.version).toBe(1);
    const paused = await runtime.memory.disable(one.ref, "person paused", { expectedVersion: 1, operationId: "pause" });
    const changed = await runtime.memory.write(replace(paused, "replace-paused"));
    expect(changed).toMatchObject({ status: "disabled", disabled: paused.disabled });
    const resumed = await runtime.memory.resume(one.ref, { expectedVersion: changed.version, operationId: "resume" });
    expect(resumed).toMatchObject({ status: "active" }); expect(resumed.disabled).toBeUndefined();
  });

  it.each(["remove", "purge"] as const)("never resurrects a %s key after reopening", async (action) => {
    const first = await ready(), one = await first.runtime.memory.write(create());
    await first.runtime.memory[action](one.ref, { expectedVersion: 1, operationId: action });
    const reopened = await ready({ root: first.root });
    await expect(reopened.runtime.memory.write(create())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await expect(reopened.runtime.memory.write(replace(one))).rejects.toMatchObject({ code: action === "remove" ? "STORAGE_CONFLICT" : "MEMORY_NOT_FOUND" });
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
    if (action === "remove") {
      const row = (await reopened.runtime.store.list({ kind: "memories" })).records[0]!;
      const body = JSON.parse(new TextDecoder().decode(await reopened.runtime.store.readSecure({ kind: "memories", id: row.id })));
      expect(body).toMatchObject({ text: "", origin: "", tags: [], meta: {}, key: KEY });
      expect(body.supersedes).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("Use pnpm");
    }
  });
});
