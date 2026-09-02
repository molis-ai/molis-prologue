import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ModelProtocol } from "./types.js";

/**
 * 一条模型登记。**能干什么要明说**——「支持结构化输出」这类东西
 * 不能靠品牌名猜，猜错了会在发出前一刻才炸。
 */
export interface ModelCapabilities {
  readonly structuredOutput: boolean;
  readonly promptCache: boolean;
  readonly tools: boolean;
}

export interface ModelEntryInput {
  readonly name: string;
  readonly protocol: ModelProtocol;
  /** 完整的 HTTPS URL。本机回环要在出网放行里显式打开。 */
  readonly endpoint: string;
  /** Provider 侧的 model 标识。 */
  readonly model: string;
  /** 这条登记声称能干的用途，例如 `coding`。 */
  readonly purposes: readonly string[];
  readonly capabilities: ModelCapabilities;
}

export interface ModelEntry extends ModelEntryInput {
  readonly ref: ExactRef<"model">;
}

/**
 * 解析回执。**不可改**：这次到底用了哪个模型、哪些能力、哪套协议。
 * StartInput 和 Character 只能提供精确引用或用途，不能在解析之后再改它。
 */
export interface ModelResolution {
  readonly ref: ExactRef<"model">;
  readonly protocol: ModelProtocol;
  readonly endpoint: string;
  readonly model: string;
  readonly capabilities: ModelCapabilities;
  /** 这次是按引用还是按用途解出来的。 */
  readonly resolvedBy: "reference" | "purpose";
}

export interface ModelCatalog {
  register(input: ModelEntryInput): ModelEntry;
  list(): readonly ModelEntry[];
  /** 按精确引用或用途解析。**歧义就失败**，不猜「同名最新」。 */
  resolve(
    target: { readonly ref: ExactRef<"model"> } | { readonly purpose: string },
  ): ModelResolution;
}

export function createModelCatalog(newId: () => string): ModelCatalog {
  const entries = new Map<string, ModelEntry>();

  const freeze = (entry: ModelEntry, resolvedBy: ModelResolution["resolvedBy"]): ModelResolution =>
    // 冻住成一份平的回执：拿到它之后改不了来源那条登记。
    Object.freeze({
      ref: entry.ref,
      protocol: entry.protocol,
      endpoint: entry.endpoint,
      model: entry.model,
      capabilities: Object.freeze({ ...entry.capabilities }),
      resolvedBy,
    });

  return {
    register(input: ModelEntryInput): ModelEntry {
      if (input.name.length < 1 || input.model.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A model entry needs a name and a model id.");
      }
      if (!/^https:\/\//.test(input.endpoint) && !/^http:\/\/(localhost|127\.)/.test(input.endpoint)) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "A model endpoint must be an https URL (or explicit loopback).",
        );
      }
      const entry: ModelEntry = { ...input, ref: mintRef("model", newId()) };
      entries.set(entry.ref.id, entry);
      return entry;
    },

    list(): readonly ModelEntry[] {
      return [...entries.values()];
    },

    resolve(target): ModelResolution {
      if ("ref" in target) {
        const held = entries.get(target.ref.id);
        if (held === undefined) {
          throw createPrologueError("MODEL_NOT_FOUND", "That model reference is not in the catalog.");
        }
        return freeze(held, "reference");
      }
      const matches = [...entries.values()].filter((entry) => entry.purposes.includes(target.purpose));
      if (matches.length === 0) {
        throw createPrologueError(
          "MODEL_NOT_FOUND",
          `No model in the catalog claims the "${target.purpose}" purpose.`,
        );
      }
      if (matches.length > 1) {
        // 两个都声称能干这件事——解析失败，不悄悄挑一个。
        throw createPrologueError(
          "MODEL_PURPOSE_AMBIGUOUS",
          `${matches.length} models claim the "${target.purpose}" purpose; name one explicitly.`,
        );
      }
      return freeze(matches[0] as ModelEntry, "purpose");
    },
  };
}
