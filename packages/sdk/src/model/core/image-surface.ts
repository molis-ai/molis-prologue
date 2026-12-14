import { armBoundedTimeout, createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { assertImageCount, assertImageRequest, type ImagePayload, type ImageRequest, type ImageLimits, type SelectImageAdapter } from "./image.js";
import { reportedSpend, type UsageLedger } from "./usage.js";
import type { ModelResponses, UsageAttribution } from "./model-response.js";

/** Narrow resource port needed by native image generation (keeps `model` independent of `resource`). */
export interface ImageResourceStage {
  write(chunk: Uint8Array): void;
  publish(): { readonly ref: ExactRef<"resource"> };
  discard(): void;
}
export interface ImageResourcePort {
  assertUsable(ref: ExactRef<"resource">, atMs: number): void;
  readAllBytes(ref: ExactRef<"resource">, maxBytes: number): Promise<Uint8Array>;
  stage(input: { readonly mediaKind: "binary"; readonly byteLength: number; readonly label: string }): ImageResourceStage;
  revoke(ref: ExactRef<"resource">): Promise<void>;
}

export interface ImageReceipt { readonly images: readonly ExactRef<"resource">[]; readonly revisedPrompt: string | undefined }
export interface ImageGenerateInput extends ImageRequest {
  readonly protocol: string; readonly endpoint: string; readonly credentialRef?: ExactRef<"credential">;
  /** Explicitly unauthenticated local model only; the Host validates origin and allowance. */
  readonly auth?: "none"; readonly timeoutMs?: number; readonly signal?: AbortSignal;
}
export interface ImageDefaults {
  readonly protocol: string; readonly endpoint: string; readonly model: string;
  readonly credentialRef?: ExactRef<"credential">; readonly auth?: "none"; readonly timeoutMs?: number;
}
export interface ImageSurface {
  generate(input: ImageGenerateInput): Promise<ImageReceipt>;
  useDefaults(defaults: ImageDefaults): void;
  defaults(): ImageDefaults | undefined;
}

/** Native image protocols share the Runtime model gate, usage ledger and resource store. */
export function createImageSurface(deps: {
  readonly responses: ModelResponses; readonly resources: ImageResourcePort; readonly usage: UsageLedger;
  readonly selectAdapter: SelectImageAdapter; readonly assertReady: () => void; readonly defaultTimeoutMs: number;
  readonly limits: ImageLimits;
}) {
  let defaults: ImageDefaults | undefined;
  return {
    useDefaults(next) { deps.assertReady(); defaults = Object.freeze({ ...next, ...(next.credentialRef && { credentialRef: Object.freeze({ ...next.credentialRef }) }) }); },
    defaults: () => defaults,
    async generate(input, run?: UsageAttribution, limits: ImageLimits = deps.limits) {
      const originals = (input.from ?? []).map(ref => ({ ...ref }));
      const overlay = input.mask && { ...input.mask };
      input = { ...input, ...(input.from && { from: originals }), ...(overlay && { mask: overlay }),
        ...(input.credentialRef && { credentialRef: { ...input.credentialRef } }) };
      return deps.responses.run(input.signal, async lifecycle => {
        const bytesOf = async (ref: ExactRef<"resource">): Promise<ImagePayload> => {
          const bytes = await deps.resources.readAllBytes(ref, limits.maxImageBytes);
          return { bytes, mediaType: imageMediaType(bytes) };
        };
        deps.assertReady();
        const timeoutMs = input.timeoutMs ?? deps.defaultTimeoutMs;
        const timeout = new AbortController();
        const disarm = armBoundedTimeout(timeoutMs, () => {
          timeout.abort(createPrologueError("MODEL_NETWORK_FAILED", "The image request timed out."));
        });
        try {
          const signal = AbortSignal.any([lifecycle, timeout.signal]);
          signal.throwIfAborted();
          const adapter = deps.selectAdapter(input.protocol);
          assertImageRequest(input); assertImageCount(input);
          if (limits.maxImages !== Infinity && (!Number.isInteger(limits.maxImages) || limits.maxImages < 1)) {
            throw createPrologueError("MODEL_REQUEST_INVALID", "The configured image count must allow at least one image.");
          }
          const checkInputs = originals.length ? (atMs: number) => {
            for (const ref of originals) deps.resources.assertUsable(ref, atMs);
            if (overlay) deps.resources.assertUsable(overlay, atMs);
          } : undefined;
          if (checkInputs) checkInputs(await deps.responses.nowMs());
          const from: ImagePayload[] = [];
          for (const ref of originals) from.push(await bytesOf(ref));
          const mask = overlay && await bytesOf(overlay);
          const body = adapter.buildBody({ request: input, from, mask });
          signal.throwIfAborted();
          const { outcome, handle } = await deps.responses.paid({ channel: "model", endpoint: input.endpoint,
            ...(input.credentialRef ? { credentialRef: input.credentialRef } : {}), authScheme: input.auth ?? adapter.authScheme, body: body.bytes, timeoutMs,
            maxResponseBytes: limits.maxResponseBytes,
            extraHeaders: { ...adapter.extraHeaders(), ...(body.contentType ? { "content-type": body.contentType } : {}) },
          }, { usage: deps.usage, signal, run, target: input, checkInputs }, (response, report) => {
            const outcome = adapter.readOutcome(new TextDecoder().decode(response.bytes), limits, report);
            return { value: { outcome, handle: response.handle }, receipt: reportedSpend(outcome.spend) };
          });
          signal.throwIfAborted();
          if (!outcome.images.length) throw createPrologueError("MODEL_RESPONSE_INVALID", "The image response carried no images.");
          const ready: ImagePayload[] = [];
          for (const source of outcome.images.slice(0, limits.maxImages)) {
            signal.throwIfAborted();
            if ("bytes" in source) ready.push(source);
            else {
              const downloaded = await deps.responses.request({ channel: "model", method: "GET", imageDownloadOf: handle,
                endpoint: source.url, authScheme: "none", body: new Uint8Array(), timeoutMs, maxResponseBytes: limits.maxImageBytes,
              }, signal, undefined, checkInputs);
              ready.push({ bytes: downloaded.bytes, mediaType: source.mediaType ?? downloaded.contentType?.split(";")[0]?.trim() });
            }
          }
          if (checkInputs) checkInputs(await deps.responses.nowMs());
          for (const image of ready) validateImage(image, limits.maxImageBytes);
          signal.throwIfAborted();
          const stages: ImageResourceStage[] = [], images: ExactRef<"resource">[] = [];
          try {
            for (const [index, image] of ready.entries()) {
              const stage = deps.resources.stage({ mediaKind: "binary", byteLength: image.bytes.byteLength, label: `generated image ${index + 1}` });
              stages.push(stage); stage.write(image.bytes);
            }
            for (const stage of stages) { signal.throwIfAborted(); images.push(stage.publish().ref); }
            return { images: Object.freeze(images), revisedPrompt: outcome.revisedPrompt };
          } catch (error) {
            for (const stage of stages) stage.discard();
            await Promise.all(images.map(ref => deps.resources.revoke(ref)));
            throw error;
          }
        } finally {
          disarm();
        }
      });
    },
  } satisfies ImageSurface;
}
/** 对方声明的类型先归一：去参数、小写，`image/jpg` / `image/pjpeg` 认作 JPEG，`image/x-png` 认作 PNG。 */
const MIME_ALIASES: Readonly<Record<string, string>> = { "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg", "image/x-png": "image/png" };
function normalizedImageType(declared: string): string {
  const bare = declared.split(";")[0]!.trim().toLowerCase();
  return MIME_ALIASES[bare] ?? bare;
}

/**
 * 字节得真是一张认得出的图（PNG / JPEG / WebP / GIF，按魔数）；对方声明了具体图片类型就得和字节对得上
 * （写法差异先归一，不算对不上；`application/octet-stream` 一类泛称不算声明）。
 */
function validateImage(image: ImagePayload, maxBytes: number): void {
  const b = image.bytes;
  if (!b.length || b.length > maxBytes) throw createPrologueError("MODEL_RESPONSE_INVALID", "Image data exceeds its byte limit.");
  const type = imageMediaType(b);
  const declared = image.mediaType === undefined ? undefined : normalizedImageType(image.mediaType);
  if (!type || declared !== undefined && declared.startsWith("image/") && declared !== type) throw createPrologueError("MODEL_RESPONSE_INVALID", "Image bytes do not match a supported image MIME type.");
}

function imageMediaType(b: Uint8Array): string | undefined {
  return b.length >= 8 && [137,80,78,71,13,10,26,10].every((n,i) => b[i] === n) ? "image/png"
    : b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255 ? "image/jpeg"
    : b.length >= 12 && new TextDecoder().decode(b.slice(0,4)) === "RIFF" && new TextDecoder().decode(b.slice(8,12)) === "WEBP" ? "image/webp"
    : b.length >= 6 && /GIF8[79]a/.test(new TextDecoder().decode(b.slice(0,6))) ? "image/gif" : undefined;
}
