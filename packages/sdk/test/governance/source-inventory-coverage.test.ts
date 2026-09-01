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
const FIXTURE_REL = "packages/sdk/src/composition/create-runtime.ts";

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

function dumpMarkdown() {
  const repeats = Array.from({ length: 22 }, (_, i) => `
##### 符号 \`createFoo${i}\`（function）

- 作用：要调模型或管凭证时，做出可用的模型Runtime绑定关系，按合同装配。
- 架构层：Adapter/Host
- 需求：未对应
`).join("\n");
  return `# dump
${PACKAGE_HEADINGS}
- 需求：未对应
#### 文件 \`${FIXTURE_REL}\`

- 作用：对接外部时对接凭证Host Tauri。
- 架构层：Adapter/Host
- 需求：H-03

${repeats}

##### 符号 \`invalidateM2AcceptedModelRuntimeBindingV1\`（function）

- 作用：要调模型或管凭证时，把模型Runtime绑到这次调用上，后面按这份绑定走。
- 架构层：Adapter/Host
- 需求：未对应

##### 符号 \`createRuntime\`（function）

- 作用：同文件里第2个。
- 架构层：composition
- 需求：R-01
`;
}

describe("end-to-end source inventory coverage", () => {
  it("enumerates production files and requires overlay-backed 人话", () => {
    expect(repoRoot).toBe(ROOT);
    const result = inspectInventory({ root: ROOT, inventoryPath: INVENTORY_PATH });
    const report = formatInventoryReport(result);
    expect(result.missing, report).toEqual([]);
    expect(result.errors, report).toEqual([]);
    expect(result.ok, report).toBe(true);
    expect(result.files).toEqual(collectProductionSourceFiles(ROOT));
  });

  it("describes invalidate as 失效 using ACTIVE_BINDINGS, not 绑到这次调用", () => {
    const markdown = readFileSync(INVENTORY_PATH, "utf8");
    expect(markdown).toMatch(/invalidateM2AcceptedModelRuntimeBindingV1[\s\S]{0,200}失效/);
    expect(markdown).toMatch(/invalidateM2AcceptedModelRuntimeBindingV1[\s\S]{0,400}ACTIVE_BINDINGS/);
    const block = markdown.split("invalidateM2AcceptedModelRuntimeBindingV1")[1].slice(0, 400);
    expect(block).not.toMatch(/绑到这次调用/);
    expect(markdown).toMatch(/SecureContentHostPort/);
    expect(markdown).toMatch(/dispatch_fence\.rs[\s\S]{0,300}A-12/);
  });

  it("fails closed when the checker is run as a script", () => {
    const script = join(dirname(INVENTORY_PATH), "..", "..", "scripts", "check-source-inventory.mjs");
    const ran = spawnSync(process.execPath, [script], { encoding: "utf8", cwd: ROOT });
    expect(ran.status, ran.stdout + ran.stderr).toBe(0);
    expect(ran.stdout).toMatch(/^ok=true$/m);
  });

  it("rejects the previous dump templates: frame cluster, invert, uniqueness padding", () => {
    const root = mkdtempSync(join(tmpdir(), "inventory-"));
    mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
    writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\n");
    const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
    mkdirSync(dirname(inventoryPath), { recursive: true });
    writeFileSync(inventoryPath, dumpMarkdown());
    const result = inspectInventory({
      root,
      inventoryPath,
      overlayDir: join(root, "missing-overlays"),
      factsPath: join(root, "missing-facts.json"),
    });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/frame cluster|uniqueness padding|prefix-verb invert|suffix-template invert|overlay miss|banned phrase|identical sibling|English-comment-only/);
  });

  it("rejects 完成主路径 / 装配入口 / 这份数据要带 / identical sibling 作用", () => {
    const root = mkdtempSync(join(tmpdir(), "inventory-"));
    mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
    writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\nexport function createRuntimeFactory() {}\n");
    const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
    mkdirSync(dirname(inventoryPath), { recursive: true });
    writeFileSync(
      inventoryPath,
      `# dump
${PACKAGE_HEADINGS}
#### 文件 \`${FIXTURE_REL}\`

- 作用：要开会话或存大结果时，文件 event-journal-store.ts 源码通过 JournalAppendReceipt 完成主路径。
- 架构层：Adapter/Host
- 需求：未对应

##### 符号 \`createRuntimeFactory\`（function）

- 作用：要调模型或管凭证时，createM2ModelCallSourceV1 装配入口，源码接到 OPERATION_CAPTURE_REQUIRED。
- 架构层：Adapter/Host
- 需求：未对应

##### 符号 \`createRuntime\`（function）

- 作用：要调模型或管凭证时，createM2ModelCallSourceV1 装配入口，源码接到 OPERATION_CAPTURE_REQUIRED。
- 架构层：Adapter/Host
- 需求：未对应
`,
    );
    const result = inspectInventory({
      root,
      inventoryPath,
      overlayDir: join(root, "missing-overlays"),
      factsPath: join(root, "missing-facts.json"),
    });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/完成主路径/);
    expect(text).toMatch(/装配入口/);
    expect(text).toMatch(/identical sibling 作用/);
  });

  it("rejects 关键标识 / 创建可用对象，闭包抓住 / 用来描述这份形状 / 完成自己的步骤", () => {
    const root = mkdtempSync(join(tmpdir(), "inventory-"));
    mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
    writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\nexport function createRuntimeFactory() {}\n");
    const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
    mkdirSync(dirname(inventoryPath), { recursive: true });
    writeFileSync(
      inventoryPath,
      `# dump
${PACKAGE_HEADINGS}
#### 文件 \`${FIXTURE_REL}\`

- 作用：App 创建 Runtime 时，只装配，不当数据写手。create-runtime.ts 的关键标识 RuntimeModuleRegistrySnapshot。
- 架构层：composition
- 需求：未对应

##### 符号 \`createRuntimeFactory\`（function）

- 作用：App 创建 Runtime 时，createRuntimeFactory 创建可用对象，闭包抓住 FactoryDependencies。
- 架构层：composition
- 需求：未对应

##### 符号 \`createRuntime\`（function）

- 作用：App 创建 Runtime 时，RuntimeCompositionPlan 用来描述这份形状，关键字段 host、identity。
- 架构层：composition
- 需求：未对应

##### 符号 \`resolveRuntimePreset\`（function）

- 作用：App 创建 Runtime 时，resolveRuntimePreset 靠 RESOLVER_INPUT_KEYS 完成自己的步骤。
- 架构层：composition
- 需求：未对应
`,
    );
    const result = inspectInventory({
      root,
      inventoryPath,
      overlayDir: join(root, "missing-overlays"),
      factsPath: join(root, "missing-facts.json"),
    });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/关键标识/);
    expect(text).toMatch(/创建可用对象，闭包抓住/);
    expect(text).toMatch(/用来描述这份形状/);
    expect(text).toMatch(/完成自己的步骤/);
  });
});
