import { createNodeHost } from "../src/node.js";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PolicyRule,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ALLOW_WRITES: PolicyRule[] = [
  { source: "user", effect: "allow", match: { what: "path" as const, under: [] } },
  { source: "user", effect: "allow", match: { what: "command" as const } },
];

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-mutate-"));
  store = mkdtempSync(join(tmpdir(), "prologue-mutate-store-"));
  writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
});

afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(options: { rules?: readonly PolicyRule[]; retain?: boolean; tiny?: boolean; wholeReadBytes?: number } = {}) {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    require: ["workspace.read", "workspace.write", "workspace.command"],
    rules: options.rules ?? ALLOW_WRITES,
    config: {
      workspace: { retainAllowedReviews: options.retain === true, ...(options.wholeReadBytes && { read: { wholeReadBytes: options.wholeReadBytes } }) },
      ...(options.tiny && { resource: { publish: { maxBytes: 32, maxChunkBytes: 32 } } }),
    },
  });
  const root = await runtime.workspace.authorize({ path: project });
  return { host, runtime, root, now: await runtime.readClock() };
}

const onDisk = (name = "a.ts"): string => readFileSync(join(project, name), "utf8");

/** 独立算一遍 SHA-256——**不用被测代码的那个实现**来验它自己。 */
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe.each(["write", "edit"] as const)("%s 的模型观察与真实磁盘一致", (name) => {
  it.each(["allow", "deny", "cancel", "conflict"] as const)("%s：只有完成写入才返回成功观察", async (decision) => {
    const { runtime, root } = await ready({ rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }] });
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const registration = runtime.systemTools.find(tool => tool.name === name)!.registration;
      const oldText = onDisk();
      const nextText = "export const a = 2;\n";
      let returned = false;
      const result = runner({ registration,
        args: name === "write" ? { path: "a.ts", text: nextText } : { path: "a.ts", find: oldText, replace: nextText },
        gate: { awaitApproval: async effect => {
          expect(returned).toBe(false);
          expect(onDisk()).toBe(oldText);
          if (decision === "cancel") return runtime.effects.cancel(effect.ref);
          if (decision === "conflict") writeFileSync(join(project, "a.ts"), "external change\n");
          await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: decision === "deny" ? "deny" : "allow" });
          return runtime.effects.get(effect.ref)!;
        } },
      }).then(text => { returned = true; return text; });
      if (decision === "allow") {
        const observation = await result;
        expect(onDisk()).toBe(nextText);
        expect(observation).toContain("Status: applied to disk after authorization.");
        expect(observation).toContain("approval was received through the host review while this tool waited");
        expect(observation).toContain("no approval pending");
        expect(observation).toContain("No tests were run by this tool.");
        expect(observation).toMatch(/checkpoint cp-/);
      } else {
        await expect(result).rejects.toMatchObject({ code: decision === "conflict" ? "PATCH_BASE_CHANGED" : "EFFECT_NOT_AUTHORIZED" });
        expect(returned).toBe(false);
        expect(onDisk()).toBe(decision === "conflict" ? "external change\n" : oldText);
      }
    } finally { await runtime.shutdown(); }
  });
  it("常驻策略放行不冒充收到用户的逐次批准", async () => {
    const { runtime, root } = await ready();
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const registration = runtime.systemTools.find(tool => tool.name === name)!.registration;
      const observation = await runner({ registration, args: name === "write"
        ? { path: "a.ts", text: "export const a = 2;\n" }
        : { path: "a.ts", find: "a = 1", replace: "a = 2" } });
      expect(onDisk()).toBe("export const a = 2;\n");
      expect(observation).toContain("permitted by the active host policy");
      expect(observation).not.toContain("approval was received");
    } finally { await runtime.shutdown(); }
  });
});

describe("explicit read windows", () => {
  it("numbers blanks and repeated lines only on the model surface, never guesses an edit", async () => {
    const body = "2 | real\nrepeat\n\nrepeat\n尾行\n";
    writeFileSync(join(project, "a.ts"), body);
    const { runtime, root } = await ready();
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const call = (name: string, args: Record<string, unknown>) => runner({
        registration: runtime.systemTools.find(t => t.name === name)!.registration, args: { path: "a.ts", ...args },
      });
      expect(await call("read", {})).toBe(body);
      expect(await call("read", { offset: 2 })).toBe("2 | repeat\n3 | \n4 | repeat\n5 | 尾行\n[lines 2–5 of 5]");
      expect(await call("read", { limit: 1 })).toBe("1 | 2 | real\n[lines 1–1 of 5]");
      expect(await call("read", { offset: 3, limit: 1 })).toBe("3 | \n[lines 3–3 of 5]");
      expect(await call("read", { offset: 6 })).toBe("[no lines of 5]");
      const raw = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      const before = await raw.read({ path: "a.ts" });
      const window = await raw.read({ path: "a.ts", lines: { from: "head", skip: 2, take: 2 } });
      expect(window).toMatchObject({ text: "\nrepeat", digest: before.digest });
      const copied = await failure(() => call("edit", { find: "4 | repeat\n5 | 尾行", replace: "wrong" }));
      expect(copied.message).toContain("Omit the displayed line numbers");
      const other = await failure(() => call("edit", { find: "4 | different", replace: "wrong" }));
      expect(other.message).not.toContain("Omit");
      expect(onDisk()).toBe(body);
      await call("edit", { find: "2 | real", replace: "literal" });
      expect(onDisk()).toBe("literal\nrepeat\n\nrepeat\n尾行\n");
    } finally { await runtime.shutdown(); }
  });

  it("C4 T2 uses file positions in a 3000-line unnumbered order log", async () => {
    const orders = Array.from({ length: 3000 }, (_, n) =>
      `2026-10-18T11:03:17Z payment received ORD-${String((n * 227 + 19) % 100000).padStart(5, "0")}`);
    writeFileSync(join(project, "orders.log"), orders.join("\n"));
    const { runtime, root } = await ready();
    try {
      const call = runtime.createSystemToolRunner(root.ref);
      const reply = await call({ registration: runtime.systemTools.find(t => t.name === "read")!.registration,
        args: { path: "orders.log", offset: 2395, limit: 15 } });
      expect(String(reply).split("\n")[5]).toBe("2400 | " + orders[2399]);
      expect(onDisk("orders.log")).toBe(orders.join("\n"));
    } finally { await runtime.shutdown(); }
  });
});

describe("edit 的替换串原样写入，多处命中报行号", () => {
  it("替换串里的 $& / $1 / $$ / $' / $` 一字不变落盘", async () => {
    const { runtime, root } = await ready();
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const edit = runtime.systemTools.find(tool => tool.name === "edit")!.registration;
      const replace = "const a = \"$& $1 $$ $' $`\";";
      await runner({ registration: edit, args: { path: "a.ts", find: "const a = 1;", replace } });
      expect(onDisk()).toBe(`export ${replace}\n`);
    } finally { await runtime.shutdown(); }
  });

  it("多处命中且未要 replaceAll：报出每一处的行号，磁盘不动", async () => {
    writeFileSync(join(project, "b.ts"), "x = 1;\ny = 2;\nx = 1;\n\nx = 1;\n");
    const { runtime, root } = await ready();
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const tool = (name: string) => runtime.systemTools.find(one => one.name === name)!.registration;
      await runner({ registration: tool("read"), args: { path: "b.ts" } });
      const error = await failure(() => runner({ registration: tool("edit"), args: { path: "b.ts", find: "x = 1;", replace: "x = $1;" } }));
      expect(error.code).toBe("TOOL_ARGUMENTS_INVALID");
      expect(error.message).toContain("appears 3 times, at lines 1, 3, 5");
      expect(onDisk("b.ts")).toBe("x = 1;\ny = 2;\nx = 1;\n\nx = 1;\n");
      await runner({ registration: tool("edit"), args: { path: "b.ts", find: "x = 1;", replace: "x = $$;", replaceAll: true } });
      expect(onDisk("b.ts")).toBe("x = $$;\ny = 2;\nx = $$;\n\nx = $$;\n");
    } finally { await runtime.shutdown(); }
  });
});

describe("工作区整读与截断", () => {
  it("returns the entire file by default, without a product-selected preview limit", async () => {
    const { runtime, root } = await ready();
    try {
      const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      for (const kib of [96, 192, 256, 512, 1024]) {
        const path = `large-${kib}.txt`;
        const body = "文".repeat(kib * 256) + "x".repeat(kib * 256 - 4) + "📎";
        expect(Buffer.byteLength(body)).toBe(kib * 1024);
        writeFileSync(join(project, path), body);
        const result = await reader.read({ path });
        expect(result.truncated).toBe(false);
        expect(result.text).toBe(body);
      }
    } finally { await runtime.shutdown(); }
  });

  it("a caller may select a preview without changing the identity used for editing", async () => {
    const { runtime, root } = await ready({ wholeReadBytes: 256 * 1024 });
    try {
      const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      const over = "one\r\n" + "x".repeat(256 * 1024 - 4) + "\n";
      writeFileSync(join(project, "over.txt"), over);
      const cut = await reader.read({ path: "over.txt" });
      expect(cut).toMatchObject({ truncated: true, text: "one\r", totalLines: 2, window: { firstLine: 1, lastLine: 1 } });
      const whole = await reader.read({ path: "over.txt", forEdit: true });
      expect(whole.text).toBe(over);
      expect(whole.digest).toBe(cut.digest);
    } finally { await runtime.shutdown(); }
  });

  it("a byte cut preserves a real replacement character and never returns half the next code point", async () => {
    const { runtime, root } = await ready({ wholeReadBytes: 6 });
    try {
      writeFileSync(join(project, "unicode.txt"), "xx\uFFFD📎\nsecond");
      const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      const head = await reader.read({ path: "unicode.txt" });
      expect(head).toMatchObject({ text: "xx\uFFFD", truncated: true, totalLines: 2, window: { firstLine: 1, lastLine: 1 } });
    } finally { await runtime.shutdown(); }
  });
  it("selects lines and edits past the old file limit, with one digest even across UTF-8 chunks", async () => {
    const { runtime, root, host } = await ready();
    try {
      const path = "body.md";
      const first = "x".repeat(1024 * 1024 - 1) + "📎";
      const middle = Array.from({ length: 3100 }, (_, i) => `${i}.${"文".repeat(160)}\r`);
      const body = [first, ...middle, "last 🎵", ""].join("\n");
      writeFileSync(join(project, path), body);
      const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      const digest = sha256(body);
      const lines = { from: "tail", take: 1 } as const;
      expect(await host.readFile({ rootRef: root.ref, path, lines })).toMatchObject({
        text: "last 🎵", digest, range: { firstLine: 3102, lastLine: 3102, totalLines: 3102, truncated: true },
      });
      expect(await reader.read({ path, lines })).toEqual({
        path, text: "last 🎵", digest, truncated: true, totalLines: 3102,
        window: { firstLine: 3102, lastLine: 3102 },
      });
      const span = await reader.read({ path, lines: { from: "head", skip: 1, take: 3000 } });
      expect(span.window).toEqual({ firstLine: 2, lastLine: 3001 });
      expect(span.text).toBe(middle.slice(0, 3000).join("\n"));
      expect(span.digest).toBe(digest);
      const tail = await reader.read({ path, lines: { from: "tail", skip: 1, take: 3000 } });
      expect(tail.text).toBe(middle.slice(-3000).join("\n"));
      expect(tail.digest).toBe(digest);
      expect((await reader.read({ path })).text).toBe(body);
      const runner = runtime.createSystemToolRunner(root.ref);
      const edit = runtime.systemTools.find(one => one.name === "edit")!.registration;
      expect(await runner({ registration: edit, args: { path, find: "last 🎵", replace: "complete" } })).toContain("Status: applied to disk");
      expect(onDisk(path)).toBe(body.replace("last 🎵", "complete"));
    } finally { await runtime.shutdown(); }
  });

  it("validates omitted bytes too and honors an explicit Host ceiling even below 64 KiB", async () => {
    const { runtime, root, host } = await ready();
    try {
      const path = "body.md";
      const lines = { from: "head", take: 1 } as const;
      writeFileSync(join(project, path), Buffer.concat([Buffer.from("intro\n"), Buffer.alloc(2500000, 97), Buffer.from([0xed, 0xa0])]));
      await expect(host.readFile({ rootRef: root.ref, path, lines })).rejects.toMatchObject({ code: "WORKSPACE_NOT_TEXT" });
      writeFileSync(join(project, path), "xx📎\nnext\n");
      await expect(host.readFile({ rootRef: root.ref, path, maxBytes: 2 })).rejects.toMatchObject({ code: "WORKSPACE_TOO_LARGE" });
      expect(await host.readFile({ rootRef: root.ref, path, previewBytes: 5 })).toMatchObject({
        text: "xx", range: { firstLine: 1, lastLine: 1, totalLines: 2, truncated: true },
      });
    } finally { await runtime.shutdown(); }
  });

  it("allows a first-line retry even if the first character did not fit the selected preview", async () => {
    const { runtime, root } = await ready({ wholeReadBytes: 1 });
    try {
      const path = "unicode.txt";
      writeFileSync(join(project, path), "📎\n" + "tail\n".repeat(440));
      const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
      expect(await reader.read({ path })).toMatchObject({
        text: "", truncated: true, totalLines: 441, window: { firstLine: 1, lastLine: 0, partialFirstLine: true },
      });
      const run = runtime.createSystemToolRunner(root.ref);
      const registration = runtime.systemTools.find(one => one.name === "read")!.registration;
      expect(await run({ registration, args: { path } })).toContain("first line incomplete; use offset=1");
      const retry = String(await run({ registration, args: { path, offset: 1 } }));
      expect(retry.startsWith("1 | 📎")).toBe(true);
      expect(retry.endsWith("441 | tail\n[lines 1–441 of 441]")).toBe(true);
    } finally { await runtime.shutdown(); }
  });

  it("W-03：整读交前段并标明截断；行窗按所需行数；按行窗读得到任意一段；edit 照样能改", async () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `/* padding ${index + 1} */`);
    writeFileSync(join(project, "styles.ts"), `${lines.join("\n")}\n.coding-tool-state[data-tone=unknown] { color: amber; }\n`);
    const { runtime, root } = await ready({ wholeReadBytes: 64 * 1024 });
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const tool = (name: string) => runtime.systemTools.find(one => one.name === name)!.registration;
      const head = String(await runner({ registration: tool("read"), args: { path: "styles.ts" } }));
      expect(head.startsWith("/* padding 1 */\n/* padding 2 */\n")).toBe(true);
      expect(head).toMatch(/\n\[truncated, totalLines=6001: lines 1–\d+ shown; pass offset and limit to read the rest\]$/);
      expect(Buffer.byteLength(head)).toBeLessThan(64 * 1024 + 200);
      const wide = String(await runner({ registration: tool("read"), args: { path: "styles.ts", offset: 1, limit: 2500 } }));
      expect(wide.endsWith("/* padding 2500 */\n[lines 1–2500 of 6001]")).toBe(true);
      const window = await runner({ registration: tool("read"), args: { path: "styles.ts", offset: 5999, limit: 5 } });
      expect(window).toBe("5999 | /* padding 5999 */\n6000 | /* padding 6000 */\n6001 | .coding-tool-state[data-tone=unknown] { color: amber; }\n[lines 5999–6001 of 6001]");
      const observation = await runner({ registration: tool("edit"), args: {
        path: "styles.ts",
        find: ".coding-tool-state[data-tone=unknown] { color: amber; }",
        replace: ".coding-tool-state[data-tone=retry] { color: gray; }\n.coding-tool-state[data-tone=unknown] { color: amber; }",
      } });
      expect(observation).toContain("Status: applied to disk");
      expect(onDisk("styles.ts").endsWith("/* padding 6000 */\n.coding-tool-state[data-tone=retry] { color: gray; }\n.coding-tool-state[data-tone=unknown] { color: amber; }\n")).toBe(true);
    } finally { await runtime.shutdown(); }
  });
});

// 真实 Host 证据：真实磁盘、真实写入、真实进程。
describe("真实 Host 上的补丁", () => {
  it("W-04：无变化的补丁算成功——模型的 write / edit 答「没变」、零写入零检查点；preparePatch 交回没有改动块的计划", async () => {
    const { runtime, root } = await ready({ rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }] });
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const tool = (name: string) => runtime.systemTools.find(one => one.name === name)!.registration;
      let asked = 0;
      const gate = { awaitApproval: async (effect: { ref: Parameters<typeof runtime.effects.cancel>[0] }) => {
        asked += 1;
        return runtime.effects.cancel(effect.ref);
      } };
      await runner({ registration: tool("read"), args: { path: "a.ts" } });
      const wrote = await runner({ registration: tool("write"), args: { path: "a.ts", text: "export const a = 1;\n" }, gate });
      expect(wrote).toContain("unchanged a.ts");
      const edited = await runner({ registration: tool("edit"), args: { path: "a.ts", find: "a = 1", replace: "a = 1" }, gate });
      expect(edited).toContain("unchanged a.ts");
      expect(asked).toBe(0);
      expect(onDisk()).toBe("export const a = 1;\n");
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      expect(await mutator.checkpoints()).toEqual([]);
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 1;\n" });
      expect(plan.preview.hunks).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("W-04：无变化的计划直接送 applyPatch 照样走链成功——回执、检查点都是真的，盘上不变", async () => {
    const { runtime, root, now } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 1;\n" });
      const receipt = await mutator.applyPatch(plan, now);
      expect(receipt.digest).toBe(sha256("export const a = 1;\n"));
      expect((await mutator.checkpoints()).map((one) => one.checkpointId)).toContain(receipt.checkpointId);
      expect(onDisk()).toBe("export const a = 1;\n");
    } finally { await runtime.shutdown(); }
  });

  it("准备阶段磁盘写入为零，Diff 可见", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });

    // **统一 diff**：带块头和上下文，不是一份整文件。
    expect(plan.preview.hunks).toHaveLength(1);
    expect(plan.preview.hunks[0]?.lines).toEqual([
      "-export const a = 1;",
      "+export const a = 2;",
      " ",
    ]);
    expect(plan.preview.text).toContain("@@ -1,");
    // 只准备，没写。
    expect(onDisk()).toBe("export const a = 1;\n");
    await runtime.shutdown();
  });

  it("批准之后真的改到磁盘，回执指到检查点", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });
    const receipt = await mutator.applyPatch(plan, now);

    expect(onDisk()).toBe("export const a = 2;\n");
    expect(receipt.checkpointId.length).toBeGreaterThan(0);
    expect(receipt.byteLength).toBe(new TextEncoder().encode("export const a = 2;\n").byteLength);
    await runtime.shutdown();
  });

  /*
   * 修订身份。
   *
   * 「这份文档存到哪一版了」必须是一条 **Host 事实**，不能由 JS 自己
   * 对手里那个字符串算——那会经过一次编解码往返，就不是对盘上字节的
   * 断言了。所以这一条盯三件事：
   *
   *   1. 读到的摘要**就是那些字节的 SHA-256**（用独立算的值比）；
   *   2. 写入回执给的是**写完之后**那一版，不是写之前那一版；
   *   3. 写完再读一次，摘要和回执**对得上**——两头同一个算法。
   */
  it("读取和写入两头都给得出修订，而且对得上", async () => {
    const { host, runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });

    const before = await host.readFile({ rootRef: root.ref, path: "a.ts" });
    expect(before.digest).toBe(sha256("export const a = 1;\n"));

    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });
    const receipt = await mutator.applyPatch(plan, now);
    expect(receipt.digest).toBe(sha256("export const a = 2;\n"));
    // **不是写之前那一版。** 这一条防的是把 baseText 的摘要当结果发出去。
    expect(receipt.digest).not.toBe(before.digest);

    const after = await host.readFile({ rootRef: root.ref, path: "a.ts" });
    expect(after.digest).toBe(receipt.digest);
    await runtime.shutdown();
  });

  it("新建文件时基础内容是空串——那就是「新建」", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "new.ts", nextText: "export const b = 1;\n" });
    expect(plan.baseText).toBe("");
    await runtime.shutdown();
  });

  it("拒绝时零写入", async () => {
    // 只允许命令，改这条路径被一条拒绝挡住。
    const { runtime, root, now } = await ready({
      rules: [
        { source: "user", effect: "allow", match: { what: "command" as const } },
        { source: "user", effect: "deny", match: { what: "path" as const, under: ["a.ts"] } },
      ],
    });
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "changed\n" });
    const error = await failure(() => mutator.applyPatch(plan, now));

    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe("export const a = 1;\n");
    await runtime.shutdown();
  });

  it("基础内容变了就冲突，不覆盖——不做谁后写谁赢", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "from agent\n" });

    // 准备之后，人手改了同一个文件。
    writeFileSync(join(project, "a.ts"), "edited by hand\n");

    const error = await failure(() => mutator.applyPatch(plan, now));
    expect(error.code).toBe("PATCH_BASE_CHANGED");
    // 磁盘上是人手改的那份，Agent 没盖掉它。
    expect(onDisk()).toBe("edited by hand\n");
    await runtime.shutdown();
  });

  it("新建文件：基础是空，应用之后文件出现", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "src/new.ts", nextText: "export const n = 1;\n" });
    expect(plan.baseText).toBe("");
    await mutator.applyPatch(plan, now);
    expect(onDisk("src/new.ts")).toContain("export const n = 1;");
    await runtime.shutdown();
  });

  it("改文件不改它的权限：可执行的脚本改完、回退后仍可执行；新文件是普通权限", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const script = join(project, "run.sh");
    writeFileSync(script, "#!/bin/sh\necho 1\n");
    chmodSync(script, 0o755);
    const edited = await mutator.applyPatch(await mutator.preparePatch({ path: "run.sh", nextText: "#!/bin/sh\necho 2\n" }), now);
    expect(readFileSync(script, "utf8")).toBe("#!/bin/sh\necho 2\n");
    expect(statSync(script).mode & 0o777).toBe(0o755);
    await mutator.rewind(edited.checkpointId, now);
    expect(readFileSync(script, "utf8")).toBe("#!/bin/sh\necho 1\n");
    expect(statSync(script).mode & 0o777).toBe(0o755);
    await mutator.applyPatch(await mutator.preparePatch({ path: "fresh.ts", nextText: "export {};\n" }), now);
    const umask = process.umask();
    expect(statSync(join(project, "fresh.ts")).mode & 0o777).toBe(0o666 & ~umask);
    await runtime.shutdown();
  });

  it("按检查点回退能把内容还原", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });
    const receipt = await mutator.applyPatch(plan, now);
    expect(onDisk()).toContain("a = 2");

    const rewound = await mutator.rewind(receipt.checkpointId, now);
    expect(rewound.restored).toEqual(["a.ts"]);
    expect(onDisk()).toBe("export const a = 1;\n");
    await runtime.shutdown();
  });

  it("同一次提案派不出两次——派出栅栏", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });
    await mutator.applyPatch(plan, now);
    const error = await failure(() => mutator.applyPatch(plan, now));
    expect(error.code).toBe("EFFECT_ALREADY_DISPATCHED");
    await runtime.shutdown();
  });

  it("plan 模式下写文件次数为零——连提案都不准备", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "plan" });
    const error = await failure(() => mutator.preparePatch({ path: "a.ts", nextText: "x\n" }));
    expect(error.code).toBe("COMMAND_DENIED");
    expect(onDisk()).toBe("export const a = 1;\n");
    await runtime.shutdown();
  });
});

describe("按最终决定发布工作区审阅", () => {
  it.each([true, false])("放行的写入和命令都能执行，按 App 选择保留材料 %s", async retain => {
    const { runtime, root, now } = await ready({ retain });
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const patch = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });
      const start = runtime.resources.storedBytes;
      expect(patch.preview.text).toContain("+export const a = 2;");
      expect(runtime.resources.storedBytes).toBe(start);
      const written = await mutator.applyPatch(patch, now);
      expect(written.checkpointId).toBeTruthy();
      const cmd = mutator.prepareCommand({ executable: "echo", argv: ["finish"] });
      expect((await mutator.runCommand(cmd, now)).stdout.trim()).toBe("finish");
      const effects = (await runtime.effects.readRecovery()).effects;
      expect(effects).toHaveLength(2);
      expect(effects.every(item => item.state === "completed")).toBe(true);
      expect(effects.filter(item => item.proposal.reviewRef)).toHaveLength(retain ? 2 : 0);
      if (retain) expect(runtime.resources.storedBytes).toBeGreaterThan(start);
      else expect(runtime.resources.storedBytes).toBe(start);
      expect(onDisk()).toBe("export const a = 2;\n");
    } finally { await runtime.shutdown(); }
  });

  it("直写不依赖审阅容量，需要审批时材料超限不会待批或写入", async () => {
    const { runtime, root, now } = await ready({ tiny: true });
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const edit = await mutator.preparePatch({ path: "a.ts", nextText: "a direct change" });
      await mutator.applyPatch(edit, now);
      const proposed = await mutator.preparePatch({ path: "a.ts", nextText: "requires review" });
      await expect(mutator.applyPatch(proposed, now, { restrict: "ask" })).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
      expect(runtime.effects.find(proposed.fingerprint)).toBeUndefined();
      expect(await runtime.restorePendings()).toEqual([]);
      expect(runtime.resources.storedBytes).toBe(0);
      expect(onDisk()).toBe("a direct change");
    } finally { await runtime.shutdown(); }
  });

  it("拒绝不发布，外层加严到待批时才发布一次，同键重试复用原件", async () => {
    const { runtime, root, now } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const blocked = await mutator.preparePatch({ path: "a.ts", nextText: "denied" });
      await expect(mutator.applyPatch(blocked, now, { restrict: "deny" })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(runtime.resources.storedBytes).toBe(0);
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "approved separately" });
      const ask = () => mutator.applyPatch(plan, now, { restrict: "ask" });
      await expect(ask()).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      const original = runtime.effects.find(plan.fingerprint)!;
      expect(original.proposal.reviewRef).toBeDefined();
      const bytes = runtime.resources.storedBytes;
      expect(bytes).toBeGreaterThan(0);
      await expect(ask()).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(runtime.effects.find(plan.fingerprint)?.proposal.reviewRef).toEqual(original.proposal.reviewRef);
      expect(runtime.resources.storedBytes).toBe(bytes);
      await runtime.effects.answer(original.pending!.ref, { kind: "effect-approval", answer: "allow" });
      await ask();
      expect(runtime.resources.storedBytes).toBe(bytes);
      expect(onDisk()).toBe("approved separately");
    } finally { await runtime.shutdown(); }
  });

  it.each(["waiting", "retry"])("撤回常驻允许后不沿用旧授权，原计划能带审阅重新待批 %s", async stage => {
    const actual = createNodeHost({ storageRoot: store });
    const match = { what: "path" as const, under: ["a.ts"] };
    let entered!: () => void, release!: () => void;
    const held = new Promise<void>(resolve => { entered = resolve; });
    const resumed = new Promise<void>(resolve => { release = resolve; });
    let first = true;
    const runtime = await createRuntime({
      app: APP, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
      host: { ...actual, async acquireLease(input) {
        if (first) {
          first = false;
          entered();
          await resumed;
          if (stage === "retry") throw new Error("lease unavailable");
        }
        return actual.acquireLease(input);
      } },
    });
    try {
      const root = await runtime.workspace.authorize({ path: project });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "after explicit approval" });
      runtime.effects.remember({ source: "user", effect: "allow", standing: true, match });
      const now = await runtime.readClock();
      const write = () => mutator.applyPatch(plan, now);
      const pending = write();
      await held;
      expect(runtime.effects.find(plan.fingerprint)?.state).toBe("authorized");
      expect(runtime.effects.forget(match)).toBe(1);
      release();
      if (stage === "retry") await expect(pending).rejects.toThrow("lease unavailable");
      else await expect(pending).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(onDisk()).toBe("export const a = 1;\n");
      await expect(write()).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      const ask = runtime.effects.find(plan.fingerprint)!;
      expect(ask.state).toBe("awaiting-approval");
      expect(ask.proposal.reviewRef).toBeDefined();
      expect((await runtime.effects.inspectDispatch(ask.ref)).state).toBe("not-dispatched");
      expect(onDisk()).toBe("export const a = 1;\n");
      await runtime.effects.answer(ask.pending!.ref, { kind: "effect-approval", answer: "allow" });
      await write();
      expect(onDisk()).toBe("after explicit approval");
    } finally { release(); await runtime.shutdown(); }
  });

  it("审批回调不能将另一条已授权操作交给写入器", async () => {
    const { runtime, root, now } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const draft = async (nextText: string) => mutator.preparePatch({ path: "a.ts", nextText });
      const a = await draft("a");
      await expect(mutator.applyPatch(a, now, { restrict: "ask" })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      await runtime.effects.answer(runtime.effects.find(a.fingerprint)!.pending!.ref, { kind: "effect-approval", answer: "allow" });
      const b = await draft("b");
      await expect(mutator.applyPatch(b, now, {
        restrict: "ask", awaitApproval: async () => runtime.effects.find(a.fingerprint)!,
      })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(onDisk()).toBe("export const a = 1;\n");
      expect((await runtime.effects.inspectDispatch(runtime.effects.find(a.fingerprint)!.ref)).state).toBe("not-dispatched");
      expect(runtime.effects.find(b.fingerprint)?.state).toBe("awaiting-approval");
      await mutator.applyPatch(a, now, { restrict: "ask" });
      expect(onDisk()).toBe("a");
    } finally { await runtime.shutdown(); }
  });

  it("原计划不能跨写入器或 Run 提交，待批时换 Run 也不能执行", async () => {
    const { runtime, root, now } = await ready();
    try {
      let run = "one";
      const make = () => runtime.createMutator({ rootRef: root.ref, mode: "build", runId: () => run });
      const mutator = make();
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "a" });
      await expect(make().applyPatch(plan, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      run = "two";
      await expect(mutator.applyPatch(plan, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect((await runtime.effects.readRecovery()).effects).toHaveLength(0);
      run = "one";
      await expect(mutator.applyPatch(plan, now, {
        restrict: "ask", awaitApproval: async waiting => {
          await runtime.effects.answer(waiting.pending!.ref, { kind: "effect-approval", answer: "allow" });
          run = "two";
          return runtime.effects.get(waiting.ref)!;
        },
      })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(onDisk()).toBe("export const a = 1;\n");
      expect((await runtime.effects.inspectDispatch((await runtime.effects.readRecovery()).effects[0]!.ref)).state).toBe("not-dispatched");
    } finally { await runtime.shutdown(); }
  });

  it.each(["refused", "committed", "cancelled", "concurrent"])("审阅与待批之间的交错 %s", async scenario => {
    const actual = createNodeHost({ storageRoot: store });
    const original = actual.storage.commitGuarded!.bind(actual.storage);
    const batch = actual.storage.commitBatch.bind(actual.storage);
    const signal = new AbortController();
    let published = 0, attempted = 0;
    actual.storage.commitBatch = async items => {
      const result = await batch(items);
      if (items.some(item => item.kind.includes("published-resource"))) {
        published++;
        if (scenario === "cancelled" && published === 1) signal.abort();
      }
      return result;
    };
    actual.storage.commitGuarded = async (items, check) => {
      if (items.some(item => item.kind.endsWith("effects")) && ++attempted === 1) {
        if (scenario === "refused") throw new Error("host refused before commit");
        if (scenario === "committed") {
          await original(items, check);
          throw new Error("commit acknowledgment lost");
        }
      }
      return original(items, check);
    };
    const runtime = await createRuntime({
      app: APP, host: actual, preset: "local-agent", posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: project });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "review once" });
      const now = await runtime.readClock();
      const start = runtime.resources.storedBytes;
      const submit = (abort?: AbortSignal) => mutator.applyPatch(plan, now, undefined, abort);
      const wait = () => expect(submit()).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      if (scenario === "cancelled" || scenario === "refused") {
        if (scenario === "cancelled") await expect(submit(signal.signal)).rejects.toMatchObject({ code: "CANCELLED" });
        else await expect(submit()).rejects.toThrow("host refused before commit");
        expect(runtime.resources.storedBytes).toBe(start);
        expect(await runtime.restorePendings()).toHaveLength(0);
        await wait();
      } else if (scenario === "concurrent") await Promise.all([wait(), wait(), wait()]);
      else await wait();
      await wait();
      expect(published).toBe(scenario === "cancelled" || scenario === "refused" ? 2 : 1);
      expect(attempted).toBe(scenario === "refused" ? 2 : 1);
      expect(await runtime.restorePendings()).toHaveLength(1);
      expect(onDisk()).toBe("export const a = 1;\n");
    } finally { await runtime.shutdown(); }
    const { runtime: reopened } = await ready();
    try {
      expect(await reopened.restorePendings()).toHaveLength(1);
      const records = (await reopened.effects.readRecovery()).effects;
      expect(records).toHaveLength(1);
      expect(records[0]!.state).toBe("awaiting-approval");
      const content = await reopened.resources.readChunk(records[0]!.proposal.reviewRef!, 0);
      expect(JSON.parse(new TextDecoder().decode(content.bytes))).toMatchObject({ path: "a.ts", nextText: "review once" });
    } finally { await reopened.shutdown(); }
  });

  it("自动记住前台批准不授权同参数的后台、跨 Run 后台和交互执行", async () => {
    const { runtime, root, now } = await ready({ rules: [{ source: "user", effect: "ask", match: { what: "command" } }] });
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const make = () => mutator.prepareCommand({ executable: "echo", argv: ["hello"] });
      const original = make();
      await expect(mutator.runCommand(original, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      const first = (await runtime.effects.readRecovery()).effects[0]!;
      await runtime.effects.answer(first.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
      expect((await mutator.runCommand(original, now)).stdout.trim()).toBe("hello");
      await expect(mutator.startBackground(make(), now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      await expect(mutator.startBackground(make(), now, { outlive: true })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      await expect(mutator.openInteractive(make(), now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      const reviews = await Promise.all((await runtime.effects.readRecovery()).effects.filter(one => one.state === "awaiting-approval").map(async one => {
        const held = await runtime.resources.readChunk(one.proposal.reviewRef!, 0);
        return JSON.parse(new TextDecoder().decode(held.bytes)) as { background?: true; outlivesRun?: true; interactive?: true };
      }));
      expect(reviews).toHaveLength(3);
      expect(reviews.filter(one => one.background && !one.outlivesRun)).toHaveLength(1);
      expect(reviews.filter(one => one.background && one.outlivesRun)).toHaveLength(1);
      expect(reviews.filter(one => one.interactive && !one.background)).toHaveLength(1);
      await expect(mutator.openInteractive(original, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    } finally { await runtime.shutdown(); }
  });

  it("已有的 Session 和 Run 归属不能被上层覆盖，批准后取消也不会留下可复用批准", async () => {
    const { runtime, root, now } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build", sessionId: "first", runId: () => "run" });
      const plan = await mutator.preparePatch({ path: "a.ts", nextText: "proposed" });
      for (const origin of [{ session: "second" }, { run: "other" }]) {
        await expect(mutator.applyPatch(plan, now, { restrict: "ask", origin })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      }
      expect(await runtime.restorePendings()).toEqual([]);
      const abort = new AbortController();
      await expect(mutator.applyPatch(plan, now, {
        restrict: "ask", awaitApproval: async waiting => {
          await runtime.effects.answer(waiting.pending!.ref, { kind: "effect-approval", answer: "allow" });
          abort.abort();
          return runtime.effects.get(waiting.ref)!;
        },
      }, abort.signal)).rejects.toMatchObject({ code: "CANCELLED" });
      const [entry] = (await runtime.effects.readRecovery({ session: "first" })).effects;
      expect(entry?.state).toBe("cancelled");
      expect((await runtime.effects.inspectDispatch(entry!.ref)).state).toBe("not-dispatched");
      await expect(mutator.applyPatch(plan, now, { restrict: "ask" })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(onDisk()).toBe("export const a = 1;\n");
    } finally { await runtime.shutdown(); }
  });

  it("只能应用原写入器核验过的原计划，不能在准备完成后替换内容", async () => {
    const { runtime, root, now } = await ready();
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const proposal = await mutator.preparePatch({ path: "a.ts", nextText: "approved" });
      await expect(mutator.applyPatch({ ...proposal, nextText: "changed" }, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(onDisk()).toBe("export const a = 1;\n");
      const cmd = mutator.prepareCommand({ executable: "echo", argv: ["x"] });
      await expect(mutator.runCommand({ ...cmd, argv: ["y"] }, now)).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect((await runtime.effects.readRecovery()).effects).toHaveLength(0);
    } finally { await runtime.shutdown(); }
  });
});

describe("真实 Host 上的命令", () => {
  it("executable + argv 真的跑起来，输出回到回执", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "echo", argv: ["hello", "prologue"] });
    const receipt = await mutator.runCommand(plan, now);

    expect(receipt.exitCode).toBe(0);
    expect(receipt.stdout.trim()).toBe("hello prologue");
    expect(receipt.timedOut).toBe(false);
    await runtime.shutdown();
  });

  it("失败的命令也回到同一个回执——退出码不是产品结论", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "false", argv: [] });
    const receipt = await mutator.runCommand(plan, now);
    // 非零退出是执行事实，不是异常。
    expect(receipt.exitCode).not.toBe(0);
    await runtime.shutdown();
  });

  it("不接受 shell 字符串", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    for (const bad of ["echo hi && rm -rf /", "ls | wc -l", "echo $HOME"]) {
      const error = (() => {
        try {
          mutator.prepareCommand({ executable: bad });
        } catch (caught) {
          return caught as PrologueError;
        }
        throw new Error("Expected this to fail.");
      })();
      expect(error.code, bad).toBe("COMMAND_DENIED");
    }
    await runtime.shutdown();
  });

  it("危险命令在任何档位下都拒", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "rm", argv: ["-rf", "/"] });
    const error = await failure(() => mutator.runCommand(plan, now));
    expect(["COMMAND_DENIED", "EFFECT_NOT_AUTHORIZED"]).toContain(error.code);
    await runtime.shutdown();
  });

  it("环境变量白名单之外的不透传", async () => {
    process.env.PROLOGUE_SECRET_PROBE = "must-not-leak";
    try {
      const { runtime, root, now } = await ready();
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = mutator.prepareCommand({ executable: "env", argv: [] });
      const receipt = await mutator.runCommand(plan, now);
      // 白名单里只有 PATH/HOME/LANG/TZ——那个探针变量不该出现。
      expect(receipt.stdout).not.toContain("must-not-leak");
      await runtime.shutdown();
    } finally {
      delete process.env.PROLOGUE_SECRET_PROBE;
    }
  });

  it("W-05：工作区和单条命令的长期限在审批前有一致的可存值", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }),
      preset: "local-agent", posture: { sandbox: "workspace-write" }, rules: ALLOW_WRITES,
      config: { workspace: { commandTimeoutMs: Infinity } } });
    try {
      const at = await runtime.workspace.authorize({ path: project });
      const mutator = runtime.createMutator({ rootRef: at.ref, mode: "build" });
      for (const [index, override] of [{}, { timeoutMs: Infinity }, { timeoutMs: 3_000_000_000 }].entries()) {
        const plan = mutator.prepareCommand({ executable: "node", argv: ["-e", "console.log('ready')"],
          operationKey: "requested-" + index, ...override });
        expect(JSON.parse(JSON.stringify(plan)).timeoutMs).toBe(override.timeoutMs === 3_000_000_000 ? 3_000_000_000 : Number.MAX_SAFE_INTEGER);
        const result = await mutator.runCommand(plan, await runtime.readClock());
        expect(result).toMatchObject({ timedOut: false, exitCode: 0, stdout: "ready\n" });
      }
    } finally { await runtime.shutdown(); }
  });

  it("W-05：命令没有默认业务时限，`config.workspace.commandTimeoutMs` 改得了", async () => {
    const { runtime, root } = await ready();
    try {
      const plan = runtime.createMutator({ rootRef: root.ref, mode: "build" }).prepareCommand({ executable: "node", argv: ["-v"] });
      expect(plan.timeoutMs).toBe(Number.MAX_SAFE_INTEGER);
    } finally { await runtime.shutdown(); }
    const configured = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ALLOW_WRITES,
      config: { workspace: { commandTimeoutMs: 150 } },
    });
    try {
      const at = await configured.workspace.authorize({ path: project });
      const mutator = configured.createMutator({ rootRef: at.ref, mode: "build" });
      const plan = mutator.prepareCommand({ executable: "sleep", argv: ["5"] });
      expect(plan.timeoutMs).toBe(150);
      const receipt = await mutator.runCommand(plan, await configured.readClock());
      expect(receipt.timedOut).toBe(true);
    } finally { await configured.shutdown(); }
  });

  it("超时有明确终态，不写成失败或成功", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "sleep", argv: ["5"], timeoutMs: 150 });
    const receipt = await mutator.runCommand(plan, now);
    expect(receipt.timedOut).toBe(true);
    expect(receipt.exitCode).toBeUndefined();
    await runtime.shutdown();
  });

  it("read-only（plan）模式下没点名的命令次数为零", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "plan" });
    const error = (() => {
      try {
        mutator.prepareCommand({ executable: "echo", argv: ["x"] });
      } catch (caught) {
        return caught as PrologueError;
      }
      throw new Error("Expected this to fail.");
    })();
    expect(error.code).toBe("COMMAND_DENIED");
    await runtime.shutdown();
  });
});

describe("调用归属落到真磁盘上（BL-162）", () => {
  const STAMPED = {
    session: "s-live",
    run: "r-live",
    toolCall: "tc-1",
    modelCall: "mc-1",
    step: { board: "b-1", node: "n-1", generation: 3 },
  };

  it("BL162-50 **写的待批记着门给的 toolCall、modelCall、step，读回来一项不少；没给的一项也不编**", async () => {
    const { runtime, root } = await ready({ rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }] });
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const registration = runtime.systemTools.find(tool => tool.name === "write")!.registration;
      const kept: { pending?: unknown; effect?: unknown; restored?: unknown }[] = [];
      for (const [name, origin] of [["n1.md", STAMPED], ["n2.md", { session: "s-live", run: "r-live" }]] as const) {
        await runner({ registration, args: { path: name, text: "hello\n" }, gate: { origin, awaitApproval: async effect => {
          // `restorePendings` 读的是 Host 存储上的那份账：归属要真的序列化过一遍才出现在这里。
          const back = (await runtime.restorePendings()).find(one => one.ref.id === effect.pending!.ref.id);
          kept.push({ pending: effect.pending!.origin, effect: effect.proposal.origin, restored: back?.origin });
          await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
          return runtime.effects.get(effect.ref)!;
        } } });
      }
      expect(kept[0]).toStrictEqual({ pending: STAMPED, effect: STAMPED, restored: STAMPED });
      const plain = { session: "s-live", run: "r-live" };
      expect(kept[1]).toStrictEqual({ pending: plain, effect: plain, restored: plain });
      expect(onDisk("n1.md")).toBe("hello\n");
    } finally { await runtime.shutdown(); }
  });
});

describe("apply_patch on a real Node Host", () => {
  const first = { path: "a.ts", edits: [{ find: "1;", replace: "2;" }, { find: "const a", replace: "const b" }] };
  const last = { path: "b.ts", edits: [{ find: "tail", replace: "last" }] };
  const original = "export const a = 1;\n";
  const rules: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: [] } }];
  it.each([
    { path: "b.ts", edits: [{ find: "wrong", replace: "x" }] },
    { path: "b.ts", edits: [{ find: "tail", replace: "x" }, { find: "ail", replace: "y" }] },
    { path: "b.ts", edits: [{ find: "tail", replace: "new" }, { find: "new", replace: "y" }] },
    { path: "b.ts", edits: [{ find: "", replace: "x" }] },
    { path: "./a.ts", edits: [{ find: "1;", replace: "x" }] },
    { path: ".env", edits: [{ find: "x", replace: "y" }] },
    { path: "b.ts", edits: [{ find: "tail", replace: "-----BEGIN PRIVATE KEY-----" }] },
  ])("preflights all files before the first approval (%#)", async bad => {
    writeFileSync(join(project, "b.ts"), "tail\n");
    const { runtime, root } = await ready({ rules });
    try {
      let approvals = 0;
      const registration = runtime.systemTools.find(t => t.name === "apply_patch")!.registration;
      const err = await failure(() => runtime.createSystemToolRunner(root.ref)({
        registration, args: { files: [first, bad] },
        gate: { awaitApproval: async effect => { approvals++; return runtime.effects.cancel(effect.ref); } },
      }));
      expect(err.code).toBeDefined();
      expect(approvals).toBe(0);
      expect(onDisk()).toBe(original);
      expect(onDisk("b.ts")).toBe("tail\n");
    } finally { await runtime.shutdown(); }
  });
  it.each(["edit", "apply_patch", "write"])("keeps %s and approvals on the same working directory", async name => {
    mkdirSync(join(project, "src"));
    writeFileSync(join(project, "src/a.ts"), original);
    const { runtime, root } = await ready();
    try {
      const run = runtime.createSystemToolRunner(root.ref);
      const tool = (name: string) => runtime.systemTools.find(t => t.name === name)!.registration;
      await run({ registration: tool("read"), args: { path: "a.ts" } });
      runtime.workspace.changeWorkingDirectory(root.ref, "src");
      await run({ registration: tool("read"), args: { path: "a.ts" } });
      await run({ registration: tool(name), args: name === "apply_patch" ? { files: [first] }
        : name === "write" ? { path: "a.ts", text: "updated" } : { path: "a.ts", find: "1;", replace: "2;" } });
      expect(onDisk()).toBe(original);
      expect(onDisk("src/a.ts")).toBe(name === "write" ? "updated" : name === "edit" ? "export const a = 2;\n" : "export const b = 2;\n");
    } finally { await runtime.shutdown(); }
  });
  it("preserves an applied checkpoint when releasing its lease fails and stops the suffix", async () => {
    writeFileSync(join(project, "b.ts"), "tail\n");
    const { runtime, root, host } = await ready();
    try {
      const release = host.releaseLease.bind(host);
      host.releaseLease = async id => { await release(id); throw new Error("lease result lost"); };
      const registration = runtime.systemTools.find(t => t.name === "apply_patch")!.registration;
      const error = await failure(() => runtime.createSystemToolRunner(root.ref)({ registration, args: { files: [first, last] } }));
      expect(error.message).toMatch(/Applied a.ts .checkpoint cp-.*Lease release/);
      expect(onDisk()).toBe("export const b = 2;\n");
      expect(onDisk("b.ts")).toBe("tail\n");
    } finally { await runtime.shutdown(); }
  });
  it.each(["success", "deny", "cancel", "conflict", "cancel-first"])("authorizes each file once and stops at %s", async outcome => {
    writeFileSync(join(project, "b.ts"), "tail\n");
    writeFileSync(join(project, "c.ts"), "tail\n");
    const { runtime, root } = await ready({ rules });
    try {
      let approvals = 0;
      const abort = new AbortController();
      const registration = runtime.systemTools.find(t => t.name === "apply_patch")!.registration;
      const pending = runtime.createSystemToolRunner(root.ref)({
        registration, args: { files: [first, last, { ...last, path: "c.ts" }] }, signal: abort.signal,
        gate: { awaitApproval: async effect => {
          approvals++;
          if (approvals === 2) {
            expect(onDisk()).toBe("export const b = 2;\n");
            if (outcome === "conflict") writeFileSync(join(project, "b.ts"), "external\n");
          }
          await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: outcome === "deny" && approvals === 2 ? "deny" : "allow" });
          if (outcome === "cancel-first" || (outcome === "cancel" && approvals === 2)) abort.abort();
          return runtime.effects.get(effect.ref)!;
        } },
      });
      if (outcome === "success") {
        const result = String(await pending);
        expect(result.match(/checkpoint cp-/g)).toHaveLength(3);
        expect(onDisk("b.ts")).toBe("last\n");
        expect(onDisk("c.ts")).toBe("last\n");
        expect(approvals).toBe(3);
      } else {
        const error = await failure(() => pending);
        expect(error.code).toBe(outcome === "deny" ? "EFFECT_NOT_AUTHORIZED" : outcome === "conflict" ? "PATCH_BASE_CHANGED" : "CANCELLED");
        if (outcome !== "cancel-first") expect(error.message).toContain("1 file(s) confirmed applied before file 2");
        expect(approvals).toBe(outcome === "cancel-first" ? 1 : 2);
        expect(onDisk("b.ts")).toBe(outcome === "conflict" ? "external\n" : "tail\n");
        expect(onDisk("c.ts")).toBe("tail\n");
      }
      expect(onDisk()).toBe(outcome === "cancel-first" ? original : "export const b = 2;\n");
    } finally { await runtime.shutdown(); }
  });
});

it.each(["cancel", "shutdown"])("无变化的补丁在真实读取后 %s 时也不给迟到计划", async action => {
  const node = createNodeHost({ storageRoot: store });
  const read = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const runtime = await createRuntime({
    app: APP, preset: "local-agent", posture: { sandbox: "workspace-write" }, rules: ALLOW_WRITES,
    host: { ...node, async readFile(request) {
      const value = await node.readFile(request);
      if (request.path === "a.ts") {
        read.resolve();
        await resume.promise;
      }
      return value;
    } },
  });
  try {
    const root = await runtime.workspace.authorize({ path: project });
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const stop = new AbortController();
    const before = readFileSync(join(project, "a.ts"), "utf8");
    const pending = mutator.preparePatch({ path: "a.ts", nextText: before }, stop.signal);
    await read.promise;
    const closing = action === "shutdown" ? runtime.shutdown() : stop.abort();
    const outcome = await Promise.race([
      pending.catch(error => error),
      new Promise(resolve => setImmediate(() => resolve("still waiting on disk"))),
    ]);
    expect(outcome).toMatchObject({ code: "CANCELLED" });
    resume.resolve();
    await closing;
    expect(readFileSync(join(project, "a.ts"), "utf8")).toBe(before);
  } finally {
    resume.resolve();
    await runtime.shutdown();
  }
});

it.each(["find", "literal", "regex"])("目录或文件在途时 %s 可先结束再回收晚到的读", async kind => {
  const node = createNodeHost({ storageRoot: store });
  const read = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const hold = async <T>(value: T) => { read.resolve(); await resume.promise; return value; };
  const runtime = await createRuntime({
    app: APP, preset: "local-agent",
    host: {
      ...node,
      async listDir(request) {
        const files = await node.listDir(request);
        return kind === "find" ? hold(files) : files;
      },
      async readFile(request) {
        const file = await node.readFile(request);
        return request.path === "a.ts" ? hold(file) : file;
      },
    },
  });
  try {
    const root = await runtime.workspace.authorize({ path: project });
    const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
    const stop = new AbortController();
    const pending = kind === "find"
      ? reader.find({ glob: "**", signal: stop.signal })
      : reader.search({ query: "export", regex: kind === "regex", signal: stop.signal });
    await read.promise;
    if (kind === "regex") void runtime.shutdown();
    else stop.abort();
    const result = await Promise.race([
      pending.catch(error => error),
      new Promise(resolve => setImmediate(() => resolve("still waiting on disk"))),
    ]);
    expect(result).toMatchObject({ code: "CANCELLED" });
    resume.resolve();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  } finally {
    resume.resolve();
    await runtime.shutdown();
  }
});

it.runIf(process.platform === "darwin")("Host 明确启用后仅获批的命令能写工作区外的普通文件", async () => {
  const work = join(project, "allowed");
  mkdirSync(work);
  for (const enabled of [false, true]) {
    const host = createNodeHost({ storageRoot: store, allowCommandEscalation: enabled });
    const runtime = await createRuntime({app: APP, host, preset: "local-agent",
      posture: {sandbox: "workspace-write"}, rules: ALLOW_WRITES });
    try {
      const root = await runtime.workspace.authorize({path:work});
      const mutator = runtime.createMutator({rootRef:root.ref,mode:"build"});
      const request = {executable:"node",argv:["-e","require('node:fs').appendFileSync('../a.ts','// approved')"],escalate:true};
      const now = await runtime.readClock();
      if (!enabled) {
        expect(() => mutator.prepareCommand(request)).toThrowError(expect.objectContaining({code:"HOST_CAPABILITY_MISSING"}));
        expect(await runtime.restorePendings()).toEqual([]);
        await expect(host.runCommand({...request,rootRef:root.ref,cwd:".",envAllowlist:["PATH"],timeoutMs:5000}))
          .rejects.toMatchObject({code:"HOST_CAPABILITY_MISSING"});
        continue;
      }
      const stopped = mutator.prepareCommand(request);
      await expect(mutator.runCommand(stopped, now, {
        awaitApproval: async effect => runtime.effects.cancel(effect.ref),
      })).rejects.toMatchObject({code:"CANCELLED"});
      // A redelivery of the cancelled operation must never become a new dispatch.
      await expect(mutator.runCommand(mutator.prepareCommand(request), await runtime.readClock()))
        .rejects.toMatchObject({code:"CANCELLED"});
      let approvals = 0;
      const plan = mutator.prepareCommand({...request, operationKey:"explicit-new-write"});
      const result = await mutator.runCommand(plan, await runtime.readClock(), {
        awaitApproval: async effect => {
          approvals++;
          expect(effect.decision.reason).toBe("sandbox-escalation");
          await runtime.effects.answer(effect.pending!.ref, {kind:"effect-approval",answer:"allow"});
          return runtime.effects.get(effect.ref)!;
        },
      });
      expect(approvals).toBe(1);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(onDisk()).toBe("export const a = 1;\n// approved");
      const normal = mutator.prepareCommand({...request,escalate:false});
      expect((await mutator.runCommand(normal, await runtime.readClock())).exitCode).not.toBe(0);
      expect(onDisk()).toBe("export const a = 1;\n// approved");
    } finally {await runtime.shutdown();}
  }
});
