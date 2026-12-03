import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { McpSnapshot } from "./connection.js";

/**
 * Does `uri` still stand after the snapshot moved from `then` to `now`? A refresh or reconnect alone does not void a
 * read: only a URI that was listed then and is gone now does. URIs that were never listed (templates, direct reads)
 * are the server's to answer. A new list that was cut short (`truncated` names `resources`) cannot say "gone", so the
 * URI counts as still offered.
 */
export function mcpUriStillOffered(then: McpSnapshot, now: McpSnapshot, uri: string): boolean {
  return then === now
    || !then.resources.includes(uri)
    || now.resources.includes(uri)
    || now.truncated?.includes("resources") === true;
}

/** Upper bound on remembered resource-page tokens per runner to avoid unbounded memory growth. */
const MAX_ISSUED_PAGES = 1_024;

/** Only references issued by this runner can be paged; bytes remain in ResourceStore. */
export function createMcpResourcePages(port: {
  readChunk(ref: ExactRef<"resource">, offset: number, length: number): Promise<{ bytes: Uint8Array; done: boolean }>;
  byteLength(ref: ExactRef<"resource">): number | undefined;
  readonly maxBytes: number;
  readonly maxChunkBytes: number;
  readonly maxLines: number;
}) {
  const issued = new Map<string, {
    ref: ExactRef<"resource">; connection: string; uri: string; snapshot: McpSnapshot;
    mimeType: string | undefined; dropped: number;
  }>();
  return {
    remember(held: {
      ref: ExactRef<"resource">; connection: string; uri: string; snapshot: McpSnapshot;
      mimeType: string | undefined; dropped: number;
    }): void {
      issued.delete(held.ref.id);
      issued.set(held.ref.id, held);
      while (issued.size > MAX_ISSUED_PAGES) {
        const oldest = issued.keys().next().value;
        if (oldest === undefined) break;
        issued.delete(oldest);
      }
    },
    async read(request: {
      resource: string; connection: string; uri: string; snapshot: McpSnapshot;
      offset: number; maxBytes?: number;
    }) {
      const held = issued.get(request.resource);
      if (!held || held.connection !== request.connection || held.uri !== request.uri) {
        throw createPrologueError("MCP_NOT_CONNECTED", "This resource reference is not valid for this runner and connection. Start a new read explicitly; nothing was fetched.");
      }
      issued.delete(request.resource);
      issued.set(request.resource, held);
      if (!mcpUriStillOffered(held.snapshot, request.snapshot, request.uri)) {
        throw createPrologueError("MCP_NOT_CONNECTED", "That server no longer lists this resource; nothing was fetched.");
      }
      const totalBytes = port.byteLength(held.ref);
      if (totalBytes === undefined) {
        issued.delete(request.resource);
        throw createPrologueError("RESOURCE_NOT_PUBLISHED", "This MCP resource is no longer available; nothing was fetched.");
      }
      if (!Number.isSafeInteger(request.offset) || request.offset < 0 || request.offset > totalBytes
          || (request.maxBytes !== undefined && (!Number.isSafeInteger(request.maxBytes) || request.maxBytes < 4))) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Use a returned byte offset and max_bytes of at least 4.");
      }
      // Reserve space for source, range and continuation metadata in the observation.
      const limit = Math.min(request.maxBytes ?? port.maxBytes, port.maxBytes - 512, port.maxChunkBytes - 3);
      const lines = port.maxLines - 8;
      if (limit < 4 || lines < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "The configured tool observation is too small to show an MCP resource page.");
      const chunk = await port.readChunk(held.ref, request.offset, limit + 3);
      let end = Math.min(limit, chunk.bytes.byteLength);
      // A page ends before an incomplete UTF-8 character. The caller uses nextOffset.
      while (end > 0 && end < chunk.bytes.byteLength && (chunk.bytes[end]! & 0xc0) === 0x80) end--;
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(chunk.bytes.subarray(0, end)); }
      catch { throw createPrologueError("TOOL_ARGUMENTS_INVALID", "That offset cuts a UTF-8 character; use the next_offset returned by the previous page."); }
      let seen = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "\n" && ++seen === lines) { text = text.slice(0, i + 1); break; }
      }
      // Keep ordinary document lines together so pagination does not look like
      // missing or damaged source text. Oversized single lines still make progress.
      if (request.offset + new TextEncoder().encode(text).byteLength < totalBytes) {
        const newline = text.lastIndexOf("\n");
        if (newline >= 0) text = text.slice(0, newline + 1);
      }
      const nextOffset = request.offset + new TextEncoder().encode(text).byteLength;
      return { text, ref: held.ref.id, mimeType: held.mimeType, dropped: held.dropped,
        offset: request.offset, nextOffset, totalBytes, done: nextOffset === totalBytes };
    },
  };
}
