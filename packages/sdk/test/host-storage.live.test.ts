import { MemoryStorage } from "../src/testing/api/index.js";
import { createNodeHost } from "../src/node.js";
import { NodeRecords, storageFailure } from "../src/host/plugin/node-records.js";
import { NodeStorage } from "../src/host/plugin/node-storage.js";
import { DatabaseSync as Sqlite } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SECRET = "TOP-SECRET-BODY-DO-NOT-STORE-IN-CLEAR";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-store-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

/** 把这棵目录里所有文件的字节拼起来，用来验「磁盘上到底有没有明文」。 */
function allBytes(dir: string): string {
  let text = "";
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    text += entry.isDirectory() ? allBytes(path) : readFileSync(path, "latin1");
  }
  return text;
}

// 真实 Host 证据：真实磁盘、真实 AES-256-GCM、真实跨实例读回。
// 分册明写「Mock 不能证明加密和跨重启」，所以这些只能在这里验。
describe("真实 Node Host 的原子存储", () => {
  it("真的写到磁盘，且能力表跟着报 present", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    expect(runtime.capabilities.storage).toBe("present");
    await runtime.shutdown();
  });

  it("加密体在磁盘上是密文，不是明文", async () => {
    const host = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host, require: ["storage"] });
    await host.storage.commit({
      kind: "secrets",
      id: "a",
      expectedVersion: 0,
      metadata: { label: "safe-to-read" },
      secureBody: new TextEncoder().encode(SECRET),
    });

    // 整棵存储目录里都不该出现那串明文。
    expect(allBytes(root)).not.toContain(SECRET);
    // 但用 Host 的密钥读回来必须一模一样。
    const back = await host.storage.readSecure({ kind: "secrets", id: "a" });
    expect(new TextDecoder().decode(back)).toBe(SECRET);
  });

  it("换一个 Host 实例指向同一目录仍读得到——这才叫跨重启", async () => {
    const first = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host: first, require: ["storage"] });
    const made = await first.storage.commit({
      kind: "notes",
      id: "keep",
      expectedVersion: 0,
      metadata: { n: 42 },
      secureBody: new TextEncoder().encode(SECRET),
    });

    // 新实例 = 新进程的等价物：不共享任何内存状态。
    const second = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host: second, require: ["storage"] });
    const found = await second.storage.get({ kind: "notes", id: "keep" });
    expect(found?.version).toBe(made.version);
    expect(found?.metadata).toEqual({ n: 42 });
    // 加密体也要能跨实例解开——密钥是落在 Host 侧的，不在内存里。
    const back = await second.storage.readSecure({ kind: "notes", id: "keep" });
    expect(new TextDecoder().decode(back)).toBe(SECRET);
  });

  it("冲突不覆盖：磁盘上仍是旧内容", async () => {
    const host = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host, require: ["storage"] });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { who: "first" } });
    const error = await asyncFailure(() =>
      host.storage.commit({ kind: "notes", id: "a", expectedVersion: 9, metadata: { who: "second" } }),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
    expect((await host.storage.get({ kind: "notes", id: "a" }))?.metadata).toEqual({ who: "first" });
    // 冲突也不该留下临时文件。
    expect(allBytes(root)).not.toContain("second");
  });

  it("被改过的密文不认证——不返回半截数据", async () => {
    const host = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host, require: ["storage"] });
    await host.storage.commit({
      kind: "notes",
      id: "a",
      expectedVersion: 0,
      metadata: {},
      secureBody: new TextEncoder().encode(SECRET),
    });

    // 直接在库里把密文改掉，模拟内容被人动过。
    const db = new DatabaseSync(join(root, "records.sqlite"));
    try {
      const row = db.prepare("SELECT envelope FROM records WHERE kind='notes' AND id='a'").get() as { envelope: Uint8Array };
      const held = JSON.parse(Buffer.from(row.envelope).toString("utf8")) as { secure: { body: string } };
      const tampered = Buffer.from(held.secure.body, "base64");
      tampered[0] = tampered[0] === undefined ? 0 : tampered[0] ^ 0xff;
      held.secure.body = tampered.toString("base64");
      db.prepare("UPDATE records SET envelope=? WHERE kind='notes' AND id='a'").run(Buffer.from(JSON.stringify(held)));
    } finally { db.close(); }

    const error = await asyncFailure(() => host.storage.readSecure({ kind: "notes", id: "a" }));
    expect(error.code).toBe("STORAGE_ENCRYPTION_UNAVAILABLE");
  });

  it("回执里没有任何路径", async () => {
    const host = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host, require: ["storage"] });
    const record = await host.storage.commit({
      kind: "notes",
      id: "a",
      expectedVersion: 0,
      metadata: { n: 1 },
    });
    const asText = JSON.stringify(record);
    expect(asText).not.toContain(root);
    expect(asText).not.toContain("/");
    expect(Object.keys(record)).not.toContain("path");
  });

  it("kind / id 带空字节或上跳被拒，且不在磁盘上留东西", async () => {
    const host = createNodeHost({ storageRoot: root });
    await createRuntime({ app: APP, host, require: ["storage"] });
    for (const id of ["..", "a/b", "x\0y"]) {
      const error = await asyncFailure(() =>
        host.storage.commit({ kind: "notes", id, expectedVersion: 0, metadata: {} }),
      );
      expect(error.code).toBe("STORAGE_KEY_INVALID");
    }
    expect(readdirSync(root)).not.toContain("records");
  });

  it("对外暴露的 NodeHost.storage 拦截保留 kind dispatch（不区分大小写），同时不影响内部派出栅栏和带前缀的 kind", async () => {
    const host = createNodeHost({ storageRoot: root });
    for (const reserved of ["dispatch", "DISPATCH", "Dispatch"]) {
      expect((await asyncFailure(() => host.storage.get({ kind: reserved, id: "e1" }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.list({ kind: reserved }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.commit({ kind: reserved, id: "e1", expectedVersion: 0, metadata: {} }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.commitBatch([{ kind: reserved, id: "e1", expectedVersion: 0, metadata: {} }]))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.commitGuarded!([{ kind: reserved, id: "e1", expectedVersion: 0, metadata: {} }], () => undefined))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.remove({ kind: reserved, id: "e1", expectedVersion: 1 }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.purge({ kind: reserved, id: "e1" }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.discard({ kind: reserved, id: "e1" }))).code).toBe("STORAGE_KEY_INVALID");
      expect((await asyncFailure(() => host.storage.readSecure({ kind: reserved, id: "e1" }))).code).toBe("STORAGE_KEY_INVALID");
      expect(() => host.storage.observations?.(reserved)).toThrow();
    }

    // 带应用前缀的 kind（例如 ScopedStorage 生成的 <appId>~dispatch）不受影响。
    const scoped = await host.storage.commit({ kind: "app~dispatch", id: "e1", expectedVersion: 0, metadata: { ok: true } });
    expect(scoped.kind).toBe("app~dispatch");

    // 内部 NodeDispatchFence 仍可正常读写底层 dispatch 记录。
    const permit = await host.openDispatch({
      fingerprint: "eff-1",
      policyReceipt: "policy-1",
      ttlMs: 30_000,
    });
    const closed = await host.closeDispatch({ permit, ok: true });
    expect(closed.state).toBe("dispatched");
    const inspected = await host.inspectDispatch({ fingerprint: "eff-1" });
    expect(inspected.state).toBe("dispatched");
  });

  it("NodeHost.storage Proxy 只暴露公开 HostStorage 白名单方法，不透传内部成员且保留真实原型", async () => {
    const host = createNodeHost({ storageRoot: root });
    for (const internal of [
      "read", "write", "close", "records", "cache", "envelopeFor", "secretKey", "root", "key",
    ]) {
      expect(Reflect.get(host.storage, internal), internal).toBeUndefined();
      expect(internal in host.storage, internal).toBe(false);
    }
    for (const pub of [
      "get", "list", "commit", "commitBatch", "commitGuarded",
      "remove", "purge", "discard", "readSecure", "observations",
    ]) {
      expect(typeof Reflect.get(host.storage, pub), pub).toBe("function");
      expect(pub in host.storage, pub).toBe(true);
    }

    // 保留真实原型（兼容消费方测试对 NodeStorage.prototype.get 的故障注入）。
    const proto = Object.getPrototypeOf(host.storage) as {
      get: typeof host.storage.get;
      constructor?: { name?: string };
    };
    expect(proto).not.toBeNull();
    expect(proto.constructor?.name).toBe("NodeStorage");
    expect(typeof proto.get).toBe("function");

    const originalGet = proto.get;
    let intercepted = 0;
    proto.get = async function (input) {
      intercepted += 1;
      return originalGet.call(this, input);
    };
    try {
      await expect(host.storage.get({ kind: "notes", id: "missing" })).resolves.toBeUndefined();
      expect(intercepted).toBe(1);
      // 即便原型被替换，公开 Proxy 仍在前置拦截保留 kind "dispatch"。
      expect((await asyncFailure(() => host.storage.get({ kind: "dispatch", id: "e1" }))).code).toBe("STORAGE_KEY_INVALID");
      expect(intercepted).toBe(1);
    } finally {
      proto.get = originalGet;
    }
  });
});

describe("开库", () => {
  it("0.1.0-rc 之前的 records/ JSON 树既不读也不动：开库照常，旧文件逐字节不变", async () => {
    const legacy = join(root, "records", "notes");
    mkdirSync(legacy, { recursive: true });
    const old = JSON.stringify({ version: 3, updatedAtMs: 1, metadata: { n: 1 }, tombstoned: false });
    writeFileSync(join(legacy, "kept.json"), old);
    writeFileSync(join(legacy, "kept.json.cas"), "");
    const host = createNodeHost({ storageRoot: root });
    expect(await host.storage.get({ kind: "notes", id: "kept" })).toBeUndefined();
    await host.storage.commit({ kind: "notes", id: "fresh", expectedVersion: 0, metadata: {} });
    await host.closeStorage();
    expect(readFileSync(join(legacy, "kept.json"), "utf8")).toBe(old);
    expect(readFileSync(join(legacy, "kept.json.cas"), "utf8")).toBe("");
    expect(readdirSync(legacy).sort()).toEqual(["kept.json", "kept.json.cas"]);
    expect(existsSync(join(root, "records.sqlite"))).toBe(true);
  });

  it("库文件坏了：开库给一句能照着做的错误，不吞掉、不改那个文件", async () => {
    writeFileSync(join(root, "records.sqlite"), "this is not a database, it is a damaged file of some length".repeat(20));
    const before = readFileSync(join(root, "records.sqlite"));
    const error = await asyncFailure(async () => createNodeHost({ storageRoot: root }));
    expect(error.code).toBe("STORAGE_RECONCILE_REQUIRED");
    expect(error.safeMessage).toContain("records.sqlite");
    expect(error.safeMessage).not.toContain(root);
    expect(readFileSync(join(root, "records.sqlite"))).toEqual(before);
  });
});

describe("稳定错误码只说清一件事", () => {
  const sqlite = (errcode: number) => Object.assign(new Error("sqlite"), { code: "ERR_SQLITE_ERROR", errcode });
  it("锁等太久是「这次没写成、可以再试」，不是版本冲突；只有提交失败才要对账；磁盘满就是磁盘满", () => {
    expect(storageFailure(sqlite(5), "write").code).toBe("STORAGE_UNAVAILABLE");
    expect(storageFailure(sqlite(6), "commit").code).toBe("STORAGE_UNAVAILABLE");
    expect(storageFailure(sqlite(1), "write").code).toBe("STORAGE_UNAVAILABLE");
    expect(storageFailure(sqlite(10), "commit").code).toBe("STORAGE_RECONCILE_REQUIRED");
    expect(storageFailure(sqlite(13), "commit").code).toBe("STORAGE_QUOTA_EXCEEDED");
    expect(storageFailure(sqlite(13 | (1 << 8)), "write").code).toBe("STORAGE_QUOTA_EXCEEDED");
    expect(storageFailure(Object.assign(new Error("full"), { code: "ENOSPC" }), "write").code).toBe("STORAGE_QUOTA_EXCEEDED");
    // SQLITE_IOERR_WRITE is also EIO / a failing disk, and Node cannot see the errno: not reported as quota.
    expect(storageFailure(sqlite(778), "write").code).toBe("STORAGE_UNAVAILABLE");
    expect(storageFailure(sqlite(778), "commit").code).toBe("STORAGE_RECONCILE_REQUIRED");
  });

  it("开事务失败：确定没写，报 STORAGE_UNAVAILABLE；提交失败：不知道写没写成，报 STORAGE_RECONCILE_REQUIRED", async () => {
    const host = createNodeHost({ storageRoot: root });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } });
    const exec = DatabaseSync.prototype.exec;
    const failOn = (statement: string) => { DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string) {
      if (sql === statement) throw Object.assign(new Error("injected"), { code: "ERR_SQLITE_ERROR", errcode: 10 });
      return exec.call(this, sql);
    }; };
    try {
      failOn("BEGIN IMMEDIATE");
      await expect(host.storage.commit({ kind: "notes", id: "a", expectedVersion: 1, metadata: { n: 2 } })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      failOn("COMMIT");
      await expect(host.storage.commit({ kind: "notes", id: "a", expectedVersion: 1, metadata: { n: 2 } })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    } finally { DatabaseSync.prototype.exec = exec; }
    expect((await host.storage.get({ kind: "notes", id: "a" }))?.version).toBe(1);
  });
});

describe("坏掉的一行不拖垮整个 kind", () => {
  it("列表跳过并点名它、游标照常往下；精确读照样报对账；版本 0 的写覆盖它，清除也删得掉", async () => {
    const host = createNodeHost({ storageRoot: root });
    for (const id of ["a", "b", "c"]) await host.storage.commit({ kind: "notes", id, expectedVersion: 0, metadata: { id } });
    const db = new DatabaseSync(join(root, "records.sqlite"));
    try { db.prepare("UPDATE records SET envelope=? WHERE kind='notes' AND id='b'").run(Buffer.from("{torn")); } finally { db.close(); }
    const first = await host.storage.list({ kind: "notes", limit: 2 });
    expect(first.records.map((one) => one.id)).toEqual(["a"]);
    expect(first.damaged).toEqual(["b"]);
    expect((await host.storage.list({ kind: "notes", limit: 2, cursor: first.cursor! })).records.map((one) => one.id)).toEqual(["c"]);
    await expect(host.storage.get({ kind: "notes", id: "b" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(host.storage.commit({ kind: "notes", id: "b", expectedVersion: 0, metadata: { fixed: true } })).resolves.toMatchObject({ version: 1 });
    const again = new DatabaseSync(join(root, "records.sqlite"));
    try { again.prepare("UPDATE records SET envelope=? WHERE kind='notes' AND id='c'").run(Buffer.from("{torn")); } finally { again.close(); }
    await host.storage.purge({ kind: "notes", id: "c" });
    expect((await host.storage.list({ kind: "notes" })).records.map((one) => one.id)).toEqual(["a", "b"]);
  });

  it("升级前留下的密封游标被干净地拒绝，不会被当成一个 id", async () => {
    const host = createNodeHost({ storageRoot: root });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {} });
    const sealedBefore = Buffer.alloc(48, 7).toString("base64url");
    await expect(host.storage.list({ kind: "notes", cursor: sealedBefore })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
  });
});

describe("存储钥匙", () => {
  it("没封过任何正文的空钥匙文件换一把新的；封过正文就不换，明确失败", async () => {
    writeFileSync(join(root, "storage.key"), "");
    const host = createNodeHost({ storageRoot: root });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode(SECRET) });
    expect(readFileSync(join(root, "storage.key")).byteLength).toBe(32);
    expect(new TextDecoder().decode(await host.storage.readSecure({ kind: "notes", id: "a" }))).toBe(SECRET);
    expect(readdirSync(root).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    await host.closeStorage();

    writeFileSync(join(root, "storage.key"), "short");
    const later = createNodeHost({ storageRoot: root });
    await expect(later.storage.commit({ kind: "notes", id: "b", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("x") }))
      .rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    expect(readFileSync(join(root, "storage.key"), "utf8")).toBe("short");
  });
});

describe("换钥匙的竞态", () => {
  it("两个进程同时换一把尺寸不对的钥匙：决定在写锁里做，谁封的正文都解得开", async () => {
    writeFileSync(join(root, "storage.key"), "short");
    const sealedBySomeoneElse: string[] = [];
    const check = NodeRecords.prototype.hasSealedBodies;
    NodeRecords.prototype.hasSealedBodies = function (this: NodeRecords) {
      // Another process gets its turn exactly here. It can only act if this decision is NOT under the write lock.
      const probe = new Sqlite(join(root, "records.sqlite"), { timeout: 0 });
      let unlocked = true;
      try { probe.exec("BEGIN IMMEDIATE"); probe.exec("ROLLBACK"); } catch { unlocked = false; } finally { probe.close(); }
      if (unlocked && sealedBySomeoneElse.length === 0) {
        NodeRecords.prototype.hasSealedBodies = check;
        const other = new NodeStorage(root);
        void other.commit({ kind: "notes", id: "theirs", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("their body") });
        sealedBySomeoneElse.push("theirs");
        other.close();
      }
      return check.call(this);
    };
    try {
      const mine = createNodeHost({ storageRoot: root });
      await mine.storage.commit({ kind: "notes", id: "mine", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("my body") });
      await mine.closeStorage();
    } finally { NodeRecords.prototype.hasSealedBodies = check; }
    const reader = createNodeHost({ storageRoot: root });
    expect(new TextDecoder().decode(await reader.storage.readSecure({ kind: "notes", id: "mine" }))).toBe("my body");
    for (const id of sealedBySomeoneElse) expect(new TextDecoder().decode(await reader.storage.readSecure({ kind: "notes", id }))).toBe("their body");
  });
});

describe("开库失败与坏行", () => {
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("读不了库文件（权限）不是「库坏了」：报 STORAGE_UNAVAILABLE，不叫人挪走好库", async () => {
    const host = createNodeHost({ storageRoot: root });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: {} });
    await host.closeStorage();
    chmodSync(join(root, "records.sqlite"), 0o000);
    try {
      const error = await asyncFailure(async () => createNodeHost({ storageRoot: root }));
      expect(error.code).toBe("STORAGE_UNAVAILABLE");
      expect(error.safeMessage).not.toContain("damaged");
    } finally { chmodSync(join(root, "records.sqlite"), 0o600); }
  });

  it("坏行在精确批量观察里也只让那一条缺席并点名，不拖垮整批", async () => {
    const host = createNodeHost({ storageRoot: root });
    for (const id of ["a", "b"]) await host.storage.commit({ kind: "notes", id, expectedVersion: 0, metadata: { id } });
    const db = new DatabaseSync(join(root, "records.sqlite"));
    try { db.prepare("UPDATE records SET envelope=? WHERE kind='notes' AND id='b'").run(Buffer.from("{torn")); } finally { db.close(); }
    const observed = await host.storage.observations!("notes")!.capture(["a", "b"]);
    expect(observed.records[0]?.id).toBe("a");
    expect(observed.records[1]).toBeUndefined();
    expect(observed.damaged).toEqual(["b"]);
    expect((await observed.refresh(["a", "b"])).damaged).toEqual(["b"]);
  });
});

it.each(["node", "memory"])("uses one CAS semantics for a single indexed operation and its batch (%s)", async kind => {
  const host = createNodeHost({ storageRoot: root });
  const storage = kind === "node" ? host.storage : new MemoryStorage();
  try {
    const key = { kind: "items", id: "row" };
    const saved = await storage.commit({ ...key, expectedVersion: 0, metadata: { n: 3 } });
    const input = { ...key, expectedVersion: saved.version, metadata: {} };
    expect(await storage.commit({ ...input, batchAction: "compare" })).toEqual(saved);
    await expect(storage.commitBatch([{ ...input, batchAction: "discard" }, input])).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await storage.get(key)).toEqual(saved);
    expect(await storage.commit({ ...input, batchAction: "discard" })).toEqual(saved);
    expect(await storage.get(key)).toBeUndefined();
  } finally { await host.closeStorage(); }
});
