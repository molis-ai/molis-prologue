import { createPrologueError, type ClockReading } from "../../kernel/core/index.js";
import { MAX_UNTRUSTED_CHARS, type ContextPack } from "../../context/core/index.js";
import type { ResourceBinding } from "../../model/core/index.js";
import { readAllBytes, type ResourceStore } from "../../resource/core/index.js";

/** 单份读取上限：现有资源发布上限，且不超过不可信字数上限的四倍字节。 */
export function textMaterialByteCeiling(resourceMaxBytes: number): number {
  return Math.min(resourceMaxBytes, 4 * MAX_UNTRUSTED_CHARS);
}

export function textMaterialOrigin(ref: { readonly id: string; readonly revision: number }): string {
  return `resource:${ref.id}@${ref.revision}`;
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
 * 可用性在读前和读后各核一次。失败不带正文或路径。
 */
export async function readFrozenTextMaterials(input: {
  readonly store: ResourceStore;
  readonly bindings: readonly ResourceBinding[];
  readonly maxItems: number;
  readonly resourceMaxBytes: number;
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
  const maxBytes = textMaterialByteCeiling(input.resourceMaxBytes);
  const out: { readonly text: string; readonly origin: string; readonly required: true }[] = [];
  for (const binding of input.bindings) {
    assertAvailability(input.store, binding, (await input.now()).wallTimeMs);
    const before = inspectExact(input.store, binding);
    assertTextHandle(before, maxBytes);
    const bytes = await readAllBytes(input.store, binding.ref, maxBytes);
    assertAvailability(input.store, binding, (await input.now()).wallTimeMs);
    inspectExact(input.store, binding);
    const text = decodeUtf8(bytes);
    if (text.length > MAX_UNTRUSTED_CHARS) {
      throw createPrologueError(
        "RESOURCE_LIMIT_EXCEEDED",
        `A mounted text resource may not exceed ${String(MAX_UNTRUSTED_CHARS)} characters; it was not sent.`,
      );
    }
    out.push({
      text,
      origin: textMaterialOrigin(binding.ref),
      required: true,
    });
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
 * 装配边界：必需文本资料必须原样出现在返回的包里。换掉的打包器不能静默丢掉它们。
 */
export function assertRequiredTextMaterialsPacked(
  pack: ContextPack,
  materials: readonly { readonly text: string; readonly origin: string }[],
): void {
  for (const material of materials) {
    const item = pack.items.find((one) => one.origin === material.origin);
    if (
      item === undefined ||
      item.source !== "source-hit" ||
      item.trust !== "data" ||
      item.required !== true ||
      item.text !== material.text
    ) {
      throw createPrologueError(
        "CONTEXT_BUDGET_EXCEEDED",
        "Required text material did not enter the context pack; nothing was sent.",
      );
    }
  }
}
