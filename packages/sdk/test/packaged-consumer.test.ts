import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(PACKAGE_ROOT, "dist", "index.js");

/**
 * 「干净安装的消费者只引入公开包」是场景的验收条件之一。
 *
 * 本仓所有别的测试都 import `../src/index.js`——那证明不了打出来的包能用：
 * 少导出一个名字、`exports` 映射写错、产物里留了个只在源码树下才解析得到
 * 的相对路径，源码测试全都照绿。所以这一条**只碰 `dist/`**。
 */
describe("打出来的包能被消费", () => {
  let consumer: string;

  beforeAll(() => {
    if (!existsSync(DIST)) {
      // 先构建一次。CI 上通常已经构建过；本地第一次跑要自己来。
      execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], {
        cwd: PACKAGE_ROOT,
        stdio: "pipe",
      });
    }
    consumer = mkdtempSync(join(tmpdir(), "prologue-consumer-"));
  }, 300_000);

  afterAll(() => {
    if (consumer !== undefined) {
      rmSync(consumer, { recursive: true, force: true });
    }
  });

  it("在包外面起一个 Runtime、跑一次函数、读回自己的记录", () => {
    // 这个脚本住在包外面的临时目录里，只认 `dist/index.js` 这一个入口。
    const script = join(consumer, "smoke.mjs");
    writeFileSync(
      script,
      `
import { createRuntime, createNodeHost } from ${JSON.stringify(DIST)};

const runtime = await createRuntime({
  app: { appId: "consumer.smoke", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot: ${JSON.stringify(join(consumer, "store"))} }),
  preset: "typed-function",
});

// 一、能力表读得到，而且是诚实的四态之一。
const sandbox = runtime.capabilities.sandbox;

// 二、登记一个集合，写一条，读回来。
runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
const notes = runtime.collections.open("notes");
await notes.create({ id: "n1", header: { title: "from a packaged consumer" } });
const back = await notes.get("n1");

// 三、函数约定登记 + 挂校验器；不挂就不可用这条也顺带验了。
const contract = runtime.functions.register({ id: "echo", version: 1, label: "echo" });
let unattached = "";
try {
  await runtime.runFunction({
    contractRef: contract.ref,
    input: {},
    idempotencyKey: "k",
    protocol: "openai-compatible",
    endpoint: "https://example.com/v1",
    model: "m",
    credentialRef: { kind: "credential", id: "nope", revision: 1 },
  });
} catch (error) {
  unattached = error.code;
}

await runtime.shutdown();
console.log(JSON.stringify({ sandbox, title: back?.header.title, unattached }));
`,
    );

    const out = execFileSync(process.execPath, [script], { cwd: consumer, encoding: "utf8" });
    const result = JSON.parse(out.trim().split("\n").at(-1) as string) as {
      sandbox: string;
      title: string;
      unattached: string;
    };

    // 能力表诚实：Node Host 没有 OS 隔离，所以是 absent。
    expect(result.sandbox).toBe("absent");
    expect(result.title).toBe("from a packaged consumer");
    // 没挂校验器时执行不可用——从包外面看也是同一个错。
    expect(result.unattached).toBe("FUNCTION_CONTRACT_NOT_ATTACHED");
  }, 120_000);

  it("产物里不留指向源码树的路径", () => {
    // `dist` 里若还引着 `../src/...`，装到别人项目里就解析不到。
    let hits = "";
    try {
      hits = execFileSync("grep", ["-rl", "\\.\\./src/", join(PACKAGE_ROOT, "dist")], {
        encoding: "utf8",
      });
    } catch {
      // grep 没找到会以 1 退出。那正是我们要的。
      hits = "";
    }
    expect(hits.trim()).toBe("");
  });
});
