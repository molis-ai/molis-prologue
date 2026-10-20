import { createPrologueError } from "../../kernel/core/index.js";
import type { AttachmentSubstitution } from "../../host/core/index.js";
import type { ResourceBinding, WireAttachment } from "../../model/core/index.js";
import type { ResourceStore } from "./publish.js";

/**
 * 解析一次调用的附件。
 *
 * 三件事按顺序发生，**任何一件不过就一个字节都不出网**：
 * 1. 血缘核对——身份对不上或链断了，硬失败。
 * 2. 拿到 Host 暂存位置和类型。**这里从不返回字节。**
 * 3. 生成本次调用专用的占位串。
 */
export interface BoundAttachments {
  /** 给 adapter 写进请求体的。只有占位串和类型。 */
  readonly wire: readonly WireAttachment[];
  /** 给 Host 在派出那一刻替换用的。只有占位串和 stageId。 */
  readonly substitutions: readonly AttachmentSubstitution[];
}

export function bindAttachments(input: {
  readonly store: ResourceStore;
  readonly bindings: readonly ResourceBinding[];
  /**
   * 本次调用的占位串随机段。**必须每次不同且不可预测**——固定串意味着
   * 消息正文里写上同一串，就能让 Host 把图片替到攻击者选的位置去。
   */
  readonly nonce: string;
  /**
   * Host 给的时刻。**过期判定必须用它**——领域代码不直取系统时钟，
   * 否则虚拟钟拨快就测不出「过期之后发不出去」。
   */
  readonly nowMs: number;
}): BoundAttachments {
  const wire: WireAttachment[] = [];
  const substitutions: AttachmentSubstitution[] = [];

  for (const [index, binding] of input.bindings.entries()) {
    // 一、还在不在。过期是稳定错误，不是空正文——返回空会让下游
    // 以为这份资源本来就没内容。
    input.store.assertUsable(binding.ref, input.nowMs);

    // 二、血缘。**在拿到任何位置信息之前**——身份不对就到此为止。
    input.store.assertUsableAs(binding.ref, binding.as);

    // 三、位置和类型。字节仍在 Host 那边。
    const host = input.store.hostRefOf(binding.ref);
    if (host === undefined) {
      throw createPrologueError(
        "RESOURCE_NOT_PUBLISHED",
        "That resource's bytes are not held by the Host; it cannot be attached to a model call.",
      );
    }

    // 结尾的 `-END` 让任何一个占位串都不是另一个的一段。序号不定宽，没有结尾时
    // `…-1` 是 `…-10` 到 `…-19` 的开头，Host 要求每个恰好出现一次，从第 11 张图起整次拒发。
    const placeholder = `PROLOGUE-ATTACHMENT-${input.nonce}-${index}-END`;
    wire.push({ placeholder, mediaType: host.mediaType });
    substitutions.push({ placeholder, stageId: host.stageId });
  }

  return { wire, substitutions };
}
