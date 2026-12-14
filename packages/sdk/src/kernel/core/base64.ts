/**
 * base64 与字节之间的来回。
 *
 * ## 为什么在这一册
 *
 * 三处要它，而三处的**运行环境不一样**：桌面 Host 跑在 Node 里，Tauri 那
 * 份跑在 WebView 里，而协议 adapter（出图、听写）**两边都可能跑**——它们
 * 由根入口装配，而根入口是 host-agnostic 的。
 *
 * ## 为什么不用 `Buffer`
 *
 * 出图那条线原来写的是 `Buffer.from(text, "base64")`。它在 Node 上没问题，
 * 在 WebView 里是一句 `ReferenceError`——而那台 Runtime 是照着「根入口不
 * 含任何 Host 实现」装起来的，它有理由以为自己两边都跑得了。**崩在调用
 * 那一刻**，不是装配那一刻，所以装好之后看起来一切正常。
 *
 * `atob` / `btoa` 两边都有。它们收发的是「一个字符一个字节」的字符串，
 * 所以下面那两圈循环是必须的——直接 `TextEncoder` 会把 0x80 以上的每个
 * 字节编成两个。
 */

/** base64 → 字节。**解不出来就抛**，不回半份。 */
export function decodeBase64(encoded: string): Uint8Array {
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let at = 0; at < raw.length; at += 1) {
    bytes[at] = raw.charCodeAt(at);
  }
  return bytes;
}

/**
 * 字节 → 「一个字符一个字节」的字符串。
 *
 * 拿来在二进制里找子串（挑 multipart 分隔串就靠它）。**不是文本解码**：
 * 这串字符不该给人看，也不该当成 UTF-8 再解一次。
 */
export function bytesToLatin1(bytes: Uint8Array): string {
  let out = "";
  // 分段拼：一次 `String.fromCharCode(...bytes)` 在几兆的输入上会把调用栈
  // 撑爆，而这条路上进来的正是几兆的图片。
  const step = 8192;
  for (let at = 0; at < bytes.length; at += step) {
    out += String.fromCharCode(...bytes.subarray(at, at + step));
  }
  return out;
}

/** Avoid expanding arbitrary bytes to JS numbers or a binary JS string on older WebViews. */
export function encodeBase64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (native) return native.call(bytes);
  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const ascii = new Uint8Array(Math.ceil(bytes.length / 3) * 4);
  for (let i = 0, to = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    ascii[to++] = digits.charCodeAt(n >>> 18);
    ascii[to++] = digits.charCodeAt((n >>> 12) & 63);
    ascii[to++] = digits.charCodeAt((n >>> 6) & 63);
    ascii[to++] = digits.charCodeAt(n & 63);
  }
  if (bytes.length % 3) ascii.fill(61, ascii.length - (3 - bytes.length % 3));
  return new TextDecoder().decode(ascii);
}
