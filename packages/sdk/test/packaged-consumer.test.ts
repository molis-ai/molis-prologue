import { execFileSync } from "node:child_process";
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = join(PACKAGE_ROOT, "dist", "index.js");
const DIST_EXPERIMENTAL = join(PACKAGE_ROOT, "dist", "experimental.js");
const DIST_NODE = join(PACKAGE_ROOT, "dist", "node.js");
const DIST_TAURI = join(PACKAGE_ROOT, "dist", "tauri.js");

function collectTransitiveDistGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/from\s+"(\.[^"]+)"/g)) {
      walk(join(dirname(file), match[1] as string));
    }
  };
  walk(entry);
  return seen;
}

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

  it("SAI-03/05/07/10/15: installed public package preserves child input, continuation and original receipts", () => {
    const installed = join(consumer, "child-input");
    mkdirSync(installed);
    execFileSync("pnpm", ["pack", "--pack-destination", installed], { cwd: PACKAGE_ROOT, stdio: "pipe" });
    const archive = readdirSync(installed).find(name => name.endsWith(".tgz"))!;
    writeFileSync(join(installed, "package.json"), JSON.stringify({ private: true, type: "module", dependencies: { "@prologue/sdk": `file:./${archive}` } }));
    execFileSync("pnpm", ["install", "--offline", "--ignore-scripts"], { cwd: installed, stdio: "pipe" });
    copyFileSync(join(PACKAGE_ROOT, "test/fixtures/subagent-consumer.mjs"), join(installed, "consumer.mjs"));
    const result = execFileSync(process.execPath, ["consumer.mjs"], { cwd: installed, encoding: "utf8", timeout: 20_000 });
    expect(result).toContain("Installed SDK: exact child input");
    // Clean Node install must NOT pull in @tauri-apps/api (it is an optional peerDependency).
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      sideEffects?: boolean;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    };
    expect(pkg.dependencies).toBeUndefined();
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.peerDependenciesMeta?.["@tauri-apps/api"]?.optional).toBe(true);
    expect(existsSync(join(installed, "node_modules", "@tauri-apps", "api"))).toBe(false);
  }, 30_000);

  it("在包外面起一个 Runtime、跑一次函数、读回自己的记录", () => {
    // 这个脚本住在包外面的临时目录里，只认 `dist/index.js` 这一个入口。
    const script = join(consumer, "smoke.mjs");
    writeFileSync(
      script,
      `
import { createRuntime } from ${JSON.stringify(DIST)};
import { createNodeHost } from ${JSON.stringify(DIST_NODE)};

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

  /**
   * 根入口必须是 host-agnostic 的。
   *
   * 这一条守的是**WebView 消费者的包**：根入口一旦 re-export 了
   * Node Host，任何浏览器侧打包都会被拖进 `node:fs`——既是死重量，
   * 也会冒出一堆「已 externalize」的警告让人以为配错了。
   */
  it("根入口与实验入口不含任何 Node 内建模块", () => {
    for (const entry of [DIST, DIST_EXPERIMENTAL]) {
      const seen = collectTransitiveDistGraph(entry);
      const offenders = [...seen].filter((file) =>
        /from\s+"node:/.test(readFileSync(file, "utf8")),
      );
      expect(offenders.map((file) => file.slice(PACKAGE_ROOT.length + 1))).toEqual([]);
    }
  });

  it("两个 Host 各自的子入口都在，而且 Tauri 传递依赖图也不碰 node:", () => {
    for (const entry of [DIST_NODE, DIST_TAURI]) {
      expect(existsSync(entry)).toBe(true);
    }
    // Walk the full transitive import graph of dist/tauri.js to guarantee browser/WebView safety.
    const tauriOffenders = [...collectTransitiveDistGraph(DIST_TAURI)].filter((file) =>
      /from\s+"node:/.test(readFileSync(file, "utf8")),
    );
    expect(tauriOffenders.map((file) => file.slice(PACKAGE_ROOT.length + 1))).toEqual([]);
    // Node Host 那个**本来就该**带——它是给 Node 用的。
    const nodeGraph = readFileSync(join(PACKAGE_ROOT, "dist", "host", "plugin", "node.js"), "utf8");
    expect(nodeGraph).toContain("node:");
  });

  /**
   * 按**包名**解析一次，而不是按路径。
   *
   * 上面那几条 import 的是 `dist/index.js` 的绝对路径——那绕过了
   * `package.json` 的 `exports` 字段，于是这个文件开头声称要防的
   * 「`exports` 映射写错」其实一条都没防到：把 `./testing` 那一项
   * 删掉、或者指到一个不存在的文件，上面全都照绿。
   *
   * 这里在包外面装一个真的 `node_modules/@prologue/sdk`，让 Node 自己
   * 走一遍解析。顺带验**反面**：`exports` 是白名单，所以内部路径必须
   * 解析不到——「App 不 deep import SDK 内部」这条纪律就不再只靠人记得。
   */
  it("按包名解析：五个公开子路径都在，内部路径被 exports 封死", () => {
    const modules = join(consumer, "node_modules", "@prologue");
    mkdirSync(modules, { recursive: true });
    const linked = join(modules, "sdk");
    if (!existsSync(linked)) {
      symlinkSync(PACKAGE_ROOT, linked, "junction");
    }

    const script = join(consumer, "by-name.mjs");
    writeFileSync(
      script,
      `
import { createRuntime } from "@prologue/sdk";
import { createMemoryHost } from "@prologue/sdk/testing";

// 一、五个声明过的子路径，Node 自己解析得到，且都落在 dist 里。
const exported = {};
for (const spec of [
  "@prologue/sdk",
  "@prologue/sdk/experimental",
  "@prologue/sdk/node",
  "@prologue/sdk/tauri",
  "@prologue/sdk/testing",
]) {
  try {
    exported[spec] = import.meta.resolve(spec).includes("/dist/");
  } catch (error) {
    exported[spec] = String(error.code ?? error);
  }
}

// 二、没声明的内部路径必须解析不到——这正是 exports 白名单的用处。
const sealed = {};
for (const spec of [
  "@prologue/sdk/dist/composition/core/runtime.js",
  "@prologue/sdk/src/index.js",
  "@prologue/sdk/package.json",
]) {
  try {
    import.meta.resolve(spec);
    sealed[spec] = false;
  } catch (error) {
    sealed[spec] = error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED";
  }
}

// 三、按包名拿到的东西真的能用（不只是解析得到）。
const runtime = await createRuntime({
  app: { appId: "consumer.by-name", appVersion: "1.0.0" },
  host: createMemoryHost(),
  preset: "typed-function",
});
const ready = runtime.state;
await runtime.shutdown();

console.log(JSON.stringify({ exported, sealed, ready }));
`,
    );

    const out = execFileSync(process.execPath, [script], { cwd: consumer, encoding: "utf8" });
    const result = JSON.parse(out.trim().split("\n").at(-1) as string) as {
      exported: Record<string, boolean | string>;
      sealed: Record<string, boolean>;
      ready: string;
    };

    // `exports` 里写了的，一个都不能解析不到。
    expect(result.exported).toEqual({
      "@prologue/sdk": true,
      "@prologue/sdk/experimental": true,
      "@prologue/sdk/node": true,
      "@prologue/sdk/tauri": true,
      "@prologue/sdk/testing": true,
    });
    // 没写的一律进不来——包括 `package.json` 自己。
    expect(result.sealed).toEqual({
      "@prologue/sdk/dist/composition/core/runtime.js": true,
      "@prologue/sdk/src/index.js": true,
      "@prologue/sdk/package.json": true,
    });
    expect(result.ready).toBe("ready");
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
