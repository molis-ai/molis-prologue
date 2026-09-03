import { createNodeHost } from "../src/node.js";
import { mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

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
    const runtime = await createRuntime({ app: APP, host: createNodeHost() });
    expect(runtime.capabilities.sandbox).toBe("absent");
    // require 它就该失败，而不是先建出 Runtime 再发现没有。
    const error = await asyncFailure(() =>
      createRuntime({ app: APP, host: createNodeHost(), require: ["sandbox"] }),
    );
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    await runtime.shutdown();
  });

  it("读过的文件被换成指向系统文件的链接后，同一条相对路径必须失败", async () => {
    writeFileSync(join(project, "notes.md"), "project content");
    const host = createNodeHost();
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

  it("根内目录不能当文件读", async () => {
    mkdirSync(join(project, "src"));
    const host = createNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "src" }));
    expect(error.code).toBe("WORKSPACE_READ_FAILED");
    await runtime.shutdown();
  });

  it("指向根外的静态符号链接照旧拒绝，不回退", async () => {
    symlinkSync("/etc/hosts", join(project, "escape.txt"));
    const host = createNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "escape.txt" }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("根内的正常读取不受影响", async () => {
    mkdirSync(join(project, "src"));
    writeFileSync(join(project, "src", "a.ts"), "export const a = 1;\n");
    const host = createNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const read = await host.readFile({ rootRef: grant.ref, path: "src/a.ts" });
    expect(read.text).toContain("export const a = 1;");
    const listed = await host.listDir({ rootRef: grant.ref, path: "." });
    expect(listed.entries.some((entry) => entry.path === "src" && entry.kind === "dir")).toBe(true);
    await runtime.shutdown();
  });
});
