import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SLOT_NAMES } from "../src/index.js";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
/**
 * 装配根的代码——`createRuntime` 拆成并列文件以后，读槽的地方分散在这些文件里，所以要扫**整个**
 * `composition/core`，而不是只扫 `runtime.ts`（它现在只剩类型和编排，扫它等于什么都没守）。
 */
const COMPOSITION = globSync(`${SRC}/composition/core/*.ts`);

/**
 * 槽这一层最容易悄悄坏掉的两处，各钉一颗钉子。
 *
 * 两处坏起来都**不报错、不掉测试**：一处是「配了没反应」，另一处是
 * 「README 说没有槽，代码里有」。它们只会在某个 App 真去配的时候才
 * 露出来，而那时人会以为是自己配错了。
 */
describe("槽的接线", () => {
  it("**要跑哪一份实现，只能问 `slotImpl`**", () => {
    /*
     * 直接读 `input.slots?.[x]?.impl` 会漏掉两件事：
     *
     *   · 状态。`disabled` 和 `unavailable` 都该让那段逻辑不跑，否则
     *     App 明确关掉的那一槽照样在跑，而回执还照实报着「已关闭」。
     *   · 回退。一槽退到 fallback 时，回执报的是回退的名字；这时还去
     *     读主实现，就成了「挂着回退的牌子跑主实现」。
     *
     * 剩下允许的裸读只有一类：**画那张声明表的时候**——那时还没有
     * 状态可问，读它是为了决定「这一槽算不算装了」。
     */
    const offenders: string[] = [];
    let declaringFiles = 0;
    for (const file of COMPOSITION) {
      const text = readFileSync(file, "utf8");
      const at = text.indexOf("function resolveAssemblyPhase");
      if (at >= 0) {
        declaringFiles += 1;
      }
      const declaring = at < 0 ? "" : text.slice(at);
      for (const [index, line] of text.split("\n").entries()) {
        if (!/slots(\?)?\.(\[")?[a-z-]+("\])?\??\.impl/.test(line)) {
          continue;
        }
        // 声明表那一段里的裸读是对的。
        if (declaring.includes(line)) {
          continue;
        }
        offenders.push(`${relative(SRC, file)}:${index + 1}: ${line.trim()}`);
      }
    }
    // 声明表那一段必须找得到，而且只有一份——找不到，上面那个豁免就成了空话。
    expect(declaringFiles, "找不到 resolveAssemblyPhase：槽的声明表搬走了，这条守卫要跟着改").toBe(1);
    expect(COMPOSITION.length, "没扫到装配根的文件").toBeGreaterThan(10);
    expect(offenders, "这几处绕过了 slotImpl，`disabled` 会变成一句谎话").toEqual([]);
  });

  it("**闭集里每个槽都有一个模块 README 认领**", () => {
    /*
     * 一个没人认领的槽，是「谁拥有这件事」没想清楚的信号（§3.2）。
     * 它还会让 App 找不到自己该实现什么合同——README 的「可配与可换」
     * 正是那张表。
     */
    const owners = new Map<string, string[]>();
    for (const readme of globSync(`${SRC}/*/README.md`)) {
      const text = readFileSync(readme, "utf8");
      if (!text.includes("## 可配与可换")) {
        continue;
      }
      const section = (text.split("## 可配与可换")[1] as string).split("\n## ")[0] as string;
      for (const slot of SLOT_NAMES) {
        if (section.includes(`\`${slot}\``)) {
          owners.set(slot, [...(owners.get(slot) ?? []), readme]);
        }
      }
    }
    const orphans = SLOT_NAMES.filter(
      // `host` 由装配根填，不属于任何一个域模块——见 ASSEMBLED_ONLY_SLOTS。
      (slot) => slot !== "host" && !owners.has(slot),
    );
    expect(orphans, "这几个槽没有任何模块 README 认领").toEqual([]);
  });
});
