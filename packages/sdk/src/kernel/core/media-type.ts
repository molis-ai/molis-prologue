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
export function sniffMediaType(head: Uint8Array): string | undefined {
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
     * MP4 家族。**音频还是视频这一层分不出**——`ftyp` 之后那个 brand
     * 才说得清，而 `M4A ` 和 `isom` 之间还有一堆。分不出就报容器本身，
     * 别猜：猜错了会把一段视频喂给转写。
     */
    return "video/mp4";
  }
  return undefined;
}
