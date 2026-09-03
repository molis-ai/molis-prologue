import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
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

export function fingerprintIntent(input: {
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
