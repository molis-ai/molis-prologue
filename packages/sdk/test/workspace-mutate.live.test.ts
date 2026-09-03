import { createNodeHost } from "../src/node.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  { source: "user", effect: "allow", target: "path:" },
  { source: "user", effect: "allow", target: "command:" },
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

// 真实 Host 证据：真实磁盘、真实写入、真实进程。
describe("真实 Host 上的补丁", () => {
  it("准备阶段磁盘写入为零，Diff 可见", async () => {
    const { runtime, root } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "export const a = 2;\n" });

    expect(plan.diff).toEqual(["-export const a = 1;", "+export const a = 2;"]);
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

  it("拒绝时零写入", async () => {
    // 只允许命令，不允许改路径——补丁应该被默认拒绝挡住。
    const { runtime, root, now } = await ready({
      rules: [{ source: "user", effect: "allow", target: "command:" }],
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

  it("超时有明确终态，不写成失败或成功", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "sleep", argv: ["5"], timeoutMs: 150 });
    const receipt = await mutator.runCommand(plan, now);
    expect(receipt.timedOut).toBe(true);
    expect(receipt.exitCode).toBeUndefined();
    await runtime.shutdown();
  });

  it("plan 模式下命令次数为零", async () => {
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
