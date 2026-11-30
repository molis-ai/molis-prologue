import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { describe, expect, it } from "vitest";
import { createMemoryStore, MEMORY_EXPORT_VERSION, type MemoryPackage, type MemoryStore, type MemoryRowStore, type PrologueError } from "../src/index.js";
import { assertPackageUsable } from "../src/memory/core/index.js";
import { exportMemories, importMemories } from "../src/experimental.js";

let seq = 0;
const store = (): MemoryStore => createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: memoryFixture("prologue.export", ["alice", "bob", "u-7731"].map((owner) => ({ scope: "user" as const, owner })), ["write", "read"]).binding });

const MINE = { scope: "user" as const, owner: "alice" };

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

async function seeded(texts: readonly string[]): Promise<MemoryStore> {
  const one = store();
  for (const text of texts) {
    await one.write({ ...MINE, text, origin: "chat" });
  }
  return one;
}

/** Old persisted input remains exportable; new writes must reject these shapes. */
function legacySecret(text: string): MemoryStore {
  const row = { id: "legacy-secret", shape: 2, at: 1, value: {
    id: "legacy-secret", ...MINE, text, origin: "chat", tags: [], version: 1, status: "active", tombstoned: false,
  } };
  const persisted: MemoryRowStore = {
    async list() { return [row]; },
    async get(_scope, id) { return id === row.id ? row : undefined; },
    async put() { throw new Error("Read-only legacy fixture"); },
    async purge() { throw new Error("Read-only legacy fixture"); },
  };
  return createMemoryStore({ newId: () => "unused", store: persisted,
    binding: memoryFixture("prologue.export", [MINE], ["read"]).binding });
}

describe("导出：脱敏", () => {
  it("**包里没有密钥**", async () => {
    const from = legacySecret(`她的 key 是 sk-${"9".repeat(20)}，别忘了`);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(JSON.stringify(pack)).not.toContain("sk-999");
    expect(pack.entries[0]?.text).toContain("[redacted credential]");
    // **拿掉了什么要说出来**，但不写原文——那正是要脱掉的东西。
    expect(pack.redactions).toContainEqual({ kind: "credential", count: 1 });
    expect(JSON.stringify(pack.redactions)).not.toContain("sk-");
  });

  it("**包里没有绝对路径**", async () => {
    /*
     * 它不是密钥，但它泄漏本机布局：路径里的每一段都在说这台机器上
     * 有什么。
     */
    const from = await seeded(["配置在 /Users/alice/work/client-x/config.json 里"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(JSON.stringify(pack)).not.toContain("/Users/alice");
    expect(JSON.stringify(pack)).not.toContain("client-x");
    expect(pack.redactions).toContainEqual({ kind: "absolute-path", count: 1 });
  });

  it("**技术路径不是本机位置，原样保留**", async () => {
    const text = "代码在 src/app，流水线叫 CI/CD/release，接口是 /api/v1/users";
    const from = await seeded([text]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(pack.entries[0]?.text).toBe(text);
    expect(pack.redactions).toEqual([]);
  });

  it("**Windows 路径也脱**", async () => {
    const from = await seeded(["装在 C:\\Users\\alice\\AppData\\thing 下"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(JSON.stringify(pack)).not.toContain("Users");
  });

  it("**出处也要脱**", async () => {
    // 它常常就是一个路径。
    const one = store();
    await one.write({ ...MINE, text: "一件事", origin: "/Users/alice/notes/2026.md" });
    const pack = (await exportMemories({ store: one, scopes: [MINE], ownerMapping: {} }));
    expect(JSON.stringify(pack)).not.toContain("/Users/alice");
  });

  it("**没什么可脱的时候不谎报**", async () => {
    const from = await seeded(["她用 pnpm"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(pack.redactions).toEqual([]);
  });

  it("**脱掉的部分之外一个字不动**", async () => {
    const from = legacySecret(`前面 sk-${"9".repeat(20)} 后面`);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect(pack.entries[0]?.text).toBe("前面 [redacted credential] 后面");
  });
});

describe("导出：有界、只读、带版本", () => {
  it("**带 schema 版本**", async () => {
    const from = await seeded(["x"]);
    expect((await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} })).version).toBe(
      MEMORY_EXPORT_VERSION,
    );
  });

  it("**App 给了上界、超界就整份不导,不静默截断**", async () => {
    /*
     * 静默截断的话，导出来的包看起来是完整的一份记忆——而导入端那边
     * 会少掉一截，谁也不知道少了什么。
     */
    const from = await seeded(Array.from({ length: 12 }, (_, at) => `第 ${at} 条`));
    const error = await failure(async () =>
      (await exportMemories({
        store: from,
        scopes: [MINE],
        ownerMapping: {},
        limits: { maxEntries: 5 },
      })),
    );
    expect(error.code).toBe("MEMORY_EXPORT_TOO_LARGE");
    expect(error.message).toContain("nothing was written");
  });

  it("**导出是只读的**", async () => {
    const from = await seeded(["一", "二"]);
    const before = (await from.list(MINE)).length;
    (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    expect((await from.list(MINE))).toHaveLength(before);
  });

  it("**只导点名的那几个作用域**", async () => {
    const one = store();
    await one.write({ ...MINE, text: "alice 的", origin: "chat" });
    await one.write({ scope: "user", owner: "bob", text: "bob 的", origin: "chat" });
    const pack = (await exportMemories({ store: one, scopes: [MINE], ownerMapping: {} }));
    expect(pack.entries.map((each) => each.text)).toEqual(["alice 的"]);
  });

  it("**包里没有 id,也没有授权根引用**", async () => {
    // id 是这台机器铸的，搬过去毫无意义；授权根引用更不该跟着走。
    const from = await seeded(["一件事"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    const keys = new Set(pack.entries.flatMap((each) => Object.keys(each)));
    expect([...keys].sort()).toEqual(["meta", "origin", "owner", "scope", "state", "tags", "text"]);
  });
});

describe("导入：版本不认识就拒绝", () => {
  const packOf = (over: Partial<MemoryPackage> = {}): MemoryPackage => ({
    version: MEMORY_EXPORT_VERSION,
    scopes: ["user"],
    entries: [{ scope: "user", owner: "alice", text: "一件事", origin: "chat", tags: [] }],
    ownerMapping: {},
    redactions: [],
    ...over,
  });

  it("**版本对不上就拒,而且一条都不导**", async () => {
    /*
     * 「尽力而为地读一部分」会把一批缺字段的条目写进库，而它们看起来
     * 和正常条目一样。
     */
    const into = store();
    const error = await failure(() =>
      importMemories({ operationId: "import-job", store: into, pack: packOf({ version: 99 }) }),
    );
    expect(error.code).toBe("MEMORY_PACKAGE_UNREADABLE");
    expect(error.message).toContain("will not partially read");
    expect((await into.list(MINE))).toEqual([]);
  });

  it("**一条坏不废全包**:坏的那条跳过并说出来,其余照常导", async () => {
    const into = store();
    const receipt = await importMemories({ operationId: "import-job",
      store: into,
      pack: packOf({
        entries: [
          { scope: "user", owner: "alice", text: "好的", origin: "chat", tags: [] },
          { scope: "user", owner: "alice", origin: "chat", tags: [] } as never,
          { scope: "user", owner: "alice", text: "也好", origin: "chat", tags: [] },
        ],
      }),
    });
    expect(receipt).toEqual({ written: 2, skipped: 0, unreadable: [1], cancelled: false, stoppedAt: 3 });
    expect((await into.list(MINE)).map((one) => one.text)).toEqual(["好的", "也好"]);
  });

  it("校验单独用得上", () => {
    expect(() => assertPackageUsable(packOf())).not.toThrow();
    expect(fail(() => assertPackageUsable(packOf({ version: 1 }))).code).toBe(
      "MEMORY_PACKAGE_UNREADABLE",
    );
  });
});

describe("导入：走唯一写入口", () => {
  it("**导出再导入,条目和作用域对得上**", async () => {
    const from = await seeded(["她用 pnpm", "别在周五部署"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    const into = store();
    const receipt = await importMemories({ operationId: "import-job", store: into, pack });
    expect(receipt.written).toBe(2);
    expect((await into.list(MINE)).map((one) => one.text)).toEqual(["她用 pnpm", "别在周五部署"]);
  });

  it("**写入口那几道校验绕不过去**", async () => {
    /*
     * 这个函数只调 `write`，所以「缺出处」这类校验一次都不会被跳过
     * ——绕过去的话，导入进来的条目会带着库里不允许的形状。
     */
    const into = store();
    const error = await failure(() =>
      importMemories({ operationId: "import-job",
        store: into,
        pack: {
          version: MEMORY_EXPORT_VERSION,
          scopes: ["user"],
          entries: [{ scope: "user", owner: "alice", text: "一件事", origin: "  ", tags: [] }],
          ownerMapping: {},
          redactions: [],
        },
      }),
    );
    expect(error.code).toBe("MEMORY_NOT_FOUND");
    expect(error.message).toContain("where it came from");
  });

  it("**导两次不产生重复条目**", async () => {
    // 冲突不覆盖：判据是同一作用域下同一段正文。
    const from = await seeded(["她用 pnpm"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    const into = store();
    expect((await importMemories({ operationId: "import-job", store: into, pack })).written).toBe(1);
    const second = await importMemories({ operationId: "import-job", store: into, pack });
    expect(second.written).toBe(0);
    expect(second.skipped).toBe(1);
    expect((await into.list(MINE))).toHaveLength(1);
  });

  it("**归属按包里那份规则重映射**", async () => {
    /*
     * 直接用包里那个 owner 的话，一台机器上的 `alice` 会落进另一台
     * 机器的 `alice` ——而那可能是另一个人。
     */
    const from = await seeded(["她用 pnpm"]);
    const pack = (await exportMemories({
      store: from,
      scopes: [MINE],
      ownerMapping: { alice: "u-7731" },
    }));
    const into = store();
    await importMemories({ operationId: "import-job", store: into, pack });
    expect((await into.list({ scope: "user", owner: "u-7731" }))).toHaveLength(1);
    // 原来那个名字下**什么都没有**。
    expect((await into.list(MINE))).toEqual([]);
  });

  it("**没写规则的那个原样落,不猜一个**", async () => {
    const from = await seeded(["x"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: { bob: "u-1" } }));
    const into = store();
    await importMemories({ operationId: "import-job", store: into, pack });
    expect((await into.list(MINE))).toHaveLength(1);
  });

  it("**重映射之后的重复也认得出来**", async () => {
    const from = await seeded(["她用 pnpm"]);
    const pack = (await exportMemories({
      store: from,
      scopes: [MINE],
      ownerMapping: { alice: "u-7731" },
    }));
    const into = store();
    await importMemories({ operationId: "import-job", store: into, pack });
    expect((await importMemories({ operationId: "import-job", store: into, pack })).skipped).toBe(1);
  });
});

describe("导入可取消", () => {
  it("**取消之后已写入的那些留着,并说清停在哪一条**", async () => {
    /*
     * 它们经过了正常写入口，是真发生过的写入；回滚要另走一次删除，
     * 而那是人的决定。
     */
    const from = await seeded(["一", "二", "三", "四"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    const into = store();
    let at = 0;
    const receipt = await importMemories({ operationId: "import-job",
      store: into,
      pack,
      cancelled: () => {
        at += 1;
        return at > 2;
      },
    });
    expect(receipt.cancelled).toBe(true);
    expect(receipt.written).toBe(2);
    expect(receipt.stoppedAt).toBe(2);
    // 写进去的那两条还在。
    expect((await into.list(MINE))).toHaveLength(2);
  });

  it("**一条写到一半不切断**", async () => {
    const from = await seeded(["一"]);
    const pack = (await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} }));
    const into = store();
    const receipt = await importMemories({ operationId: "import-job", store: into, pack, cancelled: () => false });
    expect(receipt.cancelled).toBe(false);
    expect(receipt.stoppedAt).toBe(1);
  });

  it("不给上界就不设上界：SDK 不替 App 定条数", async () => {
    const from = await seeded(Array.from({ length: 30 }, (_, at) => `第 ${at} 条`));
    const pack = await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} });
    expect(pack.entries).toHaveLength(30);
    expect((await importMemories({ operationId: "no-cap", store: store(), pack })).written).toBe(30);
  });
});

describe("MEM-11: Export v2 结构化字段、状态、通用对象关联与有界导入", () => {
  it("导出再导入保留 key、分类、通用对象关联与 disabled 状态，并脱敏任务描述、证据与状态原因", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const from = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const into = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const first = await from.write({
      ...MINE,
      mode: "reject",
      key: { domain: "preferences", key: "pkg-mgr" },
      expectedVersion: 0,
      operationId: "create-keyed",
      text: "统一使用 pnpm",
      origin: "person",
      tags: ["tooling"],
      meta: {
        kind: "convention",
        source: "said",
        basis: "explicit",
        appliesWhen: {
          task: "查看 /Users/alice/work/secret-repo/package.json",
          plugins: ["coding"],
          objectKinds: ["repository"],
          goals: ["g-local-1"],
          objects: [{ plugin: "molis.goals", kind: "goal", id: "goal-1" }],
        },
        evidence: [{ kind: "quote", ref: "/Users/alice/notes.md", text: "她说用 pnpm" }],
      },
    });
    await from.disable(first.ref, "依据来自 /Users/alice/private.txt", { expectedVersion: first.version, operationId: "disable-first" });

    const pack = await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} });
    expect(pack.version).toBe(2);
    expect(JSON.stringify(pack)).not.toContain("/Users/alice");
    expect(JSON.stringify(pack)).not.toContain("g-local-1");
    expect(pack.entries[0]?.key).toEqual({ domain: "preferences", key: "pkg-mgr" });
    expect(pack.entries[0]?.meta?.appliesWhen?.objects).toEqual([{ plugin: "molis.goals", kind: "goal", id: "goal-1" }]);
    expect(pack.entries[0]?.state).toEqual({ status: "disabled", reason: "依据来自 [redacted path]", atMs: 0 });

    const receipt = await importMemories({ operationId: "import-v2", store: into, pack });
    expect(receipt).toMatchObject({ written: 1, skipped: 0, cancelled: false });
    const imported = (await into.list(MINE))[0]!;
    expect(imported.key).toEqual({ domain: "preferences", key: "pkg-mgr" });
    expect(imported.meta.appliesWhen?.objects).toEqual([{ plugin: "molis.goals", kind: "goal", id: "goal-1" }]);
    expect(imported.meta.sessionRef).toBeUndefined();
    expect(imported.disabled?.reason).toBe("依据来自 [redacted path]");
  });

  it("停用不带原因也能导出、导入，导回来的仍是不带原因的停用", async () => {
    const from = store(), into = store();
    const first = await from.write({ ...MINE, text: "暂时不用", origin: "person" });
    const off = await from.disable(first.ref, undefined, { expectedVersion: first.version, operationId: "disable-bare" });
    expect(off.status).toBe("disabled");
    expect(off.disabled).toEqual({ atMs: expect.any(Number) });
    const pack = await exportMemories({ store: from, scopes: [MINE], ownerMapping: {} });
    expect(pack.entries[0]?.state).toEqual({ status: "disabled", atMs: 0 });
    expect(await importMemories({ operationId: "import-bare", store: into, pack })).toMatchObject({ written: 1, skipped: 0 });
    const imported = (await into.list(MINE))[0]!;
    expect(imported.status).toBe("disabled");
    expect(imported.disabled?.reason).toBeUndefined();
  });

  it("导入在写前检查 App 给的条数上界（超界整批零写入）；带跨机禁带字段（sessionRef）的那条跳过、其余照导", async () => {
    const into = store();
    const oversized: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        { ...MINE, text: "a", origin: "chat", tags: [] },
        { ...MINE, text: "b", origin: "chat", tags: [] },
      ],
    };
    const overErr = await failure(() =>
      importMemories({ operationId: "over-limit", store: into, pack: oversized, maxEntries: 1 }),
    );
    expect(overErr.code).toBe("MEMORY_PACKAGE_UNREADABLE");
    expect(await into.list(MINE)).toEqual([]);

    const withSessionRef: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        { ...MINE, text: "valid-first", origin: "chat", tags: [] },
        { ...MINE, text: "bad-second", origin: "chat", tags: [], meta: { sessionRef: { kind: "session", id: "s1", revision: 1 } } as never },
      ],
    };
    const sessionReceipt = await importMemories({ operationId: "bad-session", store: into, pack: withSessionRef });
    expect(sessionReceipt).toMatchObject({ written: 1, unreadable: [1] });
    expect((await into.list(MINE)).map((one) => one.text)).toEqual(["valid-first"]);
    expect((await into.list(MINE))[0]?.meta.sessionRef).toBeUndefined();
  });

  it("导入遇到本机已有的 v1 active 键值记忆或同正文无键记忆时只跳过，绝不篡改为 disabled", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const into = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const localSameText = await into.write({
      ...MINE,
      mode: "reject",
      key: { domain: "preferences", key: "same-text" },
      expectedVersion: 0,
      operationId: "local-user-op-1",
      text: "统一使用 pnpm",
      origin: "person",
      tags: ["tooling"],
    });
    const localDiffText = await into.write({
      ...MINE,
      mode: "reject",
      key: { domain: "preferences", key: "diff-text" },
      expectedVersion: 0,
      operationId: "local-user-op-2",
      text: "本机已有不同内容",
      origin: "person",
      tags: ["tooling"],
    });
    const localUnkeyed = await into.write({
      ...MINE,
      text: "本机无键同正文",
      origin: "person",
      tags: [],
    });

    const pack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        {
          ...MINE,
          key: { domain: "preferences", key: "same-text" },
          text: "统一使用 pnpm",
          origin: "person",
          tags: ["tooling"],
          state: { status: "disabled", reason: "外来导入停用", atMs: 10 },
        },
        {
          ...MINE,
          key: { domain: "preferences", key: "diff-text" },
          text: "外来包覆盖内容",
          origin: "person",
          tags: ["tooling"],
          state: { status: "disabled", reason: "外来导入暂停", atMs: 10 },
        },
        {
          ...MINE,
          text: "本机无键同正文",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "外来无键停用", atMs: 10 },
        },
      ],
    };

    const receipt = await importMemories({ operationId: "import-preserve-local", store: into, pack });
    expect(receipt).toEqual({ written: 0, skipped: 3, unreadable: [], cancelled: false, stoppedAt: 3 });

    const afterSame = await into.get(localSameText.ref);
    expect(afterSame?.version).toBe(1);
    expect(afterSame?.disabled).toBeUndefined();
    expect(afterSame?.disabled).toBeUndefined();

    const afterDiff = await into.get(localDiffText.ref);
    expect(afterDiff?.version).toBe(1);
    expect(afterDiff?.text).toBe("本机已有不同内容");
    expect(afterDiff?.disabled).toBeUndefined();
    expect(afterDiff?.disabled).toBeUndefined();

    const afterUnkeyed = await into.get(localUnkeyed.ref);
    expect(afterUnkeyed?.version).toBe(1);
    expect(afterUnkeyed?.disabled).toBeUndefined();
    expect(afterUnkeyed?.disabled).toBeUndefined();
  });

  it("导入中途在创建后、变更状态前取消：重试可补齐有键条目与长 operationId（once1.*）无键条目的状态", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const backing = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const longOpId = `job-${"x".repeat(250)}`;
    const pack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        {
          ...MINE,
          key: { domain: "preferences", key: "pkg-mgr" },
          text: "统一使用 pnpm",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "导入即停用", atMs: 1 },
        },
        {
          ...MINE,
          text: "长作业号无键记忆",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "导入即暂停", atMs: 2 },
        },
      ],
    };

    const firstAbort = new AbortController();
    const abortOnDisable: MemoryStore = {
      ...backing,
      disable: async (...args) => {
        firstAbort.abort();
        return backing.disable(...args);
      },
    };
    const first = await importMemories({ operationId: longOpId, store: abortOnDisable, pack, signal: firstAbort.signal });
    expect(first).toEqual({ written: 0, skipped: 0, unreadable: [], cancelled: true, stoppedAt: 0 });
    const midKeyed = (await backing.list(MINE)).find((each) => each.key?.key === "pkg-mgr")!;
    expect(midKeyed.version).toBe(1);
    expect(midKeyed.disabled).toBeUndefined();

    const secondAbort = new AbortController();
    const abortOnPause: MemoryStore = {
      ...backing,
      disable: async (...args) => {
        // Stop while switching off the second (unkeyed) entry, after the first one is done.
        if (args[1] === "导入即暂停") secondAbort.abort();
        return backing.disable(...args);
      },
    };
    const second = await importMemories({ operationId: longOpId, store: abortOnPause, pack, signal: secondAbort.signal });
    expect(second).toEqual({ written: 1, skipped: 0, unreadable: [], cancelled: true, stoppedAt: 1 });
    const midUnkeyed = (await backing.list(MINE)).find((each) => each.text === "长作业号无键记忆")!;
    expect(midUnkeyed.ref.id.startsWith("once1.")).toBe(true);
    expect(midUnkeyed.version).toBe(1);
    expect(midUnkeyed.disabled).toBeUndefined();

    const third = await importMemories({ operationId: longOpId, store: backing, pack });
    expect(third).toEqual({ written: 1, skipped: 1, unreadable: [], cancelled: false, stoppedAt: 2 });

    const finalEntries = await backing.list(MINE);
    expect(finalEntries.find((each) => each.key?.key === "pkg-mgr")?.disabled?.reason).toBe("导入即停用");
    expect(finalEntries.find((each) => each.text === "长作业号无键记忆")?.disabled?.reason).toBe("导入即暂停");

    const fourth = await importMemories({ operationId: longOpId, store: backing, pack });
    expect(fourth).toEqual({ written: 0, skipped: 2, unreadable: [], cancelled: false, stoppedAt: 2 });
  });

  it("同作用域批量导入只读取一次列表（O(N)），同批内重复正文自动跳过", async () => {
    const backing = store();
    let listCalls = 0;
    const counted: MemoryStore = {
      ...backing,
      list: async (query) => {
        listCalls += 1;
        return backing.list(query);
      },
    };
    const pack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        ...Array.from({ length: 20 }, (_, i) => ({ ...MINE, text: `批量第 ${i} 条`, origin: "chat", tags: [] })),
        { ...MINE, text: "批量第 3 条", origin: "chat", tags: [] },
      ],
    };
    const receipt = await importMemories({ operationId: "batch-list-once", store: counted, pack });
    expect(receipt).toEqual({ written: 20, skipped: 1, unreadable: [], cancelled: false, stoppedAt: 21 });
    expect(listCalls).toBe(1);
    expect(await backing.list(MINE)).toHaveLength(20);
  });

  it("复用同一 operationId 但篡改 state / tags / meta / text 时（无论 v1 还是 v2、有键还是无键）一律拒绝 MEMORY_NOT_ACCEPTED", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      taxonomy: {
        ...fixture.config.memory.taxonomy,
        kinds: {
          values: [
            { id: "convention", label: "Convention" },
            { id: "fact", label: "Fact" },
          ],
          default: "convention",
        },
      },
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const into = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const basePack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        {
          ...MINE,
          key: { domain: "preferences", key: "pkg-mgr" },
          text: "统一使用 pnpm",
          origin: "person",
          tags: ["tooling"],
          meta: { kind: "convention" },
          state: { status: "disabled", reason: "r1", atMs: 1 },
        },
        {
          ...MINE,
          text: "无键记忆",
          origin: "person",
          tags: ["notes"],
          meta: { kind: "fact" },
          state: { status: "active" },
        },
      ],
    };

    expect(await importMemories({ operationId: "op-immutable", store: into, pack: basePack }))
      .toEqual({ written: 2, skipped: 0, unreadable: [], cancelled: false, stoppedAt: 2 });

    const variants: MemoryPackage[] = [
      { ...basePack, entries: [{ ...basePack.entries[0]!, state: { status: "active" } }, basePack.entries[1]!] },
      { ...basePack, entries: [{ ...basePack.entries[0]!, state: { status: "disabled", reason: "r2", atMs: 1 } }, basePack.entries[1]!] },
      { ...basePack, entries: [{ ...basePack.entries[0]!, tags: ["other"] }, basePack.entries[1]!] },
      { ...basePack, entries: [{ ...basePack.entries[0]!, meta: { kind: "fact" } }, basePack.entries[1]!] },
      { ...basePack, entries: [{ ...basePack.entries[0]!, text: "改成 yarn" }, basePack.entries[1]!] },
      { ...basePack, entries: [basePack.entries[0]!, { ...basePack.entries[1]!, state: { status: "disabled", reason: "sneak", atMs: 2 } }] },
      { ...basePack, entries: [basePack.entries[0]!, { ...basePack.entries[1]!, tags: ["tampered"] }] },
      { ...basePack, entries: [basePack.entries[0]!, { ...basePack.entries[1]!, meta: { kind: "convention" } }] },
      { ...basePack, entries: [basePack.entries[0]!, { ...basePack.entries[1]!, text: "无键篡改正文" }] },
    ];

    for (const mutated of variants) {
      const err = await failure(() => importMemories({ operationId: "op-immutable", store: into, pack: mutated }));
      expect(err.code).toBe("MEMORY_NOT_ACCEPTED");
    }

    const entries = await into.list(MINE);
    const keyed = entries.find((each) => each.key?.key === "pkg-mgr")!;
    const unkeyed = entries.find((each) => each.key === undefined)!;
    expect(keyed.disabled?.reason).toBe("r1");
    expect(unkeyed.disabled).toBeUndefined();
  });

  it("导入中断或部分完成后用户已编辑（v1 -> v2）或恢复（v2 -> v3），重试同一 operationId 绝不覆盖用户变更", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const backing = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const pack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        {
          ...MINE,
          key: { domain: "preferences", key: "resumed-entry" },
          text: "第一条导入停用后被用户恢复",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "初始停用", atMs: 1 },
        },
        {
          ...MINE,
          text: "第二条在停用前中断并被用户编辑",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "初始暂停", atMs: 2 },
        },
        {
          ...MINE,
          text: "第三条待补写",
          origin: "person",
          tags: [],
        },
      ],
    };

    const abortController = new AbortController();
    const abortOnSecondPause: MemoryStore = {
      ...backing,
      disable: async (...args) => {
        // Stop while switching off the second entry, after the first one is done.
        if (args[1] === "初始暂停") abortController.abort();
        return backing.disable(...args);
      },
    };

    const first = await importMemories({
      operationId: "op-preserve-post-import-edits",
      store: abortOnSecondPause,
      pack,
      signal: abortController.signal,
    });
    expect(first).toEqual({ written: 1, skipped: 0, unreadable: [], cancelled: true, stoppedAt: 1 });

    const midList = await backing.list(MINE);
    const firstEntry = midList.find((each) => each.key?.key === "resumed-entry")!;
    expect(firstEntry.version).toBe(2);
    expect(firstEntry.disabled?.reason).toBe("初始停用");
    const resumed = await backing.resume(firstEntry.ref, { expectedVersion: 2, operationId: "user-resume-first" });
    expect(resumed.version).toBe(3);
    expect(resumed.disabled).toBeUndefined();

    const secondEntry = midList.find((each) => each.key === undefined)!;
    expect(secondEntry.version).toBe(1);
    const edited = await backing.update(
      secondEntry.ref,
      { text: "用户已手动修改第二条正文" },
      { expectedVersion: 1, operationId: "user-edit-second" },
    );
    expect(edited.version).toBe(2);
    expect(edited.disabled).toBeUndefined();

    const retry = await importMemories({
      operationId: "op-preserve-post-import-edits",
      store: backing,
      pack,
    });
    expect(retry).toEqual({ written: 1, skipped: 2, unreadable: [], cancelled: false, stoppedAt: 3 });

    const afterFirst = await backing.get(firstEntry.ref);
    expect(afterFirst?.version).toBe(3);
    expect(afterFirst?.disabled).toBeUndefined();

    const afterSecond = await backing.get(secondEntry.ref);
    expect(afterSecond?.version).toBe(2);
    expect(afterSecond?.text).toBe("用户已手动修改第二条正文");
    expect(afterSecond?.disabled).toBeUndefined();
  });

  it("目标作用域内已墓碑化（remove）或已彻底清除（purge）的键值记忆在导入时作为冲突跳过，不抛未捕获 STORAGE_CONFLICT", async () => {
    const fixture = memoryFixture("prologue.export", [MINE], ["write", "read"]);
    const policy = {
      ...fixture.config.memory,
      keyDomains: ["preferences"],
      matrix: {
        default: {
          ...fixture.config.memory.matrix.default,
          write: { keyDomains: ["preferences"], modes: ["append", "reject", "replace"] as const },
        },
      },
    };
    const into = createMemoryStore({ newId: () => `m-${(seq += 1)}`, binding: { ...fixture.binding, policy } });
    const removed = await into.write({
      ...MINE,
      mode: "reject",
      key: { domain: "preferences", key: "tombstoned-key" },
      expectedVersion: 0,
      operationId: "create-tombstoned",
      text: "旧键值一",
      origin: "person",
    });
    await into.remove(removed.ref, { expectedVersion: 1, operationId: "remove-tombstoned" });

    const purged = await into.write({
      ...MINE,
      mode: "reject",
      key: { domain: "preferences", key: "purged-key" },
      expectedVersion: 0,
      operationId: "create-purged",
      text: "旧键值二",
      origin: "person",
    });
    await into.purge(purged.ref, { expectedVersion: 1, operationId: "purge-keyed" });

    const pack: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        {
          ...MINE,
          key: { domain: "preferences", key: "tombstoned-key" },
          text: "外来键值一",
          origin: "person",
          tags: [],
          state: { status: "disabled", reason: "停用", atMs: 1 },
        },
        {
          ...MINE,
          key: { domain: "preferences", key: "purged-key" },
          text: "外来键值二",
          origin: "person",
          tags: [],
        },
        {
          ...MINE,
          text: "正常新条目",
          origin: "person",
          tags: [],
        },
      ],
    };

    const receipt = await importMemories({ operationId: "import-over-deleted-keys", store: into, pack });
    expect(receipt).toEqual({ written: 1, skipped: 2, unreadable: [], cancelled: false, stoppedAt: 3 });
    expect((await into.list(MINE)).map((each) => each.text)).toEqual(["正常新条目"]);
  });

  it("损坏的 ownerMapping 在写第一条之前即整包拒绝；空白 owner 的那条跳过、其余照导", async () => {
    const into = store();
    const badPacks: MemoryPackage[] = [
      {
        version: MEMORY_EXPORT_VERSION,
        scopes: ["user"],
        ownerMapping: { alice: "" },
        redactions: [],
        entries: [{ ...MINE, text: "不应写入", origin: "chat", tags: [] }],
      },
      {
        version: MEMORY_EXPORT_VERSION,
        scopes: ["user"],
        ownerMapping: { "  ": "u-7731" },
        redactions: [],
        entries: [{ ...MINE, text: "不应写入", origin: "chat", tags: [] }],
      },
      {
        version: MEMORY_EXPORT_VERSION,
        scopes: ["user"],
        ownerMapping: { alice: 123 as never },
        redactions: [],
        entries: [{ ...MINE, text: "不应写入", origin: "chat", tags: [] }],
      },
      {
        version: MEMORY_EXPORT_VERSION,
        scopes: ["user"],
        ownerMapping: null as never,
        redactions: [],
        entries: [{ ...MINE, text: "不应写入", origin: "chat", tags: [] }],
      },
    ];

    for (const bad of badPacks) {
      const err = await failure(() => importMemories({ operationId: "bad-owner-pack", store: into, pack: bad }));
      expect(err.code).toBe("MEMORY_PACKAGE_UNREADABLE");
    }
    expect(await into.list(MINE)).toEqual([]);

    const blankOwner: MemoryPackage = {
      version: MEMORY_EXPORT_VERSION,
      scopes: ["user"],
      ownerMapping: {},
      redactions: [],
      entries: [
        { ...MINE, text: "第一条合法", origin: "chat", tags: [] },
        { scope: "user", owner: "   ", text: "第二条空归属", origin: "chat", tags: [] },
      ],
    };
    expect(await importMemories({ operationId: "blank-owner-pack", store: into, pack: blankOwner }))
      .toMatchObject({ written: 1, unreadable: [1] });
    expect((await into.list(MINE)).map((one) => one.text)).toEqual(["第一条合法"]);
  });
});
