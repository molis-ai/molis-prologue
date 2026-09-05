import { describe, expect, it } from "vitest";
import { createEvidenceLedger } from "../src/index.js";

const PATCH = { path: "a.ts", byteLength: 42, checkpointId: "cp-1", digest: "a".repeat(64) };
const PASSED = { exitCode: 0, stdout: "ok", stderr: "", truncated: false, timedOut: false };
const FAILED = { exitCode: 1, stdout: "", stderr: "boom", truncated: false, timedOut: false };
const TIMED_OUT = { exitCode: undefined, stdout: "", stderr: "", truncated: false, timedOut: true };

describe("完成证据：只引用真实回执", () => {
  it("有写入和命令回执时，清单列得出来且已解决", () => {
    const ledger = createEvidenceLedger();
    ledger.noteChange(PATCH);
    ledger.noteCheck({ executable: "pytest", argv: ["-q"], receipt: PASSED });

    const evidence = ledger.settle(["changed-files", "ran-checks"]);
    // 投影掉了摘要：**完成证据要的是「有没有这一笔回执」**，
    // 不是内容完整性。用 digest 去证明流程正确是 AGENTS.md §6.7 明禁的。
    expect(evidence.changes).toEqual([
      { path: PATCH.path, byteLength: PATCH.byteLength, checkpointId: PATCH.checkpointId },
    ]);
    expect(evidence.checks[0]?.executable).toBe("pytest");
    expect(evidence.gaps).toEqual([]);
    expect(evidence.resolved).toBe(true);
  });

  it("声称测过但没有命令回执 → 未解决", () => {
    const ledger = createEvidenceLedger();
    ledger.noteChange(PATCH);
    const evidence = ledger.settle(["changed-files", "ran-checks"]);

    expect(evidence.resolved).toBe(false);
    expect(evidence.gaps).toHaveLength(1);
    expect(evidence.gaps[0]?.claim).toBe("ran-checks");
    expect(evidence.gaps[0]?.why).toContain("no command receipt");
  });

  it("声称改了文件但没有写入回执 → 未解决", () => {
    const evidence = createEvidenceLedger().settle(["changed-files"]);
    expect(evidence.resolved).toBe(false);
    expect(evidence.gaps[0]?.claim).toBe("changed-files");
  });

  it("命令失败也是真实回执——失败不等于缺证据", () => {
    const ledger = createEvidenceLedger();
    ledger.noteCheck({ executable: "pytest", argv: [], receipt: FAILED });
    const evidence = ledger.settle(["ran-checks"]);
    // 退出码非零是执行事实，证据本身是齐的。产品结论不由这里下。
    expect(evidence.resolved).toBe(true);
    expect(evidence.checks[0]?.exitCode).toBe(1);
  });

  it("全都超时 → 没有可核对的结果，仍算未解决", () => {
    const ledger = createEvidenceLedger();
    ledger.noteCheck({ executable: "pytest", argv: [], receipt: TIMED_OUT });
    const evidence = ledger.settle(["ran-checks"]);
    expect(evidence.resolved).toBe(false);
    expect(evidence.gaps[0]?.why).toContain("timed out");
  });

  it("有一次跑完了就够——不要求全部通过", () => {
    const ledger = createEvidenceLedger();
    ledger.noteCheck({ executable: "a", argv: [], receipt: TIMED_OUT });
    ledger.noteCheck({ executable: "b", argv: [], receipt: FAILED });
    expect(ledger.settle(["ran-checks"]).resolved).toBe(true);
  });

  it("什么都没声称就没有缺项", () => {
    expect(createEvidenceLedger().settle([]).resolved).toBe(true);
  });

  it("证据是投影：清单冻住，改不动", () => {
    const ledger = createEvidenceLedger();
    ledger.noteChange(PATCH);
    const evidence = ledger.settle([]);
    expect(Object.isFrozen(evidence)).toBe(true);
    expect(Object.isFrozen(evidence.changes)).toBe(true);
    // 事后往清单里塞一条也不行——它不能自己发明回执。
    expect(() => (evidence.changes as ChangeEvidence[]).push(PATCH)).toThrow();
  });
});

type ChangeEvidence = { path: string; byteLength: number; checkpointId: string };
