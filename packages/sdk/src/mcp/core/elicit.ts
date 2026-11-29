import { createPrologueError } from "../../kernel/core/index.js";
import type { McpConnection } from "./connection.js";
import { redactMcpError } from "./invoke.js";
import type { JsonRpcRequest } from "./protocol.js";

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
 * 一份征求的上界。
 *
 * **这不是旋钮。** 它挡的是「一个服务端一次甩出五十个字段」——那不是
 * 在问人，那是把人当成一个填表机器。
 */
export const ELICIT_LIMITS = Object.freeze({
  maxFields: 10,
  maxOptionsPerField: 20,
  maxPromptChars: 500,
});

/** 一个字段。**枚举的选项在这一刻冻住**，答的时候不接受新选项。 */
export interface ElicitField {
  readonly name: string;
  readonly prompt: string;
  readonly options: readonly string[];
  readonly required: boolean;
}

export interface ElicitRequest {
  readonly why: string;
  readonly fields: readonly ElicitField[];
}

/**
 * 把对方发来的那一份读成有界表单。
 *
 * **只收枚举字段。** 自由文本这一版不接：一个自由文本字段的值会原样
 * 回到服务端，而它是人当场敲的——先把「选一个」这条路走通，比先开一
 * 个什么都能填的口子稳妥。读不成的整份拒绝，不返回半份表单。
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
  const why = raw === undefined ? undefined : redactMcpError(raw);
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
  if (raw !== undefined && raw.length > ELICIT_LIMITS.maxPromptChars) {
    throw createPrologueError(
      "MCP_ELICIT_INVALID",
      `That elicitation's message is ${raw.length} characters; the limit is ${ELICIT_LIMITS.maxPromptChars}.`,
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
  if (entries.length > ELICIT_LIMITS.maxFields) {
    throw createPrologueError(
      "MCP_ELICIT_INVALID",
      `That elicitation asks for ${entries.length} fields; the limit is ${ELICIT_LIMITS.maxFields}.`,
    );
  }

  const fields: ElicitField[] = [];
  for (const [name, raw] of entries) {
    if (typeof raw !== "object" || raw === null) {
      throw createPrologueError("MCP_ELICIT_INVALID", `Field "${name}" has no shape.`);
    }
    const field = raw as Record<string, unknown>;
    const options = Array.isArray(field["enum"])
      ? field["enum"].filter((one): one is string => typeof one === "string")
      : [];
    if (options.length === 0) {
      /*
       * **只收枚举。**
       *
       * 这一条挡的不是恶意，是形态：一个自由文本框答完会原样回到服务
       * 端，而我们这一版还没有替人核对那段文字的地方。整份拒绝比留一
       * 个半开的口子清楚。
       */
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `Field "${name}" is not a closed set of choices; this build only puts multiple-choice elicitations in front of a person.`,
      );
    }
    if (options.length > ELICIT_LIMITS.maxOptionsPerField) {
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `Field "${name}" offers ${options.length} choices; the limit is ${ELICIT_LIMITS.maxOptionsPerField}.`,
      );
    }
    fields.push({
      name,
      // 字段说明同样是对方写的，同样要脱。
      prompt:
        typeof field["description"] === "string" ? redactMcpError(field["description"]) : name,
      options: Object.freeze(options),
      required: required.has(name),
    });
  }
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

/**
 * 一份征求变成**一笔等待**。
 *
 * 用的是 `questionnaire` 那一形态——**同一个实体、同一套终态**。这是
 * 这一册最要紧的一句：不新建第二套审批。
 */
/** `ttlMs` 不给（或不是有限数）就永不过期，和别的等待一致。 */
export function elicitToPending(request: ElicitRequest, ttlMs?: number): {
  readonly kind: "questionnaire";
  readonly why: string;
  readonly questions: readonly {
    readonly index: number;
    readonly prompt: string;
    readonly options: readonly { readonly index: number; readonly label: string }[];
  }[];
  readonly ttlMs?: number;
} {
  return {
    kind: "questionnaire",
    why: request.why,
    questions: Object.freeze(
      request.fields.map((field, at) => ({
        index: at,
        prompt: `${field.name}: ${field.prompt}`,
        options: Object.freeze(
          field.options.map((label, index) => ({ index, label })),
        ),
      })),
    ),
    ...(ttlMs === undefined || !Number.isFinite(ttlMs) ? {} : { ttlMs }),
  };
}

/** 回给对方的那一份。三种收场，**和别的等待一致**。 */
export type ElicitReply =
  | { readonly action: "accept"; readonly content: Readonly<Record<string, string>> }
  | { readonly action: "decline" }
  | { readonly action: "cancel" };

/**
 * 人答完之后，回给对方什么。
 *
 * **值来自冻住的那份选项**，不是人送过来的字符串——否则一个改过的
 * 界面可以送回一个从没出现过的答案，而服务端会以为那是人选的。
 */
export function elicitReplyFrom(
  request: ElicitRequest,
  picked: readonly { readonly question: number; readonly labels: readonly string[] }[],
): ElicitReply {
  const content: Record<string, string> = {};
  for (const one of picked) {
    const field = request.fields[one.question];
    if (field === undefined) {
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `There is no field ${one.question} in that elicitation.`,
      );
    }
    const label = one.labels[0];
    // 冻住那份里没有的值不回：那不是人选的。
    if (label === undefined || !field.options.includes(label)) {
      throw createPrologueError(
        "MCP_ELICIT_INVALID",
        `Field "${field.name}" came back with a value that was not one of its choices.`,
      );
    }
    content[field.name] = label;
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

/** 把回复包成一条 JSON-RPC 答复。**用对方那一笔的 id。** */
export function elicitResponse(id: number, reply: ElicitReply): Readonly<Record<string, unknown>> {
  return { jsonrpc: "2.0", id, result: reply };
}

/** 对方发来的那一笔长什么样。**只认这一个方法名。** */
export function isElicitRequest(frame: unknown): frame is JsonRpcRequest & { params: unknown } {
  return (
    typeof frame === "object" &&
    frame !== null &&
    (frame as { method?: unknown }).method === "elicitation/create" &&
    typeof (frame as { id?: unknown }).id === "number"
  );
}
