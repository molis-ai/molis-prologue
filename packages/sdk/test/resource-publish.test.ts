import { describe, expect, it } from "vitest";
import { createResourceStore, type PrologueError } from "../src/index.js";

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

let counter = 0;
function store(limits?: Parameters<typeof createResourceStore>[1]) {
  counter = 0;
  return createResourceStore(() => `r${(counter += 1)}`, limits);
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

const LONG = "x".repeat(300);

describe("大结果引用：未发布不可读", () => {
  it("暂存块读正式资源失败", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: LONG.length, label: "search results" });
    stage.write(bytes(LONG));
    // 还没发布——这时候读就该失败，不能把暂存块当成功结果给出去。
    expect(failure(() => s.read(stage.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(s.inspect(stage.ref)).toBeUndefined();
  });

  it("发布之后才可按精确引用分块读", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: LONG.length, label: "search results" });
    stage.write(bytes(LONG));
    const handle = stage.publish();

    expect(s.inspect(handle.ref)?.byteLength).toBe(LONG.length);
    const first = s.read(handle.ref, 0, 100);
    expect(first.bytes.byteLength).toBe(100);
    expect(first.done).toBe(false);
    const last = s.read(handle.ref, 200, 100);
    expect(last.done).toBe(true);
  });

  it("放弃的暂存块永远读不到", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 4, label: "x" });
    stage.write(bytes("abcd"));
    stage.discard();
    expect(failure(() => s.read(stage.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
  });

  it("发布过的不能再发布一次", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 1, label: "x" });
    stage.write(bytes("a"));
    stage.publish();
    expect(failure(() => stage.publish()).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(failure(() => stage.write(bytes("b"))).code).toBe("RESOURCE_NOT_PUBLISHED");
  });
});

describe("大结果引用：要么完整要么不发布", () => {
  it("写少了不许发布——不留内容残缺的资源", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 10, label: "x" });
    stage.write(bytes("abc"));
    const error = failure(() => stage.publish());
    expect(error.code).toBe("RESOURCE_DECLARATION_INVALID");
    expect(error.safeMessage).toContain("10");
    // 没发布出来，所以读不到。
    expect(failure(() => s.read(stage.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
  });

  it("写多了在写的那一刻就失败", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "x" });
    expect(failure(() => stage.write(bytes("abcd"))).code).toBe("RESOURCE_LIMIT_EXCEEDED");
  });
});

describe("大结果引用：容量在分配前就判", () => {
  it("单块超限在 stage 阶段失败，不等到撑爆内存", () => {
    const s = store({ maxBytes: 100, maxChunkBytes: 50, maxOpenStages: 4, maxTotalBytes: 1000 });
    const error = failure(() => s.stage({ mediaKind: "text", byteLength: 101, label: "big" }));
    expect(error.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(error.safeMessage).toContain("100");
  });

  it("累计超限也在 stage 阶段失败", () => {
    const s = store({ maxBytes: 100, maxChunkBytes: 50, maxOpenStages: 8, maxTotalBytes: 150 });
    const first = s.stage({ mediaKind: "text", byteLength: 100, label: "a" });
    first.write(new Uint8Array(100));
    first.publish();
    expect(s.publishedBytes).toBe(100);
    expect(failure(() => s.stage({ mediaKind: "text", byteLength: 100, label: "b" })).code).toBe(
      "RESOURCE_LIMIT_EXCEEDED",
    );
  });

  it("同时打开的暂存数有上限", () => {
    const s = store({ maxBytes: 100, maxChunkBytes: 50, maxOpenStages: 2, maxTotalBytes: 1000 });
    s.stage({ mediaKind: "text", byteLength: 1, label: "a" });
    s.stage({ mediaKind: "text", byteLength: 1, label: "b" });
    expect(failure(() => s.stage({ mediaKind: "text", byteLength: 1, label: "c" })).code).toBe(
      "RESOURCE_LIMIT_EXCEEDED",
    );
  });

  it("一次读不超过分块上限——不把整份返回", () => {
    const s = store({ maxBytes: 1000, maxChunkBytes: 16, maxOpenStages: 4, maxTotalBytes: 10000 });
    const stage = s.stage({ mediaKind: "text", byteLength: 100, label: "x" });
    stage.write(new Uint8Array(100));
    const handle = stage.publish();
    // 就算要 100，也只给 16。
    expect(s.read(handle.ref, 0, 100).bytes.byteLength).toBe(16);
  });

  it("越界的读偏移是明确失败", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 4, label: "x" });
    stage.write(bytes("abcd"));
    const handle = stage.publish();
    expect(failure(() => s.read(handle.ref, 99)).code).toBe("RESOURCE_DECLARATION_INVALID");
  });
});

describe("大结果引用：引用里不带正文", () => {
  it("句柄和错误序列化后都不含正文", () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: LONG.length, label: "search results" });
    stage.write(bytes(LONG));
    const handle = stage.publish();
    // 句柄只有引用、类型、长度和标签——没有那 300 个 x。
    expect(JSON.stringify(handle)).not.toContain(LONG);
    expect(JSON.stringify(handle)).toContain("search results");
    const error = failure(() => s.read(handle.ref, 99999));
    expect(error.safeMessage).not.toContain(LONG);
  });
});
