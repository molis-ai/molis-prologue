import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  collectProductionSourceFiles,
  formatInventoryReport,
  inspectInventory,
  INVENTORY_PATH,
  ROOT,
} from "../../../../scripts/check-source-inventory.mjs";

const repoRoot = resolve(fileURLToPath(new URL("../../../..", import.meta.url)));

describe("end-to-end source inventory coverage", () => {
  it("enumerates live production files and requires each path plus 人话 in the inventory document", () => {
    expect(repoRoot).toBe(ROOT);
    const result = inspectInventory({ root: ROOT, inventoryPath: INVENTORY_PATH });
    const report = formatInventoryReport(result);
    expect(result.files.length, report).toBeGreaterThan(0);
    expect(result.missing, report).toEqual([]);
    expect(result.errors, report).toEqual([]);
    expect(result.ok, report).toBe(true);
    expect(result.sampled, report).toBeGreaterThan(0);

    const markdown = readFileSync(INVENTORY_PATH, "utf8");
    const files = collectProductionSourceFiles(ROOT);
    const composition = files.filter((rel) => rel.includes("/composition/"));
    expect(composition.length).toBeGreaterThan(0);
    for (const rel of composition) {
      const heading = `#### 文件 \`${rel}\``;
      const start = markdown.indexOf(heading);
      expect(start, rel).toBeGreaterThanOrEqual(0);
      const block = markdown.slice(start, start + 800);
      expect(block, rel).toMatch(/^- 作用：.+/m);
      expect(block, rel).not.toMatch(new RegExp(`^- 作用：${rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
      expect(block, rel).toMatch(/^- 架构层：(Public facade|Domain|Application|Port|Adapter\/Host|composition|testing)$/m);
      expect(block, rel).toMatch(/^- 需求：.+/m);
    }
  });

  it("fails closed when the checker is run as a script against the real inventory", () => {
    const script = join(dirname(INVENTORY_PATH), "..", "..", "scripts", "check-source-inventory.mjs");
    const ran = spawnSync(process.execPath, [script], { encoding: "utf8", cwd: ROOT });
    expect(ran.status, ran.stdout + ran.stderr).toBe(0);
    expect(ran.stdout).toMatch(/^inventory=docs\/product\/end-to-end-source-map.md$/m);
    expect(ran.stdout).toMatch(/^ok=true$/m);
    expect(ran.stdout).toMatch(/^missing=0$/m);
  });
});
