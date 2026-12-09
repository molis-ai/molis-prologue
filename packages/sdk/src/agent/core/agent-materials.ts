import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import { inboundHoldSpans, type ContextPack } from "../../context/core/index.js";
import type { ResourceBinding } from "../../model/core/index.js";
import { readAllBytes, type ResourceStore } from "../../resource/core/index.js";

function textMaterialOrigin(ref: { readonly id: string; readonly revision: number }): string {
  return `resource:${ref.id}@${ref.revision}`;
}

/**
 * 一份挂载文本切成几段进包。**不截、不拒**：App 声明了单条不可信内容上限（`config.context.maxUntrustedChars`）
 * 就切成每段不超过它的几段，没声明就整份一段；放不放得下由窗口说了算（必需项放不下整包失败、零出网）。一段放得下就一段、出处不变；
 * 多段时出处是 `resource:<id>@<rev>#<第几段>/<共几段>`。不劈开代理对。
 *
 * 切之前先对整段做入站筛选（`inboundHoldSpans`），切点挪到命中之前：一句可疑的话不会被切成两半、两边都漏筛。
 */
function textMaterialParts(text: string, origin: string, maxChars: number | undefined): readonly { readonly text: string; readonly origin: string }[] {
  if (maxChars === undefined || text.length <= maxChars) return [{ text, origin }];
  const step = Math.max(1, Math.floor(maxChars));
  const holds = inboundHoldSpans(text);
  const parts: string[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + step);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) {
      if (end > start + 1) {
        end -= 1;
      } else {
        // `step === 1` 且开头是高位代理：不能退回到 `start` 造成死循环，若紧跟低位代理则整对带走。
        const next = text.charCodeAt(end);
        if (next >= 0xdc00 && next <= 0xdfff) end += 1;
      }
    }
    for (let moved = true; moved;) {
      moved = false;
      for (const hold of holds) {
        if (hold.start > start && hold.start < end && hold.end > end) {
          end = hold.start;
          moved = true;
        }
      }
    }
    if (end <= start) {
      end = Math.min(text.length, start + step);
    }
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts.map((part, index) => ({ text: part, origin: `${origin}#${String(index + 1)}/${String(parts.length)}` }));
}

function sameResourceRef(
  held: { readonly kind: string; readonly id: string; readonly revision: number },
  wanted: { readonly kind: string; readonly id: string; readonly revision: number },
): boolean {
  return held.kind === wanted.kind && held.id === wanted.id && held.revision === wanted.revision;
}

function rejectUnusable(): never {
  throw createPrologueError(
    "RESOURCE_NOT_PUBLISHED",
    "That text resource is not published at the exact ref this run froze; it was not sent.",
  );
}

function inspectExact(
  store: Pick<ResourceStore, "inspect">,
  binding: ResourceBinding,
): NonNullable<ReturnType<ResourceStore["inspect"]>> {
  const handle = store.inspect(binding.ref);
  if (handle === undefined || !sameResourceRef(handle.ref, binding.ref)) {
    rejectUnusable();
  }
  return handle;
}

function assertTextHandle(handle: NonNullable<ReturnType<ResourceStore["inspect"]>>, maxBytes: number): void {
  if (handle.mediaKind !== "text") {
    throw createPrologueError(
      "RESOURCE_DECLARATION_INVALID",
      "A mounted text resource must be a published text resource; it was not sent.",
    );
  }
  if (handle.byteLength > maxBytes) {
    throw createPrologueError(
      "RESOURCE_LIMIT_EXCEEDED",
      `A mounted text resource may not exceed ${String(maxBytes)} bytes; it was not sent.`,
    );
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    // 原资源中的 U+FEFF 也属于选定正文，不按文件编码标记剥掉。
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw createPrologueError(
      "RESOURCE_DECLARATION_INVALID",
      "A mounted text resource must be valid UTF-8; it was not sent.",
    );
  }
}

function assertAvailability(
  store: Pick<ResourceStore, "assertUsable" | "assertUsableAs">,
  binding: ResourceBinding,
  nowMs: number,
): void {
  store.assertUsable(binding.ref, nowMs);
  store.assertUsableAs(binding.ref, binding.as);
}

/**
 * 按开始时冻住的引用读原文。**读的是那一份资源，不是「现在的最新版」。**
 *
 * 可用性在读前和读后各核一次。失败不带正文或路径。单份大小只受资源发布上限（`config.resource.publish.maxBytes`）
 * 约束；长文切段进包（`textMaterialParts`），整体放不放得下交给窗口。
 */
export async function readFrozenTextMaterials(input: {
  readonly store: ResourceStore;
  readonly bindings: readonly ResourceBinding[];
  readonly maxItems: number;
  readonly resourceMaxBytes: number;
  /** App 声明的单条不可信内容上限；长文按它切段。没有就整份一段。 */
  readonly maxUntrustedChars?: number;
  readonly now: () => Promise<ClockReading>;
}): Promise<readonly { readonly text: string; readonly origin: string; readonly required: true }[]> {
  if (input.bindings.length === 0) {
    return [];
  }
  if (input.bindings.length > input.maxItems) {
    throw createPrologueError(
      "RESOURCE_LIMIT_EXCEEDED",
      `A run may mount at most ${String(input.maxItems)} text resources; nothing was sent.`,
    );
  }
  const maxBytes = input.resourceMaxBytes;
  const out: { readonly text: string; readonly origin: string; readonly required: true }[] = [];
  for (const binding of input.bindings) {
    assertAvailability(input.store, binding, (await input.now()).wallTimeMs);
    const before = inspectExact(input.store, binding);
    assertTextHandle(before, maxBytes);
    const bytes = await readAllBytes(input.store, binding.ref, maxBytes);
    assertAvailability(input.store, binding, (await input.now()).wallTimeMs);
    inspectExact(input.store, binding);
    for (const part of textMaterialParts(decodeUtf8(bytes), textMaterialOrigin(binding.ref), input.maxUntrustedChars)) {
      out.push({ ...part, required: true });
    }
  }
  return out;
}

/**
 * 每轮模型派出前复核冻住的文本引用。**只核生命周期和派生身份，不重读正文。**
 */
export function revalidateTextResourceBindings(
  store: Pick<ResourceStore, "assertUsable" | "assertUsableAs">,
  bindings: readonly ResourceBinding[],
  nowMs: number,
): void {
  for (const binding of bindings) {
    assertAvailability(store, binding, nowMs);
  }
}

/**
 * 装配边界：每段必需文本资料都得以**数据**身份、必需项出现在返回的包里。换掉的打包器不能静默丢掉它们，
 * 也不能把它们提成指令；正文怎么装（分块、摘要）归打包器，这里只核出处。
 */
export function assertRequiredTextMaterialsPacked(
  pack: ContextPack,
  materials: readonly { readonly origin: string }[],
): void {
  for (const material of materials) {
    const item = pack.items.find((one) => one.origin === material.origin);
    if (
      item === undefined ||
      item.source !== "source-hit" ||
      item.trust !== "data" ||
      item.required !== true
    ) {
      throw createPrologueError(
        "CONTEXT_BUDGET_EXCEEDED",
        "Required text material did not enter the context pack; nothing was sent.",
      );
    }
  }
}
