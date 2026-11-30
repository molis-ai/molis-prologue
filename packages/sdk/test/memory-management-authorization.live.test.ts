import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryAuthorizationRequest, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const appId = "prologue.management-authorization", alice = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(options: { root?: string; off?: boolean } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-management-authorization-"));
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(appId, [alice, { ...alice, owner: "bob" }], ["write", "read"]);
  const revocation = new AbortController();
  const grants = { query: true, bob: true, calls: 0, revoke: () => revocation.abort(),
    hook: undefined as ((request: MemoryAuthorizationRequest, call: number) => Promise<void>) | undefined };
  const authority: MemoryAuthority = {
    ...fixture.memoryAuthority,
    async authorize(request) {
      if (request.operation === "manage-read") { grants.calls += 1; await grants.hook?.(request, grants.calls); }
      return { revoked: revocation.signal, allowed: grants.query && request.appId === appId && request.context.consumer === "test-person"
        && request.context.purpose === "management" && request.context.currentScene === "coding"
        && request.scopes.every((one) => one.scope === "user" && (one.owner === "alice" || grants.bob && one.owner === "bob"))
        && ["write", "read"].includes(request.action) };
    },
  };
  const host = withoutObservations(createNodeHost({ storageRoot: root }));
  const runtime = await createRuntime({ app: { appId, appVersion: "1.0.0" }, host, memoryAuthority: authority,
    config: options.off ? { memory: { ...fixture.config.memory, preset: "off", matrix: { default: { formation: [] } } } } : fixture.config });
  runtimes.push(runtime);
  const io = { list: 0, get: 0, body: 0, clock: 0 };
  const clock = host.readClock.bind(host);
  host.readClock = async () => { io.clock += 1; return clock(); };
  const list = host.storage.list.bind(host.storage), get = host.storage.get.bind(host.storage), read = host.storage.readSecure.bind(host.storage);
  host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) io.list += 1; return list(request); };
  host.storage.get = async (request) => { if (request.kind.endsWith("~memories")) io.get += 1; return get(request); };
  host.storage.readSecure = async (request) => { if (request.kind.endsWith("~memories")) io.body += 1; return read(request); };
  return { runtime, grants, io, root, host };
}
const write = (runtime: Runtime, owner = "alice", namespace?: string) => runtime.memory.write({ ...alice, owner, text: `Note for ${owner}`, origin: "person", ...(namespace === undefined ? {} : { meta: { namespace } }) });

describe("management query authorization on real Node storage", () => {
  it("reports the measured physical cost after one App decision, and only the queried scope's entries", async () => {
    const { runtime, grants, io } = await ready();
    const visible = await write(runtime);
    for (let at = 0; at < 3; at += 1) await write(runtime, "bob");
    grants.bob = false; grants.calls = 0;
    const bodyBefore = io.body;
    const page = await runtime.memory.page(alice);
    expect(page.items.map((entry) => entry.ref)).toEqual([visible.ref]);
    expect(page.total).toEqual({ kind: "exact", value: 1 });
    // Physical work is reported as measured (no redaction); entries come only from the queried scope.
    expect(page.scanned).toBeGreaterThanOrEqual(1); expect(page.cost.directoryTraversal).toBe("bounded");
    expect(page.cost.bodyReads).toBe(io.body - bodyBefore); expect(page.stopped).toBe("end");
    expect(grants.calls).toBe(1);
  });

  it("refuses a denied query before any storage I/O", async () => {
    const { runtime, grants, io } = await ready();
    await write(runtime, "bob"); grants.bob = false;
    const before = { ...io };
    await expect(runtime.memory.page({ ...alice, owner: "bob" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(io).toEqual(before);
  });

  it("keeps authorized management available when the business preset is off", async () => {
    const seeded = await ready(); const saved = await write(seeded.runtime);
    const { runtime } = await ready({ root: seeded.root, off: true });
    const page = await runtime.memory.page(alice);
    expect(page.items.map((entry) => entry.ref)).toEqual([saved.ref]);
    expect(page.total).toEqual({ kind: "exact", value: 1 });
  });

  it("rejects a scope grant revoked during the scan, even for an empty result", async () => {
    const { runtime, grants, host } = await ready();
    const list = host.storage.list.bind(host.storage);
    host.storage.list = async (request) => { const page = await list(request); grants.revoke(); return page; };
    await expect(runtime.memory.page(alice)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(grants.calls).toBe(1);
  });

  it("fixes caller scope and filters before the App decision; the App receives a frozen request", async () => {
    const { runtime, grants } = await ready();
    const wanted = await write(runtime, "alice", "visible"); await write(runtime, "bob", "hidden");
    const query = { ...alice, filter: { namespace: "visible", kinds: ["convention"] } };
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const seen: MemoryAuthorizationRequest[] = [];
    grants.hook = async (request, call) => {
      seen.push(request);
      if (call === 1) { entered(); await waiting; }
    };
    const pending = runtime.memory.page(query);
    await started; query.owner = "bob"; query.filter.namespace = "hidden"; query.filter.kinds.push("other"); release();
    const page = await pending;
    expect(page.items.map((entry) => entry.ref)).toEqual([wanted.ref]);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.scopes).toEqual([alice]);
    expect(Object.isFrozen(seen[0])).toBe(true); expect(Object.isFrozen(seen[0]!.scopes[0])).toBe(true);
  });
});
