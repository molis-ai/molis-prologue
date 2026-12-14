import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, createLocalMemoryAuthority } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

it.each(["node", "memory"])("%s restores both ends of an overwrite within its root", async kind => {
  const files = { "a.txt": "前文", "b.txt": "older" };
  const dir = () => mkdtempSync(join(tmpdir(), "cp-parity-"));
  const home = dir(), other = dir(), db = dir();
  try {
    for (const root of [home, other]) {
      for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
    }
    const host = kind === "node" ? createNodeHost({ storageRoot: db }) : createMemoryHost({ files });
    await host.handshake({ app: { appId: "acme.host", appVersion: "1.0.0" } });
    await host.declareSandbox({ posture: "workspace-write" });
    const rootRef = (await host.authorizeRoot({ path: home })).ref;
    const peer = (await host.authorizeRoot({ path: other })).ref;
    const { checkpointId } = await host.changePath({ rootRef, path: "a.txt", to: "b.txt" });
    expect((await host.readFile({ rootRef: peer, path: "b.txt" })).text).toBe("older");
    expect(await host.listCheckpoints({ rootRef: peer })).toEqual([]);
    await expect(host.previewRewind({ rootRef: peer, checkpointId })).rejects.toMatchObject({ code: "CHECKPOINT_NOT_FOUND" });
    const view = await host.previewRewind({ rootRef, checkpointId });
    expect(view.files.map(f => f.byteLengths)).toEqual([{ current: null, restored: 6 }, { current: 6, restored: 5 }]);
    const full = await host.previewRewind({ rootRef, checkpointId, includeContents: true, maxBytes: 1024 });
    expect(full.fingerprint).toBe(view.fingerprint);
    const bytes = Buffer.byteLength(JSON.stringify(full.files.map(f => f.contents)));
    await expect(host.previewRewind({ rootRef, checkpointId, includeContents: true, maxBytes: bytes - 1 })).rejects.toBeDefined();
    const result = await host.rewindToCheckpoint({ rootRef, checkpointId, expectPreview: view.fingerprint });
    expect(result.restored).toEqual(["a.txt", "b.txt"]);
    for (const [path, text] of Object.entries(files)) {
      expect((await host.readFile({ rootRef, path })).text).toBe(text);
    }

    const base = { rootRef, path: "a.txt", baseExists: true };
    const patch = await host.applyPatch({ ...base, baseText: "前文", nextText: "B" });
    const target = { rootRef, checkpointId: patch.checkpointId };
    const { fingerprint } = await host.previewRewind(target);
    const [revert, replace] = await Promise.allSettled([
      host.rewindToCheckpoint({ ...target, expectPreview: fingerprint }),
      host.applyPatch({ ...base, baseText: "B", nextText: "C" }),
    ]);
    if (revert.status === "fulfilled") {
      expect(replace).toMatchObject({ status: "rejected", reason: { code: "PATCH_BASE_CHANGED" } });
      expect((await host.readFile(base)).text).toBe("前文");
    } else {
      expect(revert.reason).toMatchObject({ code: "CHECKPOINT_STALE" });
      expect(replace.status).toBe("fulfilled");
      expect((await host.readFile(base)).text).toBe("C");
    }
  } finally {
    for (const path of [home, other, db]) rmSync(path, { recursive: true, force: true });
  }
});

it("uses virtual time, copies stored metadata both ways and advances each byte cursor independently", async () => {
  const host = createMemoryHost({ startWallTimeMs: 123, commands: { demo: { stdout: "a", stderr: "错文" } } });
  const key = { kind: "notes", id: "a" };
  const metadata = { nested: { name: "one" } };
  const saved = await host.storage.commit({ ...key, metadata, expectedVersion: 0 });
  metadata.nested.name = "mutated";
  expect(saved.updatedAtMs).toBe(123);
  expect(saved.metadata).toEqual({ nested: { name: "one" } });
  (saved.metadata as typeof metadata).nested.name = "another";
  expect((await host.storage.get(key))?.metadata).toEqual({ nested: { name: "one" } });
  host.clock.advance(40);
  expect((await host.storage.remove({ ...key, expectedVersion: 1 })).updatedAtMs).toBe(163);

  const rootRef = (await host.authorizeRoot({ path: "/virtual" })).ref;
  const { commandId } = await host.startBackgroundCommand({ rootRef, executable: "demo", argv: [], cwd: ".", envAllowlist: [], timeoutMs: 5000 });
  const tail = await host.readBackgroundOutput({ commandId, cursor: 1, stderrCursor: 3 });
  expect(tail).toMatchObject({ stdout: "", cursor: 1, stderr: "文", stderrCursor: 6 });
  expect(await host.readBackgroundOutput({ commandId, stderrCursor: 6 })).toMatchObject({ stdout: "a", stderr: "" });
});

it.each(["node", "memory"])("%s delivers two distinct records one page at a time", async kind => {
  const storageRoot = mkdtempSync(join(tmpdir(), "page-parity-"));
  const host = kind === "node" ? createNodeHost({ storageRoot }) : createMemoryHost();
  const runtime = await createRuntime({ app: { appId: "acme.host", appVersion: "1.0.0" }, host,
    memoryAuthority: createLocalMemoryAuthority() });
  try {
    const owner = { scope: "user" as const, owner: "alice" };
    const ids = [];
    for (const text of ["amber one", "amber two"]) {
      const entry = await runtime.memory.write({ ...owner, text, origin: "person" });
      ids.push(entry.ref.id);
    }
    const first = await runtime.memory.page({ ...owner, limit: 1, scanLimit: 1 });
    expect(first.scanned).toBe(1);
    if (!first.cursor) throw new Error("missing continuation");
    const second = await runtime.memory.page({ ...owner, limit: 1, scanLimit: 1, cursor: first.cursor });
    expect(second.scanned).toBe(1);
    expect(second.exhausted).toBe(true);
    expect([...first.items, ...second.items].map(item => item.ref.id).sort()).toEqual(ids.sort());
  } finally {
    await runtime.shutdown();
    rmSync(storageRoot, { recursive: true, force: true });
  }
});
