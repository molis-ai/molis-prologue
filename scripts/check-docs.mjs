#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DOCS = join(ROOT, "docs");
const ITEMS = join(DOCS, "items");
const errors = [];

function fail(message) {
  errors.push(message);
}

function entries(path) {
  return readdirSync(path, { withFileTypes: true }).sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
}

function markdownFiles(path) {
  const result = [];
  for (const entry of entries(path)) {
    const target = join(path, entry.name);
    if (entry.isDirectory()) result.push(...markdownFiles(target));
    if (entry.isFile() && entry.name.endsWith(".md")) result.push(target);
  }
  return result;
}

const expectedDocsEntries = [
  "README.md",
  "items",
  "ox-check",
  "ox-function-check",
  "product",
  "wyj-verify",
];
const actualDocsEntries = entries(DOCS).map((entry) => entry.name);
if (JSON.stringify(actualDocsEntries) !== JSON.stringify(expectedDocsEntries)) {
  fail(`docs/ 只能包含 ${expectedDocsEntries.join(", ")}；当前为 ${actualDocsEntries.join(", ")}`);
}

const itemDirectories = entries(ITEMS).filter((entry) => entry.isDirectory());
const expectedItemIds = Array.from({ length: 36 }, (_, index) => `ITEM-${String(index + 1).padStart(2, "0")}`);
const actualItemIds = itemDirectories.map((entry) => entry.name.slice(0, 7));
if (JSON.stringify(actualItemIds) !== JSON.stringify(expectedItemIds)) {
  fail(`Item 目录必须连续覆盖 ITEM-01..ITEM-36；当前为 ${actualItemIds.join(", ")}`);
}

const requiredWorkOrderSections = [
  "## 1. 功能与目标",
  "## 2. 必要背景与系统边界",
  "## 3. 架构位置与调用链",
  "## 4. 技术逻辑",
  "## 5. Contract",
  "## 6. 行为与边界",
  "## 7. 验收",
  "## 8. 失败与恢复",
  "## 9. 开工顺序",
];

export const WORK_ORDER_ID_PATTERN = /^WO-ITEM-\d{2}-\d{3}(?:-[A-Z0-9]+)*$/;

const EXECUTABLE_WORK_ORDER_STATES = new Set(["ready", "implementing", "verifying"]);

function firstStatusFieldLine(workOrder, label) {
  return workOrder
    .split(/\r?\n/)
    .find((line) => new RegExp(`^\\s*\\|\\s*${label}(?:\\s*\\||\\s+)`).test(line));
}

function parseStatusField(workOrder, label) {
  const line = firstStatusFieldLine(workOrder, label);
  return line === undefined
    ? undefined
    : new RegExp("^\\| " + label + " \\| `([^`\\n]+)` \\|$").exec(line)?.[1];
}

export function inspectWorkOrderDocument(id, workOrder) {
  const issues = [];
  if (!WORK_ORDER_ID_PATTERN.test(id)) issues.push("文件名不合法");

  const designValue = parseStatusField(workOrder, "设计状态");
  const executionValue = parseStatusField(workOrder, "执行状态");
  const design = designValue === "ready" || designValue === "incomplete" ? designValue : undefined;
  const execution = ["ready", "blocked", "implementing", "verifying", "done"].includes(executionValue ?? "")
    ? executionValue
    : undefined;

  if (!design) issues.push("缺少合法设计状态");
  if (!execution) issues.push("缺少合法执行状态");
  if (design === "incomplete" && execution && execution !== "blocked") {
    issues.push("设计 incomplete 时执行状态必须 blocked");
  }
  if (execution && EXECUTABLE_WORK_ORDER_STATES.has(execution) && design !== "ready") {
    issues.push(`执行状态 ${execution} 时设计状态必须 ready`);
  }

  const executable = design === "ready" && execution !== undefined && EXECUTABLE_WORK_ORDER_STATES.has(execution);
  if (executable) {
    for (const section of requiredWorkOrderSections) {
      if (!workOrder.includes(section)) issues.push(`缺少章节：${section}`);
    }
    if (/待设计：|缺少逐任务/.test(workOrder)) issues.push("可执行但仍含设计占位");
    const contractSection = /## 5\. Contract\n([\s\S]*?)\n## 6\./.exec(workOrder)?.[1] ?? "";
    const contractIds = [...contractSection.matchAll(/^### (CTR-ITEM-\d{2}-\d{3})$/gm)];
    if (contractIds.length === 0) issues.push("可执行但没有精确 Contract");
    for (const match of contractIds) {
      const start = match.index ?? 0;
      const next = contractSection.indexOf("\n### CTR-", start + 1);
      const block = contractSection.slice(start, next === -1 ? undefined : next);
      for (const field of ["**Surface：**", "**输入 / 输出：**", "**稳定错误：**", "**Mock / 消费方：**", "**版本：**"]) {
        if (!block.includes(field)) issues.push(`的 ${match[1]} 缺少 ${field}`);
      }
    }
  }

  return Object.freeze({
    design,
    execution,
    executable,
    current: execution !== "done",
    issues: Object.freeze(issues),
  });
}

let workOrderCount = 0;
let readyCount = 0;
let incompleteCount = 0;
const currentWorkOrderPaths = [];

for (const itemEntry of itemDirectories) {
  const itemRoot = join(ITEMS, itemEntry.name);
  for (const required of ["README.md", "plan.md", "contract.md", "behavior.md", "work-orders"]) {
    if (!existsSync(join(itemRoot, required))) fail(`${itemEntry.name} 缺少 ${required}`);
  }

  const allowedDirectories = new Set(["work-orders"]);
  if (itemEntry.name.startsWith("ITEM-30-")) allowedDirectories.add("migration");
  for (const entry of entries(itemRoot)) {
    if (entry.isDirectory() && !allowedDirectories.has(entry.name)) {
      fail(`${itemEntry.name} 含未归拢目录 ${entry.name}`);
    }
  }

  const readmePath = join(itemRoot, "README.md");
  const readme = readFileSync(readmePath, "utf8");
  const workOrderRoot = join(itemRoot, "work-orders");
  const workOrders = entries(workOrderRoot).filter((entry) => entry.isFile() && entry.name.endsWith(".md"));
  if (workOrders.length === 0) fail(`${itemEntry.name} 没有 Work Order`);

  for (const workOrderEntry of workOrders) {
    workOrderCount += 1;
    const workOrderPath = join(workOrderRoot, workOrderEntry.name);
    const workOrder = readFileSync(workOrderPath, "utf8");
    const id = basename(workOrderEntry.name, ".md");
    const inspection = inspectWorkOrderDocument(id, workOrder);
    for (const issue of inspection.issues) fail(`${relative(ROOT, workOrderPath)} ${issue}`);
    if (!readme.includes(`./work-orders/${workOrderEntry.name}`)) {
      fail(`${itemEntry.name}/README.md 未链接 ${workOrderEntry.name}`);
    }
    if (inspection.design === "ready") {
      readyCount += 1;
    } else if (inspection.design === "incomplete") {
      incompleteCount += 1;
    }
    if (inspection.current) currentWorkOrderPaths.push(workOrderPath);
  }
}

const forbidden = [
  "artifacts/",
  "/tasks/",
  "work-order.json",
  "context.json",
  "dispatch.json",
  "docs/development/",
  "docs/work-orders/",
  "scripts/governance/",
  "governance/ssot.md",
  "independent-review-runtime",
  "completion-manifest.json",
  "revision-scoped receipt",
  "self_tested",
  "design-authority",
];

const allMarkdownDocs = markdownFiles(DOCS);
const currentFactDocs = [
  join(ROOT, "AGENTS.md"),
  join(ROOT, "README.md"),
  join(DOCS, "README.md"),
  ...markdownFiles(join(DOCS, "product")),
  join(ITEMS, "README.md"),
  ...itemDirectories.flatMap((itemEntry) => {
    const itemRoot = join(ITEMS, itemEntry.name);
    return ["README.md", "plan.md", "contract.md", "behavior.md"]
      .map((name) => join(itemRoot, name))
      .filter((path) => existsSync(path));
  }),
  join(ITEMS, "ITEM-01-repository-governance", "roadmap.md"),
  ...currentWorkOrderPaths,
];
for (const path of new Set(currentFactDocs)) {
  const content = readFileSync(path, "utf8");
  for (const token of forbidden) {
    if (content.includes(token)) fail(`${relative(ROOT, path)} 仍引用已删除流程：${token}`);
  }
}

const linkDocs = new Set([
  ...currentFactDocs,
  ...allMarkdownDocs.filter((path) => basename(path) === "README.md"),
]);
for (const path of linkDocs) {
  const content = readFileSync(path, "utf8");
  for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
    const rawRef = match[1].replace(/^</, "").replace(/>$/, "");
    const ref = rawRef.split("#", 1)[0];
    if (!ref || /^(?:https?:\/\/|mailto:)/.test(ref) || ref.includes("*")) continue;
    if (!existsSync(resolve(dirname(path), ref))) fail(`${relative(ROOT, path)} 含无效链接 ${rawRef}`);
  }
}

const retiredGovernanceTokens = [
  "TraceabilityManifest",
  "PrologueTraceabilityManifest",
  "acceptedEvidenceSet",
  "accepted-evidence-set",
  "evidenceManifestDigest",
  "reviewDecisionDigest",
  "independentFromExecutor",
  "requireAcceptedEvidenceForEveryId",
  "EVIDENCE_SET_DIGEST_MISMATCH",
  "TRACEABILITY_MANIFEST_INVALID",
];
const currentGovernanceDocs = [
  "docs/product/requirements.md",
  "docs/product/architecture.md",
  "docs/items/ITEM-01-repository-governance/README.md",
  "docs/items/ITEM-01-repository-governance/plan.md",
  "docs/items/ITEM-01-repository-governance/contract.md",
  "docs/items/ITEM-01-repository-governance/behavior.md",
  "docs/items/ITEM-01-repository-governance/roadmap.md",
  "docs/items/ITEM-01-repository-governance/core-release-profile.yaml",
  "docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-014.md",
  "docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-016.md",
  "docs/items/ITEM-24-observability-quality/README.md",
  "docs/items/ITEM-24-observability-quality/plan.md",
  "docs/items/ITEM-24-observability-quality/contract.md",
  "docs/items/ITEM-24-observability-quality/behavior.md",
  "docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-001-A.md",
  "docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-011.md",
  "docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-012.md",
];
for (const ref of currentGovernanceDocs) {
  const path = join(ROOT, ref);
  if (!existsSync(path)) {
    fail(`缺少 current governance 文档 ${ref}`);
    continue;
  }
  const content = readFileSync(path, "utf8");
  for (const token of retiredGovernanceTokens) {
    if (content.includes(token)) fail(`${ref} 仍绑定已退休治理结构：${token}`);
  }
}

const coreReleaseProfile = readFileSync(
  join(ITEMS, "ITEM-01-repository-governance", "core-release-profile.yaml"),
  "utf8",
);
if (!/^  requireDirectChecksForEveryId: true$/m.test(coreReleaseProfile)) {
  fail("core-release-profile.yaml 必须直接检查每个 Core requirement");
}
const expectedDirectCheckFields = [
  "ownerItem",
  "contractIds",
  "behaviorIds",
  "workOrderId",
  "implementationPaths",
  "validationResults",
  "gitRevision",
];
const directCheckFieldBlock = /^  directCheckFields:\n((?:    - [^\n]+\n)+)/m.exec(coreReleaseProfile)?.[1];
const actualDirectCheckFields = directCheckFieldBlock
  ? [...directCheckFieldBlock.matchAll(/^    - (.+)$/gm)].map((match) => match[1])
  : [];
if (JSON.stringify(actualDirectCheckFields) !== JSON.stringify(expectedDirectCheckFields)) {
  fail(
    `core-release-profile.yaml directCheckFields 必须恰好为 ${expectedDirectCheckFields.join(", ")}；当前为 ${actualDirectCheckFields.join(", ")}`,
  );
}
if (!/^  requireInstalledModuleP0Checks: true$/m.test(coreReleaseProfile)) {
  fail("core-release-profile.yaml 必须直接检查已启用模块的完整 P0 代码与测试");
}

for (const required of [
  "docs/product/requirements.md",
  "docs/product/architecture.md",
  "docs/items/README.md",
  "docs/items/ITEM-01-repository-governance/roadmap.md",
]) {
  const path = join(ROOT, required);
  if (!existsSync(path) || !statSync(path).isFile()) fail(`缺少入口 ${required}`);
}

const roadmap = readFileSync(join(ITEMS, "ITEM-01-repository-governance", "roadmap.md"), "utf8");
const roadmapItemIds = [...roadmap.matchAll(/^\| (ITEM-\d{2}) /gm)].map((match) => match[1]);
if (JSON.stringify(roadmapItemIds) !== JSON.stringify(expectedItemIds)) {
  fail(`roadmap Item Registry 必须恰好包含 ITEM-01..ITEM-36；当前为 ${roadmapItemIds.join(", ")}`);
}

const requirements = readFileSync(join(DOCS, "product", "requirements.md"), "utf8");
const functionalSection = /^## 5\.[^\n]*\n([\s\S]*?)(?=^## 6\.)/m.exec(requirements)?.[1];
if (!functionalSection) {
  fail("requirements.md 缺少可解析的 §5 功能需求区间");
} else {
  const seenRequirementIds = new Set();
  const priorityCounts = { P0: 0, P1: 0, P2: 0 };
  for (const line of functionalSection.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.replaceAll("**", "").replaceAll("`", "").trim());
    const requirementId = cells[0];
    if (!/^[A-Z]+-[A-Za-z0-9]+$/.test(requirementId ?? "")) continue;
    if (seenRequirementIds.has(requirementId)) {
      fail(`requirements.md §5 含重复需求 ID ${requirementId}`);
      continue;
    }
    seenRequirementIds.add(requirementId);
    const priority = cells
      .map((cell) => /^P([012])(?:$|[\s（(])/.exec(cell)?.[1])
      .find((value) => value !== undefined);
    if (priority === undefined) {
      fail(`requirements.md §5 的 ${requirementId} 缺少 P0/P1/P2 优先级`);
      continue;
    }
    priorityCounts[`P${priority}`] += 1;
  }

  const expectedRequirementCounts = { total: 303, P0: 208, P1: 84, P2: 11 };
  const actualRequirementCounts = {
    total: seenRequirementIds.size,
    ...priorityCounts,
  };
  if (JSON.stringify(actualRequirementCounts) !== JSON.stringify(expectedRequirementCounts)) {
    fail(
      `requirements.md §5 必须恰好为 303 IDs（P0 208 / P1 84 / P2 11）；当前为 ` +
      `${actualRequirementCounts.total} IDs（P0 ${actualRequirementCounts.P0} / P1 ${actualRequirementCounts.P1} / P2 ${actualRequirementCounts.P2}）`,
    );
  }
}

const item23To32Mappings = [
  ["WO-ITEM-23-008", "WO-ITEM-32-001"],
  ["WO-ITEM-23-009", "WO-ITEM-32-002"],
  ["WO-ITEM-23-010", "WO-ITEM-32-003"],
  ["WO-ITEM-23-011", "WO-ITEM-32-004"],
  ["WO-ITEM-23-012", "WO-ITEM-32-005"],
  ["WO-ITEM-23-013", "WO-ITEM-32-006"],
  ["WO-ITEM-23-014", "WO-ITEM-32-007"],
  ["WO-ITEM-23-015-B", "WO-ITEM-32-008"],
  ["WO-ITEM-23-016-B", "WO-ITEM-32-009"],
  ["WO-ITEM-23-017-B", "WO-ITEM-32-010"],
];
const item23Root = join(ITEMS, itemDirectories.find((entry) => entry.name.startsWith("ITEM-23-"))?.name ?? "ITEM-23-missing");
const item32Root = join(ITEMS, itemDirectories.find((entry) => entry.name.startsWith("ITEM-32-"))?.name ?? "ITEM-32-missing");
for (const [sourceWorkOrderId, targetWorkOrderId] of item23To32Mappings) {
  if (!roadmap.includes(`| \`${sourceWorkOrderId}\` | \`${targetWorkOrderId}\` |`)) {
    fail(`roadmap 缺少迁移映射 ${sourceWorkOrderId} → ${targetWorkOrderId}`);
  }
  if (existsSync(join(item23Root, "work-orders", `${sourceWorkOrderId}.md`))) {
    fail(`${sourceWorkOrderId} 已迁移至 ITEM-32，不得保留第二 owner`);
  }
  const targetPath = join(item32Root, "work-orders", `${targetWorkOrderId}.md`);
  if (!existsSync(targetPath)) {
    fail(`迁移目标不存在：${targetWorkOrderId}`);
    continue;
  }
  const targetWorkOrder = readFileSync(targetPath, "utf8");
  if (!targetWorkOrder.includes("| 设计状态 | `incomplete` |") || !targetWorkOrder.includes("| 执行状态 | `blocked` |")) {
    fail(`${targetWorkOrderId} 必须保留 draft/design → incomplete/blocked 状态`);
  }
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (errors.length > 0) {
    process.stderr.write(`${errors.map((error) => `DOCS_INVALID: ${error}`).join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`DOCS_VALID items=${itemDirectories.length} workOrders=${workOrderCount} ready=${readyCount} incomplete=${incompleteCount}\n`);
  }
}
