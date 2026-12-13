import { createPrologueError, validateExactRef, sniffMediaType, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import { exactResource, readAllBytes, type ResourceStore } from "./publish.js";
import { parseDocument, pickParser, type DocumentParser, type ParsedDocument, type ParseLimits } from "./parse.js";

interface ParseSource {
  readonly resources: Pick<ResourceStore, "stageDerived" | "inspect" | "assertUsable" | "readChunk" | "adoptHostBytes" | "publishHostBytes" | "revoke">;
  readonly parsers: readonly DocumentParser[];
  readonly limits: ParseLimits;
  readonly now: () => Promise<number>;
  readonly ready: () => void;
}
/**
 * 像不像文本：没有 NUL、也没有别的 C0 控制字符（制表、换行、回车、换页、垂直制表与 ESC——终端日志里的颜色码——除外），
 * 而且整份是合法 UTF-8。只用来给认不出的字节定一个最弱的类型，判错了也只是交给文本解析器去说「解不出」。
 */
function looksLikeText(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte < 0x20 && !(byte >= 0x09 && byte <= 0x0d) && byte !== 0x1b) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * 类型认不出时定一个（113-7 OM-C12）：整份是合法 UTF-8 且没有 NUL 就是 `text/plain`，照常交给装上的解析器挑——
 * **这里不解码**，解不解、怎么解（BOM、空文件、坏序列）归那个解析器（如 `createBasicTextDocumentParser()`）。
 * 不是文本的照旧说认不出、不猜：猜错了解析器会把一份别的东西当成 PDF 读，而读出来的「文本」看起来像文本。
 */
function typeOfText(bytes: Uint8Array, unknown: string, type = "text/plain"): string {
  if (looksLikeText(bytes)) return type;
  throw createPrologueError("RESOURCE_PARSER_UNAVAILABLE", unknown);
}

/**
 * 挑解析器；没有认这种类型的就照合同报不可用、解析次数为零。纯文本那一种多提一句官方默认件（`D-46`）：
 * 「没装文本解析器」是最常见的那一种漏装。
 */
function parserFor(parsers: readonly DocumentParser[], mediaType: string): DocumentParser {
  try {
    return pickParser(parsers, mediaType);
  } catch (error) {
    if (mediaType !== "text/plain") throw error;
    throw createPrologueError(
      "RESOURCE_PARSER_UNAVAILABLE",
      "Nothing on this build parses text/plain; nothing was parsed. " +
        "Assemble a text parser in slots[\"document-parser\"] (for example createBasicTextDocumentParser()).",
    );
  }
}

function publishParsed(source: ParseSource, parent: ExactRef<"resource">, label: string, parsed: ParsedDocument) {
  const bytes = new TextEncoder().encode(parsed.text);
  const stage = source.resources.stageDerived({ label, mediaKind: "text", byteLength: bytes.byteLength }, { parent, kind: "output" });
  try {
    stage.write(bytes);
    return { ref: { ...stage.publish().ref }, ...parsed };
  } catch (error) { stage.discard(); throw error; }
}

/** Read and publish against the same immutable resource. No parser dispatch or publication after withdrawal. */
export async function parseResourceSource(source: ParseSource, input: ExactRef<"resource">) {
  const { resources, parsers, limits, ready } = source;
  ready();
  const ref = exactResource(input);
  const held = resources.inspect(ref);
  if (!held) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "That resource is not published; nothing was parsed.");
  const known = held.mediaType === undefined ? undefined : pickParser(parsers, held.mediaType);
  if (held.mediaType === undefined && !parsers.some(one => one.mediaTypes.includes("text/plain"))) {
    throw createPrologueError("RESOURCE_PARSER_UNAVAILABLE", "This build cannot tell what kind of bytes that resource holds, and nothing on it parses text/plain; " +
      "nothing was read or parsed. If it is text, assemble a text parser in slots[\"document-parser\"] (for example createBasicTextDocumentParser()).");
  }
  if (held.byteLength > limits.maxBytes) throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", "That resource is over the byte limit for parsing.");
  const active = (atMs: number) => { ready(); resources.assertUsable(ref, atMs); };
  active(await source.now());
  const bytes = await readAllBytes({ readChunk: (...args) => { ready(); return resources.readChunk(...args); } }, ref, limits.maxBytes);
  active(await source.now());
  const mediaType = held.mediaType ?? typeOfText(bytes, "This build cannot tell what kind of bytes that resource holds; nothing was parsed.");
  const parsed = await parseDocument({ parser: known ?? parserFor(parsers, mediaType), bytes, mediaType, limits });
  active(await source.now());
  return publishParsed(source, ref, `text from ${held.label}`, parsed);
}

/** The Host owns the file. A later edit at the same path cannot take the place of the parsed original. */
export async function parseWorkspaceSource(source: ParseSource, host: Pick<PrologueHost, "readBytes">,
  root: ExactRef<"authorized-root">, path: string) {
  const { resources, parsers, limits, ready } = source;
  ready();
  const rootRef = validateExactRef(root, "authorized-root");
  if (rootRef.revision !== 1) throw createPrologueError("ROOT_NOT_FOUND", "That directory grant revision is unavailable.");
  const max = limits.maxBytes;
  const { bytes, totalBytes, digest, mediaType: declared } = await host.readBytes({ rootRef, path, offset: 0, length: Math.max(max, 1) });
  ready();
  if (totalBytes > max) throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", `"${path}" is over the ${String(max)}-byte ceiling for parsing; nothing was parsed.`);
  if (totalBytes !== bytes.byteLength) throw createPrologueError("WORKSPACE_READ_FAILED", "The file could not be read completely.");
  const mediaType = declared === undefined || declared === "text/plain" || declared === "text/markdown" || declared === "application/json"
    ? sniffMediaType(bytes) ?? typeOfText(bytes, `This build cannot tell what kind of file "${path}" is; nothing was parsed.`, declared)
    : declared;
  const parsed = await parseDocument({ parser: parserFor(parsers, mediaType), bytes, mediaType, limits });
  ready();
  const readOriginal = async (offset: number, length: number) => {
    const chunk = await host.readBytes({ rootRef, path, offset, length });
    if (chunk.digest !== digest || chunk.totalBytes !== totalBytes) {
      throw createPrologueError("RESOURCE_NOT_PUBLISHED", "The original file changed since it was parsed.");
    }
    return { bytes: chunk.bytes, done: offset + chunk.bytes.byteLength >= totalBytes };
  };
  // The parser may have yielded while an application changed or withdrew the file.
  // readBytes returns identity for the entire file, even for a one-byte window.
  await readOriginal(0, 1);
  ready();
  const original = resources.adoptHostBytes({
    stageId: `document:${rootRef.id}:${path}`, byteLength: totalBytes, digest, label: path, mediaType,
  }, readOriginal, async () => undefined);
  try {
    resources.publishHostBytes(original);
    return publishParsed(source, original, `${path} (text)`, parsed);
  } catch (error) { await resources.revoke(original); throw error; }
}
