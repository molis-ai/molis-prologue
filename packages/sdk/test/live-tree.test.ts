import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const SRC = join(ROOT, "packages/sdk/src");
const ts = createRequire(import.meta.url)("typescript") as typeof import("typescript");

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

/*
 * src 内部的 import 图。
 *
 * 用 TypeScript 自己的 `preProcessFile` 取：它认静态 `import`、`export … from`、
 * 动态 `import()`，也认 `import type`，并且不会被注释和字符串里长得像 import 的
 * 文字骗到。以前这里是一条匹配 `from "../../x/(core|plugin)/y.js"` 的正则——只认
 * 两层相对路径，更深的、动态的、`api/` 的写法一概看不见。
 */
interface ImportEdge {
  /** 相对 src 的发起文件。 */
  readonly from: string;
  /** 相对 src 的目标文件。 */
  readonly to: string;
}

function resolveTarget(fromAbs: string, specifier: string): string | undefined {
  const base = resolve(dirname(fromAbs), specifier);
  for (const candidate of [base.replace(/\.js$/, ".ts"), `${base}.ts`, join(base, "index.ts")]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function importEdges(): ImportEdge[] {
  const edges: ImportEdge[] = [];
  for (const abs of sources(SRC)) {
    for (const imported of ts.preProcessFile(readFileSync(abs, "utf8"), true, true).importedFiles) {
      if (!imported.fileName.startsWith(".")) continue;
      const target = resolveTarget(abs, imported.fileName);
      if (target === undefined) continue; // 指不到文件的 import 由 tsc 报，不是这里的事
      edges.push({
        from: relative(SRC, abs).replaceAll("\\", "/"),
        to: relative(SRC, target).replaceAll("\\", "/"),
      });
    }
  }
  return edges;
}

/** 模块 = src 下第一级目录；src 根上的文件（index / node / tauri）是公开入口。 */
const ENTRY = "(入口)";
const moduleOf = (rel: string): string => (rel.includes("/") ? (rel.split("/")[0] as string) : ENTRY);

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
    for (const file of ["index.ts", "experimental.ts"]) {
      const entry = readFileSync(join(SRC, file), "utf8");
      const specifiers = [...entry.matchAll(/from "([^"]+)"/g)].map((m) => m[1] ?? "");
      expect(specifiers.length, `${file} 不应为空入口`).toBeGreaterThan(0);
      for (const specifier of specifiers) {
        expect(
          /^\.\/[a-z-]+\/api\/index\.js$/.test(specifier),
          `公开入口 ${file} 不得引用 ${specifier}；只能从 ./<模块>/api/index.js 转出`,
        ).toBe(true);
        const owner = specifier.split("/")[1] ?? "";
        expect(TERMINAL.includes(owner as (typeof TERMINAL)[number]), `${owner} 不在终态清单内`).toBe(true);
      }
    }
  });

  /*
   * 跨模块只走对方的 barrel（`core/index.ts`）。
   *
   * AGENTS.md §3.6：「跨模块只走 Port ... 禁止 deep import 另一个模块的
   * 内部类、状态机或存储。」这条纪律本来一直是人记着的，所以做成机械
   * 检查，不靠人记得。（TS 与 Rust 两侧的命令契约另有 `tauri-contract.test.ts`
   * 做机械对照，不在这里。）
   *
   * 检查的是**任意相对深度、任意写法**的 import（静态、`export … from`、
   * 动态 `import()`、`import type`），不是某一种路径形状。
   *
   * 两处**点名的例外**，不是一刀豁免：
   *   · `composition/` 是装配根，§3.6 明说「装配根负责接线」——但接的是别的
   *     模块的 `plugin/`（适配器），不是它们的 `core/` 内部文件；
   *   · `testing/` 复用 host 的真实路径规则——测试笼子和生产笼子必须是
   *     **同一份规则**（§3.5.3），抄一份才是错的。
   */
  it("跨模块只从对方的 barrel 进，不绕过去直取内部文件", () => {
    const offenders: string[] = [];
    for (const edge of importEdges()) {
      const importer = moduleOf(edge.from);
      const target = moduleOf(edge.to);
      // 公开入口另有一条检查；同一模块内部的 import 随便。
      if (importer === ENTRY || importer === target) continue;
      const inside = edge.to.slice(target.length + 1); // 相对目标模块根，如 core/index.ts
      if (inside === "core/index.ts") continue;
      if (importer === "composition" && inside.startsWith("plugin/")) continue;
      if (importer === "testing" && edge.to === "host/core/workspace-path.ts") continue;
      offenders.push(`${edge.from} → ${edge.to}`);
    }
    expect(offenders, "跨模块要走对方的 core/index.ts，不绕过 barrel").toEqual([]);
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

  /*
   * 层方向。
   *
   * 每个模块的 README 声明了自己属于哪一层（内核层 / 引擎层 / 模块层 / 测试替身）。
   * 声明了却没人查方向，等于没有声明——原先内核层的 `runtime` 为了凑配置树去
   * 反向 import 引擎层，就是这么长出来的。规则：
   *   · 内核层只可依赖内核层，以及 `host/core`——Host 的合同 / Port 正是
   *     「跨模块只走 Port」要依赖的那一份；
   *   · 模块层不得依赖引擎层；
   *   · 谁都不得依赖装配根和测试替身；装配根与测试替身可以依赖所有模块。
   * 现在没有存量例外。要加一条，先在 architecture.md §13 写明理由。
   */
  it("层方向：内核层不依赖上层，模块层不依赖引擎层", () => {
    const layerOf = new Map<string, string>();
    for (const name of TERMINAL) {
      const layer = readFileSync(join(SRC, name, "README.md"), "utf8").match(/^> 层：([^\s·]+)/m)?.[1];
      expect(layer, `${name}/README.md 的层声明读不出来`).toBeDefined();
      layerOf.set(name, layer as string);
    }
    const offenders: string[] = [];
    for (const edge of importEdges()) {
      const importer = moduleOf(edge.from);
      const target = moduleOf(edge.to);
      if (importer === ENTRY || importer === target) continue;
      if (importer === "composition" || importer === "testing") continue;
      if (target === "composition" || target === "testing") {
        offenders.push(`${edge.from} → ${edge.to}（谁都不得依赖装配根和测试替身）`);
        continue;
      }
      const from = layerOf.get(importer);
      const to = layerOf.get(target);
      if (from === "内核层" && to !== "内核层" && !edge.to.startsWith("host/core/")) {
        offenders.push(`${edge.from} → ${edge.to}（内核层 → ${to ?? "?"}）`);
      }
      if (from === "模块层" && to === "引擎层") {
        offenders.push(`${edge.from} → ${edge.to}（模块层 → 引擎层）`);
      }
    }
    expect(offenders, "层方向反了：把共用的东西沉到下层，或让装配根接线").toEqual([]);
  });

  it("模块之间不成环（含类型 import，任意长度）", () => {
    /*
     * **环就是分包没分清。**
     *
     * 模块之间互相 import，就说不清谁是谁的下层：改一边要同时读几边，而共用的
     * 那点东西本该往 `kernel` 沉。type-only 的环运行时不炸，但结构上一样是环——
     * 而且它会静默长出来。以前这里只比较 A↔B 两两互指，查不出 A→B→C→A 这样的
     * 长环（现存过一个横跨 agent / orchestration / runtime / session / tool 的
     * 五模块环，它就是这样漏过去的）；这一条用强连通分量，任意长度都查。
     * 装配根和测试替身不算：它们本来就依赖所有模块，没人依赖它们（上一条在守）。
     */
    const edges = new Map<string, Set<string>>();
    for (const edge of importEdges()) {
      const a = moduleOf(edge.from);
      const b = moduleOf(edge.to);
      if (a === b) continue;
      if ([a, b].some((one) => one === ENTRY || one === "composition" || one === "testing")) continue;
      const set = edges.get(a) ?? new Set<string>();
      set.add(b);
      edges.set(a, set);
    }
    let counter = 0;
    const index = new Map<string, number>();
    const low = new Map<string, number>();
    const stack: string[] = [];
    const onStack = new Set<string>();
    const cycles: string[] = [];
    const visit = (node: string): void => {
      index.set(node, counter);
      low.set(node, counter);
      counter += 1;
      stack.push(node);
      onStack.add(node);
      for (const next of edges.get(node) ?? []) {
        if (!index.has(next)) {
          visit(next);
          low.set(node, Math.min(low.get(node) ?? 0, low.get(next) ?? 0));
        } else if (onStack.has(next)) {
          low.set(node, Math.min(low.get(node) ?? 0, index.get(next) ?? 0));
        }
      }
      if (low.get(node) === index.get(node)) {
        const group: string[] = [];
        let member: string | undefined;
        do {
          member = stack.pop();
          if (member !== undefined) {
            onStack.delete(member);
            group.push(member);
          }
        } while (member !== undefined && member !== node);
        if (group.length > 1) cycles.push(group.sort().join(" ↔ "));
      }
    };
    for (const node of [...edges.keys()].sort()) {
      if (!index.has(node)) visit(node);
    }
    expect(cycles, "这几个模块绕成了环；把共用的那点东西沉到 kernel，或让装配根接线").toEqual([]);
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

  it("composition/core 只做装配与接线，不得重新长成领域堆积区", () => {
    const compCore = join(SRC, "composition/core");
    const files = sources(compCore);
    const totalLines = files.reduce((sum, abs) => sum + readFileSync(abs, "utf8").split("\n").length, 0);
    expect(files.length, "composition/core 文件数超出上限；领域逻辑应落回所属模块 core/").toBeLessThanOrEqual(40);
    expect(totalLines, "composition/core 总行数超出上限；领域逻辑应落回所属模块 core/").toBeLessThanOrEqual(13_500);
  });

  it("已开工模块的 README 已如实回答 §3.7.4 四问，不留空白模板", () => {
    for (const name of TERMINAL) {
      const at = join(SRC, name);
      if (sources(at).length === 0) continue;
      const readme = readFileSync(join(at, "README.md"), "utf8");
      expect(
        readme.includes("开工前按") || readme.includes("待开工"),
        `${name}/README.md 仍留有未填写的 §3.7.4 空白模板`,
      ).toBe(false);
    }
  });
});
