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

  it("现役源码不引用 Archive", () => {
    for (const abs of sources(SRC)) {
      expect(readFileSync(abs, "utf8").includes("Archive/"), `${relative(SRC, abs)} 引用了 Archive`).toBe(false);
    }
  });
});
