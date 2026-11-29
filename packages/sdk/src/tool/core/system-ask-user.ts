/**
 * **`ask-user` 的带题型参数**：App 开了哪几种题型、哪几种对象引用，模型看到的说明和 schema 就只写那几种。
 *
 * 蓝图本身仍在系统工具闭集（`system.ts`）里；这里只拼它随装配变化的那一份参数。
 */
import { QUESTION_ID_PATTERN, type PendingQuestionType } from "../../effect-policy/core/index.js";

export const TYPED_ASK_USER_DESCRIPTION =
  "Ask the person a bounded question and wait for the answer. To collect what one task needs, " +
  "ask the questions together in one call; ask only what changes the result.";

/** 每种题型一句话：只把 App 渲染得了的那几种告诉模型。 */
const QUESTION_TYPE_HINTS: Readonly<Record<PendingQuestionType, string>> = Object.freeze({
  choice: "choice (default): pick from options",
  text: "text: a short or multiline answer",
  number: "number: a number within min/max",
  date: "date: YYYY-MM-DD",
  datetime: "datetime: ISO 8601 with a time zone offset",
  reference: "reference: the person picks objects of the kinds in refKinds from the app; never list candidates or ids yourself",
});

function refKindsParameter(kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined): Record<string, unknown> {
  return kinds === undefined
    ? { type: "array", items: { type: "string" }, description: "reference only. Which kinds of object, in the app's words." }
    : { type: "array", items: { type: "string", enum: kinds.map((one) => one.kind) },
      description: `reference only. Which kinds of object: ${kinds.map((one) => `${one.kind} (${one.title})`).join(", ")}.` };
}

/**
 * 这一跑自己的种类名单写进 `ask-user` 的参数：只换 `refKinds` 那一项，别的原样。
 * 参数里没有 `refKinds`（App 没开对象引用题）就原样返回——名单不会凭空加出题型。
 */
export function askUserParametersForKinds(
  parameters: Readonly<Record<string, unknown>>,
  kinds: readonly Readonly<{ kind: string; title: string }>[],
): Readonly<Record<string, unknown>> {
  const questions = (parameters["properties"] as Record<string, unknown> | undefined)?.["questions"] as Record<string, unknown> | undefined;
  const items = questions?.["items"] as Record<string, unknown> | undefined;
  const properties = items?.["properties"] as Record<string, unknown> | undefined;
  if (questions === undefined || items === undefined || properties === undefined || properties["refKinds"] === undefined) {
    return parameters;
  }
  return Object.freeze({
    ...parameters,
    properties: { ...(parameters["properties"] as Record<string, unknown>),
      questions: { ...questions, items: { ...items, properties: { ...properties, refKinds: refKindsParameter(kinds) } } } },
  });
}

/**
 * 带类型的 `ask-user` 参数。只列 App 声明过的题型和它们用得上的约束——
 * 模型看不见的题型它就不会用，用了也会当场失败（见 `parseAskUserQuestions`）。
 */
export function typedAskUserParameters(types: readonly PendingQuestionType[], kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined): Record<string, unknown> {
  const has = (type: PendingQuestionType): boolean => types.includes(type);
  const properties: Record<string, unknown> = {
    prompt: { type: "string", description: "The question to show." },
    // The pattern is the one the questionnaire check uses, so what the model is told is what is accepted.
    id: {
      type: "string",
      description: `A short stable name to read the answer by, like "deadline" or "repeat_count". It must match ${QUESTION_ID_PATTERN.source}, and no two questions may share one.`,
    },
    type: { type: "string", enum: [...types], description: types.map((type) => QUESTION_TYPE_HINTS[type]).join("; ") + "." },
    required: { type: "boolean", description: "Default true. Set false when the person may leave it empty." },
    help: { type: "string", description: "One line on what to fill in and why." },
    options: {
      type: "array",
      description: "choice only. Frozen choices; the answer is taken from these labels.",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          description: { type: "string", description: "How this choice differs. For the recommended one, say why." },
          recommended: { type: "boolean", description: "Your recommendation. It is not a choice: the person still picks." },
          default: { type: "boolean", description: "Prefill this choice in the form. Not an answer." },
        },
        required: ["label"],
        additionalProperties: false,
      },
    },
    multiple: { type: "boolean", description: "Allow more than one choice" + (has("reference") ? " or object" : "") + ". Default false." },
    allowOther: { type: "boolean", description: "choice only. Allow a free-text other. Default false." },
  };
  if (has("text") || has("number") || has("date") || has("datetime")) {
    properties.default = { type: "string", description: "Prefill for text, number, date or datetime questions. Not an answer." };
  }
  if (has("text")) {
    properties.multiline = { type: "boolean", description: "text only. Allow line breaks." };
    properties.maxLength = { type: "integer", description: "text only. At most 2000." };
  }
  if (has("number") || has("date") || has("datetime")) {
    properties.min = { type: "string", description: "Lowest allowed answer, written like an answer." };
    properties.max = { type: "string", description: "Highest allowed answer, written like an answer." };
  }
  if (has("number")) {
    properties.integer = { type: "boolean", description: "number only. Whole numbers only." };
    properties.unit = { type: "string", description: "number only. The unit the answer is in, as you would say it (e.g. minutes). Shown beside the field; the answer is still a plain number." };
  }
  if (has("reference")) {
    // App 列了种类就只许这几个名字，说明里写着每类是什么；没列就是 App 的说法，模型自己写。
    properties.refKinds = refKindsParameter(kinds);
    properties.maxCount = { type: "integer", description: "reference with multiple only. At most this many objects." };
  }
  return {
    type: "object",
    properties: {
      why: { type: "string", description: "What is being asked and why." },
      about: { type: "string", description: "Optional: the id of an input you have read that this question is about. Input ids come from the app (the runtime does not show them to you); leave it out if you were given none. An input you have not read is an error and nothing is asked." },
      questions: {
        type: "array",
        description: "Optional bounded questionnaire. Omit to ask free text.",
        items: { type: "object", properties, required: ["prompt"], additionalProperties: false },
      },
    },
    required: ["why"],
    additionalProperties: false,
  };
}
