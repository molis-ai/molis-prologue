import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { assertSpeechRequest, type SelectSpeechAdapter, type SelectTranscriptAdapter, type SpeechRequest, type SpeechSpend, type TranscriptFormat, type TranscriptRequest, type TranscriptSegment } from "./speech.js";
import { reportedSpend, type UsageLedger, type UsageReceipt } from "./usage.js";
import type { ModelResponses, UsageAttribution } from "./model-response.js";

/** Narrow resource port needed by speech synthesis and transcription (keeps `model` independent of `resource`). */
export interface SpeechResourceStage {
  write(chunk: Uint8Array): void;
  publish(): { readonly ref: ExactRef<"resource"> };
}
export interface SpeechResourcePort {
  inspect(ref: ExactRef<"resource">): { readonly label: string; readonly mediaType?: string | undefined } | undefined;
  assertUsable(ref: ExactRef<"resource">, atMs: number): void;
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

/**
 * 往哪发、用哪把钥匙。`auth: "none"` 只给本机回环上不要钥匙的服务（Ollama 一类），那时不给 `credentialRef`；
 * 地址和放行由 Host 核。`signal` 取消这一次：出网中的请求由 Host 取消，之后不落资源，已经派出的仍记账。
 */
export interface SpeechTarget {
  readonly protocol: string;
  readonly endpoint: string;
  readonly credentialRef?: ExactRef<"credential">;
  readonly auth?: "none";
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  /**
   * 这一次用了多少：和账上记的是同一份，发出去过才有，每次一份。没听出来、被取消也照说——钱可能已经花了；
   * 对方没报的数是 `unknown`，不是零。它自己抛错不影响这一次的结果。
   */
  readonly onUsage?: (receipt: UsageReceipt) => void;
}

export interface SpeakInput extends SpeechRequest, SpeechTarget {}

export interface TranscribeInput extends TranscriptRequest, SpeechTarget {}

/** 模型那条路用哪一份配置。**模型说不出这几样，也不该说得出。** */
export interface SpeechDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef?: ExactRef<"credential">;
  readonly auth?: "none";
  readonly voice?: string;
  readonly timeoutMs?: number;
}

export interface TranscriptDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly model: string;
  readonly credentialRef?: ExactRef<"credential">;
  readonly auth?: "none";
  readonly responseFormat?: TranscriptFormat;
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

export function createSpeechSurface(deps: {
  readonly responses: ModelResponses;
  readonly resources: SpeechResourcePort;
  readonly usage: UsageLedger;
  readonly selectSpeech: SelectSpeechAdapter;
  readonly selectTranscript: SelectTranscriptAdapter;
  readonly assertReady: () => void;
  readonly defaultTimeoutMs: number;
  /**
   * 合成回来的音频最多收多大。音频要整段落进资源库，所以就是资源库单份的上限（`config.resource.publish.maxBytes`），
   * 不另立一个数。在 JS 这边按收到的字节截（超了 `RESOURCE_LIMIT_EXCEEDED`、出网被取消）：不是每个 Host 都收
   * `maxResponseBytes`，而合成原来在那些 Host 上是能用的。
   */
  readonly maxAudioBytes: number;
}) {
  let speechDefaults: SpeechDefaults | undefined;
  let transcriptDefaults: TranscriptDefaults | undefined;
  /** 同一条出网口：模型通道、钥匙或 `none`、超时、取消都由 `ModelResponses` 与 Host 管。 */
  const send = <T extends { readonly spend: SpeechSpend }>(
    input: SpeechTarget & { readonly model: string },
    adapter: { readonly authScheme: import("./types.js").ModelAuthScheme; extraHeaders(): Readonly<Record<string, string>> },
    body: { readonly bytes: Uint8Array; readonly contentType?: string },
    signal: AbortSignal,
    run: UsageAttribution | undefined,
    read: (body: { bytes: Uint8Array; contentType?: string }, report: (receipt: UsageReceipt) => void) => T,
    localMaxBytes?: number,
    checkInputs?: (atMs: number) => void,
  ) =>
    deps.responses.paid({
      channel: "model",
      endpoint: input.endpoint,
      ...(input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef }),
      authScheme: input.auth ?? adapter.authScheme,
      body: body.bytes,
      timeoutMs: input.timeoutMs ?? deps.defaultTimeoutMs,
      extraHeaders: {
        ...adapter.extraHeaders(),
        ...(body.contentType === undefined ? {} : { "content-type": body.contentType }),
      },
    }, { usage: deps.usage, signal, localMaxBytes, run, target: input, checkInputs, onUsage: input.onUsage }, (body, report) => {
      const value = read(body, report);
      return { value, receipt: reportedSpend(value.spend) };
    });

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

    speak(input, run?: UsageAttribution): Promise<SpeechReceipt> {
      return deps.responses.run(input.signal, async (signal) => {
        deps.assertReady();
        const adapter = deps.selectSpeech(input.protocol);
        // **校验在出网之前。** 空文本几家会回一段零长度的音频，而它在调用方那边看起来就是「合成成功了」。
        assertSpeechRequest(input);
        const outcome = await send(input, adapter, adapter.buildBody({ request: input }), signal, run,
          response => adapter.readOutcome({ bytes: response.bytes, contentType: response.contentType }), deps.maxAudioBytes);
        signal.throwIfAborted();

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
      });
    },

    transcribe(input, run?: UsageAttribution): Promise<TranscriptReceipt> {
      return deps.responses.run(input.signal, async (signal) => {
        deps.assertReady();
        const adapter = deps.selectTranscript(input.protocol);
        const audio = { ...input.audio };
        const checkInputs = (atMs: number) => deps.resources.assertUsable(audio, atMs);
        const held = deps.resources.inspect(audio);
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
        checkInputs(await deps.responses.nowMs());
        const bytes = await deps.resources.readAllBytes(audio, adapter.maxAudioBytes);
        const body = adapter.buildBody({
          request: input,
          // 类型**按字节嗅出来的那个**，不按登记的时候说的。
          audio: { bytes, mediaType: held.mediaType },
        });
        const outcome = await send(input, adapter, body, signal, run,
          (response, report) => adapter.readOutcome(new TextDecoder().decode(response.bytes), report), undefined, checkInputs);
        checkInputs(await deps.responses.nowMs());
        signal.throwIfAborted();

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
          { parent: audio, kind: "output" },
        );
        stage.write(new TextEncoder().encode(outcome.text));
        return Object.freeze({
          text: outcome.text,
          ref: stage.publish().ref,
          language: outcome.language,
          durationSeconds: outcome.durationSeconds,
          segments: outcome.segments,
        });
      });
    },
  } satisfies SpeechSurface;
}
