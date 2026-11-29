import { createNodeHost } from "../src/node.js";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  it("旧版 JSON 目录开库时一次性导进 SQLite：坏文件、写声明和隐藏杂物跳过，旧目录留作备份", async () => {
    const seed = createNodeHost({ storageRoot: root });
    const made = await seed.storage.commit({ kind: "notes", id: "kept", expectedVersion: 0, metadata: { n: 1 }, secureBody: new TextEncoder().encode(SECRET) });
    await seed.closeStorage();
    // 把这条搬成旧版落盘形状，再放一些旧版常见的杂物。
    const reader = new DatabaseSync(join(root, "records.sqlite"));
    const row = reader.prepare("SELECT envelope FROM records WHERE kind='notes' AND id='kept'").get() as { envelope: Uint8Array };
    reader.prepare("DELETE FROM records").run();
    reader.close();
    const legacy = join(root, "records", "notes");
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "kept.json"), Buffer.from(row.envelope));
    writeFileSync(join(legacy, "kept.json.cas"), "");
    writeFileSync(join(legacy, "torn.json"), "{not json");
    writeFileSync(join(legacy, ".DS_Store"), "junk");
    writeFileSync(join(root, "records", ".DS_Store"), "junk");

    const host = createNodeHost({ storageRoot: root });
    const found = await host.storage.get({ kind: "notes", id: "kept" });
    expect(found).toMatchObject({ version: made.version, metadata: { n: 1 }, hasSecureBody: true });
    expect(new TextDecoder().decode(await host.storage.readSecure({ kind: "notes", id: "kept" }))).toBe(SECRET);
    expect((await host.storage.list({ kind: "notes" })).records.map((one) => one.id)).toEqual(["kept"]);
    expect(existsSync(join(root, "records"))).toBe(false);
    expect(existsSync(join(root, "records.migrated", "notes", "torn.json"))).toBe(true);
    // 导完之后照常按版本写；没有遗留写声明能锁住这条记录。
    await expect(host.storage.commit({ kind: "notes", id: "kept", expectedVersion: made.version, metadata: { n: 2 } })).resolves.toMatchObject({ version: made.version + 1 });
  });
});
