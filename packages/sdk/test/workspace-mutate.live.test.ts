import { createNodeHost } from "../src/node.js";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

async function ready(options: { rules?: readonly PolicyRule[] } = {}) {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    require: ["workspace.read", "workspace.write", "workspace.command"],
    rules: options.rules ?? ALLOW_WRITES,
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
          await runtime.effects.pendings.answer(effect.pending!.ref,
            { kind: "effect-approval", answer: decision === "deny" ? "deny" : "allow" }, await runtime.readClock());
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

describe("超过 64KB 的文件", () => {
  it("W-03：整读交前段并标明截断；行窗超 2000 行夹紧；按行窗读得到任意一段；edit 照样能改", async () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `/* padding ${index + 1} */`);
    writeFileSync(join(project, "styles.ts"), `${lines.join("\n")}\n.coding-tool-state[data-tone=unknown] { color: amber; }\n`);
    const { runtime, root } = await ready();
    try {
      const runner = runtime.createSystemToolRunner(root.ref);
      const tool = (name: string) => runtime.systemTools.find(one => one.name === name)!.registration;
      const head = String(await runner({ registration: tool("read"), args: { path: "styles.ts" } }));
      expect(head.startsWith("/* padding 1 */\n/* padding 2 */\n")).toBe(true);
      expect(head).toMatch(/\n\[truncated, totalLines=6001: lines 1–\d+ shown; pass offset and limit to read the rest\]$/);
      expect(Buffer.byteLength(head)).toBeLessThan(64 * 1024 + 200);
      const wide = String(await runner({ registration: tool("read"), args: { path: "styles.ts", offset: 1, limit: 2500 } }));
      expect(wide.endsWith("/* padding 2000 */\n[lines 1–2000 of 6001]")).toBe(true);
      const window = await runner({ registration: tool("read"), args: { path: "styles.ts", offset: 5999, limit: 5 } });
      expect(window).toBe("/* padding 5999 */\n/* padding 6000 */\n.coding-tool-state[data-tone=unknown] { color: amber; }\n[lines 5999–6001 of 6001]");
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

  it("W-05：不给 timeoutMs 的命令默认 120 秒，`config.workspace.commandTimeoutMs` 改得了", async () => {
    const { runtime, root } = await ready();
    try {
      const plan = runtime.createMutator({ rootRef: root.ref, mode: "build" }).prepareCommand({ executable: "node", argv: ["-v"] });
      expect(plan.timeoutMs).toBe(120_000);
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
          await runtime.effects.pendings.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" }, await runtime.readClock());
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
