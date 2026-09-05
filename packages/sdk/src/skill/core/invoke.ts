import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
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
  /** 这次真正开放的工具名单。**权限岛**：⊆ 父亲 ∩ Host ∩ 策略。 */
  readonly tools: readonly string[];
}

export interface SkillReceipt {
  readonly skillRef: ExactRef<"skill">;
  readonly mode: SkillInvocationMode;
  /** `fork` 时只有这个。**子任务全文不进父亲消息。** */
  readonly summary: string;
  readonly refs: readonly ExactRef<"resource">[];
}

/** 稳定序列化：键排序，同一份参数永远同一个指纹。 */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, held]) => held !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${stableStringify(held)}`).join(",")}}`;
}

function fingerprintIntent(input: {
  readonly skillRef: ExactRef<"skill">;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly mode: SkillInvocationMode;
}): string {
  const text = `${input.skillRef.id}|${input.mode}|${stableStringify(input.parameters)}`;
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export interface PrepareInput {
  readonly registry: SkillRegistry;
  readonly skillRef: ExactRef<"skill">;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly mode: SkillInvocationMode;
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

  // 权限岛：**求交，只收窄**。清单里写了但父亲没有的，给不出。
  const parent = new Set(input.parentTools);
  const host = new Set(input.hostTools);
  const tools = manifest.tools.filter((name) => parent.has(name) && host.has(name));

  // 清单要的比给得出的多，是**扩权尝试**，不是「尽力给一部分」。
  const denied = manifest.tools.filter((name) => !parent.has(name) || !host.has(name));
  if (denied.length > 0) {
    throw createPrologueError(
      "SKILL_PERMISSION_ESCALATION",
      `Skill "${manifest.id}" asks for tools this run cannot grant: ${denied.join(", ")}. ` +
        "A skill may be as narrow as its parent, never wider.",
    );
  }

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

/** 正文最长多少字。**有界**——一份 Skill 不是一本手册。 */
export const MAX_SKILL_BODY_CHARS = 20_000;

/**
 * 把已校验的参数填进正文。
 *
 * 认两种占位：`$ARGUMENTS` 是整份参数，`${name}` / `$name` 是其中一个。
 *
 * **值一律按 JSON 字面量填，不按原样拼。**
 *
 * 正文是 Skill 作者写的**指令**，而参数是模型这一轮临时给的。原样拼
 * 进去，一个带换行的参数就能在正文里另起一行，读起来和作者写的那几行
 * 一模一样——「照着做」和「有人塞了一句」从此分不开。填成 JSON 字面量
 * 之后，换行、引号都被转义，那一段**只能待在它该待的位置上**。
 *
 * **这不是一道安全门。** 它挡的是「看不出来」，不是「做不到」：模型
 * 仍然可能照着引号里的字去做。真正的门在权限岛和副作用链上——填进来
 * 的字改不了这一次开着哪些工具。这一条和 `context/screening` 是同一
 * 个立场：**看得见不等于批准了**。
 */
export function fillSkillBody(input: {
  readonly body: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  /** 参数形状。给了就先校验，**不过就不填**。 */
  readonly schema?: JsonSchema;
}): string {
  if (input.body.trim().length === 0) {
    throw createPrologueError(
      "SKILL_BODY_MISSING",
      "That skill has no body; there is nothing to run.",
    );
  }
  if (input.body.length > MAX_SKILL_BODY_CHARS) {
    throw createPrologueError(
      "SKILL_BODY_MISSING",
      `A skill body may not exceed ${MAX_SKILL_BODY_CHARS} characters.`,
    );
  }
  const names = Object.keys(input.parameters);
  if (input.schema === undefined) {
    /*
     * **没有 schema 就不许带参数。**
     *
     * 「已校验的参数」是这一册的要求；没有形状可校验时，唯一诚实的
     * 做法是不收——收下再填等于把一段没人核过的字塞进指令里。
     */
    if (names.length > 0) {
      throw createPrologueError(
        "SKILL_PARAMETERS_INVALID",
        "That skill declares no parameter schema, so it takes no parameters.",
      );
    }
  } else {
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

  const literal = (value: unknown): string => JSON.stringify(value) ?? "null";
  let filled = input.body.replaceAll("$ARGUMENTS", literal(input.parameters));
  for (const name of names) {
    const value = literal(input.parameters[name]);
    // `${name}` 先换：它更明确，而且 `$name` 的规则会把它切坏。
    filled = filled.replaceAll(`\${${name}}`, value);
    // `$name` 只在后面不是标识符字符时才算——`$path` 不该把 `$pathname`
    // 也换掉。
    filled = filled.replace(
      new RegExp(`\\$${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "g"),
      () => value,
    );
  }
  return filled;
}
