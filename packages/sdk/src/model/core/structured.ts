import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 要不要对方给结构，以及怎么要。
 *
 * - `none`：普通文本。**不做校验，也不偷偷塞 schema 进提示**——
 *   调用方说了不要结构，带来的 `schema` 一律忽略。
 * - `native`：对方按 schema 出。协议不支持就**发出前失败**。
 * - `local`：照常要文本，拿回来自己按 schema 验（整份 ```` ```json ```` 围栏先剥掉）。
 * - `auto`：协议支持原生就走原生，不支持就走 `local`——调用方不必预先知道厂商能力。
 *
 * `native` 那一档**不许降级成 `local`**：明说要原生保证的调用方，拿到的不能是事后检查。
 * 要「能原生就原生」的，用 `auto`。
 */
export type StructuredMode = "none" | "native" | "local" | "auto";

export interface StructuredRequest {
  readonly mode: StructuredMode;
  /** `native`、`local`、`auto` 必须给。`none` 忽略它。 */
  readonly schema?: JsonSchema;
  /** 给协议用的名字。有的协议要求 schema 带个名。 */
  readonly name?: string;
  /**
   * 原生那一档要不要让对方走严格模式（OpenAI `json_schema.strict`）。默认 `false`：
   * 严格模式只收一份受限的 schema 子集，标准 JSON Schema 照原样交出去更不容易被对方拒。
   */
  readonly strict?: boolean;
}

/**
 * 一份标准 JSON Schema。
 *
 * 下面列出的是本地验得了的那几项；其余关键字（`pattern`、`format`、`$ref`、`oneOf`、注解……）
 * **照原样透传**给原生那一档，本地验时跳过，不当作 schema 写错了。
 */
type SchemaType = "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
export interface JsonSchema {
  readonly type?: SchemaType | readonly SchemaType[];
  readonly anyOf?: readonly JsonSchema[];
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly items?: JsonSchema;
  readonly enum?: readonly (string | number | boolean | null)[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly description?: string;
  readonly title?: string;
  readonly $schema?: string;
  readonly [keyword: string]: unknown;
}

/** 递归下限：只防一份被喂成无限深的 schema 把栈打穿，不是业务限制。 */
const MAX_SCHEMA_DEPTH = 64;

/**
 * 这份 schema 交不交得出去。
 *
 * 只拒**真坏**的：不是对象，或者嵌套深到要打穿栈。认不得的关键字不拒——
 * 那是标准 JSON Schema 的一部分，原生那一档照原样交给对方。
 */
export function assertSchemaSupported(schema: JsonSchema, at = "$", depth = 0): void {
  if (!isPlainSchema(schema) || depth > MAX_SCHEMA_DEPTH) {
    throw createPrologueError("MODEL_STRUCTURED_UNSUPPORTED", `The schema at ${at} is malformed or exceeds supported nesting.`);
  }
  for (const [index, child] of schemaList(schema.anyOf).entries()) assertSchemaSupported(child, `${at}.anyOf[${index}]`, depth + 1);
  for (const [name, child] of Object.entries(schemaMap(schema.properties))) assertSchemaSupported(child, `${at}.${name}`, depth + 1);
  if (isPlainSchema(schema.items)) assertSchemaSupported(schema.items, `${at}[]`, depth + 1);
}

function isPlainSchema(value: unknown): value is JsonSchema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function schemaList(value: unknown): readonly JsonSchema[] {
  return Array.isArray(value) ? value.filter(isPlainSchema) : [];
}

function schemaMap(value: unknown): Readonly<Record<string, JsonSchema>> {
  if (!isPlainSchema(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, JsonSchema] => isPlainSchema(entry[1])));
}

const SCHEMA_TYPES: ReadonlySet<string> = new Set(["object", "array", "string", "number", "integer", "boolean", "null"]);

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

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value as string | number | boolean)) {
      bad.push({ path: at, why: `must be one of ${schema.enum.map(String).join(", ")}` });
    }
  }

  const alternatives = schemaList(schema.anyOf);
  if (alternatives.length > 0 && !alternatives.some(child => validateAgainst(value, child, at).length === 0)) {
    bad.push({ path: at, why: "must match one of the declared alternatives" });
  }

  const actual = kindOf(value);
  // 认不得的类型名不判：那是对方的扩展，本地验不了也不算违规。
  const types = (schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type])
    .filter((type): type is SchemaType => typeof type === "string" && SCHEMA_TYPES.has(type));
  if (types.length && !types.some(type => matchesType(actual, type, value))) {
    // **只说类型，不抄正文。** 正文可能带着密钥或者一整页网页。
    bad.push({ path: at, why: `must be ${types.join(" or ")}, got ${actual}` });
    return Object.freeze(bad);
  }

  if (actual === "object") {
    const object = value as Record<string, unknown>;
    const required = Array.isArray(schema.required) ? schema.required.filter((name): name is string => typeof name === "string") : [];
    for (const name of required) {
      if (object[name] === undefined) {
        bad.push({ path: `${at}.${name}`, why: "is required" });
      }
    }
    // 没声明的键不判：宽容读取，调用方只取它认识的字段。
    for (const [name, child] of Object.entries(schemaMap(schema.properties))) {
      if (object[name] !== undefined) {
        bad.push(...validateAgainst(object[name], child, `${at}.${name}`));
      }
    }
  }

  if (typeof value === "string") {
    const length = Array.from(value).length;
    if (typeof schema.minLength === "number" && length < schema.minLength) bad.push({ path: at, why: `must have at least ${schema.minLength} characters` });
    if (typeof schema.maxLength === "number" && length > schema.maxLength) bad.push({ path: at, why: `must have at most ${schema.maxLength} characters` });
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) bad.push({ path: at, why: "must be a finite number" });
    if (typeof schema.minimum === "number" && value < schema.minimum) bad.push({ path: at, why: `must be at least ${schema.minimum}` });
    if (typeof schema.maximum === "number" && value > schema.maximum) bad.push({ path: at, why: `must be at most ${schema.maximum}` });
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) bad.push({ path: at, why: `must have at least ${schema.minItems} items` });
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) bad.push({ path: at, why: `must have at most ${schema.maxItems} items` });
    const items = schema.items;
    if (isPlainSchema(items)) value.forEach((one, index) => bad.push(...validateAgainst(one, items, `${at}[${index}]`)));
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

function matchesType(actual: string, wanted: SchemaType, value: unknown): boolean {
  // `integer` 是 `number` 的一种，但反过来不成立——一个 `1.5` 不该
  // 悄悄通过一条要整数的约束。**只比 JS 类型是不够的**：`typeof 1.5`
  // 就是 `"number"`。
  if (wanted === "integer") {
    return actual === "number" && Number.isInteger(value);
  }
  return actual === wanted;
}

export type JsonOutput = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

/** Syntax only. Whole-response code fences require explicit opt-in; domain validation stays with the caller. */
export function decodeJsonOutput(text: string, options: { readonly allowCodeFence?: boolean } = {}): JsonOutput {
  const trimmed = text.trim();
  const fenced = options.allowCodeFence ? /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed) : null;
  try { return { ok: true, value: JSON.parse(fenced?.[1] ?? trimmed) as unknown }; }
  catch { return { ok: false }; }
}

/**
 * 拿回文本，按 `local` 那一档验。整份裹在 ```` ```json ```` 围栏里的先剥掉再解析。
 *
 * 解析不出来也是**这次失败**，不是「大概对」——一份验不过的结构和
 * 一份没验的结构，对调用方来说是同一种东西：不能用。
 */
export function checkLocalStructure(
  text: string,
  schema: JsonSchema,
): { readonly value: unknown } {
  const decoded = decodeJsonOutput(text, { allowCodeFence: true });
  if (!decoded.ok) {
    throw createPrologueError(
      "MODEL_STRUCTURED_INVALID",
      "The model's answer is not JSON, so it cannot be checked against the schema.",
    );
  }
  const parsed = decoded.value;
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
 * `native` 在不支持的协议上**发出前失败，出网次数为零**——明说要原生保证的调用方
 * 不能拿到事后检查。`auto` 在哪条协议上都成立。`none` 不看 schema。
 */
export function assertStructuredSupported(
  request: StructuredRequest,
  supportsNative: boolean,
): void {
  if (request.mode === "none") {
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
        'Ask for "auto" or "local" if a checked-after-the-fact answer is good enough.',
    );
  }
}
