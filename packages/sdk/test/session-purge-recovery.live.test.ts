import { sessionCommands } from "../src/session/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type PurgePreview, type Runtime, type Session } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.session-purge", appVersion: "0.1.0" };
const BODY = "PURGE-OLD-BODY";
const RUN = { kind: "run", id: "original-run", revision: 1 } as const;
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "session-purge-recovery-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

async function ready(app = APP) {
  const host = createNodeHost({ storageRoot: root });
  return { host, runtime: await openForInspection({ app, host, require: ["storage"] }) };
}

async function populated(runtime: Runtime): Promise<Session> {
  const session = await runtime.sessions.create();
  await sessionCommands(session).adoptRun(RUN, [{ type: "prompt", role: "user", text: BODY, atMs: 1 }, { type: "cancelled" }]);
  await session.appendEntry({ key: "app-note", data: BODY });
  await session.queueInput({ key: "person", text: BODY });
  await session.updateMetadata({ title: BODY });
  await sessionCommands(session).acceptInjected({ envelope: { kind: "envelope", id: "injected", revision: 1 }, from: session.ref, text: BODY });
  return session;
}

async function cleared(runtime: Runtime, session: Session, preview: PurgePreview) {
  const record = await hostRows(runtime).get({ kind: "sessions", id: session.ref.id });
  expect(record).toMatchObject({ version: preview.atVersion + 2, tombstoned: false, hasSecureBody: false,
    metadata: { state: "purged", purge: { phase: "complete", preview } } });
  expect(Object.keys(record!.metadata).sort()).toEqual(["purge", "state"]);
  expect(JSON.stringify(record!.metadata)).not.toContain(BODY);
  expect(await hostRows(runtime).get({ kind: "entries", id: session.ref.id })).toBeUndefined();
  expect((await hostRows(runtime).list({ kind: "inputs." + session.ref.id })).records).toEqual([]);
  expect(await hostRows(runtime).get({ kind: "inputs", id: session.ref.id })).toBeUndefined();
  expect((await hostRows(runtime).list({ kind: "runs" })).records).toEqual([]);
  expect(await runtime.sessions.open(session.ref)).toBeUndefined();
  expect((await runtime.sessions.list()).sessions).toEqual([]);
  expect((await runtime.sessions.search({ text: BODY })).hits).toEqual([]);
  await expect(runtime.sessions.inspectRecovery(session.ref)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
}

function deferred() {
  let release!: () => void;
  return { promise: new Promise<void>(resolve => { release = resolve; }), release: () => release() };
}

describe("Session purge 原决定在真实 Node 存储上恢复", () => {
  it("预览 getter 后续变值不能写入不可恢复决定，重启仍重读首次快照", async () => {
    const first = await ready();
    const session = await populated(first.runtime);
    const preview = await session.previewPurge();
    let reads = 0;
    const submitted = { ...structuredClone(preview), get runs() { return reads++ === 0 ? preview.runs : -1; } };
    let outcome: unknown;
    try {
      const purging = first.runtime.sessions.purge(submitted);
      submitted.resources += 99;
      submitted.sessionRef = { ...preview.sessionRef, id: "caller-changed-session" };
      outcome = await purging.catch((error: { code: string }) => ({ code: error.code }));
      const record = await hostRows(first.runtime).get({ kind: "sessions", id: session.ref.id });
      expect.soft(record).toMatchObject({ hasSecureBody: false, metadata: { state: "purged", purge: { phase: "complete", preview } } });
    } finally { await first.runtime.shutdown(); }
    const second = await ready();
    try {
      const receipt = { state: "purged", preview, version: preview.atVersion + 2 };
      expect.soft(outcome).toEqual(receipt);
      const recovered = await second.runtime.sessions.purge(preview).catch((error: { code: string }) => ({ code: error.code }));
      expect(recovered).toEqual(receipt);
      await cleared(second.runtime, session, preview);
    } finally { await second.runtime.shutdown(); }
  });

  it("预览 getter 首次非法时保留原版本与正文，重启后原合法决定仍可执行", async () => {
    const first = await ready();
    const session = await populated(first.runtime);
    const preview = await session.previewPurge();
    const before = await hostRows(first.runtime).get({ kind: "sessions", id: session.ref.id });
    let reads = 0;
    const submitted = { ...preview, get runs() { return reads++ === 0 ? -1 : preview.runs; } };
    try {
      await expect(first.runtime.sessions.purge(submitted)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
      expect(await hostRows(first.runtime).get({ kind: "sessions", id: session.ref.id })).toEqual(before);
      expect((await session.entries())[0]?.data).toBe(BODY);
      expect(await session.replay(RUN)).toHaveLength(2);
      expect((await session.metadata()).title).toBe(BODY);
    } finally { await first.runtime.shutdown(); }
    const second = await ready();
    try {
      const reopened = (await second.runtime.sessions.open(session.ref))!;
      expect((await reopened.entries())[0]?.data).toBe(BODY);
      expect((await reopened.metadata()).title).toBe(BODY);
      expect(await reopened.previewPurge()).toEqual(preview);
      await second.runtime.sessions.purge(preview);
      await cleared(second.runtime, session, preview);
    } finally { await second.runtime.shutdown(); }
  });

  it.each([
    ...["claim-before", "claim-after", "complete-before", "complete-after"].map(stage => ({ stage, kind: "sessions" })),
    ...["runs", "entries", "inputs"].flatMap(kind => ["remove-before", "remove-after", "purge-before", "purge-after"].map(stage => ({ stage, kind }))),
  ])("$kind $stage 故障后重启仍核原决定、清物理正文并重读同一回执", async ({ stage, kind }) => {
      const first = await ready();
      const session = await populated(first.runtime);
      const preview = await session.previewPurge();
      const commit = first.host.storage.commit.bind(first.host.storage);
      const remove = first.host.storage.remove.bind(first.host.storage);
      const purge = first.host.storage.purge.bind(first.host.storage);
      let failed = false;
      const fault = () => { failed = true; throw new Error("injected response loss"); };
      first.host.storage.commit = async input => {
        const phase = (input.metadata.purge as { phase?: string } | undefined)?.phase;
        const match = !failed && input.kind.endsWith("~sessions") && (stage.startsWith("claim") ? phase === "cleaning" : stage.startsWith("complete") && phase === "complete");
        if (match && stage.endsWith("before")) fault();
        const result = await commit(input);
        if (match && stage.endsWith("after")) fault();
        return result;
      };
      first.host.storage.remove = async input => {
        const match = !failed && stage.startsWith("remove") && input.kind.endsWith(`~${kind}`);
        if (match && stage.endsWith("before")) fault();
        const result = await remove(input);
        if (match && stage.endsWith("after")) fault();
        return result;
      };
      first.host.storage.purge = async input => {
        const match = !failed && stage.startsWith("purge") && input.kind.endsWith(`~${kind}`);
        if (match && stage.endsWith("before")) fault();
        await purge(input);
        if (match && stage.endsWith("after")) fault();
      };
      await expect(session.purge(preview)).rejects.toThrow("injected response loss");
      expect(failed).toBe(true);
      if (stage === "claim-before") {
        expect((await session.entries())[0]?.data).toBe(BODY);
      } else {
        await expect(session.entries()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
        await expect(session.replay(RUN)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
        await expect(session.exportPackage()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
        const record = await hostRows(first.runtime).get({ kind: "sessions", id: session.ref.id });
        expect(record?.hasSecureBody).toBe(false);
        expect(JSON.stringify(record?.metadata)).not.toContain(BODY);
        expect(await first.runtime.sessions.open(session.ref)).toBeUndefined();
      }
      await first.runtime.shutdown();

      const second = await ready();
      try {
        const receipt = await second.runtime.sessions.purge(preview);
        expect(receipt).toEqual({ state: "purged", preview, version: preview.atVersion + 2 });
        await cleared(second.runtime, session, preview);
        expect(await second.runtime.sessions.purge(preview)).toEqual(receipt);
        await expect(second.runtime.sessions.purge({ ...preview, resources: preview.resources + 1 }))
          .rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
        expect(await second.runtime.sessions.purge(preview)).toEqual(receipt);
      } finally { await second.runtime.shutdown(); }
    });

  it("有后继版本时拒绝旧预览，错误应用与无回执墓碑不猜完成", async () => {
    const first = await ready();
    const other = await ready({ appId: "another.app", appVersion: "0.1.0" });
    try {
      const session = await populated(first.runtime);
      const staleHandle = (await first.runtime.sessions.open(session.ref))!;
      const original = await session.previewPurge();
      await session.updateMetadata({ title: "later title" });
      expect((await staleHandle.previewPurge()).atVersion).toBeGreaterThan(original.atVersion);
      await expect(first.runtime.sessions.purge(original)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
      expect((await session.entries())[0]?.data).toBe(BODY);
      expect(await session.replay(RUN)).toHaveLength(2);
      await expect(other.runtime.sessions.purge(original)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      const current = await session.previewPurge();
      await hostRows(first.runtime).remove({ kind: "sessions", id: session.ref.id, expectedVersion: current.atVersion });
      await expect(first.runtime.sessions.purge(current)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      await hostRows(first.runtime).purge({ kind: "sessions", id: session.ref.id });
      await expect(first.runtime.sessions.purge(current)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect(await hostRows(first.runtime).get({ kind: "entries", id: session.ref.id })).toBeDefined();
    } finally { await first.runtime.shutdown(); await other.runtime.shutdown(); }
  });

  it.each(["entries", "inputs"] as const)("双句柄 %s 提交交错：先接住在途写再清理，排在清除后的旧写不能复活", async kind => {
    const { host, runtime } = await ready();
    const entered = deferred(), release = deferred();
    try {
      const session = await runtime.sessions.create();
      const old = (await runtime.sessions.open(session.ref))!;
      const preview = await session.previewPurge();
      const commit = host.storage.commit.bind(host.storage);
      let held = false;
      host.storage.commit = async input => {
        if (!held && input.kind.endsWith(`~${kind}`)) { held = true; entered.release(); await release.promise; }
        return commit(input);
      };
      const batch = host.storage.commitBatch.bind(host.storage);
      host.storage.commitBatch = async inputs => {
        if (!held && inputs.some(input => input.kind.endsWith("~" + kind))) { held = true; entered.release(); await release.promise; }
        return batch(inputs);
      };
      const writing = kind === "entries" ? old.appendEntry({ key: "late", data: BODY }) : old.queueInput({ text: BODY });
      await entered.promise;
      const purging = runtime.sessions.purge(preview);
      const lateRestore = old.restore().then(() => "unexpected-success", (error: { code: string }) => error.code);
      release.release();
      await writing;
      await purging;
      expect(await lateRestore).toBe("SESSION_NOT_ACTIVE");
      await expect(old.archive()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.queueInput({ text: "after" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.appendEntry({ key: "after", data: "after" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(sessionCommands(old).adoptRun(RUN, [{ type: "cancelled" }])).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.updateMetadata({ title: "after" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await cleared(runtime, session, preview);
    } finally { release.release(); await runtime.shutdown(); }
  });

  it("旧句柄缓存与在途正文不能越过屏障返回，调用方改预览不能改原决定", async () => {
    const { host, runtime } = await ready();
    const entered = deferred(), release = deferred();
    try {
      const session = await populated(runtime);
      const old = (await runtime.sessions.open(session.ref))!;
      expect(await old.replay(RUN)).toHaveLength(2);
      const preview = await session.previewPurge();
      const readSecure = host.storage.readSecure.bind(host.storage);
      let held = false;
      host.storage.readSecure = async input => {
        const bytes = await readSecure(input);
        if (!held && input.kind.endsWith("~entries")) { held = true; entered.release(); await release.promise; }
        return bytes;
      };
      const reading = old.entries().then(() => "unexpected-body", (error: { code: string }) => error.code);
      await entered.promise;
      const mutable = structuredClone(preview) as { -readonly [K in keyof PurgePreview]: PurgePreview[K] };
      const purging = runtime.sessions.purge(mutable);
      mutable.resources += 99;
      await purging;
      release.release();
      expect(await reading).toBe("SESSION_NOT_ACTIVE");
      await expect(old.replay(RUN)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.inputQueue()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(sessionCommands(old).pendingInjections()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.metadata()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await expect(old.fork({ inheritance: "none" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      await cleared(runtime, session, preview);
    } finally { release.release(); await runtime.shutdown(); }
  });

  it("Runtime 关闭后停止尚未派发的清理，重启仍只续原决定", async () => {
    const first = await ready();
    const entered = deferred(), release = deferred();
    const session = await populated(first.runtime);
    const preview = await session.previewPurge();
    const remove = first.host.storage.remove.bind(first.host.storage);
    first.host.storage.remove = async input => {
      if (input.kind.endsWith("~entries")) { entered.release(); await release.promise; }
      return remove(input);
    };
    const purging = first.runtime.sessions.purge(preview).then(() => "unexpected-success", (error: { code: string }) => error.code);
    try {
      await entered.promise;
      await first.runtime.shutdown();
      release.release();
      expect(await purging).toBe("RUNTIME_NOT_READY");
      const second = await ready();
      try {
        expect((await hostRows(second.runtime).get({ kind: "sessions", id: session.ref.id }))?.metadata)
          .toMatchObject({ state: "purged", purge: { phase: "cleaning", preview } });
        await second.runtime.sessions.purge(preview);
        await cleared(second.runtime, session, preview);
      } finally { await second.runtime.shutdown(); }
    } finally { release.release(); await first.runtime.shutdown(); }
  });

  it("清除回执的非原后继版本不能冒充已完成", async () => {
    const { runtime } = await ready();
    try {
      const session = await runtime.sessions.create();
      const preview = await session.previewPurge();
      await runtime.sessions.purge(preview);
      const original = (await hostRows(runtime).get({ kind: "sessions", id: session.ref.id }))!;
      await hostRows(runtime).commit({ kind: "sessions", id: session.ref.id, expectedVersion: original.version, metadata: original.metadata });
      await expect(runtime.sessions.purge(preview)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect(await runtime.sessions.open(session.ref)).toBeUndefined();
    } finally { await runtime.shutdown(); }
  });
});

it("clears without a separate preview, then rereads only the original decision by reference after restart", async () => {
  const { runtime } = await ready();
  const session = await populated(runtime);
  const ref = session.ref;
  const preview = await session.previewPurge();
  await expect(runtime.sessions.purge({ ...ref, revision: 2 })).rejects.toThrow();
  await expect(session.purge(undefined as never)).rejects.toThrow();
  expect((await session.entries()).length).toBe(1);
  await Promise.all([session.purge(), runtime.sessions.purge(ref)]);
  await session.purge();
  await cleared(runtime, session, preview);
  await runtime.shutdown();
  const next = await ready();
  const expected = { state: "purged", preview, version: preview.atVersion + 2 };
  expect(await next.runtime.sessions.purge(ref)).toEqual(expected);
  expect(await next.runtime.sessions.purge(preview)).toEqual(expected);
  await cleared(next.runtime, session, preview);
  await next.runtime.shutdown();
});

it("clears a temporary session directly and cannot clear a different app by reference", async () => {
  const a = await ready(), b = await ready({ ...APP, appId: "other-app" });
  const session = await a.runtime.sessions.create({ ephemeral: true });
  await session.queueInput({ key: "line", text: BODY });
  await session.purge();
  await session.purge();
  expect(session.state).toBe("purged");
  const live = await populated(a.runtime);
  await expect(b.runtime.sessions.purge(live.ref)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect((await live.entries())[0]!.data).toEqual(BODY);
  await a.runtime.shutdown();
  await b.runtime.shutdown();
});
