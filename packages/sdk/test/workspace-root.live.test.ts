import { createIgnoreRules } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  READ_ONLY_METADATA,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let a: string;
let b: string;

beforeEach(() => {
  a = mkdtempSync(join(tmpdir(), "prologue-root-a-"));
  b = mkdtempSync(join(tmpdir(), "prologue-root-b-"));
  mkdirSync(join(a, "src"));
  writeFileSync(join(a, "src", "one.ts"), "export const one = 1;\n");
  mkdirSync(join(a, ".git"));
  writeFileSync(join(a, ".git", "config"), "[core]\n");
  writeFileSync(join(b, "other.ts"), "export const other = 2;\n");
});

afterEach(() => {
  for (const dir of [a, b]) rmSync(dir, { recursive: true, force: true });
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(sandbox: "read-only" | "workspace-write" = "workspace-write") {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-ws-store-")) }),
    require: ["workspace.read"],
    preset: "local-agent",
    posture: { sandbox },
  });
  return runtime;
}

// 真实 Host 证据：真实两棵目录、真实 .git、真实读盘。
describe("真实 Host 上的授权根", () => {
  it("SAI-08: Node only renews the exact canonical directory at grant issuance", async () => {
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    try {
      const path = realpathSync(a), movedPath = join(realpathSync(b), "new-link");
      symlinkSync(path, movedPath, "dir");
      await expect(host.authorizeRoot({ path: movedPath, requireCanonical: true })).rejects.toMatchObject({ code: "ROOT_PATH_DENIED" });
      const next = await host.authorizeRoot({ path, requireCanonical: true });
      expect((await host.listDir({ rootRef: next.ref, path: "." })).entries).toContainEqual({ kind: "dir", path: "src" });
    } finally { await host.closeStorage(); }
  });

  it("额外目录各自授权，不并进原根", async () => {
    const runtime = await ready();
    const first = await runtime.workspace.authorize({ path: a });
    const second = await runtime.workspace.authorize({ path: b });

    expect(first.ref.id).not.toBe(second.ref.id);
    expect(runtime.workspace.roots()).toHaveLength(2);

    // 第一份根里读不到第二份根的文件——它们没有被并起来。
    const error = await failure(() => runtime.workspace.reader(first.ref, createIgnoreRules()).read({ path: "other.ts" }));
    expect(error.code).toBe("ROOT_NOT_FOUND");
    // 各自读自己的没问题。
    expect((await runtime.workspace.reader(second.ref, createIgnoreRules()).read({ path: "other.ts" })).text).toContain("other");
    await runtime.shutdown();
  });

  it("档位绑在这一份根上，各自成立", async () => {
    const runtime = await ready("workspace-write");
    const writable = await runtime.workspace.authorize({ path: a });
    // 第二份根显式声明只读——不继承第一份的可写。
    const readable = await runtime.workspace.authorize({ path: b, posture: "read-only" });

    expect(writable.posture).toBe("workspace-write");
    expect(readable.posture).toBe("read-only");
    expect(runtime.workspace.canWrite(writable.ref, "src/one.ts")).toBe(true);
    expect(runtime.workspace.canWrite(readable.ref, "other.ts")).toBe(false);
    await runtime.shutdown();
  });

  it("危险元数据默认只读——哪怕档位是可写", async () => {
    const runtime = await ready("workspace-write");
    const root = await runtime.workspace.authorize({ path: a });
    // 普通文件可写。
    expect(runtime.workspace.canWrite(root.ref, "src/one.ts")).toBe(true);
    // 元数据目录不行：能改它们就等于能改执行本身。
    for (const dir of READ_ONLY_METADATA) {
      expect(runtime.workspace.canWrite(root.ref, `${dir}/anything`), dir).toBe(false);
    }
    // 这台 Host 连读也不放行（`.git/config` 可能带凭证）。
    // 但**理由必须诚实**：这条路径在根里，它是被保护的，不是「越根」。
    const error = await failure(() => runtime.workspace.reader(root.ref, createIgnoreRules()).read({ path: ".git/config" }));
    expect(error.code).toBe("ROOT_PATH_PROTECTED");
    expect(error.safeMessage).toContain("metadata");
    expect(error.safeMessage).not.toContain("outside");
    await runtime.shutdown();
  });

  it("换工作目录不扩大授权范围", async () => {
    const runtime = await ready();
    const root = await runtime.workspace.authorize({ path: a });

    const audited = runtime.workspace.changeWorkingDirectory(root.ref, "src");
    expect(audited).toEqual({ from: ".", to: "src" });
    // 换到 src 之后，相对路径就从 src 起算。
    expect((await runtime.workspace.reader(root.ref, createIgnoreRules()).read({ path: "one.ts" })).text).toContain("one");

    // 想用 .. 跳出去——挡住。
    expect(() => runtime.workspace.changeWorkingDirectory(root.ref, "../..")).toThrowError();
    // 绝对路径也挡住。
    expect(() => runtime.workspace.changeWorkingDirectory(root.ref, "/etc")).toThrowError();
    await runtime.shutdown();
  });

  it("回执里给的是名字不是绝对路径", async () => {
    const runtime = await ready();
    const root = await runtime.workspace.authorize({ path: a });
    expect(JSON.stringify(root)).not.toContain(a);
    expect(root.displayName.length).toBeGreaterThan(0);
    await runtime.shutdown();
  });

  it("没装工作区的预设下，整个入口不可用", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-ws-store-")) }),
      preset: "model-only",
    });
    const error = await failure(async () => runtime.workspace);
    expect(error.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    await runtime.shutdown();
  });

  it("没授权过的引用是「不可用」，不是崩", async () => {
    const runtime = await ready();
    const error = await failure(async () =>
      runtime.workspace.reader(
        { kind: "authorized-root", id: "never-granted", revision: 1 },
        createIgnoreRules(),
      ),
    );
    expect(error.code).toBe("ROOT_NOT_FOUND");
    await runtime.shutdown();
  });
});
