import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 要不要对方给结构，以及怎么要。
 *
 * - `none`：普通文本。**不做校验，也不偷偷塞 schema 进提示**——
 *   调用方说了不要结构，那提示里就不该冒出一份 schema。
 * - `native`：对方按 schema 出。协议不支持就**发出前失败**。
 * - `local`：照常要文本，拿回来自己按 schema 验。
 *
 * `native` 那一档**不许降级成 `local`**。降级之后调用方拿到的是
 * 「求求它照这个格式」，而它以为拿到的是保证——两者在出事那天差别
 * 很大，而在不出事的那些天看不出差别。
 */
export type StructuredMode = "none" | "native" | "local";

export interface StructuredRequest {
  readonly mode: StructuredMode;
  /** `native` 和 `local` 必须给。`none` 不接受。 */
  readonly schema?: JsonSchema;
  /** 给协议用的名字。有的协议要求 schema 带个名。 */
  readonly name?: string;
}

/**
 * 支持的 schema 子集。
 *
 * **窄，而且列得出来**：一份完整的 JSON Schema 实现（`$ref`、`allOf`、
 * 正则 `pattern`）会把这里变成一个小型解释器，而这一册要的只是
 * 「拿回来的东西对不对得上」。用不了的关键字**明确拒**，不是当它不存在
 * ——静默忽略一条 `pattern`，调用方会以为验过了。
 */
export interface JsonSchema {
  readonly type: "object" | "array" | "string" | "number" | "integer" | "boolean";
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly items?: JsonSchema;
  readonly enum?: readonly (string | number | boolean)[];
  readonly additionalProperties?: boolean;
}

const KNOWN_KEYWORDS = [
  "type",
  "properties",
  "required",
  "items",
  "enum",
  "additionalProperties",
  // 说明性的，带着不影响判定。
  "description",
  "title",
] as const;

/**
 * 这份 schema 用不用得了。
 *
 * 在**发出之前**问一次：验不了的 schema 要在这里说清楚，而不是等
 * 结果回来才发现「其实那条约束一直没生效」。
 */
export function assertSchemaSupported(schema: JsonSchema, at = "$"): void {
  const seen = Object.keys(schema as unknown as Record<string, unknown>);
  const unknown = seen.filter((key) => !(KNOWN_KEYWORDS as readonly string[]).includes(key));
  if (unknown.length > 0) {
    throw createPrologueError(
      "MODEL_STRUCTURED_UNSUPPORTED",
      `The schema at ${at} uses keywords this build cannot check: ${unknown.sort().join(", ")}.`,
    );
  }
  for (const [name, child] of Object.entries(schema.properties ?? {})) {
    assertSchemaSupported(child, `${at}.${name}`);
  }
  if (schema.items !== undefined) {
    assertSchemaSupported(schema.items, `${at}[]`);
  }
}

/** 一条验不过。**带字段路径，不带正文全文。** */
export interface SchemaViolation {
  /** 出问题的那个字段，`$.bullets[0].title` 这种写法。 */
  readonly path: string;
  readonly why: string;
}

/**
 * 按 schema 验一份已经解析出来的值。
 *
 * 返回**全部**违规，不是第一条：调用方要修的是一份结构，一条一条
 * 试出来要来回好几次。
 */
export function validateAgainst(value: unknown, schema: JsonSchema, at = "$"): readonly SchemaViolation[] {
  const bad: SchemaViolation[] = [];

  if (schema.enum !== undefined) {
    if (!schema.enum.includes(value as string | number | boolean)) {
      bad.push({ path: at, why: `must be one of ${schema.enum.map(String).join(", ")}` });
    }
    return Object.freeze(bad);
  }

  const actual = kindOf(value);
  if (!matchesType(actual, schema.type, value)) {
    // **只说类型，不抄正文。** 正文可能带着密钥或者一整页网页。
    bad.push({ path: at, why: `must be ${schema.type}, got ${actual}` });
    return Object.freeze(bad);
  }

  if (schema.type === "object") {
    const object = value as Record<string, unknown>;
    for (const name of schema.required ?? []) {
      if (object[name] === undefined) {
        bad.push({ path: `${at}.${name}`, why: "is required" });
      }
    }
    for (const [name, child] of Object.entries(schema.properties ?? {})) {
      if (object[name] !== undefined) {
        bad.push(...validateAgainst(object[name], child, `${at}.${name}`));
      }
    }
    if (schema.additionalProperties === false) {
      const allowed = Object.keys(schema.properties ?? {});
      for (const name of Object.keys(object)) {
        if (!allowed.includes(name)) {
          bad.push({ path: `${at}.${name}`, why: "is not in the schema" });
        }
      }
    }
  }

  if (schema.type === "array" && schema.items !== undefined) {
    (value as readonly unknown[]).forEach((one, index) => {
      bad.push(...validateAgainst(one, schema.items as JsonSchema, `${at}[${index}]`));
    });
  }

  return Object.freeze(bad);
}

function kindOf(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return typeof value;
}

function matchesType(actual: string, wanted: JsonSchema["type"], value: unknown): boolean {
  // `integer` 是 `number` 的一种，但反过来不成立——一个 `1.5` 不该
  // 悄悄通过一条要整数的约束。**只比 JS 类型是不够的**：`typeof 1.5`
  // 就是 `"number"`。
  if (wanted === "integer") {
    return actual === "number" && Number.isInteger(value);
  }
  return actual === wanted;
}

/**
 * 拿回文本，按 `local` 那一档验。
 *
 * 解析不出来也是**这次失败**，不是「大概对」——一份验不过的结构和
 * 一份没验的结构，对调用方来说是同一种东西：不能用。
 */
export function checkLocalStructure(
  text: string,
  schema: JsonSchema,
): { readonly value: unknown } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw createPrologueError(
      "MODEL_STRUCTURED_INVALID",
      "The model's answer is not JSON, so it cannot be checked against the schema.",
    );
  }
  const violations = validateAgainst(parsed, schema);
  if (violations.length > 0) {
    throw createPrologueError(
      "MODEL_STRUCTURED_INVALID",
      // **带字段路径，不带正文全文。** 正文可能很长，也可能带着不该
      // 出现在日志里的东西。
      `The model's answer does not match the schema: ${violations
        .map((one) => `${one.path} ${one.why}`)
        .join("; ")}.`,
    );
  }
  return { value: parsed };
}

/**
 * 发出之前把这一档核一遍。
 *
 * `native` 在不支持的协议上**发出前失败，出网次数为零**——降级成
 * 提示工程会让调用方以为拿到的是保证。
 */
export function assertStructuredSupported(
  request: StructuredRequest,
  supportsNative: boolean,
): void {
  if (request.mode === "none") {
    if (request.schema !== undefined) {
      throw createPrologueError(
        "MODEL_STRUCTURED_UNSUPPORTED",
        'A "none" structured request must not carry a schema; nothing would check it.',
      );
    }
    return;
  }
  if (request.schema === undefined) {
    throw createPrologueError(
      "MODEL_STRUCTURED_UNSUPPORTED",
      `A "${request.mode}" structured request needs a schema.`,
    );
  }
  assertSchemaSupported(request.schema);
  if (request.mode === "native" && !supportsNative) {
    throw createPrologueError(
      "MODEL_STRUCTURED_UNSUPPORTED",
      "This protocol has no native structured output; nothing was sent. " +
        'Ask for "local" if a checked-after-the-fact answer is good enough.',
    );
  }
}
