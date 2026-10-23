import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRegistryStore,
  createRuntime,
  type PrologueError,
  type Runtime,
  type StoredMemory,
} from "../src/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";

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
  ["save", "read", "manage-read", "delete"]);
const ready = (app = APP): Promise<Runtime> =>
  createRuntime({ app, config: grants(app.appId).config, memoryAuthority: grants(app.appId).memoryAuthority, host: createNodeHost({ storageRoot: root }), preset: "local-agent" });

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
      await second.memory.hydrate([MINE]);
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
      await second.memory.hydrate([MINE]);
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
      await second.memory.hydrate([MINE]);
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
      await second.memory.hydrate([MINE]);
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
      await second.memory.hydrate([{ scope: "user", owner: "x" }]);
      expect((await second.memory.list({ scope: "user", owner: "x" })).map((one) => one.text)).toEqual([
        "user 的",
      ]);
      // 点名另一个范围时独立读盘，不混入 user 范围。
      expect((await second.memory.list({ scope: "app", owner: "x" })).map((entry) => entry.text)).toEqual(["app 的"]);
      await second.memory.hydrate([{ scope: "app", owner: "x" }]);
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
    const runtime = await createRuntime({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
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
    const runtime = await createRuntime({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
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
      await theirs.memory.hydrate([MINE]);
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
      await second.memory.hydrate([{ scope: "user", owner }]);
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
    const runtime = await createRuntime({ app: APP, config: grants(APP.appId).config, memoryAuthority: grants(APP.appId).memoryAuthority, host, preset: "local-agent" });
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
      await second.memory.hydrate([MINE]);
      expect((await second.memory.list(MINE))).toEqual([]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});
