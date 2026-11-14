import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ERRORS = fileURLToPath(new URL("../src/kernel/core/error-codes.ts", import.meta.url));
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** 注册表里的每一个码，以及它上面那段注释。 */
function registered(): readonly { readonly code: string; readonly doc: string }[] {
  const text = readFileSync(ERRORS, "utf8");
  const lines = text.split("\n");
  const out: { code: string; doc: string }[] = [];
  for (const [index, line] of lines.entries()) {
    const hit = /^  \| "([A-Z_]+)"/.exec(line);
    if (hit === null) {
      continue;
    }
    // 往上收紧挨着的注释块。
    const doc: string[] = [];
    for (let at = index - 1; at >= 0; at -= 1) {
      const above = (lines[at] as string).trim();
      if (above.startsWith("*") || above.startsWith("/**") || above.startsWith("/*")) {
        doc.unshift(above);
        continue;
      }
      break;
    }
    out.push({ code: hit[1] as string, doc: doc.join(" ") });
  }
  return out;
}

describe("错误码注册表", () => {
  const all = registered();

  it("解析得出东西来——不然这条测试等于什么也没测", () => {
    expect(all.length).toBeGreaterThan(100);
  });

  it("**每个码要么真的有人抛，要么写明留给哪一段**", () => {
    /*
     * 一个注册了却没人抛的码，是这套 API 对调用方许下的一句空话：
     * 他们会照着它写 `catch`，而那个分支永远进不去。
     *
     * 只有一种例外：**声明早于实现**，而且说清楚留给哪一段——那时它
     * 是一条待办，不是一句空话。
     */
    /*
     * 只翻现役树，**不进 `node_modules` 也不进 `Archive/`**：前者慢得
     * 离谱，后者早已退役，拿它的用法替一个现役的码作证是错的。
     */
    const everywhere = [
      ...globSync(`${ROOT}/packages/sdk/src/**/*.ts`),
      ...globSync(`${ROOT}/packages/sdk/test/**/*.ts`),
      ...globSync(`${ROOT}/crates/**/*.rs`),
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const dead = all
      // 注册表自己那两处（联合类型一处、闭集清单一处）不算「抛过」。
      .filter((one) => everywhere.split(`"${one.code}"`).length - 1 <= 2)
      .filter((one) => !one.doc.includes("声明早于实现"))
      .map((one) => one.code);
    expect(dead, "这几个码没人抛，也没写明留给哪一段").toEqual([]);
  });

  it("留着没实现的，必须指到一个具体的段", () => {
    // 「以后会用」不是理由——说不出是哪一段，就是没想清楚谁该实现它。
    const vague = all
      .filter((one) => one.doc.includes("声明早于实现"))
      .filter((one) => !/第 \d+ 段/.test(one.doc))
      .map((one) => one.code);
    expect(vague, "这几个说了「声明早于实现」，却没说是哪一段").toEqual([]);
  });
});
