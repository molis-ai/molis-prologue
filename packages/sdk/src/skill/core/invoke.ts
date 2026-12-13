import {
  createPrologueError,
  fingerprintText,
  stableStringify,
  type ExactRef,
} from "../../kernel/core/index.js";
import { validateAgainst, type JsonSchema } from "../../model/core/index.js";
import type { SkillRegistry } from "./definition.js";

/**
 * 在当前会话里展开，还是派一个隔离子任务。
 *
 * - `inline`：注入当前会话，**仍受本 Run 冻住的权限约束**。
 * - `fork`：派生子任务，独立上下文，**只回摘要和引用**。
 */
export type SkillInvocationMode = "inline" | "fork";

export interface SkillIntent {
  readonly skillRef: ExactRef<"skill">;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly mode: SkillInvocationMode;
  /**
   * 内容指纹。
   *
   * **接受之前要再核一次。** 用户改了参数再点执行，旧意图必须失效——
   * 否则批的是一份，跑的是另一份。
   */
  readonly fingerprint: string;
  /** 这次真正开放的工具名单。**权限岛**：清单 ∩ 父亲 ∩ Host，只收窄。 */
  readonly tools: readonly string[];
}

/** 这一次是谁点的：人点名、模型自己选、还是派生的方法。**三处同一道权限岛。** */
export type SkillInvocationSource = "person" | "model" | "derived";

export interface SkillReceipt {
  readonly skillRef: ExactRef<"skill">;
  /** 这一次跑的那份定义（正文、配方、参数形状…）的内容指纹。只留最新版，审计靠它对上是哪一份。 */
  readonly contentFingerprint: string;
  readonly mode: SkillInvocationMode;
  /** 谁点的。 */
  readonly source: SkillInvocationSource;
  /** **做了什么，就记什么**：失败不记成功，停在中途就说停在中途。 */
  readonly status: "succeeded" | "failed";
  /** 为什么选中这一份（选择器给的原文）。人点名的没有这一项。 */
  readonly selectionReason?: string;
  /** 这次实际用掉的工具调用数。内联展开时这一轮还没跑完，可不给。 */
  readonly usage?: { readonly toolCalls: number };
  /** `fork` 时只有这个。**子任务全文不进父亲消息。** */
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
}

/** 稳定序列化：键排序，同一份参数永远同一个指纹。 */
function fingerprintIntent(input: {
  readonly skillRef: ExactRef<"skill">;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly mode: SkillInvocationMode;
}): string {
  return fingerprintText(
    `${input.skillRef.id}|${input.mode}|${stableStringify(input.parameters)}`,
  );
}

export interface PrepareInput {
  readonly registry: SkillRegistry;
  readonly skillRef: ExactRef<"skill">;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly mode: SkillInvocationMode;
  /** 谁点的。不给就是模型自己（工具调用的默认来源）。 */
  readonly source?: SkillInvocationSource;
  /** 父亲这一次冻住的工具名单。**权限岛只能是它的子集。** */
  readonly parentTools: readonly string[];
  /** Host 这台机器上真有的工具。 */
  readonly hostTools: readonly string[];
  /** 已经配好的密钥类别。缺的要在**准备阶段**就说，不到对话里去要。 */
  readonly configuredCredentials?: readonly string[];
}

/**
 * 准备一次调用意图。
 *
 * **零副作用。** 它只算「如果真做，会用哪些工具、指纹是多少」。
 */
export function prepareSkillIntent(input: PrepareInput): SkillIntent {
  const skill = input.registry.resolve(input.skillRef);
  const manifest = skill.manifest;

  // 缺密钥：**返回需要先配置**，不在对话里向人要密钥，也不把网关
  // 总密钥透传。
  const needs = manifest.needsCredentials ?? [];
  const have = new Set(input.configuredCredentials ?? []);
  const missing = needs.filter((kind) => !have.has(kind));
  if (missing.length > 0) {
    throw createPrologueError(
      "SKILL_CREDENTIAL_MISSING",
      `Skill "${manifest.id}" needs these credentials configured first: ${missing.join(", ")}. ` +
        "Configure them in the app; they are never requested in the conversation.",
    );
  }

  /*
   * 权限岛：**求交，只收窄**。清单里写了但这一跑没有的，就是不给——
   * 不报错，也不扩权。每一件工具真正调用时仍各自过门。
   */
  const parent = new Set(input.parentTools);
  const host = new Set(input.hostTools);
  const tools = manifest.tools.filter((name) => parent.has(name) && host.has(name));

  return {
    skillRef: input.skillRef,
    parameters: input.parameters,
    mode: input.mode,
    fingerprint: fingerprintIntent(input),
    tools,
  };
}

/**
 * 接受之前复验。
 *
 * 指纹变了就失败。**这是「用户改了参数再点执行」唯一的拦法**——
 * 不核就等于拿旧批准跑新内容。
 */
export function assertIntentUnchanged(intent: SkillIntent): void {
  const now = fingerprintIntent({
    skillRef: intent.skillRef,
    parameters: intent.parameters,
    mode: intent.mode,
  });
  if (now !== intent.fingerprint) {
    throw createPrologueError(
      "SKILL_FINGERPRINT_CHANGED",
      "That skill intent changed after it was prepared; it was not executed.",
    );
  }
}

/** No implicit body cutoff. The App or pack may opt into a length budget. */
export const DEFAULT_MAX_SKILL_BODY_CHARS = Infinity;

/**
 * 把参数填进正文。
 *
 * 认两种占位：`$ARGUMENTS` 是整份参数（JSON），`${name}` / `$name` 是其中
 * 一个。**字符串原样填**（不套引号）；其余值按 JSON 字面量填。
 *
 * **只有 schema 声明过的名字才是占位。** 正文里其余的 `$HOME`、`$PATH`、
 * `$BUILD_DIR` 原样留着——模型多传一个同名键改写不了它们。没有 schema（或
 * schema 没写 `properties`）时只认 `$ARGUMENTS`。
 *
 * 填出来的正文在 `inline` 时以工具结果（数据）回到模型手里；在 `fork` 时
 * 它是子任务的指令——所以上面那条「只认声明过的名字」守的正是这一处。
 * 填进来的字改不了这一次开着哪些工具，真正的门在权限岛和副作用链上。
 */
export function fillSkillBody(input: {
  readonly body: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  /** 参数形状。给了就先校验，**不过就不填**；不给就不校验。 */
  readonly schema?: JsonSchema;
  /** 正文最长多少字。装配根按 `config.skill.maxBodyChars` 发下来；不给就不限。 */
  readonly maxBodyChars?: number;
}): string {
  if (input.body.trim().length === 0) {
    throw createPrologueError(
      "SKILL_BODY_MISSING",
      "That skill has no body; there is nothing to run.",
    );
  }
  const limit = input.maxBodyChars ?? DEFAULT_MAX_SKILL_BODY_CHARS;
  const check = (size: number) => {
    if (size > limit) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `This skill body exceeds config.skill.maxBodyChars (${limit}).`);
    }
  };
  check(input.body.length);
  if (input.schema !== undefined) {
    const bad = validateAgainst(input.parameters, input.schema);
    if (bad.length > 0) {
      // **全部违规一起报**：一条一条试出来要来回好几次。
      throw createPrologueError(
        "SKILL_PARAMETERS_INVALID",
        `These parameters do not match the skill's schema: ${bad
          .map((one) => `${one.path} ${one.why}`)
          .join("; ")}`,
      );
    }
  }

  if (!input.body.includes("$")) return input.body;
  const literal = (value: unknown): string => typeof value === "string" ? value : JSON.stringify(value) ?? "null";
  /*
   * 声明了 `properties`：没声明的键整个丢掉，不进占位、也不进 `$ARGUMENTS`。
   * 没声明：`$ARGUMENTS` 带整份参数，但没有一个 `$name` 占位。
   */
  const declared = declaredNames(input.schema);
  const kept = declared === undefined
    ? input.parameters
    : Object.fromEntries(Object.entries(input.parameters).filter(([name]) => declared.has(name)));
  const names = declared === undefined ? [] : Object.keys(kept);
  const values = new Map<string, string>(names.map((name) => [name, literal(kept[name])]));
  let argumentsLiteral: string | undefined;
  const escapedNames = [...names]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const alternates = [
    "\\$ARGUMENTS",
    ...escapedNames.flatMap((escaped) => [`\\$\\{${escaped}\\}`, `\\$${escaped}(?![A-Za-z0-9_])`]),
  ];
  const tokenPattern = new RegExp(alternates.join("|"), "g");
  let length = 0;
  let cursor = 0;
  const filled = input.body.replace(tokenPattern, (match, offset: number) => {
    const key = match.startsWith("${") ? match.slice(2, -1) : match.slice(1);
    const value = match === "$ARGUMENTS" ? (argumentsLiteral ??= JSON.stringify(kept)) : values.get(key) ?? match;
    length += offset - cursor + value.length;
    check(length);
    cursor = offset + match.length;
    return value;
  });
  check(filled.length);
  return filled;
}

/** schema 里声明过的参数名；没有 `properties` 时是 `undefined`（只认 `$ARGUMENTS`）。 */
function declaredNames(schema: JsonSchema | undefined): ReadonlySet<string> | undefined {
  const properties = schema?.properties;
  return properties === undefined ? undefined : new Set(Object.keys(properties));
}
