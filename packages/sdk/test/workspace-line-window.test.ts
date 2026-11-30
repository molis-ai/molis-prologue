import { describe, expect, it } from "vitest";
import { sliceLines, type PrologueError } from "../src/index.js";
import { MAX_READ_LINES } from "../src/workspace/api/index.js";

const HELD = {
  path: "log.txt",
  text: Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n") + "\n",
  digest: "sha-of-the-whole-file",
};

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (caught) {
    return caught as PrologueError;
  }
  throw new Error("这一步本该失败");
}

/**
 * 读大文本时只取一段行窗。**不是一次吐整份**——整份会把上下文占满，
 * 而模型往往只要中间几十行。
 */
describe("按行分页读", () => {
  it("从头取", () => {
    const got = sliceLines(HELD, { from: "head", take: 3 });
    expect(got.text).toBe("line 1\nline 2\nline 3");
    expect(got.window).toEqual({ firstLine: 1, lastLine: 3 });
    expect(got.totalLines).toBe(10);
  });

  it("从头跳几行再取", () => {
    const got = sliceLines(HELD, { from: "head", skip: 4, take: 2 });
    expect(got.text).toBe("line 5\nline 6");
    expect(got.window).toEqual({ firstLine: 5, lastLine: 6 });
  });

  it("从尾取——看日志和看报错都是从尾看", () => {
    const got = sliceLines(HELD, { from: "tail", take: 3 });
    expect(got.text).toBe("line 8\nline 9\nline 10");
    expect(got.window).toEqual({ firstLine: 8, lastLine: 10 });
  });

  it("从尾跳几行再取——跳的是**末尾那几行**", () => {
    const got = sliceLines(HELD, { from: "tail", skip: 2, take: 3 });
    expect(got.text).toBe("line 6\nline 7\nline 8");
    expect(got.window).toEqual({ firstLine: 6, lastLine: 8 });
  });

  it("窗口没盖住整份就明说截过了", () => {
    expect(sliceLines(HELD, { from: "head", take: 3 }).truncated).toBe(true);
    // 盖住了就不是截断——说成截过会让模型以为后面还有。
    expect(sliceLines(HELD, { from: "head", take: 10 }).truncated).toBe(false);
    expect(sliceLines(HELD, { from: "tail", take: 99 }).truncated).toBe(false);
  });

  it("`digest` 仍是**整份**的身份，不是这一段的", () => {
    const head = sliceLines(HELD, { from: "head", take: 2 });
    const tail = sliceLines(HELD, { from: "tail", take: 2 });
    // 换成这一段的摘要，「同一个文件」在不同窗口下会看着像不同文件。
    expect(head.digest).toBe(HELD.digest);
    expect(tail.digest).toBe(HELD.digest);
  });

  it("末尾那个空串不算一行", () => {
    // 文本文件通常以换行结尾；算成一行的话行数会一直比人数的多一。
    expect(sliceLines(HELD, { from: "head", take: 1 }).totalLines).toBe(10);
    expect(sliceLines({ ...HELD, text: "only\n" }, { from: "head", take: 1 }).totalLines).toBe(1);
    expect(sliceLines({ ...HELD, text: "a\nb" }, { from: "head", take: 9 }).totalLines).toBe(2);
  });

  it("越界不炸，取到有多少算多少", () => {
    const got = sliceLines(HELD, { from: "head", skip: 8, take: 5 });
    expect(got.text).toBe("line 9\nline 10");
    expect(got.window).toEqual({ firstLine: 9, lastLine: 10 });
    expect(sliceLines(HELD, { from: "head", skip: 99, take: 3 }).text).toBe("");
  });

  it("W-03：超上界按上界取、标 truncated，不拒", () => {
    const big = {
      ...HELD,
      text: Array.from({ length: MAX_READ_LINES + 500 }, (_, i) => `line ${i + 1}`).join("\n") + "\n",
    };
    const head = sliceLines(big, { from: "head", take: MAX_READ_LINES + 300 });
    expect(head.window).toEqual({ firstLine: 1, lastLine: MAX_READ_LINES });
    expect(head.totalLines).toBe(MAX_READ_LINES + 500);
    expect(head.truncated).toBe(true);
    const tail = sliceLines(big, { from: "tail", take: MAX_READ_LINES + 300 });
    expect(tail.window).toEqual({ firstLine: 501, lastLine: MAX_READ_LINES + 500 });
    // 窗口要得比整份还多、整份又没过上界：照样整份、不算截过。
    expect(sliceLines(HELD, { from: "head", take: MAX_READ_LINES + 1 }).truncated).toBe(false);
  });

  it("`take` 必须是正整数，`skip` 不能是负的", () => {
    for (const bad of [0, -1, 1.5]) {
      expect(failure(() => sliceLines(HELD, { from: "head", take: bad })).code).toBe(
        "RUNTIME_OPTIONS_INVALID",
      );
    }
    expect(failure(() => sliceLines(HELD, { from: "head", skip: -1, take: 1 })).code).toBe(
      "RUNTIME_OPTIONS_INVALID",
    );
  });
});
