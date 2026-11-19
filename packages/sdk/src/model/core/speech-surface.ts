import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import { assertSpeechRequest, type SelectSpeechAdapter, type SelectTranscriptAdapter, type SpeechRequest, type SpeechSpend, type TranscriptRequest, type TranscriptSegment } from "./speech.js";
import { unknownUsage, type UsageLedger } from "./usage.js";

/** Narrow resource port needed by speech synthesis and transcription (keeps `model` independent of `resource`). */
export interface SpeechResourceStage {
  write(chunk: Uint8Array): void;
  publish(): { readonly ref: ExactRef<"resource"> };
}
export interface SpeechResourcePort {
  inspect(ref: ExactRef<"resource">): { readonly label: string; readonly mediaType?: string | undefined } | undefined;
  readAllBytes(ref: ExactRef<"resource">, maxBytes: number): Promise<Uint8Array>;
  stage(input: { readonly mediaKind: "binary"; readonly byteLength: number; readonly label: string }): SpeechResourceStage;
  stageDerived(
    input: { readonly mediaKind: "text"; readonly byteLength: number; readonly label: string },
    derivation: { readonly parent: ExactRef<"resource">; readonly kind: "output" },
  ): SpeechResourceStage;
}

/**
 * 说话和听写接在装配根上。
 *
 * 和出图同一个道理：**App 不起 Agent 也要念得出、听得懂**。这一层只干
 * 接线——读 adapter、过 Host 那道门、把字节收进资源库、记账。判断那几条
 * 在 `model/core/speech.ts` 里。
 */

/** 一次合成的回执。**里面没有字节。** */
export interface SpeechReceipt {
  /** 音频落在库里，回的是引用。**整段 base64 从不进回执。** */
  readonly audio: ExactRef<"resource">;
  readonly byteLength: number;
  /** `audio/mpeg` 一类。认不出就是 `undefined`，**不猜**。 */
  readonly mediaType: string | undefined;
}

/** 一次听写的回执。 */
export interface TranscriptReceipt {
  readonly text: string;
  /** 文本也发布成资源。**大段正文只以引用进模型**，这一册本来就有这条。 */
  readonly ref: ExactRef<"resource">;
  readonly language: string | undefined;
  readonly durationSeconds: number | undefined;
  readonly segments: readonly TranscriptSegment[];
}

export interface SpeakInput extends SpeechRequest {
  readonly protocol: string;
  readonly endpoint: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly timeoutMs?: number;
}

export interface TranscribeInput extends TranscriptRequest {
  readonly protocol: string;
  readonly endpoint: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly timeoutMs?: number;
}

/** 模型那条路用哪一份配置。**模型说不出这几样，也不该说得出。** */
export interface SpeechDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly voice?: string;
  readonly timeoutMs?: number;
}

export interface TranscriptDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly timeoutMs?: number;
}

export interface SpeechSurface {
  /** 念一段。回的是**资源引用，不是字节**。 */
  speak(input: SpeakInput): Promise<SpeechReceipt>;
  /** 听一段。收的是**资源引用，不是路径**。 */
  transcribe(input: TranscribeInput): Promise<TranscriptReceipt>;
  /**
   * 定下模型那条路用哪一份配置。两样**各自设**：只接了听写的构建，说话
   * 那一项仍是不可用，而不是跟着听写一起被当成接好了。
   */
  useSpeechDefaults(defaults: SpeechDefaults): void;
  useTranscriptDefaults(defaults: TranscriptDefaults): void;
  speechDefaults(): SpeechDefaults | undefined;
  transcriptDefaults(): TranscriptDefaults | undefined;
}

/**
 * 合成回来的音频最多收多大。
 *
 * **比资源库那道存储上限（单份 8MB）严一档是有意的**：这一段要整个在
 * 内存里攒齐才写得进库，而一个够不着的上限和没有上限是同一件事。
 */
const MAX_SPEECH_BYTES = 6 * 1024 * 1024;

function reportedCost(spend: SpeechSpend): Record<string, unknown> {
  /*
   * **token 那几项留空，不补零。** 按字符或者按秒计费的调用报 0 token，
   * 会让预算那本账把一次真花了钱的调用算成免费。
   */
  return spend.amount === undefined && spend.currency === undefined
    ? {}
    : {
        cost: {
          source: "reported" as const,
          amount: spend.amount,
          currency: spend.currency,
        },
      };
}

export function createSpeechSurface(deps: {
  readonly host: PrologueHost;
  readonly resources: SpeechResourcePort;
  readonly usage: UsageLedger;
  readonly selectSpeech: SelectSpeechAdapter;
  readonly selectTranscript: SelectTranscriptAdapter;
  readonly assertReady: () => void;
  readonly defaultTimeoutMs: number;
}): SpeechSurface {
  let speechDefaults: SpeechDefaults | undefined;
  let transcriptDefaults: TranscriptDefaults | undefined;

  return {
    useSpeechDefaults(next): void {
      deps.assertReady();
      speechDefaults = next;
    },
    useTranscriptDefaults(next): void {
      deps.assertReady();
      transcriptDefaults = next;
    },
    speechDefaults: () => speechDefaults,
    transcriptDefaults: () => transcriptDefaults,

    async speak(input): Promise<SpeechReceipt> {
      deps.assertReady();
      const adapter = deps.selectSpeech(input.protocol);
      // **校验在出网之前。** 有几家是截到上限就合成，那时调用方拿到的是
      // 一段只念了前半句的音频，而它听起来完全正常。
      assertSpeechRequest(input, adapter);

      const body = adapter.buildBody({ request: input });
      const handle = await deps.host.prepareModelNetwork({
        channel: "model",
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        body: body.bytes,
        timeoutMs: input.timeoutMs ?? deps.defaultTimeoutMs,
        authScheme: adapter.authScheme,
        extraHeaders: {
          ...adapter.extraHeaders(),
          ...(body.contentType === undefined ? {} : { "content-type": body.contentType }),
        },
      });

      const chunks: Uint8Array[] = [];
      let total = 0;
      let contentType: string | undefined;
      await deps.host.executeModelNetwork({
        handle,
        // 传了 `onBytes` 之后这一个不会响。**留着是因为合同要它**——
        // 一个真的调了它的 Host 就是坏了，让它当场炸掉好过静默丢字节。
        onFrame: () => {
          throw createPrologueError(
            "MODEL_RESPONSE_INVALID",
            "The host sent decoded text for a request that asked for raw audio bytes.",
          );
        },
        onResponse: (info) => {
          contentType = info.contentType;
        },
        onBytes: (chunk) => {
          total += chunk.byteLength;
          if (total > MAX_SPEECH_BYTES) {
            throw createPrologueError(
              "RESOURCE_LIMIT_EXCEEDED",
              `That synthesis is over the ${String(MAX_SPEECH_BYTES)}-byte ceiling; nothing was published.`,
            );
          }
          chunks.push(chunk);
        },
      });

      const bytes = new Uint8Array(total);
      let at = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.byteLength;
      }
      const outcome = adapter.readOutcome({ bytes, contentType });
      deps.usage.record({ ...unknownUsage(), ...reportedCost(outcome.spend) });

      /*
       * 字节落进资源库，回执里只带引用。**这不是为语音新立的规矩**——
       * 「大正文只给引用」这一册本来就有。
       */
      const stage = deps.resources.stage({
        mediaKind: "binary",
        byteLength: outcome.bytes.byteLength,
        label: `speech: ${input.text.slice(0, 40)}`,
      });
      stage.write(outcome.bytes);
      return Object.freeze({
        audio: stage.publish().ref,
        byteLength: outcome.bytes.byteLength,
        mediaType: outcome.mediaType,
      });
    },

    async transcribe(input): Promise<TranscriptReceipt> {
      deps.assertReady();
      const adapter = deps.selectTranscript(input.protocol);
      const held = deps.resources.inspect(input.audio);
      if (held === undefined) {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That audio is not published; nothing was transcribed.",
        );
      }
      /*
       * **上限在读之前，而且用的是 adapter 说的那个数。**
       *
       * 发出去再被拒已经花了一次往返，而那一次往返是要把整段音频推上去
       * 的——这里超界的代价比别处大。
       */
      const bytes = await deps.resources.readAllBytes(input.audio, adapter.maxAudioBytes);
      const body = adapter.buildBody({
        request: input,
        // 类型**按字节嗅出来的那个**，不按登记的时候说的。
        audio: { bytes, mediaType: held.mediaType },
      });

      const handle = await deps.host.prepareModelNetwork({
        channel: "model",
        endpoint: input.endpoint,
        credentialRef: input.credentialRef,
        body: body.bytes,
        timeoutMs: input.timeoutMs ?? deps.defaultTimeoutMs,
        authScheme: adapter.authScheme,
        extraHeaders: {
          ...adapter.extraHeaders(),
          ...(body.contentType === undefined ? {} : { "content-type": body.contentType }),
        },
      });
      let raw = "";
      await deps.host.executeModelNetwork({
        handle,
        onFrame: (chunk) => {
          raw += chunk;
        },
      });
      const outcome = adapter.readOutcome(raw);
      deps.usage.record({ ...unknownUsage(), ...reportedCost(outcome.spend) });

      /*
       * 转出来的文字是**派生资源**，父亲是那段音频。和 OCR 那条一样：
       * 事后查得到「这段字是从哪段声音来的」。
       *
       * `output` 不是 `preview`——它是一份新东西，不是那段音频的缩略版。
       */
      const stage = deps.resources.stageDerived(
        {
          mediaKind: "text",
          byteLength: new TextEncoder().encode(outcome.text).byteLength,
          label: `transcript of ${held.label}`,
        },
        { parent: input.audio, kind: "output" },
      );
      stage.write(new TextEncoder().encode(outcome.text));
      return Object.freeze({
        text: outcome.text,
        ref: stage.publish().ref,
        language: outcome.language,
        durationSeconds: outcome.durationSeconds,
        segments: outcome.segments,
      });
    },
  };
}
