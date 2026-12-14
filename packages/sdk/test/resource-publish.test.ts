import { describe, expect, it } from "vitest";
import { createPrologueError } from "../src/kernel/core/index.js";
import { createResourceStore } from "../src/resource/core/index.js";
import { type PrologueError } from "../src/index.js";
import { createStoredPublishedResources } from "../src/resource/core/index.js";
import { MemoryStorage } from "../src/testing/api/memory-storage.js";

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
      "RESOURCE_CAPACITY_FULL",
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

  it("PL-25：缺省同时打开的暂存放宽到 64", () => {
    const s = store();
    for (let at = 0; at < 64; at += 1) s.stage({ mediaKind: "text", byteLength: 1, label: `s${at}` });
    expect(failure(() => s.stage({ mediaKind: "text", byteLength: 1, label: "one more" })).code).toBe(
      "RESOURCE_LIMIT_EXCEEDED",
    );
  });

  it("PL-25：流式暂存不必预先给长度，按写了多少发布；单份上限和总容量照样按每一笔写判", () => {
    const s = store({ maxBytes: 8, maxChunkBytes: 8, maxOpenStages: 4, maxTotalBytes: 12 });
    const stage = s.stage({ mediaKind: "text", label: "streamed" });
    stage.write(bytes("abc"));
    stage.write(bytes("de"));
    const handle = stage.publish();
    expect(handle.byteLength).toBe(5);
    expect(s.read(handle.ref, 0, 8).bytes).toEqual(bytes("abcde"));
    // 单份上限：第 9 个字节写不进去。
    const big = s.stage({ mediaKind: "text", label: "too big" });
    big.write(bytes("1234567"));
    expect(failure(() => big.write(bytes("89"))).code).toBe("RESOURCE_LIMIT_EXCEEDED");
    // 总容量：已发布 5，再写 8 就超了 12。
    expect(failure(() => big.write(bytes("8"))).code).toBe("RESOURCE_CAPACITY_FULL");
    big.discard();
    // 声明了长度的仍按声明判：写少了不许发布。
    const declared = s.stage({ mediaKind: "text", byteLength: 3, label: "declared" });
    declared.write(bytes("a"));
    expect(failure(() => declared.publish()).code).toBe("RESOURCE_DECLARATION_INVALID");
  });

  it("PL-25：同时开着的几份流式暂存合起来也不能写过总容量；丢掉的那份不再占", () => {
    const s = store({ maxBytes: 8, maxChunkBytes: 8, maxOpenStages: 4, maxTotalBytes: 10 });
    const a = s.stage({ mediaKind: "text", label: "a" });
    const b = s.stage({ mediaKind: "text", label: "b" });
    a.write(bytes("123456"));
    b.write(bytes("1234"));
    // 各自都没超 8，但 6 + 4 + 1 已经过了 10。
    expect(failure(() => b.write(bytes("5"))).code).toBe("RESOURCE_CAPACITY_FULL");
    expect(failure(() => a.write(bytes("7"))).code).toBe("RESOURCE_CAPACITY_FULL");
    // 丢掉 a 之后它写的那 6 个字节不再算。
    a.discard();
    b.write(bytes("5678"));
    expect(b.publish().byteLength).toBe(8);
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

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function wrapStorage(
  inner: MemoryStorage,
  hooks: {
    hangCommit?: boolean;
    failCommit?: boolean;
    failRemove?: boolean;
  } = {},
) {
  return {
    get: (input: { kind: string; id: string }) => inner.get(input),
    list: (input: { kind: string; limit?: number; cursor?: string }) => inner.list(input),
    commit: (input: Parameters<MemoryStorage["commit"]>[0]) => inner.commit(input),
    commitBatch: async (inputs: Parameters<MemoryStorage["commitBatch"]>[0]) => {
      if (hooks.hangCommit) {
        await new Promise(() => {});
      }
      if (hooks.failCommit) {
        throw createPrologueError(
          "STORAGE_QUOTA_EXCEEDED",
          "The local store ran out of space; nothing was committed.",
        );
      }
      return inner.commitBatch(inputs);
    },
    remove: async (input: Parameters<MemoryStorage["remove"]>[0]) => {
      if (hooks.failRemove) {
        throw createPrologueError("STORAGE_UNAVAILABLE", "That published record could not be destroyed.");
      }
      return inner.remove(input);
    },
    purge: (input: { kind: string; id: string }) => inner.purge(input),
    discard: (input: { kind: string; id: string }) => inner.discard(input),
    readSecure: (input: { kind: string; id: string }) => inner.readSecure(input),
  };
}

describe("持久发布：提交成功才可读", () => {
  it("没装存储口时，publishDurable 明确失败，普通 publish 仍是内存行为", async () => {
    const s = store();
    const stage = s.stage({ mediaKind: "text", byteLength: 1, label: "x" });
    stage.write(bytes("a"));
    expect((await asyncFailure(() => stage.publishDurable())).code).toBe("STORAGE_UNAVAILABLE");
    expect(s.inspect(stage.ref)).toBeUndefined();
    const handle = stage.publish();
    expect(s.read(handle.ref, 0).bytes).toEqual(bytes("a"));
  });

  it("普通 publish 不落盘；重启后按原引用读不到", async () => {
    const storage = new MemoryStorage();
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(storage, 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 4, label: "mem" });
    stage.write(bytes("abcd"));
    const handle = stage.publish();
    expect([...s.read(handle.ref, 0).bytes]).toEqual([...bytes("abcd")]);

    const restarted = createResourceStore(
      () => "r2",
      undefined,
      undefined,
      createStoredPublishedResources(storage, 8),
    );
    await restarted.hydrate();
    expect(restarted.inspect(handle.ref)).toBeUndefined();
    expect((await asyncFailure(() => restarted.readChunk(handle.ref, 0))).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );
  });

  it("提交前 inspect / readChunk 不得当成已发布；拒绝后仍不可读", async () => {
    const hooks = { failCommit: true };
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(wrapStorage(new MemoryStorage(), hooks), 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "nope" });
    stage.write(bytes("xyz"));
    const pending = stage.publishDurable();
    expect(s.inspect(stage.ref)).toBeUndefined();
    expect((await asyncFailure(() => s.readChunk(stage.ref, 0))).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect((await asyncFailure(() => pending)).code).toBe("STORAGE_QUOTA_EXCEEDED");
    expect(s.inspect(stage.ref)).toBeUndefined();
  });

  it("提交挂起时也还没发布", async () => {
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(wrapStorage(new MemoryStorage(), { hangCommit: true }), 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "hang" });
    stage.write(bytes("xyz"));
    void stage.publishDurable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(s.inspect(stage.ref)).toBeUndefined();
    expect((await asyncFailure(() => s.readChunk(stage.ref, 0))).code).toBe("RESOURCE_NOT_PUBLISHED");
  });

  it("空正文、非空和跨块内容落盘后按原引用逐字节读回", async () => {
    const storage = new MemoryStorage();
    const limits = { maxBytes: 100, maxChunkBytes: 4, maxOpenStages: 8, maxTotalBytes: 1000 };
    let n = 0;
    const s = createResourceStore(
      () => `r${(n += 1)}`,
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    const emptyStage = s.stage({ mediaKind: "text", byteLength: 0, label: "empty" });
    const empty = await emptyStage.publishDurable();
    const smallStage = s.stage({ mediaKind: "text", byteLength: 3, label: "small" });
    smallStage.write(bytes("abc"));
    const small = await smallStage.publishDurable();
    const longText = "0123456789";
    const longStage = s.stage({ mediaKind: "text", byteLength: longText.length, label: "long" });
    longStage.write(bytes(longText));
    const long = await longStage.publishDurable();

    const restarted = createResourceStore(
      () => "x",
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    await restarted.hydrate();
    expect(restarted.inspect(empty.ref)).toEqual(empty);
    expect(restarted.inspect(small.ref)).toEqual(small);
    expect(restarted.inspect(long.ref)).toEqual(long);

    const readAll = async (ref: typeof empty.ref) => {
      const parts: Uint8Array[] = [];
      let offset = 0;
      for (;;) {
        const chunk = await restarted.readChunk(ref, offset);
        parts.push(chunk.bytes);
        offset += chunk.bytes.byteLength;
        if (chunk.done) {
          break;
        }
      }
      return Buffer.concat(parts.map((part) => Buffer.from(part))).toString("utf8");
    };
    expect(await readAll(empty.ref)).toBe("");
    expect(await readAll(small.ref)).toBe("abc");
    expect(await readAll(long.ref)).toBe(longText);
  });

  it("PL-25：持久发布连媒体类型一起落盘，重开后句柄上还认得出是 PDF", async () => {
    const storage = new MemoryStorage();
    const s = createResourceStore(() => "pdf1", undefined, undefined, createStoredPublishedResources(storage, 8));
    const pdf = bytes("%PDF-1.7\n...");
    const stage = s.stage({ mediaKind: "binary", byteLength: pdf.byteLength, label: "doc" });
    stage.write(pdf);
    const handle = await stage.publishDurable();
    expect(handle.mediaType).toBe("application/pdf");

    const restarted = createResourceStore(() => "x", undefined, undefined, createStoredPublishedResources(storage, 8));
    await restarted.hydrate();
    expect(restarted.inspect(handle.ref)?.mediaType).toBe("application/pdf");
  });

  it("撤销后迟到的提交不能再变成可读", async () => {
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => {
      started = resolve;
    });
    const inner = new MemoryStorage();
    const storage = wrapStorage(inner);
    const originalBatch = storage.commitBatch.bind(storage);
    storage.commitBatch = async (inputs) => {
      started();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return originalBatch(inputs);
    };
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(storage, 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "race" });
    stage.write(bytes("xyz"));
    const pending = stage.publishDurable();
    await waiting;
    const revoked = s.revoke(stage.ref);
    release();
    expect((await asyncFailure(() => pending)).code).toBe("RESOURCE_NOT_PUBLISHED");
    await revoked;
    expect(s.inspect(stage.ref)).toBeUndefined();
    expect((await asyncFailure(() => s.readChunk(stage.ref, 0))).code).toBe("RESOURCE_NOT_PUBLISHED");
  });

  it("存储销毁失败时 collect 不能报成功，资源仍可读", async () => {
    const inner = new MemoryStorage();
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(wrapStorage(inner, { failRemove: true }), 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "keep" });
    stage.write(bytes("xyz"));
    const handle = await stage.publishDurable();
    s.expireAt(handle.ref, 1);
    expect((await asyncFailure(() => s.collect(10))).code).toBe("STORAGE_UNAVAILABLE");
    expect(s.inspect(handle.ref)?.ref.id).toBe(handle.ref.id);
    expect((await s.readChunk(handle.ref, 0)).bytes).toEqual(bytes("xyz"));
  });

  it("整块边界上的末尾读是 EOF，不是缺块", async () => {
    const storage = new MemoryStorage();
    const limits = { maxBytes: 16, maxChunkBytes: 16, maxOpenStages: 4, maxTotalBytes: 16 };
    const s = createResourceStore(
      () => "r1",
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    const body = new Uint8Array(16).map((_, i) => i + 1);
    const stage = s.stage({ mediaKind: "binary", byteLength: body.byteLength, label: "exact-chunk" });
    stage.write(body);
    const handle = await stage.publishDurable();
    const restarted = createResourceStore(
      () => "x",
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    await restarted.hydrate();
    const first = await restarted.readChunk(handle.ref, 0, 16);
    expect(first.bytes).toEqual(body);
    expect(first.done).toBe(true);
    expect(await restarted.readChunk(handle.ref, handle.byteLength, 9)).toEqual({
      offset: handle.byteLength,
      bytes: new Uint8Array(0),
      done: true,
    });
  });

  it("落盘分块比索引短一字节时明确报对账，不空转也不截断", async () => {
    const storage = new MemoryStorage();
    const limits = { maxBytes: 16, maxChunkBytes: 8, maxOpenStages: 4, maxTotalBytes: 16 };
    const s = createResourceStore(
      () => "r1",
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    const body = new Uint8Array(16).map((_, i) => (i + 3) % 256);
    const stage = s.stage({ mediaKind: "binary", byteLength: body.byteLength, label: "truncated" });
    stage.write(body);
    const handle = await stage.publishDurable();
    const listed = await storage.list({ kind: "published-resource-chunk", limit: 10 });
    const chunk = listed.records[0];
    if (chunk === undefined) {
      throw new Error("Publication did not store a chunk.");
    }
    const held = await storage.readSecure({ kind: chunk.kind, id: chunk.id });
    await storage.commit({
      kind: chunk.kind,
      id: chunk.id,
      expectedVersion: chunk.version,
      metadata: chunk.metadata,
      secureBody: held.subarray(0, held.byteLength - 1),
    });
    const restarted = createResourceStore(
      () => "x",
      limits,
      undefined,
      createStoredPublishedResources(storage, limits.maxChunkBytes),
    );
    await restarted.hydrate();
    const outcome = await (async () => {
      try {
        const first = await restarted.readChunk(handle.ref, 0, 16);
        const following = await restarted.readChunk(handle.ref, first.bytes.byteLength, 16);
        return {
          kind: "read" as const,
          firstBytes: first.bytes.byteLength,
          followingBytes: following.bytes.byteLength,
          followingDone: following.done,
        };
      } catch (error) {
        return { kind: "error" as const, code: (error as PrologueError).code };
      }
    })();
    expect(outcome).toEqual({ kind: "error", code: "STORAGE_RECONCILE_REQUIRED" });
  });

  it("撤销确认不能早于在途提交的清理；扣住回执也不能把资源读回来", async () => {
    let entered!: () => void;
    let write!: () => void;
    let ack!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const inner = new MemoryStorage();
    const storage = wrapStorage(inner);
    const originalBatch = storage.commitBatch.bind(storage);
    storage.commitBatch = async (inputs) => {
      entered();
      await new Promise<void>((resolve) => {
        write = resolve;
      });
      const result = await originalBatch(inputs);
      await new Promise<void>((resolve) => {
        ack = resolve;
      });
      return result;
    };
    const s = createResourceStore(
      () => "r1",
      undefined,
      undefined,
      createStoredPublishedResources(storage, 8),
    );
    const stage = s.stage({ mediaKind: "text", byteLength: 3, label: "late-ack" });
    stage.write(bytes("xyz"));
    const publishing = stage.publishDurable().then(
      () => undefined,
      () => undefined,
    );
    await waiting;
    const revoking = s.revoke(stage.ref);
    let revokedBeforeCommit = false;
    await Promise.race([
      revoking.then(() => {
        revokedBeforeCommit = true;
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 30)),
    ]);
    write();
    await new Promise((resolve) => setTimeout(resolve, 20));
    if (revokedBeforeCommit) {
      const recovered = createResourceStore(
        () => "x",
        undefined,
        undefined,
        createStoredPublishedResources(inner, 8),
      );
      await recovered.hydrate();
      expect(recovered.inspect(stage.ref)).toBeUndefined();
      expect((await asyncFailure(() => recovered.readChunk(stage.ref, 0))).code).toBe(
        "RESOURCE_NOT_PUBLISHED",
      );
    }
    ack();
    await Promise.all([publishing, revoking]);
    const recovered = createResourceStore(
      () => "y",
      undefined,
      undefined,
      createStoredPublishedResources(inner, 8),
    );
    await recovered.hydrate();
    expect(recovered.inspect(stage.ref)).toBeUndefined();
    expect((await asyncFailure(() => recovered.readChunk(stage.ref, 0))).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );
  });

  it("吸入销毁首次失败后，明确重试仍会调用同一份销毁", async () => {
    let calls = 0;
    let reject = true;
    const present = { bytes: bytes("abc") };
    const s = createResourceStore(() => "r1");
    const ref = s.adoptHostBytes(
      { stageId: "s1", byteLength: 3, digest: "d", label: "in", mediaType: "text/plain" },
      async () => ({ bytes: present.bytes, done: true }),
      async () => {
        calls += 1;
        if (reject) {
          throw createPrologueError("STORAGE_CONFLICT", "Host intake destruction refused.");
        }
        present.bytes = new Uint8Array(0);
      },
    );
    s.publishHostBytes(ref);
    s.publishHostBytes(ref);
    expect(s.publishedBytes).toBe(3);
    expect((await asyncFailure(() => s.revoke(ref))).code).toBe("STORAGE_CONFLICT");
    expect(calls).toBe(1);
    expect(s.inspect(ref)).toBeUndefined();
    expect((await asyncFailure(() => s.readChunk(ref, 0))).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(present.bytes).toEqual(bytes("abc"));
    reject = false;
    await s.revoke(ref);
    expect(calls).toBe(2);
    expect(present.bytes.byteLength).toBe(0);
    expect(s.inspect(ref)).toBeUndefined();
  });
});
