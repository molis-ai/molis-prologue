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

  it("W-07：只拦真嵌套量词——逐层折叠；`?`、转义、字符类、组前缀不算；里外都有界的放行", () => {
    for (const fine of ["(?:https?:\\/\\/)+", "(?:https?://www\\.)+", "(?<host>ab)+", "(\\+\\d)+", "([+*]x)+", "(a{3})+", "(?:ab?)*", "(?<=a)b+", "(foo|bar)+", "(a|b)*", "(\\d{1,3}\\.){3}\\d{1,3}", "(https?://)?\\w+"]) {
      expect(() => assertPatternIsSafe(fine), fine).not.toThrow();
    }
    for (const bad of ["(a+)+", "(a*)*", "(?:a{1,3})+", "(x+y)*", "(?:\\w+\\s?)+$", "(a?a?)+$", "(\\s?\\w?)+$", "(?:a|a)+", "(?:x|[ab]|x)*", "((a+))+", "(?:(a+)b)+", "(?:x(a+))+", "(\\d|\\w)+", "(a|aa)+", "(?:x?|y)+", "([ab]|[cd])+", "(a+){3}", "((a)+)+", "(a|a){25}b", "(?:a|a){1,25}b", "(a?a?){20}b", "(\\d{1,3}){3}", "(.*a){20}"]) {
      expect(failure(() => assertPatternIsSafe(bad)).code, bad).toBe("RUNTIME_OPTIONS_INVALID");
    }
  });

  /**
   * main（b483d6369）上的旧判据，原样抄来当对照：转义和字符类抹成 `x`，再找「组里有量词字符、组外又有量词」。
   * 它也把 `?`（`https?`）和组前缀 `(?:` 当量词——那几种是 `W-07` 有意放开的，不在下面的危险清单里。
   */
  function oldRefuses(pattern: string): boolean {
    const shape = pattern.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x");
    return /\((?:\?[:=!])?[^()]*[*+?}][^()]*\)\s*[*+{]/.test(shape);
  }

  it("回归：危险形状一个都不放，凡 main 上旧判据拒的这里也拒", () => {
    const dangerous = [
      // main 测试里拒的那几条。
      "(a+)+b", "(a+)+$",
      // 评审点名的。
      "(a|a){25}b", "(?:a|a){1,25}b", "(a?a?){20}b",
      // 常见的灾难形状。
      "(a*)*b", "(a|a)*b", "(a|aa)+b", "((a+))+", "(?:(a+)b)+", "(?:x(a+))+", "(\\d|\\w)+", "(\\w+\\s?)+$",
      "(a+){3}", "((a)+)+", "(.*a){20}", "(\\d{1,3}){3}", "(?:a{1,3})+", "(x+x+)+y", "(a|b|ab)*c", "([a-z]+)*$",
      "(\\s?\\w?)+$", "(?:x?|y)+", "(?:(?:a|aa))+b",
    ];
    for (const pattern of dangerous) {
      expect(failure(() => assertPatternIsSafe(pattern)).code, pattern).toBe("RUNTIME_OPTIONS_INVALID");
    }
    for (const pattern of dangerous.filter(oldRefuses)) {
      expect(() => assertPatternIsSafe(pattern), pattern).toThrow();
    }
  });

  it("判据本身是线性的：十万层嵌套、十万个平铺的组都很快判完；记号不会用完回绕（M-1 / M-2）", () => {
    const nested = `${"(".repeat(100_000)}a${")".repeat(100_000)}+`;
    const flat = "(?:a)".repeat(100_000);
    // 十万层嵌套可能在 `new RegExp` 那一步就因为太深被判无效——那也是拒，照样要很快。
    const started = Date.now();
    try {
      assertPatternIsSafe(nested);
    } catch (error) {
      expect((error as PrologueError).code).toBe("RUNTIME_OPTIONS_INVALID");
    }
    expect(() => assertPatternIsSafe(flat)).not.toThrow();
    // 宽松的上限：只防平方级（原来 160 KB 的嵌套要近 10 秒），不比机器快慢。
    expect(Date.now() - started).toBeLessThan(5_000);
    // 原来字符类 / 转义各换一个私用区记号，超过 8232 个就回绕成 ASCII；现在不在字符串里替换，回绕不出 `+`。
    const many = `${Array.from({ length: 9_000 }, (_, i) => `[${String.fromCharCode(0x4e00 + i)}]`).join("")}(a+)+b`;
    expect(failure(() => assertPatternIsSafe(many)).code).toBe("RUNTIME_OPTIONS_INVALID");
    const distinct = `${Array.from({ length: 9_000 }, (_, i) => `\\u${(0x4e00 + i).toString(16)}`).join("")}(foo|bar)+`;
    expect(() => assertPatternIsSafe(distinct)).not.toThrow();
  });
});
