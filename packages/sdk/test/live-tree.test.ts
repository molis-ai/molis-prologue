import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const SRC = join(ROOT, "packages/sdk/src");

// 终态分包：封闭集合，不可增删改名。按需求父分册 1:1 推出来。
// 要改这份清单，先改 docs/product/architecture.md 和需求分册，
// 再改 packages/sdk/src/README.md 与本文件——三处一起改，缺一处就红。
const TERMINAL = [
  "agent",
  "app-data",
  "artifact",
  "character",
  "composition",
  "context",
  "data-source",
  "delivery",
  "effect-policy",
  "function",
  "hooks",
  "host",
  "kernel",
  "mcp",
  "memory",
  "model",
  "observability",
  "orchestration",
  "plugin",
  "resource",
  "runtime",
  "scenario-pack",
  "session",
  "skill",
  "source",
  "testing",
  "tool",
  "ui-control",
  "workspace",
] as const;

const LANDING = new Set(["core", "api", "plugin"]);

function dirs(at: string): string[] {
  return readdirSync(at)
    .filter((name) => statSync(join(at, name)).isDirectory())
    .sort();
}

function walk(at: string, acc: string[] = []): string[] {
  for (const name of readdirSync(at)) {
    const target = join(at, name);
    if (statSync(target).isDirectory()) walk(target, acc);
    else acc.push(target);
  }
  return acc;
}

function sources(at: string): string[] {
  return walk(at).filter((abs) => /\.ts$/.test(abs));
}

describe("终态分包", () => {
  const present = dirs(SRC);

  it("模块集合正好是终态清单，不多不少", () => {
    const extra = present.filter((name) => !TERMINAL.includes(name as (typeof TERMINAL)[number]));
    const missing = TERMINAL.filter((name) => !present.includes(name));
    expect(extra, "多出的模块。终态分包是封闭集合；新职责要么归入现有模块，要么先改架构和需求").toEqual([]);
    expect(missing, "缺少的模块。目录和 README 应一直在，只有实现按队列出现").toEqual([]);
  });

  it("每个模块都有 README，并声明层、需求主人和队列段", () => {
    for (const name of TERMINAL) {
      const readme = join(SRC, name, "README.md");
      const text = readFileSync(readme, "utf8");
      expect(text.startsWith(`# ${name}\n`), `${name}/README.md 首行应是模块名`).toBe(true);
      for (const field of ["> 层：", "> 需求主人：", "> 进入队列："]) {
        expect(text.includes(field), `${name}/README.md 缺 ${field}`).toBe(true);
      }
      for (const heading of ["## 唯一职责", "## 不拥有", "## 落点"]) {
        expect(text.includes(heading), `${name}/README.md 缺 ${heading}`).toBe(true);
      }
    }
  });

  it("清单与 src/README.md 一致", () => {
    const text = readFileSync(join(SRC, "README.md"), "utf8");
    // 只看「## 清单」那一节；后面的「旧包名去哪了」是另一张表。
    const section = text.split("## 清单")[1]?.split("\n## ")[0] ?? "";
    const listed = [...section.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1] ?? "").sort();
    expect(listed).toEqual([...TERMINAL].sort());
  });

  it("未开工的模块只有 README，不占代码和空目录", () => {
    for (const name of TERMINAL) {
      const at = join(SRC, name);
      if (sources(at).length > 0) continue;
      expect(dirs(at), `${name} 未开工却已有子目录；落点由开工那一刀建`).toEqual([]);
      expect(
        walk(at).map((abs) => relative(at, abs)),
        `${name} 未开工却已有文件`,
      ).toEqual(["README.md"]);
    }
  });

  it("已开工的模块落点只有 core / api / plugin，且都非空", () => {
    for (const name of TERMINAL) {
      const at = join(SRC, name);
      if (sources(at).length === 0) continue;
      for (const landing of dirs(at)) {
        expect(LANDING.has(landing), `${name}/${landing} 不是 core / api / plugin`).toBe(true);
        expect(
          sources(join(at, landing)).length,
          `${name}/${landing} 是空目录；只建真的有内容的落点`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("没有占位文件", () => {
    for (const abs of walk(SRC)) {
      expect(/(^|\/)\.keep$/.test(relative(SRC, abs)), `${relative(SRC, abs)} 是占位文件`).toBe(false);
    }
  });

  it("公开入口只从各模块 api/ 转出", () => {
    const entry = readFileSync(join(SRC, "index.ts"), "utf8");
    const specifiers = [...entry.matchAll(/from "([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(
        /^\.\/[a-z-]+\/api\/index\.js$/.test(specifier),
        `公开入口不得引用 ${specifier}；只能从 ./<模块>/api/index.js 转出`,
      ).toBe(true);
      const owner = specifier.split("/")[1] ?? "";
      expect(TERMINAL.includes(owner as (typeof TERMINAL)[number]), `${owner} 不在终态清单内`).toBe(true);
    }
  });

  /*
   * 跨模块只走对方的 barrel。
   *
   * AGENTS.md §3.6：「跨模块只走 Port ... 禁止 deep import 另一个模块的
   * 内部类、状态机或存储。」这条纪律**本来一直是人记着的**，没有任何东西
   * 在守。而这一轮已经被「两边分开编译、谁也看不见谁」咬了三次
   * （命令没登记、回应字段、寻址片段字符集），所以这类纪律一律做成机械
   * 检查，不靠人记得。
   *
   * 两处**点名的例外**，不是一刀豁免：
   *   · `composition/` 是装配根，§3.6 明说「装配根负责接线」；
   *   · `testing/` 复用 host 的真实路径规则——测试笼子和生产笼子必须是
   *     **同一份规则**（§3.5.3），抄一份才是错的。
   */
  it("跨模块只从对方的 barrel 进，不绕过去直取内部文件", () => {
    /** 装配根接线，和测试笼子复用生产规则。 */
    const ALLOWED = ["composition", "testing"];
    const offenders: string[] = [];

    for (const abs of walk(SRC)) {
      if (!abs.endsWith(".ts")) {
        continue;
      }
      const rel = relative(SRC, abs);
      const owner = rel.split("/")[0] ?? "";
      const source = readFileSync(abs, "utf8");
      for (const hit of source.matchAll(/from "\.\.\/\.\.\/([a-z-]+)\/(core|plugin)\/([a-z-]+)\.js"/g)) {
        const target = hit[1] ?? "";
        const file = hit[3] ?? "";
        if (target === owner || file === "index" || ALLOWED.includes(owner)) {
          continue;
        }
        offenders.push(`${rel} 直取了 ${target}/${hit[2]}/${file}.js`);
      }
    }

    expect(offenders, "跨模块要走对方的 core/index.js，不绕过 barrel").toEqual([]);
  });

  it("有代码的模块，README 不能还写着未开工", () => {
    for (const name of TERMINAL) {
      const at = join(SRC, name);
      if (sources(at).length === 0) continue;
      const readme = readFileSync(join(at, "README.md"), "utf8");
      expect(
        readme.includes("未开工"),
        `${name} 已经有实现，README 却还写着未开工——文档腐烂在这里就该红`,
      ).toBe(false);
    }
  });

  it("领域不直取系统随机源和系统时钟", () => {
    // 抖动要能在同一颗种子下复现，过期要能被拨快——所以这两样只能
    // 走 Port。Host 实现和测试替身是允许的：它们就是那个 Port 的落地。
    const allowed = ["host/plugin/", "testing/", "runtime/core/random.ts"];
    for (const abs of sources(SRC)) {
      const rel = relative(SRC, abs).replaceAll("\\", "/");
      if (allowed.some((prefix) => rel.startsWith(prefix) || rel === prefix)) continue;
      const text = readFileSync(abs, "utf8");
      for (const banned of ["Math.random(", "Date.now(", "randomUUID("]) {
        expect(text.includes(banned), `${rel} 直取了 ${banned}；改走 Runtime 的 Port`).toBe(false);
      }
    }
  });

  it("模块之间不成环", () => {
    /*
     * **双向依赖就是分包没分清。**
     *
     * 两个模块互相 import，就说不清谁是谁的下层：改一边要同时读两边，
     * 而共用的那点东西本该往 `kernel` 沉。type-only 的环运行时不炸，
     * 但结构上一样是环——而且它会静默长出来，所以这条断言必须在。
     */
    const edges = new Map<string, Set<string>>();
    for (const abs of sources(SRC)) {
      const rel = relative(SRC, abs).replaceAll("\\", "/");
      const owner = rel.split("/")[0] as string;
      const text = readFileSync(abs, "utf8");
      for (const [, other] of text.matchAll(/from "\.\.\/\.\.\/([a-z-]+)\//g)) {
        if (other === owner) continue;
        const set = edges.get(owner) ?? new Set<string>();
        set.add(other as string);
        edges.set(owner, set);
      }
    }
    const cycles: string[] = [];
    for (const [a, deps] of edges) {
      for (const b of deps) {
        if (edges.get(b)?.has(a) === true && a < b) {
          cycles.push(`${a} ↔ ${b}`);
        }
      }
    }
    expect(cycles, "这几对模块互相依赖；把共用的那点东西沉到 kernel").toEqual([]);
  });

  it("现役源码不引用 Archive", () => {
    for (const abs of sources(SRC)) {
      expect(readFileSync(abs, "utf8").includes("Archive/"), `${relative(SRC, abs)} 引用了 Archive`).toBe(false);
    }
  });

  it("源码里不留字面 NUL 字节——要 NUL 就写 `\\0` 转义", () => {
    /*
     * 有三处拿 NUL 当分隔符（打包去重的 key、断路器的 key、glob 的内部
     * 标记）。**选它正是因为正常文本里出不来这个字节**：换成可打印字符
     * 就能被内容伪造，两条不同的东西算出同一个 key。所以 NUL 本身要留着。
     *
     * 但**字面字节**写进源文件，工具链会把整个文件当二进制：
     *   · `git diff` 报「Binary files differ」——这三个文件到此为止的每
     *     一次改动都没能被 review 到内容；
     *   · `rg` 默认跳过它们——任何 grep 型排查都会静默少看几个文件，而
     *     不会告诉你少看了。
     *
     * 写成 `\0` 转义，运行时的值一模一样，上面两样毛病都没有。
     */
    for (const abs of sources(SRC)) {
      const rel = relative(SRC, abs);
      expect(readFileSync(abs).includes(0), `${rel} 里有字面 NUL 字节；改写成 \\0 转义`).toBe(false);
    }
  });
});
