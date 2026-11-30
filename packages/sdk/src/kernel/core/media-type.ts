/**
 * 按**头几个字节**认这是什么。
 *
 * **不看扩展名，也不看调用方说的。** 把 `evil.exe` 改名成 `cat.png` 能
 * 骗过扩展名，骗不过前几个字节；而一个说自己是 PNG 的请求参数，说的是
 * 它希望别人怎么当它。
 *
 * 住在 `kernel` 是因为**认这件事不该有两份**：Host 吸入本机文件时要认，
 * 资源库收下一串内存里的字节时也要认。两处各写一份的话，同一份字节在
 * 两条路上会得到两个答案——而那种分岔只在很远的地方才看得出来。
 *
 * **认不出来回 `undefined`，不回 `application/octet-stream`。** 后者是
 * 一个答案，而这里的实情是「没有答案」：一个收 `application/octet-stream`
 * 的解析器会以为自己被点名了。
 */
/**
 * 嗅探只看前这么多字节。**调用方多给也只看这一段**：Host 吸入那侧给的是
 * 第一块（64 KiB），发布那侧给的是正文开头——各看各的长度的话，同一份
 * DOCX 会因为 `word/` 落在第 5 KiB 而在两条路上得到两个答案。
 */
export const MEDIA_SNIFF_BYTES = 4096;

export function sniffMediaType(bytes: Uint8Array): string | undefined {
  const head = bytes.subarray(0, MEDIA_SNIFF_BYTES);
  const at = (index: number): number | undefined => head[index];
  const ascii = (from: number, to: number): string =>
    String.fromCharCode(...[...head.slice(from, to)].map((one) => one & 0xff));

  if (
    head.length >= 8 &&
    at(0) === 0x89 &&
    ascii(1, 4) === "PNG" &&
    at(4) === 0x0d &&
    at(5) === 0x0a &&
    at(6) === 0x1a &&
    at(7) === 0x0a
  ) {
    return "image/png";
  }
  if (head.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) {
    return "image/jpeg";
  }
  if (head.length >= 6 && ascii(0, 4) === "GIF8") {
    return "image/gif";
  }
  if (head.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return "image/webp";
  }
  if (head.length >= 5 && ascii(0, 5) === "%PDF-") {
    return "application/pdf";
  }
  /*
   * 音频那几种是这一轮加的：转写要认得出「这是一段录音」，而它和图片
   * 走的是同一个口。
   */
  if (head.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") {
    return "audio/wav";
  }
  if (head.length >= 3 && ascii(0, 3) === "ID3") {
    return "audio/mpeg";
  }
  if (head.length >= 2 && at(0) === 0xff && (at(1)! & 0xe0) === 0xe0) {
    // MPEG 帧头。ID3 标签缺席时的 MP3 就长这样。
    return "audio/mpeg";
  }
  if (head.length >= 4 && ascii(0, 4) === "OggS") {
    return "audio/ogg";
  }
  if (head.length >= 12 && ascii(4, 8) === "ftyp") {
    /*
     * MP4 家族。`ftyp` 之后那个主 brand 说得清的只有 `M4A ` / `M4B `
     * （iTunes 的音频 / 有声书）——那两种报 `audio/mp4`。别的 brand
     * （`isom`、`mp42`……）音频视频都有，分不出就报容器本身，别猜：
     * 猜错了会把一段视频喂给转写。
     */
    const brand = ascii(8, 12);
    return brand === "M4A " || brand === "M4B " ? "audio/mp4" : "video/mp4";
  }
  if (head.length >= 4 && ascii(0, 4) === "fLaC") {
    return "audio/flac";
  }
  if (head.length >= 4 && at(0) === 0x1a && at(1) === 0x45 && at(2) === 0xdf && at(3) === 0xa3) {
    /*
     * EBML 容器。头里写着 DocType：`webm` 才报 WebM；`matroska`（MKV）
     * 不在这一轮认的范围里，认不出就是 `undefined`。
     */
    return ascii(4, Math.min(head.length, 64)).includes("webm") ? "video/webm" : undefined;
  }
  if (head.length >= 4 && ascii(0, 4) === "PK\x03\x04") {
    /*
     * ZIP 本地文件头。DOCX 也是 ZIP：条目名是明文，`word/` 出现在头里
     * 就是 Word 文档。条目在头后面才出现的那种，照容器本身报 ZIP。
     */
    return ascii(0, head.length).includes("word/")
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/zip";
  }
  if (isSvg(ascii(0, head.length))) {
    return "image/svg+xml";
  }
  return undefined;
}

/**
 * SVG 是文本：跳过 BOM、空白、`<?xml …?>`、注释和 `<!DOCTYPE …>` 之后，
 * **第一个元素必须是 `<svg`**。只看「里面有没有 `<svg`」会把内嵌图标的
 * HTML 认成 SVG。
 */
function isSvg(text: string): boolean {
  let rest = text.startsWith("\xef\xbb\xbf") ? text.slice(3) : text;
  for (;;) {
    rest = rest.trimStart();
    const close = rest.startsWith("<?") ? "?>" : rest.startsWith("<!--") ? "-->" : rest.startsWith("<!") ? ">" : undefined;
    if (close === undefined) {
      break;
    }
    const end = rest.indexOf(close);
    if (end < 0) {
      return false;
    }
    rest = rest.slice(end + close.length);
  }
  return /^<svg[\s>/]/.test(rest);
}
