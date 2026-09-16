import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cp-"));
  store = mkdtempSync(join(tmpdir(), "cp-store-"));
  writeFileSync(join(project, "a.ts"), "one\n");
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/** 每次都用**同一个落盘位置**，好验「重启之后还在」。 */
async function boot(): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["mutate-local" as const] }],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

async function writeOnce(runtime: Runtime, rootRef: Parameters<typeof runtime.createMutator>[0]["rootRef"], text: string) {
  const mutator = runtime.createMutator({ rootRef, mode: "build" });
  const plan = await mutator.preparePatch({ path: "a.ts", nextText: text });
  await mutator.applyPatch(plan, await runtime.readClock());
  return mutator;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("索引落盘", () => {
  it("**重启之后还指得到**那次写入对应哪个检查点，而且回退得回来", async () => {
    const first = await boot();
    const mutator = await writeOnce(first.runtime, first.rootRef, "two\n");
    const before = await mutator.checkpoints();
    expect(before).toHaveLength(1);
    await first.runtime.shutdown();

    // 换一个 Runtime，同一个落盘位置——重启。
    const second = await boot();
    const after = second.runtime.createMutator({ rootRef: second.rootRef, mode: "build" });
    const listed = await after.checkpoints();
    expect(listed.map((one) => one.checkpointId)).toEqual(
      before.map((one) => one.checkpointId),
    );
    expect(listed[0]?.paths).toEqual(["a.ts"]);

    // 而且真的回退得回来：内容是从索引里读出来的，盘上早就没有那一版了。
    await after.rewind(listed[0]?.checkpointId as string, await second.runtime.readClock());
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });

  it("按 Session 隔离", async () => {
    const { runtime, rootRef } = await boot();
    const session = await runtime.sessions.create();
    const mine = runtime.createMutator({ rootRef, mode: "build", sessionId: session.ref.id });
    const plan = await mine.preparePatch({ path: "a.ts", nextText: "mine\n" });
    await mine.applyPatch(plan, await runtime.readClock());

    expect(await mine.checkpoints(session.ref.id)).toHaveLength(1);
    // 绑定了 Session 的 mutator 默认自己的范围；显式要别人的必须失败。
    expect(await mine.checkpoints()).toHaveLength(1);
    expect((await failure(() => mine.checkpoints("ses_someone_else"))).code).toBe(
      "CHECKPOINT_NOT_FOUND",
    );
    // 未绑定 Session 的管理入口仍能看整根。
    const admin = runtime.createMutator({ rootRef, mode: "build" });
    expect((await admin.checkpoints()).length).toBeGreaterThan(0);
  });

  it("**删和移打的检查点也有归属**，不然按 Session 列不到、回退也回不了", async () => {
    /*
     * 删掉的文件恰恰是最该回得来的那一种。归属漏了的话，这个检查点谁
     * 也不属于——列表里找不到它，一次按会话的回退也不会碰它。
     */
    const { runtime, rootRef } = await boot();
    const session = await runtime.sessions.create();
    const mine = runtime.createMutator({ rootRef, mode: "build", sessionId: session.ref.id });
    await mine.changePath({ path: "a.ts" }, await runtime.readClock());

    const held = await mine.checkpoints(session.ref.id);
    expect(held).toHaveLength(1);
    expect(held[0]?.paths).toEqual(["a.ts"]);
    // 真回得来：删掉的那一版从索引里读出来写回去。
    await mine.rewind(held[0]?.checkpointId as string, await runtime.readClock());
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });

  it("**早的在前**：列出来的顺序就是打的顺序", async () => {
    // 同一毫秒里打两个检查点很常见，那时时刻分不出先后——调用方只能
    // 靠这个顺序，而一次要倒着回好几个的回退，顺序错了就停在中间。
    const { runtime, rootRef } = await boot();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    for (const text of ["two\n", "three\n", "four\n"]) {
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: text });
      await mutator.applyPatch(plan, await runtime.readClock());
    }
    const listed = await mutator.checkpoints();
    expect(listed).toHaveLength(3);
    // 倒着回：先回最新那个，最早那个最后落，盘上就回到最初那一版。
    for (const one of [...listed].reverse()) {
      await mutator.rewind(one.checkpointId, await runtime.readClock());
    }
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });
});

describe("回退预览与确认复验", () => {
  it("先看到将恢复哪些文件，再确认", async () => {
    const { runtime, rootRef } = await boot();
    const mutator = await writeOnce(runtime, rootRef, "two\n");
    const id = (await mutator.checkpoints())[0]?.checkpointId as string;

    const preview = await mutator.previewRewind(id);
    expect(preview.files.map((one) => one.path)).toEqual(["a.ts"]);
    // 现在是什么、会变成什么，两头都说得出来。
    expect(preview.files[0]?.current).toBeDefined();
    expect(preview.files[0]?.restored).toBeDefined();
    expect(preview.files[0]?.current).not.toBe(preview.files[0]?.restored);

    await mutator.rewind(id, await runtime.readClock(), preview.fingerprint);
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });

  it("**预览之后外面改过，确认必须失败且零写入**", async () => {
    // 人是照着预览按的确认。预览之后外面又改过的话，那次确认针对的是
    // 一份已经不存在的现状——按下去会把别人的改动悄悄盖掉。
    const { runtime, rootRef } = await boot();
    const mutator = await writeOnce(runtime, rootRef, "two\n");
    const id = (await mutator.checkpoints())[0]?.checkpointId as string;
    const preview = await mutator.previewRewind(id);

    writeFileSync(join(project, "a.ts"), "someone else was here\n");
    const now = await runtime.readClock();
    const failed = await failure(() => mutator.rewind(id, now, preview.fingerprint));
    expect(failed.code).toBe("CHECKPOINT_STALE");
    // 零写入：别人的改动还在。
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("someone else was here\n");
  });

  it("没预览过就不复验——那时没有「预览时那一版」可比", async () => {
    const { runtime, rootRef } = await boot();
    const mutator = await writeOnce(runtime, rootRef, "two\n");
    const id = (await mutator.checkpoints())[0]?.checkpointId as string;
    await mutator.rewind(id, await runtime.readClock());
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\n");
  });

  it("预览一个不存在的检查点直接拒", async () => {
    const { runtime, rootRef } = await boot();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    expect((await failure(() => mutator.previewRewind("cp-nope"))).code).toBe(
      "CHECKPOINT_NOT_FOUND",
    );
  });

  it("删除的检查点预览得出「回退＝写回去」", async () => {
    const { runtime, rootRef } = await boot();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const receipt = await mutator.changePath({ path: "a.ts" }, await runtime.readClock());
    const preview = await mutator.previewRewind(receipt.checkpointId);
    // 现在不存在，回退之后存在——两者的区别正是「回退＝写回去」。
    expect(preview.files[0]?.current).toBeUndefined();
    expect(preview.files[0]?.restored).toBeDefined();
  });
});
