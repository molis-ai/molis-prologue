import type { StoredArtifact } from "../src/artifact/core/index.js";
import { createRegistryStore } from "../src/runtime/core/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  isPrologueError,
  type Runtime,
} from "../src/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "prologue.other", appVersion: "0.1.0" };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "art-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ready = (app = APP): Promise<Runtime> =>
  createRuntime({ app, host: createNodeHost({ storageRoot: root }), preset: "local-agent" });

/**
 * **直接看盘上那几行。**
 *
 * 「改一次多留一行」在内存那一侧看不出来：读回来时同一个 id 会互相
 * 覆盖，最后只剩一条。要证的是存储那一侧的事，就得看存储那一侧。
 */
async function rowsOn(
  runtime: Runtime,
  host: ReturnType<typeof createNodeHost>,
): Promise<readonly StoredArtifact[]> {
  const rows = createRegistryStore<StoredArtifact>({
    store: new ScopedStorage(host.storage, runtime.identity),
    kind: "artifacts",
  });
  return (await rows.list({ kind: "global" })).map((one) => one.value);
}

describe("资产登记表跨进程还在", () => {
  it("**重启之后发布过的资产还在,索引和关联也还在**", async () => {
    const first = await ready();
    const stage = first.resources.stage({ mediaKind: "text", label: "body" });
    stage.write(new TextEncoder().encode("body"));
    const body = await stage.publishDurable();
    const one = await first.artifacts.create({
      type: "note",
      title: "会议纪要",
      index: { author: "alice", pinned: true },
      bodyRef: body.ref,
    });
    await first.shutdown();

    const second = await ready();
    try {
      const back = second.artifacts.get(one.ref);
      expect(back?.title).toBe("会议纪要");
      expect(back?.state).toBe("published");
      expect(back?.index).toEqual({ author: "alice", pinned: true });
      // 大正文**只保存引用**——回来的仍然只有引用。
      expect(back?.bodyRef).toEqual(body.ref);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**候选重启之后仍然是候选,不会变成已发布**", async () => {
    /*
     * 「默认停在候选」要是被重启抹掉，一次重启就等于替人点了头——而
     * 这一册的第一条就是 Agent 不能自己把候选标成已发布。
     */
    const first = await ready();
    const one = await first.artifacts.harvest({
      type: "note",
      title: "顺手记的",
      origin: "run-1",
    });
    await first.shutdown();

    const second = await ready();
    try {
      const back = second.artifacts.get(one.ref);
      expect(back?.state).toBe("candidate");
      // 收获来的东西**要说得出从哪来**。
      expect(back?.origin).toBe("run-1");
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**晋升过的重启之后是已发布**", async () => {
    const first = await ready();
    const one = await first.artifacts.harvest({ type: "note", title: "x", origin: "run-1" });
    await first.artifacts.promote(one.ref);
    await first.shutdown();

    const second = await ready();
    try {
      expect(second.artifacts.get(one.ref)?.state).toBe("published");
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**丢弃过的候选不会重启一次又回来**", async () => {
    // 它是一条从没被人点过头的候选——不是该留在账上的事实。
    const first = await ready();
    const one = await first.artifacts.harvest({ type: "note", title: "不要了", origin: "run-1" });
    await first.artifacts.discard(one.ref);
    await first.shutdown();

    const second = await ready();
    try {
      expect(second.artifacts.get(one.ref)).toBeUndefined();
      expect(second.artifacts.list({ type: "note" })).toEqual([]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**改过的资产重启之后还回退得了**", async () => {
    /*
     * 上一版不落盘的话，重启之后一条刚改过的资产就回退不了了——而
     * 人看着它明明有一个「改过」的版本号。
     */
    const first = await ready();
    const one = await first.artifacts.create({ type: "note", title: "before" });
    await first.artifacts.commit(
      await first.artifacts.preview({ ref: one.ref, title: "after" }),
    );
    await first.shutdown();

    const second = await ready();
    try {
      expect(second.artifacts.get(one.ref)?.title).toBe("after");
      expect((await second.artifacts.revert(one.ref)).title).toBe("before");
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**回退过之后没有第二次可退的**", async () => {
    const first = await ready();
    const one = await first.artifacts.create({ type: "note", title: "before" });
    await first.artifacts.commit(
      await first.artifacts.preview({ ref: one.ref, title: "after" }),
    );
    await first.artifacts.revert(one.ref);
    await first.shutdown();

    const second = await ready();
    try {
      await expect(second.artifacts.revert(one.ref)).rejects.toMatchObject({
        code: "ARTIFACT_NOT_REVERTIBLE",
      });
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**换一个握手主人看不见前一个的资产**", async () => {
    const mine = await ready();
    const one = await mine.artifacts.create({ type: "note", title: "私事" });
    await mine.shutdown();

    const theirs = await ready(OTHER);
    try {
      // 越权看起来像**没有**。
      expect(theirs.artifacts.get(one.ref)).toBeUndefined();
      expect(theirs.artifacts.list()).toEqual([]);
    } finally {
      await theirs.shutdown();
    }
  }, 30_000);

  it("**改一次不该在盘上多留一行**", async () => {
    /*
     * 存储那一层的「版本」是形状指纹，不是改动次数。拿改动次数当它的
     * 话，改一次就多一条记录，而这张表从来不删——盘上越积越多，且没人
     * 指得着旧的那些。**丢弃那一步也只删得掉其中一条。**
     */
    const host = createNodeHost({ storageRoot: root });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const one = await runtime.artifacts.create({ type: "note", title: "v1" });
      for (const title of ["v2", "v3", "v4"]) {
        await runtime.artifacts.commit(
          await runtime.artifacts.preview({ ref: one.ref, title }),
        );
      }
      const rows = await rowsOn(runtime, host);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.title).toBe("v4");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**丢弃之后盘上那一行也没了**", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const one = await runtime.artifacts.harvest({
        type: "note",
        title: "不要了",
        origin: "run-1",
      });
      expect(await rowsOn(runtime, host)).toHaveLength(1);
      await runtime.artifacts.discard(one.ref);
      expect(await rowsOn(runtime, host)).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("artifact authority and real storage", () => {
  it("keeps the published state, title, type, index and relationship frozen and refuses detached references", async () => {
    const rt = await ready(), api = rt.artifacts;
    try {
      expect("hydrate" in api).toBe(false);
      const type = { name: "lesson", revertible: false };
      const registered = api.registerType(type);
      type.revertible = true;
      Reflect.set(registered, "revertible", true);
      expect(api.types().find(one => one.name === "lesson")?.revertible).toBe(false);
      const original = await api.create({ type: "lesson", title: "first" });
      const link = { ...original.ref };
      const published = await api.create({ type: "lesson", title: "next", index: { count: 3 }, related: [link] });
      link.id = "missing";
      Reflect.set(published.index, "count", 5);
      Reflect.set(published, "title", "tampered");
      Reflect.set(published.related[0]!, "id", "tampered");
      Reflect.set(published.ref, "id", "tampered");
      expect(api.get(published.ref)).toMatchObject({ title: "next", index: { count: 3 }, related: [original.ref] });
      const candidate = await api.harvest({ type: "note", title: "raw", origin: "interview" });
      Reflect.set(candidate, "state", "published");
      expect(api.get(candidate.ref)?.state).toBe("candidate");
      await expect(api.create({ type: "note", title: "missing", related: [link] })).rejects.toMatchObject({ code: "ARTIFACT_NOT_FOUND" });
      await expect(api.create({ type: "note", title: "missing", bodyRef: mintRef("resource", "absent") })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      await expect(api.create({ type: "note", title: "bad", index: { n: Number.NaN } })).rejects.toMatchObject({ code: "ARTIFACT_INPUT_INVALID" });
      expect(api.list()).toHaveLength(3);
    } finally { await rt.shutdown(); }
  });

  it("a stale process cannot replace a newer version or discard an already promoted candidate", async () => {
    const a = await ready();
    const item = await a.artifacts.create({ type: "note", title: "a" });
    const raw = await a.artifacts.harvest({ type: "note", title: "keep", origin: "run" });
    const b = await ready();
    try {
      await a.artifacts.update({ ref: item.ref, title: "b" });
      await a.artifacts.promote(raw.ref);
      await expect(b.artifacts.update({ ref: item.ref, expectedVersion: 1, title: "wrong" }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await expect(b.artifacts.discard(raw.ref)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    } finally { await a.shutdown(); await b.shutdown(); }
    const reopened = await ready();
    try {
      expect(reopened.artifacts.get(item.ref)).toMatchObject({ title: "b", version: 2 });
      expect(reopened.artifacts.get(raw.ref)).toMatchObject({ state: "published", version: 2 });
    } finally { await reopened.shutdown(); }
  });

  it("neither changing an update after submission nor copying or changing a preview alters the command", async () => {
    const rt = await ready(), api = rt.artifacts;
    try {
      const one = await api.create({ type: "note", title: "first" });
      const two = await api.create({ type: "note", title: "second" });
      const request = { ref: { ...one.ref }, title: "approved" };
      const update = api.update(request);
      request.ref.id = two.ref.id;
      request.title = "late";
      expect(await update).toMatchObject({ ref: one.ref, title: "approved" });
      expect(api.get(two.ref)?.title).toBe("second");
      const preview = await api.preview({ ref: one.ref, title: "unchanged" });
      await expect(api.commit({ ...preview })).rejects.toMatchObject({ code: "ARTIFACT_PREVIEW_STALE" });
      Reflect.set(preview.after, "title", "another");
      expect((await api.commit(preview)).title).toBe("unchanged");
      await expect(api.commit(preview)).rejects.toMatchObject({ code: "ARTIFACT_PREVIEW_STALE" });
    } finally { await rt.shutdown(); }
    await expect(api.create({ type: "note", title: "closed" })).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  });

  it("expiry and resource withdrawal during application authorization prevent the write", async () => {
    const host = createNodeHost({ storageRoot: root });
    const clock = host.readClock.bind(host);
    let offset = 0;
    host.readClock = async () => { const now = await clock(); return { ...now, wallTimeMs: now.wallTimeMs + offset }; };
    let guard: (() => Promise<void>) | undefined;
    const runtime = await createRuntime({ app: APP, host, storageGuard: { async beforeWrite({ entries }) {
      if (entries.some(one => one.kind === "artifacts")) await guard?.();
    } } });
    try {
      const api = runtime.artifacts, item = await api.create({ type: "note", title: "before" });
      const preview = await api.preview({ ref: item.ref, title: "late", ttlMs: 30_000 });
      guard = async () => { offset += 100_000; };
      await expect(api.commit(preview)).rejects.toMatchObject({ code: "ARTIFACT_PREVIEW_STALE" });
      const stage = runtime.resources.stage({ label: "body", mediaKind: "text" });
      stage.write(new TextEncoder().encode("body"));
      const body = await stage.publishDurable();
      guard = async () => { await runtime.resources.revoke(body.ref); };
      await expect(api.update({ ref: item.ref, bodyRef: body.ref })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      expect(await rowsOn(runtime, host)).toMatchObject([{ title: "before", version: 1 }]);
    } finally { guard = undefined; await runtime.shutdown(); }
  });
});

it.each([true, false])("lost artifact receipt never duplicates a change, readable=%s", async readable => {
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host });
  const api = runtime.artifacts;
  const one = await api.create({ type: "note", title: "before" });
  const commit = host.storage.commitGuarded!.bind(host.storage);
  const observe = host.storage.observations!.bind(host.storage);
  let inDoubt = false, writes = 0;
  host.storage.commitGuarded = async (rows, check) => {
    const saved = await commit(rows, check);
    if (rows.some(row => row.kind.endsWith("~artifacts"))) {
      writes++;
      inDoubt = !readable;
      throw new Error("receipt unavailable after commit");
    }
    return saved;
  };
  let unavailable = 0;
  host.storage.observations = kind => {
    const source = observe(kind);
    if (!source || !kind.endsWith("~artifacts")) return source;
    return { ...source, async capture(ids) {
      if (inDoubt) { unavailable++; throw new Error("no readback"); }
      return source.capture(ids);
    } };
  };
  try {
    const preview = await api.preview({ ref: one.ref, title: "accepted" });
    const outcome = api.commit(preview);
    if (readable) {
      await expect(outcome).resolves.toMatchObject({ title: "accepted", version: 2 });
      await expect(api.commit(preview)).rejects.toMatchObject({ code: "ARTIFACT_PREVIEW_STALE" });
    } else {
      await expect(outcome).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      inDoubt = false;
      await expect(api.commit(preview)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    }
    expect(unavailable).toBe(readable ? 0 : 1);
    expect(writes).toBe(1);
  } finally { inDoubt = false; await runtime.shutdown(); }
  const reopened = await ready();
  try {
    expect(reopened.artifacts.get(one.ref)).toMatchObject({ title: "accepted", version: 2 });
    expect(await reopened.artifacts.revert(one.ref)).toMatchObject({ title: "before", version: 3 });
  } finally { await reopened.shutdown(); }
});

it("only one Runtime can own a preview and late authorization cannot write after shutdown", async () => {
  const entered = Promise.withResolvers<void>(), gate = Promise.withResolvers<void>();
  const host = createNodeHost({ storageRoot: root });
  let delay = false;
  const a = await createRuntime({ app: APP, host, storageGuard: { async beforeWrite({ entries }) {
    if (delay && entries.some(one => one.kind === "artifacts")) { entered.resolve(); await gate.promise; }
  } } });
  const one = await a.artifacts.create({ type: "note", title: "keep" });
  const preview = await a.artifacts.preview({ ref: one.ref, title: "never" });
  const b = await ready();
  try {
    await expect(b.artifacts.commit(preview)).rejects.toMatchObject({ code: "ARTIFACT_PREVIEW_STALE" });
    delay = true;
    const pending = a.artifacts.commit(preview);
    await entered.promise;
    await a.shutdown();
    gate.resolve();
    await expect(pending).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  } finally { gate.resolve(); await a.shutdown(); await b.shutdown(); }
  const reopened = await ready();
  try { expect(reopened.artifacts.get(one.ref)).toMatchObject({ title: "keep", version: 1 }); }
  finally { await reopened.shutdown(); }
});

it("revocation from a second Runtime while authorizing a promotion leaves only the candidate", async () => {
  const a = await ready();
  const stage = a.resources.stage({ label: "body", mediaKind: "text" });
  stage.write(new TextEncoder().encode("body"));
  const body = await stage.publishDurable();
  const raw = await a.artifacts.harvest({ type: "note", title: "candidate", origin: "work", bodyRef: body.ref });
  const b = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), storageGuard: {
    async beforeWrite({ entries }) {
      if (entries.some(one => one.kind === "artifacts")) await a.resources.revoke(body.ref);
    },
  } });
  try {
    await expect(b.artifacts.promote(raw.ref)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  } finally { await a.shutdown(); await b.shutdown(); }
  const reopened = await ready();
  try { expect(reopened.artifacts.get(raw.ref)).toMatchObject({ state: "candidate", version: 1 }); }
  finally { await reopened.shutdown(); }
});

it("deleting a candidate never locks a related title, and unchanged historical references do not grant reads", async () => {
  const a = await ready();
  const raw = await a.artifacts.harvest({ type: "note", title: "candidate", origin: "idea" });
  const stage = a.resources.stage({ mediaKind: "text", label: "transient" });
  stage.write(new TextEncoder().encode("body"));
  const body = stage.publish();
  const official = await a.artifacts.create({ type: "note", title: "one", related: [raw.ref], bodyRef: body.ref });
  await a.artifacts.discard(raw.ref);
  expect((await a.artifacts.update({ ref: official.ref, title: "two" })).title).toBe("two");
  await a.shutdown();
  const b = await ready();
  try {
    const preview = await b.artifacts.preview({ ref: official.ref, title: "three" });
    expect((await b.artifacts.commit(preview)).title).toBe("three");
    expect((await b.artifacts.revert(official.ref)).title).toBe("two");
    await expect(b.resources.readChunk(body.ref, 0, 1)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    await expect(b.artifacts.update({ ref: official.ref, bodyRef: body.ref })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  } finally { await b.shutdown(); }
});

it("a withdrawn type permission prevents a revert in the storage queue", async () => {
  let withdraw = false;
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), storageGuard: {
    async beforeWrite({ entries }) {
      if (withdraw && entries.some(one => one.kind === "artifacts")) {
        runtime.artifacts.registerType({ name: "minutes", revertible: false });
      }
    },
  } });
  try {
    const api = runtime.artifacts;
    api.registerType({ name: "minutes", revertible: true });
    const one = await api.create({ type: "minutes", title: "first" });
    await api.update({ ref: one.ref, title: "keep" });
    withdraw = true;
    await expect(api.revert(one.ref)).rejects.toMatchObject({ code: "ARTIFACT_NOT_REVERTIBLE" });
  } finally { await runtime.shutdown(); }
  const reopened = await ready();
  try { expect(reopened.artifacts.list({ type: "minutes" })).toMatchObject([{ title: "keep", version: 2 }]); }
  finally { await reopened.shutdown(); }
});

it("two identical harvests with lost readback have distinct, resolvable identities", async () => {
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host });
  const commit = host.storage.commitGuarded!.bind(host.storage), observe = host.storage.observations!.bind(host.storage);
  let writes = 0;
  host.storage.commitGuarded = async (rows, check) => {
    const saved = await commit(rows, check);
    if (rows.some(row => row.kind.endsWith("~artifacts"))) { writes++; throw new Error("lost receipt"); }
    return saved;
  };
  host.storage.observations = kind => {
    const source = observe(kind);
    if (!source || !kind.endsWith("~artifacts")) return source;
    return { ...source, async capture() { throw new Error("unavailable"); } };
  };
  const harvest = async () => {
    try { await runtime.artifacts.harvest({ type: "note", title: "identical", origin: "same" }); }
    catch (error) {
      if (!isPrologueError(error) || error.code !== "STORAGE_RECONCILE_REQUIRED" || error.subject?.kind !== "artifact") throw error;
      expect(error.safeMessage).not.toContain("identical");
      return { ...error.subject, kind: "artifact" as const };
    }
    throw new Error("Unconfirmed harvest reported success");
  };
  try {
    const refs = await Promise.all([harvest(), harvest()]);
    expect(writes).toBe(2);
    expect(refs[0]).not.toEqual(refs[1]);
    await runtime.shutdown();
    const reopened = await ready();
    try {
      for (const ref of refs) expect(reopened.artifacts.get(ref)).toMatchObject({ ref, title: "identical", state: "candidate" });
      await reopened.artifacts.promote(refs[0]);
      await reopened.artifacts.discard(refs[1]);
      expect(reopened.artifacts.list()).toMatchObject([{ ref: refs[0], state: "published" }]);
    } finally { await reopened.shutdown(); }
  } finally { await runtime.shutdown(); }
});
