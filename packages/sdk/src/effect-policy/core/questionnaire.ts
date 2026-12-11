import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 一组题：题目的形状、冻结、上界，以及答案怎样逐题校验、怎样取值。
 *
 * 从 `pending-state.ts` 拆出来的一段完整职责——等待的状态机不关心一道题
 * 是日期还是数字，它只关心「这一份答案能不能结掉这笔等待」。
 *
 * 合同见 `docs/slices/ask-user-fields.md`。
 */

/**
 * 题型闭集。**不写 `type` 的题就是选择题**——旧调用、旧记录都是这一种。
 *
 * 只有选择题带冻结的选项。对象引用题只说要哪几类对象：候选由 App 从它
 * 自己的目录里给，模型给不了，也给不出。
 */
export const PENDING_QUESTION_TYPES = Object.freeze([
  "choice",
  "text",
  "number",
  "date",
  "datetime",
  "reference",
] as const);

export type PendingQuestionType = (typeof PENDING_QUESTION_TYPES)[number];

export interface PendingOption {
  /** 选项编号。系统按编号从**准备时冻住的**选项里精确取值。 */
  readonly index: number;
  readonly label: string;
  /** 这一项和别的差在哪。推荐理由也写在这里。 */
  readonly description?: string;
  /** 提问的一方推荐这一项。**推荐不是选择**：人不点就不算选了。 */
  readonly recommended?: boolean;
}

/** App 目录里的一个对象。SDK 只核形状与种类，存在与权限归 App。 */
export interface PendingReference {
  readonly kind: string;
  readonly id: string;
  readonly label: string;
}

/** 非选择题的答案值。`null` 只给选填题：人明确留空。 */
export type QuestionnaireValue = string | number | readonly PendingReference[] | null;

/**
 * 一道题。选项**在准备时就冻住**：回答只给编号，值由系统从冻住的
 * 那份里精确取出——否则调用方可以送来一个从没出现过的答案。
 */
export interface PendingQuestion {
  readonly index: number;
  readonly prompt: string;
  /** 只有选择题有；其他题型为空。 */
  readonly options: readonly PendingOption[];
  /** 选择题与对象引用题：可以多选吗。**默认单选。** */
  readonly multiple?: boolean;
  /**
   * 选择题：允许填「其他」。**默认允许**——人想说的不在选项里时有地方说；只有显式写 `false` 才关。
   * 冻住的选择题总带着这一栏（没写的冻成 `true`），App 照它画「其他」那一栏即可。
   */
  readonly allowOther?: boolean;
  /** 题的稳定名字，提问的一方用它对答案。同一组内唯一。 */
  readonly id?: string;
  /** 不写就是选择题。 */
  readonly type?: PendingQuestionType;
  /** **默认必填。** `false` 的题可以答空。 */
  readonly required?: boolean;
  /** 这道题的说明。 */
  readonly help?: string;
  /**
   * 预填值，只是界面的起点。**答案只取人提交的**——不提交，就没有值。
   * 选择题是选项编号；文本、日期、日期时间是字符串；数字是数。对象引用题不许预填。
   */
  readonly default?: string | number | readonly number[];
  /** 文本题：可以换行吗。 */
  readonly multiline?: boolean;
  /** 文本题：最多几个字。 */
  readonly maxLength?: number;
  /** 数字题是数；日期与日期时间题是 ISO 8601 字符串。 */
  readonly min?: number | string;
  readonly max?: number | string;
  /** 数字题：只收整数。 */
  readonly integer?: boolean;
  /**
   * 数字题：答案的单位，提问的一方的写法（如「分钟」）。**只用来显示**，挨着输入框写出来；答案仍是一个
   * 不带单位的数，不换算。不写就是没有单位。
   */
  readonly unit?: string;
  /** 对象引用题：要哪几类对象。种类的词汇归 App。 */
  readonly refKinds?: readonly string[];
  /** 对象引用题多选时最多几个。 */
  readonly maxCount?: number;
}

/**
 * 一组题的上界的**缺省值**。
 *
 * 有界是这一册的要求（挡「模型一次甩出五百道题」），但界划在哪儿随场景变：App 用
 * `config.tool.questionnaire` 逐项改（见 `resolveQuestionnaireLimits`），不配就是这一份。
 */
export const QUESTIONNAIRE_LIMITS = Object.freeze({
  maxQuestions: 10,
  maxOptionsPerQuestion: 20,
  maxOtherChars: 500,
  maxTextChars: Number.POSITIVE_INFINITY,
  maxHelpChars: 500,
  maxOptionDescriptionChars: 300,
  maxRefKinds: 10,
  maxRefKindChars: 64,
  maxReferences: 20,
  maxUnitChars: 24,
  /** App 在 `config.tool.askUserReferenceKinds` 里最多列几类对象，每类的中文名（或别的显示名）最长几个字。 */
  maxAppRefKinds: 100,
  maxRefKindTitleChars: 64,
  maxReferenceChars: 200,
});

/** 一组题的上界。形状就是 `QUESTIONNAIRE_LIMITS`。 */
export type QuestionnaireLimits = { readonly [K in keyof typeof QUESTIONNAIRE_LIMITS]: number };

/**
 * 逐项上界的物理顶（`L5`）：一份问卷是一屏给人填的东西，上界配到这么大已经不是在挡什么，
 * 再大只会让一次误配把一份巨大的表单塞进存储和界面。超了夹到这里。
 */
const QUESTIONNAIRE_LIMIT_CEILING = 1_000_000;

/**
 * App 配的上界叠在下层上：每一项给了数就取整、夹到 `1..QUESTIONNAIRE_LIMIT_CEILING`；没给用下层的，
 * 不是数（含 `NaN`）也用下层的。文本答案上限接受其缺省值 `Infinity`，表示不限长。
 * `clamped` 列出被夹过或没收下的那几项，给装配根记开发期诊断。
 */
export function resolveQuestionnaireLimits(
  layer: Partial<QuestionnaireLimits> | undefined,
  below: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): { readonly limits: QuestionnaireLimits; readonly clamped: readonly string[] } {
  if (layer === undefined) return { limits: below, clamped: [] };
  const next: Record<string, number> = { ...below };
  const clamped: string[] = [];
  for (const key of Object.keys(QUESTIONNAIRE_LIMITS) as (keyof QuestionnaireLimits)[]) {
    const value: unknown = layer[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || Number.isNaN(value)) {
      clamped.push(key);
      continue;
    }
    const fitted = value === QUESTIONNAIRE_LIMITS[key] ? value : Math.min(QUESTIONNAIRE_LIMIT_CEILING, Math.max(1, Math.floor(value)));
    if (fitted !== value) clamped.push(key);
    next[key] = fitted;
  }
  return { limits: Object.freeze(next) as QuestionnaireLimits, clamped: Object.freeze(clamped) };
}

/**
 * 读回已落盘的题时用的界：**不再按数量与长度拒**。题是按当时生效的上界核过才落盘的；之后 App 调小了上界，
 * 已经开着的那几问也得读得回来、答得完。形状（题号、题型、约束自洽）照核。
 */
export const UNBOUNDED_QUESTIONNAIRE_LIMITS: QuestionnaireLimits = Object.freeze(
  Object.fromEntries(Object.keys(QUESTIONNAIRE_LIMITS).map((key) => [key, Number.POSITIVE_INFINITY])),
) as QuestionnaireLimits;

/** 一组题的答复。**每题恰好答一次**，不接受漏答或重复。 */
export interface QuestionnaireAnswer {
  readonly kind: "questionnaire";
  readonly answers: readonly Readonly<{
    /** 答的是哪一道。必须是准备时那组题里的编号。 */
    question: number;
    /** 选择题选了哪几项。**只给编号**，值由系统从冻住的选项里取。 */
    indexes?: readonly number[];
    /** 「其他」那一栏。**只有开了 `allowOther` 的题才接。** */
    other?: string;
    /** 非选择题的值。 */
    value?: QuestionnaireValue;
  }>[];
}

/** 一道题取出来的答案。选择题的值来自**冻住的**选项，不是调用方送的。 */
export interface QuestionnairePick {
  readonly question: number;
  readonly labels: readonly string[];
  readonly other: string | undefined;
  readonly id?: string;
  /** 非选择题才有。 */
  readonly type?: PendingQuestionType;
  readonly value?: QuestionnaireValue;
}

/** 一道题为什么交不上。**闭集**——App 按它标到字段上，不解析消息。 */
export type QuestionnaireProblemReason =
  | "unknown-question"
  | "answered-twice"
  | "unanswered"
  | "required"
  | "wrong-shape"
  | "unknown-option"
  | "single-select"
  | "duplicate"
  | "other-not-allowed"
  | "too-long"
  | "not-a-number"
  | "not-an-integer"
  | "too-small"
  | "too-large"
  | "bad-date"
  | "too-early"
  | "too-late"
  | "kind-not-allowed"
  | "too-many";

export interface QuestionnaireProblem {
  /** 哪一道题的编号。 */
  readonly question: number;
  readonly id?: string;
  readonly reason: QuestionnaireProblemReason;
  readonly message: string;
}

type Answer = QuestionnaireAnswer["answers"][number];
type Flaw = Readonly<{ reason: QuestionnaireProblemReason; message: string }>;

/**
 * What a question's id must look like: one token of letters, digits, `_` or `-` (so `deadline`, `repeat_count`,
 * `dueDate` and `yaml-lib` all fit), at most 64 characters. The ask-user tool states this same pattern to the model,
 * so the two cannot drift.
 */
export const QUESTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
/** 时区偏移可省：浏览器 `datetime-local` 交上来的就是不带偏移的本地时刻。 */
const DATETIME_PATTERN = /^((\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(Z|[+-]\d{2}:\d{2})?$/;

/** 不写 `type` 就是选择题。 */
function questionType(question: PendingQuestion): PendingQuestionType {
  return question.type ?? "choice";
}

export function isPendingQuestionType(value: unknown): value is PendingQuestionType {
  return typeof value === "string" && (PENDING_QUESTION_TYPES as readonly string[]).includes(value);
}

function isRealDate(text: string): boolean {
  const match = DATE_PATTERN.exec(text);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * 日期题的值换成可比较的样子；格式不对给 `undefined`。`wall` 是写出来的墙钟（日期题就是那串日期，日期时间题是去掉
 * 偏移、按 UTC 读成的毫秒数，和机器所在时区无关）；`at` 只在带偏移（或 `Z`）时有，是真实时刻。
 */
interface Moment {
  readonly wall: number | string;
  readonly at?: number;
}

function momentOf(type: "date" | "datetime", text: unknown): Moment | undefined {
  if (typeof text !== "string") {
    return undefined;
  }
  if (type === "date") {
    return isRealDate(text) ? { wall: text } : undefined;
  }
  const match = DATETIME_PATTERN.exec(text);
  if (match === null || !isRealDate(match[2] ?? "")) {
    return undefined;
  }
  const wall = Date.parse(`${match[1] ?? ""}Z`);
  if (!Number.isFinite(wall)) {
    return undefined;
  }
  if (match[3] === undefined) {
    return { wall };
  }
  const at = Date.parse(text);
  return Number.isFinite(at) ? { wall, at } : undefined;
}

/**
 * 两个日期 / 日期时间谁先。两边都带偏移才按真实时刻比；有一边不带（本地时刻）就按写出来的墙钟比、不管偏移——
 * 不带偏移的那一边说不出是哪个时区，按墙钟比才不会因为一边是东八区就把 17:00 判成越界。
 */
function momentOrder(a: Moment, b: Moment): number {
  if (a.at !== undefined && b.at !== undefined) {
    return a.at - b.at;
  }
  return a.wall < b.wall ? -1 : a.wall > b.wall ? 1 : 0;
}

function textLimit(question: PendingQuestion, limits: QuestionnaireLimits): number {
  return question.maxLength ?? limits.maxTextChars;
}

/**
 * 一个非选择题的值合不合这道题。答案与预填用的是**同一把尺**。
 * `null` 在这里不判——那是「留空」，必填与否由调用方看。
 */
function valueFlaw(question: PendingQuestion, value: QuestionnaireValue | undefined, limits: QuestionnaireLimits): Flaw | undefined {
  const type = questionType(question);
  if (type === "text") {
    if (typeof value !== "string") {
      return { reason: "wrong-shape", message: `Question ${question.index} takes text.` };
    }
    if (value.length > textLimit(question, limits)) {
      return { reason: "too-long", message: `Question ${question.index} takes at most ${textLimit(question, limits)} characters.` };
    }
    return undefined;
  }
  if (type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { reason: "not-a-number", message: `Question ${question.index} takes a number.` };
    }
    if (question.integer === true && !Number.isInteger(value)) {
      return { reason: "not-an-integer", message: `Question ${question.index} takes a whole number.` };
    }
    if (typeof question.min === "number" && value < question.min) {
      return { reason: "too-small", message: `Question ${question.index} takes at least ${question.min}.` };
    }
    if (typeof question.max === "number" && value > question.max) {
      return { reason: "too-large", message: `Question ${question.index} takes at most ${question.max}.` };
    }
    return undefined;
  }
  if (type === "date" || type === "datetime") {
    const key = momentOf(type, value);
    if (key === undefined) {
      return {
        reason: "bad-date",
        message: type === "date"
          ? `Question ${question.index} takes a date written YYYY-MM-DD.`
          : `Question ${question.index} takes an ISO 8601 date and time, like 2026-03-01T09:30 or 2026-03-01T09:30+08:00.`,
      };
    }
    const min = momentOf(type, question.min);
    const max = momentOf(type, question.max);
    if (min !== undefined && momentOrder(key, min) < 0) {
      return { reason: "too-early", message: `Question ${question.index} takes nothing before ${String(question.min)}.` };
    }
    if (max !== undefined && momentOrder(key, max) > 0) {
      return { reason: "too-late", message: `Question ${question.index} takes nothing after ${String(question.max)}.` };
    }
    return undefined;
  }
  if (type === "reference") {
    return referenceFlaw(question, value, limits);
  }
  return { reason: "wrong-shape", message: `Question ${question.index} is answered by option numbers.` };
}

function referenceFlaw(question: PendingQuestion, value: QuestionnaireValue | undefined, limits: QuestionnaireLimits): Flaw | undefined {
  if (!Array.isArray(value)) {
    return { reason: "wrong-shape", message: `Question ${question.index} takes a list of references.` };
  }
  const most = question.multiple === true ? (question.maxCount ?? limits.maxReferences) : 1;
  if (value.length > most) {
    return { reason: "too-many", message: `Question ${question.index} takes at most ${most} reference(s).` };
  }
  const seen = new Set<string>();
  for (const one of value as readonly unknown[]) {
    const row = typeof one === "object" && one !== null ? (one as Record<string, unknown>) : undefined;
    const fields = [row?.kind, row?.id, row?.label];
    if (fields.some((field) => typeof field !== "string" || field.length < 1 || field.length > limits.maxReferenceChars)) {
      return { reason: "wrong-shape", message: `Each reference for question ${question.index} needs a kind, an id and a label.` };
    }
    const kind = row?.kind as string;
    if (!(question.refKinds ?? []).includes(kind)) {
      return { reason: "kind-not-allowed", message: `Question ${question.index} does not take a "${kind}".` };
    }
    const key = `${kind}\u0000${row?.id as string}`;
    if (seen.has(key)) {
      return { reason: "duplicate", message: `Question ${question.index} got the same reference twice.` };
    }
    seen.add(key);
  }
  return undefined;
}

function isBlank(question: PendingQuestion, value: QuestionnaireValue): boolean {
  return value === null || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && value.trim().length === 0 && questionType(question) === "text");
}

function choiceFlaw(question: PendingQuestion, answer: Answer, limits: QuestionnaireLimits): Flaw | undefined {
  if (answer.value !== undefined || !Array.isArray(answer.indexes)) {
    return { reason: "wrong-shape", message: `Question ${question.index} is answered by option numbers.` };
  }
  if (question.multiple !== true && answer.indexes.length > 1) {
    return { reason: "single-select", message: `Question ${question.index} is single-select; it got ${answer.indexes.length} choices.` };
  }
  const seen = new Set<number>();
  for (const index of answer.indexes) {
    if (seen.has(index)) {
      return { reason: "duplicate", message: `Question ${question.index} picked option ${index} twice.` };
    }
    seen.add(index);
    if (!question.options.some((each) => each.index === index)) {
      return { reason: "unknown-option", message: `Option ${index} is not one of question ${question.index}'s frozen options.` };
    }
  }
  if (answer.other !== undefined) {
    if (question.allowOther === false) {
      return { reason: "other-not-allowed", message: `Question ${question.index} does not accept an "other" answer.` };
    }
    if (answer.other.length > limits.maxOtherChars) {
      return { reason: "too-long", message: `An "other" answer may not exceed ${limits.maxOtherChars} characters.` };
    }
  }
  if (answer.indexes.length < 1 && answer.other === undefined && question.required !== false) {
    return { reason: "required", message: `Question ${question.index} was left blank.` };
  }
  return undefined;
}

function typedFlaw(question: PendingQuestion, answer: Answer, limits: QuestionnaireLimits): Flaw | undefined {
  if ((answer.indexes !== undefined && answer.indexes.length > 0) || answer.value === undefined) {
    return { reason: "wrong-shape", message: `Question ${question.index} is answered with a value, not option numbers.` };
  }
  if (answer.other !== undefined) {
    return { reason: "other-not-allowed", message: `Question ${question.index} does not accept an "other" answer.` };
  }
  if (isBlank(question, answer.value)) {
    return question.required === false
      ? undefined
      : { reason: "required", message: `Question ${question.index} was left blank.` };
  }
  return valueFlaw(question, answer.value, limits);
}

/**
 * 逐题找出一份答案的全部问题。空数组表示可以提交。
 *
 * App 提交前用它把问题标到字段上；`answer` 用同一个函数做最终判定，所以
 * 两边说的永远是同一件事。
 */
export function validateQuestionnaireAnswer(
  questions: readonly PendingQuestion[],
  answers: QuestionnaireAnswer["answers"],
  /** 这台 Runtime 的问卷上界（`config.tool.questionnaire`）。不给就是 `QUESTIONNAIRE_LIMITS`。 */
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): readonly QuestionnaireProblem[] {
  const problems: QuestionnaireProblem[] = [];
  const raise = (question: PendingQuestion | undefined, index: number, flaw: Flaw): void => {
    problems.push(Object.freeze({
      question: index,
      ...(question?.id === undefined ? {} : { id: question.id }),
      reason: flaw.reason,
      message: flaw.message,
    }));
  };
  const answered = new Set<number>();
  for (const answer of answers) {
    const question = questions.find((each) => each.index === answer.question);
    if (question === undefined) {
      raise(undefined, answer.question, { reason: "unknown-question", message: `Question ${answer.question} is not one of the frozen questions.` });
      continue;
    }
    if (answered.has(answer.question)) {
      raise(question, answer.question, { reason: "answered-twice", message: `Question ${answer.question} was answered twice.` });
      continue;
    }
    answered.add(answer.question);
    const flaw = questionType(question) === "choice" ? choiceFlaw(question, answer, limits) : typedFlaw(question, answer, limits);
    if (flaw !== undefined) {
      raise(question, answer.question, flaw);
    }
  }
  for (const question of questions) {
    // 选填题没答就是留空（取值时给 `null` / 空选），只有必填题漏答才交不上。
    if (!answered.has(question.index) && question.required !== false) {
      raise(question, question.index, {
        reason: "unanswered",
        message: `This questionnaire has ${questions.length} questions; the answer covered ${answers.length} and left out question ${question.index}.`,
      });
    }
  }
  return Object.freeze(problems);
}

/**
 * 按编号从**冻住的**那组题里取值。有任何一道题交不上，整份零变化。
 *
 * 选择题的值一律从冻住的选项里取，不用调用方送来的字符串——否则界面上
 * 从没出现过的选项也能被「选中」。
 */
export function pickAnswers(
  questions: readonly PendingQuestion[],
  answers: QuestionnaireAnswer["answers"],
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): readonly QuestionnairePick[] {
  const problems = validateQuestionnaireAnswer(questions, answers, limits);
  const first = problems[0];
  if (first !== undefined) {
    throw createPrologueError("PENDING_KIND_MISMATCH", first.message);
  }
  // 按题序给：选填题没答的那几道，在各自的位置上补成空选 / `null`。
  const inOrder = questions.map((question): Answer =>
    answers.find((answer) => answer.question === question.index)
      ?? (questionType(question) === "choice"
        ? { question: question.index, indexes: [] }
        : { question: question.index, value: null }));
  return Object.freeze(
    inOrder.map((answer) => {
      const question = questions.find((each) => each.index === answer.question) as PendingQuestion;
      const id = question.id === undefined ? {} : { id: question.id };
      if (questionType(question) === "choice") {
        const labels = (answer.indexes ?? []).map(
          (index) => (question.options.find((each) => each.index === index) as PendingOption).label,
        );
        return Object.freeze({ question: answer.question, labels: Object.freeze(labels), other: answer.other, ...id });
      }
      const value = answer.value as QuestionnaireValue;
      return Object.freeze({
        question: answer.question,
        labels: Object.freeze([] as string[]),
        other: undefined,
        ...id,
        type: questionType(question),
        value: isBlank(question, value) ? null : freezeValue(value),
      });
    }),
  );
}

function freezeValue(value: QuestionnaireValue): QuestionnaireValue {
  if (!Array.isArray(value)) {
    return typeof value === "string" ? value.trim() : value;
  }
  return Object.freeze(
    (value as readonly PendingReference[]).map((one) => Object.freeze({ kind: one.kind, id: one.id, label: one.label })),
  );
}

/**
 * 冻住一组题。**只留这道题的题型用得上的字段**：别的题型的字段（文本题上的 `min`、数字题上的 `allowOther`……）
 * 丢掉，不拒整组；预填交不上的也丢掉，不拒整组——预填只是界面的起点，丢了人照样能答。选择题没写 `allowOther`
 * 的冻成 `true`（默认允许「其他」）。
 */
export function freezeQuestions(
  questions: readonly PendingQuestion[] | undefined,
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): readonly PendingQuestion[] {
  return Object.freeze(
    (questions ?? []).map((one) => {
      const type = questionType(one);
      const own = <K extends OwnField>(field: K): Partial<Pick<PendingQuestion, K>> =>
        one[field] === undefined || !fieldApplies(field, type) ? {} : ({ [field]: one[field] } as Partial<Pick<PendingQuestion, K>>);
      return Object.freeze({
        index: one.index,
        prompt: one.prompt,
        options: Object.freeze(
          (type === "choice" ? one.options : []).map((option) =>
            Object.freeze({
              index: option.index,
              label: option.label,
              ...(option.description === undefined ? {} : { description: option.description }),
              ...(option.recommended === undefined ? {} : { recommended: option.recommended }),
            }),
          ),
        ),
        ...own("multiple"),
        ...(type === "choice" ? { allowOther: one.allowOther !== false } : {}),
        ...(one.id === undefined ? {} : { id: one.id }),
        ...(one.type === undefined ? {} : { type: one.type }),
        ...(one.required === undefined ? {} : { required: one.required }),
        ...(one.help === undefined ? {} : { help: one.help }),
        ...(one.default === undefined || !defaultFits(one, type, limits)
          ? {}
          : { default: Array.isArray(one.default) ? Object.freeze([...one.default]) : one.default }),
        ...own("multiline"),
        ...own("maxLength"),
        ...own("min"),
        ...own("max"),
        ...own("integer"),
        ...own("unit"),
        ...(one.refKinds === undefined || !fieldApplies("refKinds", type) ? {} : { refKinds: Object.freeze([...one.refKinds]) }),
        ...own("maxCount"),
      });
    }),
  );
}

function malformed(message: string): never {
  throw createPrologueError("PENDING_KIND_MISMATCH", message);
}

/** 只属于某几种题型的字段。出现在别的题型上的，冻结时丢掉（模型常顺手多写几栏），不拒整组。 */
const OWN_FIELDS = Object.freeze({
  allowOther: ["choice"],
  multiple: ["choice", "reference"],
  multiline: ["text"],
  maxLength: ["text"],
  integer: ["number"],
  unit: ["number"],
  min: ["number", "date", "datetime"],
  max: ["number", "date", "datetime"],
  refKinds: ["reference"],
  maxCount: ["reference"],
} satisfies Record<string, readonly PendingQuestionType[]>);

type OwnField = keyof typeof OWN_FIELDS;

function fieldApplies(field: OwnField, type: PendingQuestionType): boolean {
  return (OWN_FIELDS[field] as readonly PendingQuestionType[]).includes(type);
}

function assertOptions(question: PendingQuestion, type: PendingQuestionType, limits: QuestionnaireLimits): void {
  // 别的题型带来的选项冻结时丢掉，和别的跨题型字段一样。
  if (type !== "choice") {
    return;
  }
  if (question.options.length < 1) {
    malformed(`Question ${question.index} needs at least one option.`);
  }
  if (question.options.length > limits.maxOptionsPerQuestion) {
    malformed(`Question ${question.index} may offer at most ${limits.maxOptionsPerQuestion} options.`);
  }
  for (const option of question.options) {
    if ((option.description?.length ?? 0) > limits.maxOptionDescriptionChars) {
      malformed(`An option description may not exceed ${limits.maxOptionDescriptionChars} characters.`);
    }
  }
}

function assertConstraints(question: PendingQuestion, type: PendingQuestionType, limits: QuestionnaireLimits): void {
  if (type === "text" && question.maxLength !== undefined
    && (!Number.isInteger(question.maxLength) || question.maxLength < 1 || question.maxLength > limits.maxTextChars)) {
    const range = Number.isFinite(limits.maxTextChars) ? ` from 1 to ${limits.maxTextChars}` : " of at least 1";
    malformed(`Question ${question.index}'s maxLength must be a whole number${range}.`);
  }
  if (type === "number") {
    for (const bound of [question.min, question.max]) {
      if (bound !== undefined && (typeof bound !== "number" || !Number.isFinite(bound))) {
        malformed(`Question ${question.index}'s bounds must be numbers.`);
      }
    }
  }
  if (type === "number" && question.unit !== undefined && (typeof question.unit !== "string"
    || question.unit.trim().length < 1 || question.unit.length > limits.maxUnitChars || /[\r\n]/.test(question.unit))) {
    malformed(`Question ${question.index}'s unit must be one line of 1 to ${limits.maxUnitChars} characters.`);
  }
  if (type === "date" || type === "datetime") {
    for (const bound of [question.min, question.max]) {
      if (bound !== undefined && momentOf(type, bound) === undefined) {
        malformed(`Question ${question.index}'s bounds must be written like its answers.`);
      }
    }
  }
  if (type === "number" && typeof question.min === "number" && typeof question.max === "number" && question.min > question.max) {
    malformed(`Question ${question.index}'s min is above its max.`);
  }
  if (type === "date" || type === "datetime") {
    const min = momentOf(type, question.min);
    const max = momentOf(type, question.max);
    // 两个界的偏移不一样时，按真实时刻没颠倒、按墙钟却颠倒了：不带偏移的答案按墙钟比，哪个都交不上，也算颠倒。
    if (min !== undefined && max !== undefined && (momentOrder(min, max) > 0 || min.wall > max.wall)) {
      malformed(`Question ${question.index}'s min is above its max.`);
    }
  }
  if (type === "reference") {
    const kinds = question.refKinds ?? [];
    if (kinds.length < 1 || kinds.length > limits.maxRefKinds || new Set(kinds).size !== kinds.length
      || kinds.some((kind) => typeof kind !== "string" || kind.length < 1 || kind.length > limits.maxRefKindChars)) {
      malformed(`Question ${question.index} must name 1 to ${limits.maxRefKinds} distinct kinds of object.`);
    }
    if (question.maxCount !== undefined && (question.multiple !== true || !Number.isInteger(question.maxCount)
      || question.maxCount < 1 || question.maxCount > limits.maxReferences)) {
      malformed(`Question ${question.index}'s maxCount needs multiple and must be from 1 to ${limits.maxReferences}.`);
    }
  }
}

/** 预填值用答案的那把尺量：交不上的预填冻结时丢掉——留着它，界面就会教人交错。 */
function defaultFits(question: PendingQuestion, type: PendingQuestionType, limits: QuestionnaireLimits): boolean {
  const value = question.default;
  if (value === undefined || type === "reference") {
    return false;
  }
  if (type === "choice") {
    const flaw = Array.isArray(value) ? choiceFlaw(question, { question: question.index, indexes: value }, limits) : undefined;
    return Array.isArray(value) && (flaw === undefined || flaw.reason === "required");
  }
  return !Array.isArray(value) && valueFlaw(question, value as QuestionnaireValue, limits) === undefined;
}

/** 一组题必须有界，题号、选项号、题型与约束都要自洽。 */
export function assertQuestionsAreBounded(
  questions: readonly PendingQuestion[] | undefined,
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): void {
  if (questions === undefined || questions.length < 1) {
    malformed("A questionnaire pending needs questions.");
  }
  if (questions.length > limits.maxQuestions) {
    malformed(`A questionnaire may ask at most ${limits.maxQuestions} questions.`);
  }
  const seen = new Set<number>();
  const ids = new Set<string>();
  for (const one of questions) {
    if (seen.has(one.index)) {
      malformed(`Question ${one.index} appears twice.`);
    }
    seen.add(one.index);
    if (one.type !== undefined && !isPendingQuestionType(one.type)) {
      malformed(`Question ${one.index} has an unknown type.`);
    }
    const type = questionType(one);
    if (one.id !== undefined) {
      if (!QUESTION_ID_PATTERN.test(one.id) || ids.has(one.id)) {
        malformed(`Question ${one.index}'s id must be unique and match ${QUESTION_ID_PATTERN.source} (like "deadline", "dueDate" or "repeat-count").`);
      }
      ids.add(one.id);
    }
    if ((one.help?.length ?? 0) > limits.maxHelpChars) {
      malformed(`A question's help may not exceed ${limits.maxHelpChars} characters.`);
    }
    assertOptions(one, type, limits);
    assertConstraints(one, type, limits);
  }
}

/**
 * 对象引用题能要的种类名单：1 到上限个、种类名不重复；种类名和显示名都是一行、有界。
 * App 在 Runtime 配置里给一份，开跑时也可以给这一跑自己的一份——两处同一个核法，写坏就当场失败。
 */
export function freezeReferenceKinds(
  value: readonly Readonly<{ kind: string; title: string }>[],
  fail: (detail: string) => Error,
  limits: QuestionnaireLimits = QUESTIONNAIRE_LIMITS,
): readonly Readonly<{ kind: string; title: string }>[] {
  const line = (text: unknown, max: number) => typeof text === "string" && text.trim().length > 0 && text.length <= max && !/[\r\n]/.test(text);
  if (!Array.isArray(value) || value.length < 1 || value.length > limits.maxAppRefKinds
    || !value.every((one) => one !== null && typeof one === "object" && line(one.kind, limits.maxRefKindChars) && line(one.title, limits.maxRefKindTitleChars))
    || new Set(value.map((one) => one.kind)).size !== value.length) {
    throw fail(
      `must list 1 to ${limits.maxAppRefKinds} distinct kinds, each { kind, title } of one line ` +
        `(kind at most ${limits.maxRefKindChars} characters, title at most ${limits.maxRefKindTitleChars}).`,
    );
  }
  return Object.freeze(value.map((one) => Object.freeze({ kind: one.kind, title: one.title })));
}
