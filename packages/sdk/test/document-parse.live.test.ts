import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createBasicTextDocumentParser,
  createRuntime,
  parseDocument,
  pickParser,
  type DocumentParser,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "parse-"));
  store = mkdtempSync(join(tmpdir(), "parse-store-"));
  // 一份「PDF」。真解析器由装配的人给，这里只验这一层的机制。
  writeFileSync(join(project, "report.pdf"), "%PDF-1.4\nfake pdf bytes\n");
  writeFileSync(join(project, "notes.txt"), "just text\n");
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(
  parsers?: readonly DocumentParser[],
  parse?: Partial<{ readonly maxChars: number; readonly maxBytes: number }>,
): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(parse === undefined ? {} : { config: { resource: { parse } } }),
    ...(parsers === undefined
      ? {}
      : {
          slots: {
            "document-parser": { implementation: "test-parsers", version: "1.0.0", impl: parsers },
          },
        }),
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 一个假的 PDF 解析器。真的那种要一个不小的第三方库。 */
const pdfParser = (text: string, pages?: number): DocumentParser => ({
  mediaTypes: ["application/pdf"],
  async parse() {
    return pages === undefined ? { text } : { text, pages };
  },
});

describe("文档解析", () => {
  it("**没装解析器就明确不可用，解析次数为零**", async () => {
    // 返回空文本的话，一份「解析出来是空的」和一份「根本没解析」
    // 在调用方看来是同一句话，而该做的事完全不同。
    const { runtime, rootRef } = await ready();
    const failed = await failure(() => runtime.parseDocument({ rootRef, path: "report.pdf" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    // 而且说得出还有别的路可走。
    expect(failed.message).toContain("application/pdf");
  });

  it("装了就解析得出**带血缘的有界文本引用**", async () => {
    const { runtime, rootRef } = await ready([pdfParser("page one\npage two", 2)]);
    const held = await runtime.parseDocument({ rootRef, path: "report.pdf" });
    expect(held.text).toContain("page one");
    expect(held.pages).toBe(2);
    expect(held.truncated).toBe(false);

    // 结果读得到，而且是资源引用不是一坨 base64。
    expect(new TextDecoder().decode(runtime.resources.read(held.ref, 0).bytes)).toContain(
      "page one",
    );
    // 血缘往上走**得到那一份原件**：事后查得到「这段文本是从哪来的」。
    const walk = await runtime.resources.lineageOf(held.ref);
    expect(walk.rootedInOriginal).toBe(true);
    expect(walk.brokenAt).toBeUndefined();
    // 链上不止它自己——只有它自己就说明这条边根本没挂上。
    expect(walk.chain.length).toBeGreaterThan(1);
  });

  it("超了上限截断**并且标明**", async () => {
    const { runtime, rootRef } = await ready([pdfParser("x".repeat(200))], { maxChars: 50 });
    const held = await runtime.parseDocument({ rootRef, path: "report.pdf" });
    expect(held.truncated).toBe(true);
    expect(held.text).toContain("truncated");
  });

  it("**认不出是什么文件、也不是文本就不猜**", async () => {
    // 猜错了解析器会把一份别的东西当成 PDF 读，而读出来的「文本」
    // 看起来像文本。
    writeFileSync(join(project, "mystery.zzz"), Uint8Array.from([0x00, 0xff, 0xfe, 0x7a, 0x01]));
    const { runtime, rootRef } = await ready([pdfParser("never used")]);
    const failed = await failure(() => runtime.parseDocument({ rootRef, path: "mystery.zzz" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    // 说的是「认不出这是什么」，不是「没有解析器」——两句话指向两种
    // 不同的修法。
    expect(failed.message).toContain("cannot tell what kind of file");
  });

  it("认不出类型的文本文件：没装解析器照合同报不可用（提示官方文本解析器），零调用（113-7 OM-C12）", async () => {
    writeFileSync(join(project, "README"), "部署步骤：先跑迁移。\n");
    const { runtime, rootRef } = await ready();
    const failed = await failure(() => runtime.parseDocument({ rootRef, path: "README" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(failed.message).toContain("text/plain");
    expect(failed.message).toContain("createBasicTextDocumentParser");
    await runtime.shutdown();
  });

  it("dispatches the actual text media type and rejects misleading suffixes before calling a parser", async () => {
    const seen: string[] = [];
    const { runtime, rootRef } = await ready([{
      mediaTypes: ["application/json", "text/markdown", "text/plain"],
      parse: async ({ mediaType }) => { seen.push(mediaType); return { text: mediaType }; },
    }]);
    try {
      for (const [path, expected] of [
        ["a.MD", "text/markdown"], ["a.markdown", "text/markdown"], ["a.JsOn", "application/json"],
        ["file.TXT", "text/plain"], ["README", "text/plain"], ["file.constructor", "text/plain"],
      ] as const) {
        writeFileSync(join(project, path), "{}");
        const answer = await runtime.parseDocument({ rootRef, path });
        expect(answer.text).toBe(expected);
        expect(seen.pop()).toBe(expected);
      }
      writeFileSync(join(project, "corrupt.md"), new Uint8Array([0, 255]));
      writeFileSync(join(project, "hidden.json"), "%PDF-1.4\n");
      for (const path of ["corrupt.md", "hidden.json"]) {
        await expect(runtime.parseDocument({ rootRef, path })).rejects.toMatchObject({ code: "RESOURCE_PARSER_UNAVAILABLE" });
      }
      expect(seen).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("keeps an explicit parser selection when only a different format is installed", async () => {
    let calls = 0;
    const { runtime, rootRef } = await ready([{ mediaTypes: ["text/plain"], parse: async () => {
      calls++; return { text: "generic" };
    } }]);
    try {
      writeFileSync(join(project, "notes.md"), "# Notes");
      await expect(runtime.parseDocument({ rootRef, path: "notes.md" })).rejects.toMatchObject({ code: "RESOURCE_PARSER_UNAVAILABLE" });
      expect(calls).toBe(0);
    } finally { await runtime.shutdown(); }
  });

  it("装了官方文本解析器：经 Runtime 解得出 .txt / .md / 无扩展名的说明，挂得回原件，字数上限照管（113-7 OM-C12）", async () => {
    writeFileSync(join(project, "README"), "部署步骤：先跑迁移。\n");
    writeFileSync(join(project, "guide.md"), "\uFEFF# 标题\n\n正文一段。\n");
    const { runtime, rootRef } = await ready([createBasicTextDocumentParser()]);
    const held = await runtime.parseDocument({ rootRef, path: "README" });
    expect(held.text).toBe("部署步骤：先跑迁移。\n");
    expect(held.truncated).toBe(false);
    expect((await runtime.resources.lineageOf(held.ref)).rootedInOriginal).toBe(true);
    // BOM 归解析器去：这一层只定类型，不自己解码。
    expect((await runtime.parseDocument({ rootRef, path: "guide.md" })).text).toBe("# 标题\n\n正文一段。\n");
    expect((await runtime.parseDocument({ rootRef, path: "notes.txt" })).text).toBe("just text\n");
    // 空文件：解析器按合同报失败，不交空文本。
    writeFileSync(join(project, "empty.txt"), "");
    expect((await failure(() => runtime.parseDocument({ rootRef, path: "empty.txt" }))).code).toBe("RESOURCE_PARSE_FAILED");
    const small = await ready([createBasicTextDocumentParser()], { maxChars: 4 });
    const capped = await small.runtime.parseDocument({ rootRef: small.rootRef, path: "notes.txt" });
    expect(capped.truncated).toBe(true);
    for (const one of [runtime, small.runtime]) await one.shutdown();
  });

  it("App 自己装的 text/plain 解析器调得到：类型认不出的文本交给它，不另走一条解码", async () => {
    let calls = 0;
    const mine: DocumentParser = { mediaTypes: ["text/plain"], parse: async () => { calls += 1; return { text: "from my parser" }; } };
    const { runtime, rootRef } = await ready([mine]);
    expect((await runtime.parseDocument({ rootRef, path: "notes.txt" })).text).toBe("from my parser");
    expect(calls).toBe(1);
    await runtime.shutdown();
  });

  it("文档解析槽被显式关掉：认不出类型的文本也不读，照实报不可用", async () => {
    let calls = 0;
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      slots: {
        "document-parser": {
          implementation: "off",
          version: "1",
          disabled: true,
          impl: [{ mediaTypes: ["text/plain"], parse: async () => { calls += 1; return { text: "x" }; } }],
        },
      },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const failed = await failure(() => runtime.parseDocument({ rootRef: grant.ref, path: "notes.txt" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(calls).toBe(0);
    await runtime.shutdown();
  });

  it("解析器不认这种类型也是明确不可用", async () => {
    // 装了一个只认 PDF 的，拿它去解一张 PNG 不该「凑合着来」。
    writeFileSync(join(project, "shot.png"), Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
    const { runtime, rootRef } = await ready([pdfParser("never used")]);
    const failed = await failure(() => runtime.parseDocument({ rootRef, path: "shot.png" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(failed.message).toContain("image/png");
  });

  it("**解析器失败就是失败，不当成「这份是空的」**", async () => {
    // 加密的、损坏的、扫描件都走这条路。当成空的话，模型会一本正经
    // 地说这份文档什么也没写。
    const broken: DocumentParser = {
      mediaTypes: ["application/pdf"],
      async parse() {
        throw new Error("this PDF is encrypted");
      },
    };
    const { runtime, rootRef } = await ready([broken]);
    await failure(() => runtime.parseDocument({ rootRef, path: "report.pdf" }));
  });

  it("解析器不给文本也是失败", async () => {
    const silent = {
      mediaTypes: ["application/pdf"],
      async parse() {
        return {} as { text: string };
      },
    } as DocumentParser;
    const { runtime, rootRef } = await ready([silent]);
    expect(
      (await failure(() => runtime.parseDocument({ rootRef, path: "report.pdf" }))).code,
    ).toBe("RESOURCE_PARSE_FAILED");
  });

  it("说不出页数就是 `undefined`，**不猜一个**", async () => {
    const { runtime, rootRef } = await ready([pdfParser("no page count")]);
    expect((await runtime.parseDocument({ rootRef, path: "report.pdf" })).pages).toBeUndefined();
  });
});

/** 一张真的 PNG（1×1）。认类型是按字节来的，所以这里不能拿假的糊弄。 */
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

/**
 * 一个假的 OCR 解析器。真的那种要一个模型或者一个不小的本地库——
 * 而**这一层要验的是那条缝接没接上**，不是识别得准不准。
 */
const ocr = (text: string): DocumentParser => ({
  mediaTypes: ["image/png", "image/jpeg"],
  async parse() {
    return { text };
  },
});

/** 往库里放一份，拿到引用。**不说它是什么类型**——类型该由字节说了算。 */
function publish(runtime: Runtime, bytes: Uint8Array, label: string) {
  const staged = runtime.resources.stage({
    mediaKind: "binary",
    byteLength: bytes.byteLength,
    label,
  });
  staged.write(bytes);
  return staged.publish().ref;
}

describe("资源解析（OCR 走的就是这条）", () => {
  it("**一张从来没落过盘的图也读得出文字**", async () => {
    /*
     * 这一条是这条路存在的全部理由：刚生成的图、一张界面截图、一份
     * 抓回来的附件，都没有授权根里的路径可以给 `parseDocument`。
     */
    const { runtime } = await ready([ocr("INVOICE 2026-09")]);
    const ref = publish(runtime, PNG, "screenshot");
    const held = await runtime.parseResource({ ref });
    expect(held.text).toContain("INVOICE 2026-09");
    expect(held.truncated).toBe(false);
    await runtime.shutdown();
  });

  it("认类型**按字节，不按登记的时候说的**", async () => {
    // 上面那份是按 `binary` 登记进来的，没有一个字说它是 PNG；
    // 只认 `image/png` 的解析器仍然选得中，说明认的是那八个字节。
    const { runtime } = await ready([ocr("read from the bytes")]);
    expect((await runtime.parseResource({ ref: publish(runtime, PNG, "shot") })).text).toBe(
      "read from the bytes",
    );
    await runtime.shutdown();
  });

  it("抽出来的文字**接得回原件**", async () => {
    const { runtime } = await ready([ocr("some words")]);
    const ref = publish(runtime, PNG, "shot");
    const held = await runtime.parseResource({ ref });
    const walk = await runtime.resources.lineageOf(held.ref);
    expect(walk.rootedInOriginal).toBe(true);
    expect(walk.brokenAt).toBeUndefined();
    // 链上不止它自己——只有它自己就说明这条边根本没挂上。
    expect(walk.chain.length).toBeGreaterThan(1);
    // 而且标的是 `output` 不是 `preview`：抽出来的文字是一份新东西，
    // 不是原件的缩略版。审计的时候这两句话不是一句话。
    expect(walk.chain[0]?.kind).toBe("output");
    await runtime.shutdown();
  });

  it("**认不出这堆字节是什么、也不是文本就不猜**", async () => {
    const { runtime } = await ready([ocr("never used")]);
    const ref = publish(runtime, Uint8Array.from([0x7a, 0x00, 0xff, 0x7a]), "mystery");
    const failed = await failure(() => runtime.parseResource({ ref }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    // 说的是「认不出这是什么」，不是「没有解析器」——两句话指向两种
    // 不同的修法。
    expect(failed.message).toContain("cannot tell what kind of bytes");
    await runtime.shutdown();
  });

  it("认不出类型但是 UTF-8 文本：按 text/plain 挑解析器；没装文本解析器照旧不可用（113-7 OM-C12）", async () => {
    const without = await ready([ocr("never used")]);
    const bare = publish(without.runtime, new TextEncoder().encode("zzzz 资料"), "mystery");
    expect((await failure(() => without.runtime.parseResource({ ref: bare }))).code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    await without.runtime.shutdown();
    const { runtime } = await ready([ocr("never used"), createBasicTextDocumentParser()]);
    const ref = publish(runtime, new TextEncoder().encode("zzzz 资料"), "mystery");
    expect((await runtime.parseResource({ ref })).text).toBe("zzzz 资料");
    await runtime.shutdown();
  });

  it("没装认这种图的解析器，**就是不可用，不当成空文本**", async () => {
    // 这一条就是「没有 OCR 的构建拿到一张扫描件」。
    const { runtime } = await ready();
    const failed = await failure(() =>
      runtime.parseResource({ ref: publish(runtime, PNG, "shot") }),
    );
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(failed.message).toContain("image/png");
    await runtime.shutdown();
  });

  it("**挑解析器在读字节之前**", async () => {
    /*
     * 把字节上限调到比这份还小。没人认得这种类型的话，该听到的是
     * 「不认识」——听到「太大了」就说明它先把整份读进来了，而
     * 「解析次数为零」的承诺里，那一次读也该是零。
     */
    const { runtime } = await ready([ocr("never used")], { maxBytes: 4 });
    const ref = publish(runtime, Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]), "big.pdf");
    expect((await failure(() => runtime.parseResource({ ref }))).code).toBe(
      "RESOURCE_PARSER_UNAVAILABLE",
    );
    await runtime.shutdown();
  });

  it("类型认不出、又没装文本解析器：一个字节都不读就说不可用（R4-09）", async () => {
    // 字节上限比这份小：先读的话听到的会是「太大了」。
    const { runtime } = await ready([ocr("never used")], { maxBytes: 4 });
    const ref = publish(runtime, new TextEncoder().encode("plain words here"), "mystery");
    const failed = await failure(() => runtime.parseResource({ ref }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(failed.message).toContain("createBasicTextDocumentParser");
    await runtime.shutdown();
  });

  it("没有 NUL 但夹着别的控制字符的字节不当文本（R4-09）", async () => {
    const { runtime } = await ready([createBasicTextDocumentParser()]);
    const ref = publish(runtime, Uint8Array.from([0x61, 0x62, 0x01, 0x02, 0x63]), "mystery");
    const failed = await failure(() => runtime.parseResource({ ref }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    expect(failed.message).toContain("cannot tell what kind of bytes");
    // 制表、换行、回车、ESC（终端颜色码）照旧算文本。
    const ok = publish(runtime, new TextEncoder().encode("col\tval\r\n\u001b[31mred\u001b[0m\n"), "log");
    expect((await runtime.parseResource({ ref: ok })).text).toContain("red");
    await runtime.shutdown();
  });

  it("认得这种类型但**太大，整份失败，不给半份**", async () => {
    // 半份图片解出来是坏的，而坏在哪要到很远的地方才看得出来。
    const { runtime } = await ready([ocr("never used")], { maxBytes: 8 });
    const failed = await failure(() =>
      runtime.parseResource({ ref: publish(runtime, PNG, "shot") }),
    );
    expect(failed.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    await runtime.shutdown();
  });

  it("**扫描件解不出来就是失败**，不是「这张上面没字」", async () => {
    const blind: DocumentParser = {
      mediaTypes: ["image/png"],
      async parse() {
        throw new Error("no text layer and OCR found nothing legible");
      },
    };
    const { runtime } = await ready([blind]);
    await failure(() => runtime.parseResource({ ref: publish(runtime, PNG, "scan") }));
    await runtime.shutdown();
  });

  it("超了字数上限一样截断并标明", async () => {
    const { runtime } = await ready([ocr("x".repeat(200))], { maxChars: 50 });
    const held = await runtime.parseResource({ ref: publish(runtime, PNG, "shot") });
    expect(held.truncated).toBe(true);
    expect(held.text).toContain("truncated");
    await runtime.shutdown();
  });

  it("引用不在库里就明确说不在，**不是解析出一份空的**", async () => {
    const { runtime } = await ready([ocr("never used")]);
    const ref = publish(runtime, PNG, "shot");
    const gone = { ...ref, id: `${ref.id}-not-a-real-one` } as typeof ref;
    const failed = await failure(() => runtime.parseResource({ ref: gone }));
    expect(failed.code).toBe("RESOURCE_NOT_PUBLISHED");
    // 说的是**这一次解析没发生**，不是一句笼统的「读不出来」——后者听
    // 起来像那份东西坏了，而实际上是引用指错了。
    expect(failed.message).toContain("nothing was parsed");
    await runtime.shutdown();
  });
});

describe("官方默认件：基础文本解析器（D-46）", () => {
  const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
  const parseText = (bytes: Uint8Array, mediaType: string, maxChars = 40_000) =>
    parseDocument({ parser: createBasicTextDocumentParser(), bytes, mediaType, limits: { maxChars, maxBytes: 1 << 20 } });

  it("认纯文本、Markdown、JSON；JSON 原样交回，不重排", async () => {
    expect(createBasicTextDocumentParser().mediaTypes).toEqual(["text/plain", "text/markdown", "application/json"]);
    expect((await parseText(utf8("just text\n"), "text/plain")).text).toBe("just text\n");
    expect((await parseText(utf8("# 标题\n正文"), "text/markdown")).text).toBe("# 标题\n正文");
    const json = '{ "b": 1,\n  "a": [ 2 ] }';
    expect(await parseText(utf8(json), "application/json")).toEqual({ text: json, truncated: false, pages: undefined });
  });

  it("不认的类型照旧不可用，不凑合着读", () => {
    expect(() => pickParser([createBasicTextDocumentParser()], "application/pdf")).toThrow(
      expect.objectContaining({ code: "RESOURCE_PARSER_UNAVAILABLE" }),
    );
  });

  it.each([NaN, Infinity, -Infinity])("non-finite parser budget %s keeps text at both public entries and on Node", async maxChars => {
    const parser = createBasicTextDocumentParser();
    const source = { bytes: utf8("abc 今天"), mediaType: "text/plain", maxChars };
    expect(await parser.parse(source)).toEqual({ text: "abc 今天" });
    expect(await parseText(source.bytes, source.mediaType, maxChars)).toMatchObject({ text: "abc 今天", truncated: false });
    const { runtime, rootRef } = await ready([parser], { maxChars, maxBytes: NaN });
    try {
      expect(await runtime.parseDocument({ rootRef, path: "notes.txt" })).toMatchObject({ text: "just text\n", truncated: false });
    } finally { await runtime.shutdown(); }
  });

  it("retains the complete overflow character for detection without publishing it", async () => {
    const bytes = utf8("a🙂z"), mediaType = "text/plain";
    expect(await createBasicTextDocumentParser().parse({ bytes, mediaType, maxChars: 1 })).toEqual({ text: "a🙂" });
    const cut = await parseText(bytes, mediaType, 1);
    expect(cut.truncated).toBe(true);
    expect(cut.text.split("\n")[0]).toBe("a");
    await expect(parseDocument({ parser: pdfParser(""), bytes, mediaType: "application/pdf" }))
      .rejects.toMatchObject({ code: "RESOURCE_PARSE_FAILED" });
  });

  it("去掉 BOM；坏的 UTF-8 换成替换字符，不抛", async () => {
    expect((await parseText(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8("hi")]), "text/plain")).text).toBe("hi");
    const bad = await parseText(Uint8Array.from([0x61, 0xff, 0xfe, 0x62, 0xc3]), "text/plain");
    expect(bad.text).toBe("a��b�");
    expect(bad.truncated).toBe(false);
  });

  it("超了字数上限截断**并且标明**，多字节字不切坏", async () => {
    const held = await parseText(utf8("中".repeat(5_000)), "text/plain", 10);
    expect(held.truncated).toBe(true);
    expect(held.text.startsWith("中".repeat(10))).toBe(true);
    expect(held.text).not.toContain("�");
    expect(held.text).toContain("truncated");
    expect(await parseText(utf8("x".repeat(10)), "text/plain", 10)).toMatchObject({ text: "x".repeat(10), truncated: false });
  });

  it("整份只有空白才算失败：开头一大段空白、后面有字的照常交回", async () => {
    for (const bytes of [new Uint8Array(0), utf8(" \n\t "), Uint8Array.from([0xef, 0xbb, 0xbf]), utf8(" ".repeat(1_000))]) {
      await expect(parseText(bytes, "text/plain", 10)).rejects.toMatchObject({ code: "RESOURCE_PARSE_FAILED" });
    }
    const late = await parseText(utf8(`${" ".repeat(1_000)}x`), "text/plain", 10);
    expect(late.truncated).toBe(true);
    expect(late.text.startsWith(" ".repeat(10))).toBe(true);
  });

  it("截断不切开代理对：半个 emoji 不进结果", async () => {
    const emoji: DocumentParser = { mediaTypes: ["text/plain"], parse: async () => ({ text: "a😀b" }) };
    const held = await parseDocument({ parser: emoji, bytes: utf8("x"), mediaType: "text/plain", limits: { maxChars: 2, maxBytes: 16 } });
    expect(held.truncated).toBe(true);
    expect(held.text).toBe("a\n…[truncated: this document was cut at 1 characters]");
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(held.text)).toBe(false);
    const whole = await parseDocument({ parser: emoji, bytes: utf8("x"), mediaType: "text/plain", limits: { maxChars: 3, maxBytes: 16 } });
    expect(whole.text.startsWith("a😀\n…[truncated")).toBe(true);
  });

  it("装进槽才算有；不装照旧 unavailable", async () => {
    const without = await ready();
    expect(without.runtime.assembly.slots["document-parser"].state).toBe("unavailable");
    await without.runtime.shutdown();
    const assembled = await ready([createBasicTextDocumentParser()]);
    expect(assembled.runtime.assembly.slots["document-parser"].state).toBe("ready");
    // 只认文本那几种：PDF 照旧说没有解析器，一次也不解析。
    const failed = await failure(() => assembled.runtime.parseDocument({ rootRef: assembled.rootRef, path: "report.pdf" }));
    expect(failed.code).toBe("RESOURCE_PARSER_UNAVAILABLE");
    await assembled.runtime.shutdown();
  });
});

describe("published parser results keep one source", () => {
  it("binds the exact resource before any reads and isolates its published reference", async () => {
    const { runtime } = await ready([createBasicTextDocumentParser()]);
    try {
      const publish = (body: string) => {
        const stage = runtime.resources.stage({ label: body.slice(0, 5), mediaKind: "text" });
        stage.write(new TextEncoder().encode(body));
        return stage.publish().ref;
      };
      const first = publish("first"), second = publish("other");
      const submitted = { ref: { ...first } };
      const pending = runtime.parseResource(submitted);
      submitted.ref.id = second.id;
      const result = await pending;
      expect(result.text).toBe("first");
      const saved = { ...result.ref };
      Reflect.set(result.ref, "id", second.id);
      expect(runtime.resources.inspect(saved)?.ref).toEqual(saved);
      expect((await runtime.resources.lineageOf(saved)).chain[0]?.parent).toEqual(first);
      await expect(runtime.parseResource({ ref: { ...first, revision: 2 } })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    } finally { await runtime.shutdown(); }
  });

  it.each(["resource", "file"] as const)("no late publication after shutdown during %s parsing", async kind => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const { runtime, rootRef } = await ready([{ mediaTypes: ["text/plain"], async parse() {
      entered.resolve(); await release.promise; return { text: "late" };
    } }]);
    writeFileSync(join(project, "source.txt"), "source");
    const stage = runtime.resources.stage({ label: "source", mediaKind: "text" });
    stage.write(new TextEncoder().encode("source"));
    const ref = stage.publish().ref, before = runtime.resources.publishedBytes;
    const pending = kind === "file" ? runtime.parseDocument({ rootRef, path: "source.txt" }) : runtime.parseResource({ ref });
    await entered.promise;
    try { await runtime.shutdown(); } finally { release.resolve(); }
    await expect(pending).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
    expect(runtime.resources.publishedBytes).toBe(before);
  });

  it("a same-length edit while parsing does not publish a detached preview or parent", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const { runtime, rootRef } = await ready([{ mediaTypes: ["text/plain"], async parse() {
      entered.resolve(); await release.promise; return { text: "old" };
    } }]);
    try {
      writeFileSync(join(project, "source.txt"), "old");
      const before = runtime.resources.publishedBytes;
      const pending = runtime.parseDocument({ rootRef, path: "source.txt" });
      await entered.promise;
      writeFileSync(join(project, "source.txt"), "new");
      release.resolve();
      await expect(pending).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
      expect(runtime.resources.publishedBytes).toBe(before);
    } finally { release.resolve(); await runtime.shutdown(); }
  });

  it("a parser cannot retarget the original file, and changed bytes never stand for the original", async () => {
    const { runtime, rootRef } = await ready([createBasicTextDocumentParser()]);
    try {
      writeFileSync(join(project, "one.txt"), "one");
      writeFileSync(join(project, "two.txt"), "two");
      const submitted = { rootRef, path: "one.txt" };
      const result = await runtime.parseDocument(submitted);
      const held = { ...result.ref };
      Reflect.set(result.ref, "id", "changed");
      expect(runtime.resources.inspect(held)?.ref).toEqual(held);
      const parent = (await runtime.resources.lineageOf(held)).chain[0]!.parent!;
      submitted.path = "two.txt";
      expect(new TextDecoder().decode((await runtime.resources.readChunk(parent, 0)).bytes)).toBe("one");
      writeFileSync(join(project, "one.txt"), "new");
      await expect(runtime.resources.readChunk(parent, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    } finally { await runtime.shutdown(); }
  });
});
