/**
 * 存储记录的 `metadata` 读出来要核形状（Q6）：形状不对是**明确的损坏**（`STORAGE_RECONCILE_REQUIRED`），
 * 不是「读出一份缺字段的东西接着用」。
 *
 * 真 Node Host、真落盘：记录是真写到临时目录里再被写坏的。守卫只核读者要解引用的字段——
 * 旧记录缺后来才加的字段、多出来的字段，都不是损坏，下面第一组就是证明这一点。
 */
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type RegistryScope, type Runtime } from "../src/index.js";
import {
  createRegistryStore,
  registryRecordId,
  findIdempotent,
  runIdempotent,
  ScopedStorage,
} from "../src/runtime/core/index.js";
import { decodeMetadata, isPlainRecord } from "../src/host/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const RECONCILE = "STORAGE_RECONCILE_REQUIRED";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "meta-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected the call to fail");
    },
    (error: unknown) => error as PrologueError,
  );

async function ready(): Promise<{ readonly host: ReturnType<typeof createNodeHost>; readonly runtime: Runtime }> {
  const host = createNodeHost({ storageRoot: root });
  return { host, runtime: await createRuntime({ app: APP, host }) };
}

/** 把一条已有记录的 metadata 整个换掉（CAS 对着当前版本），加密体照旧。 */
async function overwrite(
  store: Pick<ScopedStorage, "get" | "commit" | "readSecure">,
  kind: string,
  id: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  const held = await store.get({ kind, id });
  if (held === undefined) throw new Error(`no such record ${kind}/${id}`);
  await store.commit({
    kind,
    id,
    expectedVersion: held.version,
    metadata,
    ...(held.hasSecureBody ? { secureBody: await store.readSecure({ kind, id }) } : {}),
  });
}

/** 错误里不带记录 id，也不带路径——只说是哪一种记录、要人对账。 */
const safe = (error: PrologueError, ...secrets: string[]): void => {
  expect(error.safeMessage).toContain("damaged");
  for (const secret of secrets) expect(error.safeMessage).not.toContain(secret);
  expect(error.safeMessage).not.toContain(root);
};

describe("会话记录：旧的、多出字段的照常，形状坏了的明确失败", () => {
  it("旧的最小记录能打开；多出来的字段整份带走再提交时还在（前向兼容）", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    // 旧账：只有 state。多出的字段：以后某一版才会有。
    await overwrite(runtime.store, "sessions", session.ref.id, { state: "active", futureField: { keep: "me" } });

    const reopened = await runtime.sessions.open(session.ref);
    expect(reopened).toBeDefined();
    await reopened?.updateMetadata({ tags: ["a"] });

    const after = await runtime.store.get({ kind: "sessions", id: session.ref.id });
    expect(after?.metadata).toMatchObject({ state: "active", futureField: { keep: "me" }, meta: { tags: ["a"] } });
  }, 30_000);

  const DAMAGED: readonly [string, Record<string, unknown>][] = [
    ["state 不是三种之一", { state: "bogus" }],
    ["没有 state", {}],
    ["runs 不是字符串数组", { state: "active", runs: "not-an-array" }],
    ["injected 的条目缺字段", { state: "active", injected: [{ envelope: 1 }] }],
    ["rewinds 不是数组", { state: "active", rewinds: {} }],
    ["objective 缺字段", { state: "active", objective: { description: 1 } }],
    ["meta.tags 不是数组", { state: "active", meta: { tags: "x" } }],
  ];
  for (const [label, metadata] of DAMAGED) {
    it(`坏记录（${label}）：打开明确失败，不带 id 或路径`, async () => {
      const { runtime } = await ready();
      const session = await runtime.sessions.create();
      await overwrite(runtime.store, "sessions", session.ref.id, metadata);

      const error = await failure(() => runtime.sessions.open(session.ref));
      expect(error.code).toBe(RECONCILE);
      safe(error, session.ref.id);
    }, 30_000);
  }

  it("一条开着的会话在盘上被写坏之后，再写明确失败，且不把坏内容整份带走再提交", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await overwrite(runtime.store, "sessions", session.ref.id, { state: "active", runs: 7 });

    const error = await failure(() => session.updateMetadata({ favorite: true }));
    expect(error.code).toBe(RECONCILE);
    // 坏的那份原样还在盘上：没有被「合并」成一份看起来正常的新记录。
    const after = await runtime.store.get({ kind: "sessions", id: session.ref.id });
    expect(after?.metadata).toEqual({ state: "active", runs: 7 });
  }, 30_000);

  it("搜索遇到一条坏会话：记进 unreadable，整次搜索不失败，好的照常搜", async () => {
    const { runtime } = await ready();
    const good = await runtime.sessions.create();
    const bad = await runtime.sessions.create();
    await overwrite(runtime.store, "sessions", bad.ref.id, { state: "active", runs: 7 });

    const report = await runtime.sessions.search({ text: "anything" });
    expect(report.cancelled).toBe(false);
    const flagged = report.unreadable.find((one) => one.session.id === bad.ref.id);
    expect(flagged?.why).toContain("damaged");
    expect(report.unreadable.some((one) => one.session.id === good.ref.id)).toBe(false);
  }, 30_000);
});

describe("幂等账", () => {
  it("好的条目照常回放；坏的条目明确失败（不是被当成「同键不同内容」的冲突）", async () => {
    const { runtime } = await ready();
    const store = runtime.store;
    const input = { command: "demo", key: "k1", fingerprint: "fp-1" };
    const first = await runIdempotent(store, input, async () => "value");
    expect(first).toMatchObject({ value: "value", replayed: false });
    expect(await runIdempotent(store, input, async () => "other")).toMatchObject({ value: "value", replayed: true });
    expect(await findIdempotent(store, { command: "demo", key: "k1" })).toBe("value");

    const records = (await store.list({ kind: "idempotency" })).records;
    const original = records.find((one) => one.metadata.command === input.command && one.metadata.key === input.key);
    if (original === undefined) throw new Error("The completed command has no stored identity.");
    await overwrite(store, "idempotency", original.id, { fingerprint: 42 });
    const again = await failure(() => runIdempotent(store, input, async () => "other"));
    expect(again.code).toBe(RECONCILE);
    safe(again, "demo.k1");
    expect((await failure(() => findIdempotent(store, { command: "demo", key: "k1" }))).code).toBe(RECONCILE);
  }, 30_000);

  it("结果是 undefined 的条目（落盘就没有 outcome）仍然是好的", async () => {
    const { runtime } = await ready();
    const input = { command: "demo", key: "k2", fingerprint: "fp-2" };
    await runIdempotent(runtime.store, input, async () => undefined);
    expect(await runIdempotent(runtime.store, input, async () => "other")).toMatchObject({ value: undefined, replayed: true });
  }, 30_000);
});

describe("登记表", () => {
  const GLOBAL: RegistryScope = { kind: "global" };
  const SESSION: RegistryScope = { kind: "session", id: "s1" };

  it("坏的行：读、改（put / retire）都明确失败；说不清自己属于哪个作用域的记录不在任何人的视野里", async () => {
    const { runtime } = await ready();
    const rows = createRegistryStore<{ readonly title: string }>({ store: runtime.store, kind: "testrows" });
    await rows.put({ scope: GLOBAL, id: "a", version: 1, shape: 1, value: { title: "A" } });
    await rows.put({ scope: GLOBAL, id: "b", version: 1, shape: 1, value: { title: "B" } });
    expect((await rows.list(GLOBAL)).map((one) => one.id).sort()).toEqual(["a", "b"]);

    // b 说它属于 global，但别的字段坏了：属于这个作用域而形状坏了，要明确失败。
    await overwrite(runtime.store, "testrows", registryRecordId(GLOBAL, "b", 1), { scope: "global", rowId: "b", version: "1", state: "active", shape: 1 });
    expect((await failure(() => rows.get(GLOBAL, "b", 1))).code).toBe(RECONCILE);
    expect((await failure(() => rows.list(GLOBAL))).code).toBe(RECONCILE);
    expect((await failure(() => rows.retire(GLOBAL, "b", 1))).code).toBe(RECONCILE);
    expect((await failure(() => rows.put({ scope: GLOBAL, id: "b", version: 1, shape: 1, value: { title: "B2" } }))).code).toBe(RECONCILE);

    // b 连作用域都说不清：它不属于别的作用域的任何一个读者，别的作用域照常。
    await overwrite(runtime.store, "testrows", registryRecordId(GLOBAL, "b", 1), { junk: true });
    await rows.put({ scope: SESSION, id: "c", version: 1, shape: 1, value: { title: "C" } });
    expect((await rows.list(SESSION)).map((one) => one.id)).toEqual(["c"]);
    expect((await rows.list(GLOBAL)).map((one) => one.id)).toEqual(["a"]);
  }, 30_000);
});

describe("派出栅栏（Node Host）", () => {
  it("栅栏记录被写坏：问状态和再开都明确失败，不把它当成「没发生过」或「已经发过」", async () => {
    const { host } = await ready();
    const fingerprint = "effect@{\"path\":\"a.ts\"}";
    const id = createHash("sha256").update(fingerprint).digest("hex");

    const permit = await host.openDispatch({ fingerprint, policyReceipt: "p-1", ttlMs: 60_000 });
    expect((await host.inspectDispatch({ fingerprint })).state).toBe("unknown");
    expect(permit.fingerprint).toBe(fingerprint);

    // 公共 host.storage 已禁止触碰保留的 dispatch bucket，这里直接改库里那一行以验证读回对账。
    const db = new DatabaseSync(join(root, "records.sqlite"));
    try {
      const row = db.prepare("SELECT envelope FROM records WHERE kind='dispatch' AND id=?").get(id) as { envelope: Uint8Array };
      const envelope = JSON.parse(Buffer.from(row.envelope).toString("utf8")) as Record<string, unknown>;
      db.prepare("UPDATE records SET envelope=? WHERE kind='dispatch' AND id=?")
        .run(Buffer.from(JSON.stringify({ ...envelope, metadata: { state: "sent-maybe", permitId: permit.id } })), id);
    } finally { db.close(); }
    const inspected = await failure(() => host.inspectDispatch({ fingerprint }));
    expect(inspected.code).toBe(RECONCILE);
    safe(inspected, id);
    expect((await failure(() => host.openDispatch({ fingerprint, policyReceipt: "p-1", ttlMs: 60_000 }))).code).toBe(RECONCILE);
    expect((await failure(() => host.settleDispatch({ fingerprint, proof: { kind: "known-not-happened", why: "x" } }))).code).toBe(RECONCILE);
  }, 30_000);
});

describe("重启时读回来的几样：坏了就明确失败，不当成「没有」", () => {
  it("函数结果缓存里有坏记录：只跳过那一条，建 Runtime 照常（它只是缓存）", async () => {
    const { runtime } = await ready();
    await runtime.store.commit({ kind: "function-attempt", id: "k-1", expectedVersion: 0, metadata: { idempotencyKey: "k-1", phase: "half-way" } });
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), preset: "typed-function" });
    expect(reopened.state).toBe("ready");
    expect((await failure(() => reopened.replayFunction("k-1"))).code).toBe("FUNCTION_RUN_NOT_REPLAYABLE");
    await reopened.shutdown();
  }, 30_000);

  it("血缘图坏了：建 Runtime 失败，说的是「血缘图损坏」而不是一个 TypeError", async () => {
    const { runtime } = await ready();
    // 还没发布过资源时血缘图这条记录可能不存在：有就换成坏的，没有就直接写一条坏的。
    const held = await runtime.store.get({ kind: "lineage", id: "graph" });
    await runtime.store.commit({ kind: "lineage", id: "graph", expectedVersion: held?.version ?? 0, metadata: { edges: "nope" } });
    const error = await failure(() => createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) }));
    expect(error.code).toBe(RECONCILE);
    expect(error.safeMessage).toContain("lineage graph");
  }, 30_000);

  it("权限快照：形状对的取得回来，坏的明确失败（不是一份空快照）", async () => {
    const { runtime } = await ready();
    const snapshot = {
      ref: { kind: "policy-snapshot", id: "abc12345", revision: 1 },
      rules: [],
      posture: { sandbox: "workspace-write", network: false },
      fingerprint: "abc12345",
      takenAtMs: 1,
    };
    await runtime.store.commit({ kind: "policy-snapshot", id: "abc12345", expectedVersion: 0, metadata: snapshot });
    expect(await runtime.loadPolicySnapshot("abc12345")).toMatchObject({ fingerprint: "abc12345" });

    await runtime.store.commit({ kind: "policy-snapshot", id: "bad00000", expectedVersion: 0, metadata: { ...snapshot, rules: "x", fingerprint: "bad00000" } });
    const error = await failure(() => runtime.loadPolicySnapshot("bad00000"));
    expect(error.code).toBe(RECONCILE);
    safe(error, "bad00000");
  }, 30_000);
});

describe("decodeMetadata", () => {
  const isCount = (value: unknown): value is { readonly n: number } => isPlainRecord(value) && typeof value.n === "number";

  it("形状对的原样给回（同一个对象，不拷贝）；不对的抛 STORAGE_RECONCILE_REQUIRED，只说记录种类", () => {
    const metadata = { n: 1, extra: "ok" };
    expect(decodeMetadata({ metadata }, isCount, "counter")).toBe(metadata);
    for (const bad of [{ n: "1" }, {}, { n: null }]) {
      let caught: PrologueError | undefined;
      try {
        decodeMetadata({ metadata: bad }, isCount, "counter");
      } catch (error) {
        caught = error as PrologueError;
      }
      expect(caught?.code).toBe(RECONCILE);
      expect(caught?.safeMessage).toContain("counter");
    }
  });
});
