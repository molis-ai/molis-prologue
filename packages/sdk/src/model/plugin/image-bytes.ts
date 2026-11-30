import { createPrologueError, decodeBase64 } from "../../kernel/core/index.js";
/** 对方给的 base64：先去掉换行与空白（几家按 76 列折行），再核字符集、填充与单张上限。 */
export function imageBytes(raw: string, maxBytes: number): Uint8Array {
  const value = raw.replace(/\s+/gu, "");
  const padding = value.indexOf("=");
  const validPadding = padding === -1 || padding >= value.length - 2 && value.slice(padding) === "=".repeat(value.length - padding);
  if (!value || value.length > Math.ceil(maxBytes / 3) * 4 || value.length % 4 !== 0 || /[^A-Za-z0-9+/=]/u.test(value) || !validPadding) throw createPrologueError("MODEL_RESPONSE_INVALID", "Image data is invalid or exceeds its byte limit.");
  const bytes = decodeBase64(value);
  if (!bytes.length || bytes.length > maxBytes) throw createPrologueError("MODEL_RESPONSE_INVALID", "Image data exceeds its byte limit.");
  return bytes;
}
