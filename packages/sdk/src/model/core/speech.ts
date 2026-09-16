import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ModelAuthScheme } from "./types.js";

/**
 * 说话和听写。**和语言模型、出图平级的另外两种 adapter。**
 *
 * 和出图同一个道理（见 `image.ts` 开头）：那份 `ProtocolAdapter` 从里到外
 * 是「流式吐文字」的形状，而语音进出的是一段字节、按字符或按秒计费。
 *
 * ## 为什么是两份 adapter，不是一份带两个方法的
 *
 * 合成和听写**常常不是同一家**：AssemblyAI 只听写，几家 TTS 只说话。做成
 * 一份的话，只干一样的那家得给另一半写两个「调了就抛」的方法——而那种
 * 方法在类型上看起来是有的。
 *
 * 两张表各自登记，**缺哪张就是那一样不可用**，另一样照常。
 *
 * ## 为什么合成走字节、听写走文本
 *
 * 不是为了对称好看，是因为两边回的本来就不是一种东西：合成回的是一段
 * 音频（OpenAI、ElevenLabs 直接回裸字节），听写回的是一份 JSON。
 *
 * 合成这条路**一律按字节收**，连回 JSON 的那几家（MiniMax 把音频编成
 * 十六进制放在 JSON 里）也一样——由 adapter 自己决定手里这堆字节是音频
 * 还是一份要解的 JSON。这样只有一条路，没有一个「这次是不是二进制」的
 * 开关要两处对齐。
 */

/** 要什么格式的音频。闭集——每家的写法由 adapter 翻。 */
export type SpeechFormat = "mp3" | "wav" | "opus" | "aac" | "flac" | "pcm";

/** 一次语音合成。 */
export interface SpeechRequest {
  readonly model: string;
  /** 念什么。**空的不算一次合成**，见 `assertSpeechRequest`。 */
  readonly text: string;
  /** 用哪个嗓子。对方自己的名字，**原样带过去**——这一层不认识嗓子。 */
  readonly voice?: string;
  /** 要什么格式。不给就用对方的默认。 */
  readonly format?: SpeechFormat;
  /** 语速，1 是正常。对方支持才有意义。 */
  readonly speed?: number;
}

/** 对方把这一次的账报成什么样。**不知道就是不知道，不补零。** */
export interface SpeechSpend {
  readonly amount: number | undefined;
  readonly currency: string | undefined;
  /** 按字符计费的那几家报的字符数。没有就是没有。 */
  readonly characters: number | undefined;
}

export interface SpeechOutcome {
  readonly bytes: Uint8Array;
  /**
   * `audio/mpeg` 一类。
   *
   * **认不出来就别猜**——留空，由资源那侧按魔数嗅。猜错了下游会拿一份
   * 标着 mp3 的 wav 去播，而它只在播放那一刻才坏。
   */
  readonly mediaType: string | undefined;
  readonly spend: SpeechSpend;
}

/** 一次听写。 */
export interface TranscriptRequest {
  readonly model: string;
  /**
   * 转哪一段。
   *
   * **收的是资源引用，不是路径。** 路径要现读一遍盘，而那一读绕开了
   * 授权根和忽略规则；资源引用指的是**已经过过门**的那份内容。刚录完
   * 的一段、刚下载的一份附件本来就没有路径。
   */
  readonly audio: ExactRef<"resource">;
  /**
   * 说的是哪种语言，`zh` 这种写法。
   *
   * 说得出就说：几家会自己猜，而猜错之后回的是一份**看起来很正常**的
   * 错文本——比报错难查得多。
   */
  readonly language?: string;
  /** 专名提示（人名、术语、缩写）。对方支持才有意义。 */
  readonly hint?: string;
}

/** 一段带时间的转写。**对方给了才有。** */
export interface TranscriptSegment {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly text: string;
}

export interface TranscriptOutcome {
  readonly text: string;
  /** 对方判出来是哪种语言。说不出就是 `undefined`，**不猜**。 */
  readonly language: string | undefined;
  readonly durationSeconds: number | undefined;
  /** 分段。对方不给就是空的——**空数组不是「整段只有一句」**。 */
  readonly segments: readonly TranscriptSegment[];
  readonly spend: SpeechSpend;
}

/** 拼好的请求体。和出图那边同样的道理：字节和它的类型是一个决定。 */
export interface SpeechBody {
  readonly bytes: Uint8Array;
  /** 不给就是 `application/json`。听写那条路在这儿写 multipart。 */
  readonly contentType?: string;
}

/** 一段音频的字节和它的类型。 */
export interface AudioPayload {
  readonly bytes: Uint8Array;
  readonly mediaType: string | undefined;
}

/** 说话。 */
export interface SpeechAdapter {
  readonly protocol: string;
  readonly authScheme: ModelAuthScheme;
  /**
   * 一次最多念多少字。**要多了在出网之前失败。**
   *
   * 不让对方拒，是因为有几家是**截到上限就合成**——那时调用方拿到一段
   * 只念了前半句的音频，而它听起来完全正常。
   */
  readonly maxCharsPerCall: number;
  extraHeaders(): Readonly<Record<string, string>>;
  buildBody(input: { readonly request: SpeechRequest }): SpeechBody;
  /**
   * 从响应里取出音频。**收到的一律是字节。**
   *
   * 回裸音频的那几家原样收下；把音频编在 JSON 里的那几家（MiniMax 是
   * 十六进制）在这儿自己解一遍。`contentType` 是对方响应头说的，认不出
   * 就是 `undefined`。
   *
   * **解不出来要抛**，不回一段空字节：一段零长度的音频和一次失败在调用
   * 方看来是同一句话，而该做的事完全不同。
   */
  readOutcome(input: {
    readonly bytes: Uint8Array;
    readonly contentType: string | undefined;
  }): SpeechOutcome;
}

/** 听写。 */
export interface TranscriptAdapter {
  readonly protocol: string;
  readonly authScheme: ModelAuthScheme;
  /**
   * 一段音频最多多大。**要多了在出网之前失败。**
   *
   * 这个数只有 provider 自己知道（OpenAI 是 25MB）。发出去再被拒已经
   * 花了一次往返，而那一次往返是要把整段音频推上去的。
   */
  readonly maxAudioBytes: number;
  extraHeaders(): Readonly<Record<string, string>>;
  buildBody(input: {
    readonly request: TranscriptRequest;
    readonly audio: AudioPayload;
  }): SpeechBody;
  /** 从响应正文里解出文本。**解不出来要抛**，不回一个空串。 */
  readOutcome(body: string): TranscriptOutcome;
}

export type SelectSpeechAdapter = (protocol: string) => SpeechAdapter;
export type SelectTranscriptAdapter = (protocol: string) => TranscriptAdapter;

function registry<T extends { readonly protocol: string }>(
  adapters: readonly T[],
  what: string,
): (protocol: string) => T {
  const byProtocol = new Map<string, T>();
  for (const adapter of adapters) {
    if (byProtocol.has(adapter.protocol)) {
      // 两份实现抢同一个协议名，取到哪份要看装配顺序——那是不确定的。
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `Two ${what} adapters both claim the protocol "${adapter.protocol}".`,
      );
    }
    byProtocol.set(adapter.protocol, adapter);
  }
  return (protocol) => {
    const held = byProtocol.get(protocol);
    if (held === undefined) {
      /*
       * **没登记就是没有这个能力**，不是「先用别的顶一下」。静默回落会
       * 让 App 以为自己接上了，而实际发出去的是另一条线。
       */
      throw createPrologueError(
        "MODEL_PROTOCOL_UNSUPPORTED",
        `No ${what} adapter is assembled for the protocol "${protocol}".`,
      );
    }
    return held;
  };
}

export function createSpeechAdapterRegistry(
  adapters: readonly SpeechAdapter[],
): SelectSpeechAdapter {
  return registry(adapters, "speech");
}

export function createTranscriptAdapterRegistry(
  adapters: readonly TranscriptAdapter[],
): SelectTranscriptAdapter {
  return registry(adapters, "transcription");
}

/**
 * 这一次要念的东西成不成立。**在出网之前判。**
 *
 * 空文本是重点：几家会回一段零长度的音频而不是报错，而一段零长度的音频
 * 在调用方那边看起来就是「合成成功了」。
 */
export function assertSpeechRequest(request: SpeechRequest, adapter: SpeechAdapter): void {
  if (request.text.trim().length === 0) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      "Speech needs something to say; this text is empty.",
    );
  }
  if (request.text.length > adapter.maxCharsPerCall) {
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      `This adapter says at most ${String(adapter.maxCharsPerCall)} character(s) per call; ${String(request.text.length)} were given.`,
    );
  }
  if (request.speed !== undefined && !(request.speed > 0)) {
    /*
     * 零或者负的语速没有意思。几家会把它当成 1 照常合成——于是调用方
     * 以为自己调慢了，而听到的是原速。
     */
    throw createPrologueError(
      "MODEL_REQUEST_INVALID",
      `Speech speed has to be above zero; ${String(request.speed)} is not.`,
    );
  }
}
