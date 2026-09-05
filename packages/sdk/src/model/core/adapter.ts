import { createPrologueError } from "../../kernel/core/index.js";
import { assertStructuredSupported, type StructuredRequest } from "./structured.js";
import type {
  ModelAuthScheme,
  ModelEvent,
  ModelMessage,
  ModelProtocol,
  StreamParser,
  ToolSpec,
  WireMessage,
} from "./types.js";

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
  | "structuredOutput";

export const ALL_KNOBS: readonly ModelKnob[] = [
  "temperature",
  "maxOutputTokens",
  "toolChoice",
  "parallelToolCalls",
  "structuredOutput",
];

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
}

/** 序列化后的体积上限。超了在**发出前**失败，不截断消息再发。 */
export const MAX_REQUEST_BYTES = 4 * 1024 * 1024;

/**
 * 已经过完血缘核对、可以进请求体的附件。
 * **这里只有占位串和类型，没有字节**——字节由 Host 在派出那一刻替进去。
 */
export interface WireAttachment {
  readonly placeholder: string;
  readonly mediaType: string;
}

/** 这次要不要带缓存字段。由 `decidePromptCache` 算出来。 */
export interface WireCache {
  readonly useCache: boolean;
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
  readonly supportsPromptCache: boolean | undefined;
  extraHeaders(): Readonly<Record<string, string>>;
  buildBody(input: {
    readonly model: string;
    readonly messages: readonly ModelMessage[];
    readonly params: ModelParams;
    readonly tools?: readonly ToolSpec[];
    readonly transcript?: readonly WireMessage[];
    readonly attachments?: readonly WireAttachment[];
    readonly cache?: WireCache;
  }): Uint8Array;
  createParser(emit: (event: ModelEvent) => void): StreamParser;
}

export type SelectAdapter = (protocol: ModelProtocol) => ProtocolAdapter;

/**
 * 按协议名取 adapter。名单是装配时给定的，取不到就失败——
 * **不回落到某个「差不多的」协议**。
 */
export function createAdapterRegistry(adapters: readonly ProtocolAdapter[]): SelectAdapter {
  const byProtocol = new Map<ModelProtocol, ProtocolAdapter>();
  for (const adapter of adapters) {
    if (byProtocol.has(adapter.protocol)) {
      // 两份实现抢同一个协议名，取到哪份要看装配顺序——那是不确定的。
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `Two adapters both claim the protocol "${adapter.protocol}".`,
      );
    }
    byProtocol.set(adapter.protocol, adapter);
  }
  return (protocol) => {
    const held = byProtocol.get(protocol);
    if (held === undefined) {
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `No adapter is assembled for the protocol "${String(protocol)}".`,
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
};

/**
 * 发出前核参数。**不支持就失败，不删字段、不静默降级。**
 *
 * 悄悄删掉一个不支持的 `temperature` 会让调用方以为自己调低了随机性，
 * 而实际上模型在按默认值跑——回执和现实对不上，比直接失败更坏。
 */
export function assertParamsSupported(adapter: ProtocolAdapter, params: ModelParams): void {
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
      params[KNOB_KEYS[knob]] !== undefined &&
      !adapter.supports.includes(knob),
  );
  if (unsupported.length > 0) {
    throw createPrologueError(
      "MODEL_PARAM_UNSUPPORTED",
      `The ${adapter.protocol} protocol does not support: ${unsupported.join(", ")}. ` +
        "The request was not sent; nothing was dropped to make it fit.",
    );
  }
}

/** 组一次线上请求：先核旋钮，再组体，最后核体积。任一步不过都不出网。 */
export function prepareWire(
  adapter: ProtocolAdapter,
  input: {
    readonly model: string;
    readonly messages: readonly ModelMessage[];
    readonly params: ModelParams;
    readonly tools?: readonly ToolSpec[];
    readonly transcript?: readonly WireMessage[];
    readonly attachments?: readonly WireAttachment[];
    readonly cache?: WireCache;
  },
  emit: (event: ModelEvent) => void,
): WireRequest {
  assertParamsSupported(adapter, input.params);
  const body = adapter.buildBody(input);
  if (body.byteLength > MAX_REQUEST_BYTES) {
    // 体积是发出前就知道的事，不该让它变成对方那边的 413。
    throw createPrologueError(
      "MODEL_REQUEST_TOO_LARGE",
      `This request serializes to ${body.byteLength} bytes, over the ${MAX_REQUEST_BYTES} byte limit.`,
    );
  }
  return {
    body,
    authScheme: adapter.authScheme,
    extraHeaders: adapter.extraHeaders(),
    parser: adapter.createParser(emit),
  };
}
