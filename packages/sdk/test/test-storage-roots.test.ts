import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST = resolve(fileURLToPath(new URL(".", import.meta.url)));

/*
 * 测试不往本人的家目录里写。`createNodeHost()` 不给 `storageRoot` 时落到 `~/.prologue/store/<平台>-node`，
 * 跑一遍测试就会在开发者真实的家目录里留下记录（下游 Molis BL-1077 查出的就是这个）。`createHeadlessHost` 把选项原样
 * 交给它，同样会落到那里。所以测试里（含子进程夹具 `.mjs`）每一处 `createNodeHost(…)` / `createHeadlessHost(…)`
 * 都要自己写出 `storageRoot`，或改用 `support/node-host.ts` 的 `testNodeHost()`，它每次给一个新的临时目录。
 */
function callsWithoutStorageRoot(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/create(?:Node|Headless)Host\(/gu)) {
    let depth = 1;
    let end = (match.index ?? 0) + match[0].length;
    while (depth > 0 && end < source.length) {
      const char = source[end];
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      end += 1;
    }
    const argument = source.slice((match.index ?? 0) + match[0].length, end - 1);
    if (!argument.includes("storageRoot")) found.push(`${match[0]}${argument.trim()})`);
  }
  return found;
}

describe("test storage roots", () => {
  it("no test or child fixture opens a Node Host on the default storage root under the home directory", () => {
    const offenders: string[] = [];
    for (const name of readdirSync(TEST, { recursive: true, encoding: "utf8" })) {
      // 这个文件自己的说明与样例里就有裸调用；支援文件就是给出临时目录的那一处。
      if (!/\.(?:ts|mts|mjs)$/u.test(name) || name === "test-storage-roots.test.ts" || name === join("support", "node-host.ts")) continue;
      for (const call of callsWithoutStorageRoot(readFileSync(join(TEST, name), "utf8"))) offenders.push(`${name}: ${call}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the check sees a bare call, an options object without storageRoot and a headless Host", () => {
    expect(callsWithoutStorageRoot("createNodeHost(); createNodeHost({ network: x }); createHeadlessHost({ roots: [w] })")).toHaveLength(3);
    expect(callsWithoutStorageRoot("createNodeHost({ storageRoot: dir, exclusiveOwner: true })")).toEqual([]);
  });
});
