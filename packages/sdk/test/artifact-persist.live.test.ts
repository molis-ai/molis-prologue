import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRegistryStore,
  createRuntime,
  type Runtime,
  type StoredArtifact,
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
    const one = await first.artifacts.create({
      type: "note",
      title: "会议纪要",
      index: { author: "alice", pinned: true },
      bodyRef: mintRef("resource", "r-body"),
    });
    await first.shutdown();

    const second = await ready();
    try {
      const back = second.artifacts.get(one.ref);
      expect(back?.title).toBe("会议纪要");
      expect(back?.state).toBe("published");
      expect(back?.index).toEqual({ author: "alice", pinned: true });
      // 大正文**只保存引用**——回来的仍然只有引用。
      expect(back?.bodyRef?.id).toBe("r-body");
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
    await first.artifacts.promote(one.ref, true);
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
      first.artifacts.preview({ ref: one.ref, title: "after", nowMs: 0 }),
      1,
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
      first.artifacts.preview({ ref: one.ref, title: "after", nowMs: 0 }),
      1,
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
          runtime.artifacts.preview({ ref: one.ref, title, nowMs: 0 }),
          1,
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
