import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ORDER = fileURLToPath(new URL("../../../docs/slices/requirement-order.md", import.meta.url));

interface Row {
  readonly mark: "x" | "~" | " ";
  readonly name: string;
  readonly doc: string;
}

function rows(): readonly Row[] {
  const text = readFileSync(ORDER, "utf8");
  const out: Row[] = [];
  for (const line of text.split("\n")) {
    const hit = /^- \[(x|~| )\] (?:✅ )?\[([^\]]+)\]\(([^)]+)\)/.exec(line);
    if (hit === null) {
      continue;
    }
    out.push({
      mark: hit[1] as Row["mark"],
      name: hit[2] as string,
      doc: resolve(dirname(ORDER), hit[3] as string),
    });
  }
  return out;
}

/** 分册「还缺什么」那一段里，`必须` 的部分。 */
function stillMissing(doc: string): { readonly musts: readonly string[]; readonly clean: boolean } {
  const text = readFileSync(doc, "utf8");
  const at = text.indexOf("## 还缺什么");
  if (at < 0) {
    return { musts: [], clean: true };
  }
  // `应有` 之后的不进完成门，切掉。
  const body = text.slice(at).split("以下是 `应有`")[0] as string;
  return {
    musts: body.split("\n").filter((line) => line.startsWith("- **")),
    clean: body.includes("当前没有未补的 `必须`"),
  };
}

/**
 * **队列上的完成标记和分册说的话必须一致。**
 *
 * 这两处一旦对不上，「还剩什么没做」这个问题就有两个答案——而那正是
 * 技术债最容易藏进去的地方：队列说做完了，分册里还挂着三条必须，
 * 谁都不会再去看那三条。
 */
describe("完成标记和分册对得上", () => {
  const all = rows();

  it("解析得出东西来——不然这条测试等于什么也没测", () => {
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((one) => one.mark === "x").length).toBeGreaterThan(50);
  });

  it("每一条都指到一份真实存在的分册", () => {
    const missing = all.filter((one) => !existsSync(one.doc)).map((one) => one.name);
    expect(missing, "队列里这几条指向不存在的分册").toEqual([]);
  });

  it("标了 `[x]` 的，分册里不能还挂着 `必须`", () => {
    const wrong = all
      .filter((one) => one.mark === "x")
      .map((one) => ({ name: one.name, ...stillMissing(one.doc) }))
      .filter((one) => one.musts.length > 0 || !one.clean)
      .map((one) =>
        one.musts.length > 0
          ? `${one.name}：还挂着 ${one.musts.length} 条必须`
          : `${one.name}：没写「当前没有未补的 \`必须\`」`,
      );
    expect(wrong, "这几条队列说做完了，分册没同意").toEqual([]);
  });

  it("`[~]` 是「被必须退回来的」，必须没了就该翻标记", () => {
    /*
     * 只查 `[~]`，不查 `[ ]`。
     *
     * `[~]` 的含义是**做过了，但分册里有必须没成立所以退回来**——
     * 必须消失了它就该翻成 `[x]`，否则下一个人会去重做一遍。
     *
     * `[ ]` 是还没动过。那种分册本来就没有「还缺什么」清单：那一节
     * 列的是**对着已有实现**查出来的缺口，还没实现就无从查起。拿它
     * 当「已经做完」是把两件完全不同的事混作一谈。
     */
    const stale = all
      .filter((one) => one.mark === "~")
      .filter((one) => {
        const held = stillMissing(one.doc);
        return held.clean && held.musts.length === 0;
      })
      .map((one) => one.name);
    expect(stale, "这几条分册已经没有必须了，队列忘了翻标记").toEqual([]);
  });
});
