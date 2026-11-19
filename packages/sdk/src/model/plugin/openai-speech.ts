import { createPrologueError, redactPublicText, sniffMediaType } from "../../kernel/core/index.js";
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

/** 一次最多念多少字。OpenAI 说的是 4096。 */
const MAX_CHARS = 4096;

/** 一段音频最多多大。OpenAI 说的是 25MB。 */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export const OPENAI_SPEECH: SpeechAdapter = {
  protocol: "openai-speech",
  authScheme: "bearer",
  maxCharsPerCall: MAX_CHARS,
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
    if (bytes[0] === 0x7b) {
      let reason: string | undefined;
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, 4096)));
        const message =
          typeof parsed === "object" &&
          parsed !== null &&
          typeof (parsed as { error?: { message?: unknown } }).error?.message === "string"
            ? (parsed as { error: { message: string } }).error.message
            : undefined;
        if (message !== undefined && message.trim().length > 0) {
          reason = redactPublicText(message.trim()).slice(0, 160);
        }
      } catch {
        reason = undefined;
      }
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        reason === undefined
          ? "The speech endpoint returned JSON instead of audio; nothing was synthesised."
          : `The speech endpoint returned an error instead of audio: ${reason}`,
      );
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

function readSegments(raw: unknown): TranscriptSegment[] {
  if (!Array.isArray(raw)) {
    // 对方没给分段。**空数组不是「整段只有一句」**，是「它没说」。
    return [];
  }
  const segments: TranscriptSegment[] = [];
  for (const one of raw as readonly Record<string, unknown>[]) {
    if (
      typeof one["start"] !== "number" ||
      typeof one["end"] !== "number" ||
      typeof one["text"] !== "string"
    ) {
      // 缺了时间的一段对不上音频。**丢掉它是静默走样**——调用方会以为
      // 剩下的那几段就是全部，然后按它们去切音频。
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The transcription endpoint returned a segment with no timing; nothing was transcribed.",
      );
    }
    segments.push(
      Object.freeze({
        startSeconds: one["start"],
        endSeconds: one["end"],
        text: one["text"],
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
    const extension = (audio.mediaType ?? "").split("/")[1]?.split(";")[0] ?? "mp3";
    return buildMultipart([
      { name: "model", value: request.model },
      ...(request.language === undefined ? [] : [{ name: "language", value: request.language }]),
      ...(request.hint === undefined ? [] : [{ name: "prompt", value: request.hint }]),
      // 要分段就得要 `verbose_json`：默认那份只有一整段文本。
      { name: "response_format", value: "verbose_json" },
      {
        name: "file",
        value: {
          bytes: audio.bytes,
          filename: `audio.${extension === "mpeg" ? "mp3" : extension}`,
          mediaType: audio.mediaType,
        },
      },
    ]);
  },
  readOutcome(raw): TranscriptOutcome {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The transcription endpoint's answer was not JSON; nothing was transcribed.",
      );
    }
    if (typeof parsed["text"] !== "string") {
      /*
       * **没有文本是失败，不是「这段里没人说话」。**
       *
       * 回一个空串的话，调用方会一本正经地说这段录音是静音的。
       */
      throw createPrologueError(
        "MODEL_RESPONSE_INVALID",
        "The transcription endpoint returned no text; nothing was transcribed.",
      );
    }
    return Object.freeze({
      text: parsed["text"],
      language: typeof parsed["language"] === "string" ? parsed["language"] : undefined,
      durationSeconds: typeof parsed["duration"] === "number" ? parsed["duration"] : undefined,
      segments: Object.freeze(readSegments(parsed["segments"])),
      // 听写那份 JSON 里**没有账**。不知道就是不知道，不补零。
      spend: Object.freeze({ amount: undefined, currency: undefined, characters: undefined }),
    });
  },
};
