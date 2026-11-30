import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testNodeHost } from "./support/node-host.js";
import { createIgnoreRules, createRuntime, DEFAULT_MODULE_CONFIG, globToRegExp, type PrologueError } from "../src/index.js";
import { assertPatternIsSafe } from "../src/workspace/core/index.js";

function project(): string {
  const at = mkdtempSync(join(tmpdir(), "find-"));
  writeFileSync(join(at, "app.config.ts"), "export const port = 8080;\n");
  writeFileSync(join(at, "readme.md"), "hello\n");
  mkdirSync(join(at, "src"));
  writeFileSync(join(at, "src", "index.ts"), "export const main = 1;\nconst port = 3000;\n");
  writeFileSync(join(at, "src", "util.ts"), "export const helper = 2;\n");
  mkdirSync(join(at, "coverage"));
  writeFileSync(join(at, "coverage", "app.config.ts"), "ignored\n");
  // 一行几万字符：摘录要有界。
  writeFileSync(join(at, "wide.txt"), `wide ${"x".repeat(5000)} port = 1\n`);
  return at;
}

async function reader(ignored = DEFAULT_MODULE_CONFIG.context.ignored) {
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: testNodeHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: project() });
  return runtime.workspace.reader(grant.ref, createIgnoreRules({ ignored }));
}

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (caught) {
    return caught as PrologueError;
  }
  throw new Error("这一步本该失败");
}

/**
 * **按名字找,不是全文检索。** 它只看路径,不读内容——问「那个 config
 * 文件到底叫什么」比全文搜快得多,也不会把文件内容拖进来。
 */
describe("按名字找文件", () => {
  it("按后缀找,跨目录", async () => {
    const read = await reader();
    const found = await read.find({ glob: "**.ts" });
    expect([...found.paths].sort()).toEqual(["app.config.ts", "src/index.ts", "src/util.ts"]);
  });

  it("单星不跨目录", async () => {
    const read = await reader();
    const found = await read.find({ glob: "*.ts" });
    // `src/index.ts` 不算——单星配一段,不跨斜杠。
    expect([...found.paths]).toEqual(["app.config.ts"]);
  });

  it("受忽略规则约束", async () => {
    const read = await reader();
    const found = await read.find({ glob: "**app.config.ts" });
    // `coverage/` 在默认忽略名单里,里面那份不该出现。
    expect([...found.paths]).toEqual(["app.config.ts"]);

    const raw = await reader([]);
    expect([...(await raw.find({ glob: "**app.config.ts" })).paths].sort()).toEqual([
      "app.config.ts",
      "coverage/app.config.ts",
    ]);
  });

  it("找不到就是空,不是报错", async () => {
    const read = await reader();
    const found = await read.find({ glob: "**.nope" });
    expect([...found.paths]).toEqual([]);
    // 走完了整棵树也没找到——**不是截断**。
    expect(found.truncated).toBe(false);
  });

  it("没找全就明说", async () => {
    const read = await reader();
    // 走得完的树上不该说截断；说了会让人以为还有没列出来的。
    expect((await read.find({ glob: "**.ts" })).truncated).toBe(false);
  });

  it("到了条数上界就报截断——**不假装这就是全部**；上界读 `config.workspace.read`（W-07）", async () => {
    const at = mkdtempSync(join(tmpdir(), "many-"));
    for (let i = 0; i < 201; i += 1) {
      writeFileSync(join(at, `f${i}.ts`), "x\n");
    }
    const open = async (maxFindPaths?: number) => {
      const runtime = await createRuntime({
        app: { appId: "prologue.harness", appVersion: "0.1.0" },
        host: testNodeHost(),
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        ...(maxFindPaths === undefined ? {} : { config: { workspace: { read: { maxFindPaths } } } }),
      });
      const grant = await runtime.workspace.authorize({ path: at });
      return runtime.workspace.reader(grant.ref, createIgnoreRules());
    };
    // 默认上界放宽：201 份不再被 200 截住。
    const all = await (await open()).find({ glob: "**.ts" });
    expect(all.paths).toHaveLength(201);
    expect(all.truncated).toBe(false);
    const capped = await (await open(20)).find({ glob: "**.ts" });
    expect(capped.paths).toHaveLength(20);
    // 不报的话，模型会按「一共就这么多」往下推。
    expect(capped.truncated).toBe(true);
  });

  it("通配只认星号,别的元字符按字面算", () => {
    // 一个完整正则会让「找个文件」变成一次能跑任意回溯的表达式。
    expect(globToRegExp("a.c").test("a.c")).toBe(true);
    expect(globToRegExp("a.c").test("abc")).toBe(false);
    expect(globToRegExp("*.ts").test("src/x.ts")).toBe(false);
    expect(globToRegExp("**.ts").test("src/x.ts")).toBe(true);
  });
});

describe("内容正则检索", () => {
  it("按正则搜内容,回路径和行号", async () => {
    const read = await reader();
    const found = await read.search({ query: "port\\s*=\\s*\\d+", regex: true });
    expect(found.matches.map((one) => one.path).sort()).toEqual([
      "app.config.ts",
      "src/index.ts",
      "wide.txt",
    ]);
    expect(found.matches.every((one) => one.line > 0)).toBe(true);
  });

  it("路径可以是单个文件：只在这份文件里找；路径不存在时报错，不答成「没找到」", async () => {
    const read = await reader();
    const literal = await read.search({ query: "const port", path: "src/index.ts" });
    expect(literal.matches).toEqual([{ path: "src/index.ts", line: 2, text: "const port = 3000;" }]);
    const pattern = await read.search({ query: "port\\s*=\\s*\\d+", regex: true, path: "src/index.ts" });
    expect(pattern.matches.map((one) => `${one.path}:${one.line}`)).toEqual(["src/index.ts:2"]);
    await expect(read.search({ query: "const port", path: "src/gone.ts" })).rejects.toMatchObject({ code: "ROOT_NOT_FOUND" });
  });

  /*
   * The time in this case is real disk work: about 1,500 files created, then walked and read, all synchronously. The
   * searches take a few hundred ms even under load; creating the files is most of it, and on a busy machine that alone
   * passed the 5 s default. Nothing here claims a speed, so the limit only has to catch a hang.
   */
  const LARGE_TREE_TIMEOUT_MS = 60_000;
  it("大仓库里走过一千多个文件也照样找到；到了条数上界就说没搜全，不假装找全了", async () => {
    const at = mkdtempSync(join(tmpdir(), "search-large-"));
    for (let dir = 0; dir < 30; dir += 1) {
      mkdirSync(join(at, `a${String(dir).padStart(2, "0")}`));
      for (let file = 0; file < 50; file += 1) writeFileSync(join(at, `a${String(dir).padStart(2, "0")}`, `f${file}.txt`), `filler ${dir}-${file}\n`);
    }
    mkdirSync(join(at, "zz"));
    writeFileSync(join(at, "zz", "target.ts"), "export const needle = 1;\n");
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" }, host: testNodeHost(), preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
    const grant = await runtime.workspace.authorize({ path: at });
    const read = runtime.workspace.reader(grant.ref, createIgnoreRules({ ignored: DEFAULT_MODULE_CONFIG.context.ignored }));
    const deep = await read.search({ query: "needle" });
    expect(deep.matches.map((one) => one.path)).toEqual(["zz/target.ts"]);
    expect(deep.truncated ?? false).toBe(false);
    const many = await read.search({ query: "filler" });
    expect(many.truncated).toBe(true);
    // A file over the whole-read limit is still searched: 76 KB of styles is where the rule lives.
    writeFileSync(join(at, "zz", "styles.ts"), `${"/* padding */\n".repeat(6000)}.coding-tool-state[data-tone=failed] { color: red; }\n`);
    const big = await read.search({ query: "coding-tool-state", path: "zz" });
    expect(big.matches.map((one) => one.path)).toEqual(["zz/styles.ts"]);
  }, LARGE_TREE_TIMEOUT_MS);

  it("不给 `regex` 就是字面量——元字符不当正则", async () => {
    const read = await reader();
    // 字面量档下这串谁也匹配不上。
    expect((await read.search({ query: "port\\s*=" })).matches).toEqual([]);
    // 两份文件都含这一串字面量。
    expect((await read.search({ query: "const port" })).matches).toHaveLength(2);
  });

  it("受忽略规则约束", async () => {
    const read = await reader();
    const found = await read.search({ query: "ignored", regex: true });
    expect(found.matches.map((one) => one.path)).not.toContain("coverage/app.config.ts");
  });

  it("灾难性回溯的模式**在扫之前就拒**", async () => {
    const read = await reader();
    let thrown: PrologueError | undefined;
    await read.search({ query: "(a+)+b", regex: true }).catch((caught) => {
      thrown = caught as PrologueError;
    });
    /*
     * JS 正则没有超时——这种模式在一条不长的行上就能把进程挂死。
     * 拒得**明确**：报错说得出为什么,而不是让人对着卡住的进程猜。
     */
    expect(thrown?.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(thrown?.safeMessage).toContain("catastrophically");
  });

  it("模式本身不合法也在扫之前拒", () => {
    expect(failure(() => assertPatternIsSafe("(unclosed")).code).toBe("RUNTIME_OPTIONS_INVALID");
  });

  it("摘录有界——一行几万字符不该整条进事件", async () => {
    const read = await reader();
    const found = await read.search({ query: "wide", regex: true });
    const wide = found.matches.find((one) => one.path === "wide.txt");
    expect(wide).toBeDefined();
    expect((wide?.text ?? "").length).toBeLessThan(300);
    // 截过就明说，不然读的人以为那一行就这么长。
    expect(wide?.text).toContain("…");
  });

  it("正常的量词不误伤", () => {
    for (const fine of ["a+b", "\\d{1,3}", "(foo|bar)+", "^\\s*const\\s+\\w+"]) {
      expect(() => assertPatternIsSafe(fine)).not.toThrow();
    }
  });

  /*
   * 评审过的几种刁钻写法：判据要么拒，要么很快判完、不抛未处理异常。断言写的是判据现在（与 main 逐字一致）的实际行为。
   */
  it("刁钻写法：拒或放都很快、不挂死、不抛未处理异常", () => {
    const refused = [
      "(\\p{1,})+x",
      "(\\u{1,})+x",
      "\\p{(a+)+x}",
      "[^](a+)+]",
      "x[^](a+)+$",
      "(aa?)+b",
      "(\\w?\\w)+$",
      "(a?a){1,40}b",
      "(\\w{1,10}_){10}$",
      "(.{1,9}a){30}x",
      "(a+){0000000000000000000000001,}x",
    ];
    const allowed = ["\\p{", "x\\u{", "a\\u{12", "[](]x)"];
    const started = Date.now();
    for (const pattern of refused) {
      expect(failure(() => assertPatternIsSafe(pattern)).code, pattern).toBe("RUNTIME_OPTIONS_INVALID");
    }
    for (const pattern of allowed) {
      expect(() => assertPatternIsSafe(pattern), pattern).not.toThrow();
    }
    // 宽松上限：只防挂死，不比机器快慢。
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("十万字符的普通输入很快判完", () => {
    const started = Date.now();
    expect(() => assertPatternIsSafe("a".repeat(100_000))).not.toThrow();
    expect(() => assertPatternIsSafe("(?:a)".repeat(20_000))).not.toThrow();
    expect(failure(() => assertPatternIsSafe(`${"(?:a)".repeat(20_000)}(a+)+b`)).code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
