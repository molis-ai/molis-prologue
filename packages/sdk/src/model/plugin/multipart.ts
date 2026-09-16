import { bytesToLatin1 } from "../../kernel/core/index.js";

/**
 * 拼一份 `multipart/form-data`。
 *
 * 出图的改图那条路和听写那条路都要它：两边都要把一段二进制和几个文本
 * 字段一起发上去，而这件事只有一种拼法。**分两处写就有两份分隔串逻辑**，
 * 而下面那段说的坑正好是最容易在第二份里漏掉的。
 */

/** 一段二进制。名字和文件名由调用方给——对方按这两样认字段。 */
export interface MultipartFile {
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly mediaType: string | undefined;
}

export interface MultipartPart {
  readonly name: string;
  readonly value: string | MultipartFile;
}

/**
 * 找一个**不出现在任何一段内容里**的分隔串。
 *
 * 固定分隔串在文本表单上没事，在二进制内容上是个真的坑：那几个字节随机
 * 撞上的概率不是零，而撞上那一次请求体会从中间裂开——对方收到的是一份
 * 缺了一半的表单，报错也不会提到分隔串。
 */
function chooseBoundary(values: readonly (string | MultipartFile)[]): string {
  const haystacks = values.map((one) =>
    typeof one === "string" ? one : bytesToLatin1(one.bytes),
  );
  for (let salt = 0; ; salt += 1) {
    const candidate = `prologue-${salt.toString(36)}-boundary`;
    if (!haystacks.some((one) => one.includes(candidate))) {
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
    chunks.push(new TextEncoder().encode(value));
  };
  for (const part of parts) {
    text(`--${boundary}\r\n`);
    if (typeof part.value === "string") {
      text(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n${part.value}\r\n`);
      continue;
    }
    text(
      `Content-Disposition: form-data; name="${part.name}"; filename="${part.value.filename}"\r\n` +
        `Content-Type: ${part.value.mediaType ?? "application/octet-stream"}\r\n\r\n`,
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
