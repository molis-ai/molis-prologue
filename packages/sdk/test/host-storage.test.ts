import { describe, expect, it } from "vitest";
import { assertStorageSegment } from "../src/host/core/index.js";
import { MemoryStorage } from "../src/testing/api/index.js";
import type { PrologueError } from "../src/index.js";

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("存储：寻址片段不是路径", () => {
  const bad: readonly [string, string][] = [
    ["空字节", "ab\0cd"],
    ["路径分隔符", "a/b"],
    ["反斜杠", "a\\b"],
    ["上跳", ".."],
    ["单点", "."],
    ["以点开头", ".hidden"],
    ["空串", ""],
    ["带空格", "a b"],
  ];
  for (const [name, value] of bad) {
    it(`拒绝${name}`, () => {
      expect(failure(() => assertStorageSegment(value, "id")).code).toBe("STORAGE_KEY_INVALID");
    });
  }

  it("正常片段放行", () => {
    expect(assertStorageSegment("session-01.v2_final", "id")).toBe("session-01.v2_final");
  });
});

describe("存储：条件提交", () => {
  it("expectedVersion 0 表示必须还不存在", async () => {
    const store = new MemoryStorage();
    const first = await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } });
    expect(first.version).toBe(1);
    const error = await asyncFailure(() =>
      store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 2 } }),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
  });

  it("冲突不覆盖——磁盘上还是旧内容", async () => {
    const store = new MemoryStorage();
    await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { who: "first" } });
    const error = await asyncFailure(() =>
      store.commit({ kind: "notes", id: "a", expectedVersion: 5, metadata: { who: "second" } }),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
    expect((await store.get({ kind: "notes", id: "a" }))?.metadata).toEqual({ who: "first" });
  });

  it("两个写者只有带对版本的那个成功——不做谁后写谁赢", async () => {
    const store = new MemoryStorage();
    const base = await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } });
    await store.commit({ kind: "notes", id: "a", expectedVersion: base.version, metadata: { n: 2 } });
    // 第二个写者还拿着旧版本号。
    const error = await asyncFailure(() =>
      store.commit({ kind: "notes", id: "a", expectedVersion: base.version, metadata: { n: 3 } }),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
    expect((await store.get({ kind: "notes", id: "a" }))?.metadata).toEqual({ n: 2 });
  });

  it("批量要么全成要么全不成", async () => {
    const store = new MemoryStorage();
    await store.commit({ kind: "notes", id: "b", expectedVersion: 0, metadata: { n: 1 } });
    const error = await asyncFailure(() =>
      store.commitBatch([
        { kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } },
        // 这条版本不对，整批都不该生效。
        { kind: "notes", id: "b", expectedVersion: 0, metadata: { n: 9 } },
      ]),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
    expect(await store.get({ kind: "notes", id: "a" })).toBeUndefined();
    expect((await store.get({ kind: "notes", id: "b" }))?.metadata).toEqual({ n: 1 });
  });
});

describe("存储：先墓碑后清除", () => {
  it("remove 留墓碑，记录还在账上", async () => {
    const store = new MemoryStorage();
    const made = await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } });
    const gone = await store.remove({ kind: "notes", id: "a", expectedVersion: made.version });
    expect(gone.tombstoned).toBe(true);
    expect(gone.version).toBe(made.version + 1);
    expect((await store.get({ kind: "notes", id: "a" }))?.tombstoned).toBe(true);
  });

  it("没墓碑不许物理清除", async () => {
    const store = new MemoryStorage();
    await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {} });
    expect((await asyncFailure(() => store.purge({ kind: "notes", id: "a" }))).code).toBe("STORAGE_CONFLICT");
  });

  it("墓碑之后可以清除，清完就查不到了", async () => {
    const store = new MemoryStorage();
    const made = await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {} });
    await store.remove({ kind: "notes", id: "a", expectedVersion: made.version });
    await store.purge({ kind: "notes", id: "a" });
    expect(await store.get({ kind: "notes", id: "a" })).toBeUndefined();
  });

  it("discard 直接抹掉，不要求先墓碑，缺了也成功", async () => {
    const store = new MemoryStorage();
    await store.commit({
      kind: "notes",
      id: "a",
      expectedVersion: 0,
      metadata: { n: 1 },
      secureBody: new Uint8Array([1, 2, 3]),
    });
    await store.discard({ kind: "notes", id: "a" });
    expect(await store.get({ kind: "notes", id: "a" })).toBeUndefined();
    await store.discard({ kind: "notes", id: "a", syncDirectory: true });
    await store.discard({ kind: "notes", id: "missing" });
    // remove 仍是墓碑。discard 没有把它换成直接删除。
    const made = await store.commit({ kind: "notes", id: "b", expectedVersion: 0, metadata: {} });
    expect((await store.remove({ kind: "notes", id: "b", expectedVersion: made.version })).tombstoned).toBe(true);
  });

  it("remove 也要带对版本", async () => {
    const store = new MemoryStorage();
    await store.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {} });
    expect(
      (await asyncFailure(() => store.remove({ kind: "notes", id: "a", expectedVersion: 7 }))).code,
    ).toBe("STORAGE_CONFLICT");
  });
});

describe("存储：分页", () => {
  it("按 id 稳定排序，游标能续读", async () => {
    const store = new MemoryStorage();
    for (const id of ["c", "a", "b", "d"]) {
      await store.commit({ kind: "notes", id, expectedVersion: 0, metadata: {} });
    }
    const first = await store.list({ kind: "notes", limit: 2 });
    expect(first.records.map((r) => r.id)).toEqual(["a", "b"]);
    const cursor = first.cursor;
    expect(cursor).toBeDefined();
    const second = await store.list({ kind: "notes", limit: 2, cursor: cursor as string });
    expect(second.records.map((r) => r.id)).toEqual(["c", "d"]);
    expect(second.cursor).toBeUndefined();
  });
});
