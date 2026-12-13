import { readReportedUsage } from "../core/usage.js";
import { classifyProviderRejection } from "../../host/core/index.js";
import { createPrologueError, sniffMediaType, type PrologueError } from "../../kernel/core/index.js";
import { buildMultipart } from "./multipart.js";
import type {
  SpeechAdapter,
  SpeechBody,
  SpeechOutcome,
  TranscriptAdapter,
  TranscriptOutcome,
  TranscriptSegment,
} from "../core/index.js";

/**
 * OpenAI 那两条语音线。
 *
 * 合成（`/v1/audio/speech`）回的是**裸音频字节**，听写
 * （`/v1/audio/transcriptions`）收的是 multipart、回的是 JSON。两条线各自
 * 登记：一台只接了听写的构建，合成那一项就是明确不可用。
 */

/** 一段音频最多多大。OpenAI 说的是 25MB。 */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const isJsonType = (contentType: string | undefined): boolean =>
  contentType !== undefined && /^application\/(?:[\w.+-]*\+)?json\b/i.test(contentType.trim());

const isAudioType = (contentType: string | undefined): boolean =>
  contentType !== undefined && /^audio\//i.test(contentType.trim());

/** 解得出是一个对象、并且带 `error` 才算错误 JSON；`error` 原文不进消息，只交闭集归类。 */
function providerErrorOf(text: string, what: string): PrologueError | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed) || !("error" in parsed)) return undefined;
  const error = (parsed as { error?: unknown }).error;
  if (error === undefined || error === null || error === false) return undefined;
  const providerReason = classifyProviderRejection(text);
  return createPrologueError(
    "MODEL_RESPONSE_INVALID",
    `The ${what} endpoint returned an error${providerReason === undefined ? "" : ` (${providerReason})`}; nothing was ${what === "speech" ? "synthesised" : "transcribed"}.`,
    providerReason === undefined ? undefined : { providerReason },
  );
}

export const OPENAI_SPEECH: SpeechAdapter = {
  protocol: "openai-speech",
  authScheme: "bearer",
  extraHeaders: () => Object.freeze({}),
  buildBody({ request }): SpeechBody {
    return {
      bytes: new TextEncoder().encode(
        JSON.stringify({
          model: request.model,
          input: request.text,
          ...(request.voice === undefined ? {} : { voice: request.voice }),
          ...(request.format === undefined ? {} : { response_format: request.format }),
          ...(request.speed === undefined ? {} : { speed: request.speed }),
        }),
      ),
    };
  },
  readOutcome({ bytes, contentType }): SpeechOutcome {
    if (bytes.byteLength === 0) {
      /*
       * **一段零长度的音频是失败，不是「这次没什么可念的」。**
       *
       * 当成成功的话，调用方会把它存下来、发出去，然后在播放那一刻才
       * 发现——而那时离这儿已经很远了。
       */
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The speech endpoint returned no audio; nothing was synthesised.",
      );
    }
    /*
     * 是不是一份错误 JSON：**先听响应头，再真解一遍**。头说是音频就是音频（首字节碰巧是 `{` 的音频不误判）；
     * 头说是 JSON、或者没说而整段解得出一个带 `error` 的对象，才是错误。不按首字节猜。
     */
    if (!isAudioType(contentType)) {
      const text = new TextDecoder().decode(bytes);
      const failed = providerErrorOf(text, "speech");
      if (failed !== undefined) throw failed;
      if (isJsonType(contentType)) {
        throw createPrologueError(
          "MODEL_RESPONSE_INVALID",
          "The speech endpoint returned JSON instead of audio; nothing was synthesised.",
        );
      }
    }
    return Object.freeze({
      bytes,
      /*
       * 类型**先信对方的响应头，认不出再按魔数嗅**。
       *
       * 两样都说不出就留空——由资源那侧接着判。猜一个的话，下游会拿一份
       * 标着 mp3 的 wav 去播。
       */
      mediaType: contentType ?? sniffMediaType(bytes.subarray(0, 16)),
      // 裸音频的响应里**没有账**：没有 JSON 可读。不知道就是不知道。
      spend: Object.freeze({ amount: undefined, currency: undefined, characters: undefined }),
    });
  },
};

/**
 * 分段。一段缺时间就**整份不给分段**（回空数组：「它没说」），文本照留——留下剩下几段会让调用方以为那就是全部，
 * 然后按它们去切音频；为一段缺时间赔掉整次听写也不值。
 */
function readSegments(raw: unknown): TranscriptSegment[] {
  if (!Array.isArray(raw)) {
    // 对方没给分段。**空数组不是「整段只有一句」**，是「它没说」。
    return [];
  }
  const segments: TranscriptSegment[] = [];
  for (const one of raw as readonly unknown[]) {
    const row = typeof one === "object" && one !== null ? (one as Record<string, unknown>) : {};
    if (typeof row["start"] !== "number" || typeof row["end"] !== "number" || typeof row["text"] !== "string") {
      return [];
    }
    segments.push(
      Object.freeze({
        startSeconds: row["start"],
        endSeconds: row["end"],
        text: row["text"],
      }),
    );
  }
  return segments;
}

export const OPENAI_TRANSCRIPTIONS: TranscriptAdapter = {
  protocol: "openai-transcriptions",
  authScheme: "bearer",
  maxAudioBytes: MAX_AUDIO_BYTES,
  extraHeaders: () => Object.freeze({}),
  buildBody({ request, audio }): SpeechBody {
    /*
     * 文件名**跟着媒体类型走**。
     *
     * OpenAI 按扩展名认格式：一段叫 `audio.bin` 的 mp3 会被直接拒。这一层
     * 说得出类型的时候就说得出扩展名，说不出的时候留 `.mp3`——它是这条线
     * 上最常见的一种，而猜错了对方会明确报错，不会静默转错。
     */
    const rawSubtype = (audio.mediaType ?? "").split("/")[1]?.split(";")[0]?.trim().toLowerCase() ?? "";
    const stripped = rawSubtype.startsWith("x-") ? rawSubtype.slice(2) : rawSubtype;
    const safeExt = /^[a-z0-9][a-z0-9.+-]*$/.test(stripped) ? stripped : "mp3";
    const extension = safeExt === "mpeg" ? "mp3" : safeExt;
    return buildMultipart([
      { name: "model", value: request.model },
      ...(request.language === undefined ? [] : [{ name: "language", value: request.language }]),
      ...(request.hint === undefined ? [] : [{ name: "prompt", value: request.hint }]),
      // 默认要 `verbose_json`（带分段）；只认 `json` 的模型由调用方说。
      { name: "response_format", value: request.responseFormat ?? "verbose_json" },
      {
        name: "file",
        value: {
          bytes: audio.bytes,
          filename: `audio.${extension}`,
          mediaType: audio.mediaType,
        },
      },
    ]);
  },
  readOutcome(raw, reportUsage): TranscriptOutcome {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The transcription endpoint's answer was not JSON; nothing was transcribed.",
      );
    }
    const body = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    const usage = readReportedUsage(body["usage"], { promptIncludesCache: true });
    if (usage) reportUsage?.(usage);
    if (typeof body["text"] !== "string") {
      /*
       * **没有文本是失败，不是「这段里没人说话」。** 对方明说的空串才是静音，照收。
       */
      throw providerErrorOf(raw, "transcription") ?? createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The transcription endpoint returned no text; nothing was transcribed.",
      );
    }
    return Object.freeze({
      text: body["text"],
      language: typeof body["language"] === "string" ? body["language"] : undefined,
      durationSeconds: typeof body["duration"] === "number" ? body["duration"] : undefined,
      segments: Object.freeze(readSegments(body["segments"])),
      // 秒与字符都不是 token，不能从音频时长猜费用。
      spend: Object.freeze({ amount: undefined, currency: undefined, characters: undefined }),
    });
  },
};
