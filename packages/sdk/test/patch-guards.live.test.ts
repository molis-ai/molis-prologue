import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  unifiedDiff,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "patch-"));
  writeFileSync(join(project, "a.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(project, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0d]));
});
afterEach(() => rmSync(project, { recursive: true, force: true }));

async function ready(): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "patch-store-")) }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("统一 diff 预览", () => {
  it("按块带上下文，不交整份新文件", () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
    const after = before.replace("line 20", "line twenty");
    const diff = unifiedDiff({ path: "a.ts", before, after });
    // 一处改动 = 一块，而不是四十行全列出来。
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0]?.lines.length).toBeLessThan(12);
    expect(diff.text).toMatch(/^@@ -\d+,\d+ \+\d+,\d+ @@/);
    // 上下文带着，改动看得出来。
    expect(diff.hunks[0]?.lines).toContain("-line 20");
    expect(diff.hunks[0]?.lines).toContain("+line twenty");
    expect(diff.hunks[0]?.lines).toContain(" line 19");
  });

  it("插一行不会把后面全算成改过", () => {
    // 逐行按下标比的话，插一行会让后面每一行都被算成改过——那种 diff
    // 人看了会以为整个文件都被重写了。
    const before = "a\nb\nc\nd\ne";
    const diff = unifiedDiff({ path: "x", before, after: "a\nNEW\nb\nc\nd\ne" });
    const changed = diff.hunks.flatMap((one) => one.lines).filter((l) => !l.startsWith(" "));
    expect(changed).toEqual(["+NEW"]);
  });

  it("保留第 201 行和第 51 块，不限制 App 的审阅范围", () => {
    const lines = Array.from({ length: 560 }, (_, i) => "row " + i);
    const addition = unifiedDiff({ path: "x", before: "", after: lines.join("\n") });
    expect(addition.hunks[0]?.lines).toEqual(lines.map(text => "+" + text));
    expect(addition.hunks[0]?.toCount).toBe(lines.length);
    const changes = unifiedDiff({ path: "x", before: lines.join("\n"),
      after: lines.map((line, i) => i % 10 === 0 ? "changed " + i : line).join("\n") });
    expect(changes.hunks).toHaveLength(56);
    expect(changes.text).toContain("+changed 550");
  });

  it("长文件开头插一行只显示这一个改动", () => {
    const before = Array.from({ length: 12000 }, (_, i) => "row " + i).join("\n");
    const diff = unifiedDiff({ path: "x", before, after: "extra\n" + before });
    expect(diff.hunks.flatMap(hunk => hunk.lines).filter(line => !line.startsWith(" "))).toEqual(["+extra"]);
    expect(diff.hunks[0]?.lines).toContain(" row 0");
  });

  it("两处远隔的改动是两块", () => {
    const before = Array.from({ length: 60 }, (_, i) => `l${i}`).join("\n");
    const after = before.replace("l5", "L5").replace("l50", "L50");
    expect(unifiedDiff({ path: "x", before, after }).hunks).toHaveLength(2);
  });

  it("挨着的两处改动合成一块", () => {
    const before = "a\nb\nc\nd";
    const after = "A\nb\nC\nd";
    expect(unifiedDiff({ path: "x", before, after }).hunks).toHaveLength(1);
  });
});

/**
 * **二进制那道门在 Host 上。**
 *
 * `readFile` 探不出编码就失败，所以补丁走不到「写」那一步。域这一侧
 * 不再判一遍——多一道读不出差别的检查，下一个人只会以为 Host 那道
 * 不可靠。
 */
describe("拒绝二进制", () => {
  it("补丁改不了二进制文件，而且一个字节都没动", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const failed = await failure(() =>
      mutator.preparePatch({ path: "logo.png", nextText: "not a png" }),
    );
    // 「这不是文本」和「读不了」分开报：前者换个工具就行，后者是真出了事。
    expect(failed.code).toBe("WORKSPACE_NOT_TEXT");
    expect(readFileSync(join(project, "logo.png")).byteLength).toBe(6);
  });

  it("读也读不出来——**不猜一种编码再试**", async () => {
    // 猜中了也只是碰巧，猜错了就是把文件写坏。
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    // 同一条判据，同一个码：**换个工具就行**，不是这台机器出了事。
    expect((await failure(() => reader.read({ path: "logo.png" }))).code).toBe(
      "WORKSPACE_NOT_TEXT",
    );
  });

  it("**坏字节不硬解成文本**，报的还是同一个码", async () => {
    /*
     * 一段 Latin-1、或者一个被截断的多字节序列：里面没有空字节，但它
     * 不是 UTF-8。`buf.toString("utf8")` 会把每个坏字节换成 U+FFFD 然后
     * 若无其事地交出去——**改坏的字节没法被发现**，模型照着一份被悄悄
     * 改过的内容去改文件。这句话是这个文件里按字节读那一段自己写下的，
     * 按文本读这一段当时没照做。
     */
    writeFileSync(join(project, "latin1.txt"), Buffer.from([0x68, 0x69, 0xff, 0xfe, 0x0a]));
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    expect((await failure(() => reader.read({ path: "latin1.txt" }))).code).toBe(
      "WORKSPACE_NOT_TEXT",
    );
  });

  it("**带空字节的也不算文本**，哪怕它解得开", async () => {
    /*
     * 空字节**是合法的 UTF-8**——只靠「解不解得开」判的话，一份带空
     * 字节的文件会被当成文本交出去。两道判据缺一不可：空字节挡的是
     * 二进制，解码失败挡的是别的编码。
     */
    writeFileSync(join(project, "nul.txt"), Buffer.from([0x68, 0x69, 0x00, 0x0a]));
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    expect((await failure(() => reader.read({ path: "nul.txt" }))).code).toBe("WORKSPACE_NOT_TEXT");
  });

  it("正常文本读得出来，中文也读得出来", async () => {
    writeFileSync(join(project, "zh.ts"), "export const a = 1;\n中文也行\n");
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    expect((await reader.read({ path: "zh.ts" })).text).toContain("中文也行");
  });
});

describe("写前必须先读", () => {
  it("没读过就零写入", async () => {
    // 没看过就写，等于凭记忆改文件。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build", requireObserved: true });
    const failed = await failure(() =>
      mutator.preparePatch({ path: "a.ts", nextText: "changed\n" }),
    );
    expect(failed.code).toBe("WORKSPACE_NOT_OBSERVED");
    // 「没读过」和「读的是旧版」要分得开——两句话指向两种不同的修法：
    // 前者是去读一遍，后者是有人在你之后改了它。
    expect(failed.message).toContain('Read "a.ts" before changing it');
    expect(failed.message).not.toContain("changed since it was read");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\ntwo\nthree\n");
  });

  it("读过就能改", async () => {
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    await reader.read({ path: "a.ts" });
    const mutator = runtime.createMutator({ rootRef, mode: "build", requireObserved: true });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "changed\n" });
    expect(plan.preview.hunks.length).toBeGreaterThan(0);
  });

  it("读过之后文件被别人改了，等于没读过", async () => {
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    await reader.read({ path: "a.ts" });
    writeFileSync(join(project, "a.ts"), "someone else was here\n");
    const mutator = runtime.createMutator({ rootRef, mode: "build", requireObserved: true });
    const failed = await failure(() =>
      mutator.preparePatch({ path: "a.ts", nextText: "changed\n" }),
    );
    expect(failed.code).toBe("WORKSPACE_NOT_OBSERVED");
    expect(failed.message).toContain("changed since it was read");
  });

  it("新建文件不用先读——还不存在的东西没什么可看的", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build", requireObserved: true });
    const plan = await mutator.preparePatch({ path: "new.ts", nextText: "fresh\n" });
    expect(plan.baseText).toBe("");
  });

  it("只取了一段行窗不算看过整份", async () => {
    // 调用方看到的不是整个文件，拿它当「看过了」就是骗自己。
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    await reader.read({ path: "a.ts", lines: { from: "head", take: 1 } });
    const mutator = runtime.createMutator({ rootRef, mode: "build", requireObserved: true });
    expect((await failure(() => mutator.preparePatch({ path: "a.ts", nextText: "x\n" }))).code).toBe(
      "WORKSPACE_NOT_OBSERVED",
    );
  });
});

describe("删除与移动走同一条链", () => {
  it("删一个文件，回执指到检查点，回退回得来", async () => {
    // 不是让模型去拼 `rm`：拼命令的话就绕过了预览和审批。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const receipt = await mutator.changePath({ path: "a.ts" }, await runtime.readClock());
    expect(receipt.to).toBeUndefined();
    expect(() => readFileSync(join(project, "a.ts"))).toThrow();

    const back = await mutator.rewind(receipt.checkpointId, await runtime.readClock());
    expect(back.restored).toContain("a.ts");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\ntwo\nthree\n");
  });

  it("挪一个文件，两头都进检查点", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const receipt = await mutator.changePath(
      { path: "a.ts", to: "sub/b.ts" },
      await runtime.readClock(),
    );
    expect(receipt.to).toBe("sub/b.ts");
    expect(readFileSync(join(project, "sub", "b.ts"), "utf8")).toBe("one\ntwo\nthree\n");

    // 回退把两头都还原：目标位置原来是空的，回退就该把它清掉。
    await mutator.rewind(receipt.checkpointId, await runtime.readClock());
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\ntwo\nthree\n");
    expect(() => readFileSync(join(project, "sub", "b.ts"))).toThrow();
  });

  it("挪过去那一头也要能写", async () => {
    // 只核来源的话，一次移动就成了往只读区域写东西的办法。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const now = await runtime.readClock();
    const failed = await failure(() =>
      mutator.changePath({ path: "a.ts", to: ".git/sneaky.ts" }, now),
    );
    expect(failed.code).toBe("ROOT_PATH_PROTECTED");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\ntwo\nthree\n");
  });

  it("plan 模式下删不动", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "plan" });
    const now = await runtime.readClock();
    const failed = await failure(() => mutator.changePath({ path: "a.ts" }, now));
    expect(failed.code).toBe("COMMAND_DENIED");
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe("one\ntwo\nthree\n");
  });

  it("不存在的路径删不动", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const now = await runtime.readClock();
    expect((await failure(() => mutator.changePath({ path: "nope.ts" }, now))).code).toBe(
      "PATCH_BASE_CHANGED",
    );
  });
});

describe("同一路径串行", () => {
  it("两笔同时写同一个文件，后一笔不会把前一笔盖掉", async () => {
    // 不排队的话，后一笔读到的基础内容是前一笔写之前的，于是它会把
    // 前一笔的改动整个盖掉，而两笔都报成功。
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const first = await mutator.preparePatch({ path: "a.ts", nextText: "first\n" });
    const second = await mutator.preparePatch({ path: "a.ts", nextText: "second\n" });
    const now = await runtime.readClock();

    const results = await Promise.allSettled([
      mutator.applyPatch(first, now),
      mutator.applyPatch(second, now),
    ]);
    // 一笔成，一笔因为基础内容变了而冲突——**不是两笔都报成功**。
    expect(results.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((one) => one.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason.code).toBe("PATCH_BASE_CHANGED");
  });
});
