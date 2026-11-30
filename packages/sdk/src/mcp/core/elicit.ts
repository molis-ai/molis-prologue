import { createPrologueError } from "../../kernel/core/index.js";
import type { McpConnection } from "./connection.js";
import { redactMcpText } from "./invoke.js";

/**
 * MCP 服务器**向人**要一份有界表单。
 *
 * 不拥有：等人账本的实体形态、模型问人的工具、产品表单界面。
 *
 * 关键判断只有一条：**它复用等人账本，不是新做一套。** 另做一套的话
 * 会出现两个地方都能批准——而人只记得自己在其中一个地方点过头。
 *
 * 这不是模型问人，是**对方服务器问人**。所以答案只由人给：模型替人
 * 答等于让模型自己批准自己。结构上它也答不了——这一册产的是一笔
 * 等待，而模型手上没有回答等待的入口。
 */

/**
 * 一个字段，对应 MCP 征求里的一种基本题型。**选项在这一刻冻住**，答的时候不接受新选项。
 *
 * - `choice`：从 `options` 里选一个（对方给的 `enum`）。
 * - `boolean`：是 / 否，`options` 固定是 `"true"` / `"false"`，回给对方时还原成布尔。
 * - `text`：一段文字。
 * - `number`：一个数；`integer` 时只收整数。
 *
 * 字段数、选项数、说明长度这一层**不设上限**：一份征求整帧已经被协议层的帧长度兜住，
 * 怎么分页、怎么裁剪展示归 App。
 */
export interface ElicitField {
  readonly name: string;
  readonly prompt: string;
  readonly type: "choice" | "boolean" | "text" | "number";
  /** `choice` / `boolean` 才有；其余为空。 */
  readonly options: readonly string[];
  readonly required: boolean;
  /** `text`：对方声明的最多几个字。 */
  readonly maxLength?: number;
  /** `number`：对方声明的上下界。 */
  readonly min?: number;
  readonly max?: number;
  /** `number`：只收整数（对方写的是 `integer`）。 */
  readonly integer?: boolean;
}

export interface ElicitRequest {
  readonly why: string;
  readonly fields: readonly ElicitField[];
}

const BOOLEAN_OPTIONS: readonly string[] = Object.freeze(["true", "false"]);
const NO_OPTIONS: readonly string[] = Object.freeze([]);

const finite = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** 对方写的字段说明，脱敏后用；没写就退回字段名。 */
function promptOf(name: string, field: Readonly<Record<string, unknown>>): string {
  for (const key of ["description", "title"]) {
    const held = field[key];
    if (typeof held === "string" && held.length > 0) return redactMcpText(held);
  }
  return name;
}

/**
 * 一个属性读成一个字段。MCP 征求只许基本题型：字符串（可带 `enum`）、数、整数、布尔。
 * 别的形状**整份拒绝**——不返回半份表单，也不替对方猜它要什么。
 */
function readField(name: string, raw: unknown, required: boolean): ElicitField {
  if (typeof raw !== "object" || raw === null) {
    throw createPrologueError("MCP_ELICIT_INVALID", `Field "${name}" has no shape.`);
  }
  const field = raw as Record<string, unknown>;
  const base = { name, prompt: promptOf(name, field), required };
  if (Array.isArray(field["enum"])) {
    const options = field["enum"].filter((one): one is string => typeof one === "string");
    if (options.length === 0) {
      throw createPrologueError("MCP_ELICIT_INVALID", `Field "${name}" offers no choices.`);
    }
    return { ...base, type: "choice", options: Object.freeze(options) };
  }
  switch (field["type"]) {
    case "boolean":
      return { ...base, type: "boolean", options: BOOLEAN_OPTIONS };
    case "string": {
      const maxLength = finite(field["maxLength"]);
      return { ...base, type: "text", options: NO_OPTIONS, ...(maxLength === undefined ? {} : { maxLength }) };
    }
    case "number":
    case "integer": {
      const min = finite(field["minimum"]);
      const max = finite(field["maximum"]);
      return {
        ...base,
        type: "number",
        options: NO_OPTIONS,
        ...(field["type"] === "integer" ? { integer: true } : {}),
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
      };
    }
    default:
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `Field "${name}" is not a string, number, integer, boolean or a closed set of choices; the whole elicitation was declined.`,
      );
  }
}

/**
 * 把对方发来的那一份读成表单。
 *
 * 认 MCP 标准的全部基本题型（见 `ElicitField`）；读不成的整份拒绝，不返回半份表单。
 */
export function readElicitRequest(params: unknown): ElicitRequest {
  if (typeof params !== "object" || params === null) {
    throw createPrologueError("MCP_ELICIT_INVALID", "That elicitation had no parameters.");
  }
  const record = params as Record<string, unknown>;
  /*
   * **对方的话要脱敏。**
   *
   * 这段说明会进等人账本、会显示给人看。它是外部服务写的，而外部
   * 服务的文本里带上路径、密钥、整段堆栈是常事——那几样不该因为
   * 「它只是一句说明」就一路进到界面和账上。
   */
  const raw = typeof record["message"] === "string" ? record["message"] : undefined;
  const why = raw === undefined ? undefined : redactMcpText(raw);
  if (why === undefined || why.length === 0) {
    /*
     * **没有说明就不问人。**
     *
     * 一个只有字段名的表单，人无从判断自己在答什么——而答完那份东西
     * 会回到一个外部服务手里。
     */
    throw createPrologueError(
      "MCP_ELICIT_INVALID",
      "That elicitation did not say what it is asking for; a form with no explanation is not something to put in front of a person.",
    );
  }

  const schema = record["requestedSchema"];
  const properties =
    typeof schema === "object" && schema !== null
      ? (schema as { properties?: unknown }).properties
      : undefined;
  if (typeof properties !== "object" || properties === null) {
    throw createPrologueError("MCP_ELICIT_INVALID", "That elicitation had no requested schema.");
  }
  const required = new Set(
    Array.isArray((schema as { required?: unknown }).required)
      ? ((schema as { required: unknown[] }).required.filter(
          (one) => typeof one === "string",
        ) as string[])
      : [],
  );

  const entries = Object.entries(properties as Record<string, unknown>);
  if (entries.length === 0) {
    throw createPrologueError("MCP_ELICIT_INVALID", "That elicitation asked for no fields.");
  }
  const fields = entries.map(([name, raw]) => readField(name, raw, required.has(name)));
  return { why, fields: Object.freeze(fields) };
}

/**
 * 对方在一条没有征求能力的连接上发起。**拒绝。**
 *
 * 握手时它没说自己会这个，跑起来又发了——不该给它这个便利。一条
 * 「我支持哪些」说了不算的连接，快照就没有意义了。
 */
export function assertMayElicit(
  connection: McpConnection,
  capabilities: { readonly elicitation?: boolean } | undefined,
): void {
  if (capabilities?.elicitation !== true) {
    throw createPrologueError(
      "MCP_ELICIT_UNSUPPORTED",
      `The connection "${connection.id}" did not declare elicitation at handshake; it cannot start asking a person now.`,
    );
  }
}

/** 一道题进等人账本时的形状（等人账本 `questionnaire` 那一形态认得的那几样）。 */
export interface ElicitPendingQuestion {
  readonly index: number;
  readonly prompt: string;
  readonly options: readonly { readonly index: number; readonly label: string }[];
  /**
   * 选择题：收不收「其他」。枚举与是 / 否转出的题总是 `false`：对方要的是封闭集合里的一个值，「其他」回不过去，
   * 收下就是悄悄丢掉人的回答（等人账本的选择题默认收「其他」）。
   */
  readonly allowOther?: boolean;
  /** 不写就是选择题。 */
  readonly type?: "text" | "number";
  readonly required: boolean;
  readonly maxLength?: number;
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

/**
 * 一份征求变成**一笔等待**。
 *
 * 用的是 `questionnaire` 那一形态——**同一个实体、同一套终态**。这是
 * 这一册最要紧的一句：不新建第二套审批。选择与是 / 否是选择题，文字与数是对应题型；
 * 必填照对方说的。
 *
 * `ttlMs` 不给（或不是有限数）就永不过期，和别的等待一致。
 */
export function elicitToPending(request: ElicitRequest, ttlMs?: number): {
  readonly kind: "questionnaire";
  readonly why: string;
  readonly questions: readonly ElicitPendingQuestion[];
  readonly ttlMs?: number;
} {
  return {
    kind: "questionnaire",
    why: request.why,
    questions: Object.freeze(request.fields.map(pendingQuestionOf)),
    ...(ttlMs === undefined || !Number.isFinite(ttlMs) ? {} : { ttlMs }),
  };
}

function pendingQuestionOf(field: ElicitField, at: number): ElicitPendingQuestion {
  const base = { index: at, prompt: `${field.name}: ${field.prompt}`, required: field.required };
  if (field.type === "choice" || field.type === "boolean") {
    return { ...base, options: Object.freeze(field.options.map((label, index) => ({ index, label }))), allowOther: false };
  }
  if (field.type === "text") {
    return {
      ...base,
      type: "text",
      options: Object.freeze([]),
      ...(field.maxLength === undefined ? {} : { maxLength: field.maxLength }),
    };
  }
  return {
    ...base,
    type: "number",
    options: Object.freeze([]),
    ...(field.integer === true ? { integer: true } : {}),
    ...(field.min === undefined ? {} : { min: field.min }),
    ...(field.max === undefined ? {} : { max: field.max }),
  };
}

/** 回给对方的那一份。三种收场，**和别的等待一致**。 */
export type ElicitReply =
  | { readonly action: "accept"; readonly content: Readonly<Record<string, string | number | boolean>> }
  | { readonly action: "decline" }
  | { readonly action: "cancel" };

/** 一道题答出来的样子：选择题给冻住的那个标签，文字 / 数题给值（等人账本取出来的那一份）。 */
export interface ElicitPick {
  readonly question: number;
  readonly labels: readonly string[];
  readonly value?: unknown;
}

/** 一道题的答案还原成回给对方的值。没答（选填题留空）是 `undefined`。 */
function answerOf(field: ElicitField, pick: ElicitPick): string | number | boolean | undefined {
  if (field.type === "choice" || field.type === "boolean") {
    const label = pick.labels[0];
    if (label === undefined) return undefined;
    // 冻住那份里没有的值不回：那不是人选的。
    if (!field.options.includes(label)) {
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `Field "${field.name}" came back with a value that was not one of its choices.`,
      );
    }
    return field.type === "boolean" ? label === "true" : label;
  }
  if (pick.value === undefined || pick.value === null) return undefined;
  const value = field.type === "text"
    ? (typeof pick.value === "string" ? pick.value : undefined)
    : finite(pick.value);
  if (value === undefined || (field.integer === true && !Number.isInteger(value))) {
    throw createPrologueError(
      "MCP_ELICIT_INVALID",
      `Field "${field.name}" came back with a value that does not fit it.`,
    );
  }
  return value;
}

/**
 * 人答完之后，回给对方什么。
 *
 * **选择题的值来自冻住的那份选项**，不是人送过来的字符串——否则一个改过的
 * 界面可以送回一个从没出现过的答案，而服务端会以为那是人选的。
 */
export function elicitReplyFrom(request: ElicitRequest, picked: readonly ElicitPick[]): ElicitReply {
  const content: Record<string, string | number | boolean> = {};
  for (const one of picked) {
    const field = request.fields[one.question];
    if (field === undefined) {
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `There is no field ${one.question} in that elicitation.`,
      );
    }
    const value = answerOf(field, one);
    if (value !== undefined) content[field.name] = value;
  }
  const missing = request.fields.filter(
    (field) => field.required && content[field.name] === undefined,
  );
  if (missing.length > 0) {
    throw createPrologueError(
      "MCP_ELICIT_INVALID",
      `That elicitation still needs ${missing.map((one) => `"${one.name}"`).join(", ")}.`,
    );
  }
  return { action: "accept", content: Object.freeze(content) };
}

/** 把回复包成一条 JSON-RPC 答复。**用对方那一笔的 id**（字符串或数字，原样带回）。 */
export function elicitResponse(id: string | number, reply: ElicitReply): Readonly<Record<string, unknown>> {
  return { jsonrpc: "2.0", id, result: reply };
}

/** 对方发来的那一笔长什么样。**只认这一个方法名**；id 按 JSON-RPC 可以是字符串或数字。 */
export function isElicitRequest(
  frame: unknown,
): frame is { readonly id: string | number; readonly method: "elicitation/create"; readonly params: unknown } {
  if (typeof frame !== "object" || frame === null) return false;
  const id = (frame as { id?: unknown }).id;
  return (
    (frame as { method?: unknown }).method === "elicitation/create" &&
    (typeof id === "number" || typeof id === "string")
  );
}
