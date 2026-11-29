import { mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let outside: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "ws-link-root-"));
  outside = mkdtempSync(join(tmpdir(), "prologue-outside-"));
  store = mkdtempSync(join(tmpdir(), "ws-link-store-"));
  // 授权根里的最后一段是链向根外的符号链接目录——C5 的洞。
  symlinkSync(outside, join(project, "link"), "dir");
});

afterEach(() => {
  for (const dir of [project, outside, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

// 真实 Host 证据：真实目录、真实符号链接、真实进程门。
describe("符号链接目录不可当命令 cwd", () => {
  it("链向根外的最后一段当 cwd：准备之后零进程、盘上零改动", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "pwd", cwd: "link" });
    const before = readdirSync(outside).length;
    const error = await failure(async () => mutator.runCommand(plan, await runtime.readClock()));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    // 根外一个字节没多：进程一次没起过。
    expect(readdirSync(outside)).toHaveLength(before);
    await runtime.shutdown();
  });

  it("根内真实目录当 cwd：照常放行", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = mutator.prepareCommand({ executable: "pwd", cwd: "." });
    const receipt = await mutator.runCommand(plan, await runtime.readClock());
    expect(receipt.exitCode).toBe(0);
    await runtime.shutdown();
  });
});
