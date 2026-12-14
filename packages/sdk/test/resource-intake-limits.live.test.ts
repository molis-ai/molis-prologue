import { existsSync, mkdtempSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { createRuntime, type Runtime, type ModuleConfig } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/** 这台 Host 的暂存在 `intake/<pid>-<随机>/<kind>` 下（`HP-25`）；一份都还没有时目录也还没有。 */
function intakeFiles(store: string, kind: "staged" | "published"): string[] {
  const base = join(store, "intake");
  if (!existsSync(base)) return [];
  return readdirSync(base).flatMap((name) => {
    const dir = join(base, name, kind);
    return existsSync(dir) ? readdirSync(dir) : [];
  });
}

async function fixture(config: ModuleConfig, run: (f: {
  runtime: Runtime; root: Parameters<Runtime["beginIntake"]>[0]; directory: string; store: string;
  lastStage: () => string;
  failCleanup: (count: number) => void;
  storage: NonNullable<ReturnType<typeof createNodeHost>["intake"]>;
  verifyClosed: () => Promise<void>;
  hold: (boundary: "open" | "stage" | "publish", after?: boolean) => { entered: Promise<void>; release(): void };
}) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), "intake-limits-")), store = join(directory, "store");
  writeFileSync(join(directory, "a.txt"), "aaaa"); writeFileSync(join(directory, "b.txt"), "bbbb");
  const host = createNodeHost({ storageRoot: store });
  let gate: { boundary: string; after: boolean; entered: ReturnType<typeof Promise.withResolvers<void>>; release: ReturnType<typeof Promise.withResolvers<void>> } | undefined;
  const storage = host.intake!;
  let lastStage = "";
  let cleanupFailures = 0;
  let opened: Awaited<ReturnType<typeof storage.open>> | undefined;
  const intake = new Proxy(storage, { get(target, key) {
    if (key === "discard") return async (input: Parameters<typeof storage.discard>[0]) => {
      if (input.sources?.length && cleanupFailures > 0) {
        cleanupFailures--;
        throw new Error("transient local cleanup error");
      }
      return target.discard(input);
    };
    if (key === "open") return async (input: Parameters<typeof storage.open>[0]) => {
      const source = await target.open(input);
      opened = source;
      if (gate?.boundary === key) {
        const latch = gate;
        gate = undefined;
        latch.entered.resolve();
        await latch.release.promise;
      }
      return source;
    };
    if (key === "stage" || key === "publish") return async (input: never) => {
      if (key === "stage") lastStage = (input as { stageId: string }).stageId;
      const latch = gate?.boundary === key ? gate : undefined;
      if (latch) {
        gate = undefined;
        if (latch.after) { const result = await target[key](input); latch.entered.resolve(); await latch.release.promise; return result; }
        latch.entered.resolve(); await latch.release.promise;
      }
      return target[key](input);
    };
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  } });
  const runtime = await createRuntime({ app: { appId: "prologue.intake.limits", appVersion: "1.0.0" }, host: { ...host, intake }, preset: "local-agent", config });
  try {
    const root = (await runtime.workspace.authorize({ path: directory })).ref;
    await run({ runtime, root, directory, store, storage, lastStage: () => lastStage, failCleanup(count) { cleanupFailures = count; }, async verifyClosed() {
      expect(opened).toBeDefined();
      await expect(storage.stage({ source: { ...opened!.ref }, stageId: "replay" })).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
    }, hold: (boundary, after = false) => {
      const latch = { boundary, after, entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() }; gate = latch;
      return { entered: latch.entered.promise, release: () => latch.release.resolve() };
    } });
  } finally { await runtime.shutdown(); rmSync(directory, { recursive: true, force: true }); }
}

it("PL-23: intake follows its own per-item limit, not the in-memory publish limit", async () => {
  await fixture({ resource: { publish: { maxBytes: 9 * 1024 * 1024 }, intake: { maxItemBytes: 10 * 1024 * 1024 } } }, async f => {
    writeFileSync(join(f.directory, "large.bin"), new Uint8Array(9 * 1024 * 1024));
    const batch = f.runtime.beginIntake(f.root), item = await batch.add("large.bin");
    await batch.publish(); expect(f.runtime.resources.inspect(item.ref)?.byteLength).toBe(9 * 1024 * 1024);
    await f.runtime.resources.revoke(item.ref);
  });
  // The in-memory publish limit no longer squeezes intake: bytes never enter JS.
  await fixture({ resource: { publish: { maxBytes: 3 }, intake: { maxItemBytes: 10 } } }, async f => {
    const batch = f.runtime.beginIntake(f.root), item = await batch.add("a.txt");
    const [handle] = await batch.publish(); expect(handle?.byteLength).toBe(4);
    await f.runtime.resources.revoke(item.ref);
  });
  // The intake limit itself is still a floor checked by the Host before a byte is read.
  await fixture({ resource: { intake: { maxItemBytes: 3 } } }, async f => {
    const batch = f.runtime.beginIntake(f.root);
    await expect(batch.add("a.txt")).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
    expect(batch.items).toEqual([]); expect(intakeFiles(f.store, "staged")).toEqual([]); await batch.cancel();
  });
});

it("PL-23: a file that fails to stage only fails its own add; the items already added still publish", async () => fixture({}, async f => {
  const batch = f.runtime.beginIntake(f.root), a = await batch.add("a.txt");
  const latch = f.hold("stage"), pending = batch.add("b.txt");
  const rejected = expect(pending).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
  // The file changes between being opened and being staged: the Host refuses that one item.
  await latch.entered; writeFileSync(join(f.directory, "b.txt"), "changed"); latch.release(); await rejected;
  expect(batch.state).toBe("open"); expect(batch.items.map(item => item.ref.id)).toEqual([a.ref.id]);
  const c = await batch.add("a.txt");
  const handles = await batch.publish();
  expect(handles.map(handle => handle.ref.id)).toEqual([a.ref.id, c.ref.id]);
  expect(intakeFiles(f.store, "published")).toHaveLength(2); expect(intakeFiles(f.store, "staged")).toEqual([]);
  for (const item of [a, c]) await f.runtime.resources.revoke(item.ref);
}));

it("PL-23: adds called together run one after another instead of refusing as busy", async () => fixture({}, async f => {
  const batch = f.runtime.beginIntake(f.root);
  const [a, b, missing] = await Promise.allSettled([batch.add("a.txt"), batch.add("b.txt"), batch.add("nope.txt")]);
  expect(a.status).toBe("fulfilled"); expect(b.status).toBe("fulfilled"); expect(missing.status).toBe("rejected");
  expect(batch.items.map(item => item.label)).toEqual(["a.txt", "b.txt"]);
  const handles = await batch.publish(); expect(handles).toHaveLength(2);
  for (const item of batch.items) await f.runtime.resources.revoke(item.ref);
}));

it("concurrent batches recheck shared capacity after real Host publication and cannot partly publish", async () => fixture({ resource: { publish: { maxBytes: 16, maxTotalBytes: 8 } } }, async f => {
  const first = f.runtime.beginIntake(f.root); const a = await first.add("a.txt"), b = await first.add("b.txt");
  const other = f.runtime.beginIntake(f.root); const c = await other.add("a.txt");
  const latch = f.hold("publish"), pending = first.publish();
  const rejected = expect(pending).rejects.toMatchObject({ code: "RESOURCE_CAPACITY_FULL" });
  await latch.entered; await other.publish(); latch.release(); await rejected;
  expect(first.state).toBe("cancelled"); expect(f.runtime.resources.publishedBytes).toBe(4);
  expect(f.runtime.resources.inspect(a.ref)).toBeUndefined(); expect(f.runtime.resources.inspect(b.ref)).toBeUndefined();
  expect(intakeFiles(f.store, "published")).toHaveLength(1);
  await f.runtime.resources.revoke(c.ref); expect(f.runtime.resources.publishedBytes).toBe(0);
}));

it("a revoked item cannot cause a partly published batch", async () => fixture({}, async f => {
  const batch = f.runtime.beginIntake(f.root), a = await batch.add("a.txt"), b = await batch.add("b.txt");
  const latch = f.hold("publish", true), pending = batch.publish();
  const rejected = expect(pending).rejects.toBeDefined();
  await latch.entered; await f.runtime.resources.revoke(b.ref); latch.release(); await rejected;
  expect(f.runtime.resources.inspect(a.ref)).toBeUndefined(); expect(f.runtime.resources.publishedBytes).toBe(0);
  expect(intakeFiles(f.store, "published")).toHaveLength(0);
}));

for (const boundary of ["stage", "publish"] as const) it(`cancel during ${boundary} waits for real I/O and never revives a batch`, async () => fixture({}, async f => {
  const batch = f.runtime.beginIntake(f.root); if (boundary === "publish") await batch.add("a.txt");
  const latch = f.hold(boundary), pending = boundary === "stage" ? batch.add("b.txt") : batch.publish();
  const rejected = expect(pending).rejects.toMatchObject({ code: "RESOURCE_BATCH_FAILED" });
  await latch.entered;
  // A call made while one is in flight queues behind it; cancelled before its turn, it never runs.
  const queued = expect(batch.add("a.txt")).rejects.toMatchObject({ code: "RESOURCE_BATCH_FAILED" });
  const cancelled = batch.cancel(); latch.release(); await Promise.all([rejected, queued, cancelled]);
  expect(batch.state).toBe("cancelled"); expect(f.runtime.resources.publishedBytes).toBe(0);
  expect(intakeFiles(f.store, "staged")).toEqual([]);
  expect(intakeFiles(f.store, "published")).toEqual([]);
  for (const item of batch.items) await expect(f.runtime.resources.readChunk(item.ref, 0)).rejects.toBeDefined();
}));

it("intake cannot displace an open memory stage; durable publication frees its reservation and allows the same batch to retry", async () => fixture({ resource: { publish: { maxBytes: 8, maxTotalBytes: 4 } } }, async f => {
  const memory = f.runtime.resources.stage({ mediaKind: "text", byteLength: 4, label: "pending" }); memory.write(new Uint8Array(4));
  const batch = f.runtime.beginIntake(f.root), item = await batch.add("a.txt");
  expect(f.runtime.resources.reservedBytes).toBe(4);
  await expect(batch.publish()).rejects.toMatchObject({ code: "RESOURCE_CAPACITY_FULL" });
  expect(batch.state).toBe("open");
  expect(f.runtime.resources.inspect(item.ref)).toBeUndefined();
  expect(intakeFiles(f.store, "published")).toEqual([]);
  expect(f.runtime.resources.publishedBytes).toBe(0);
  const stored = await memory.publishDurable();
  expect(f.runtime.resources.reservedBytes).toBe(0);
  expect(await batch.publish()).toHaveLength(1);
  expect(f.runtime.resources.inspect(item.ref)?.byteLength).toBe(4);
  expect(f.runtime.resources.publishedBytes).toBe(4);
  expect(f.runtime.resources.storedBytes).toBe(4);
  await f.runtime.resources.revoke(item.ref); await f.runtime.resources.revoke(stored.ref);
  expect(f.runtime.resources.storedBytes).toBe(0);
}));

it("intake snapshots its root and never hands out a mutable internal id or handle", () => fixture({}, async ({runtime, root}) => {
  const chosen = { ...root }, batch = runtime.beginIntake(chosen);
  Reflect.set(chosen, "id", "another");
  const item = await batch.add("a.txt"), ref = { ...item.ref };
  Reflect.set(item.ref, "id", "another"); Reflect.set(batch.items[0]!, "byteLength", 512);
  expect(batch.items[0]).toMatchObject({ref, byteLength: 4});
  const [handle] = await batch.publish();
  Reflect.set(handle!.ref, "id", "another"); Reflect.set(handle!, "byteLength", 3);
  expect(runtime.resources.inspect(ref)).toMatchObject({ref, byteLength: 4});
  expect(new TextDecoder().decode((await runtime.resources.readChunk(ref, 0)).bytes)).toBe("aaaa");
  await runtime.resources.revoke(ref);
}));

it("an unknown root revision cannot open the file", () => fixture({}, async ({runtime, root}) => {
  await expect((async () => runtime.beginIntake({ ...root, revision: 2 }).add("a.txt"))()).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
  expect(runtime.resources.publishedBytes).toBe(0);
}));

it("keeps an issued source until the owning concurrent batch stages it", async () => fixture({}, async f => {
  const batches = Array.from({ length: 1025 }, () => f.runtime.beginIntake(f.root));
  try {
    const adds = await Promise.allSettled(batches.map(batch => batch.add("a.txt")));
    expect(adds.filter(r => r.status === "rejected")).toEqual([]);
    const [first] = await batches[0]!.publish();
    expect(first?.byteLength).toBe(4);
    await f.runtime.resources.revoke(first!.ref);
  } finally {
    await Promise.all(batches.map(batch => batch.cancel()));
  }
  expect(intakeFiles(f.store, "staged")).toEqual([]);
}), 30000);

it.each(["over-budget", "cancel", "changed"] as const)("releases an open source after %s without affecting other data", async reason =>
  fixture({ resource: { intake: { maxBatchBytes: 6, maxItemBytes: 6 } } }, async f => {
    const batch = f.runtime.beginIntake(f.root);
    if (reason === "over-budget") await batch.add("b.txt");
    const latch = f.hold("open"), adding = batch.add("a.txt");
    await latch.entered;
    const cancelling = reason === "cancel" ? batch.cancel() : undefined;
    if (reason === "changed") writeFileSync(join(f.directory, "a.txt"), "changed");
    latch.release();
    await expect(adding).rejects.toMatchObject({ code: reason === "cancel" ? "RESOURCE_BATCH_FAILED"
      : reason === "changed" ? "RESOURCE_INTAKE_DENIED" : "RESOURCE_LIMIT_EXCEEDED" });
    await cancelling;
    writeFileSync(join(f.directory, "a.txt"), "aaaa");
    await f.verifyClosed();
    if (reason === "over-budget") {
      const published = await batch.publish();
      expect(published.map(handle => handle.byteLength)).toEqual([4]);
      await f.runtime.resources.revoke(published[0]!.ref);
    } else await batch.cancel();
    expect(intakeFiles(f.store, "staged")).toEqual([]);
  }));

it.each(["open", "stage"] as const)("retries failed cleanup on cancellation after a real %s", async boundary =>
  fixture({}, async f => {
    const batch = f.runtime.beginIntake(f.root);
    const latch = f.hold(boundary, true);
    const add = batch.add("a.txt");
    await latch.entered;
    f.failCleanup(2);
    const cancelling = batch.cancel();
    const rejected = expect(add).rejects.toMatchObject({ code: "RESOURCE_BATCH_FAILED" });
    const retryable = expect(cancelling).rejects.toMatchObject({ code: "RESOURCE_BATCH_FAILED" });
    latch.release();
    await Promise.all([rejected, retryable]);
    expect(batch.state).toBe("cancelled");
    await batch.cancel();
    await f.verifyClosed();
    expect(intakeFiles(f.store, "staged")).toEqual([]);
  }));

it("recovers failed add cleanup before publishing only the accepted item", async () =>
  fixture({ resource: { intake: { maxBatchBytes: 6, maxItemBytes: 6 } } }, async f => {
    const batch = f.runtime.beginIntake(f.root);
    const first = await batch.add("a.txt");
    f.failCleanup(1);
    await expect(batch.add("b.txt")).rejects.toMatchObject({ code: "RESOURCE_BATCH_FAILED" });
    expect((await batch.publish()).map(handle => handle.ref)).toEqual([first.ref]);
    await f.verifyClosed();
    await f.runtime.resources.revoke(first.ref);
  }));

it.each(["staged", "published"] as const)("only removes the abandoned source if the id conflicts with a %s file", async existing =>
  fixture({}, async f => {
    const { storage } = f;
    const [a, b] = await Promise.all(["a.txt", "b.txt"].map(path => storage.open({ rootRef: f.root, path, maxBytes: 4 })));
    const stageId = "duplicate";
    const stageIds = [stageId];
    await storage.stage({ source: a!.ref, stageId });
    if (existing === "published") await storage.publish({ stageIds });
    await expect(storage.stage({ source: b!.ref, stageId })).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
    await storage.discard({ stageIds, sources: [b!.ref] });
    expect(await storage.destroy({ stageIds, sources: [b!.ref] })).toEqual({ destroyed: [] });
    if (existing === "published") await storage.discard({ stageIds });
    if (existing === "staged") await storage.publish({ stageIds });
    const read = await storage.read({ stageId, offset: 0, length: 4 });
    expect(new TextDecoder().decode(read.bytes)).toBe("aaaa");
    await storage.destroy({ stageIds });
    await expect(storage.stage({ source: b!.ref, stageId: "replay" })).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
  }));

it("a second cancel never discards a released id that has since been assigned to another source", async () =>
  fixture({}, async f => {
    const first = f.runtime.beginIntake(f.root);
    await first.add("a.txt");
    const stageId = f.lastStage();
    expect(stageId).toBeTruthy();
    await Promise.all([first.cancel(), first.cancel()]);
    const next = await f.storage.open({ rootRef: f.root, path: "b.txt", maxBytes: 4 });
    await f.storage.stage({ source: next.ref, stageId });
    await f.storage.publish({ stageIds: [stageId] });
    await first.cancel();
    const out = await f.storage.read({ stageId, offset: 0, length: 4 });
    expect(new TextDecoder().decode(out.bytes)).toBe("bbbb");
    await f.storage.destroy({ stageIds: [stageId] });
  }));
