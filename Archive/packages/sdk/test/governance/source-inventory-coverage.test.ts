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
} from "../../../../../scripts/check-source-inventory.mjs";

const repoRoot = resolve(fileURLToPath(new URL("../../../../..", import.meta.url)));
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
      authoredDir: join(root, "missing-authored"),
    });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/frame cluster|uniqueness padding|prefix-verb invert|suffix-template invert|overlay miss|banned phrase|identical sibling|English-comment-only|authored miss/);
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
      authoredDir: join(root, "missing-authored"),
    });
    expect(result.ok).toBe(false);
    const text = result.errors.join("\n");
    expect(text).toMatch(/完成主路径/);
    expect(text).toMatch(/装配入口/);
    expect(text).toMatch(/identical sibling 作用/);
  });

  it("fails frame cluster on identifier-stripped stitch with different TOKENs", () => {
    const root = mkdtempSync(join(tmpdir(), "inventory-"));
    mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
    writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\n");
    const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
    mkdirSync(dirname(inventoryPath), { recursive: true });
    const symbols = Array.from({ length: 25 }, (_, i) => `
##### 符号 \`createFoo${i}\`（function）

- 作用：App 创建 Runtime 时，adapters/foo${i}.ts 这份源码用到 TOKEN_${i}，公开出口是 createFoo${i}。
- 架构层：composition
- 需求：未对应
`).join("\n");
    writeFileSync(
      inventoryPath,
      `# dump
${PACKAGE_HEADINGS}
#### 文件 \`${FIXTURE_REL}\`

- 作用：App 创建 Runtime 时，composition/create-runtime.ts 这份源码用到 RuntimePlan${1}，公开出口是 createRuntime。
- 架构层：composition
- 需求：未对应
${symbols}
`,
    );
    const facts = [
      {
        rel: FIXTURE_REL,
        comment: "",
        bodyIds: ["RuntimePlan1"],
        exports: Array.from({ length: 25 }, (_, i) => ({
          name: `createFoo${i}`,
          kind: "function",
          prefix: "create",
          bodyIds: [`TOKEN_${i}`],
          fields: [],
          reexport: "",
        })),
      },
    ];
    const factsPath = join(root, "facts.json");
    writeFileSync(factsPath, JSON.stringify(facts));
    const result = inspectInventory({
      root,
      inventoryPath,
      overlayDir: join(root, "missing-overlays"),
      factsPath,
      authoredDir: join(root, "missing-authored"),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/frame cluster/);
  });

  it("accepts one hand-authored createRuntime / invalidate / credential-host-tauri fixture", () => {
    const root = mkdtempSync(join(tmpdir(), "inventory-"));
    mkdirSync(join(root, "Archive/packages/sdk/src/composition"), { recursive: true });
    mkdirSync(join(root, "Archive/packages/sdk/src/model/adapters"), { recursive: true });
    writeFileSync(join(root, "Archive", FIXTURE_REL), "export function createRuntime() {}\n");
    writeFileSync(
      join(root, "Archive/packages/sdk/src/model/adapters/credential-host-tauri.ts"),
      "export function writeCredential() {}\n",
    );
    const inventoryPath = join(root, "docs/product/end-to-end-source-map.md");
    mkdirSync(dirname(inventoryPath), { recursive: true });
    const createTalk =
      "App 调用它创建 Runtime：核对 RuntimeCompositionPlan 后走 defaultCreateRuntime，否则交给 m2-runtime。装完之前不调模型。";
    const fileTalk =
      "App 创建 Runtime 时，先核对 AppIdentity 和 HostCapabilityManifest。对得上就走 defaultCreateRuntime；键对不上再动态加载 m2-runtime。装完之前不调模型、不跑工具。";
    const credTalk =
      "保存模型凭证时，经 SecureContentHostPort 把密钥写入加密正文，并按 WRITE_DOMAIN、AUTHORIZE_DOMAIN、DESTROY_DOMAIN 签发回执。JS 读不到密钥。";
    const invalidateTalk =
      "要调模型时，把已经接受的模型 Runtime 绑定从 ACTIVE_BINDINGS 里删掉，让它失效。之后 requireBinding 再碰到这份就会对账，不能当还有效。";
    writeFileSync(
      inventoryPath,
      `# dump
${PACKAGE_HEADINGS}
Public facade Domain Application Port Adapter/Host composition testing
- 需求：R-01
#### 文件 \`${FIXTURE_REL}\`

- 作用：${fileTalk}
- 架构层：composition
- 需求：R-01、R-06

##### 符号 \`createRuntime\`（function）

- 作用：${createTalk}
- 架构层：composition
- 需求：R-01、R-06

##### 符号 \`invalidateM2AcceptedModelRuntimeBindingV1\`（function）

- 作用：${invalidateTalk}
- 架构层：Adapter/Host
- 需求：M-05

#### 文件 \`packages/sdk/src/model/adapters/credential-host-tauri.ts\`

- 作用：${credTalk}
- 架构层：Adapter/Host
- 需求：M-03、M-04
`,
    );
    const authoredDir = join(root, "scripts/source-inventory/authored");
    mkdirSync(authoredDir, { recursive: true });
    writeFileSync(
      join(authoredDir, "spot.json"),
      JSON.stringify({
        [FIXTURE_REL]: { talk: fileTalk, layer: "composition", req: ["R-01", "R-06"] },
        [`${FIXTURE_REL}#createRuntime`]: { talk: createTalk, layer: "composition", req: ["R-01", "R-06"] },
        [`${FIXTURE_REL}#invalidateM2AcceptedModelRuntimeBindingV1`]: {
          talk: invalidateTalk,
          layer: "Adapter/Host",
          req: ["M-05"],
        },
        "packages/sdk/src/model/adapters/credential-host-tauri.ts": {
          talk: credTalk,
          layer: "Adapter/Host",
          req: ["M-03", "M-04"],
        },
      }),
    );
    const overlayDir = join(root, "scripts/source-inventory/overlays");
    mkdirSync(overlayDir, { recursive: true });
    writeFileSync(join(overlayDir, "spot.json"), readFileSync(join(authoredDir, "spot.json"), "utf8"));
    const facts = [
      {
        rel: FIXTURE_REL,
        comment: "",
        bodyIds: ["AppIdentity", "HostCapabilityManifest", "defaultCreateRuntime"],
        exports: [
          { name: "createRuntime", kind: "function", prefix: "create", bodyIds: ["RuntimeCompositionPlan", "defaultCreateRuntime"], fields: [], reexport: "" },
          { name: "invalidateM2AcceptedModelRuntimeBindingV1", kind: "function", prefix: "invalidate", bodyIds: ["ACTIVE_BINDINGS"], fields: [], reexport: "" },
        ],
      },
      {
        rel: "packages/sdk/src/model/adapters/credential-host-tauri.ts",
        comment: "",
        bodyIds: ["SecureContentHostPort", "WRITE_DOMAIN"],
        exports: [],
      },
    ];
    const factsPath = join(root, "facts.json");
    writeFileSync(factsPath, JSON.stringify(facts));
    const result = inspectInventory({ root, inventoryPath, overlayDir, factsPath, authoredDir });
    const report = formatInventoryReport(result);
    expect(result.errors.filter((e) => e.includes("frame cluster")), report).toEqual([]);
    expect(result.errors.filter((e) => e.includes("authored miss")), report).toEqual([]);
    expect(result.ok, report).toBe(true);
  });
});
