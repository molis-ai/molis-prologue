import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { readAllBytes, type ResourceStore } from "../../resource/core/index.js";

/** Literal tool input and observation text use the existing resource store. */
export function surfaceToolResources(resources: ResourceStore) {
  return {
    /*
     * 模型递的是字面量（它手上没有资源引用），落成资源是这一层的活。
     * 这样那一整段不会散在意图、回执和审批摘要里。
     */
    stageText: async (body: string) => {
      const bytes = new TextEncoder().encode(body);
      const staged = resources.stage({
        mediaKind: "text",
        byteLength: bytes.byteLength,
        label: "text to type",
      });
      staged.write(bytes);
      return staged.publish().ref;
    },
    /** The screenshot as it was kept. The tool's own limit for one picture decides whether it is sent. */
    readPicture: (ref: ExactRef<"resource">) => readAllBytes(resources, ref, Infinity),
    readText: async (ref: ExactRef<"resource">, _maxChars: number, assertCurrent?: () => void) => {
      const handle = resources.inspect(ref);
      if (handle === undefined) {
        throw createPrologueError("UI_TARGET_UNAVAILABLE", "That observation's body is no longer readable.");
      }
      // Decode each authorized chunk once. A UTF-8 scalar may span chunks.
      const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
      const parts: string[] = [];
      let offset = 0;
      while (offset < handle.byteLength) {
        assertCurrent?.();
        const chunk = await resources.readChunk(ref, offset);
        assertCurrent?.();
        offset += chunk.bytes.byteLength;
        if (!chunk.bytes.length || offset > handle.byteLength || (chunk.done && offset !== handle.byteLength)) {
          throw createPrologueError("RESOURCE_NOT_PUBLISHED", "The observation body is incomplete.");
        }
        parts.push(decoder.decode(chunk.bytes, { stream: true }));
      }
      parts.push(decoder.decode());
      return { text: parts.join(""), truncated: false };
    },
  };
}
