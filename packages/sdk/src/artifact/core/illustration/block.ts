import { renderDrawing } from "./render.js";
import { readIllustration } from "./legacy.js";
import { readVisual } from "./visual.js";
import type { VisualKind, Visual } from "./types.js";
import { DrawingError } from "./error.js";

export const visualStart = "<<<VISUAL>>>";
export const visualEnd = "<<<END_VISUAL>>>";

// Only call on a complete, standalone block. The consumer owns Markdown, streaming,
// authorization and when (or whether) to attach a figure to its document.
function parse(block: string, offer: VisualKind, drawingOnly: boolean) {
  if (typeof block !== "string" || block.length > 37000) return;
  const lines = block.trim().replace(/\r\n?/g, "\n").split("\n");
  if (
    lines.length < 4 ||
    lines.shift() !== visualStart ||
    lines.pop() !== visualEnd ||
    lines.some((line) => [visualStart, visualEnd].includes(line.trim()))
  )
    return;
  // A caption on its own line is harmless for an illustrated plate. Never
  // search through prose for a payload or recover any executable format.
  const first = lines.shift()!.trim();
  const caption = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}\p{P} \u3000]{0,299}$/u.test(first) && !/[{}`\\]/.test(first);
  const header = caption ? lines.shift()! : first;
  if (new TextEncoder().encode(header).byteLength > 3072) return;
  const meta: unknown = JSON.parse(header);
  if (!meta || typeof meta !== "object" || !("kind" in meta)) return;
  const source = lines.join("\n");
  if (meta.kind === "illustration") return renderDrawing(meta, source);
  if (drawingOnly || caption) return;
  if (meta.kind === "svg") return readIllustration(meta, source);
  return readVisual(meta, source, offer);
}

/** Only "web" admits opaque, untrusted executable text. The host must isolate
 * it. "motion" admits declarative animation and static images, never HTML. */
export function decodeVisual(block: string, offer?: VisualKind, drawingOnly = false): Visual | undefined {
  if (offer !== "svg" && offer !== "motion" && offer !== "web") return;
  try {
    return parse(block, offer, drawingOnly);
  } catch {
    return undefined;
  }
}

/** A model may check a proposed revision without publishing it. No raw input,
 * image, exception detail from JSON.parse or prior turn is part of the receipt. */
export function checkIllustration(input: unknown) {
  if (input && typeof input === "object" && "draft" in input && typeof input.draft === "string") {
    try {
      if (parse(input.draft, "svg", true)) return { status: "valid" } as const;
    } catch (error) {
      if (error instanceof DrawingError) return { status: "invalid", issue: error.message } as const;
    }
  }
  return { status: "invalid", issue: "Expected one complete illustration block" } as const;
}

export const illustrationTool = {
  name: "check_illustration",
  description:
    "可选。检查一份静态插画草稿能否绘制。draft 是含首尾标记的完整 illustration 块。只反馈格式、几何和排版问题，不判断内容。检查不会展示草稿。交付时在最终答复附完整定稿。",
  parameters: {
    type: "object",
    properties: { draft: { type: "string" } },
    required: ["draft"],
    additionalProperties: false,
  },
} as const;
