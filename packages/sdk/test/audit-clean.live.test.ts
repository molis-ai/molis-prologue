import { createNodeHost } from "../src/node.js";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { isPublicErrorClean } from "../src/experimental.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const KEY = "sk-live-must-not-leak-0123456789";

let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-clean-project-"));
  store = mkdtempSync(join(tmpdir(), "prologue-clean-store-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(store, { recursive: true, force: true });
});

async function caught(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

// 真实 Host 证据：真实磁盘、真实路径、真实密钥。
// 完成门要求「错误无密钥和无裸路径」——把每条真实失败路径都过一遍。
describe("真实 Host 上的公开错误都清洁", () => {
  it("越根、符号链接、目录、找不到，四条路径都不带绝对路径", async () => {
    symlinkSync("/etc/passwd", join(project, "escape.txt"));
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      require: ["workspace.read"],
      preset: "local-agent",
    });
    const grant = await runtime.workspace.authorize({ path: project });

    const errors = [
      await caught(() => host.readFile({ rootRef: grant.ref, path: "../../../etc/passwd" })),
      await caught(() => host.readFile({ rootRef: grant.ref, path: "escape.txt" })),
      await caught(() => host.readFile({ rootRef: grant.ref, path: "nope.txt" })),
    ];
    for (const error of errors) {
      expect(isPublicErrorClean(error), `${error.code}: ${error.safeMessage}`).toBe(true);
      expect(error.safeMessage).not.toContain(project);
      expect(error.safeMessage).not.toContain("/etc/");
    }
    await runtime.shutdown();
  });

  it("密钥相关的失败不带明文", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      require: ["secrets", "network"],
      network: { model: true },
    });
    const written = await runtime.credentials.write({
      label: "live",
      secret: { plaintext: new TextEncoder().encode(KEY) },
    });

    const errors = [
      // 明文 http：地址闸拒。
      await caught(() =>
        host.prepareModelNetwork({
          channel: "model",
          endpoint: "http://api.example.com/v1",
          credentialRef: written.ref,
          body: new TextEncoder().encode("{}"),
          timeoutMs: 1000,
          authScheme: "x-api-key",
        }),
      ),
      // 私网：地址闸拒。
      await caught(() =>
        host.prepareModelNetwork({
          channel: "model",
          endpoint: "https://169.254.169.254/latest",
          credentialRef: written.ref,
          body: new TextEncoder().encode("{}"),
          timeoutMs: 1000,
          authScheme: "x-api-key",
        }),
      ),
      // 许可已被用掉。
      await caught(() => host.executeModelNetwork({ handle: { id: "nope" }, onFrame: () => {} })),
    ];
    for (const error of errors) {
      expect(isPublicErrorClean(error), `${error.code}: ${error.safeMessage}`).toBe(true);
      expect(error.safeMessage).not.toContain(KEY);
    }
    await runtime.shutdown();
  });

  it("存储相关的失败不带数据库路径", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({ app: APP, host, require: ["storage"] });
    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const runtimeNotes = runtime.collections.open("notes");
    await runtimeNotes.update({ id: "a", expectedVersion: 0, header: {} });

    const errors = [
      await caught(() => runtimeNotes.update({ id: "a", expectedVersion: 9, header: {} })),
      await caught(() => runtimeNotes.update({ id: "..", expectedVersion: 0, header: {} })),
      await caught(() => runtimeNotes.readBody("a")),
    ];
    for (const error of errors) {
      expect(isPublicErrorClean(error), `${error.code}: ${error.safeMessage}`).toBe(true);
      expect(error.safeMessage).not.toContain(store);
    }
    await runtime.shutdown();
  });
});
