import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SLOT_NAMES } from "../src/index.js";

const REPO = new URL("../../..", import.meta.url).pathname;
const SRC = new URL("../src", import.meta.url).pathname;
const CATALOGUE = join(REPO, "docs/product/requirements/programs/extension-seams.md");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const at = join(dir, name);
    if (statSync(at).isDirectory()) {
      out.push(...sources(at));
    } else if (at.endsWith(".ts")) {
      out.push(at);
    }
  }
  return out;
}

/**
 * **一个 App 想扩展这套 SDK，一共有哪几个口子。**
 *
 * 口子散在二十来个文件里，而新加一个口子的人不会记得回来登记——所以
 * 这几条逐行核那张表。不核的话它会慢慢和现实脱节，而脱节的表比没有表
 * 更坏：读的人以为自己看全了。
 */
describe("扩展缝清单", () => {
  const catalogue = readFileSync(CATALOGUE, "utf8");

  it("**十个槽一个不少地在表上**", () => {
    const missing = SLOT_NAMES.filter((one) => !catalogue.includes(`\`${one}\``));
    expect(missing, "这几槽在闭集里但表上没有").toEqual([]);
  });

  it("**表上没有闭集之外的槽**", () => {
    /*
     * 反过来也核一遍：表上写着一个其实不存在的槽，读的人会去找它。
     * 只看「槽」那一节的行——第三层那张表里也有反引号。
     */
    const slotSection = catalogue.slice(
      catalogue.indexOf("### 一、槽"),
      catalogue.indexOf("### 二、构造参数"),
    );
    const listed = [...slotSection.matchAll(/^\| `([a-z-]+)`/gm)].map((one) => one[1] as string);
    const strays = listed.filter((one) => !(SLOT_NAMES as readonly string[]).includes(one));
    expect(strays, "表上这几槽并不存在").toEqual([]);
  });

  it("**第三层每一行的落点都真的打得开**", () => {
    const anchors = [...catalogue.matchAll(/`(packages\/sdk\/src\/[^`]+\.ts)`/g)].map(
      (one) => one[1] as string,
    );
    expect(anchors.length).toBeGreaterThan(8);
    const broken = anchors.filter((one) => !existsSync(join(REPO, one)));
    expect(broken, "这几行的落点不存在").toEqual([]);
  });

  it("**代码里每一个标了「App 提供 / 插件缝」的模块都在表上**", () => {
    /*
     * 判据是**模块**，不是每一句注释。
     *
     * 按注释逐句比会把「同一个口在两处各说一遍」算成两个口——那种噪声
     * 会让这条测试很快被人加进忽略名单。按模块比抓得住真正要紧的那件
     * 事：**新开了一个口子，而表上没有它。**
     */
    const marked = new Set<string>();
    for (const at of sources(SRC)) {
      const text = readFileSync(at, "utf8");
      const where = relative(SRC, at);
      if (!where.includes("/")) {
        // 根出口那几个文件不是模块，跳过。
        continue;
      }
      if (/App 或插件提供|由 App 提供|\*\*App 提供\*\*|插件缝|App 在装配时挂/.test(text)) {
        marked.add(where.split("/")[0] as string);
      }
    }
    const missing = [...marked].filter((one) => !catalogue.includes(`packages/sdk/src/${one}/`)).sort();
    expect(missing, "这几个模块开了口子，但扩展缝清单上没有它们").toEqual([]);
  });

  it("**每一行都说了「不给会怎样」**", () => {
    /*
     * 这一条守的是那句贯穿全篇的规矩：**没挂上就照实报不可用**。
     *
     * 一行只写「交的是什么」而不写「不给会怎样」，等于把最容易出事的
     * 那一半留给读的人自己猜——而他多半会猜「那就用默认的吧」。
     */
    const rows = catalogue
      .split("\n")
      .filter((line) => line.startsWith("| ") && !line.startsWith("| ---"))
      .map((line) => line.split("|").map((cell) => cell.trim()))
      // 表头那几行不算；三张表的最后一列都是「不给会怎样」。
      .filter((cells) => cells.length > 3 && !cells.includes("不给会怎样"));
    expect(rows.length).toBeGreaterThan(20);
    const thin = rows.filter((cells) => (cells[cells.length - 2] ?? "").length < 4);
    expect(thin.map((cells) => cells[1]), "这几行没说不给会怎样").toEqual([]);
  });
});
