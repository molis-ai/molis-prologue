/**
 * 拼一份 `multipart/form-data`。
 *
 * 出图的改图那条路和听写那条路都要它：两边都要把一段二进制和几个文本
 * 字段一起发上去，而这件事只有一种拼法。**分两处写就有两份分隔串逻辑**，
 * 而下面那段说的坑正好是最容易在第二份里漏掉的。
 */

const UTF8 = new TextEncoder();

/** 一段二进制。名字和文件名由调用方给——对方按这两样认字段。 */
export interface MultipartFile {
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly mediaType: string | undefined;
}

interface MultipartPart {
  readonly name: string;
  readonly value: string | MultipartFile;
}

function bytesContains(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.byteLength === 0) return true;
  if (needle.byteLength > haystack.byteLength) return false;
  const first = needle[0]!;
  const limit = haystack.byteLength - needle.byteLength;
  let at = haystack.indexOf(first);
  while (at !== -1 && at <= limit) {
    let matched = true;
    for (let i = 1; i < needle.byteLength; i += 1) {
      if (haystack[at + i] !== needle[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
    at = haystack.indexOf(first, at + 1);
  }
  return false;
}

/** 清洗 `Content-Disposition` 引号参数中的引号与 CRLF，防止注入额外头部。 */
function escapeDispositionParam(value: string): string {
  return value.replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/"/g, "%22");
}

/** 剥除 MIME 头部值中的 CR/LF，防止拼出伪造头部行。 */
function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

/**
 * 找一个**不出现在任何一段内容里**的分隔串。
 *
 * 固定分隔串在文本表单上没事，在二进制内容上是个真的坑：那几个字节随机
 * 撞上的概率不是零，而撞上那一次请求体会从中间裂开——对方收到的是一份
 * 缺了一半的表单，报错也不会提到分隔串。
 */
function chooseBoundary(values: readonly (string | MultipartFile)[]): string {
  for (let salt = 0; ; salt += 1) {
    const candidate = `prologue-${salt.toString(36)}-boundary`;
    const candidateBytes = UTF8.encode(candidate);
    const collides = values.some((one) =>
      typeof one === "string"
        ? one.includes(candidate)
        : bytesContains(one.bytes, candidateBytes),
    );
    if (!collides) {
      return candidate;
    }
  }
}

/** 拼好的表单：字节和它的类型。**两样一起回**——分隔串只有这儿知道。 */
export function buildMultipart(parts: readonly MultipartPart[]): {
  readonly bytes: Uint8Array;
  readonly contentType: string;
} {
  const boundary = chooseBoundary(parts.map((one) => one.value));
  const chunks: Uint8Array[] = [];
  const text = (value: string): void => {
    chunks.push(UTF8.encode(value));
  };
  for (const part of parts) {
    text(`--${boundary}\r\n`);
    const safeName = escapeDispositionParam(part.name);
    if (typeof part.value === "string") {
      text(`Content-Disposition: form-data; name="${safeName}"\r\n\r\n${part.value}\r\n`);
      continue;
    }
    const safeFilename = escapeDispositionParam(part.value.filename);
    const safeMediaType = sanitizeHeaderValue(part.value.mediaType ?? "application/octet-stream");
    text(
      `Content-Disposition: form-data; name="${safeName}"; filename="${safeFilename}"\r\n` +
        `Content-Type: ${safeMediaType}\r\n\r\n`,
    );
    chunks.push(part.value.bytes);
    text("\r\n");
  }
  text(`--${boundary}--\r\n`);
  const total = chunks.reduce((sum, one) => sum + one.byteLength, 0);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { bytes, contentType: `multipart/form-data; boundary=${boundary}` };
}
