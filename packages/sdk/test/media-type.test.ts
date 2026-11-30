import { describe, expect, it } from "vitest";
import { sniffMediaType } from "../src/kernel/core/index.js";

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (one) => one.charCodeAt(0));
const ftyp = (brand: string): Uint8Array => ascii(`\x00\x00\x00\x20ftyp${brand}\x00\x00\x02\x00`);
const zipEntry = (name: string): Uint8Array =>
  ascii(`PK\x03\x04\x14\x00\x06\x00\x08\x00${"\x00".repeat(16)}${String.fromCharCode(name.length)}\x00\x00\x00${name}`);

describe("PL-02：按头几个字节认类型", () => {
  it("MP4 家族看主 brand：M4A / M4B 是音频，别的照旧报容器本身", () => {
    expect(sniffMediaType(ftyp("M4A "))).toBe("audio/mp4");
    expect(sniffMediaType(ftyp("M4B "))).toBe("audio/mp4");
    expect(sniffMediaType(ftyp("isom"))).toBe("video/mp4");
  });

  it("FLAC、WebM 认得出；DocType 不是 webm 的 EBML（MKV）不猜", () => {
    expect(sniffMediaType(ascii("fLaC\x00\x00\x00\x22"))).toBe("audio/flac");
    expect(sniffMediaType(ascii("\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm\x42\x87"))).toBe("video/webm");
    expect(sniffMediaType(ascii("\x1a\x45\xdf\xa3\x9f\x42\x82\x88matroska"))).toBeUndefined();
  });

  it("ZIP 报 ZIP；头里有 word/ 条目的报 DOCX", () => {
    expect(sniffMediaType(zipEntry("notes.txt"))).toBe("application/zip");
    const docx = new Uint8Array([...zipEntry("[Content_Types].xml"), ...new Uint8Array(40), ...zipEntry("word/document.xml")]);
    expect(sniffMediaType(docx)).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  });

  it("SVG：跳过 BOM、XML 声明、注释、DOCTYPE 之后第一个元素是 <svg；内嵌图标的 HTML 不算", () => {
    expect(sniffMediaType(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe("image/svg+xml");
    expect(
      sniffMediaType(ascii('\xef\xbb\xbf<?xml version="1.0"?>\n<!-- logo -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg>')),
    ).toBe("image/svg+xml");
    expect(sniffMediaType(ascii("<!DOCTYPE html><html><body><svg></svg></body></html>"))).toBeUndefined();
    expect(sniffMediaType(ascii("<svgfoo>"))).toBeUndefined();
  });

  it("只看前 4096 个字节：同一份字节给多给少，答案一样", () => {
    const late = new Uint8Array([...zipEntry("a.txt"), ...new Uint8Array(5000), ...ascii("word/document.xml")]);
    expect(sniffMediaType(late)).toBe("application/zip");
    expect(sniffMediaType(late.subarray(0, 4096))).toBe("application/zip");
  });

  it("原来认得的照旧", () => {
    expect(sniffMediaType(ascii("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffMediaType(ascii("GIF89a"))).toBe("image/gif");
    expect(sniffMediaType(ascii("plain text"))).toBeUndefined();
  });
});
