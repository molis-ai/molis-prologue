import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const appId = "prologue.management-authorization", alice = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
type QueryRequest = Parameters<NonNullable<MemoryAuthority["authorizeManagement"]>>[0];
async function ready(options: { root?: string; missing?: boolean; off?: boolean } = {}) {
  const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-management-authorization-"));
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(appId, [alice, { ...alice, owner: "bob" }], ["save", "manage-read", "read", "delete"]);
  const grants = { query: true, entries: true, bob: true, cost: undefined as "visible" | "redacted" | undefined,
    calls: 0, hook: undefined as ((request: QueryRequest, call: number) => Promise<void>) | undefined };
  const authority: MemoryAuthority = {
    ...fixture.memoryAuthority,
    async authorize(requests) { return grants.entries && requests.every((request) => request.appId === appId
      && request.context.consumer === "test-person" && request.context.purpose === "management"
      && request.context.currentScene === "coding" && request.target.scope === "user"
      && (request.target.owner === "alice" || grants.bob && request.target.owner === "bob")
      && [undefined, "visible", "hidden"].includes(request.target.namespace)
      && ["save", "manage-read", "delete"].includes(request.action)); },
  };
  if (options.missing) delete authority.authorizeManagement;
  else authority.authorizeManagement = async (request) => {
    grants.calls += 1; await grants.hook?.(request, grants.calls);
    return { allowed: grants.query && request.appId === appId && request.context.consumer === "test-person"
      && request.context.purpose === "management" && request.context.currentScene === "coding"
      && request.scope === "user" && (request.owner === "alice" || grants.bob && request.owner === "bob"),
      ...(grants.cost === undefined ? {} : { storageCost: grants.cost }) };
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
  return { runtime, grants, io, root };
}
const write = (runtime: Runtime, owner = "alice", namespace?: string) => runtime.memory.write({ ...alice, owner, text: `Note for ${owner}`, origin: "person", ...(namespace === undefined ? {} : { meta: { namespace } }) });
const redacted = { directoryEntries: "unknown", directoryEnumerations: "unknown", directoryTraversal: "unknown", metadataReads: "unknown", bodyReads: "unknown" };

describe("management query authorization on real Node storage", () => {
  it("does not expose other owners through physical costs when diagnostics are not granted", async () => {
    const { runtime, grants } = await ready();
    const visible = await write(runtime);
    const before = await runtime.memory.page(alice);
    for (let at = 0; at < 3; at += 1) await write(runtime, "bob");
    grants.bob = false;
    const after = await runtime.memory.page(alice);
    expect(after.items.map((entry) => entry.ref)).toEqual([visible.ref]);
    expect(after.total).toEqual({ kind: "exact", value: 1 });
    expect([before.scanned, after.scanned]).toEqual(["unknown", "unknown"]);
    expect(after.cost).toEqual(redacted);
    expect(after.stopped).toBe("unknown");
  });

  it.each(["missing", "denied"] as const)("refuses %s query permission before any storage I/O", async (mode) => {
    const { runtime, grants, io } = await ready({ missing: mode === "missing" });
    await write(runtime, "bob"); grants.bob = false;
    const before = { ...io };
    await expect(runtime.memory.page({ ...alice, owner: "bob" })).rejects.toMatchObject({ code: mode === "missing" ? "RUNTIME_MODULE_UNAVAILABLE" : "MEMORY_SCOPE_DENIED" });
    expect(io).toEqual(before);
  });

  it("keeps authorized management available when the business preset is off", async () => {
    const seeded = await ready(); const saved = await write(seeded.runtime);
    const { runtime } = await ready({ root: seeded.root, off: true });
    const page = await runtime.memory.page(alice);
    expect(page.items.map((entry) => entry.ref)).toEqual([saved.ref]);
    expect(page.total).toEqual({ kind: "exact", value: 1 });
    expect(page.cost).toEqual(redacted);
  });

  it("rejects a withdrawn scope grant even for an empty result", async () => {
    const { runtime, grants } = await ready();
    grants.hook = async (_request, call) => { if (call === 2) grants.query = false; };
    await expect(runtime.memory.page(alice)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(grants.calls).toBe(2);
  });

  it("redacts diagnostic permission revoked at the final query grant", async () => {
    const { runtime, grants, io } = await ready();
    await write(runtime); await write(runtime, "bob"); grants.bob = false; grants.cost = "visible";
    grants.hook = async (_request, call) => { if (call === 2) grants.cost = "redacted"; };
    const page = await runtime.memory.page(alice);
    expect(io.list).toBeGreaterThan(0);
    expect(page.items).toHaveLength(1); expect(page.total).toEqual({ kind: "exact", value: 1 });
    expect(page.scanned).toBe("unknown"); expect(page.cost).toEqual(redacted);
  });

  it("reports measured physical costs only with both explicit diagnostic grants", async () => {
    const { runtime, grants, io } = await ready();
    await write(runtime); await write(runtime, "bob"); grants.bob = false; grants.cost = "visible";
    const bodyBefore = io.body;
    const page = await runtime.memory.page(alice);
    expect(page.scanned).toBe(2); expect(page.cost.directoryTraversal).toBe("bounded");
    expect(page.cost.bodyReads).toBe(io.body - bodyBefore); expect(page.stopped).toBe("end");
    expect(grants.calls).toBe(2);
  });

  it("fixes caller scope and filters and isolates the callback projection across awaits", async () => {
    const { runtime, grants } = await ready();
    const wanted = await write(runtime, "alice", "visible"); await write(runtime, "bob", "hidden");
    const query = { ...alice, filter: { namespace: "visible", kinds: ["convention"] } };
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const seen: QueryRequest[] = [];
    grants.hook = async (request, call) => {
      seen.push(JSON.parse(JSON.stringify(request)) as QueryRequest);
      if (call === 1) { (request as { owner: string }).owner = "bob"; (request as { filter: { namespace: string } }).filter = { namespace: "hidden" }; entered(); await waiting; }
    };
    const pending = runtime.memory.page(query);
    await started; query.owner = "bob"; query.filter.namespace = "hidden"; query.filter.kinds.push("other"); release();
    const page = await pending;
    expect(page.items.map((entry) => entry.ref)).toEqual([wanted.ref]);
    expect(seen).toHaveLength(2);
    expect(seen.every((request) => request.owner === "alice" && request.filter.namespace === "visible"
      && JSON.stringify(request.filter.kinds) === '["convention"]')).toBe(true);
  });
});
