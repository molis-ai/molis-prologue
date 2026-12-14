import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import type { EffectChain } from "../src/effect-policy/core/index.js";
import { describe, expect, it } from "vitest";
import type { AppResources } from "../src/index.js";
import { readResultBlock, type ClockReading, type DataSourceDriver, type DataSourceRegistry, type DriverCapabilities, type ExactRef, type MutationEffect, type MutationEstimate, type MutationRun, type PolicyRule, type PostureInput, type PrologueError, type QueryValue, type SqlDialect, type TableShape } from "../src/index.js";
import { createDataSourceRegistry, DATA_SOURCE_DEFAULT_RULES, prepareMutation, runMutation } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const TABLES: readonly TableShape[] = [
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false },
      { name: "state", type: "TEXT", nullable: true },
    ],
  },
];

/** 库那边真的被动过几次。「确认前库不变」得数得出来。 */
interface Book {
  /** `mutate` 被叫了几次。**这就是「执行次数」。** */
  runs: number;
  /** `explain` 被叫了几次。它不算执行。 */
  explains: number;
  seen: MutationRun[];
}

function driver(over: Partial<{
  caps: Partial<DriverCapabilities>;
  tables: readonly TableShape[];
  effect: MutationEffect;
  mutateThrows: unknown;
  estimate: MutationEstimate;
  explainThrows: unknown;
  noExplain: boolean;
  noMutate: boolean;
  book: Book;
}> = {}): DataSourceDriver {
  const book = over.book;
  const base: DataSourceDriver = {
    name: "notes-sqlite",
    capabilities: () => ({ dialect: "sqlite", read: true, write: true, ...over.caps }),
    probe: async () => ({ state: "reachable" }),
    describe: async () => over.tables ?? TABLES,
  };
  return {
    ...base,
    ...(over.noExplain === true
      ? {}
      : {
          explain: async (input: MutationRun): Promise<MutationEstimate> => {
            if (book !== undefined) {
              book.explains += 1;
            }
            if (over.explainThrows !== undefined) {
              throw over.explainThrows;
            }
            void input;
            return over.estimate ?? { rows: 3, tables: ["orders"] };
          },
        }),
    ...(over.noMutate === true
      ? {}
      : {
          mutate: async (input: MutationRun): Promise<MutationEffect> => {
            if (book !== undefined) {
              book.runs += 1;
              book.seen.push(input);
            }
            if (over.mutateThrows !== undefined) {
              throw over.mutateThrows;
            }
            return over.effect ?? { state: "done", rows: 3 };
          },
        }),
  };
}

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function ready(over: Partial<{
  dialect: SqlDialect;
  driver: DataSourceDriver;
  rules: readonly PolicyRule[];
  posture: PostureInput;
  wants: { readonly read: boolean; readonly write: boolean };
  tables: () => readonly TableShape[];
}> = {}): Promise<{
  registry: DataSourceRegistry;
  chain: EffectChain;
  store: AppResources;
  deps: { registry: DataSourceRegistry; chain: EffectChain; store: AppResources };
  source: { readonly ref: ExactRef<"data-source">; readonly id: string };
  fingerprint: string;
  now: ClockReading;
}> {
  /*
   * **用装配好的 Runtime，不是手搓一条链。**
   *
   * 栅栏的真值在 Host 那边（`DispatchAuthority`），手搓的话就只剩 JS
   * 侧那个计数器——而「同一批准重试不变成第二次执行」正是要靠落盘的
   * 那一份才成立。
   */
  const runtime = await openForInspection({
    app: APP,
    host: createMemoryHost(),
    rules: over.rules ?? DATA_SOURCE_DEFAULT_RULES,
    posture: over.posture ?? { sandbox: "workspace-write" },
  });
  let ids = 0;
  const registry = createDataSourceRegistry(() => `ds-${(ids += 1)}`);
  const base = over.driver ?? driver();
  const source = registry.register(
    {
      id: "shop",
      driver: "notes-sqlite",
      dialect: over.dialect ?? "sqlite",
      wants: over.wants ?? { read: true, write: true },
    },
    over.tables === undefined ? base : { ...base, describe: async () => over.tables!() },
  );
  const schema = await registry.inspect({ ref: source.ref });
  const deps = { registry, chain: effectOwner(runtime), store: runtime.resources };
  return {
    registry,
    chain: effectOwner(runtime),
    store: runtime.resources,
    deps,
    source,
    fingerprint: schema.fingerprint,
    now: await runtime.readClock(),
  };
}

/**
 * 重挂一套同 id 的驱动。
 *
 * 引用里那个 id 是登记时铸的，两个登记表用同一个发号器就铸出同一个
 * ——这正是「重启之后按老引用去找」的样子。
 */
async function remount(over: { write?: boolean; noMutate?: boolean; book: Book }): Promise<DataSourceRegistry> {
  let ids = 0;
  const registry = createDataSourceRegistry(() => `ds-${(ids += 1)}`);
  const write = over.write ?? true;
  const source = registry.register(
    { id: "shop", driver: "notes-sqlite", dialect: "sqlite", wants: { read: true, write } },
    driver({ caps: { write }, book: over.book, ...(over.noMutate === true ? { noMutate: true } : {}) }),
  );
  await registry.inspect({ ref: source.ref });
  return registry;
}

const ask = (over: Partial<{ statement: string; params: readonly QueryValue[]; maxRows: number }> = {}) => ({
  statement: over.statement ?? "UPDATE orders SET state = ? WHERE id = ?",
  params: over.params ?? ["archived", 7],
  maxRows: over.maxRows ?? 10,
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 人点允许 / 拒绝。走等人账那一条，回答提交后 Effect 已生效。 */
async function answer(
  chain: EffectChain,
  ref: ExactRef<"effect">,
  now: ClockReading,
  allowed: boolean,
): Promise<void> {
  const effect = chain.get(ref);
  if (effect?.pending !== undefined) {
    await chain.pendings.answer(effect.pending.ref, { kind: "effect-approval", answer: allowed ? "allow" : "deny" }, now);
  }
}

const allow = (chain: EffectChain, ref: ExactRef<"effect">, now: ClockReading): Promise<void> => {
  return answer(chain, ref, now, true);
};

describe("准备：目标库执行次数为零", () => {
  it("**准备完只是一份提案,库一行没动**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(proposal.effect.state).toBe("awaiting-approval");
    // **数出来的零。** `explain` 不算执行。
    expect(book.runs).toBe(0);
    expect(book.explains).toBe(1);
  });

  it("**要写而驱动只读 → 提案都不给,执行次数为零**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({
      wants: { read: true, write: false },
      driver: driver({ caps: { write: false }, book }),
    });
    const error = await failure(() =>
      prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() }, kit.now),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
    expect(book.runs).toBe(0);
  });

  it("**驱动没有 mutate → 准备就失败**", async () => {
    const kit = await ready({ driver: driver({ noMutate: true }) });
    const error = await failure(() =>
      prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() }, kit.now),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
  });

  it("**拼接参数 → 准备就失败,一次都不问驱动**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const error = await failure(() =>
      prepareMutation(
        kit.deps,
        {
          ref: kit.source.ref,
          fingerprint: kit.fingerprint,
          ...ask({ statement: "UPDATE orders SET state = 'archived' WHERE id = 7", params: ["archived"] }),
        },
        kit.now,
      ),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
    expect(book.runs).toBe(0);
    expect(book.explains).toBe(0);
  });

  it("**结构指纹对不上 → 准备就失败**", async () => {
    const kit = await ready();
    const error = await failure(() =>
      prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: "00000000", ...ask() }, kit.now),
    );
    expect(error.code).toBe("DATA_SOURCE_SCHEMA_DRIFTED");
  });
});

describe("预览：给人看的安全摘要，但不是批准", () => {
  it("**摘要说改哪、大概多少行、上限多少**", async () => {
    const kit = await ready();
    const { preview } = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(preview.shape).toBe("row");
    expect(preview.estimatedRows).toBe(3);
    expect(preview.tables).toEqual(["orders"]);
    expect(preview.summary).toContain("shop");
    expect(preview.summary).toContain("orders");
    expect(preview.summary).toContain("at most 10");
  });

  it("**驱动估不出来就说未知**,不编一个数", async () => {
    const kit = await ready({ driver: driver({ noExplain: true }) });
    const { preview } = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(preview.estimatedRows).toBeUndefined();
    expect(preview.summary).toContain("unknown number");
  });

  it("**`explain` 自己炸了不挡准备**——没实现 EXPLAIN 的驱动照样能改库", async () => {
    const kit = await ready({ driver: driver({ explainThrows: new Error("no EXPLAIN here") }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(proposal.preview.estimatedRows).toBeUndefined();
    expect(proposal.effect.state).toBe("awaiting-approval");
  });

  it("**没有 where 的改写说出来**——和改一行只差一个词", async () => {
    const kit = await ready();
    const { preview } = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "UPDATE orders SET state = ?", params: ["archived"] }),
      },
      kit.now,
    );
    expect(preview.touchesEveryRow).toBe(true);
    expect(preview.summary).toContain("WHERE");
  });

  it("**字面量里的 where 不算 where**", async () => {
    const kit = await ready();
    const { preview } = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "UPDATE orders SET note = 'where' ", params: [] }),
      },
      kit.now,
    );
    expect(preview.touchesEveryRow).toBe(true);
  });

  it("**预览不是批准**：准备完还在等人,库没动", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(proposal.preview.summary.length).toBeGreaterThan(0);
    // 有预览了，但没人答过——**直接派出去派不动**。
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("awaiting-approval");
    expect(book.runs).toBe(0);
  });
});

describe("过门：归「改外部」，默认询问", () => {
  it("**默认就是问一声**,不是直接放行", async () => {
    const kit = await ready();
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(proposal.decision.outcome).toBe("ask");
    expect(proposal.effect.state).toBe("awaiting-approval");
  });

  it("**drop table 危险全开也拒**", async () => {
    const kit = await ready({
      posture: { sandbox: "danger-full-access" },
    });
    const proposal = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "DROP TABLE orders", params: [] }),
      },
      kit.now,
    );
    expect(proposal.preview.shape).toBe("destructive");
    expect(proposal.decision.outcome).toBe("deny");
    expect(proposal.decision.reason).toBe("hard-deny");
    expect(proposal.effect.state).toBe("denied");
  });

  it("**分档只看领头动词**:UPSERT 是改行、照常询问,里面的 `do` / `replace()` 不把它变成破坏性", async () => {
    const kit = await ready();
    for (const statement of [
      "INSERT INTO orders (id, state) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state",
      "INSERT INTO orders (id, state) VALUES (?, ?) ON CONFLICT DO NOTHING",
      "UPDATE orders SET state = replace(?, 'x', 'y') WHERE id = ?",
    ]) {
      const proposal = await prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ statement }) }, kit.now);
      expect(proposal.preview.shape).toBe("row");
      expect(proposal.decision.outcome).toBe("ask");
    }
  });

  it("**带语句体的 CREATE 按体里最危险的动词分；EXPLAIN ANALYSE 按内句分**", async () => {
    const kit = await ready({ posture: { sandbox: "danger-full-access" } });
    for (const [statement, shape] of [
      ["CREATE EVENT purge ON SCHEDULE EVERY 1 DAY DO DROP TABLE orders", "destructive"],
      ["CREATE TRIGGER t AFTER INSERT ON orders FOR EACH ROW CALL cleanup()", "destructive"],
      ["CREATE RULE r AS ON INSERT TO orders DO INSTEAD DELETE FROM audit", "row"],
      ["CREATE PROCEDURE p() UPDATE orders SET total = 0", "row"],
      ["CREATE FUNCTION f() RETURNS int RETURN 1", "unknown"],
      ["EXPLAIN ANALYSE DELETE FROM orders", "row"],
      ["EXPLAIN ANALYZE DROP TABLE orders", "destructive"],
      ["EXPLAIN DELETE FROM orders", "unknown"],
    ] as const) {
      const proposal = await prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ statement, params: [] }) }, kit.now);
      expect(proposal.preview.shape, statement).toBe(shape);
      if (shape === "destructive") expect(proposal.decision.reason, statement).toBe("hard-deny");
    }
  });

  it("**被拒的那一笔派不出去,库不变**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({
      driver: driver({ book }),
      posture: { sandbox: "danger-full-access" },
    });
    const proposal = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "TRUNCATE TABLE orders", params: [] }),
      },
      kit.now,
    );
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("denied");
    expect(book.runs).toBe(0);
  });

  it("**分不出档的走 unknown,照样得问**——归不了类的不该被当成安全的", async () => {
    const kit = await ready();
    const proposal = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "CREATE INDEX idx ON orders (id)", params: [] }),
      },
      kit.now,
    );
    expect(proposal.preview.shape).toBe("unknown");
    expect(proposal.decision.outcome).toBe("ask");
  });

  it("**App 放行了改行,分不出档的还是得问**——归不了类的不该被当成安全的", async () => {
    /*
     * 分不出档的语句按往外送（`external_send`）算：没有规则时默认问，和改行同一档；
     * App 只放行了改行的话（`kinds` 里写的是改行那一档的标签），它照样要问。
     */
    const wide: readonly PolicyRule[] = [
      { source: "user", effect: "allow", kinds: ["external_send"], match: { what: "other", labelPrefix: "data-source:mutate:" } },
    ];
    const kit = await ready({ rules: wide });
    const row = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(row.decision.outcome).toBe("allow");

    const odd = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "CREATE INDEX idx ON orders (id)", params: [] }),
      },
      kit.now,
    );
    expect(odd.preview.shape).toBe("unknown");
    expect(odd.decision.outcome).toBe("ask");
    expect(odd.decision.reason).toBe("external-default");
  });

  it("**truncate 也是破坏性,危险全开也拒**", async () => {
    const kit = await ready({ posture: { sandbox: "danger-full-access" } });
    const proposal = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "TRUNCATE TABLE orders", params: [] }),
      },
      kit.now,
    );
    expect(proposal.preview.shape).toBe("destructive");
    expect(proposal.decision.reason).toBe("hard-deny");
  });

  it("**领头动词从骨架取**——前面加一段注释也藏不住 drop", async () => {
    const kit = await ready({ posture: { sandbox: "danger-full-access" } });
    const proposal = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        ...ask({ statement: "/* just tidying up */ DROP TABLE orders", params: [] }),
      },
      kit.now,
    );
    expect(proposal.preview.shape).toBe("destructive");
    expect(proposal.decision.reason).toBe("hard-deny");
  });

  it("**人点允许之后才动得了库**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    expect(book.runs).toBe(0);
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("completed");
    expect(receipt.rows).toBe(3);
    expect(book.runs).toBe(1);
  });

  it("**人点拒绝之后库不变**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await answer(kit.chain, proposal.effect.ref, kit.now, false);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("denied");
    expect(book.runs).toBe(0);
  });

  it("**取消尚未派出的那一笔,库不变**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await kit.chain.cancel(proposal.effect.ref);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("cancelled");
    expect(book.runs).toBe(0);
  });
});

describe("内容键：一份批准不会漂到另一笔身上", () => {
  it("**换一句语句就是另一笔**,不继承上一笔的批准", async () => {
    const kit = await ready();
    const first = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, first.effect.ref, kit.now);
    expect(kit.chain.get(first.effect.ref)?.state).toBe("authorized");

    const second = await prepareMutation(
      kit.deps,
      {
        ref: kit.source.ref,
        fingerprint: kit.fingerprint,
        // **同样的参数、同样的结构、同样的上限**——只有语句换了。
        ...ask({ statement: "UPDATE orders SET note = ? WHERE id = ?" }),
      },
      kit.now,
    );
    expect(second.effect.ref.id).not.toBe(first.effect.ref.id);
    expect(second.effect.state).toBe("awaiting-approval");
  });

  it("**换一个参数就是另一笔**——批的是「改第七行」,不是「改任意一行」", async () => {
    const kit = await ready();
    const first = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ params: ["archived", 7] }) },
      kit.now,
    );
    await allow(kit.chain, first.effect.ref, kit.now);

    const other = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ params: ["archived", 999] }) },
      kit.now,
    );
    expect(other.effect.ref.id).not.toBe(first.effect.ref.id);
    expect(other.effect.state).toBe("awaiting-approval");
  });

  it("**换一个影响上限就是另一笔**——预览上写的那个数是人看着批的", async () => {
    const kit = await ready();
    const first = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ maxRows: 10 }) },
      kit.now,
    );
    expect(first.preview.summary).toContain("at most 10");
    await allow(kit.chain, first.effect.ref, kit.now);

    const wider = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ maxRows: 100_000 }) },
      kit.now,
    );
    expect(wider.effect.ref.id).not.toBe(first.effect.ref.id);
    expect(wider.effect.state).toBe("awaiting-approval");
  });

  it("**结构变了就是另一笔**——过期的批准不能复活", async () => {
    let tables: readonly TableShape[] = TABLES;
    const kit = await ready({ tables: () => tables });
    const first = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, first.effect.ref, kit.now);

    tables = [{ name: "orders", columns: [...TABLES[0]!.columns, { name: "note", type: "TEXT", nullable: true }] }];
    const drifted = await kit.registry.inspect({ ref: kit.source.ref });
    expect(drifted.fingerprint).not.toBe(kit.fingerprint);

    const again = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: drifted.fingerprint, ...ask() },
      kit.now,
    );
    // 同一句话、同一套库，**但结构不是那一份了**——所以得重新问一次。
    expect(again.effect.ref.id).not.toBe(first.effect.ref.id);
    expect(again.effect.state).toBe("awaiting-approval");
  });
});

describe("Host / 驱动再检查：不过就执行次数为零", () => {
  it("**批准之后结构变了 → 不执行**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    let tables: readonly TableShape[] = TABLES;
    const kit = await ready({ driver: driver({ book }), tables: () => tables });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);

    // 有人在批准和执行之间加了一列。
    tables = [{ name: "orders", columns: [...TABLES[0]!.columns, { name: "note", type: "TEXT", nullable: true }] }];
    await kit.registry.inspect({ ref: kit.source.ref });

    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("failed");
    // **执行次数为零。** 再检查不过就不动手。
    expect(book.runs).toBe(0);
  });

  it("**重挂之后只剩只读 → 那一笔批过的改写也不执行**", async () => {
    /*
     * 「重启后进程内驱动必须重挂」——重挂回来的那一套可能只拿到读。
     * 批准还在链上（链是落盘的那一侧），而库那边的事实已经变了。
     */
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);

    const receipt = await runMutation(
      { ...kit.deps, registry: await remount({ write: false, book }) },
      proposal.effect.ref,
    );
    expect(receipt.state).toBe("failed");
    expect(book.runs).toBe(0);
  });

  it("**重挂之后驱动没有 mutate → 也不执行**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);

    const receipt = await runMutation(
      { ...kit.deps, registry: await remount({ noMutate: true, book }) },
      proposal.effect.ref,
    );
    expect(receipt.state).toBe("failed");
    expect(book.runs).toBe(0);
  });
});

describe("派出栅栏：同一批准重试不变成第二次执行", () => {
  it("**批准一次,派出两次 → 库只被动一次**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const first = await runMutation(kit.deps, proposal.effect.ref);
    const again = await runMutation(kit.deps, proposal.effect.ref);
    expect(first.state).toBe("completed");
    expect(again.state).toBe("completed");
    // **一次。** 第二次撞在栅栏上。
    expect(book.runs).toBe(1);
  });
});

describe("执行一次：成功、失败、结果未知", () => {
  it("**成功时参数原样送到驱动**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    await runMutation(kit.deps, proposal.effect.ref);
    expect(book.seen[0]?.statement).toBe("UPDATE orders SET state = ? WHERE id = ?");
    expect(book.seen[0]?.params).toEqual(["archived", 7]);
    expect(book.seen[0]?.maxRows).toBe(10);
  });

  it("**库明确拒了 = 失败**,不是对账", async () => {
    const kit = await ready({
      driver: driver({ effect: { state: "rejected", why: "constraint violated on orders_pkey" } }),
    });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("failed");
    expect(receipt.rows).toBeUndefined();
    expect(receipt.why).toContain("constraint violated");
  });

  it("**驱动抛出去 = 结果未知,进对账**", async () => {
    const kit = await ready({
      driver: driver({ mutateThrows: new Error("socket to postgres://bob:hunter2@db.internal:5432 closed") }),
    });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    // **不是 failed。** 判成失败的话，下一个人会重试，而那一次可能是第二遍。
    expect(receipt.state).toBe("reconcile-required");
  });

  it("**只有库确知一行没动的语句错才算失败**：Postgres 22/23/42、MySQL 42；SQLite 与 MySQL 执行中的约束错仍进对账", async () => {
    const outcome = async (dialect: SqlDialect, thrown: unknown) => {
      const kit = await ready({ dialect, driver: driver({ caps: { dialect }, mutateThrows: thrown }) });
      const statement = dialect === "postgres" ? "UPDATE orders SET state = $1 WHERE id = $2" : undefined;
      const proposal = await prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask(statement === undefined ? {} : { statement }) }, kit.now);
      await allow(kit.chain, proposal.effect.ref, kit.now);
      return (await runMutation(kit.deps, proposal.effect.ref)).state;
    };
    const coded = (message: string, fields: Record<string, unknown>) => Object.assign(new Error(message), fields);
    // Postgres 语句原子：数据、约束、语法错报出来就是整句回滚。
    expect(await outcome("postgres", coded("duplicate key value violates unique constraint", { code: "23505" }))).toBe("failed");
    expect(await outcome("postgres", coded("syntax error at or near", { code: "42601" }))).toBe("failed");
    expect(await outcome("postgres", coded("terminating connection", { code: "08006" }))).toBe("reconcile-required");
    // MySQL：解析错在执行之前；约束错可能已留下前几行（非事务表的多行 INSERT）。
    expect(await outcome("mysql", coded("You have an error in your SQL syntax", { code: "ER_PARSE_ERROR", sqlState: "42000" }))).toBe("failed");
    expect(await outcome("mysql", coded("Duplicate entry", { code: "ER_DUP_ENTRY", sqlState: "23000" }))).toBe("reconcile-required");
    // SQLite：`OR FAIL` 撞约束时前面改过的行已留下，一律结果未知。
    expect(await outcome("sqlite", coded("UNIQUE constraint failed", { code: "SQLITE_CONSTRAINT_UNIQUE" }))).toBe("reconcile-required");
    expect(await outcome("sqlite", coded("UNIQUE constraint failed", { code: "ERR_SQLITE_ERROR", errcode: 2067 }))).toBe("reconcile-required");
    expect(await outcome("sqlite", coded("read ECONNRESET", { code: "ECONNRESET" }))).toBe("reconcile-required");
  });

  it("**过程调用抛 23 类也不算「一行没动」**：`CALL` 到不了驱动，分不出档的 `EXECUTE` 抛什么都进对账、不重放", async () => {
    const coded = Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    const run = async (statement: string) => {
      const book: Book = { runs: 0, explains: 0, seen: [] };
      const kit = await ready({ dialect: "postgres", driver: driver({ caps: { dialect: "postgres" }, mutateThrows: coded, book }) });
      const proposal = await prepareMutation(kit.deps, { ref: kit.source.ref, fingerprint: kit.fingerprint, statement, params: [7], maxRows: 10 }, kit.now);
      await allow(kit.chain, proposal.effect.ref, kit.now);
      const first = await runMutation(kit.deps, proposal.effect.ref);
      await runMutation(kit.deps, proposal.effect.ref);
      return { shape: proposal.preview.shape, state: first.state, runs: book.runs };
    };
    // 存储过程可能先提交了前半段再报 23：库不是确知一行没动。CALL 归破坏性那一档，地板拒，驱动一次没叫。
    expect(await run("CALL archive_order($1)")).toEqual({ shape: "destructive", state: expect.not.stringMatching(/^completed$/), runs: 0 });
    // EXECUTE 分不出档：照样抛 23，也是结果未知、进对账，再派一次不重放。
    expect(await run("EXECUTE archive_order($1)")).toEqual({ shape: "unknown", state: "reconcile-required", runs: 1 });
    // 同一个错码出在单纯的改行语句上才是失败。
    expect((await run("UPDATE orders SET state = 'x' WHERE id = $1")).state).toBe("failed");
  });

  it("**结果未知那一笔自动重放为零**", async () => {
    const book: Book = { runs: 0, explains: 0, seen: [] };
    const kit = await ready({ driver: driver({ mutateThrows: new Error("connection reset"), book }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    await runMutation(kit.deps, proposal.effect.ref);
    await runMutation(kit.deps, proposal.effect.ref);
    await runMutation(kit.deps, proposal.effect.ref);
    // 叫三次，库只被动了那**一次**——而且它一直留在对账里。
    expect(book.runs).toBe(1);
    expect(kit.chain.get(proposal.effect.ref)?.state).toBe("reconcile-required");
    expect(kit.chain.openEffects()).toHaveLength(1);
  });

  it("**改的比提案上写的多 → 说出来,不假装没做**", async () => {
    const kit = await ready({ driver: driver({ effect: { state: "done", rows: 99 } }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ maxRows: 10 }) },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("completed");
    expect(receipt.rows).toBe(99);
    expect(receipt.overshot).toBe(true);
  });

  it("**没超上限就不报 overshot**", async () => {
    const kit = await ready();
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ maxRows: 10 }) },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    expect((await runMutation(kit.deps, proposal.effect.ref)).overshot).toBe(false);
  });

  it("**正好压到上限不算超**", async () => {
    const kit = await ready({ driver: driver({ effect: { state: "done", rows: 10 } }) });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask({ maxRows: 10 }) },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.rows).toBe(10);
    expect(receipt.overshot).toBe(false);
  });

  it("**结果未知那一笔的理由也脱敏**", async () => {
    const kit = await ready({
      driver: driver({ mutateThrows: new Error("socket to postgres://bob:hunter2@db.internal:5432 closed") }),
    });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.state).toBe("reconcile-required");
    expect(receipt.why).not.toContain("hunter2");
    expect(receipt.why).toContain("[redacted connection]");
  });
});

describe("回执：不含连接串，大结果进资源引用", () => {
  it("**报错脱敏**", async () => {
    const kit = await ready({
      driver: driver({
        effect: { state: "rejected", why: "denied for user=admin password=hunter2 at /Users/me/db.sqlite" },
      }),
    });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.why).not.toContain("hunter2");
    expect(receipt.why).not.toContain("/Users/me");
  });

  it("**带回来的行只给引用**,不给正文", async () => {
    const kit = await ready({
      driver: driver({
        effect: {
          state: "done",
          rows: 2,
          returned: { columns: ["id", "state"], rows: [[7, "archived"], [8, "archived"]], done: true },
        },
      }),
    });
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    const receipt = await runMutation(kit.deps, proposal.effect.ref);
    expect(receipt.body?.kind).toBe("resource");
    const back = readResultBlock(kit.store, receipt.body!);
    expect(back.rows).toEqual([[7, "archived"], [8, "archived"]]);
  });

  it("**没带回来的时候就是没有**,不是一份空资源", async () => {
    const kit = await ready();
    const proposal = await prepareMutation(
      kit.deps,
      { ref: kit.source.ref, fingerprint: kit.fingerprint, ...ask() },
      kit.now,
    );
    await allow(kit.chain, proposal.effect.ref, kit.now);
    expect((await runMutation(kit.deps, proposal.effect.ref)).body).toBeUndefined();
  });
});

describe("这一笔是不是这条链准备的", () => {
  it("**别处准备的引用派不出去**", async () => {
    const kit = await ready();
    const other = await ready();
    const proposal = await prepareMutation(
      other.deps,
      { ref: other.source.ref, fingerprint: other.fingerprint, ...ask() },
      kit.now,
    );
    // 同一个引用，换一条链——**两条链各有各的账**。
    const error = await failure(() => runMutation(kit.deps, proposal.effect.ref));
    expect(error.code).toBe("DATA_SOURCE_NOT_FOUND");
  });
});

it("预览和执行固定同一份提案，执行有状态的驱动方法", async () => {
  const book: Book = { runs: 0, explains: 0, seen: [] };
  const base = driver({ book });
  const original = base.mutate!;
  Object.assign(base, {
    async mutate(this: DataSourceDriver, change: MutationRun) {
      expect(this).toBe(base);
      return original.call(this, change);
    },
  });
  const kit = await ready({ driver: base });
  const params = ["archived", 7];
  const request = { ref: { ...kit.source.ref }, fingerprint: kit.fingerprint, ...ask({ params }) };
  const pending = prepareMutation(kit.deps, request, kit.now);
  request.ref.id = "changed";
  request.maxRows = 300;
  params[1] = 9;
  const proposal = await pending;
  expect(proposal.preview.summary).toContain("at most 10 ");
  expect(Object.isFrozen(proposal.preview)).toBe(true);
  await allow(kit.chain, proposal.effect.ref, kit.now);
  expect((await runMutation(kit.deps, proposal.effect.ref)).state).toBe("completed");
  expect(book.runs).toBe(1);
  expect(book.seen[0]).toMatchObject({ maxRows: 10, params: ["archived", 7] });
});
