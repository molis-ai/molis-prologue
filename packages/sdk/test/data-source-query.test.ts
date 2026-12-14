import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createResourceStore, type ResourceStore } from "../src/resource/core/index.js";
import { DEFAULT_QUERY_LIMITS, runQuery, type DataSourceDriver, type DataSourceRegistry, type DriverCapabilities, type PrologueError, type QueryBlock, type QueryCursor, type QueryDeps, type QueryLimits, type QueryRead, type QueryValue, type SqlDialect, type TableShape } from "../src/index.js";
import { createDataSourceRegistry, readQueryBlock } from "../src/experimental.js";

const TABLES: readonly TableShape[] = [
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false },
      { name: "total", type: "REAL", nullable: true },
    ],
  },
];

/** 驱动被问了几次、被要了几块——「查询次数为零」得数得出来。 */
interface Spy {
  /** `read` 被叫了几次。 */
  reads: number;
  /** 迭代器被推进了几次（= 驱动真的去拉了几块）。 */
  pulls: number;
  /** 每次收到的请求。 */
  seen: QueryRead[];
}

function blocksOf(count: number, rowsEach: number, columns: readonly string[]): QueryBlock[] {
  return Array.from({ length: count }, (_unused, at) => ({
    columns,
    rows: Array.from({ length: rowsEach }, (_x, row) => [at * rowsEach + row, "x"] as readonly QueryValue[]),
    done: at === count - 1,
  }));
}

function driver(over: Partial<{
  caps: Partial<DriverCapabilities>;
  tables: readonly TableShape[];
  blocks: readonly QueryBlock[];
  readThrows: unknown;
  throwsAtBlock: number;
  noRead: boolean;
  spy: Spy;
}> = {}): DataSourceDriver {
  const spy = over.spy;
  const base: DataSourceDriver = {
    name: "notes-sqlite",
    capabilities: () => ({ dialect: "sqlite", read: true, write: false, ...over.caps }),
    probe: async () => ({ state: "reachable" }),
    describe: async () => over.tables ?? TABLES,
  };
  if (over.noRead === true) {
    return base;
  }
  return {
    ...base,
    read(input: QueryRead) {
      if (spy !== undefined) {
        spy.reads += 1;
        spy.seen.push(input);
      }
      if (over.readThrows !== undefined) {
        throw over.readThrows;
      }
      const all = over.blocks ?? blocksOf(1, 2, ["id", "total"]);
      return (async function* stream() {
        for (let at = 0; at < all.length; at += 1) {
          if (spy !== undefined) {
            spy.pulls += 1;
          }
          if (over.throwsAtBlock === at) {
            throw new Error("connection to postgres://bob:hunter2@db.internal:5432 dropped");
          }
          yield all[at] as QueryBlock;
        }
      })();
    },
  };
}

function bench(over: Partial<{
  dialect: SqlDialect;
  driver: DataSourceDriver;
  clock: () => Promise<number>;
}> = {}): { registry: DataSourceRegistry; store: ResourceStore; deps: QueryDeps } {
  let ids = 0;
  const registry = createDataSourceRegistry(() => `ds-${(ids += 1)}`);
  let rs = 0;
  const store = createResourceStore(() => `r-${(rs += 1)}`);
  let ticks = 0;
  return {
    registry,
    store,
    deps: {
      registry,
      store,
      newId: () => `q-${(ids += 1)}`,
      now: over.clock ?? (async () => (ticks += 1)),
    },
  };
}

async function ready(over: Partial<{
  dialect: SqlDialect;
  driver: DataSourceDriver;
  clock: () => Promise<number>;
  wants: { readonly read: boolean; readonly write: boolean };
}> = {}) {
  const kit = bench(over);
  const dialect = over.dialect ?? "sqlite";
  const source = kit.registry.register(
    {
      id: "shop",
      driver: "notes-sqlite",
      dialect,
      wants: over.wants ?? { read: true, write: false },
    },
    over.driver ?? driver({ caps: { dialect } }),
  );
  const schema = await kit.registry.inspect({ ref: source.ref });
  return { ...kit, source, schema };
}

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

const ask = (over: Partial<{ statement: string; params: readonly QueryValue[]; limits: QueryLimits; cancelled: () => boolean }> = {}) => ({
  statement: over.statement ?? "SELECT id, total FROM orders WHERE total > ?",
  params: over.params ?? [10],
  ...(over.limits === undefined ? {} : { limits: over.limits }),
  ...(over.cancelled === undefined ? {} : { cancelled: over.cancelled }),
});

describe("核驱动与只读能力：要不到就一次都不问", () => {
  it("**驱动读得了 → 有界结果跑得出来**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask() });
    expect(out.state).toBe("completed");
    expect(out.cursor.rows).toBe(2);
    expect(out.cursor.columns).toEqual(["id", "total"]);
    expect(out.cursor.blocks).toHaveLength(1);
  });

  it.each([
    ["城市into", "名称", 7],
    ["城市into", "outfile", 7],
    ["💰into", "金额", 11],
    ["💰into", "outfile", 11],
  ] as const)("reads the SQLite column %s with the alias %s", async (column, alias, expected) => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("CREATE TABLE cities (城市into INTEGER, 💰into INTEGER); INSERT INTO cities VALUES (7, 11)");
      const kit = await ready({ driver: {
        ...driver(),
        async *read({ statement }) {
          const row = db.prepare(statement).get();
          const value = row?.[alias];
          if (typeof value !== "number") throw new Error("Missing city value");
          yield { columns: [alias], rows: [[value]], done: true };
        },
      } });
      const out = await runQuery(kit.deps, {
        ref: kit.source.ref, statement: `SELECT ${column} ${alias} FROM cities`, params: [],
      });
      expect(out.state).toBe("completed");
      expect(out.cursor.columns).toEqual([alias]);
      expect(readQueryBlock(kit, out.cursor, 0).rows).toEqual([[expected]]);
    } finally {
      db.close();
    }
  });

  it("只给列数时 SQLite 结果按实际行数和字节发布", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      let received: QueryRead["bounds"] | undefined;
      db.exec("CREATE TABLE cities (id INTEGER); INSERT INTO cities VALUES (7), (11)");
      const kit = await ready({ driver: {
        ...driver(),
        async *read({ statement, bounds }) {
          received = bounds;
          const rows = db.prepare(statement).all().map(row => [Number(row.id)]);
          yield { columns: ["id"], rows, done: true };
        },
      } });
      const out = await runQuery(kit.deps, {
        ref: kit.source.ref, statement: "SELECT id FROM cities ORDER BY id", params: [], limits: { maxColumns: 1 },
      });
      expect(out).toMatchObject({ state: "completed", cursor: { rows: 2 } });
      expect(out).not.toHaveProperty("truncated");
      expect(received).toEqual({ maxRows: Infinity, maxBytes: Infinity, maxMillis: Infinity });
      expect(readQueryBlock(kit, out.cursor, 0).rows).toEqual([[7], [11]]);
    } finally { db.close(); }
  });

  it("无效额度和零行都不查询，零行保留截断语义", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const request = { ...ask(), ref: kit.source.ref };
    for (const limits of [{ maxMillis: NaN }, { maxBytes: -1 }, { maxRows: 0.5 }, { maxColumns: -Infinity }]) {
      await expect(runQuery(kit.deps, { ...request, limits })).rejects.toMatchObject({ code: "DATA_SOURCE_STATEMENT_INVALID" });
    }
    expect(await runQuery(kit.deps, { ...request, limits: { maxRows: 0 } }))
      .toMatchObject({ state: "completed", truncated: true, cursor: { rows: 0 } });
    expect(spy.reads).toBe(0);
  });

  it("**请求只读、驱动只能写 → 失败，查询次数为零**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({
      wants: { read: false, write: true },
      driver: driver({ caps: { read: false, write: true }, spy }),
    });
    const error = await failure(() =>
      runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask() }),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
    // **数出来的零**，不是「大概没跑吧」。
    expect(spy.reads).toBe(0);
  });

  it("**驱动压根没有 read → 失败，不拿 describe 顶上**", async () => {
    const kit = await ready({ driver: driver({ noRead: true }) });
    const error = await failure(() =>
      runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask() }),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
  });

  it("**没登记过的源查不了**", async () => {
    const kit = await ready();
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: { kind: "data-source", id: "nope", revision: 1 },
        fingerprint: kit.schema.fingerprint,
        ...ask(),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_NOT_FOUND");
  });
});

describe("参数化：出库之前就判", () => {
  it("**坑比参数多 → 缺参数,一次都不问驱动**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ statement: "SELECT id FROM orders WHERE total > ? AND id > ?", params: [10] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
    expect(spy.reads).toBe(0);
  });

  it("**参数比坑多 → 多出来那几个只能是已经拼进去了**", async () => {
    const kit = await ready();
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ statement: "SELECT id FROM orders WHERE total > 10", params: [10] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
  });

  it("**字面量里的问号不是坑**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders WHERE note = '?' AND total > ?", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**注释里的问号也不是坑**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders -- 要不要 ?\nWHERE total > ?", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**块注释里的分号不是语句边界**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id /* a; b */ FROM orders WHERE total > ?", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**`'it''s'` 里那个问号照样不是坑**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      /*
       * 骨架不认「两个引号是一个引号」这条规则，但**结果一样**：读成
       * 两个首尾相接的字面量，盖住的还是同一段，问号照样在里面。
       */
      ...ask({ statement: "SELECT id FROM orders WHERE note = 'it''s ?' AND total > ?", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**反引号和双引号里的问号也不是坑**——标识符照样能带怪字符", async () => {
    const kit = await ready();
    const back = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT `weird?col` FROM orders WHERE total > ?", params: [10] }),
    });
    expect(back.state).toBe("completed");
    const quoted = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: 'SELECT "weird?col" FROM orders WHERE total > ?', params: [10] }),
    });
    expect(quoted.state).toBe("completed");
  });

  it("**后面接第二条语句 → 拒,一次都不问驱动**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ statement: "SELECT id FROM orders WHERE total > ?; DROP TABLE orders", params: [10] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
    expect(spy.reads).toBe(0);
  });

  it("**只读分流按语句级形状，不扫整句里的词**：`replace()` 函数、`PRAGMA table_info`、只读 CTE 都照常送到驱动", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    for (const statement of [
      "SELECT replace(note, 'a', 'b') FROM orders WHERE total > ?",
      "PRAGMA table_info(orders)",
      "WITH recent AS (SELECT id, total AS \"update\" FROM orders) SELECT id FROM recent WHERE total > ?",
      "SELECT id, \"set\", \"do\" FROM orders WHERE total > ?",
    ]) {
      const params = statement.includes("?") ? [10] : [];
      const out = await runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask({ statement, params }) });
      expect(out.state).toBe("completed");
    }
    expect(spy.reads).toBe(4);
  });

  it("**明显的写仍分到改写那条路**：写领头、写 CTE、`PRAGMA x = y`，一次都不问驱动", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy, caps: { dialect: "postgres" } }), dialect: "postgres" });
    for (const statement of [
      "UPDATE orders SET total = 0",
      "WITH gone AS (DELETE FROM orders RETURNING id) SELECT id FROM gone",
      "WITH src AS (SELECT 1 AS id) INSERT INTO orders (id) SELECT id FROM src",
      "PRAGMA user_version = 5",
    ]) {
      const error = await failure(() => runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask({ statement, params: [] }) }));
      expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
    }
    expect(spy.reads).toBe(0);
  });

  it("**`EXPLAIN (ANALYSE …)`、带参 PRAGMA、`WITH` 主句或 CTE 体是写**：分到改写那条路，一次都不问驱动", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    for (const statement of [
      "EXPLAIN ANALYZE DELETE FROM orders",
      "EXPLAIN ANALYSE SELECT id FROM orders",
      "EXPLAIN (ANALYSE, BUFFERS) DELETE FROM orders",
      "EXPLAIN (FORMAT JSON, analyze true) SELECT 1",
      "PRAGMA journal_mode(WAL)",
      "PRAGMA main.journal_mode = DELETE",
      "PRAGMA user_version(7)",
      "PRAGMA schema_version = 1",
      "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 3) DELETE FROM orders WHERE id IN (SELECT n FROM r)",
      "WITH a AS (SELECT 1 AS id), b AS (UPDATE orders SET total = 0 RETURNING id) SELECT id FROM a",
      "WITH t AS (SELECT id, parent FROM orders) SEARCH DEPTH FIRST BY id SET ord CYCLE id SET is_cycle USING path INSERT INTO orders (id) SELECT id FROM t",
    ]) {
      const error = await failure(() => runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask({ statement, params: [] }) }));
      expect(error.code, statement).toBe("DATA_SOURCE_STATEMENT_INVALID");
    }
    expect(spy.reads).toBe(0);
  });

  it("**只读的 EXPLAIN、PRAGMA 与带 SEARCH / CYCLE 的递归 CTE 照常送到驱动**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const statements = [
      "EXPLAIN SELECT id FROM orders",
      "EXPLAIN QUERY PLAN SELECT analyze_flag FROM orders",
      "PRAGMA index_list(orders)",
      "PRAGMA main.table_xinfo(orders)",
      "PRAGMA user_version",
      "PRAGMA schema_version",
      "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 3) SEARCH BREADTH FIRST BY n SET ord SELECT n FROM r",
      "WITH r AS (SELECT id, parent FROM orders) CYCLE id SET is_cycle USING path SELECT id FROM r",
    ];
    for (const statement of statements) {
      const out = await runQuery(kit.deps, { ref: kit.source.ref, fingerprint: kit.schema.fingerprint, ...ask({ statement, params: [] }) });
      expect(out.state, statement).toBe("completed");
    }
    expect(spy.reads).toBe(statements.length);
  });

  it("**结尾那个分号不算第二条**", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders WHERE total > ? ;\n", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**带引号的参数值照样送得出去**——参数化的全部意义就在这儿", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ params: ["o'brien; DROP TABLE orders --"] }),
    });
    expect(out.state).toBe("completed");
    // **原样送到驱动**：这一侧不消毒、不转义、也不改写。
    expect(spy.seen[0]?.params).toEqual(["o'brien; DROP TABLE orders --"]);
    expect(spy.seen[0]?.statement).toBe("SELECT id, total FROM orders WHERE total > ?");
  });

  it("**参数不是标量 → 出库前失败**", async () => {
    const kit = await ready();
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ params: [{ sneaky: true } as unknown as QueryValue] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
  });

  it("**NaN 拒掉**——JSON 会把它静默变成 null,那不是少一个值是换一个值", async () => {
    const kit = await ready();
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ params: [Number.NaN] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
  });

  it("**null 和 false 是合法参数**——别被 falsy 顺手筛掉", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders WHERE note IS ? AND paid = ?", params: [null, false] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**Postgres 数的是 $n,不是问号**", async () => {
    const kit = await ready({ dialect: "postgres", driver: driver({ caps: { dialect: "postgres" } }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders WHERE total > $1 AND id > $2", params: [10, 3] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**$1 用两遍还是一个参数**", async () => {
    const kit = await ready({ dialect: "postgres", driver: driver({ caps: { dialect: "postgres" } }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ statement: "SELECT id FROM orders WHERE total > $1 OR id = $1", params: [10] }),
    });
    expect(out.state).toBe("completed");
  });

  it("**$1 跳到 $3 → 中间那个说出来,不让驱动收到一个空洞**", async () => {
    const kit = await ready({ dialect: "postgres", driver: driver({ caps: { dialect: "postgres" } }) });
    const error = await failure(() =>
      runQuery(kit.deps, {
        ref: kit.source.ref,
        fingerprint: kit.schema.fingerprint,
        ...ask({ statement: "SELECT id FROM orders WHERE total > $1 AND id = $3", params: [10, 3] }),
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_STATEMENT_INVALID");
    expect(error.message).toContain("$2");
  });
});

describe("上限：行和字节到顶就截断，列和时间超了失败", () => {
  const tight = (over: Partial<QueryLimits>): QueryLimits => ({ ...DEFAULT_QUERY_LIMITS, ...over });

  it("**行超限 → 截在上限、标 truncated,不当失败也不冒充整表**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ blocks: blocksOf(4, 3, ["id", "total"]), spy }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxRows: 7 }) }),
    });
    expect(out).toMatchObject({ state: "completed", truncated: true });
    // 前两块整块发布（六行），第三块只发布塞得下的那一行。
    expect(out.cursor.rows).toBe(7);
    expect(out.cursor.blocks).toHaveLength(3);
    expect(readQueryBlock(kit, out.cursor, 2).rows).toEqual([[6, "x"]]);
    // 截断那一块拉过了，**第四块没有**。
    expect(spy.pulls).toBe(3);
  });

  it("**列超限 → 第一块就判,不发布任何一块**", async () => {
    const wide = Array.from({ length: 5 }, (_x, at) => `c${String(at)}`);
    const kit = await ready({ driver: driver({ blocks: blocksOf(2, 1, wide) }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxColumns: 4 }) }),
    });
    expect(out.state).toBe("failed");
    expect(out.state === "failed" ? out.failure : undefined).toBe("column-limit");
    expect(out.cursor.blocks).toHaveLength(0);
  });

  it("**字节超限 → 截到塞得下的行、标 truncated,已发布的块留着**", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(3, 2, ["id", "total"]) }) });
    const one = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxBytes: 10_000 }) }),
    });
    const whole = one.state === "completed" ? one.cursor.rows : -1;
    expect(whole).toBe(6);

    const kit2 = await ready({ driver: driver({ blocks: blocksOf(3, 2, ["id", "total"]) }) });
    const out = await runQuery(kit2.deps, {
      ref: kit2.source.ref,
      fingerprint: kit2.schema.fingerprint,
      ...ask({ limits: tight({ maxBytes: 60 }) }),
    });
    expect(out).toMatchObject({ state: "completed", truncated: true });
    expect(out.cursor.rows).toBeGreaterThan(0);
    expect(out.cursor.rows).toBeLessThan(6);
    // 截出来的那几块加起来不超字节上限。
    const published = out.cursor.blocks.map((_ref, at) => JSON.stringify(readQueryBlock(kit2, out.cursor, at)).length);
    expect(published.reduce((sum, one) => sum + one, 0)).toBeLessThanOrEqual(60);
  });

  it("**超时 → 在向驱动要下一块之前失败**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    let tick = 0;
    const kit = await ready({
      driver: driver({ blocks: blocksOf(5, 1, ["id", "total"]), spy }),
      clock: async () => (tick += 200),
    });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxMillis: 150 }) }),
    });
    expect(out.state).toBe("failed");
    expect(out.state === "failed" ? out.failure : undefined).toBe("time-limit");
    // 起点一次、第一块之后一次已经过了 200ms——**第二块没拉**。
    expect(spy.pulls).toBe(1);
    expect(out.cursor.blocks).toHaveLength(1);
  });

  it("**正好压线不算超**", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(2, 3, ["id", "total"]) }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxRows: 6 }) }),
    });
    expect(out.state).toBe("completed");
    expect(out.state === "completed" ? out.truncated : "?").toBeUndefined();
    expect(out.cursor.rows).toBe(6);
  });

  it("**驱动说 done 就到此为止**,不再往下要", async () => {
    /*
     * 五块里第二块写着 `done`。真让它跑过去的话，一个「说完了但迭代器
     * 不结束」的驱动会把这个循环卡在那儿——而它本来该在第二块就停。
     */
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const said = blocksOf(5, 2, ["id", "total"]).map((one, at) => ({ ...one, done: at === 1 }));
    const kit = await ready({ driver: driver({ blocks: said, spy }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.state).toBe("completed");
    expect(spy.pulls).toBe(2);
    expect(out.cursor.rows).toBe(4);
  });

  it("**上限抄一份给驱动**——它能把 LIMIT 推到库里", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ limits: tight({ maxRows: 9 }) }),
    });
    expect(spy.seen[0]?.bounds.maxRows).toBe(9);
  });
});

describe("取消：已到块可读，未到块不算成功", () => {
  it("**跑之前取消 → 一次都不问驱动**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ cancelled: () => true }),
    });
    expect(out.state).toBe("cancelled");
    expect(spy.reads).toBe(0);
    expect(out.cursor.blocks).toHaveLength(0);
  });

  it("**跑到一半取消 → 不再向驱动要下一块**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    let published = 0;
    const kit = await ready({
      driver: driver({ blocks: blocksOf(5, 2, ["id", "total"]), spy }),
      clock: async () => (published = spy.pulls),
    });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      // 到了三块就按取消。
      ...ask({ cancelled: () => published >= 3 }),
    });
    expect(out.state).toBe("cancelled");
    // 五块的结果只拉了三块——**第四块一次都没要**。
    expect(spy.pulls).toBe(3);
    expect(out.cursor.blocks).toHaveLength(3);
  });

  it("**取消之后,已经到的块照样读得出来**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    let published = 0;
    const kit = await ready({
      driver: driver({ blocks: blocksOf(5, 2, ["id", "total"]), spy }),
      clock: async () => (published = spy.pulls),
    });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ cancelled: () => published >= 2 }),
    });
    expect(out.state).toBe("cancelled");
    const block = readQueryBlock(kit, out.cursor, 1);
    expect(block.columns).toEqual(["id", "total"]);
    expect(block.rows).toEqual([[2, "x"], [3, "x"]]);
  });

  it("**取消不是成功**——半份不许冒充整表", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    let published = 0;
    const kit = await ready({
      driver: driver({ blocks: blocksOf(5, 2, ["id", "total"]), spy }),
      clock: async () => (published = spy.pulls),
    });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask({ cancelled: () => published >= 2 }),
    });
    expect(out.state).not.toBe("completed");
    // 游标只报**已发布**的行数，不报「这条语句本来有多少行」。
    expect(out.cursor.rows).toBe(4);
  });
});

describe("结果落进资源：界面只拿引用和游标", () => {
  it("**一块一份资源,按游标读得回来**", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(3, 2, ["id", "total"]) }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.cursor.blocks).toHaveLength(3);
    expect(readQueryBlock(kit, out.cursor, 0).rows).toEqual([[0, "x"], [1, "x"]]);
    expect(readQueryBlock(kit, out.cursor, 2).rows).toEqual([[4, "x"], [5, "x"]]);
  });

  it("**游标里没有活句柄**——整条能 JSON 走一圈再用", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(2, 2, ["id", "total"]) }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    const restarted = JSON.parse(JSON.stringify(out.cursor)) as QueryCursor;
    expect(restarted).toEqual(out.cursor);
    expect(readQueryBlock(kit, restarted, 0).rows).toEqual([[0, "x"], [1, "x"]]);
  });

  it("**指不到的块明确失败**,不是空结果", async () => {
    const kit = await ready();
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(fail(() => readQueryBlock(kit, out.cursor, 9)).code).toBe("DATA_SOURCE_CURSOR_INVALID");
  });

  it("**大块要分几次才读得完,读回来还是那一块**", async () => {
    const wide = Array.from({ length: 40 }, (_x, at) => `c${String(at)}`);
    const fat: QueryBlock = {
      columns: wide,
      rows: Array.from({ length: 400 }, () => wide.map(() => "0123456789") as readonly QueryValue[]),
      done: true,
    };
    const kit = await ready({ driver: driver({ blocks: [fat] }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.state).toBe("completed");
    const back = readQueryBlock(kit, out.cursor, 0);
    // 一块 > 64KB：`store.read` 一次给不完，**得循环到 done**。
    expect(back.rows).toHaveLength(400);
    expect(back.rows[399]).toEqual(fat.rows[399]);
  });
});

describe("结构：不强制先看，绑了指纹才核；已物化的游标不作废", () => {
  it("**没看过结构也能直接查**——不带指纹就不核结构", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = bench();
    const source = kit.registry.register(
      { id: "shop", driver: "notes-sqlite", dialect: "sqlite", wants: { read: true, write: false } },
      driver({ spy }),
    );
    const out = await runQuery(kit.deps, { ref: source.ref, ...ask() });
    expect(out.state).toBe("completed");
    expect(spy.reads).toBe(1);
  });

  it("**带了指纹而没看过结构 → 失败**", async () => {
    const kit = bench();
    const source = kit.registry.register(
      { id: "shop", driver: "notes-sqlite", dialect: "sqlite", wants: { read: true, write: false } },
      driver(),
    );
    const error = await failure(() =>
      runQuery(kit.deps, { ref: source.ref, fingerprint: "deadbeef", ...ask() }),
    );
    expect(error.code).toBe("DATA_SOURCE_SCHEMA_DRIFTED");
  });

  it("**指纹对不上就不跑**", async () => {
    const spy: Spy = { reads: 0, pulls: 0, seen: [] };
    const kit = await ready({ driver: driver({ spy }) });
    const error = await failure(() =>
      runQuery(kit.deps, { ref: kit.source.ref, fingerprint: "00000000", ...ask() }),
    );
    expect(error.code).toBe("DATA_SOURCE_SCHEMA_DRIFTED");
    expect(spy.reads).toBe(0);
  });

  it("**结构变了,已发布的块照样读得出来**——那是物化好的快照", async () => {
    let tables: readonly TableShape[] = TABLES;
    const kit = bench();
    const source = kit.registry.register(
      { id: "shop", driver: "notes-sqlite", dialect: "sqlite", wants: { read: true, write: false } },
      { ...driver(), describe: async () => tables },
    );
    const schema = await kit.registry.inspect({ ref: source.ref });
    const out = await runQuery(kit.deps, { ref: source.ref, fingerprint: schema.fingerprint, ...ask() });
    expect(readQueryBlock(kit, out.cursor, 0).columns).toEqual(["id", "total"]);

    // 有人加了一列。
    tables = [{ name: "orders", columns: [...TABLES[0]!.columns, { name: "note", type: "TEXT", nullable: true }] }];
    await kit.registry.inspect({ ref: source.ref });
    expect(readQueryBlock(kit, out.cursor, 0).columns).toEqual(["id", "total"]);
  });
});

describe("驱动出事：说得出失败，说不出连的是谁", () => {
  it("**驱动中途炸了 → 失败,已发布的块留着**", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(4, 2, ["id", "total"]), throwsAtBlock: 2 }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.state).toBe("failed");
    expect(out.state === "failed" ? out.failure : undefined).toBe("driver");
    expect(out.cursor.blocks).toHaveLength(2);
    expect(readQueryBlock(kit, out.cursor, 1).rows).toEqual([[2, "x"], [3, "x"]]);
  });

  it("**报错脱敏**：连接串不回给上层", async () => {
    const kit = await ready({ driver: driver({ blocks: blocksOf(2, 1, ["id", "total"]), throwsAtBlock: 0 }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    const why = out.state === "failed" ? out.why : "";
    expect(why).not.toContain("hunter2");
    expect(why).not.toContain("db.internal");
    expect(why).toContain("[redacted connection]");
  });

  it("**驱动中途换列 → 失败**,游标只报得了一份列名", async () => {
    const kit = await ready({
      driver: driver({
        blocks: [
          { columns: ["id", "total"], rows: [[1, 2]], done: false },
          { columns: ["id", "note"], rows: [[1, "x"]], done: true },
        ],
      }),
    });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.state).toBe("failed");
    expect(out.state === "failed" ? out.failure : undefined).toBe("driver");
    expect(out.cursor.columns).toEqual(["id", "total"]);
  });

  it("**`read` 当场抛也是失败,不是崩出去**", async () => {
    const kit = await ready({ driver: driver({ readThrows: new Error("driver is not wired") }) });
    const out = await runQuery(kit.deps, {
      ref: kit.source.ref,
      fingerprint: kit.schema.fingerprint,
      ...ask(),
    });
    expect(out.state).toBe("failed");
    expect(out.state === "failed" ? out.failure : undefined).toBe("driver");
  });
});

it("取时前固定查询值，恰满一块不再请求下一块", async () => {
  const spy: Spy = { reads: 0, pulls: 0, seen: [] };
  const wait = Promise.withResolvers<number>();
  const kit = await ready({ driver: driver({ blocks: blocksOf(3, 2, ["id", "total"]), spy }), clock: () => wait.promise });
  const limits = { ...DEFAULT_QUERY_LIMITS, maxRows: 2 };
  const params = [123];
  const request = { ref: { ...kit.source.ref }, fingerprint: kit.schema.fingerprint, ...ask({ params, limits }) };
  const pending = runQuery(kit.deps, request);
  request.statement = "SELECT id FROM orders";
  request.ref.id = "changed";
  params[0] = 0;
  limits.maxRows = 10;
  wait.resolve(0);
  expect(await pending).toMatchObject({ state: "completed", truncated: true, cursor: { rows: 2, sourceRef: kit.source.ref } });
  expect(spy.pulls).toBe(1);
  expect(spy.seen[0]).toMatchObject({ statement: ask().statement, params: [123], bounds: { maxRows: 2 } });
});

it.each(["unregister", "cancel", "zero"])("取时阶段停止 %s 不执行", async (reason) => {
  const spy: Spy = { reads: 0, pulls: 0, seen: [] };
  const kit = await ready({ driver: driver({ spy }) });
  let stop = false;
  const pending = runQuery(kit.deps, {
    ref: kit.source.ref, ...ask({ cancelled: () => stop, limits: { ...DEFAULT_QUERY_LIMITS, maxRows: reason === "zero" ? 0 : 20 } }),
  });
  if (reason === "unregister") {
    kit.registry.unregister(kit.source.ref);
    await expect(pending).rejects.toMatchObject({ code: "DATA_SOURCE_NOT_FOUND" });
  } else {
    stop = reason === "cancel";
    expect(await pending).toMatchObject({ state: stop ? "cancelled" : "completed", cursor: { rows: 0 } });
  }
  expect(spy.reads).toBe(0);
});

it("驱动交付时已取消的块不发布", async () => {
  const spy: Spy = { reads: 0, pulls: 0, seen: [] };
  const kit = await ready({ driver: driver({ blocks: blocksOf(1, 2, ["id", "total"]), spy }) });
  const result = await runQuery(kit.deps, { ref: kit.source.ref, ...ask({ cancelled: () => spy.pulls > 0 }) });
  expect(result).toMatchObject({ state: "cancelled", cursor: { rows: 0, blocks: [] } });
});

it.each([1, 2])("末块耗时超限也不报成功，最多 %d 条", async (maxRows) => {
  let tick = 0;
  const kit = await ready({ driver: driver({ blocks: blocksOf(1, 2, ["id", "total"]) }), clock: async () => (tick += 100) });
  const result = await runQuery(kit.deps, {
    ref: kit.source.ref, ...ask({ limits: { ...DEFAULT_QUERY_LIMITS, maxRows, maxMillis: 50 } }),
  });
  expect(result).toMatchObject({ state: "failed", failure: "time-limit", cursor: { rows: maxRows } });
  expect(readQueryBlock(kit, result.cursor, 0).rows).toHaveLength(maxRows);
});

it("未指定查询额度时第 10001 条仍能读回", async () => {
  const kit = await ready({ driver: driver({ blocks: blocksOf(11, 1000, ["id", "total"]) }) });
  const result = await runQuery(kit.deps, { ref: kit.source.ref, ...ask() });
  expect(result).toMatchObject({ state: "completed", cursor: { rows: 11000 } });
  expect(readQueryBlock(kit, result.cursor, 10).rows[0]).toEqual([10000, "x"]);
});

it.each([false, true])("最后一次取数超时不报完整成功，之前有块 %s", async hasData => {
  let elapsed = 0;
  const kit = await ready({ driver: {
    ...driver(),
    async *read() {
      if (hasData) yield { columns: ["id"], rows: [[52]], done: false };
      elapsed = 200;
    },
  }, clock: async () => elapsed });
  const out = await runQuery(kit.deps, { ...ask(), ref: kit.source.ref, limits: { maxMillis: 150 } });
  expect(out).toMatchObject({ state: "failed", failure: "time-limit", cursor: { rows: hasData ? 1 : 0 } });
  if (hasData) expect(readQueryBlock(kit, out.cursor, 0).rows).toEqual([[52]]);
});
