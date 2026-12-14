import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  validateQuestionnaireAnswer,
  type ModelEvent,
  type PendingQuestion,
  type PrologueError,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ALL_TYPES = ["choice", "text", "number", "date", "datetime", "reference"] as const;

/** 一份把六种题型都用上的问卷：约一个复盘会。 */
const MEETING: readonly PendingQuestion[] = [
  {
    index: 0,
    id: "format",
    prompt: "开会的方式？",
    options: [
      { index: 0, label: "线上", description: "省路程，适合三人以下", recommended: true },
      { index: 1, label: "线下" },
    ],
    default: [0],
  },
  { index: 1, id: "agenda", type: "text", prompt: "要讨论什么？", options: [], multiline: true, maxLength: 200 },
  { index: 2, id: "minutes", type: "number", prompt: "开多久？", options: [], integer: true, min: 15, max: 120, default: 30, unit: "分钟" },
  { index: 3, id: "day", type: "date", prompt: "哪一天？", options: [], min: "2026-10-12", max: "2026-10-16" },
  { index: 4, id: "starts", type: "datetime", prompt: "几点开始？", options: [], required: false },
  { index: 5, id: "goals", type: "reference", prompt: "关联哪些 Goal？", options: [], refKinds: ["goal"], multiple: true, maxCount: 2 },
];

const GOOD = [
  { question: 0, indexes: [0] },
  { question: 1, value: "  回顾上周发布  " },
  { question: 2, value: 45 },
  { question: 3, value: "2026-10-14" },
  { question: 4, value: null },
  { question: 5, value: [{ kind: "goal", id: "g-1", label: "十月发布" }] },
];

async function ledger(host = createMemoryHost(), questionnaire?: { maxQuestions?: number; maxUnitChars?: number }) {
  const runtime = await openForInspection({ app: APP, host, ...(questionnaire && { config: { tool: { questionnaire } } }) });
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

describe("带类型的题：一份问卷里问到完成一件事所需的信息", () => {
  it("uses the same long reference kind at declaration and submission with short id and label limits", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: {
      questionnaire: { maxRefKindChars: 7, maxReferenceChars: 4 },
    } } });
    try {
      const opened = await effectOwner(runtime).pendings.open({ kind: "questionnaire", why: "choose", questions: [
        { index: 0, type: "reference", prompt: "project", refKinds: ["project"], options: [] },
      ] }, await runtime.readClock());
      const submit = (kind: string, id: string) => runtime.effects.answer(opened.ref,
        { kind: "questionnaire", answers: [{ question: 0, value: [{ kind, id, label: "item" }] }] });
      await expect(submit("other", "p1")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      await expect(submit("project", "12345")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      expect((await submit("project", "p1")).picked?.[0]?.value).toEqual([{ kind: "project", id: "p1", label: "item" }]);
    } finally { await runtime.shutdown(); }
  });

  it("App 配置的文本上限按包含边界校验，超长后仍可在同一题重试", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { questionnaire: { maxTextChars: 4 } } } });
    try {
      const { pendings } = effectOwner(runtime);
      const now = await runtime.readClock();
      const opened = await pendings.open({ kind: "questionnaire", why: "说明", questions: [
        { index: 0, type: "text", prompt: "请用四个字回答", options: [] },
      ] }, now);
      const submit = (value: string) => runtime.effects.answer(opened.ref, { kind: "questionnaire", answers: [{ question: 0, value }] });
      await expect(submit("一二三四五")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      expect(pendings.get(opened.ref)?.state).toBe("open");
      expect((await submit("一二三四")).picked?.[0]?.value).toBe("一二三四");
    } finally {
      await runtime.shutdown();
    }
  });

  it("六种题型一次答完，值按题型取出，预填不进答案", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open({ kind: "questionnaire", why: "约复盘会", questions: MEETING, ttlMs: 60_000 }, now);
    expect(opened.questions[0]?.options[0]).toEqual({ index: 0, label: "线上", description: "省路程，适合三人以下", recommended: true });
    expect(opened.questions[2]?.default).toBe(30);

    const outcome = await pendings.answer(opened.ref, { kind: "questionnaire", answers: GOOD }, now);
    expect(outcome.authorized).toBe(false);
    expect(outcome.picked).toEqual([
      { question: 0, labels: ["线上"], other: undefined, id: "format" },
      { question: 1, labels: [], other: undefined, id: "agenda", type: "text", value: "  回顾上周发布  " },
      { question: 2, labels: [], other: undefined, id: "minutes", type: "number", value: 45 },
      { question: 3, labels: [], other: undefined, id: "day", type: "date", value: "2026-10-14" },
      { question: 4, labels: [], other: undefined, id: "starts", type: "datetime", value: null },
      { question: 5, labels: [], other: undefined, id: "goals", type: "reference", value: [{ kind: "goal", id: "g-1", label: "十月发布" }] },
    ]);
  });

  it("逐题报出全部问题，原因是闭集；answer 用同一把尺，交不上时零变化", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open({ kind: "questionnaire", why: "约复盘会", questions: MEETING, ttlMs: 60_000 }, now);
    const bad = [
      { question: 0, indexes: [0, 1] },
      { question: 1, value: "   " },
      { question: 2, value: 44.5 },
      { question: 3, value: "2026-10-20" },
      { question: 4, value: "2026-10-14 10:00" },
      { question: 5, value: [{ kind: "todo", id: "t-1", label: "x" }] },
    ];
    const problems = validateQuestionnaireAnswer(opened.questions, bad);
    expect(problems.map((one) => [one.question, one.id, one.reason])).toEqual([
      [0, "format", "single-select"],
      [1, "agenda", "required"],
      [2, "minutes", "not-an-integer"],
      [3, "day", "too-late"],
      [4, "starts", "bad-date"],
      [5, "goals", "kind-not-allowed"],
    ]);
    const error = await failure(() => pendings.answer(opened.ref, { kind: "questionnaire", answers: bad }, now));
    expect(error.code).toBe("PENDING_KIND_MISMATCH");
    expect(error.message).toBe(problems[0]?.message);
    expect(pendings.get(opened.ref)?.state).toBe("open");

    // 改对了就交得上——同一笔等待。
    expect(validateQuestionnaireAnswer(opened.questions, GOOD)).toEqual([]);
    await pendings.answer(opened.ref, { kind: "questionnaire", answers: GOOD }, now);
    expect(pendings.get(opened.ref)?.state).toBe("settled");
  });

  it("每种题型的边界各报各的原因", () => {
    const one = (question: PendingQuestion, value: unknown) =>
      validateQuestionnaireAnswer([question], [{ question: question.index, value: value as never }]).map((p) => p.reason);
    const number: PendingQuestion = { index: 0, type: "number", prompt: "n", options: [], min: 1, max: 3 };
    expect(one(number, 0)).toEqual(["too-small"]);
    expect(one(number, 4)).toEqual(["too-large"]);
    expect(one(number, "2")).toEqual(["not-a-number"]);
    const text: PendingQuestion = { index: 0, type: "text", prompt: "t", options: [], maxLength: 3 };
    expect(one(text, "abcd")).toEqual(["too-long"]);
    expect(one(text, 5)).toEqual(["wrong-shape"]);
    const date: PendingQuestion = { index: 0, type: "date", prompt: "d", options: [], min: "2026-01-02" };
    expect(one(date, "2026-02-30")).toEqual(["bad-date"]);
    expect(one(date, "2026-01-01")).toEqual(["too-early"]);
    const at: PendingQuestion = { index: 0, type: "datetime", prompt: "a", options: [], max: "2026-01-01T10:00:00+08:00" };
    expect(one(at, "2026-01-01T02:00:00Z")).toEqual([]);
    expect(one(at, "2026-01-01T02:00:01Z")).toEqual(["too-late"]);
    const refs: PendingQuestion = { index: 0, type: "reference", prompt: "r", options: [], refKinds: ["goal", "file"] };
    const goal = { kind: "goal", id: "g", label: "G" };
    expect(one(refs, [goal, { kind: "file", id: "f", label: "F" }])).toEqual(["too-many"]);
    expect(one({ ...refs, multiple: true }, [goal, goal])).toEqual(["duplicate"]);
    expect(one(refs, [{ kind: "goal", id: "", label: "G" }])).toEqual(["wrong-shape"]);
    expect(one(refs, [])).toEqual(["required"]);
    expect(one({ ...refs, required: false }, [])).toEqual([]);
    // 题型与答法不对：选择题给值、非选择题给编号或「其他」。
    const choice: PendingQuestion = { index: 0, prompt: "c", options: [{ index: 0, label: "a" }] };
    expect(validateQuestionnaireAnswer([choice], [{ question: 0, value: "a" }]).map((p) => p.reason)).toEqual(["wrong-shape"]);
    expect(validateQuestionnaireAnswer([text], [{ question: 0, indexes: [0] }]).map((p) => p.reason)).toEqual(["wrong-shape"]);
    expect(validateQuestionnaireAnswer([text], [{ question: 0, value: "a", other: "b" }]).map((p) => p.reason)).toEqual(["other-not-allowed"]);
    // 漏答、重答、答了不存在的题。
    expect(validateQuestionnaireAnswer([choice, { ...text, index: 1 }], [{ question: 0, indexes: [0] }, { question: 0, indexes: [0] }, { question: 7, indexes: [] }])
      .map((p) => [p.question, p.reason])).toEqual([[0, "answered-twice"], [7, "unknown-question"], [1, "unanswered"]]);
  });

  it("rejects duplicate option indexes before they can select the wrong label", async () => {
    const { pendings, now, runtime } = await ledger();
    try {
      await expect(pendings.open({ kind: "questionnaire", why: "?", ttlMs: 60_000,
        questions: [{ index: 12, prompt: "?", options: [{ index: 7, label: "A" }, { index: 7, label: "B" }] }],
      }, now)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
    } finally { await runtime.shutdown(); }
  });

  it("returns sparse questions in their original order, keeps selected order and distinguishes equal labels", async () => {
    const { pendings, now, runtime } = await ledger();
    try {
      const questions = Array.from({ length: 1024 }, (_, i) => ({ index: i * 5 + 10, prompt: "choose", multiple: true,
        options: [{ index: 17, label: "A" }, { index: 1, label: String(i) }, { index: 44, label: "A" }] }));
      const opened = await pendings.open({ kind: "questionnaire", why: "?", questions, ttlMs: 60_000 }, now);
      const answers = [...questions].reverse().map(question => ({ question: question.index, indexes: [44, 1] }));
      const { picked } = await runtime.effects.answer(opened.ref, { kind: "questionnaire", answers });
      expect(picked?.map(pick => [pick.question, pick.indexes, pick.labels])).toEqual(
        Array.from({ length: 1024 }, (_, i) => [i * 5 + 10, [44, 1], ["A", String(i)]]));
    } finally { await runtime.shutdown(); }
  });

  it("写坏的约束在打开前就被拒：界颠倒、对象题没说种类、重复 id", async () => {
    const { pendings, now } = await ledger();
    const open = (questions: readonly PendingQuestion[]) =>
      failure(() => pendings.open({ kind: "questionnaire", why: "?", questions, ttlMs: 1_000 }, now));
    const text = { index: 0, type: "text", prompt: "t", options: [] } as const;
    expect((await open([{ index: 0, type: "number", prompt: "n", options: [], min: 5, max: 1 }])).message).toContain("min is above its max");
    expect((await open([{ index: 0, type: "reference", prompt: "r", options: [] }])).message).toContain("distinct kinds");
    expect((await open([{ ...text, id: "a" }, { ...text, index: 1, id: "a" }])).message).toContain("must be unique");
  });

  it("E-01 别的题型的字段与交不上的预填冻结时丢掉，题照常打开、照常答得了（原来整组拒）", async () => {
    const { pendings, now } = await ledger();
    const text = { index: 0, type: "text", prompt: "t", options: [] } as const;
    const opened = await pendings.open({
      kind: "questionnaire",
      why: "?",
      questions: [
        { ...text, integer: true, unit: "分钟", allowOther: true, refKinds: ["goal"], options: [{ index: 0, label: "x" }] },
        { ...text, index: 1, maxLength: 5, default: "too long" },
        { index: 2, type: "reference", prompt: "r", options: [], refKinds: ["goal"], default: "g-1", multiline: true },
        { index: 3, prompt: "c", options: [{ index: 0, label: "a" }], default: [3], maxLength: 9, min: 1 },
      ],
      ttlMs: 60_000,
    }, now);
    expect(opened.questions[0]).toEqual({ index: 0, type: "text", prompt: "t", options: [] });
    expect(opened.questions[1]).toEqual({ index: 1, type: "text", prompt: "t", options: [], maxLength: 5 });
    expect(opened.questions[2]).toEqual({ index: 2, type: "reference", prompt: "r", options: [], refKinds: ["goal"] });
    expect(opened.questions[3]).toEqual({ index: 3, prompt: "c", options: [{ index: 0, label: "a" }], allowOther: true });
    const answers = [
      { question: 0, value: "ok" },
      { question: 1, value: "short" },
      { question: 2, value: [{ kind: "goal", id: "g-1", label: "目标" }] },
      { question: 3, indexes: [0] },
    ];
    expect(validateQuestionnaireAnswer(opened.questions, answers)).toEqual([]);
    const settled = await pendings.answer(opened.ref, { kind: "questionnaire", answers }, now);
    expect(settled.picked?.map((one) => one.question)).toEqual([0, 1, 2, 3]);
  });

  it("E-01 题的 id 收 camelCase 与 kebab-case；日期时间题收不带时区的本地时刻；选填题不答就是留空", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open({
      kind: "questionnaire",
      why: "?",
      questions: [
        { index: 0, id: "dueDate", type: "datetime", prompt: "几点？", options: [], min: "2026-03-01T08:00", max: "2026-03-01T18:00+00:00" },
        { index: 1, id: "yaml-lib", prompt: "用哪个？", options: [{ index: 0, label: "a" }], required: false },
        { index: 2, id: "note", type: "text", prompt: "备注", options: [], required: false },
      ],
      ttlMs: 60_000,
    }, now);
    expect(opened.questions.map((one) => one.id)).toEqual(["dueDate", "yaml-lib", "note"]);
    // 不带偏移的本地时刻收下；界按同一个读法比（和机器所在时区无关）。
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: "2026-03-01T07:59" }]).map((p) => p.reason)).toEqual(["too-early"]);
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: "2026-03-01T09:30" }])).toEqual([]);
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: "2026-03-01 09:30" }]).map((p) => p.reason)).toEqual(["bad-date"]);
    // 只答必填的那一道：选填的两道不算漏答，取值是空选与 `null`。
    const settled = await pendings.answer(opened.ref, { kind: "questionnaire", answers: [{ question: 0, value: "2026-03-01T09:30" }] }, now);
    expect(settled.picked).toEqual([
      { question: 0, id: "dueDate", labels: [], other: undefined, type: "datetime", value: "2026-03-01T09:30" },
      { question: 1, id: "yaml-lib", labels: [], other: undefined },
      { question: 2, id: "note", labels: [], other: undefined, type: "text", value: null },
    ]);
    // 必填的那一道照旧不许漏。
    expect(validateQuestionnaireAnswer(opened.questions, []).map((p) => [p.question, p.reason])).toEqual([[0, "unanswered"]]);
  });

  it("E-01 选填题没答的补在自己的题号位置上：picked 按题序给", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open({
      kind: "questionnaire",
      why: "?",
      questions: [
        { index: 0, type: "text", prompt: "a", options: [] },
        { index: 1, type: "text", prompt: "b", options: [], required: false },
        { index: 2, prompt: "c", options: [{ index: 0, label: "x" }] },
      ],
      ttlMs: 60_000,
    }, now);
    const settled = await pendings.answer(opened.ref, {
      kind: "questionnaire",
      answers: [{ question: 2, indexes: [0] }, { question: 0, value: "one" }],
    }, now);
    expect(settled.picked?.map((one) => [one.question, one.labels, one.value])).toEqual([
      [0, [], "one"],
      [1, [], null],
      [2, ["x"], undefined],
    ]);
  });

  it.each([
    ["0004-02-29", []],
    ["0001-02-29", ["bad-date"]],
    ["0099-12-31", []],
    ["0100-02-29", ["bad-date"]],
  ] as const)("checks the four digit calendar year %s as written", (value, expected) => {
    expect(validateQuestionnaireAnswer([{ index: 0, type: "date", prompt: "?", options: [] }],
      [{ question: 0, value }]).map(problem => problem.reason)).toEqual(expected);
  });

  it("checks and preserves fractions within the same millisecond for wall and offset time", async () => {
    const { pendings, now, runtime } = await ledger();
    const q = { index: 1, type: "datetime", prompt: "?", options: [],
      min: "2026-11-14T14:00:00.123456788+08:00", max: "2026-11-14T14:00:00.123456790+08:00" } as const;
    try {
      const after = "2026-11-14T06:00:00.123456791Z";
      const open = (one: PendingQuestion) => pendings.open({ kind: "questionnaire", why: "?", questions: [one], ttlMs: 60_000 }, now);
      const opened = await open({ ...q, default: after });
      expect(opened.questions[0]?.default).toBeUndefined();
      const input = (value: string) => [{ question: 1, value }];
      const reasons = (value: string) => validateQuestionnaireAnswer(opened.questions, input(value)).map(p => p.reason);
      expect(reasons("2026-11-14T14:00:00.123456787")).toEqual(["too-early"]);
      expect(reasons(after)).toEqual(["too-late"]);
      const submit = (value: string) => runtime.effects.answer(opened.ref, { kind: "questionnaire", answers: input(value) });
      await expect(submit(after)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      const value = "2026-11-14T06:00:00.12345679Z";
      expect((await submit(value)).picked?.[0]?.value).toBe(value);
      await expect(open({ ...q, min: q.max, max: q.min })).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
    } finally { await runtime.shutdown(); }
  });

  it("E-01 日期时间一边带偏移一边不带：按墙钟比、不管偏移；两边都带才按真实时刻比（R4-06 M2）", async () => {
    const { pendings, now } = await ledger();
    const opened = await pendings.open({
      kind: "questionnaire",
      why: "?",
      questions: [{ index: 0, type: "datetime", prompt: "几点？", options: [], min: "2026-03-01T09:00+08:00", max: "2026-03-01T18:00+08:00" }],
      ttlMs: 60_000,
    }, now);
    const reasons = (value: string) => validateQuestionnaireAnswer(opened.questions, [{ question: 0, value }]).map((p) => p.reason);
    // 不带偏移：按墙钟比，东八区的 17:00 在 09:00–18:00 里。
    expect(reasons("2026-03-01T17:00")).toEqual([]);
    expect(reasons("2026-03-01T03:00")).toEqual(["too-early"]);
    expect(reasons("2026-03-01T18:30")).toEqual(["too-late"]);
    // 两边都带偏移：按真实时刻比。UTC 09:00 是东八区 17:00；UTC 10:30 是东八区 18:30。
    expect(reasons("2026-03-01T09:00Z")).toEqual([]);
    expect(reasons("2026-03-01T10:30Z")).toEqual(["too-late"]);
    expect(reasons("2026-03-01T17:00+08:00")).toEqual([]);
  });

  it("E-01 两个界偏移不一样、按墙钟颠倒（不带偏移的答案哪个都交不上）：开题就按界颠倒拒（R4-06 L3）", async () => {
    const { pendings, now } = await ledger();
    const refused = await failure(() => pendings.open({
      kind: "questionnaire",
      why: "?",
      // 按真实时刻是 01:00Z 到 08:00Z，没颠倒；按墙钟是 09:00 到 08:00，颠倒了。
      questions: [{ index: 0, type: "datetime", prompt: "几点？", options: [], min: "2026-03-01T09:00+08:00", max: "2026-03-01T08:00+00:00" }],
      ttlMs: 1_000,
    }, now));
    expect(refused.message).toContain("min is above its max");
  });

  it("数字题的单位只用来显示：只有数字题收，一行、有界；答案仍是不带单位的数", async () => {
    const { pendings, now } = await ledger(undefined, { maxUnitChars: 24 });
    const open = (questions: readonly PendingQuestion[]) =>
      failure(() => pendings.open({ kind: "questionnaire", why: "?", questions, ttlMs: 1_000 }, now));
    const number = { index: 0, type: "number", prompt: "多久？", options: [], max: 240 } as const;
    for (const unit of ["", "  ", "分\n钟", "x".repeat(25)]) {
      expect((await open([{ ...number, unit }])).message).toContain("unit must be one line");
    }
    const opened = await pendings.open({ kind: "questionnaire", why: "?", questions: [{ ...number, unit: "分钟" }], ttlMs: 60_000 }, now);
    expect(opened.questions[0]?.unit).toBe("分钟");
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: "30 分钟" }]).map((p) => p.reason)).toEqual(["not-a-number"]);
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: 241 }]).map((p) => p.reason)).toEqual(["too-large"]);
    expect(validateQuestionnaireAnswer(opened.questions, [{ question: 0, value: 30 }])).toEqual([]);
  });

  it("问卷上界跟 config.tool.questionnaire 走；上界调低之后，按原来的上界存下的那一笔照样读回（113-7 R4-09）", async () => {
    const twelve: PendingQuestion[] = Array.from({ length: 12 }, (_, index) => ({
      index, prompt: `第 ${String(index + 1)} 题？`, options: [{ index: 0, label: "是" }, { index: 1, label: "否" }],
    }));
    const plain = await ledger(undefined, { maxQuestions: 10 });
    const refused = await failure(() => plain.pendings.open({ kind: "questionnaire", why: "?", questions: twelve, ttlMs: 60_000 }, plain.now));
    expect(refused.code).toBe("PENDING_KIND_MISMATCH");
    expect(refused.message).toContain("at most 10 questions");
    await plain.runtime.shutdown();

    const host = createMemoryHost();
    const wide = await openForInspection({ app: APP, host, config: { tool: { questionnaire: { maxQuestions: 20 } } } });
    const opened = await effectOwner(wide).pendings.open({ kind: "questionnaire", why: "长问卷", questions: twelve, ttlMs: 60_000 }, await wide.readClock());
    expect(opened.questions).toHaveLength(12);
    await wide.shutdown();

    const back = await ledger(host, { maxQuestions: 10 });
    await back.runtime.restorePendings();
    expect(back.pendings.get(opened.ref)?.questions).toHaveLength(12);
    await back.runtime.shutdown();
  });

  it("带类型的问卷跨重启：题目与答案原样读回，读回的那一笔答得动", async () => {
    const host = createMemoryHost();
    const first = await ledger(host);
    const opened = await first.pendings.open({ kind: "questionnaire", why: "约复盘会", questions: MEETING, ttlMs: 60_000 }, first.now);
    await first.runtime.shutdown();

    const second = await ledger(host);
    await second.runtime.restorePendings();
    const back = second.pendings.get(opened.ref);
    expect(back?.questions).toEqual(opened.questions);
    await second.pendings.answer(opened.ref, { kind: "questionnaire", answers: GOOD }, await second.runtime.readClock());
    await second.runtime.shutdown();

    const third = await ledger(host);
    const settled = await third.pendings.read(opened.ref);
    expect(settled?.state).toBe("settled");
    expect(settled?.questions[5]?.refKinds).toEqual(["goal"]);
    await third.runtime.shutdown();
  });
});

describe("能力感知：App 声明能渲染的题型", () => {
  function askUser(runtime: Awaited<ReturnType<typeof openForInspection>>) {
    return runtime.systemTools.find((one) => one.name === "ask-user")!.registration;
  }

  it("不声明时 ask-user 与原来逐字相同；声明了只列声明过的题型", async () => {
    const plain = await openForInspection({ app: APP, host: createMemoryHost() });
    const legacy = askUser(plain).parameters as { properties: { questions: { items: { properties: Record<string, unknown>; required: string[] } } } };
    expect(legacy.properties.questions.items.required).toEqual(["prompt", "options"]);
    expect(Object.keys(legacy.properties.questions.items.properties)).toEqual(["prompt", "options", "multiple", "allowOther"]);
    expect(askUser(plain).description).toBe("Ask the person a bounded question and wait for the answer.");
    await plain.shutdown();

    const typed = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice", "date"] } } });
    const items = (askUser(typed).parameters as { properties: { questions: { items: { properties: Record<string, { enum?: string[] }> } } } })
      .properties.questions.items.properties;
    expect(items.type?.enum).toEqual(["choice", "date"]);
    expect(Object.keys(items)).toContain("min");
    expect(Object.keys(items)).not.toContain("refKinds");
    expect(Object.keys(items)).not.toContain("integer");
    expect(Object.keys(items)).not.toContain("unit");
    await typed.shutdown();

    const numbers = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice", "number"] } } });
    const withNumber = (askUser(numbers).parameters as { properties: { questions: { items: { properties: Record<string, { type?: string }> } } } })
      .properties.questions.items.properties;
    expect(withNumber.unit?.type).toBe("string");
    await numbers.shutdown();
  });

  it("App 列了对象种类：refKinds 只能取这几个名字，说明里写着每类是什么；不列时照旧是任意字符串", async () => {
    const kinds = [{ kind: "goal", title: "目标" }, { kind: "cognia_material", title: "资料" }];
    const listed = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: kinds } } });
    const refKinds = (askUser(listed).parameters as { properties: { questions: { items: { properties: Record<string, { items?: { enum?: string[] }; description?: string }> } } } })
      .properties.questions.items.properties.refKinds!;
    expect(refKinds.items?.enum).toEqual(["goal", "cognia_material"]);
    expect(refKinds.description).toContain("goal (目标), cognia_material (资料)");
    await listed.shutdown();

    const open = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice", "reference"] } } });
    const free = (askUser(open).parameters as { properties: { questions: { items: { properties: Record<string, { items?: { enum?: string[] } }> } } } })
      .properties.questions.items.properties.refKinds!;
    expect(free.items).toEqual({ type: "string" });
    await open.shutdown();
  });

  it("配了种类名单、哪一层都没写题型：自动补上 reference（113-7 OM-C13），不拒装配；显式写了题型就照它的（R4-09）", async () => {
    const one = { kind: "goal", title: "目标" };
    for (const [tool, types] of [
      [{ askUserReferenceKinds: [one] }, ["choice", "reference"]],
      [{ askUserQuestionTypes: ["choice", "date"], askUserReferenceKinds: [one] }, ["choice", "date"]],
    ] as const) {
      const runtime = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: tool as never } });
      const types_ = (askUser(runtime).parameters as { properties: { questions: { items: { properties: { type: { enum?: string[] } } } } } })
        .properties.questions.items.properties.type.enum;
      expect(types_, JSON.stringify(tool)).toEqual(types);
      await runtime.shutdown();
    }
  });

  it("种类名单不重复、一行、有界", async () => {
    const one = { kind: "goal", title: "目标" };
    for (const tool of [
      { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [] },
      { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [one, { kind: "goal", title: "又一个" }] },
      { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [{ kind: "goal", title: " " }] },
      { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [{ kind: "go\nal", title: "目标" }] },
      { questionnaire: { maxRefKindChars: 64 }, askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [{ kind: "x".repeat(65), title: "目标" }] },
      { askUserQuestionTypes: ["choice", "reference"], askUserReferenceKinds: [{ kind: "goal" }] },
    ]) {
      const error = await failure(() => openForInspection({ app: APP, host: createMemoryHost(), config: { tool: tool as never } }));
      expect(error.code, JSON.stringify(tool)).toBe("RUNTIME_OPTIONS_INVALID");
    }
  });

  it("名单要含 choice、在闭集里；重复的去重不拒", async () => {
    const twice = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice", "choice", "date"] } } });
    expect((askUser(twice).parameters as { properties: { questions: { items: { properties: { type: { enum?: string[] } } } } } })
      .properties.questions.items.properties.type.enum).toEqual(["choice", "date"]);
    await twice.shutdown();
    for (const bad of [["text"], ["choice", "color"]]) {
      const error = await failure(() =>
        openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: bad as never } } }),
      );
      expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    }
  });
});

function openaiTool(id: string, name: string, args: Record<string, unknown>) {
  return {
    frames: [
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function openaiSays(text: string) {
  return { frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] };
}

function waitUntil(check: () => boolean, ms = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > ms) {
        clearInterval(timer);
        reject(new Error("timed out waiting"));
      }
    }, 5);
  });
}

/** 真实的 Agent 循环：模型调 ask-user，等人，答案作为工具结果回到同一个 Run。 */
async function run(
  args: Record<string, unknown>,
  types: readonly (typeof ALL_TYPES)[number][] | undefined,
  kinds?: readonly { kind: string; title: string }[],
) {
  const host = createMemoryHost({
    network: { model: true },
    script: { turns: [openaiTool("c1", "ask-user", args), openaiSays("done")] },
    files: { "a.ts": "export const a = 1;\n" },
  });
  const runtime = await openForInspection({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(types === undefined ? {} : { config: { tool: { askUserQuestionTypes: types, ...(kinds === undefined ? {} : { askUserReferenceKinds: kinds }) } } }),
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "约个会" }],
    },
    agent: { idempotencyKey: `fields-${Math.random()}`, mode: "build", toolNames: ["ask-user"] },
  });
  started.subscribe((event) => seen.push(event));
  const result = () => {
    const one = seen.find((event) => event.type === "tool-result");
    return one && "text" in one ? one.text : undefined;
  };
  return { runtime, seen, result };
}

describe("Agent 循环里的带类型的题", () => {
  it("默认完整交付长题干和长文本答案", async () => {
    const prompt = "请解释。".repeat(600);
    const value = "这是回答。".repeat(600);
    const questions = [{ type: "text", prompt }, { type: "text", prompt: "备注", maxLength: 3000, required: false }];
    const { runtime, seen, result } = await run({ why: "补充说明", questions }, ["choice", "text"]);
    try {
      const registration = runtime.systemTools.find((tool) => tool.name === "ask-user")!.registration;
      expect(JSON.stringify(registration.parameters)).not.toContain("2000");
      await waitUntil(() => seen.some((event) => event.type === "awaiting-input"));
      const event = seen.find((event) => event.type === "awaiting-input")!;
      expect(runtime.effects.pendings.get(event.pendingRef)?.questions[0]?.prompt).toBe(prompt);
      const answers = [{ question: 0, value }];
      await runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers });
      await waitUntil(() => seen.some((event) => event.type === "completed"));
      expect(JSON.parse(result()!).picked[0].value).toBe(value);
    } finally {
      await runtime.shutdown();
    }
  });

  it("问、校验、改正、交回原 Run：工具结果带着题的 id 和值", async () => {
    const { runtime, seen, result } = await run(
      {
        why: "约复盘会还差两样",
        questions: [
          { id: "day", type: "date", prompt: "哪一天？", min: "2026-10-12" },
          { id: "format", prompt: "方式？", options: [{ label: "线上", recommended: true, description: "人少" }, { label: "线下", default: true }] },
        ],
      },
      ["choice", "date"],
    );
    await waitUntil(() => seen.some((event) => event.type === "awaiting-input"));
    const event = seen.find((one) => one.type === "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
    const pending = runtime.effects.pendings.get(event.pendingRef)!;
    expect(pending.questions[0]).toMatchObject({ id: "day", type: "date", min: "2026-10-12" });
    expect(pending.questions[1]).toMatchObject({ id: "format", default: [1] });
    expect(pending.questions[1]?.options[0]).toEqual({ index: 0, label: "线上", description: "人少", recommended: true });

    const clock = await runtime.readClock();
    const early = [{ question: 0, value: "2026-10-01" }, { question: 1, indexes: [0] }];
    expect(validateQuestionnaireAnswer(pending.questions, early).map((p) => p.reason)).toEqual(["too-early"]);
    await failure(() => runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: early }));
    expect(seen.some((one) => one.type === "tool-result")).toBe(false);

    await runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value: "2026-10-13" }, { question: 1, indexes: [0] }] });
    await waitUntil(() => seen.some((one) => one.type === "completed"));
    expect(JSON.parse(result() ?? "{}")).toEqual({
      kind: "questionnaire",
      picked: [
        { question: 0, labels: [], id: "day", type: "date", value: "2026-10-13" },
        { question: 1, labels: ["线上"], id: "format" },
      ],
      // 第四刀：结果带问题编号，模型才能在处理说明里指向它；答上了的题，键叫 answered（BL-176）。
      answered: event.pendingRef.id,
    });
    await runtime.shutdown();
  });

  it("数字题带单位：等待里的题写着单位，答案作为数交回", async () => {
    const { runtime, seen, result } = await run(
      { why: "番茄钟要多久", questions: [{ id: "length", type: "number", prompt: "多久？", integer: true, max: 240, unit: "分钟" }] },
      ["choice", "number"],
    );
    await waitUntil(() => seen.some((event) => event.type === "awaiting-input" || event.type === "tool-result"));
    const event = seen.find((one) => one.type === "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }> | undefined;
    expect(event, result()).toBeDefined();
    const pending = runtime.effects.pendings.get(event!.pendingRef)!;
    expect(pending.questions[0]).toMatchObject({ id: "length", type: "number", max: 240, unit: "分钟" });
    await runtime.effects.answer(event!.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value: 25 }] });
    await waitUntil(() => seen.some((one) => one.type === "completed"));
    expect(JSON.parse(result() ?? "{}").picked).toEqual([{ question: 0, labels: [], id: "length", type: "number", value: 25 }]);
    await runtime.shutdown();
  });

  it.each([
    { type: "reference", refKinds: ["project"], options: ["A"] },
    { type: "other", options: ["A"] },
    { type: null, options: ["A"] },
    { type: "number", integer: true, min: 0.1, max: 0.9 },
  ])("rejects unsupported or unsatisfiable questions before waiting %j", async question => {
    const asked = await run({ why: "?", questions: [{ prompt: "select", ...question }] },
      question.type === "number" ? ["choice", "number"] : undefined);
    try {
      await waitUntil(() => asked.seen.some(event => event.type === "tool-result" || event.type === "awaiting-input"));
      expect(asked.seen.some(event => event.type === "awaiting-input")).toBe(false);
      expect(asked.result()).toMatch(/^TOOL_ARGUMENTS_INVALID/);
    } finally { await asked.runtime.shutdown(); }
  });

  it.each([
    { question: { type: "choice", options: [{ text: "first" }, { value: "second" }] }, answer: { indexes: [1] }, value: "second" },
    { question: { type: "number", integer: true, min: 0.8, max: 1.2 }, answer: { value: 1 }, value: 1 },
  ])("accepts an available answer when opening %j", async ({ question, answer, value }) => {
    const asked = await run({ why: "?", questions: [{ prompt: "select", ...question }] },
      question.type === "number" ? ["choice", "number"] : undefined);
    try {
      await waitUntil(() => asked.seen.some(event => event.type === "tool-result" || event.type === "awaiting-input"));
      const event = asked.seen.find(event => event.type === "awaiting-input");
      if (!event || !("pendingRef" in event)) throw new Error(asked.result());
      await asked.runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, ...answer }] });
      await waitUntil(() => asked.seen.some(event => event.type === "completed"));
      const pick = JSON.parse(asked.result() ?? "{}").picked[0];
      expect(pick.value ?? pick.labels[0]).toBe(value);
    } finally { await asked.runtime.shutdown(); }
  });

  it("模型用了 App 没声明的题型：当场失败并说明能用哪几种，不建等待", async () => {
    const { runtime, seen, result } = await run(
      { why: "?", questions: [{ prompt: "选 Goal", type: "reference", refKinds: ["goal"] }] },
      ["choice", "date"],
    );
    await waitUntil(() => seen.some((one) => one.type === "tool-result"));
    expect(result()).toContain("This app can show these question types: choice, date.");
    expect(seen.some((one) => one.type === "awaiting-input")).toBe(false);
    await runtime.shutdown();
  });

  it("App 列了对象种类：名单外的种类当场失败，并说出有哪几类；名单里的照常问", async () => {
    const kinds = [{ kind: "goal", title: "目标" }, { kind: "cognia_material", title: "资料" }];
    const outside = await run({ why: "?", questions: [{ prompt: "哪张图", type: "reference", refKinds: ["goal", "image_job"] }] }, ["choice", "reference"], kinds);
    await waitUntil(() => outside.seen.some((one) => one.type === "tool-result"));
    expect(outside.result()).toContain("Question 0 asks for kinds of object this app does not have: image_job.");
    expect(outside.result()).toContain("This app has: goal (目标), cognia_material (资料).");
    expect(outside.seen.some((one) => one.type === "awaiting-input")).toBe(false);
    await outside.runtime.shutdown();

    const inside = await run({ why: "?", questions: [{ prompt: "哪份资料", type: "reference", refKinds: ["cognia_material"] }] }, ["choice", "reference"], kinds);
    await waitUntil(() => inside.seen.some((one) => one.type === "awaiting-input" || one.type === "tool-result"));
    const event = inside.seen.find((one) => one.type === "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }> | undefined;
    expect(event, inside.result()).toBeDefined();
    expect(inside.runtime.effects.pendings.get(event!.pendingRef)!.questions[0]).toMatchObject({ type: "reference", refKinds: ["cognia_material"] });
    await inside.runtime.shutdown();
  });

  it("strips unknown and irrelevant fields before validating this question's real constraints", async () => {
    const { runtime, seen, result } = await run(
      { why: "?", questions: [{ prompt: "哪天", type: "date", placeholder: "下周一", options: [42],
        refKinds: false, maxLength: -1, min: "2026-12-14" }] }, ["choice", "date"],
    );
    try {
      await waitUntil(() => seen.some(e => e.type === "awaiting-input" || e.type === "tool-result"));
      const event = seen.find(e => e.type === "awaiting-input");
      expect(event, result()).toBeDefined();
      expect(runtime.effects.pendings.get(event!.pendingRef)?.questions).toEqual([
        { index: 0, prompt: "哪天", options: [], type: "date", min: "2026-12-14" },
      ]);
      const answer = (value: string) => runtime.effects.answer(event!.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value }] });
      await expect(answer("2026-12-13")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      await answer("2026-12-14");
      await waitUntil(() => seen.some(e => e.type === "completed"));
      expect(JSON.parse(result()!).picked[0].value).toBe("2026-12-14");
    } finally { await runtime.shutdown(); }
  });

  it("题的 id 照说明写就能问出来，不照说明写就当场失败：说明里写的格式就是校验用的那一个", async () => {
    // What the model is told, read from the tool as the run hands it over.
    const told = await openForInspection({ app: APP, host: createMemoryHost(), config: { tool: { askUserQuestionTypes: ["choice"] } } });
    const id = (told.systemTools.find((one) => one.name === "ask-user")!.registration.parameters as {
      properties: { questions: { items: { properties: { id: { description: string } } } } };
    }).properties.questions.items.properties.id.description;
    await told.shutdown();
    const stated = /must match (\^\S+\$)/.exec(id)?.[1];
    expect(stated, id).toBeDefined();
    const pattern = new RegExp(stated!);
    // The description's own examples, and ids either side of each part of the pattern.
    const examples = [...id.matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
    expect(examples).toEqual(["deadline", "dueDate", "repeat-count"]);
    const ids = [...examples, "a", "x".repeat(64), "yaml-lib", "Deadline", "1st", "repeat_count", "x".repeat(65), "repeat count", "-x", ""];
    expect(ids.some((one) => pattern.test(one)) && ids.some((one) => !pattern.test(one))).toBe(true);

    for (const one of ids) {
      const options = [{ label: "是" }, { label: "否" }];
      const asked = await run({ why: "?", questions: [{ id: one, prompt: "要吗？", options }] }, ["choice"]);
      await waitUntil(() => asked.seen.some((event) => event.type === "awaiting-input" || event.type === "tool-result"));
      const waiting = asked.seen.some((event) => event.type === "awaiting-input");
      expect(waiting, `${JSON.stringify(one)}: ${asked.result()}`).toBe(pattern.test(one));
      if (!waiting) expect(asked.result()).toMatch(/^TOOL_ARGUMENTS_INVALID: Question 0's id /);
      await asked.runtime.shutdown();
    }

    // "no two questions may share one": the same good id twice is refused.
    const twice = await run({ why: "?", questions: [{ id: "deadline", prompt: "哪天？", options: [{ label: "今天" }] }, { id: "deadline", prompt: "几点？", options: [{ label: "上午" }] }] }, ["choice"]);
    await waitUntil(() => twice.seen.some((event) => event.type === "tool-result"));
    expect(twice.result()).toMatch(/^TOOL_ARGUMENTS_INVALID: Question 1's id /);
    expect(twice.seen.some((event) => event.type === "awaiting-input")).toBe(false);
    await twice.runtime.shutdown();
  });

  it("App 没声明题型时保持原来的解析：题仍是选择题，旧 App 的行为不变", async () => {
    const { runtime, seen } = await run({ why: "?", questions: [{ prompt: "哪天", type: "date", options: ["今天"] }] }, undefined);
    await waitUntil(() => seen.some((one) => one.type === "awaiting-input" || one.type === "tool-result"));
    // 原来的解析只认 prompt/options/multiple/allowOther：type 被忽略，仍是一道选择题。
    const event = seen.find((one) => one.type === "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }> | undefined;
    expect(event === undefined ? undefined : runtime.effects.pendings.get(event.pendingRef)?.questions[0]?.type).toBeUndefined();
    await runtime.shutdown();
  });
});
