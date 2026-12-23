import { createPrologueError } from "../../kernel/core/index.js";
import { withToolPreviews } from "./tool-generation.js";
import { isLoopbackHost } from "../../host/core/index.js";
import { assertStructuredSupported, type StructuredRequest } from "./structured.js";
import type {
  ModelAuthScheme,
  ModelEvent,
  ModelMessage,
  ModelTarget,
  ModelProtocol,
  NativeContentBlock,
  StreamParser,
  SystemZone,
  ToolCall,
  ToolSpec,
  WireMessage,
} from "./types.js";

/** Input shape only. Host separately enforces channel, loopback and target permissions. */
export function assertModelEndpoint(endpoint: unknown): asserts endpoint is string {
  if (typeof endpoint === "string") {
    try {
      const url = new URL(endpoint);
      if (url.protocol === "https:" || url.protocol === "http:" && isLoopbackHost(url.hostname)) return;
    } catch { /* Report a stable error without echoing the target. */ }
  }
  throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A model endpoint must be an https URL or a loopback http URL; network permission is checked separately.");
}

/**
 * 一次调用可以拧的旋钮。
 *
 * 这份名单是**闭集**：协议 adapter 只能声明支持其中哪几个，不能自造一个
 * 新旋钮悄悄塞进请求体。想加旋钮就得先改这里，改这里就会被两个 adapter
 * 的声明和这份文档一起看见。
 */
export type ModelKnob =
  | "temperature"
  | "maxOutputTokens"
  | "toolChoice"
  | "parallelToolCalls"
  /** 原生结构化输出。**没声明就是不支持**，`native` 那一档发出前失败。 */
  | "structuredOutput"
  /**
   * 显式思考档。闭集是 `adaptive` / `disabled` / `{ type: "enabled", budgetTokens }`。
   * **没声明就是不支持**，设置后发出前失败，不按模型名或地址自动开。
   */
  | "thinking"
  /**
   * 只能明说「别想」的协议：`thinking` 收 `disabled`，开的那两档照旧发出前失败。
   *
   * 声明了 `thinking` 的协议已经包含它，不用再声明。
   */
  | "thinkingOff"
  /**
   * 推理力度。闭集见 `REASONING_EFFORTS`。
   *
   * **没声明就是不支持**，设置后发出前失败。SDK 不按模型名猜哪一档
   * 合法：对方不认的档位由对方拒，这边不删也不换一档再发。
   */
  | "reasoningEffort"
  /**
   * 流式请求里显式要对方回传用量（例如 OpenAI `stream_options.include_usage`）。
   * **默认不发**（opt-in），避免不认 `stream_options` 的兼容端点直接报错。
   */
  | "reasoningReplay"
  | "reasoningSummary"
  | "compactThresholdTokens"
  /** 每轮会变的系统指令能不能排在对话后面。见 `ModelParams.dynamicSystem`。 */
  | "dynamicSystem"
  | "includeUsage";

export const ALL_KNOBS: readonly ModelKnob[] = [
  "temperature",
  "maxOutputTokens",
  "toolChoice",
  "parallelToolCalls",
  "structuredOutput",
  "thinking",
  "thinkingOff",
  "reasoningEffort",
  "includeUsage",
  "reasoningReplay",
  "reasoningSummary",
  "compactThresholdTokens",
  "dynamicSystem",
];

/**
 * 推理力度的闭集。
 *
 * 五档是 2026 年两条协议线上的交集：Anthropic Messages API 与 MiniMax 的
 * Anthropic 兼容端点放在 `output_config.effort`，OpenAI 兼容线是顶层
 * `reasoning_effort`。某一家不认其中一档（OpenAI 本家没有 `max`）是那一家
 * 的事，由它拒；这里不按品牌收窄闭集。
 */
export const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/** 给定预算的思考档。`budgetTokens` 是正整数；夹到对方下限由协议 adapter 做。 */
export interface ThinkingBudget {
  readonly type: "enabled";
  readonly budgetTokens: number;
}

/** 调用方拧的旋钮。**没给就是没拧**，不是「用默认值再替你发一个」。 */
export interface ModelParams {
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly toolChoice?: "auto" | "required" | "none";
  readonly parallelToolCalls?: boolean;
  /**
   * 这次要不要结构。**不给就是 `none`**——不给的时候提示里不该冒出
   * 一份 schema。
   */
  readonly structured?: StructuredRequest;
  /**
   * 显式思考档。**没给就不发这个字段**——省略不是默认开，也不是默认关
   * 之后再替你写一个 `disabled`。
   *
   * `{ type: "enabled", budgetTokens }` 是给定思考预算的那一档（Claude 3.7 / 4 与多数
   * Anthropic 兼容网关只认这一形）。协议 adapter 负责把它和输出上限协调到对方收得下：
   * 预算低于对方下限就夹到下限，输出上限不大于预算就往上让出回答的余量。
   *
   * `disabled` 给省略时自己会想的服务用。认不认由那个模型定（同一家也有收到就报错的），
   * 所以它只对本次目标有效，不带给备选或换过去的模型。
   */
  readonly thinking?: "adaptive" | "disabled" | ThinkingBudget;
  /**
   * 推理力度。**没给就不发这个字段**——省略不是默认某一档。
   *
   * 和 `thinking` 是两个旋钮：一个说开不开，一个说开了想多深。两样在
   * Anthropic 线上可以同时给，组合起来什么效果由对方定，这里不替调用方判。
   */
  readonly reasoningEffort?: ReasoningEffort;
  /**
   * Opt-in streaming usage reporting (e.g. OpenAI `stream_options.include_usage: true`).
   * Omitted or `false` sends nothing, preserving compatibility with gateways that reject `stream_options`.
   */
  readonly includeUsage?: boolean;
  /** Explicitly private reasoning_content. True replays on same-target tool turns, false discards it. */
  readonly reasoningReplay?: boolean;
  /** Request a presentation summary, never the private reasoning stream. */
  readonly reasoningSummary?: "auto" | "concise" | "detailed";
  /** Opt into server-side compaction on endpoints supporting it. */
  readonly compactThresholdTokens?: number;
  /**
   * Where the instructions that change from run to run (`zone: "dynamic"`) go. Left out, they follow the static ones, ahead
   * of the conversation. `"before-task"` puts them after the recorded conversation, right before this run's task.
   *
   * A service that caches by exact prefix then keeps hitting on everything said before: with them in front, one changed
   * word there makes every new run read the whole conversation again at full price. Opt-in, because some chat templates
   * refuse a system message that is not the first; it holds for this run's own target only, never for a fallback or a
   * model it switches to.
   */
  readonly dynamicSystem?: "before-task";
}

/**
 * 默认档那一份允许写 `undefined`：配置解析出来的值本来就可能是「没配」，
 * 而 `ModelParams` 上「没给」只能靠不写这个键。合并时 `undefined` 会被剥掉。
 */
export type ModelParamDefaults = { readonly [K in keyof ModelParams]?: ModelParams[K] | undefined };

/**
 * 显式盖默认。
 *
 * 装配根拿会话冻住的配置当 `defaults`，调用方这一次给的当 `params`。
 * 两边值为 `undefined` 的键都不算数——「我没意见」不能把另一边的真值
 * 盖成没有。合出来的那份和调用方直接写全一样，走同一条预检。
 */
export function withParamDefaults(
  defaults: ModelParamDefaults | undefined,
  params: ModelParams | undefined,
): ModelParams {
  const merged: Record<string, unknown> = {};
  for (const source of [defaults, params]) {
    if (source === undefined) continue;
    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined) merged[key] = value;
    }
  }
  return merged as ModelParams;
}

/**
 * 已经过完血缘核对、可以进请求体的附件。
 * **这里只有占位串和类型，没有字节**——字节由 Host 在派出那一刻替进去。
 */
export function sameNativeTarget(left: ModelTarget, right: ModelTarget): boolean {
  return left.protocol === right.protocol && left.endpoint === right.endpoint && left.model === right.model &&
    left.credentialRef?.id === right.credentialRef?.id && left.credentialRef?.revision === right.credentialRef?.revision;
}

/** Target-bound options never travel to a fallback endpoint or a switched model. */
export function paramsForTarget(start: ModelTarget & { readonly params?: ModelParams }, target: ModelTarget): ModelParams {
  const params = start.params ?? {};
  if (sameNativeTarget(start, target)) return params;
  const { reasoningReplay: _replay, reasoningSummary: _summary, compactThresholdTokens: _compact, dynamicSystem: _place, thinking, ...rest } = params;
  // Whether a model takes an explicit "off" is known only for the one it was chosen for; others may refuse the field.
  const portable: ModelParams = thinking === undefined || thinking === "disabled" ? rest : { ...rest, thinking };
  // A model switch cannot turn private data into a presentation stream.
  return _replay !== undefined && start.protocol === target.protocol ? { ...portable, reasoningReplay: false } : portable;
}

export interface WireAttachment {
  readonly placeholder: string;
  readonly mediaType: string;
}

/** 这次要不要带缓存字段。由 `decidePromptCache` 算出来。 */
export interface WireCache {
  readonly useCache: boolean;
  /** Summary tail must not displace the parent's last cache breakpoint. Counted before protocol grouping. */
  readonly parentThrough?: number;
}

export interface WireRequest {
  readonly body: Uint8Array;
  readonly authScheme: ModelAuthScheme;
  readonly extraHeaders: Readonly<Record<string, string>>;
  readonly parser: StreamParser;
}

/**
 * 一个协议一个窄 adapter。
 *
 * **这是插件缝**：换协议就是换一份 adapter，不改 Session、不改 Agent 循环。
 * 但 adapter 只负责「这个协议的线怎么走」——它决定不了要不要出网、
 * 密钥怎么注入、这次调用准不准发，那些在它上游已经定了。
 */
export interface ProtocolAdapter {
  readonly protocol: ModelProtocol;
  readonly authScheme: ModelAuthScheme;
  /** 这个协议真正支持的旋钮。**没列的就是不支持**。 */
  readonly supports: readonly ModelKnob[];
  /**
   * 这条协议线支不支持提示缓存。
   *
   * **`undefined` 是「探不出来」，按不支持算**——四态里 `undetermined`
   * 一律按缺处理，这里也一样。
   */
  readonly supportsDeferredTools?: boolean;
  readonly supportsPromptCache: boolean | undefined;
  /**
   * Whether reported `input` tokens on this protocol already include `cacheRead` tokens
   * (`true` for OpenAI `prompt_tokens`, `false` for Anthropic `input_tokens`).
   */
  readonly promptIncludesCache?: boolean;
  extraHeaders(): Readonly<Record<string, string>>;
  /**
   * 这一次规范名到线上名的映射。**只负责名字**，不改消息、不改参数。
   *
   * 不给就维持现有行为：线上名就是规范名。内置适配器自己提供；自定义
   * 适配器即使用了同一个 protocol 字符串，也不会被套进内置格式。
   */
  mapToolNames?(names: readonly string[]): ReadonlyMap<string, string>;
  /**
   * 下一轮能不能把已结束的原生响应块原样送回去。
   *
   * **没声明就是不能。** 不能把思考块改成普通文字迁到别的协议，
   * 也不能靠换一个同名 adapter 偷偷开通。
   */
  readonly supportsNativeContent?: boolean;
  buildBody(input: {
    readonly model: string;
    readonly messages: readonly ModelMessage[];
    readonly params: ModelParams;
    readonly tools?: readonly ToolSpec[];
    readonly transcript?: readonly WireMessage[];
    readonly attachments?: readonly WireAttachment[];
    readonly cache?: WireCache;
  }): Uint8Array;
  createParser(emit: (event: ModelEvent) => void, params?: ModelParams): StreamParser;
}

export type SelectAdapter = (protocol: ModelProtocol) => ProtocolAdapter;

/**
 * Read-only capability summary of a model protocol adapter.
 *
 * Lets consumers inspect built-in or runtime-assembled protocols without
 * building a synthetic adapter registry or catching probe exceptions.
 */
export interface ProtocolCapabilities {
  readonly protocol: ModelProtocol;
  readonly supports: readonly ModelKnob[];
  readonly supportsDeferredTools?: boolean;
  readonly supportsPromptCache: boolean;
  readonly supportsNativeContent: boolean;
  readonly promptIncludesCache: boolean;
}

export function protocolCapabilitiesOf(adapter: ProtocolAdapter): ProtocolCapabilities {
  return Object.freeze({
    protocol: adapter.protocol,
    supports: Object.freeze([...adapter.supports]),
    ...(adapter.supportsDeferredTools && { supportsDeferredTools: true }),
    supportsPromptCache: adapter.supportsPromptCache === true,
    supportsNativeContent: adapter.supportsNativeContent === true,
    promptIncludesCache: adapter.promptIncludesCache === true,
  });
}

/**
 * The cache zone a message actually has. `zone` only means something on a `system` message: there `"dynamic"` is
 * dynamic and anything else is static. On a `user` or `assistant` message it is ignored (113-7 `A-11`): it never
 * moves the text into a system block, so data stays data and the role alone decides trust.
 */
export function systemZoneOf(role: string, zone: unknown): SystemZone | undefined {
  if (role !== "system" || zone === undefined) return undefined;
  return zone === "dynamic" ? "dynamic" : "static";
}

/** One message as every adapter (built-in or App-supplied) sees it: `zone` only on `system`, unknown values as static. */
function zonedMessage(message: ModelMessage): ModelMessage {
  const zone = systemZoneOf(message.role, message.zone);
  if (zone === message.zone) return message;
  return { role: message.role, text: message.text, ...(zone === undefined ? {} : { zone }) };
}

/** The same rule on a wire transcript's text entries; tool and native entries pass through. */
function zonedWireMessage(message: WireMessage): WireMessage {
  if (message.kind !== "text") return message;
  const zone = systemZoneOf(message.role, message.zone);
  if (zone === message.zone) return message;
  return {
    kind: "text",
    role: message.role,
    text: message.text,
    ...(zone === undefined ? {} : { zone }),
    ...(message.attachHere === true ? { attachHere: true as const } : {}),
  };
}

function withAdapterUsageSemantics(
  emit: (event: ModelEvent) => void,
  promptIncludesCache: boolean | undefined,
): (event: ModelEvent) => void {
  if (promptIncludesCache === undefined) return emit;
  return (event) => {
    if (event.type === "usage") {
      if (promptIncludesCache && event.receipt.promptIncludesCache !== true) {
        emit({ ...event, receipt: { ...event.receipt, promptIncludesCache: true } });
        return;
      }
      if (!promptIncludesCache && event.receipt.promptIncludesCache !== undefined) {
        const { promptIncludesCache: _dropped, ...rest } = event.receipt;
        emit({ ...event, receipt: rest });
        return;
      }
    }
    emit(event);
  };
}

/**
 * 按协议名取 adapter。名单是装配时给定的，取不到就失败——
 * **不回落到某个「差不多的」协议**。
 */
export function createAdapterRegistry<T extends { readonly protocol: string }>(
  adapters: readonly T[],
  kind = "",
): (protocol: string) => T {
  const byProtocol = new Map<string, T>();
  const label = kind ? kind + " " : "";
  for (const adapter of adapters) {
    if (byProtocol.has(adapter.protocol)) {
      // 两份实现抢同一个协议名，取到哪份要看装配顺序——那是不确定的。
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `Two ${label}adapters both claim the protocol "${adapter.protocol}".`,
      );
    }
    byProtocol.set(adapter.protocol, adapter);
  }
  return (protocol) => {
    const held = byProtocol.get(protocol);
    if (held === undefined) {
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `No ${label}adapter is assembled for the protocol "${String(protocol)}".`,
      );
    }
    return held;
  };
}

const KNOB_KEYS: Readonly<Record<ModelKnob, keyof ModelParams>> = {
  temperature: "temperature",
  maxOutputTokens: "maxOutputTokens",
  toolChoice: "toolChoice",
  parallelToolCalls: "parallelToolCalls",
  structuredOutput: "structured",
  thinking: "thinking",
  thinkingOff: "thinking",
  reasoningEffort: "reasoningEffort",
  reasoningReplay: "reasoningReplay",
  reasoningSummary: "reasoningSummary",
  compactThresholdTokens: "compactThresholdTokens",
  dynamicSystem: "dynamicSystem",
  includeUsage: "includeUsage",
};

function isThinkingValue(value: unknown): boolean {
  if (value === "adaptive" || value === "disabled") return true;
  if (typeof value !== "object" || value === null) return false;
  const { type, budgetTokens } = value as { type?: unknown; budgetTokens?: unknown };
  return type === "enabled" && Number.isSafeInteger(budgetTokens) && (budgetTokens as number) > 0;
}
const REASONING_EFFORT_VALUES: ReadonlySet<string> = new Set(REASONING_EFFORTS);

/**
 * 发出前核参数。**不支持就失败，不删字段、不静默降级。**
 *
 * 悄悄删掉一个不支持的 `temperature` 会让调用方以为自己调低了随机性，
 * 而实际上模型在按默认值跑——回执和现实对不上，比直接失败更坏。
 */
export function assertParamsSupported(adapter: Pick<ProtocolAdapter, "protocol" | "supports">, params: ModelParams): void {
  /*
   * 结构化**不按普通旋钮判**。
   *
   * 三档里只有 `native` 需要协议支持：`local` 是「照常要文本，拿回来
   * 自己验」，在哪条协议上都成立；`none` 更是什么也不要。按普通旋钮
   * 判的话，一条 `local` 请求会在不支持原生的协议上被拒——而它本来
   * 就没打算用原生。
   */
  if (params.structured !== undefined) {
    assertStructuredSupported(params.structured, adapter.supports.includes("structuredOutput"));
  }
  const unsupported = ALL_KNOBS.filter(
    (knob) =>
      knob !== "structuredOutput" &&
      // Reported as `thinking`, the parameter the caller set.
      knob !== "thinkingOff" &&
      params[KNOB_KEYS[knob]] !== undefined &&
      !adapter.supports.includes(knob) &&
      !(knob === "thinking" && params.thinking === "disabled" && adapter.supports.includes("thinkingOff")),
  );
  if (unsupported.length > 0) {
    throw createPrologueError(
      "MODEL_PARAM_UNSUPPORTED",
      `The ${adapter.protocol} protocol does not support: ${unsupported.join(", ")}. ` +
        "The request was not sent; nothing was dropped to make it fit.",
    );
  }
  if (params.thinking !== undefined && !isThinkingValue(params.thinking)) {
    throw createPrologueError(
      "MODEL_PARAM_UNSUPPORTED",
      'thinking must be adaptive, disabled, or { type: "enabled", budgetTokens } with a positive integer. The request was not sent.',
    );
  }
  if (
    params.reasoningEffort !== undefined &&
    !REASONING_EFFORT_VALUES.has(params.reasoningEffort as string)
  ) {
    throw createPrologueError(
      "MODEL_PARAM_UNSUPPORTED",
      `reasoningEffort must be one of ${REASONING_EFFORTS.join(", ")}. The request was not sent.`,
    );
  }
  if (params.reasoningReplay !== undefined && typeof params.reasoningReplay !== "boolean") {
    throw createPrologueError("MODEL_PARAM_UNSUPPORTED", "reasoningReplay must be a boolean.");
  }
  if (params.reasoningSummary !== undefined && !["auto", "concise", "detailed"].includes(params.reasoningSummary)) {
    throw createPrologueError("MODEL_PARAM_UNSUPPORTED", "reasoningSummary must be auto, concise or detailed.");
  }
  if (params.compactThresholdTokens !== undefined && (!Number.isSafeInteger(params.compactThresholdTokens) || params.compactThresholdTokens <= 0)) {
    throw createPrologueError("MODEL_PARAM_UNSUPPORTED", "compactThresholdTokens must be a positive integer.");
  }
  if (params.dynamicSystem !== undefined && params.dynamicSystem !== "before-task") {
    throw createPrologueError("MODEL_PARAM_UNSUPPORTED", "dynamicSystem must be before-task.");
  }
  if (params.includeUsage !== undefined && typeof params.includeUsage !== "boolean") {
    throw createPrologueError(
      "MODEL_PARAM_UNSUPPORTED",
      "includeUsage must be a boolean. The request was not sent.",
    );
  }
}

/**
 * 组一次线上请求：先核旋钮，再组体。任一步不过都不出网。
 *
 * **不在这边卡请求体积。** 一次请求收不收得下是对方的事（各家上限不同、还在变），超了由对方 413 拒、
 * Host 带状态码交回；花多少由 Run 的 token 预算和上下文窗口那两道管，不靠一个写死的字节数。
 */
export function prepareWire(
  adapter: ProtocolAdapter,
  input: {
    readonly model: string;
    readonly messages: readonly ModelMessage[];
    readonly params: ModelParams;
    readonly tools?: readonly ToolSpec[];
    /**
     * 这次请求只列了名字、不带形状的工具（延后的那几个，名字在 `find-tools` 的说明里）。不进线上的 `tools`，
     * 但模型照名字调用照收：名字映射和核对都算上它们。
     */
    readonly listedTools?: readonly string[];
    readonly transcript?: readonly WireMessage[];
    readonly attachments?: readonly WireAttachment[];
    readonly cache?: WireCache;
  },
  emit: (event: ModelEvent) => void,
): WireRequest {
  assertParamsSupported(adapter, input.params);
  // `zone` is normalised here, once, so an App-supplied adapter never branches on a zone the SDK ignores (113-7 `A-11`).
  const structured = input.params.structured;
  const local = structured?.mode === "auto" && !adapter.supports.includes("structuredOutput");
  const zoned = {
    ...input,
    ...(local && { params: { ...input.params, structured: { ...structured, mode: "local" as const } } }),
    messages: input.messages.map(zonedMessage),
    ...(input.transcript === undefined ? {} : { transcript: input.transcript.map(zonedWireMessage) }),
  };
  const names = collectToolNames(zoned.tools, zoned.transcript, zoned.listedTools);
  const mapping = adapter.mapToolNames?.(names);
  const wired =
    mapping === undefined
      ? zoned
      : {
          ...zoned,
          ...(zoned.tools === undefined ? {} : { tools: rewriteTools(zoned.tools, mapping) }),
          ...(zoned.transcript === undefined
            ? {}
            : { transcript: rewriteTranscript(zoned.transcript, mapping) }),
        };
  const sendable =
    wired.transcript === undefined
      ? wired
      : {
          ...wired,
          transcript: sendableNativeTranscript(wired.transcript, adapter),
        };
  const body = adapter.buildBody(sendable);
  const forward = withAdapterUsageSemantics(withToolPreviews(emit), adapter.promptIncludesCache);
  return {
    body,
    authScheme: adapter.authScheme,
    extraHeaders: adapter.extraHeaders(),
    parser: adapter.createParser(
      /*
       * **这一次一个工具名都没有，就不套那层还原。** 空映射意味着 `tools` 和整段历史里都没出现过任何工具名，
       * 没有名字要翻。还原只翻名字，不拦：模型点了这次没摆出来的名字，照原样交上去，拦在 Agent 那道门上
       * （只回一条失败的工具结果，同一批里合法的照跑），不在这里让整轮失败。
       */
      mapping === undefined || mapping.size === 0
        ? forward
        : restoreToolNames(forward, names, mapping, input.listedTools ?? []),
      sendable.params,
    ),
  };
}

function collectToolNames(
  tools: readonly ToolSpec[] | undefined,
  transcript: readonly WireMessage[] | undefined,
  listed: readonly string[] | undefined,
): readonly string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  const add = (name: string): void => {
    if (seen.has(name)) {
      return;
    }
    seen.add(name);
    names.push(name);
  };
  for (const tool of tools ?? []) {
    add(tool.name);
  }
  for (const name of listed ?? []) {
    add(name);
  }
  for (const message of transcript ?? []) {
    if (message.kind === "assistant-tools") {
      for (const call of message.calls) {
        add(call.name);
      }
    } else if (message.kind === "tool-result") {
      add(message.name);
    }
  }
  return names;
}

function wireNameOf(mapping: ReadonlyMap<string, string>, canonical: string): string {
  return mapping.get(canonical) ?? canonical;
}

function rewriteTools(
  tools: readonly ToolSpec[],
  mapping: ReadonlyMap<string, string>,
): readonly ToolSpec[] {
  return tools.map((tool) => {
    const name = wireNameOf(mapping, tool.name);
    return name === tool.name ? tool : { ...tool, name };
  });
}

function rewriteTranscript(
  transcript: readonly WireMessage[],
  mapping: ReadonlyMap<string, string>,
): readonly WireMessage[] {
  return transcript.map((message) => {
    if (message.kind === "assistant-tools") {
      const calls = message.calls.map((call) => {
        const name = wireNameOf(mapping, call.name);
        return name === call.name ? call : { ...call, name };
      });
      return {
        kind: "assistant-tools" as const,
        text: message.text,
        calls,
        // 原生块保持原样：里面已经是线上名和原签名，再改一遍会破坏可重放性。
        ...(message.native === undefined ? {} : { native: message.native }),
      };
    }
    if (message.kind === "tool-result") {
      const name = wireNameOf(mapping, message.name);
      if (message.toolReferences) {
        return { ...message, name, toolReferences: message.toolReferences.map(ref => wireNameOf(mapping, ref)) };
      }
      return name === message.name ? message : { ...message, name };
    }
    return message;
  });
}

function portableAssistantTools(
  message: Extract<WireMessage, { kind: "assistant-tools" }>,
): WireMessage {
  return { kind: "assistant-tools", text: message.text, calls: message.calls };
}

/**
 * 原生块只在当前 adapter 声明支持、且块里的工具与已校验调用对得上时才送出。
 * 对不上就退回便携正文/工具事实，不把思考改成普通文字，也不改写已保存的块。
 */
function sendableNativeTranscript(
  transcript: readonly WireMessage[],
  adapter: ProtocolAdapter,
): readonly WireMessage[] {
  return transcript.map((message) => {
    if (message.kind !== "assistant-tools" || message.native === undefined) {
      return message;
    }
    if (adapter.supportsNativeContent !== true) {
      return portableAssistantTools(message);
    }
    if (!nativeMatchesRewrittenCalls(message.native, message.calls)) {
      return portableAssistantTools(message);
    }
    return message;
  });
}

function nativeMatchesRewrittenCalls(
  native: readonly NativeContentBlock[],
  calls: readonly ToolCall[],
): boolean {
  const tools = native.filter(
    (block): block is Extract<NativeContentBlock, { type: "tool_use" }> => block.type === "tool_use",
  );
  if (tools.length !== calls.length) {
    return false;
  }
  for (const [index, block] of tools.entries()) {
    const call = calls[index];
    if (
      call === undefined ||
      block.id !== call.id ||
      block.name !== call.name ||
      !sameJsonValue(block.input, call.input)
    ) {
      return false;
    }
  }
  return true;
}

export function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (left === null || right === null || typeof left !== typeof right) {
    return left === right;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => sameJsonValue(item, right[index]));
  }
  if (typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  const leftKeys = Object.keys(left as Record<string, unknown>).sort();
  const rightKeys = Object.keys(right as Record<string, unknown>).sort();
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every(
    (key, index) =>
      key === rightKeys[index] &&
      sameJsonValue(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      ),
  );
}

/**
 * **一条到了就翻回规范名。** 线上名能还原成规范名（本次声明的、历史里出现过的、只列了名字的）就按规范名发出，
 * 循环因此能让不改世界的读在流还没结束时就开跑；还原不了的照原名发出。**这里不拦**：这一次请求摆没摆出这个
 * 名字由 Agent 循环判（`mayRunCall`），不在的只回一条失败的工具结果。
 */
function restoreToolNames(
  emit: (event: ModelEvent) => void,
  names: readonly string[],
  mapping: ReadonlyMap<string, string>,
  listed: readonly string[],
): (event: ModelEvent) => void {
  const reverse = new Map<string, string>();
  for (const canonical of names) {
    reverse.set(wireNameOf(mapping, canonical), canonical);
  }
  /*
   * 只列了名字的，模型看到的是 `find-tools` 说明里的**原名**，不是线上名：原名也认。原名本来合法的就是线上名；
   * 不合法的不会和任何线上名撞（线上名都合法）。
   */
  for (const canonical of listed) {
    if (!reverse.has(canonical)) reverse.set(canonical, canonical);
  }
  return (event) => {
    if (event.type === "tool-generation") {
      const canonical = reverse.get(event.name);
      emit(canonical ? { ...event, name: canonical } : event);
      return;
    }
    if (event.type === "tool-call") {
      const canonical = reverse.get(event.call.name);
      emit(canonical === undefined || canonical === event.call.name ? event : { type: "tool-call", call: { ...event.call, name: canonical } });
      return;
    }
    emit(event);
  };
}
