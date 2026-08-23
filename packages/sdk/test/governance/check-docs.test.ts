import { describe, expect, it } from "vitest";

import {
  inspectWorkOrderDocument,
  WORK_ORDER_ID_PATTERN,
} from "../../../../scripts/check-docs.mjs";

const statuses = (design: "ready" | "incomplete", execution: string) => `
| 设计状态 | \`${design}\` |
| 执行状态 | \`${execution}\` |
`;

const executableDocument = (execution = "ready") => `
${statuses("ready", execution)}
## 1. 功能与目标
## 2. 必要背景与系统边界
## 3. 架构位置与调用链
## 4. 技术逻辑
## 5. Contract
### CTR-ITEM-01-999
**Surface：** docs gate
**输入 / 输出：** Markdown → verdict
**稳定错误：** DOCS_INVALID
**Mock / 消费方：** focused test / CI
**版本：** 1
## 6. 行为与边界
## 7. 验收
## 8. 失败与恢复
## 9. 开工顺序
`;

describe("check-docs Work Order lifecycle", () => {
  it("accepts established uppercase/alphanumeric suffix segments", () => {
    for (const id of [
      "WO-ITEM-01-017",
      "WO-ITEM-04-004-AA",
      "WO-ITEM-05-007-E2",
      "WO-ITEM-10-003-A-C",
      "WO-ITEM-18-001-DELETE-B",
    ]) {
      expect(WORK_ORDER_ID_PATTERN.test(id)).toBe(true);
    }
    expect(WORK_ORDER_ID_PATTERN.test("WO-ITEM-01-017-lowercase")).toBe(false);
    expect(WORK_ORDER_ID_PATTERN.test("WO-ITEM-01-017-")).toBe(false);
  });

  it("requires the modern template and exact Contract only while executable", () => {
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("ready", "ready")).issues).toEqual(
      expect.arrayContaining([
        "缺少章节：## 1. 功能与目标",
        "可执行但没有精确 Contract",
      ]),
    );
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", executableDocument()).issues).toEqual([]);

    for (const execution of ["implementing", "verifying"]) {
      expect(inspectWorkOrderDocument("WO-ITEM-01-017", executableDocument(execution)).issues).toEqual([]);
    }
  });

  it("does not retroactively impose the modern template on draft, blocked, or historical records", () => {
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("incomplete", "blocked")).issues).toEqual([]);
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("ready", "blocked")).issues).toEqual([]);
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("ready", "done")).issues).toEqual([]);
  });

  it("still rejects invalid lifecycle combinations and a malformed primary status", () => {
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("incomplete", "ready")).issues).toEqual(
      expect.arrayContaining([
        "设计 incomplete 时执行状态必须 blocked",
        "执行状态 ready 时设计状态必须 ready",
      ]),
    );
    const malformedPrimary = `| 设计状态 | \`draft\` |\n${statuses("ready", "blocked")}`;
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", malformedPrimary).issues).toContain("缺少合法设计状态");

    const malformedFirstDesign = `| 设计状态 | ready |\n${statuses("ready", "blocked")}`;
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", malformedFirstDesign).issues).toContain(
      "缺少合法设计状态",
    );

    const malformedFirstExecution = `| 执行状态 | \`blocked\` | unexpected\n${statuses("ready", "blocked")}`;
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", malformedFirstExecution).issues).toContain(
      "缺少合法执行状态",
    );
  });

  it("keeps every non-done Work Order in the current-doc scan set", () => {
    for (const [design, execution] of [
      ["ready", "ready"],
      ["ready", "blocked"],
      ["ready", "implementing"],
      ["ready", "verifying"],
      ["incomplete", "blocked"],
    ] as const) {
      expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses(design, execution)).current).toBe(true);
    }
    expect(inspectWorkOrderDocument("WO-ITEM-01-017", statuses("ready", "done")).current).toBe(false);
  });
});
