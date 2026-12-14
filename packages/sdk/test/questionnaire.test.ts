import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type PendingQuestion, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const QUESTIONS: readonly PendingQuestion[] = [
  {
    index: 1,
    prompt: "Which package should this land in?",
    options: [
      { index: 1, label: "model" },
      { index: 2, label: "tool" },
    ],
  },
  {
    index: 2,
    prompt: "Which checks should run?",
    options: [
      { index: 1, label: "types" },
      { index: 2, label: "tests" },
      { index: 3, label: "lint" },
    ],
    multiple: true,
    allowOther: true,
  },
];

async function ledger(questionnaire?: { maxQuestions?: number; maxOtherChars?: number }) {
  const runtime = await openForInspection({ app: APP, host: createMemoryHost(),
    ...(questionnaire && { config: { tool: { questionnaire } } }) });
  return { runtime, pendings: effectOwner(runtime).pendings, now: await runtime.readClock() };
}

async function failure(run: () => unknown): Promise<PrologueError> {
  try {
    await run();
  } catch (caught) {
    return caught as PrologueError;
  }
  throw new Error("这一步本该失败");
}

/**
 * 一组题**仍是同一个等待实体的一种形态**——不新建一套审批。
 * 模型要问一组问题，和它要一次批准，走的是同一条停下来等人的路。
 */
describe("结构化多选题", () => {
  it("一次问一组题，单选和多选各按自己的规矩", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "Need a few decisions.", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    expect(opened.kind).toBe("questionnaire");
    expect(opened.questions).toHaveLength(2);

    const outcome = await pendings.answer(
      opened.ref,
      {
        kind: "questionnaire",
        answers: [
          { question: 1, indexes: [2] },
          { question: 2, indexes: [1, 3], other: "also run the live suite" },
        ],
      },
      now,
    );
    // 值从**冻住的**选项里取，不是调用方送来的字符串。
    expect(outcome.picked?.[0]).toEqual({ question: 1, labels: ["tool"], other: undefined });
    expect(outcome.picked?.[1]?.labels).toEqual(["types", "lint"]);
    expect(outcome.picked?.[1]?.other).toBe("also run the live suite");
    // 问几句话不是一次授权。
    expect(outcome.authorized).toBe(false);
  });

  it("界面上从没出现过的选项选不中", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 1, indexes: [99] },
            { question: 2, indexes: [1] },
          ],
        },
        now,
      ),
    );
    expect(error.code).toBe("PENDING_KIND_MISMATCH");
    expect(error.message).toContain("frozen options");
    // 种类对不上、编号越界，**等待零变化**。
    expect(pendings.get(opened.ref)?.state).toBe("open");
  });

  it("单选题给两个答案要失败——挑一个就是替人做决定", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 1, indexes: [1, 2] },
            { question: 2, indexes: [1] },
          ],
        },
        now,
      ),
    );
    expect(error.message).toContain("single-select");
  });

  it("漏答一题不算填完了", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    // 漏答不能当成「这题没意见」——半填的表被读成填完了才是坏的。
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        { kind: "questionnaire", answers: [{ question: 1, indexes: [1] }] },
        now,
      ),
    );
    expect(error.message).toContain("covered 1");
    expect(pendings.get(opened.ref)?.state).toBe("open");
  });

  it("同一题答两次要失败", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 1, indexes: [1] },
            { question: 1, indexes: [2] },
          ],
        },
        now,
      ),
    );
    expect(error.message).toContain("answered twice");
  });

  it("E-01 「其他」默认开：没写 allowOther 的选择题接开放输入，冻住的题明写着 true", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    expect(opened.questions.map((one) => one.allowOther)).toEqual([true, true]);
    const settled = await pendings.answer(
      opened.ref,
      {
        kind: "questionnaire",
        answers: [
          { question: 1, indexes: [], other: "something else" },
          { question: 2, indexes: [1] },
        ],
      },
      now,
    );
    expect(settled.picked?.[0]).toEqual({ question: 1, labels: [], other: "something else" });
  });

  it("显式关了「其他」的题不接开放输入", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: [{ ...QUESTIONS[0]!, allowOther: false }, QUESTIONS[1]!], ttlMs: 60_000 },
      now,
    );
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 1, indexes: [1], other: "something else" },
            { question: 2, indexes: [1] },
          ],
        },
        now,
      ),
    );
    // **关了就是关了**，不因为人填了就接受。
    expect(error.message).toContain('does not accept an "other"');
  });

  it("App 指定的其他答案长度生效", async () => {
    const { pendings, now } = await ledger({ maxOtherChars: 500 });
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    const error = await failure(() =>
      pendings.answer(
        opened.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 1, indexes: [1] },
            { question: 2, indexes: [1], other: "x".repeat(501) },
          ],
        },
        now,
      ),
    );
    expect(error.message).toContain("may not exceed");
  });

  it("keeps an App's complete large questionnaire and answers by default", async () => {
    const { runtime, pendings, now } = await ledger();
    try {
      const options = Array.from({ length: 25 }, (_, index) => ({ index, label: "opt" + index, description: "o".repeat(310) }));
      const questions: PendingQuestion[] = Array.from({ length: 24 }, (_, index) => ({
        index, id: "id".repeat(40) + index, prompt: "p", help: "h".repeat(510), options, allowOther: true, multiple: true,
      }));
      const all = await pendings.open({ kind: "questionnaire", why: "all", questions, ttlMs: 60000 }, now);
      const answers = questions.map(({ index }) => ({ question: index, indexes: [24], other: "z".repeat(510) }));
      const result = await runtime.effects.answer(all.ref, { kind: "questionnaire", answers });
      expect(result.picked).toHaveLength(24);
      expect(result.picked?.at(-1)).toMatchObject({ other: answers.at(-1)?.other, question: 23 });
      expect(all.questions.at(-1)?.options.at(-1)).toEqual(options.at(-1));
    } finally { await runtime.shutdown(); }
  });

  it("App 选定题数后，多一题就拒绝", async () => {
    const { pendings, now } = await ledger({ maxQuestions: 10 });
    const many: PendingQuestion[] = Array.from(
      { length: 11 },
      (_, i) => ({ index: i + 1, prompt: "p", options: [{ index: 1, label: "a" }] }),
    );
    const error = await failure(() =>
      pendings.open({ kind: "questionnaire", why: "w", questions: many, ttlMs: 60_000 }, now),
    );
    expect(error.message).toContain("at most");
  });

  it("题号撞了要失败——说不清「第 2 题」指哪一道", async () => {
    const { pendings, now } = await ledger();
    const error = await failure(() =>
      pendings.open(
        {
          kind: "questionnaire",
          why: "w",
          questions: [
            { index: 1, prompt: "a", options: [{ index: 1, label: "x" }] },
            { index: 1, prompt: "b", options: [{ index: 1, label: "y" }] },
          ],
          ttlMs: 60_000,
        },
        now,
      ),
    );
    expect(error.message).toContain("appears twice");
  });

  it("别的种类不带题目，带了就是种类用错了", async () => {
    const { pendings, now } = await ledger();
    const error = await failure(() =>
      pendings.open({ kind: "text", why: "w", questions: QUESTIONS, ttlMs: 60_000 }, now),
    );
    expect(error.message).toContain("does not carry questions");
  });

  it("答完之后不能再答", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open(
      { kind: "questionnaire", why: "w", questions: QUESTIONS, ttlMs: 60_000 },
      now,
    );
    const reply = {
      kind: "questionnaire" as const,
      answers: [
        { question: 1, indexes: [1] },
        { question: 2, indexes: [1] },
      ],
    };
    await pendings.answer(opened.ref, reply, now);
    expect((await failure(() => pendings.answer(opened.ref, reply, now))).code).toBe("PENDING_ALREADY_SETTLED");
  });
});
