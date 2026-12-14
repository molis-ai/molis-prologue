import { mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { testNodeHost } from "./support/node-host.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-sandbox-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

// 真实 Host 证据：真实磁盘、真实符号链接。
// 分册明写「Mock 不能单独证明隔离」，所以这些只能在这里验。
describe("真实 Node Host 的解析后不再重解析", () => {
  it("能力表把沙箱报成 absent——我们确实没有 OS 级隔离", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost() });
    expect(runtime.capabilities.sandbox).toBe("absent");
    // require 它就该失败，而不是先建出 Runtime 再发现没有。
    const error = await asyncFailure(() =>
      createRuntime({ app: APP, host: testNodeHost(), require: ["sandbox"] }),
    );
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    await runtime.shutdown();
  });

  it("读过的文件被换成指向系统文件的链接后，同一条相对路径必须失败", async () => {
    writeFileSync(join(project, "notes.md"), "project content");
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });

    // 第一次读到的是真内容。
    const first = await host.readFile({ rootRef: grant.ref, path: "notes.md" });
    expect(first.text).toBe("project content");

    // 现在把它换成指向根外系统文件的符号链接——就是「校验之后再换」。
    unlinkSync(join(project, "notes.md"));
    symlinkSync("/etc/passwd", join(project, "notes.md"));

    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "notes.md" }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    // 最要紧的一条：绝不能读到系统文件的内容。
    expect(error.safeMessage).not.toContain("root:");
    await runtime.shutdown();
  });

  it("**太大的文件报「太大」，不报「读不了」**", async () => {
    /*
     * 分册的原话是「二进制或过大走资源引用，或明确不支持」——过大和
     * 二进制是同一类：**换条路走**，不是这份文件坏了。上限要写进消息，
     * 不说的话调用方不知道该切多大，只能一次次试。
     */
    writeFileSync(join(project, "big.txt"), "x".repeat(70 * 1024));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    expect((await host.readFile({ rootRef: grant.ref, path: "big.txt" })).text).toBe("x".repeat(70 * 1024));
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "big.txt", maxBytes: 64 * 1024 }));
    expect(error.code).toBe("WORKSPACE_TOO_LARGE");
    expect(error.safeMessage).toContain("line window");
    // 上限说得出来。
    expect(error.safeMessage).toMatch(/\d+-byte limit/);
    await runtime.shutdown();
  });

  it("根内目录不能当文件读", async () => {
    mkdirSync(join(project, "src"));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "src" }));
    // **「换 list」和「读不了」分开报**：前者调用方换条路走就行，
    // 后者是真出了事（权限、坏盘、路径不对）。
    expect(error.code).toBe("WORKSPACE_IS_DIRECTORY");
    expect(error.safeMessage).toContain("list it instead");
    await runtime.shutdown();
  });

  it("指向根外的静态符号链接照旧拒绝，不回退", async () => {
    symlinkSync("/etc/hosts", join(project, "escape.txt"));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "escape.txt" }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("根内的正常读取不受影响", async () => {
    mkdirSync(join(project, "src"));
    writeFileSync(join(project, "src", "a.ts"), "export const a = 1;\n");
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const read = await host.readFile({ rootRef: grant.ref, path: "src/a.ts" });
    expect(read.text).toContain("export const a = 1;");
    const listed = await host.listDir({ rootRef: grant.ref, path: "." });
    expect(listed.entries.some((entry) => entry.path === "src" && entry.kind === "dir")).toBe(true);
    await runtime.shutdown();
  });

  /*
   * **每次执行前再核一遍，而且核的是 Host 自己那份档。**
   *
   * 判据要绕开 JS 侧的策略链——直接拿 Host 的公开入口打。JS 那边的
   * 求值器再严也不算数：需求写的是「JavaScript 不能自己宣布已隔离」。
   *
   * 这里先让 Host 处在 `read-only`，然后**直接调 `applyPatch`**。JS 侧
   * 的门一步都没走，Host 必须自己拒。
   */
  it("Host 处在只读档时，直接调写入入口也被它自己拒掉", async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-posture-"));
    writeFileSync(join(project, "a.txt"), "before\n");
    try {
      const host = createNodeHost({ storageRoot: join(project, "store") });
      // 只读档：这是 Host 自己的状态，不是 JS 侧那本账。
      await host.declareSandbox({ posture: "read-only" });
      const grant = await host.authorizeRoot({ path: project });

      let code: string | undefined;
      try {
        // **绕过 JS 的整条策略链**，直接打 Host 的写入口。
        await host.applyPatch({
          rootRef: grant.ref,
          path: "a.txt",
          baseExists: true,
          baseText: "before\n",
          nextText: "after\n",
        });
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("COMMAND_DENIED");
      // 盘上一个字节都没动。
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("before\n");

      // 声明成可写之后，同一个调用就成立了——说明拒的是档位，不是别的。
      await host.declareSandbox({ posture: "workspace-write" });
      await host.applyPatch({
        rootRef: grant.ref,
        path: "a.txt",
        baseExists: true,
        baseText: "before\n",
        nextText: "after\n",
      });
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("after\n");
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });

  it("不声明档位时 Host 停在最严的默认——写入直接拒", async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-posture-default-"));
    writeFileSync(join(project, "a.txt"), "before\n");
    try {
      const host = testNodeHost();
      // 一次 declareSandbox 都没调。
      const grant = await host.authorizeRoot({ path: project });
      let code: string | undefined;
      try {
        await host.applyPatch({
          rootRef: grant.ref,
          path: "a.txt",
          baseExists: true,
          baseText: "before\n",
          nextText: "after\n",
        });
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("COMMAND_DENIED");
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("before\n");
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
