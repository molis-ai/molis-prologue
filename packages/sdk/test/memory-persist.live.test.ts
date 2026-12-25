import { createPrivateResults } from "../src/runtime/core/index.js";
import { createMemoryStore } from "./support/owners.js";
import { createRegistryStore } from "../src/runtime/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import fs, { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  
  type PrologueError,
  type Runtime,
  type StoredMemory,
  type ScopeSelection,
  type MemoryAuthority,
  type MemoryAuthorizationRequest,
  type MemoryRecord,
  type MemoryMeta,
  type MemorySessionPurgeSelection,
  type MemoryPurgePreviewItem,
} from "../src/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { DatabaseSync } from "node:sqlite";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { exportMemories } from "../src/experimental.js";

describe("memory-persist", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const OTHER = { appId: "prologue.other", appVersion: "0.1.0" };
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mem-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const grants = (appId: string) => memoryFixture(appId,
    [...["alice", "bob", "x", "alice@example.com", "a_2fb", "a/b", "王小明", "a_b", "team/alice"].map((owner) => ({ scope: "user" as const, owner })), { scope: "app", owner: "x" }],
    ["write", "read"]);
  const ready = (app = APP): Promise<Runtime> =>
    openForInspection({ app, config: grants(app.appId).config, memoryAuthority: grants(app.appId).memoryAuthority, host: createNodeHost({ storageRoot: root }), preset: "local-agent" });

  /**
   * **直接看盘上那几行。**
   *
   * 这一册的几条判据（真删删没删掉、两个人挤没挤进同一格）在内存那一
   * 侧都看不出来：`get` 把墓碑读成「没有」，`list` 又按归属者过滤过一
   * 遍。要证的是存储那一侧的事，就得看存储那一侧。
   */
  async function rowsOn(
    runtime: Runtime,
    host: ReturnType<typeof createNodeHost>,
    scope: string,
    owner: string,
  ): Promise<readonly StoredMemory[]> {
    const rows = createRegistryStore<StoredMemory>({
      store: new ScopedStorage(host.storage, runtime.identity),
      kind: "memories",
    });
    const encoded = [...owner]
      .map((ch) =>
        ch === "_"
          ? "__"
          : /[A-Za-z0-9.-]/.test(ch)
            ? ch
            : [...new TextEncoder().encode(ch)]
                .map((byte) => `_${byte.toString(16).padStart(2, "0")}`)
                .join(""),
      )
      .join("");
    return (await rows.list({ kind: "owner", id: `${scope}-${encoded}` })).map((one) => one.value);
  }

  const MINE = { scope: "user" as const, owner: "alice" };

  const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
    go().then(
      () => {
        throw new Error("expected a failure");
      },
      (error: unknown) => error as PrologueError,
    );

  describe("记忆跨进程还在", () => {
    it("**重启之后昨天记下的还在,出处也还在**", async () => {
      const first = await ready();
      await first.memory.write({ ...MINE, text: "她用 pnpm，不用 npm", origin: "chat 2026-09-01" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [MINE] });
        const back = (await second.memory.list(MINE));
        expect(back.map((one) => one.text)).toEqual(["她用 pnpm，不用 npm"]);
        // 出处一起回来了——**注入的东西必须说得出从哪来**。
        expect(back[0]?.origin).toBe("chat 2026-09-01");
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**改过的那一份回来的是改过的**", async () => {
      const first = await ready();
      const one = await first.memory.write({ ...MINE, text: "旧", origin: "chat" });
      await first.memory.update(one.ref, { text: "新" }, { expectedVersion: 1, operationId: "update-91" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [MINE] });
        expect((await second.memory.list(MINE)).map((each) => each.text)).toEqual(["新"]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**删掉的那条不会重启一次又回来**", async () => {
      /*
       * 只改内存的话，墓碑在重启后就没了——而用户会看到自己删掉的东西
       * 被再次注入。这是这一块最不能有的行为。
       */
      const first = await ready();
      const one = await first.memory.write({ ...MINE, text: "别再提这件事", origin: "chat" });
      await first.memory.remove(one.ref, { expectedVersion: 1, operationId: "remove-110" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [MINE] });
        expect((await second.memory.list(MINE))).toEqual([]);
        // 召回也不命中。
        expect((await second.memory.recall({ receiptId: "memory-persist-recall-1", scopes: [MINE], keywords: ["这件事"] })).hits).toEqual([]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**作用域之间互不串**", async () => {
      const first = await ready();
      await first.memory.write({ ...MINE, text: "alice 的", origin: "chat" });
      await first.memory.write({ scope: "user", owner: "bob", text: "bob 的", origin: "chat" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [MINE] });
        // 每次 list 从点名范围读盘并重新授权，不依赖之前的 hydrate。
        expect((await second.memory.list(MINE)).map((one) => one.text)).toEqual(["alice 的"]);
        expect((await second.memory.list({ scope: "user", owner: "bob" })).map((entry) => entry.text)).toEqual(["bob 的"]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**同名不同范围也互不串**", async () => {
      /*
       * 只读 `user:x` 那一格，`app:x` 那条**根本不该进内存**。
       *
       * 两格都读回来再比的话，分开它们的其实是内存里那次过滤，而不是
       * 存储的隔离——那样一份混在同一格里的落盘也能通过。
       */
      const first = await ready();
      await first.memory.write({ scope: "user", owner: "x", text: "user 的", origin: "chat" });
      await first.memory.write({ scope: "app", owner: "x", text: "app 的", origin: "chat" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [{ scope: "user", owner: "x" }] });
        expect((await second.memory.list({ scope: "user", owner: "x" })).map((one) => one.text)).toEqual([
          "user 的",
        ]);
        // 点名另一个范围时独立读盘，不混入 user 范围。
        expect((await second.memory.list({ scope: "app", owner: "x" })).map((entry) => entry.text)).toEqual(["app 的"]);
        await second.memory.listScopes({ scopes: [{ scope: "app", owner: "x" }] });
        expect((await second.memory.list({ scope: "app", owner: "x" })).map((one) => one.text)).toEqual([
          "app 的",
        ]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**真删之后盘上那份也没了**", async () => {
      /*
       * 墓碑立即撤销可读性并清空正文；**物理清除仍按密钥作废**，而
       * 那一步在存储那一侧——所以这一条直接去看盘上还剩几行。
       */
      const host = createNodeHost({ storageRoot: root });
      const runtime = await openForInspection({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
      try {
        const one = await runtime.memory.write({ ...MINE, text: "彻底忘掉", origin: "chat" });
        await runtime.memory.remove(one.ref, { expectedVersion: 1, operationId: "remove-180" });
        // 墓碑之后只有清空后的领域行；物理清除继续作废其加密体。
        expect(await rowsOn(runtime, host, "user", "alice")).toHaveLength(1);
        await runtime.memory.purge(one.ref, { expectedVersion: 2, operationId: "purge-183" });
        // **真删之后一行不剩。**
        expect(await rowsOn(runtime, host, "user", "alice")).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**改一次不该在盘上多留一行**", async () => {
      /*
       * 存储那一层的「版本」是形状指纹：一个 id 的每个版本是一条独立
       * 记录。拿记忆的改动次数当它的话，改一次就多一条，而真删只删得掉
       * 最后那一条——前面几版的正文全留在盘上，人以为自己删干净了。
       */
      const host = createNodeHost({ storageRoot: root });
      const runtime = await openForInspection({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
      try {
        const one = await runtime.memory.write({ ...MINE, text: "第一版", origin: "chat" });
        await runtime.memory.update(one.ref, { text: "第二版" }, { expectedVersion: 1, operationId: "update-201" });
        await runtime.memory.update(one.ref, { text: "第三版" }, { expectedVersion: 2, operationId: "update-202" });
        const rows = await rowsOn(runtime, host, "user", "alice");
        expect(rows).toHaveLength(1);
        expect(rows[0]?.text).toBe("第三版");
        // 真删一次就干净。
        await runtime.memory.purge(one.ref, { expectedVersion: 3, operationId: "purge-207" });
        expect(await rowsOn(runtime, host, "user", "alice")).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**换一个握手主人看不见前一个的记忆**", async () => {
      const mine = await ready();
      await mine.memory.write({ ...MINE, text: "私事", origin: "chat" });
      await mine.shutdown();

      const theirs = await ready(OTHER);
      try {
        await theirs.memory.listScopes({ scopes: [MINE] });
        // 越权看起来像**没有**。
        expect((await theirs.memory.list(MINE))).toEqual([]);
      } finally {
        await theirs.shutdown();
      }
    }, 30_000);
  });

  describe("归属者的名字什么样都存得下", () => {
    it.each([
      ["邮箱", "alice@example.com"],
      ["中文", "王小明"],
      ["带下划线", "a_b"],
      ["斜杠", "team/alice"],
    ])("**%s 存得下而且读得回**", async (_name, owner) => {
      const first = await ready();
      await first.memory.write({ scope: "user", owner, text: "记住了", origin: "chat" });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [{ scope: "user", owner }] });
        expect((await second.memory.list({ scope: "user", owner })).map((one) => one.text)).toEqual([
          "记住了",
        ]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("**编码一一对应,两个人挤不进同一格**", async () => {
      /*
       * `_` 自己不转义的话，一个名字里带着 `_2f` 的人和一个名字里带着
       * `/` 的人会编成同一段——于是前者看得见后者的记忆。这一对是
       * 专门挑出来撞的。
       */
      const host = createNodeHost({ storageRoot: root });
      const runtime = await openForInspection({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
      try {
        await runtime.memory.write({
          scope: "user",
          owner: "a_2fb",
          text: "带下划线那位",
          origin: "chat",
        });
        await runtime.memory.write({
          scope: "user",
          owner: "a/b",
          text: "带斜杠那位",
          origin: "chat",
        });
        // **看的是盘上那一格里有几行**：内存那一侧还会按归属者再过滤
        // 一遍，撞在一起也看不出来。
        const one = await rowsOn(runtime, host, "user", "a_2fb");
        const two = await rowsOn(runtime, host, "user", "a/b");
        expect(one.map((each) => each.text)).toEqual(["带下划线那位"]);
        expect(two.map((each) => each.text)).toEqual(["带斜杠那位"]);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);
  });

  describe("按范围删除：先预览，再确认", () => {
    async function three(runtime: Runtime): Promise<void> {
      for (const text of ["一", "二", "三"]) {
        await runtime.memory.write({ ...MINE, text, origin: `chat-${text}` });
      }
    }

    it("**预览说得出有几条、从哪来,但不给正文**", async () => {
      // 预览是给人扫一眼「我要删的是哪一批」。
      const runtime = await ready();
      try {
        await three(runtime);
        const preview = (await runtime.memory.previewScope(MINE));
        expect(preview.count).toBe(3);
        expect(preview.entries.map((one) => one.origin)).toEqual(["chat-一", "chat-二", "chat-三"]);
        expect(JSON.stringify(preview)).not.toContain('"一"');
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("never widens an accepted removal to new entries, even after restart", async () => {
      const request = { ...MINE, operationId: "direct" };
      const first = await ready();
      await three(first);
      const before = (await first.memory.list(MINE)).map(item => item.ref);
      const removed = await first.memory.removeScope(request);
      expect(removed).toEqual(before);
      await first.shutdown();
      const second = await ready();
      try {
        const later = await second.memory.write({ ...MINE, text: "later", origin: "after" });
        expect(await second.memory.removeScope(request)).toEqual(removed);
        expect(await second.memory.list(MINE)).toEqual([later]);
        expect(await second.memory.removeScope({ ...request, operationId: "new decision" })).toEqual([later.ref]);
      } finally { await second.shutdown(); }
    });

    it("binds even an empty removal and preserves explicitly confirmed decisions", async () => {
      const runtime = await ready();
      try {
        const request = { ...MINE, operationId: "empty" };
        expect(await runtime.memory.removeScope(request)).toEqual([]);
        await three(runtime);
        expect(await runtime.memory.removeScope(request)).toEqual([]);
        const preview = await runtime.memory.previewScope(MINE);
        expect(preview.count).toBe(3);
        const confirmed = { ...MINE, fingerprint: preview.fingerprint, operationId: "confirmed" };
        const result = await runtime.memory.removeScope(confirmed);
        expect(await runtime.memory.removeScope(confirmed)).toEqual(result);
        await expect(runtime.memory.removeScope({ ...confirmed, fingerprint: "different" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_CHANGED" });
      } finally { await runtime.shutdown(); }
    });

    it.each(["interrupt", "cancel", "revoke"])("continues only the original scope after %s on row two", async mode => {
      const host = createNodeHost({ storageRoot: root });
      const identity = grants(APP.appId);
      const controller = new AbortController();
      const revoked = new AbortController();
      const runtime = await openForInspection({ app: APP, host, config: identity.config, preset: "local-agent", memoryAuthority: {
        ...identity.memoryAuthority,
        authorize: async input => {
          const decision = await identity.memoryAuthority.authorize(input);
          return input.operation === "delete" ? { ...decision, revoked: revoked.signal } : decision;
        },
      } });
      await three(runtime);
      const targets = (await runtime.memory.list(MINE)).map(entry => entry.ref);
      const commit = host.storage.commit.bind(host.storage);
      let writes = 0;
      host.storage.commit = async input => {
        if (!input.kind.endsWith("~memories")) return commit(input);
        if (++writes === 2 && mode === "interrupt") throw new Error("stopped at second write");
        const row = await commit(input);
        if (writes === 1 && mode === "cancel") controller.abort();
        if (writes === 1 && mode === "revoke") revoked.abort();
        return row;
      };
      const request = { ...MINE, operationId: "resume" };
      await expect(runtime.memory.removeScope({ ...request, signal: controller.signal })).rejects.toThrow();
      expect((await runtime.memory.list(MINE))).toHaveLength(2);
      await runtime.shutdown();
      const next = await ready();
      try {
        const later = await next.memory.write({ ...MINE, text: "new", origin: "later" });
        expect(await next.memory.removeScope(request)).toEqual(targets);
        expect(await next.memory.list(MINE)).toEqual([later]);
      } finally { await next.shutdown(); }
    });

    it("reuses the same removal decision from an independently rebuilt persistent store", async () => {
      const host = createNodeHost({ storageRoot: root });
      const rt = await openForInspection({ app: APP, host });
      try {
        let n = 0;
        const build = (durable: boolean) => {
          const scoped = new ScopedStorage(host.storage, rt.identity);
          const rows = createRegistryStore<StoredMemory>({ store: scoped, kind: "standalone" });
          return createMemoryStore({ newId: () => "entry-" + (++n), binding: grants(APP.appId).binding, store: { ...rows,
            ...(durable && { scopeDecisions: createPrivateResults<ScopeSelection>(scoped, "standalone-decisions") }),
          } });
        };
        const request = { ...MINE, operationId: "empty" };
        expect(await build(true).removeScope(request)).toEqual([]);
        const more = await build(true).write({ ...MINE, text: "extra", origin: "test" });
        const next = build(true);
        expect(await next.removeScope(request)).toEqual([]);
        expect(await next.list(MINE)).toEqual([more]);
        const legacy = build(false);
        await expect(legacy.removeScope(request)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
        const preview = await legacy.previewScope(MINE);
        expect(await legacy.removeScope({ ...request, fingerprint: preview.fingerprint })).toEqual([more.ref]);
      } finally { await rt.shutdown(); }
    });

    it.each([1, 7])("continues a partial removal after physical purge at domain version %i", async domainVersion => {
      const host = createNodeHost({ storageRoot: root });
      const cfg = grants(APP.appId);
      const rt = await openForInspection({ app: APP, host, config: cfg.config, memoryAuthority: cfg.memoryAuthority });
      await three(rt);
      if (domainVersion !== 1) {
        const rows = createRegistryStore<StoredMemory>({ store: new ScopedStorage(host.storage, rt.identity), kind: "memories" });
        const scope = { kind: "owner", id: "user-alice" } as const;
        const [first] = await rows.list(scope);
        await rows.put({ scope, id: first!.id, expectedAt: first!.at, shape: first!.shape, value: { ...first!.value, version: domainVersion } });
      }
      const targets = (await rt.memory.list(MINE)).map(item => item.ref);
      const request = { ...MINE, operationId: "partial" };
      const original = host.storage.commit.bind(host.storage);
      let dispatched = 0;
      host.storage.commit = async input => {
        if (input.kind.endsWith("~memories") && ++dispatched === 2) throw new Error("pause");
        return original(input);
      };
      await expect(rt.memory.removeScope(request)).rejects.toThrow();
      await rt.memory.purge(targets[0]!, { identity: MINE, expectedVersion: domainVersion + 1, operationId: "cleanup" });
      await rt.shutdown();
      const next = await ready();
      try {
        expect(await next.memory.removeScope(request)).toEqual(targets);
        expect(await next.memory.list(MINE)).toEqual([]);
      } finally { await next.shutdown(); }
    });

    it("**确认之后整批墓碑**", async () => {
      const runtime = await ready();
      try {
        await three(runtime);
        const preview = (await runtime.memory.previewScope(MINE));
        const removed = await runtime.memory.removeScope({ operationId: "remove-scope",
          ...MINE,
          fingerprint: preview.fingerprint,
        });
        expect(removed).toHaveLength(3);
        expect((await runtime.memory.list(MINE))).toEqual([]);
        // 召回也不再命中。
        expect((await runtime.memory.recall({ receiptId: "memory-persist-recall-2", scopes: [MINE], keywords: ["一"] })).hits).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**范围在人看完之后变了就拒绝**", async () => {
      /*
       * 中间又写进来几条的话，那次确认批的不是他看见的那一份——而这
       * 一步删的是一整批，看错一次的代价比一条大得多。
       */
      const runtime = await ready();
      try {
        await three(runtime);
        const preview = (await runtime.memory.previewScope(MINE));
        await runtime.memory.write({ ...MINE, text: "四", origin: "chat-四" });
        const error = await failure(() =>
          runtime.memory.removeScope({ operationId: "remove-scope", ...MINE, fingerprint: preview.fingerprint }),
        );
        expect(error.code).toBe("MEMORY_SCOPE_CHANGED");
        expect(error.message).toContain("nothing was removed");
        // **一条都没删。**
        expect((await runtime.memory.list(MINE))).toHaveLength(4);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**删一条再写一条,条数一样但指纹变了**", async () => {
      // 只数条数不够：数目一样而内容换了人。
      const runtime = await ready();
      try {
        await three(runtime);
        const preview = (await runtime.memory.previewScope(MINE));
        const one = (await runtime.memory.list(MINE))[0];
        await runtime.memory.remove(one!.ref, { expectedVersion: 1, operationId: "remove-353" });
        await runtime.memory.write({ ...MINE, text: "换的", origin: "chat-换" });
        expect((await runtime.memory.previewScope(MINE)).count).toBe(3);
        expect((await runtime.memory.previewScope(MINE)).fingerprint).not.toBe(preview.fingerprint);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**只删这个范围,别的范围一条不动**", async () => {
      const runtime = await ready();
      try {
        await three(runtime);
        await runtime.memory.write({ scope: "user", owner: "bob", text: "bob 的", origin: "chat" });
        const preview = (await runtime.memory.previewScope(MINE));
        await runtime.memory.removeScope({ operationId: "remove-scope", ...MINE, fingerprint: preview.fingerprint });
        expect((await runtime.memory.list({ scope: "user", owner: "bob" }))).toHaveLength(1);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("**整批删掉的重启之后也不回来**", async () => {
      const first = await ready();
      await three(first);
      const preview = (await first.memory.previewScope(MINE));
      await first.memory.removeScope({ operationId: "remove-scope", ...MINE, fingerprint: preview.fingerprint });
      await first.shutdown();

      const second = await ready();
      try {
        await second.memory.listScopes({ scopes: [MINE] });
        expect((await second.memory.list(MINE))).toEqual([]);
      } finally {
        await second.shutdown();
      }
    }, 30_000);
  });
});

describe("memory-indexed-storage", () => {
  const APP = { appId: "indexed.memory", appVersion: "1.0.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const FOREIGN = { scope: "user" as const, owner: "other" };
  const runtimes = new Set<Runtime>();
  afterEach(async () => { vi.restoreAllMocks(); syncBuiltinESMExports(); for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear(); });
  async function setup(observationCache?: { readonly maxEntries: number; readonly maxBytes: number }) {
    const root = mkdtempSync(join(tmpdir(), "prologue-indexed-memory-synthetic-"));
    const fixture = memoryFixture(APP.appId, [OWNER, FOREIGN], ["write", "read", "approve"]);
    const control = { grant: async (_request: MemoryAuthorizationRequest) => true };
    const authority: MemoryAuthority = { ...fixture.memoryAuthority,
      authorize: async request => ({ allowed: await control.grant(request) }),
    };
    const config = { memory: { ...fixture.config.memory, budgets: { maxScanned: 200, maxCandidates: 200, maxItems: 8, maxChars: 10000, timeoutMs: 10000 } } };
    const host = createNodeHost({ storageRoot: root,
      ...(observationCache === undefined ? {} : { observationCache }) });
    const runtime = await openForInspection({ app: APP, host, config, memoryAuthority: authority }); runtimes.add(runtime);
    const memory = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
    /** A fresh Runtime over the same store: the cold path after a restart. */
    const reopen = async () => {
      const again = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }), config, memoryAuthority: authority });
      runtimes.add(again); return again;
    };
    return { root, host, runtime, memory, control, reopen };
  }
  const write = (f: Awaited<ReturnType<typeof setup>>, text: string) => f.runtime.memory.write({ ...OWNER, text, origin: "person" });
  const isRead = (request: MemoryAuthorizationRequest) => request.context.purpose === "task" && request.action === "read";
  function disk(root: string): Record<string, string> {
    const files: Record<string, string> = {};
    const visit = (relative: string) => { for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(path); else files[path] = readFileSync(join(root, path)).toString("base64");
    } };
    visit(""); return files;
  }

  describe("indexed public Memory: existing authorization, rounds, budget and cold owner", () => {
    it("warm lists retain the existing immutable canonical; the App decides again, once, on every list", async () => {
      const f = await setup(); await write(f, "first private"); await write(f, "second private");
      const first = await f.memory.list(OWNER), before = disk(f.root), grants: MemoryAuthorizationRequest[] = [];
      f.control.grant = async request => { if (isRead(request)) grants.push(request); return true; };
      const warm = await f.memory.list(OWNER);
      expect(warm).toEqual(first); expect(warm.every((entry, index) => entry === first[index])).toBe(true);
      expect(grants).toHaveLength(1); expect(grants[0]).toMatchObject({ scopes: [OWNER] }); expect(grants[0]!.refs).toBeUndefined();
      expect(disk(f.root)).toEqual(before);
      let checks = 0;
      f.control.grant = async request => !isRead(request) || ++checks > 1;
      await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(checks).toBe(1); expect(disk(f.root)).toEqual(before);
    });

    it("capacity eviction does not change list order, cleanup or values", async () => {
      const f = await setup({ maxEntries: 2, maxBytes: 65536 });
      for (const text of ["one", "two", "three"]) await write(f, text);
      const first = await f.memory.list(OWNER), bodies: Uint8Array[] = [];
      const observe = f.host.storage.observations!.bind(f.host.storage);
      f.host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        return { ...reader, pagePrefix: async input => {
          const page = await reader.pagePrefix!(input), source = page.observation;
          return { ...page, observation: { ...source, readSecureMany: requests => {
            const result = source.readSecureMany!(requests);
            bodies.push(...result);
            return result;
          } } };
        } };
      };
      const second = await f.memory.list(OWNER);
      expect(second).toEqual(first);
      expect(bodies).toHaveLength(3);
      expect(bodies.every(body => body.every(byte => byte === 0))).toBe(true);
      expect((await f.memory.list(OWNER)).map(entry => entry.ref)).toEqual(first.map(entry => entry.ref));
    });

    it.each([undefined, { maxEntries: 0, maxBytes: 65536 }, { maxEntries: 1, maxBytes: 1 }])(
      "concurrent same-byte cold lists both finish without overwriting a newer business version (%j)", async limits => {
        const f = await setup(limits), entry = await write(f, "original concurrent value");
        for (const version of [1, 2]) {
          if (version === 2) await f.runtime.memory.update(entry.ref, { text: "updated concurrent value" }, { expectedVersion: 1, operationId: "before-second-race" });
          const observe = f.host.storage.observations!.bind(f.host.storage);
          let arrived = 0, release!: () => void;
          const together = new Promise<void>(resolve => { release = resolve; });
          f.host.storage.observations = kind => {
            const reader = observe(kind); if (reader === undefined) return undefined;
            return { ...reader, pagePrefix: async input => {
              const page = await reader.pagePrefix!(input);
              if (kind.endsWith("~memories") && arrived < 2) {
                arrived++; if (arrived === 2) release(); await together;
              }
              return page;
            } };
          };
          try {
            const results = await Promise.all([f.memory.list(OWNER), f.memory.list(OWNER)]);
            expect(arrived).toBe(2); expect(results[0]).toEqual(results[1]);
            expect(results[0]).toMatchObject([{ ref: entry.ref, version, text: version === 1 ? "original concurrent value" : "updated concurrent value" }]);
            if (limits === undefined) expect(results[0]![0]).toBe(results[1]![0]);
            expect(await f.memory.list(OWNER)).toEqual(results[0]);
          } finally { f.host.storage.observations = observe; }
        }
      });

    it("same-version damaged bytes cannot use a retained canonical, even after a successful warm list", async () => {
      const f = await setup(), written = await write(f, "canonical-private");
      const first = (await f.memory.list(OWNER))[0]!;
      expect((await f.memory.list(OWNER))[0]).toBe(first);
      const kind = APP.appId + "~memories", id = `g.owner.user-alice.${written.ref.id}`;
      const db = new DatabaseSync(join(f.root, "records.sqlite"));
      const original = Buffer.from(db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, id)!.envelope as Uint8Array);
      const envelope = JSON.parse(original.toString()); envelope.secure.tag = Buffer.alloc(16, 9).toString("base64");
      const damaged = Buffer.from(JSON.stringify(envelope)); expect(damaged.byteLength).toBe(original.byteLength);
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(damaged, kind, id); db.close();
      await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
      const repair = new DatabaseSync(join(f.root, "records.sqlite"));
      repair.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(original, kind, id); repair.close();
      const observe = f.host.storage.observations!.bind(f.host.storage), delivered: Uint8Array[] = [];
      f.host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        return { ...reader, pagePrefix: async input => {
          const page = await reader.pagePrefix!(input), source = page.observation;
          return { ...page, observation: { ...source, readSecureMany: requests => {
            const result = source.readSecureMany!(requests);
            delivered.push(...result);
            return result;
          } } };
        } };
      };
      const restored = await f.memory.list(OWNER);
      expect(restored).toEqual([first]);
      // Equivalent canonical identity may be retained only after this fresh cold
      // body has actually authenticated/decoded, not as a fallback from the error.
      expect(delivered).toHaveLength(1); expect(delivered[0]!.every(byte => byte === 0)).toBe(true);
    });

    it.each([false, true])("a strict get between cold/warm discovery and delivery keeps the equivalent Held (warm=%s)", async warm => {
      const f = await setup(), written = await write(f, "same canonical during strict get");
      const first = warm ? await f.memory.list(OWNER) : [written];
      const observe = f.host.storage.observations!.bind(f.host.storage); let arrived = false;
      f.host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        return { ...reader, pagePrefix: async input => {
          const page = await reader.pagePrefix!(input);
          if (!arrived && kind.endsWith("~memories")) {
            arrived = true;
            expect(await f.runtime.memory.get(written.ref)).toEqual(first[0]);
          }
          return page;
        } };
      };
      const result = await f.memory.list(OWNER);
      expect(arrived).toBe(true); expect(result).toEqual(first); expect(result[0]).toBe(first[0]);
    });

    it("interleaved eviction cannot invalidate a concurrent read of the same revision", async () => {
      const f = await setup({ maxEntries: 1, maxBytes: 65536 });
      await write(f, "same value across eviction");
      await f.runtime.memory.write({ ...FOREIGN, text: "separate owner", origin: "person" });
      const rows = createRegistryStore<StoredMemory>({ store: new ScopedStorage(f.host.storage, f.runtime.identity), kind: "memories" });
      let armed = false, switched = 0;
      let canonical: MemoryRecord;
      const memory = createMemoryStore({ newId: () => "unused", binding: memoryFixture(APP.appId, [OWNER, FOREIGN], ["read"]).binding,
        store: { ...rows, observations: scope => {
          const reader = rows.observations!(scope);
          return { list: async () => {
            const pages = await reader.list();
            if (armed && scope.kind === "owner" && scope.id === "user-alice") {
              armed = false; switched++;
              expect((await memory.list(FOREIGN))[0]?.text).toBe("separate owner");
              expect((await memory.list(OWNER))[0]).toBe(canonical);
            }
            return pages;
          } };
        } } });
      canonical = (await memory.list(OWNER))[0]!;
      armed = true;
      const result = await memory.list(OWNER);
      expect(switched).toBe(1); expect(result).toEqual([canonical]); expect(result[0]).toBe(canonical);
      expect((await memory.list(OWNER))[0]).toBe(canonical);
    });

    it("a concurrent deletion after fresh discovery cannot restore an old warm Held", async () => {
      const f = await setup(), written = await write(f, "never resurrect"); await f.memory.list(OWNER);
      const observations = f.host.storage.observations!.bind(f.host.storage); let once = false;
      f.host.storage.observations = kind => {
        const reader = observations(kind); if (reader === undefined) return undefined;
        return { ...reader, pagePrefix: async input => {
          const page = await reader.pagePrefix!(input);
          if (!once && kind.endsWith("~memories")) {
            once = true;
            await f.runtime.memory.remove(written.ref, { expectedVersion: 1, operationId: "delete-after-discovery" });
          }
          return page;
        } };
      };
      await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await f.memory.list(OWNER)).toEqual([]);
      expect(await f.runtime.memory.get(written.ref)).toBeUndefined();
    });

    it("a warmed entry that expires during the App decision is dropped by the SDK lifecycle rule", async () => {
      const f = await setup(); let now = 1_000_000;
      const clock = await f.host.readClock(); f.host.readClock = async () => ({ ...clock, wallTimeMs: now });
      const written = await f.runtime.memory.write({ ...OWNER, text: "expires while warm", origin: "person", meta: { expiresAtMs: 1_001_000 } });
      expect((await f.memory.list(OWNER)).map(entry => entry.ref)).toEqual([written.ref]);
      let checks = 0;
      f.control.grant = async request => { if (isRead(request) && ++checks === 1) { await Promise.resolve(); now = 1_001_001; } return true; };
      expect(await f.memory.list(OWNER)).toEqual([]);
      expect(checks).toBe(1);
    });

    it("prefix and old-reader fallback return every exact owner's complete entry after one App decision", async () => {
      const f = await setup();
      try {
        const entries: MemoryRecord[] = [];
        for (const text of ["first complete entry", "second complete entry", "third complete entry"])
          entries.push(await f.runtime.memory.write({ ...OWNER, text, origin: "person", tags: ["original"], meta: {
            classification: { scenes: ["coding"], lifecycle: "long-term" }, evidence: [{ kind: "original", text, atMs: 10 }],
          } }));
        for (const owner of ["alice.branch", "alice0", "Alice", "alice-_branch"])
          await f.runtime.memory.write({ ...OWNER, owner, text: `private ${owner}`, origin: "person" });
        const expected = entries.toSorted((a, b) => a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0);
        const observe = f.host.storage.observations!.bind(f.host.storage);
        const read = async (prefix: boolean) => {
          const grants: MemoryAuthorizationRequest["scopes"][] = [], prefixes: string[] = [];
          let fullPages = 0;
          f.host.storage.observations = kind => {
            const reader = observe(kind); if (reader === undefined) return undefined;
            const { pagePrefix, ...legacy } = reader;
            expect(pagePrefix).toBeTypeOf("function");
            return { ...legacy, page: async input => { fullPages++; return reader.page(input); },
              ...(prefix ? { pagePrefix: async (input: Parameters<NonNullable<typeof pagePrefix>>[0]) => {
                prefixes.push(input.prefix); return pagePrefix!.call(reader, input);
              } } : {}),
            };
          };
          f.control.grant = async request => { if (isRead(request)) grants.push(request.scopes); return true; };
          const result = await f.memory.list(OWNER);
          expect(result).toEqual(expected);
          expect(grants).toEqual([[OWNER]]);
          expect(prefixes).toEqual(prefix ? ["g.owner.user-alice."] : []);
          expect(fullPages).toBe(prefix ? 0 : 1);
          // A legitimate long owner could never produce a <=128-character storage address.
          // Its ordinary empty list must retain the previous full-page path, not gain a new prefix rejection.
          const before = fullPages, prefixCount = prefixes.length;
          expect(await f.memory.list({ ...OWNER, owner: "long".repeat(40) })).toEqual([]);
          expect(fullPages).toBe(before + 1); expect(prefixes).toHaveLength(prefixCount);
          const preview = await f.runtime.memory.previewScope(OWNER);
          expect(preview).toMatchObject({ ...OWNER, count: expected.length,
            entries: expected.map(entry => ({ ref: entry.ref, version: entry.version, origin: entry.origin })) });
          return { result, preview };
        };
        expect(await read(true)).toEqual(await read(false));
      } finally { await f.runtime.shutdown(); runtimes.delete(f.runtime); await f.host.closeStorage(); }
    });

    it("a change made while the App decides is what the single read returns", async () => {
      const f = await setup(), a = await write(f, "before"); let readCalls = 0;
      f.control.grant = async request => {
        if (isRead(request) && ++readCalls === 1) await f.runtime.memory.update(a.ref, { text: "after" }, { expectedVersion: 1, operationId: "edit-on-grant" });
        return true;
      };
      expect((await f.memory.list(OWNER)).map(entry => [entry.text, entry.version])).toEqual([["after", 2]]);
      expect(readCalls).toBe(1);
    });

    it("an App refusal refuses the whole list once and never falls back to per-entry reads", async () => {
      const f = await setup(); await write(f, "allowed"); await write(f, "other");
      let readCalls = 0;
      f.control.grant = async request => { if (!isRead(request)) return true; readCalls++; return false; };
      await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(readCalls).toBe(1);
    });

    it("foreign ciphertext is never authenticated; equal bytes reuse only this query's canonical", async () => {
      const f = await setup(), a = await write(f, "allowed"), foreign = await f.runtime.memory.write({ ...FOREIGN, text: "foreign", origin: "person" });
      const db = new DatabaseSync(join(f.root, "records.sqlite"));
      const row = db.prepare("SELECT id,envelope FROM records WHERE kind=? AND id LIKE ?").get(APP.appId + "~memories", `%${foreign.ref.id}`)!;
      const envelope = JSON.parse(Buffer.from(row.envelope as Uint8Array).toString());
      envelope.secure.body = "A".repeat(envelope.secure.body.length - 4) + envelope.secure.body.slice(-4);
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(envelope)), APP.appId + "~memories", row.id as string); db.close();
      expect((await f.memory.list(OWNER)).map(entry => entry.ref.id)).toEqual([a.ref.id]);
      await expect(f.memory.list(FOREIGN)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    });

    it("maxScanned 1/200 keeps discovery fixed, costs refresh, and never reads candidate 201", async () => {
      const f = await setup();
      for (let i = 0; i < 201; i++) await write(f, `alpha-${i}`);
      const observations = f.host.storage.observations!.bind(f.host.storage), captureIds: string[][] = [], pages: number[] = [];
      f.host.storage.observations = kind => {
        const reader = observations(kind); if (reader === undefined) return undefined;
        const wrap = (source: Awaited<ReturnType<typeof reader.capture>>): typeof source => ({ ...source,
          refresh: async ids => { captureIds.push([...ids]); return wrap(await source.refresh(ids)); } });
        return { ...reader, capture: async ids => { captureIds.push([...ids]); return wrap(await reader.capture(ids)); },
          page: async query => { pages.push(query.limit); const result = await reader.page(query); return { ...result, observation: wrap(result.observation) }; } };
      };
      const one = await f.memory.recall({ receiptId: "one", scopes: [OWNER], text: "alpha", limits: { maxScanned: 1 } });
      // Read once: no second canonical refresh of the selected entries.
      expect(one).toMatchObject({ outcome: "ready", cost: { recordsScanned: 1, metadataReads: 1, bodyReads: 1, complete: true } });
      expect(pages).toEqual([1]); expect(captureIds).toEqual([]);
      pages.length = 0; captureIds.length = 0;
      const full = await f.memory.recall({ receiptId: "two-hundred", scopes: [OWNER], text: "alpha" });
      expect(full).toMatchObject({ outcome: "ready", cost: { recordsScanned: 200, metadataReads: 200, bodyReads: 200, complete: true } });
      expect(full.hits).toHaveLength(8); expect(pages).toEqual([200]); expect(captureIds).toEqual([]);
      pages.length = 0; captureIds.length = 0;
      f.control.grant = async request => !isRead(request);
      await expect(f.memory.recall({ receiptId: "denied-one", scopes: [OWNER], text: "alpha", limits: { maxScanned: 1 } }))
        .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(pages).toEqual([]); expect(captureIds).toEqual([]);
    }, 30_000);

    it("after a restart a repeated purge with the same operation confirms, and a missing target is not found", async () => {
      const f = await setup(), a = await write(f, "erase");
      await f.runtime.shutdown();
      const runtime = await f.reopen(), target = { expectedVersion: 1, operationId: "erase-original", identity: OWNER };
      await runtime.memory.purge(a.ref, target);
      await expect(runtime.memory.purge(a.ref, target)).resolves.toBeUndefined();
      await expect(runtime.memory.purge({ ...a.ref, id: "missing" }, { ...target, operationId: "erase-missing" })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
      expect(await runtime.memory.get(a.ref)).toBeUndefined();
    });

    it("a deletion whose commit answer is lost reports reconcile, and the same decision after a restart completes it", async () => {
      const f = await setup(), a = await write(f, "erase");
      const real = DatabaseSync.prototype.exec;
      vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) { real.call(this, sql); if (sql === "COMMIT") throw new Error("lost"); });
      await expect(f.runtime.memory.purge(a.ref, { expectedVersion: 1, operationId: "unknown-delete", identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      vi.restoreAllMocks();
      await f.runtime.shutdown();
      const runtime = await f.reopen();
      await expect(runtime.memory.purge(a.ref, { expectedVersion: 1, operationId: "unknown-delete", identity: OWNER })).resolves.toBeUndefined();
      expect(await runtime.memory.get(a.ref)).toBeUndefined();
      expect(readFileSync(join(f.root, "records.sqlite")).length).toBeGreaterThan(0);
    });
  });
});

describe("memory-purge-preview", () => {
  const APP = { appId: "prologue.purge-preview", appVersion: "0.1.0" };
  const OWNER = { scope: "project" as const, owner: "project-one" }, OTHER = { scope: "project" as const, owner: "project-two" };
  const PERSONAL = { scope: "user" as const, owner: "person" };
  const DOTTED = { scope: "project" as const, owner: "review.project" };
  const context = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(options: { root?: string; authority?: Partial<MemoryAuthority> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-purge-preview-"));
    if (!roots.includes(root)) roots.push(root);
    const host = createNodeHost({ storageRoot: root });
    const fixture = memoryFixture(APP.appId, [OWNER, OTHER, PERSONAL, DOTTED], ["write", "approve", "read"]);
    const memory = { ...fixture.config.memory, limits: { maxPageItems: 3, maxScanRecords: 3 },
      taxonomy: { ...fixture.config.memory.taxonomy, lifecycles: { values: [...fixture.config.memory.taxonomy.lifecycles.values,
        { id: "conversation", label: "Conversation", retention: "session" as const }], default: "long-term" } } };
    const runtime = await openForInspection({ app: APP, host, config: { memory }, memoryAuthority: {
      ...fixture.memoryAuthority, ...options.authority,
    }, memorySources: { resolve: async request => request.refs.map(ref => ({ ...ref, text: "Private original source",
      speaker: { kind: "person" as const, id: "person" }, derivation: "original" as const, occurredAtMs: 1 })), check: async () => true } });
    runtimes.push(runtime);
    return { root, host, runtime, view: runtime.bindMemory(context) };
  }
  const input = (text: string, meta?: MemoryMeta) => ({ ...OWNER, text, origin: "person", ...(meta === undefined ? {} : { meta }) });
  function barrier() {
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    return { enter, release, entered, held };
  }

  describe("online body-free purge preview on real Node storage", () => {
    it("finds raw Session originals after purge without granting ordinary reads or offline maintenance", async () => {
      const f = await ready();
      const session = await f.runtime.sessions.create(), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const meta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
      const original = await bound.memory.write(input("Private formal body", meta));
      const candidate = await bound.candidates.propose({ ...input("Private candidate body", meta), sources: [{ eventId: "event", version: "3" }] }, { expectedVersion: 0, operationId: "propose" });
      const other = await f.runtime.memory.write({ ...OTHER, text: "Keep other owner", origin: "person" });
      await session.purge(await session.previewPurge());
      expect((await f.runtime.memory.page(OWNER)).items).toEqual([]);
      expect(await f.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      const commit = f.host.storage.commit.bind(f.host.storage); let writes = 0;
      f.host.storage.commit = async value => { writes++; return commit(value); };
      // One registry: approved records and candidates come back in one body-free listing.
      const page = await f.view.previewPurge({ ...OWNER });
      expect(page).toMatchObject({ outcome: "completed", exhausted: true, issues: [] });
      expect([...page.items].sort((a, b) => a.state.localeCompare(b.state))).toEqual([
        { ref: original.ref, expectedVersion: 1, identity: OWNER, state: "active", sessionRef: session.ref },
        { ref: candidate.ref, expectedVersion: 1, identity: OWNER, state: "candidate", sessionRef: session.ref, sources: [{ eventId: "event", version: "3" }] }]);
      expect(JSON.stringify(page)).not.toMatch(/Private|origin|meta|text|speaker/);
      expect(writes).toBe(0);
      await expect(f.view.memory.get(original.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(f.view.memory.purge(original.ref, { identity: OWNER, expectedVersion: 2, operationId: "wrong" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await f.view.memory.purge(original.ref, { identity: OWNER, expectedVersion: 1, operationId: "fixed-original" });
      await f.view.memory.purge(candidate.ref, { identity: OWNER, expectedVersion: 1, operationId: "fixed-candidate" });
      await f.runtime.shutdown(); const reopened = await ready({ root: f.root });
      expect(await reopened.view.previewPurge({ ...OWNER })).toEqual({ outcome: "completed", exhausted: true, items: [], issues: [] });
      await reopened.runtime.memory.listScopes({ scopes: [OTHER] });
      expect((await reopened.runtime.memory.get(other.ref))?.text).toBe("Keep other owner");
    });

    it("a preview needs the App's deletion decision, independent of reads; a refusal performs no storage reads", async () => {
      let read = true, remove = true;
      const f = await ready({ authority: {
        authorize: async request => ({ allowed: request.action === "read" ? read : request.action === "write" ? remove : true }),
      } });
      const entry = await f.runtime.memory.write(input("Not disclosed")); read = false;
      expect((await f.view.previewPurge({ ...OWNER })).items[0]?.ref).toEqual(entry.ref);
      await expect(f.runtime.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      read = true; remove = false; let scans = 0, bodies = 0;
      const list = f.host.storage.list.bind(f.host.storage), secure = f.host.storage.readSecure.bind(f.host.storage);
      f.host.storage.list = async request => { scans++; return list(request); };
      f.host.storage.readSecure = async request => { bodies++; return secure(request); };
      await expect(f.view.previewPurge({ ...OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect([scans, bodies]).toEqual([0, 0]);
      await expect(f.runtime.bindMemory({ ...context, purpose: "task" }).previewPurge({ ...OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("preserves exact states, records missing candidate sources as unknown, and bounds continuation", async () => {
      const f = await ready();
      const active = await f.runtime.memory.write(input("active"));
      const disabled = await f.runtime.memory.write(input("disabled"));
      await f.runtime.memory.disable(disabled.ref, "person", { expectedVersion: 1, operationId: "disable" });
      const removed = await f.runtime.memory.write(input("removed"));
      await f.runtime.memory.remove(removed.ref, { expectedVersion: 1, operationId: "remove" });
      const pending = await f.runtime.memoryCandidates.propose(input("suggestion"), { expectedVersion: 0, operationId: "suggest" });
      let cursor: string | undefined; const states: string[] = [], ids: string[] = [];
      do {
        const page = await f.view.previewPurge({ ...OWNER, limit: 1, ...(cursor ? { cursor } : {}) });
        expect(page.items).toHaveLength(1); expect(page.outcome).toBe("completed");
        states.push(page.items[0]!.state); ids.push(page.items[0]!.ref.id); cursor = page.cursor;
        if (cursor) {
          const old = JSON.parse(cursor);
          expect(JSON.parse(old.query).version).toBe(2);
          old.query = JSON.stringify({ ...JSON.parse(old.query), version: 1 });
          await expect(f.view.previewPurge({ ...OWNER, cursor: JSON.stringify(old) })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
          for (const request of [{ ...OTHER }])
            await expect(f.view.previewPurge({ ...request, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
          await expect(f.runtime.bindMemory({ ...context, consumer: "other" }).previewPurge({ ...OWNER, cursor })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
        } else expect(page.exhausted).toBe(true);
      } while (cursor);
      expect(states.sort()).toEqual(["active", "candidate", "disabled", "tombstoned"]);
      expect(new Set(ids).size).toBe(4); expect(ids).toContain(active.ref.id); expect(ids).toContain(pending.ref.id);
      await expect(f.view.previewPurge({ ...OWNER, limit: 4 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("does not disguise unsupported or damaged stored rows as an exhausted complete owner", async () => {
      const f = await ready();
      const good = await f.runtime.memory.write(input("Good original"));
      // These decoder fixtures use the public Store; ordinary Memory writes cannot create an unknown shape or corrupt row.
      for (const [id, shape, value] of [["future", 999, {}], ["broken", 2, { text: "Private damaged body" }]] as const)
        await hostRows(f.runtime).commit({ kind: "memories", id: `p.owner.project-project-one.${id}`, expectedVersion: 0,
          metadata: { scope: "owner.project-project-one", rowId: id, version: 1, state: "active", shape }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
      let cursor: string | undefined; const codes: string[] = [], refs: string[] = [];
      do {
        const page = await f.view.previewPurge({ ...OWNER, limit: 1, ...(cursor ? { cursor } : {}) });
        expect(JSON.stringify(page)).not.toContain("Private damaged body");
        if (page.issues.length) expect(page.outcome).toBe("partial");
        codes.push(...page.issues.map(issue => issue.code)); refs.push(...page.items.map(item => item.ref.id)); cursor = page.cursor;
      } while (cursor);
      expect(codes.sort()).toEqual(["MEMORY_NOT_ACCEPTED", "REGISTRY_SHAPE_AHEAD"]);
      expect(refs).toEqual([good.ref.id]);
      const session = await f.runtime.sessions.create();
      const filtered = await f.view.previewPurge({ ...OWNER, sessionRef: session.ref });
      expect(filtered).toMatchObject({ outcome: "partial", exhausted: true, items: [] });
      expect(filtered.issues.map(issue => issue.code).sort()).toEqual(codes.sort());
    });

    it("finds a strict legacy missing-Session identity without adopting it or disclosing its body", async () => {
      const f = await ready(), ref = { kind: "session" as const, id: "missing-original-session", revision: 1 };
      const id = "p.owner.project-project-one.legacy";
      const value = { id: "legacy", ...OWNER, text: "Private legacy body", origin: "person", tags: [], version: 4, status: "active", tombstoned: false,
        meta: { kind: "convention", sessionRef: ref }, createdAtMs: 1, updatedAtMs: 2 };
      await hostRows(f.runtime).commit({ kind: "memories", id, expectedVersion: 0,
        metadata: { scope: "owner.project-project-one", rowId: "legacy", version: 1, state: "active", shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify(value)) });
      const before = await hostRows(f.runtime).get({ kind: "memories", id });
      const page = await f.view.previewPurge({ ...OWNER });
      expect(page.items).toEqual([{ ref: { kind: "memory", id: "legacy", revision: 1 }, expectedVersion: 4,
        identity: OWNER, state: "active", sessionRef: ref }]);
      expect(await hostRows(f.runtime).get({ kind: "memories", id })).toEqual(before);
      expect(JSON.stringify(page)).not.toMatch(/Private|"text":|"origin":/);
    });

    it.each(["missing", "mismatched", "invalid-scope-key", "ambiguous-scope-key"] as const)("rejects a %s scope header before it can hide a canonical original", async damage => {
      const f = await ready(), session = await f.runtime.sessions.create();
      const identity = damage === "ambiguous-scope-key" ? DOTTED : OWNER;
      const entry = await f.runtime.memory.write({ ...input("Retained canonical body"), ...identity });
      const key = { kind: "memories", id: `${("owner.project-"+identity.owner).length.toString(36)}.owner.project-${identity.owner}.${entry.ref.id}` };
      const record = (await hostRows(f.runtime).get(key))!, body = await hostRows(f.runtime).readSecure(key);
      const { scope: _scope, ...rest } = record.metadata;
      const metadata = damage === "missing" ? rest : damage === "mismatched" ? { ...rest, scope: "owner.project-project-two" }
        : damage === "invalid-scope-key" ? { ...rest, scope: "owner", rowId: `project-project-one.${entry.ref.id}` }
        : { ...rest, scope: "owner.project-review", rowId: `project.${entry.ref.id}` };
      await hostRows(f.runtime).commit({ ...key, expectedVersion: record.version, metadata, secureBody: body });
      const read = f.host.storage.readSecure.bind(f.host.storage), commit = f.host.storage.commit.bind(f.host.storage);
      let reads = 0, writes = 0;
      f.host.storage.readSecure = async request => { reads++; return read(request); };
      f.host.storage.commit = async request => { writes++; return commit(request); };
      for (const sessionRef of [undefined, session.ref]) {
        await expect(f.view.previewPurge({ ...identity, ...(sessionRef === undefined ? {} : { sessionRef }) }))
          .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      }
      expect([reads, writes]).toEqual([0, 0]);
      expect(new TextDecoder().decode(await hostRows(f.runtime).readSecure(key))).toContain("Retained canonical body");
    });

    it("cancels a continuation at its original cursor before scanning and freezes input while scope authorization waits", async () => {
      const gate = barrier(); let hold = false;
      const f = await ready({ authority: { authorize: async () => { if (hold) { hold = false; gate.enter(); await gate.held; } return { allowed: true }; } } });
      await f.runtime.memory.write(input("one")); await f.runtime.memory.write(input("two"));
      const first = await f.view.previewPurge({ ...OWNER, limit: 1 }); expect(first.cursor).toBeDefined();
      const abort = new AbortController(); abort.abort();
      expect(await f.view.previewPurge({ ...OWNER, limit: 1, cursor: first.cursor!, signal: abort.signal }))
        .toEqual({ outcome: "cancelled", items: [], issues: [], exhausted: false, cursor: first.cursor });
      const query = { ...OWNER, owner: OWNER.owner, limit: 1 }; hold = true;
      const pending = f.view.previewPurge(query); await gate.entered; query.owner = OTHER.owner; gate.release();
      expect((await pending).items[0]?.identity).toEqual(OWNER);
      expect((await f.view.previewPurge({ ...OTHER })).items).toEqual([]);
    });

    it("selects only a fixed canonical personal Session without requiring unrelated delete grants or following evidence links", async () => {
      let armed = false; const checked: string[] = [];
      // With read/write/approve, a deletion is a write: arm the check only once the setup writes are done.
      const f = await ready({ authority: { authorize: async request => {
        if (armed && request.action === "write") checked.push(...(request.refs ?? []).map(ref => ref.id));
        return { allowed: true };
      } } });
      const session = await f.runtime.sessions.create(), unrelated = await f.runtime.sessions.create();
      const bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref }), kept = f.runtime.bindMemory({ ...context, sessionRef: unrelated.ref });
      const meta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
      const target = await bound.memory.write({ ...PERSONAL, text: "Target", origin: "person", meta });
      const survivor = await kept.memory.write({ ...PERSONAL, text: "Unrelated", origin: "person", meta });
      const evidence = await f.runtime.memory.write({ ...PERSONAL, text: "Evidence only", origin: "person",
        meta: { evidence: [{ kind: "session", ref: session.ref.id }] } });
      const targetCandidate = await bound.candidates.propose({ ...PERSONAL, text: "Target suggestion", origin: "person", meta }, { expectedVersion: 0, operationId: "target" });
      const keptCandidate = await kept.candidates.propose({ ...PERSONAL, text: "Keep suggestion", origin: "person", meta }, { expectedVersion: 0, operationId: "keep" });
      await session.purge(await session.previewPurge()); armed = true;
      let cursor: string | undefined; const ids: string[] = []; let sawEmpty = false;
      do {
        const page = await f.view.previewPurge({ ...PERSONAL, sessionRef: session.ref, limit: 1, ...(cursor ? { cursor } : {}) });
        expect(page.outcome).toBe("completed"); ids.push(...page.items.map(item => item.ref.id)); sawEmpty ||= page.items.length === 0;
        cursor = page.cursor;
        if (cursor) await expect(f.view.previewPurge({ ...PERSONAL, sessionRef: unrelated.ref, limit: 1, cursor }))
          .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      } while (cursor);
      expect(ids.sort()).toEqual([target.ref.id, targetCandidate.ref.id].sort()); expect(sawEmpty).toBe(true);
      expect(checked.every(id => [target.ref.id, targetCandidate.ref.id].includes(id))).toBe(true);
      await f.runtime.memory.purge(target.ref, { identity: PERSONAL, expectedVersion: 1, operationId: "fixed-personal" });
      await f.runtime.memory.purge(targetCandidate.ref, { identity: PERSONAL, expectedVersion: 1, operationId: "fixed-personal-candidate" });
      expect((await f.runtime.memory.get(survivor.ref))?.text).toBe("Unrelated");
      expect((await f.runtime.memory.get(evidence.ref))?.text).toBe("Evidence only");
      expect((await f.runtime.memoryCandidates.get(keptCandidate.ref))?.text).toBe("Keep suggestion");
    });
  });
});

describe("memory-session-purge", () => {
  const APP = { appId: "prologue.memory-session-purge", appVersion: "0.1.0" };
  const OWNER = { scope: "user" as const, owner: "alice" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  const sessionMeta: MemoryMeta = { classification: { scenes: ["coding"], lifecycle: "conversation" } };
  const lastingMeta: MemoryMeta = { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } };
  const condition = (operationId: string) => ({ expectedVersion: 1, operationId });
  const input = (text: string) => ({ ...OWNER, text, origin: "person" });
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  async function ready(options: { root?: string; authorize?: (request: MemoryAuthorizationRequest) => Promise<void> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-memory-session-purge-"));
    if (!roots.includes(root)) roots.push(root);
    const host = createNodeHost({ storageRoot: root });
    const fixture = memoryFixture(APP.appId, [OWNER], ["write", "approve", "read"]);
    const memory = { ...fixture.config.memory, taxonomy: { ...fixture.config.memory.taxonomy,
      lifecycles: { values: [...fixture.config.memory.taxonomy.lifecycles.values,
        { id: "conversation", label: "Conversation", retention: "session" as const }], default: "long-term" },
    } };
    const runtime = await openForInspection({ app: APP, host, config: { memory }, memoryAuthority: {
      ...fixture.memoryAuthority,
      authorize: async request => { await options.authorize?.(request); return fixture.memoryAuthority.authorize(request); },
    } });
    runtimes.push(runtime);
    return { runtime, host, root };
  }
  const manager = (runtime: Runtime, sessionRef: NonNullable<MemoryMeta["sessionRef"]>) => runtime.bindMemory({
    consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef,
  });
  async function stored(runtime: Runtime) {
    const kind = "memories";
    const records = (await hostRows(runtime).list({ kind })).records;
    return Promise.all(records.map(async record => ({ record,
      value: JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind, id: record.id }))),
    })));
  }

  // Production public Runtime, Memory and Session APIs on real Node storage. No model or App-owned cascade.
  describe("Session permanent end at the Memory boundary", () => {
    it("keeps archived management and original retention, but cannot remove an archived binding to regain write access", async () => {
      const first = await ready(), session = await first.runtime.sessions.create(), bound = manager(first.runtime, session.ref);
      const entry = await bound.memory.write({ ...input("Archived formal body"), meta: sessionMeta });
      const candidate = await bound.candidates.propose({ ...input("Archived candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
      await session.archive(); await first.runtime.shutdown();
      const reopened = await ready({ root: first.root });
      const archived = await reopened.runtime.sessions.open(session.ref); expect(archived?.state).toBe("archived");
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] }); await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      expect(await reopened.runtime.memory.get(entry.ref)).toEqual(entry);
      expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toEqual(candidate);
      expect((await exportMemories({ store: reopened.runtime.memory, scopes: [OWNER], ownerMapping: {} })).entries.map(item => item.text)).toEqual([entry.text]);
      const oldView = manager(reopened.runtime, session.ref);
      await expect(oldView.memory.setMeta(entry.ref, lastingMeta, condition("remove-archived-binding"))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await stored(reopened.runtime))[0]!.value).toMatchObject({ version: 1, text: entry.text, meta: entry.meta });
      await archived!.restore();
      const corrected = await oldView.memory.setMeta(entry.ref, lastingMeta, condition("active-reclassification"));
      expect(corrected.version).toBe(2); expect(corrected.meta.sessionRef).toBeUndefined();
      expect(corrected.meta.classification?.lifecycle).toBe("long-term");
    });

    it.each(["cleaning", "complete"] as const)("blocks old and reopened management while purge is %s, while delete still removes retained bodies", async phase => {
      const first = await ready(), session = await first.runtime.sessions.create(), bound = manager(first.runtime, session.ref);
      const entry = await bound.memory.write({ ...input("Permanently ended formal body"), meta: sessionMeta });
      const candidate = await bound.candidates.propose({ ...input("Permanently ended candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
      const preview = await session.previewPurge(), commit = first.host.storage.commit.bind(first.host.storage);
      let sessionWrites = 0;
      first.host.storage.commit = async request => {
        if (request.kind.endsWith("~sessions") && ++sessionWrites === 2 && phase === "cleaning") throw new Error("interrupted final Session receipt");
        return commit(request);
      };
      if (phase === "cleaning") await expect(session.purge(preview)).rejects.toThrow("interrupted final Session receipt");
      else await session.purge(preview);
      first.host.storage.commit = commit;
      expect((await hostRows(first.runtime).get({ kind: "sessions", id: session.ref.id }))?.metadata).toMatchObject({ state: "purged", purge: { phase } });
      expect(await first.runtime.sessions.open(session.ref)).toBeUndefined();
      await expect(bound.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(bound.candidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await stored(first.runtime))[0]!.value).toMatchObject({ version: 1, text: entry.text });
      await first.runtime.shutdown();
      const reopened = await ready({ root: first.root });
      await reopened.runtime.memory.listScopes({ scopes: [OWNER] }); await reopened.runtime.memory.listScopes({ scopes: [OWNER] });
      await expect(reopened.runtime.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      await expect(reopened.runtime.memoryCandidates.get(candidate.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(await reopened.runtime.memory.list(OWNER)).toEqual([]);
      expect((await reopened.runtime.memory.page(OWNER)).items).toEqual([]);
      expect(await reopened.runtime.memoryCandidates.list(OWNER)).toEqual([]);
      expect((await exportMemories({ store: reopened.runtime.memory, scopes: [OWNER], ownerMapping: {} })).entries).toEqual([]);
      const removed = await reopened.runtime.memory.remove(entry.ref, condition("remove-ended"));
      await reopened.runtime.memory.purge(entry.ref, { expectedVersion: removed.version, operationId: "purge-ended" });
      await reopened.runtime.memory.purge(candidate.ref, condition("purge-candidate"));
      const record = (await hostRows(reopened.runtime).list({ kind: "memories" })).records[0]!;
      expect(record.tombstoned).toBe(true);
      await expect(hostRows(reopened.runtime).readSecure({ kind: "memories", id: record.id })).rejects.toBeDefined();
      expect(await reopened.runtime.memoryCandidates.get(candidate.ref)).toBeUndefined();
    });

    it("checks canonical-before as well as the new target for formal edits and both candidate settlement directions", async () => {
      const { runtime, host } = await ready(), session = await runtime.sessions.create(), bound = manager(runtime, session.ref);
      const entry = await bound.memory.write({ ...input("Original session body"), meta: sessionMeta });
      const candidate = await bound.candidates.propose({ ...input("Original session candidate"), meta: sessionMeta }, { expectedVersion: 0, operationId: "session-candidate" });
      const other = await runtime.sessions.create(), otherView = manager(runtime, other.ref);
      const plain = await runtime.memory.write(input("Unbound target"));
      const plainCandidate = await runtime.memoryCandidates.propose(input("Unbound suggestion"), { expectedVersion: 0, operationId: "plain-candidate" });
      await session.purge(await session.previewPurge());
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = async request => { writes++; return commit(request); };
      for (const command of [
        () => bound.memory.setMeta(entry.ref, lastingMeta, condition("drop-binding")),
        () => bound.memory.update(entry.ref, { text: "Revived", meta: lastingMeta }, condition("replace-body")),
        () => otherView.memory.setMeta(entry.ref, { ...sessionMeta, kind: "convention", sessionRef: other.ref }, condition("change-session")),
        () => bound.candidates.accept(candidate.ref, condition("accept-unbound"), { meta: lastingMeta }),
        () => otherView.candidates.accept(candidate.ref, condition("accept-other-session"), { meta: { ...sessionMeta, kind: "convention", sessionRef: other.ref } }),
        () => bound.candidates.merge(candidate, { ref: plain.ref, expectedVersion: 1, change: { text: "From ended session", meta: lastingMeta } }, { by: "person" }, condition("settle-ended-candidate")),
        () => bound.candidates.merge(plainCandidate, { ref: entry.ref, expectedVersion: 1, change: { text: "Into ended target", meta: lastingMeta } }, { by: "person" }, condition("settle-ended-target")),
        () => bound.memory.write({ ...input("New session body"), meta: { ...sessionMeta, sessionRef: session.ref } }),
      ]) await expect(command()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(writes).toBe(0);
      expect((await stored(runtime)).map(item => ({ text: item.value.text, version: item.value.version }))).toEqual(expect.arrayContaining([
        { text: entry.text, version: 1 }, { text: plain.text, version: 1 },
      ]));
      expect((await runtime.memoryCandidates.get(plainCandidate.ref))?.status).toBe("candidate");
    });

    it.each(["read", "write", "approve"] as const)("invalidates %s even when the last Session read observed active before purge", async action => {
      let arm = false, afterAuthorization = false;
      const { runtime, host } = await ready({ authorize: async request => {
        if (arm && request.action === action) { arm = false; afterAuthorization = true; }
      } });
      const session = await runtime.sessions.create(), bound = manager(runtime, session.ref);
      const entry = await bound.memory.write({ ...input("Waiting formal body"), meta: sessionMeta });
      const candidate = await bound.candidates.propose({ ...input("Waiting candidate body"), meta: sessionMeta }, { expectedVersion: 0, operationId: "propose" });
      const preview = await session.previewPurge(), get = host.storage.get.bind(host.storage), commit = host.storage.commit.bind(host.storage);
      let endedDuringRead = false, memoryWrites = 0;
      host.storage.get = async request => {
        const record = await get(request);
        if (afterAuthorization && request.kind.endsWith("~sessions")) {
          afterAuthorization = false; await session.purge(preview); endedDuringRead = true;
        }
        return record; // The real read's earlier snapshot, not a fabricated lifecycle result.
      };
      host.storage.commit = async request => {
        if (request.kind.endsWith("~memories")) memoryWrites++;
        return commit(request);
      };
      arm = true;
      const attempt = action === "read" ? bound.memory.get(entry.ref)
        : action === "write" ? bound.memory.setMeta(entry.ref, lastingMeta, condition("waiting-reclassify"))
          : bound.candidates.accept(candidate.ref, condition("waiting-accept"), { meta: lastingMeta });
      await expect(attempt).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(endedDuringRead).toBe(true); expect(memoryWrites).toBe(0);
      expect(await runtime.sessions.open(session.ref)).toBeUndefined();
      const rows = await stored(runtime);
      expect(rows.find(row => row.value.id === entry.ref.id)!.value).toMatchObject({ text: entry.text, version: 1, meta: entry.meta });
      expect(rows.find(row => row.value.id === candidate.ref.id)!.value).toMatchObject({ text: candidate.text, version: 1, status: "candidate" });
    });
  });
});

describe("memory-session-purge-selection", () => {
  const APP = { appId: "prologue.session-purge-selection", appVersion: "0.1.0" };
  const PROJECT = { scope: "project" as const, owner: "project-one" }, CHARACTER = { scope: "character" as const, owner: "historic.hash.owner" };
  const context = { consumer: "test-person", currentScene: "coding", purpose: "management" } as const;
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.shutdown(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
  // `revoke()` aborts the decisions already handed out (an App's manual revoke); `restore()` grants afresh.
  async function ready(options: { authorize?: (request: MemoryAuthorizationRequest) => boolean | Promise<boolean> } = {}, root?: string) {
    root ??= mkdtempSync(join(tmpdir(), "prologue-session-purge-selection-")); if (!roots.includes(root)) roots.push(root);
    const fixture = memoryFixture(APP.appId, [PROJECT, CHARACTER], ["write", "approve", "read"]);
    const host = createNodeHost({ storageRoot: root });
    let revocation = new AbortController();
    const runtime = await openForInspection({ app: APP, host, config: fixture.config, memoryAuthority: {
      ...fixture.memoryAuthority, authorize: async request => ({ revoked: revocation.signal,
        allowed: (await fixture.memoryAuthority.authorize(request)).allowed && (await options.authorize?.(request) ?? true) }),
    }, memorySources: { resolve: async request => request.refs.map(ref => ({ ...ref, text: "Private source body", speaker: { kind: "person" as const, id: "person" }, derivation: "original" as const, occurredAtMs: 1 })), check: async () => true } });
    runtimes.push(runtime);
    return { root, host, runtime, view: runtime.bindMemory(context), revoke: () => revocation.abort(), restore: () => { revocation = new AbortController(); } };
  }
  const value = (text: string) => ({ ...CHARACTER, text, origin: "person" });
  async function selection(runtime: Runtime) { const session = await runtime.sessions.create(); return { session, selected: { kind: "session", sessionRef: session.ref, operationId: "parent-original" } as const }; }
  async function preview(view: ReturnType<Runtime["bindMemory"]>, selected: MemorySessionPurgeSelection) {
    const items: MemoryPurgePreviewItem[] = []; let cursor: string | undefined;
    do { const page = await view.previewPurge({ selection: selected, limit: 1, ...(cursor ? { cursor } : {}) }); expect(page.outcome).toBe("completed"); items.push(...page.items); cursor = page.cursor; } while (cursor);
    return items;
  }

  describe("exact Session purge selection", () => {
    it.each([undefined, 2])("rejects new noncanonical Session revision %s in both write channels", async revision => {
      const f = await ready(), { session } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const sessionRef = { kind: "session", id: session.ref.id, ...(revision === undefined ? {} : { revision }) };
      let commits = 0; const commit = f.host.storage.commit.bind(f.host.storage);
      f.host.storage.commit = async input => { commits++; return commit(input); };
      const input = { ...value("Rejected private body"), meta: { sessionRef } } as never;
      await expect(bound.memory.write(input)).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
      await expect(bound.candidates.propose(input, { expectedVersion: 0, operationId: "bad-ref" })).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
      expect(commits).toBe(0);
    });

    it.each(["memory", "memory-candidate", "tombstone"] as const)("finds a historical %s with a noncanonical binding by its Session id, without rewriting it", async kind => {
      const f = await ready(), { selected } = await selection(f.runtime);
      const key = { kind: "memories", id: "z.owner.character-historic.hash.owner.legacy" };
      const bad = { sessionRef: { kind: "session", id: selected.sessionRef.id } };
      const row = { id: "legacy", ...value("Private legacy"), tags: [], version: 1, createdAtMs: 1,
        status: kind === "memory-candidate" ? "candidate" : "active",
        ...(kind === "tombstone" ? { tombstoned: true, deletedIdentity: bad } : { tombstoned: false, meta: bad }) };
      await hostRows(f.runtime).commit({ ...key, expectedVersion: 0, metadata: { scope: "owner.character-historic.hash.owner", rowId: "legacy", version: 1, state: "active", shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
      const before = await hostRows(f.runtime).get(key), body = await hostRows(f.runtime).readSecure(key);
      const page = await f.view.previewPurge({ selection: selected });
      // Reads are tolerant (the Host store owns the bytes): the binding is matched by its Session id.
      expect(page).toMatchObject({ outcome: "completed", issues: [] });
      expect(page.items.map(item => item.ref.id)).toEqual(["legacy"]);
      expect(await hostRows(f.runtime).get(key)).toEqual(before); expect(await hostRows(f.runtime).readSecure(key)).toEqual(body);
    });

    it("finds unknown Character-bound originals after Session purge and preserves source-only long-term data", async () => {
      let maintenance = false;
      const f = await ready({ authorize: request => !maintenance || request.action !== "write"
        || request.purgeSelection?.operationId === "parent-original" });
      const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const formal = await bound.memory.write({ ...value("Private bound formal"), meta: { sessionRef: session.ref } });
      const candidate = await bound.candidates.propose({ ...value("Private bound candidate"), meta: { sessionRef: session.ref } }, { expectedVersion: 0, operationId: "candidate" });
      const survivor = await f.runtime.memory.write({ ...value("Keep evidence only"), meta: { evidence: [{ kind: "session", ref: session.ref.id }] } });
      const sourceOnly = await f.runtime.memoryCandidates.propose({ ...value("Keep source only"), sources: [{ eventId: session.ref.id, version: "1" }] }, { expectedVersion: 0, operationId: "source-only" });
      await session.purge(await session.previewPurge()); maintenance = true;
      const items = await preview(f.view, selected);
      expect(items.map(item => item.ref.id).sort()).toEqual([formal.ref.id, candidate.ref.id].sort());
      expect(JSON.stringify(items)).not.toMatch(/Private|text|origin/);
      const plan = new Map(items.map(item => [item.ref.id, item]));
      for (const item of items) {
        const options = { identity: item.identity, expectedVersion: item.expectedVersion, operationId: `child-${item.ref.id}`, selection: selected };
        await f.view.memory.purge(item.ref, options);
      }
      expect(await preview(f.view, selected)).toEqual([]);
      await f.runtime.shutdown();
      // The App answers a Session deletion from its own decision: the original parent, a planned original at its identity.
      const reopened = await ready({ authorize: request => request.purgeSelection === undefined || (() => {
        const original = plan.get(request.refs?.[0]?.id ?? "");
        return original !== undefined && request.purgeSelection.operationId === selected.operationId
          && request.scopes.length === 1 && request.scopes[0]!.scope === original.identity.scope && request.scopes[0]!.owner === original.identity.owner;
      })() }, f.root);
      for (const item of items) {
        const options = { identity: item.identity, expectedVersion: item.expectedVersion, operationId: `child-${item.ref.id}`, selection: selected };
        await reopened.view.memory.purge(item.ref, options);
        // Already deleted: any later child of the same parent is idempotent.
        await expect(reopened.view.memory.purge(item.ref, { ...options, operationId: "another" })).resolves.toBeUndefined();
        const otherParent = { ...options, selection: { ...selected, operationId: "another-parent" } };
        await expect(reopened.view.memory.purge(item.ref, otherParent)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      }
      await reopened.runtime.memory.listScopes({ scopes: [CHARACTER] }); await reopened.runtime.memory.listScopes({ scopes: [CHARACTER] });
      expect((await reopened.runtime.memory.get(survivor.ref))?.text).toBe("Keep evidence only");
      expect((await reopened.runtime.memoryCandidates.get(sourceOnly.ref))?.text).toBe("Keep source only");
    });

    it.each(["preview-cancel", "preview-revoke"] as const)("keeps empty and cleared %s page proofs across the final await", async mode => {
      const f = await ready(), { selected } = await selection(f.runtime);
      const entry = await f.runtime.memory.write(value("Cleared original"));
      await f.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "clear" });
      let armed = false, calls = 0;
      const list = f.host.storage.list.bind(f.host.storage);
      f.host.storage.list = async query => {
        const page = await list(query);
        if (armed && ++calls === 2) { if (mode.endsWith("cancel")) abort.abort(); else f.revoke(); }
        return page;
      };
      const abort = new AbortController(); armed = true;
      await expect(f.view.previewPurge({ selection: selected, signal: abort.signal })).rejects.toMatchObject({ code: mode.endsWith("cancel") ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
      expect(calls).toBe(2);
    });

    it("binds continuations to full decisions and rejects mixed scope/selection", async () => {
      const f = await ready(), { selected } = await selection(f.runtime);
      await f.runtime.memory.write(value("One")); await f.runtime.memory.write(value("Two"));
      const first = await f.view.previewPurge({ selection: selected, limit: 1 }); expect(first.cursor).toBeDefined();
      await expect(f.view.previewPurge({ selection: { ...selected, operationId: "other" }, cursor: first.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(f.view.previewPurge({ selection: selected, ...CHARACTER } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("deletes a legacy canonical binding even when no Session or App Index exists; a cleared one is already-absent, nothing at the identity is not-found", async () => {
      const f = await ready(), sessionRef = { kind: "session" as const, id: "missing-session", revision: 1 };
      const selected = { kind: "session" as const, sessionRef, operationId: "original-delete" };
      const row = { id: "legacy", ...CHARACTER, text: "Private legacy", origin: "person", tags: [], version: 4, status: "active", tombstoned: false, meta: { kind: "convention", sessionRef }, createdAtMs: 1, updatedAtMs: 2 };
      await hostRows(f.runtime).commit({ kind: "memories", id: "z.owner.character-historic.hash.owner.legacy", expectedVersion: 0,
        metadata: { scope: "owner.character-historic.hash.owner", rowId: "legacy", version: 1, state: "active", shape: 2 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
      const items = await preview(f.view, selected); expect(items).toHaveLength(1); expect(items[0]?.expectedVersion).toBe(4);
      const ref = { kind: "memory" as const, id: "legacy", revision: 1 }, options = { identity: CHARACTER, selection: selected, expectedVersion: 4, operationId: "child" };
      await expect(f.view.memory.purge(ref, { ...options, expectedVersion: 3 })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await f.view.memory.purge(ref, options);
      await expect(f.view.memory.purge(ref, options)).resolves.toBeUndefined();
      await expect(f.view.memory.purge({ ...ref, id: "missing" }, options)).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
      await expect(f.view.memory.purge(ref, { selection: selected, expectedVersion: 4, operationId: "child" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it.each(["session", "owner"])("damaged final envelope is partial for %s purge", async mode => {
      const f = await ready(), { selected } = await selection(f.runtime);
      await f.view.memory.write(value("Unclassifiable body"));
      const db = new DatabaseSync(join(f.root, "records.sqlite"));
      try {
        expect(db.prepare("UPDATE records SET envelope=? WHERE kind=?").run(Buffer.from("{}"), APP.appId + "~memories").changes).toBe(1);
      } finally { db.close(); }
      const page = await f.view.previewPurge(mode === "session" ? { selection: selected } : CHARACTER);
      expect(page).toMatchObject({ outcome: "partial", exhausted: true, items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
      expect(await f.view.previewPurge(PROJECT)).toMatchObject({ outcome: "completed", items: [], issues: [] });
    });

    it.each(["address", "shape", "header"] as const)("does not turn %s damage into empty complete", async damage => {
      const f = await ready(), { selected } = await selection(f.runtime);
      const key = { kind: "memories", id: "z.owner.character-historic.hash.owner.broken" };
      const row = { id: "broken", ...(damage === "address" ? PROJECT : CHARACTER), text: "Private corrupted", origin: "person", tags: [], version: 1,
        status: "active", tombstoned: false, meta: { kind: "convention", sessionRef: selected.sessionRef }, createdAtMs: 1, updatedAtMs: 1 };
      await hostRows(f.runtime).commit({ ...key, expectedVersion: 0, metadata: { scope: damage === "header" ? "owner.project-other" : "owner.character-historic.hash.owner",
        rowId: "broken", version: 1, state: "active", shape: damage === "shape" ? 999 : 2 }, secureBody: new TextEncoder().encode(JSON.stringify(row)) });
      const page = await f.view.previewPurge({ selection: selected }); expect(page.outcome).toBe("partial"); expect(page.items).toEqual([]);
      expect(JSON.stringify(page)).not.toContain("Private corrupted");
    });

    it("rechecks a changed canonical binding instead of accepting the old preview tuple", async () => {
      const f = await ready(), { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const entry = await bound.memory.write({ ...value("Original binding"), meta: { sessionRef: session.ref } });
      expect((await preview(f.view, selected))[0]?.ref).toEqual(entry.ref);
      await bound.memory.setMeta(entry.ref, { kind: "convention", classification: { scenes: ["coding"], lifecycle: "long-term" } }, { expectedVersion: 1, operationId: "unbind" });
      await expect(f.view.memory.purge(entry.ref, { identity: CHARACTER, selection: selected, expectedVersion: 1, operationId: "original-child" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await f.runtime.memory.get(entry.ref))?.text).toBe("Original binding");
    });

    it.each(["revoke", "cancel", "version"] as const)("stops actual purge on %s across the App decision await", async action => {
      let armed = false, entered!: () => void, release!: () => void;
      const gate = new Promise<void>(resolve => { entered = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
      const abort = new AbortController();
      const f = await ready({ authorize: async request => { if (armed && request.action === "write") { armed = false; entered(); await held; } return true; } });
      const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const entry = await bound.memory.write({ ...value("Retain original"), meta: { sessionRef: session.ref } });
      let writes = 0, attempts = 0; const commit = f.host.storage.commit.bind(f.host.storage); f.host.storage.commit = async input => { attempts++; const receipt = await commit(input); writes++; return receipt; };
      armed = true;
      const pending = f.view.memory.purge(entry.ref, { selection: selected, identity: CHARACTER, expectedVersion: 1, operationId: "child", signal: abort.signal });
      await gate;
      if (action === "revoke") f.revoke();
      else if (action === "cancel") abort.abort();
      else {
        const second = await ready({}, f.root); await second.runtime.memory.listScopes({ scopes: [CHARACTER] });
        await second.runtime.bindMemory({ ...context, sessionRef: session.ref }).memory.update(entry.ref, { text: "Successor survives" }, { expectedVersion: 1, operationId: "successor" });
      }
      release();
      await expect(pending).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : action === "cancel" ? "CANCELLED" : "STORAGE_CONFLICT" });
      expect(writes).toBe(0); expect(attempts).toBe(0); f.restore();
      expect(await bound.memory.get(entry.ref)).toMatchObject({ version: action === "version" ? 2 : 1, text: action === "version" ? "Successor survives" : "Retain original" });
    });

    it.each(["memory", "memory-candidate"] as const)("rechecks current after the actual %s removal await and preserves retry proof", async kind => {
      const f = await ready();
      const { session, selected } = await selection(f.runtime), bound = f.runtime.bindMemory({ ...context, sessionRef: session.ref });
      const input = { ...value("Original"), meta: { sessionRef: session.ref } };
      const entry = kind === "memory" ? await bound.memory.write(input) : await bound.candidates.propose(input, { expectedVersion: 0, operationId: "propose" });
      const remove = f.host.storage.remove.bind(f.host.storage); let removals = 0;
      f.host.storage.remove = async request => { const result = await remove(request); removals++; f.revoke(); return result; };
      const options = { identity: CHARACTER, selection: selected, expectedVersion: 1, operationId: "original-child" };
      const purge = () => f.view.memory.purge(entry.ref, options);
      await expect(purge()).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); expect(removals).toBe(1);
      f.restore(); f.host.storage.remove = remove;
      expect(await preview(f.view, selected)).toEqual([]);
      await purge(); expect(removals).toBe(1);
    });

  });
});
