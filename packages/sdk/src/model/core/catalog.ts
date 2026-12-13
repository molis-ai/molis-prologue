import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ModelProtocol } from "./types.js";
import { assertModelEndpoint, type ProtocolCapabilities } from "./adapter.js";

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
  /** HTTPS 或本机回环 HTTP URL。回环仍要在 Host 出网放行里显式打开。 */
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

/**
 * 一个精确模型现在**能不能用**。
 *
 * - `ready`：登记着，也没被停用。
 * - `missing`：目录里根本没有它。
 * - `disabled`：登记着，但被明确停用了。**和「没有」不是一回事**——
 *   一个该去打开，一个该去登记。
 * - `error`：上一次用它失败了，还没被人确认换掉。
 * - `unknown`：查不出来。**不许当成 `ready`**。
 */
export type ModelReadiness = "ready" | "missing" | "disabled" | "error" | "unknown";

export interface ModelReadinessReport {
  readonly ref: ExactRef<"model">;
  readonly readiness: ModelReadiness;
  /** 不是 `ready` 时，一句能读懂的原因。 */
  readonly why: string | undefined;
  /**
   * 已经失败之后，可以换哪些目标。
   *
   * **只是建议。** 换不换要人确认再解析——**不自动重开失败的那一次**，
   * 那会把一次失败变成一串静默重试。
   */
  readonly alternatives: readonly ExactRef<"model">[];
}

/** 连通探测的固定内容。**不接受自定义提示**，也不计入业务 token 预算。 */
export const PROBE_PROMPT = "ping";
/**
 * 探测请求的输出上限默认值（`config.model.probeMaxTokens` 盖它）。给 1 会击穿推理模型（思考也算在上限里，
 * 对方直接拒），所以给一个小而够用的数；探测只看连不连得上，不读内容。
 */
export const DEFAULT_PROBE_MAX_TOKENS = 16;

export interface ModelCatalog {
  register(input: ModelEntryInput): ModelEntry;
  list(): readonly ModelEntry[];
  /** 按精确引用或用途解析。按用途时先剔除停用的登记；**歧义就失败**，不猜「同名最新」。 */
  resolve(
    target: { readonly ref: ExactRef<"model"> } | { readonly purpose: string },
  ): ModelResolution;
  /**
   * 查一个精确模型现在能不能用。**不发网**——它读的是目录和上一次的结果。
   */
  readinessOf(ref: ExactRef<"model">): ModelReadinessReport;
  /** 停用 / 启用一个登记。停用之后 `readinessOf` 报 `disabled`。 */
  setDisabled(ref: ExactRef<"model">, disabled: boolean): void;
  /** 记下「用它失败了」。之后 `readinessOf` 报 `error` 并给出可换目标，直到一次成功的探测或 `clearFailure`。
   *
   * **记下不等于自动换。** 换要人确认再解析。
   */
  noteFailure(ref: ExactRef<"model">, why: string): void;
  /** 人确认换掉了：清掉 `error`，回到按登记算。 */
  clearFailure(ref: ExactRef<"model">): void;
  /** Read-only capabilities of the protocols assembled on this catalog/runtime. */
  protocols(): readonly ProtocolCapabilities[];
  /** Whether this catalog/runtime has an assembled adapter for `protocol`. */
  isSupportedProtocol(protocol: string): boolean;
}

function freezeProtocolCapabilities(
  speaks: ReadonlySet<string>,
  assembledProtocols?: readonly ProtocolCapabilities[],
): readonly ProtocolCapabilities[] {
  return Object.freeze(
    assembledProtocols !== undefined
      ? assembledProtocols.map((one) => Object.freeze({ ...one, supports: Object.freeze([...one.supports]) }))
      : [...speaks].map((protocol) =>
          Object.freeze({
            protocol,
            supports: Object.freeze([]),
            supportsPromptCache: false,
            supportsNativeContent: false,
            promptIncludesCache: false,
          }),
        ),
  );
}

function selectAlternatives(
  entries: ReadonlyMap<string, ModelEntry>,
  disabled: ReadonlySet<string>,
  failures: ReadonlyMap<string, string>,
  entry: ModelEntry,
): readonly ExactRef<"model">[] {
  return [...entries.values()]
    .filter(
      (one) =>
        one.ref.id !== entry.ref.id &&
        !disabled.has(one.ref.id) &&
        !failures.has(one.ref.id) &&
        one.purposes.some((purpose) => entry.purposes.includes(purpose)),
    )
    .map((one) => one.ref);
}

export function createModelCatalog(
  newId: () => string,
  /**
   * 这次装配**说得了**哪些协议。
   *
   * 由装配根按真的装上的那几条 adapter 给——**不是一份硬编码的名单**。
   * 硬编码的话，App 自带一条 adapter 装上了，目录还会说它 `unknown`：
   * 「能不能用」和「装了什么」就成了两个互不相干的答案。
   *
   * `register` 故意**不**在门口拒掉说不了的协议：目录常常是 App 从磁盘
   * 恢复的，`JSON.parse` 拦不住一条写着别的协议的行。真拒了，一行坏
   * 数据会让整份目录恢复不起来；留着，它只是一行看得见的 `unknown`。
   */
  speaks: ReadonlySet<string>,
  assembledProtocols?: readonly ProtocolCapabilities[],
): ModelCatalog {
  const entries = new Map<string, ModelEntry>();
  const capabilities = freezeProtocolCapabilities(speaks, assembledProtocols);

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

  /** 被明确停用的那些。和「没登记」分开。 */
  const disabled = new Set<string>();
  /** 上一次用它失败了，还没被人确认换掉。 */
  const failures = new Map<string, string>();

  return {
    readinessOf(ref: ExactRef<"model">): ModelReadinessReport {
      const entry = entries.get(ref.id);
      if (entry === undefined) {
        return {
          ref,
          readiness: "missing",
          why: "That model is not registered in this catalog.",
          alternatives: [],
        };
      }
      if (!speaks.has(entry.protocol)) {
        /*
         * 连它说什么话都不知道，就**答不出**能不能用。
         *
         * 排在失败和停用前面：那两个都是「这条登记本身没问题、只是
         * 现在别用」，而这条是「这个构建根本接不上它」。
         */
        return {
          ref,
          readiness: "unknown",
          why: `This build does not speak the "${entry.protocol}" protocol.`,
          alternatives: [],
        };
      }
      /*
       * 失败排在停用前面报。
       *
       * 一个既失败又被停用的登记，人最需要先知道的是「它上次挂了」——
       * 停用往往正是**因为**它挂了。
       */
      const failure = failures.get(ref.id);
      if (failure !== undefined) {
        return {
          ref,
          readiness: "error",
          why: failure,
          // 同用途的其它登记算备选。**只是建议**，换不换要人确认。
          alternatives: selectAlternatives(entries, disabled, failures, entry),
        };
      }
      if (disabled.has(ref.id)) {
        return { ref, readiness: "disabled", why: "That model was turned off.", alternatives: [] };
      }
      return { ref, readiness: "ready", why: undefined, alternatives: [] };
    },

    setDisabled(ref: ExactRef<"model">, next: boolean): void {
      if (!entries.has(ref.id)) {
        throw createPrologueError("MODEL_NOT_FOUND", "That model is not registered.");
      }
      if (next) {
        disabled.add(ref.id);
      } else {
        disabled.delete(ref.id);
      }
    },

    noteFailure(ref: ExactRef<"model">, why: string): void {
      if (!entries.has(ref.id)) {
        throw createPrologueError("MODEL_NOT_FOUND", "That model is not registered.");
      }
      failures.set(ref.id, why);
    },

    clearFailure(ref: ExactRef<"model">): void {
      failures.delete(ref.id);
    },
    protocols: () => capabilities,
    isSupportedProtocol: (protocol: string) => speaks.has(protocol),

    register(input: ModelEntryInput): ModelEntry {
      if (input.name.length < 1 || input.model.length < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A model entry needs a name and a model id.");
      }
      assertModelEndpoint(input.endpoint);
      const entry: ModelEntry = Object.freeze({ ...input, ref: Object.freeze(mintRef("model", newId())),
        purposes: Object.freeze([...input.purposes]), capabilities: Object.freeze({ ...input.capabilities }) });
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
      // 停用的不参加按用途解析：停掉一台同用途的，另一台就该是唯一答案，而不是一次「歧义」。
      const matches = [...entries.values()].filter((entry) => !disabled.has(entry.ref.id) && entry.purposes.includes(target.purpose));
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
