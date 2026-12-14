import { createIgnoreRules } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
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

  it("keeps an existing grant when its canonical directory is rebuilt at the same path", async () => {
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    const directory = join(a, "project");
    mkdirSync(directory);
    const directoryAlias = join(b, "project-link");
    symlinkSync(directory, directoryAlias, "dir");
    try {
      const grant = await host.authorizeRoot({ path: directoryAlias });
      renameSync(directory, join(a, "previous"));
      mkdirSync(directory);
      writeFileSync(join(directory, "current.txt"), "rebuilt");
      expect((await host.readFile({ rootRef: grant.ref, path: "current.txt" })).text).toBe("rebuilt");
    } finally {
      await host.closeStorage();
    }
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
    // 元数据目录不行：能改 `.git` 就等于能改版本库本身（C-03）。
    expect([...READ_ONLY_METADATA]).toEqual([".git", "node_modules"]);
    for (const dir of READ_ONLY_METADATA) {
      expect(runtime.workspace.canWrite(root.ref, `${dir}/anything`), dir).toBe(false);
    }
    expect(runtime.workspace.canWrite(root.ref, ".git/hooks/pre-commit")).toBe(false);
    // W-02：项目自己的配置目录按档位可写。
    for (const path of [".claude/settings.json", ".prologue/instructions.md", ".husky/pre-commit"]) {
      expect(runtime.workspace.canWrite(root.ref, path), path).toBe(true);
    }
    // 这台 Host 连读也不放行（`.git/config` 可能带凭证）。
    // 但**理由必须诚实**：这条路径在根里，它是被保护的，不是「越根」。
    const error = await failure(() => runtime.workspace.reader(root.ref, createIgnoreRules()).read({ path: ".git/config" }));
    expect(error.code).toBe("ROOT_PATH_PROTECTED");
    expect(error.safeMessage).toContain("metadata");
    expect(error.safeMessage).not.toContain("outside");
    await runtime.shutdown();
  });

  it("HP-17：node_modules 里的东西和 .git/HEAD 只读放开；.git 里别的和一切写照旧挡住；.prologue 能读能写（W-02）", async () => {
    mkdirSync(join(a, "node_modules", "pkg"), { recursive: true });
    writeFileSync(join(a, "node_modules", "pkg", "index.d.ts"), "export declare const x: number;\n");
    writeFileSync(join(a, ".git", "HEAD"), "ref: refs/heads/main\n");
    mkdirSync(join(a, ".git", "objects", "ab"), { recursive: true });
    writeFileSync(join(a, ".git", "objects", "ab", "cdef"), "blob");
    mkdirSync(join(a, ".prologue"));
    writeFileSync(join(a, ".prologue", "state"), "x");
    mkdirSync(join(a, "sub", ".git"), { recursive: true });
    symlinkSync(join(a, ".git", "config"), join(a, "sub", ".git", "HEAD"));
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = await host.authorizeRoot({ path: a });

    expect((await host.readFile({ rootRef: root.ref, path: "node_modules/pkg/index.d.ts" })).text).toContain("declare");
    expect((await host.listDir({ rootRef: root.ref, path: "node_modules/pkg" })).entries.map((e) => e.path)).toEqual(["node_modules/pkg/index.d.ts"]);
    expect((await host.readFile({ rootRef: root.ref, path: ".git/HEAD" })).text).toBe("ref: refs/heads/main\n");
    expect((await host.readBytes({ rootRef: root.ref, path: ".git/HEAD", offset: 0, length: 3 })).bytes.byteLength).toBe(3);

    for (const path of [".git/config", ".git/objects/ab/cdef", ".git", "sub/.git/HEAD"]) {
      const error = await failure(() => host.readFile({ rootRef: root.ref, path }));
      expect(error.code, path).toBe("ROOT_PATH_PROTECTED");
    }
    expect((await host.readFile({ rootRef: root.ref, path: ".prologue/state" })).text).toBe("x");
    await host.applyPatch({ rootRef: root.ref, path: ".prologue/state", baseText: "x", baseExists: true, nextText: "y" });
    expect(readFileSync(join(a, ".prologue", "state"), "utf8")).toBe("y");
    for (const path of ["node_modules/pkg/index.d.ts", ".git/HEAD", ".git/config", ".git/hooks/pre-commit"]) {
      const removed = await failure(() => host.changePath({ rootRef: root.ref, path }));
      expect(removed.code, path).toBe("ROOT_PATH_PROTECTED");
      const patched = await failure(() => host.applyPatch({ rootRef: root.ref, path, baseText: "", baseExists: true, nextText: "pwned" }));
      expect(patched.code, path).toBe("ROOT_PATH_PROTECTED");
    }
  });

  it("W-02：经同一条写链改 `.claude` / `.prologue` / `.husky`；`.git/hooks` 照旧拒、零写入（C-03）", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "prologue-ws-store-")) }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    });
    try {
      const root = await runtime.workspace.authorize({ path: a });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      for (const path of [".claude/settings.json", ".prologue/instructions.md", ".husky/pre-commit"]) {
        const plan = await mutator.preparePatch({ path, nextText: `written ${path}\n` });
        await mutator.applyPatch(plan, await runtime.readClock());
        expect(readFileSync(join(a, path), "utf8"), path).toBe(`written ${path}\n`);
      }
      const hook = await failure(() => mutator.preparePatch({ path: ".git/hooks/pre-commit", nextText: "pwned\n" }));
      expect(hook.code).toBe("ROOT_PATH_PROTECTED");
      expect(() => readFileSync(join(a, ".git", "hooks", "pre-commit"))).toThrow();
    } finally {
      await runtime.shutdown();
    }
  });

  it("单一写主人：根里装着 Host 自己的存储时，读、写、检索、命令工作目录、授权都进不去（按真实路径，与名字无关）", async () => {
    // a 当成一个「家目录」：存储不在 `.prologue` 下，证明判据是 Host 自己的存储路径，不是目录名。
    const store = join(a, "appdata", "store");
    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    mkdirSync(store, { recursive: true });
    writeFileSync(join(store, "probe.txt"), "STORE_ONLY_TOKEN\n");
    writeFileSync(join(a, "appdata", "other.txt"), "sibling\n");
    symlinkSync(store, join(a, "store-link"));
    mkdirSync(join(a, ".prologue"));
    const root = await host.authorizeRoot({ path: a });
    const refused = async (run: () => Promise<unknown>, what: string) =>
      expect((await failure(run)).code, what).toBe("ROOT_PATH_PROTECTED");
    try {
    await refused(() => host.readFile({ rootRef: root.ref, path: "appdata/store/probe.txt" }), "read");
    await refused(() => host.readBytes({ rootRef: root.ref, path: "appdata/store/probe.txt", offset: 0, length: 4 }), "readBytes");
    await refused(() => host.readFile({ rootRef: root.ref, path: "store-link/probe.txt" }), "read via symlink");
    await refused(() => host.readFile({ rootRef: root.ref, path: "appdata/store/missing.txt" }), "read missing");
    await refused(() => host.listDir({ rootRef: root.ref, path: "appdata/store" }), "list");
    await refused(() => host.applyPatch({ rootRef: root.ref, path: "appdata/store/new.txt", baseText: "", baseExists: false, nextText: "x" }), "create");
    await refused(() => host.applyPatch({ rootRef: root.ref, path: "appdata/store/probe.txt", baseText: "STORE_ONLY_TOKEN\n", baseExists: true, nextText: "x" }), "overwrite");
    await refused(() => host.changePath({ rootRef: root.ref, path: "appdata/store/probe.txt" }), "delete");
    await refused(() => host.changePath({ rootRef: root.ref, path: "appdata/other.txt", to: "appdata/store/moved.txt" }), "rename into");
    // 存储的上级：删、挪、`rm -r -f` 都会带走整个存储（M1）。
    await refused(() => host.changePath({ rootRef: root.ref, path: "appdata", to: "elsewhere" }), "move an ancestor");
    expect((await failure(() => host.runCommand({ rootRef: root.ref, executable: "rm", argv: ["-r", "-f", "appdata"], cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5_000 }))).code).toBe("COMMAND_DENIED");
    await refused(() => host.runCommand({ rootRef: root.ref, executable: "ls", argv: [], cwd: "appdata/store", envAllowlist: ["PATH"], timeoutMs: 5_000 }), "cwd");
    await refused(() => host.authorizeRoot({ path: store }), "authorize the store");
    await refused(() => host.authorizeRoot({ path: join(store, "..", "store") }), "authorize the store by another spelling");
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" } });
    try {
      const adopted = await runtime.workspace.adopt(root);
      const reader = runtime.workspace.reader(adopted.ref, createIgnoreRules());
      expect((await reader.search({ query: "STORE_ONLY_TOKEN", includeIgnored: true })).matches).toEqual([]);
      expect((await reader.search({ query: "sibling" })).matches.map(hit => hit.path)).toEqual(["appdata/other.txt"]);
    } finally { await runtime.shutdown(); }
    expect(readFileSync(join(store, "probe.txt"), "utf8")).toBe("STORE_ONLY_TOKEN\n");
    expect(() => readFileSync(join(store, "new.txt"))).toThrow();

    // 旁边的照常：同一个父目录里的别的文件、项目自己的 `.prologue`。
    expect((await host.readFile({ rootRef: root.ref, path: "appdata/other.txt" })).text).toBe("sibling\n");
    await host.applyPatch({ rootRef: root.ref, path: ".prologue/instructions.md", baseText: "", baseExists: false, nextText: "mine\n" });
    expect(readFileSync(join(a, ".prologue", "instructions.md"), "utf8")).toBe("mine\n");
    expect(readFileSync(join(a, "appdata", "other.txt"), "utf8")).toBe("sibling\n");
    } finally {
      await host.closeStorage();
    }
  });

  it("单一写主人：大小写变体（`.Prologue/Store`）绕不过；用大小写变体授权的根照样进不去；祖先 `rm -r -f .prologue` 被拒", async () => {
    const store = join(a, ".prologue", "store", "node");
    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    try {
      mkdirSync(store, { recursive: true });
      writeFileSync(join(store, "probe.txt"), "STORE_ONLY_TOKEN\n");
      const refused = async (run: () => Promise<unknown>, what: string) =>
        expect((await failure(run)).code, what).toBe("ROOT_PATH_PROTECTED");
      const caseInsensitive = existsSync(join(a, ".PROLOGUE"));
      // 大小写不敏感的盘（macOS 默认）上才有变体可试；区分大小写的盘（Linux）上就用原名试，那里按原样比。
      const variant = caseInsensitive ? ".Prologue/Store/Node" : ".prologue/store/node";
      for (const root of [await host.authorizeRoot({ path: a }), ...(caseInsensitive ? [await host.authorizeRoot({ path: join(a, "..", basename(a).toUpperCase()) })] : [])]) {
        await refused(() => host.readFile({ rootRef: root.ref, path: `${variant}/probe.txt` }), "read");
        await refused(() => host.listDir({ rootRef: root.ref, path: variant }), "list");
        await refused(() => host.applyPatch({ rootRef: root.ref, path: `${variant}/new.txt`, baseText: "", baseExists: false, nextText: "x" }), "write");
        await refused(() => host.applyPatch({ rootRef: root.ref, path: `${variant}/probe.txt`, baseText: "STORE_ONLY_TOKEN\n", baseExists: true, nextText: "x" }), "overwrite");
        expect((await failure(() => host.runCommand({ rootRef: root.ref, executable: "rm", argv: ["-r", "-f", ".prologue"], cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5_000 }))).code).toBe("COMMAND_DENIED");
        expect((await failure(() => host.runCommand({ rootRef: root.ref, executable: "rm", argv: ["-r", "-f", caseInsensitive ? ".Prologue" : ".prologue/store"], cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5_000 }))).code).toBe("COMMAND_DENIED");
      }
      await refused(() => host.authorizeRoot({ path: join(a, variant) }), "authorize a case variant of the store");
      expect(readFileSync(join(store, "probe.txt"), "utf8")).toBe("STORE_ONLY_TOKEN\n");
      expect(existsSync(join(store, "new.txt"))).toBe(false);
    } finally {
      await host.closeStorage();
    }
  });

  it("单一写主人：Host 的存储目录还没建出来时，往它里面写也拒（按完整路径判）", () => {
    const workspace = new NodeWorkspace([join(a, ".prologue", "store", "node")]);
    const grant = workspace.authorize(a);
    expect(existsSync(join(a, ".prologue"))).toBe(false);
    let refused: PrologueError | undefined;
    try {
      workspace.resolveForWrite(grant.ref.id, ".prologue/store/node/new.txt");
    } catch (error) {
      refused = error as PrologueError;
    }
    expect(refused?.code).toBe("ROOT_PATH_PROTECTED");
    // 旁边的照常。
    expect(workspace.resolveForWrite(grant.ref.id, ".prologue/instructions.md")).toBe(join(realpathSync(a), ".prologue", "instructions.md"));
  });

  it("C-03：点名一条链到真凭据的路径（`dist/cfg -> ../.env`）也读不到、写不进——Host 按真实路径再判", async () => {
    writeFileSync(join(a, ".env"), "SECRET_TOKEN=must-not-be-seen\n");
    writeFileSync(join(a, ".env.example"), "API_KEY=\n");
    mkdirSync(join(a, "dist"));
    symlinkSync(join(a, ".env"), join(a, "dist", "cfg"));
    symlinkSync(join(a, ".env.example"), join(a, "dist", "example"));
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = await host.authorizeRoot({ path: a });
    expect((await failure(() => host.readFile({ rootRef: root.ref, path: "dist/cfg" }))).code).toBe("ROOT_PATH_PROTECTED");
    expect((await failure(() => host.readBytes({ rootRef: root.ref, path: "dist/cfg", offset: 0, length: 4 }))).code).toBe("ROOT_PATH_PROTECTED");
    const write = await failure(() =>
      host.applyPatch({ rootRef: root.ref, path: "dist/cfg", baseText: "SECRET_TOKEN=must-not-be-seen\n", baseExists: true, nextText: "pwned\n" }),
    );
    expect(write.code).toBe("ROOT_PATH_PROTECTED");
    expect(readFileSync(join(a, ".env"), "utf8")).toBe("SECRET_TOKEN=must-not-be-seen\n");
    // 域那一层点名的是 `dist/cfg`（被忽略的构建目录，W-01 下点名可读）：照样被 Host 挡住。
    const runtime = await ready();
    try {
      const domainRoot = await runtime.workspace.authorize({ path: a });
      const reader = runtime.workspace.reader(domainRoot.ref, runtime.workspace.ignoreFor(domainRoot.ref));
      expect((await failure(() => reader.read({ path: "dist/cfg" }))).code).toBe("ROOT_PATH_PROTECTED");
      // 模板不是凭据：链过去也照读。
      expect((await reader.read({ path: "dist/example" })).text).toBe("API_KEY=\n");
    } finally {
      await runtime.shutdown();
    }
  });

  it("HP-18：按字节读不再封顶 64 KiB——分块读得回整份，摘要始终是整份的", async () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 17);
    for (let index = 0; index < big.length; index += 1) big[index] = (index * 31) & 0xff;
    writeFileSync(join(a, "photo.png"), big);
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    const root = await host.authorizeRoot({ path: a });
    const whole = createHash("sha256").update(big).digest("hex");
    const parts: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await host.readBytes({ rootRef: root.ref, path: "photo.png", offset, length: 1024 * 1024 });
      expect(chunk.totalBytes).toBe(big.length);
      expect(chunk.digest).toBe(whole);
      expect(chunk.mediaType).toBe("image/png");
      parts.push(Buffer.from(chunk.bytes));
      offset += chunk.bytes.byteLength;
      if (offset >= chunk.totalBytes) break;
    }
    expect(Buffer.concat(parts).equals(big)).toBe(true);
    // 越过末尾是空块，不是错误；一次要整份也给整份。
    expect((await host.readBytes({ rootRef: root.ref, path: "photo.png", offset: big.length + 5, length: 10 })).bytes.byteLength).toBe(0);
    expect((await host.readBytes({ rootRef: root.ref, path: "photo.png", offset: 0, length: big.length * 2 })).bytes.byteLength).toBe(big.length);
  });

  it("按字节读不卡住事件循环；一边有人往后追加，也只读到打开那一刻的大小就收", async () => {
    const big = Buffer.alloc(48 * 1024 * 1024, 7);
    writeFileSync(join(a, "growing.bin"), big);
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    const root = await host.authorizeRoot({ path: a });

    // 事件循环要能转：原来整份同步读完才回来，读的时候别的事一件都做不了。
    let ticks = 0;
    let spinning = true;
    const spin = (): void => { ticks += 1; if (spinning) setImmediate(spin); };
    setImmediate(spin);
    await host.readBytes({ rootRef: root.ref, path: "growing.bin", offset: 0, length: 1 });
    spinning = false;
    expect(ticks).toBeGreaterThan(1);

    // 一边读一边有人追加：读完就收，摘要认的是读到的那一段。
    let appending = true;
    const chunk = Buffer.alloc(256 * 1024, 9);
    const append = async (): Promise<void> => {
      while (appending) {
        appendFileSync(join(a, "growing.bin"), chunk);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    const appender = append();
    const read = await host.readBytes({ rootRef: root.ref, path: "growing.bin", offset: 0, length: 16 });
    appending = false;
    await appender;
    expect(read.totalBytes).toBeGreaterThanOrEqual(big.length);
    const onDisk = readFileSync(join(a, "growing.bin"));
    expect(read.totalBytes).toBeLessThan(onDisk.length);
    expect(read.digest).toBe(createHash("sha256").update(onDisk.subarray(0, read.totalBytes)).digest("hex"));
  }, 60_000);

  it("HP-24：列举不封顶 256 条、不悄悄少给，按名字排好", async () => {
    mkdirSync(join(a, "many"));
    for (let index = 299; index >= 0; index -= 1) writeFileSync(join(a, "many", `f-${String(index).padStart(3, "0")}.txt`), "");
    const host = createNodeHost({ storageRoot: join(b, "storage") });
    const root = await host.authorizeRoot({ path: a });
    const listed = (await host.listDir({ rootRef: root.ref, path: "many" })).entries.map((one) => one.path);
    expect(listed).toHaveLength(300);
    expect(listed[0]).toBe("many/f-000.txt");
    expect(listed.at(-1)).toBe("many/f-299.txt");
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
