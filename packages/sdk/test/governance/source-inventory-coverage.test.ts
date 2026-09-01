import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

const PACKAGE_HEADINGS = `
### \`packages/sdk\`

包说明。

### \`packages/adeptify-compat\`

包说明。

### \`crates/prologue-host-contract\`

包说明。

### \`crates/prologue-host-tauri\`

包说明。

### \`crates/prologue-storage\`

包说明。
`;

const FIXTURE_REL = "packages/sdk/src/composition/create-runtime.ts";

function writeFixture(markdown: string) {
  const root = mkdtempSync(join(tmpdir(), "inventory-"));
  mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
  writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\nexport function createRuntimeFactory() {}\n");
  const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
  mkdirSync(dirname(inventoryPath), { recursive: true });
  writeFileSync(inventoryPath, markdown);
  return { root, inventoryPath };
}

describe("end-to-end source inventory coverage", () => {
  it("enumerates production files and requires per-file plus per-symbol 人话", () => {
    expect(repoRoot).toBe(ROOT);
    const result = inspectInventory({ root: ROOT, inventoryPath: INVENTORY_PATH });
    const report = formatInventoryReport(result);
    expect(result.files.length, report).toBeGreaterThan(0);
    expect(result.missing, report).toEqual([]);
    expect(result.errors, report).toEqual([]);
    expect(result.ok, report).toBe(true);
    expect(result.sampled, report).toBeGreaterThan(0);
    expect(result.files).toEqual(collectProductionSourceFiles(ROOT));
  });

  it("keeps createRuntime and createRuntimeFactory as different 人话", () => {
    const markdown = readInventory();
    const factory = markdown.match(
      /##### 符号 `createRuntimeFactory`（function）\n\n- 作用：(.+)/,
    )?.[1];
    const create = markdown.match(
      /##### 符号 `createRuntime`（function）\n\n- 作用：(.+)/,
    )?.[1];
    expect(factory).toBeTruthy();
    expect(create).toBeTruthy();
    expect(factory).not.toBe(create);
    expect(factory).not.toMatch(/工厂。调用方用它把零件装成能用的对象/);
    expect(create).toMatch(/App/);
  });

  it("fails closed when the checker is run as a script against the real inventory", () => {
    const script = join(dirname(INVENTORY_PATH), "..", "..", "scripts", "check-source-inventory.mjs");
    const ran = spawnSync(process.execPath, [script], { encoding: "utf8", cwd: ROOT });
    expect(ran.status, ran.stdout + ran.stderr).toBe(0);
    expect(ran.stdout).toMatch(/^ok=true$/m);
    expect(ran.stdout).toMatch(/^missing=0$/m);
    expect(ran.stdout).toMatch(/^errors=0$/m);
  });

  it("rejects identical sibling-symbol 作用", () => {
    const { root, inventoryPath } = writeFixture(`# 梳理
${PACKAGE_HEADINGS}
- 需求：未对应
#### 文件 \`${FIXTURE_REL}\`

- 作用：App 创建 Runtime 时走这里：核对身份、握手、装模块。装完之前不调模型。
- 架构层：composition
- 需求：R-01

##### 符号 \`createRuntimeFactory\`（function）

- 作用：工厂。调用方用它把零件装成能用的对象，而不是自己去拼内部结构。相对这个文件的职责：App 创建 Runtime 的入口。
- 架构层：composition
- 需求：R-01

##### 符号 \`createRuntime\`（function）

- 作用：工厂。调用方用它把零件装成能用的对象，而不是自己去拼内部结构。相对这个文件的职责：App 创建 Runtime 的入口。
- 架构层：composition
- 需求：R-01
`);
    const result = inspectInventory({ root, inventoryPath });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/identical sibling 作用/);
    expect(result.errors.join("\n")).toMatch(/kind-template/);
  });

  it("rejects filename-token 作用, leftover untranslated stems, and whole-module ID lists", () => {
    const { root, inventoryPath } = writeFixture(`# 梳理
${PACKAGE_HEADINGS}
#### 文件 \`${FIXTURE_REL}\`

- 作用：这个文件负责「create、runtime」。wire validation repository
- 架构层：composition
- 需求：M-01、M-02、M-03、M-04、M-05、M-06、M-07、M-08

##### 符号 \`createRuntime\`（function）

- 作用：函数。调用它才会发生对应行为。
- 架构层：composition
- 需求：M-01、M-02、M-03、M-04、M-05、M-06、M-07、M-08
`);
    const result = inspectInventory({ root, inventoryPath });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/filename-token dictionary|leftover English stem|kind-template/);
    expect(text).toMatch(/whole-module spray/);
    expect(text).toMatch(/zero 未对应/);
  });

  it("rejects 用这个文件 templates, quoted leftover latin, and patch_ matching dispatch_fence", () => {
    const { root, inventoryPath } = writeFixture(`# 梳理
${PACKAGE_HEADINGS}
- 需求：未对应
#### 文件 \`${FIXTURE_REL}\`

- 作用：桌面壳里真正碰操作系统的 Host用这个文件派出围栏。这里对接真实外部系统。
- 架构层：Adapter/Host
- 需求：H-03

##### 符号 \`createRuntime\`（function）

- 作用：要调模型的人用「v」「1」这份说明来对齐字段和取值。它只描述形状，不发网、不写盘。
- 架构层：Adapter/Host
- 需求：H-03
`);
    const fenceRoot = root;
    const fenceRel = "crates/prologue-host-tauri/src/dispatch_fence.rs";
    mkdirSync(join(fenceRoot, "Archive/crates/prologue-host-tauri/src"), { recursive: true });
    writeFileSync(join(fenceRoot, "Archive", fenceRel), "pub fn issue() {}\n");
    const markdown = readFileSync(inventoryPath, "utf8") + `
#### 文件 \`${fenceRel}\`

- 作用：桌面壳里真正碰操作系统的 Host用这个文件派出围栏。
- 架构层：Adapter/Host
- 需求：H-03
`;
    writeFileSync(inventoryPath, markdown);
    const result = inspectInventory({ root: fenceRoot, inventoryPath });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/用这个文件|kind-template/);
    expect(text).toMatch(/leftover English stem|quoted/);
    expect(text).toMatch(/substring-false ID|H-03/);
  });
});

function readInventory(): string {
  return readFileSync(INVENTORY_PATH, "utf8");
}
