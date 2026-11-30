import { describe, expect, it } from "vitest";
import { DEFAULT_INSPECT_LIMITS, redactDriverError, type DataSourceDriver, type DriverCapabilities, type Health, type PrologueError, type TableShape } from "../src/index.js";
import { createDataSourceRegistry } from "../src/experimental.js";

const TABLES: readonly TableShape[] = [
  {
    name: "orders",
    columns: [
      { name: "id", type: "INTEGER", nullable: false },
      { name: "total", type: "REAL", nullable: true },
    ],
  },
  { name: "customers", columns: [{ name: "id", type: "INTEGER", nullable: false }] },
];

function driver(over: Partial<{
  caps: Partial<DriverCapabilities>;
  health: Health;
  tables: readonly TableShape[];
  describeThrows: unknown;
  probeThrows: unknown;
}> = {}): DataSourceDriver {
  return {
    name: "notes-sqlite",
    capabilities: () => ({ dialect: "sqlite", read: true, write: false, ...over.caps }),
    probe: async () => {
      if (over.probeThrows !== undefined) throw over.probeThrows;
      return over.health ?? { state: "reachable" };
    },
    describe: async () => {
      if (over.describeThrows !== undefined) throw over.describeThrows;
      return over.tables ?? TABLES;
    },
  };
}

let seq = 0;
const registry = () => createDataSourceRegistry(() => `ds-${(seq += 1)}`);

const READ_ONLY = {
  id: "shop",
  driver: "notes-sqlite",
  dialect: "sqlite" as const,
  wants: { read: true, write: false },
};

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("能力真相：要不到就失败", () => {
  it("**要读、驱动读得了 → 登记得上,回执两边都写**", () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    expect(source.truth.requested).toEqual({ read: true, write: false });
    // **实际那份是驱动说的**，不是请求那份的回声。
    expect(source.truth.effective).toEqual({ read: true, write: false });
  });

  it("**要写、驱动只读 → 当场失败**", () => {
    /*
     * 不能因为用户想写就假装能写：假装的话第一次改写会在驱动那一层
     * 失败——而那时人以为自己已经在写了。
     */
    const one = registry();
    const error = fail(() =>
      one.register({ ...READ_ONLY, wants: { read: true, write: true } }, driver()),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
    expect(error.message).toContain("write");
    expect(one.list()).toEqual([]);
  });

  it("**不静默换一个驱动**", () => {
    // 净室笔记那一条：不学 fallback 到「随便一个 sqlite」。
    const one = registry();
    const error = fail(() =>
      one.register({ ...READ_ONLY, wants: { read: true, write: true } }, driver()),
    );
    expect(error.message).toContain("no other driver was substituted");
  });

  it("**要读、驱动连读都不行 → 也失败**", () => {
    const one = registry();
    const error = fail(() => one.register(READ_ONLY, driver({ caps: { read: false } })));
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
    expect(error.message).toContain("read");
    expect(one.list()).toEqual([]);
  });

  it("**方言对不上也失败**", () => {
    /*
     * 换过去之后一切看起来正常，直到有人发现一句 Postgres 的语法在
     * SQLite 上意思不一样。
     */
    const one = registry();
    const error = fail(() =>
      one.register({ ...READ_ONLY, dialect: "postgres" }, driver()),
    );
    expect(error.code).toBe("DATA_SOURCE_CAPABILITY_MISSING");
    expect(error.message).toContain("sqlite");
  });

  it("**驱动写得了,那实际那份就写「写得了」**", () => {
    // 即使这一次只要读——回执说的是「这套驱动会什么」。
    const one = registry();
    const source = one.register(READ_ONLY, driver({ caps: { write: true } }));
    expect(source.truth.requested.write).toBe(false);
    expect(source.truth.effective.write).toBe(true);
  });

  it("**登记里没有放产品含义的地方**", () => {
    /*
     * SDK 不认识「这是订单库」这种事——那属于 App 的领域词汇。
     */
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    expect(Object.keys(source).sort()).toEqual([
      "dialect",
      "driver",
      "id",
      "ref",
      "truth",
    ]);
  });

  it("同名登记两次是冲突", () => {
    const one = registry();
    one.register(READ_ONLY, driver());
    expect(fail(() => one.register(READ_ONLY, driver())).code).toBe("DATA_SOURCE_NOT_FOUND");
  });
});

describe("撤下", () => {
  it("**撤下之后查不到、同名可以再登记；再撤一次什么也不做**", () => {
    const sources = registry();
    const first = sources.register(READ_ONLY, driver());
    sources.unregister(first.ref);
    expect(sources.list()).toEqual([]);
    expect(() => sources.get(first.ref)).toThrowError(expect.objectContaining({ code: "DATA_SOURCE_NOT_FOUND" }));
    sources.unregister(first.ref);
    const again = sources.register(READ_ONLY, driver());
    expect(sources.list().map((one) => one.ref.id)).toEqual([again.ref.id]);
  });
});

describe("健康探测不泄露", () => {
  it("**连得上就说连得上**", async () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    expect(await one.probe(source.ref)).toEqual({ state: "reachable" });
  });

  it("**驱动自己抛了是「结果未知」,不是「连不上」**", async () => {
    /*
     * 判成连不上的话，上层多半会重试；而重试可能落到一次写出上，
     * 那一次我们连它做没做成都不知道。
     */
    const one = registry();
    const source = one.register(READ_ONLY, driver({ probeThrows: new Error("socket hang up") }));
    const health = await one.probe(source.ref);
    expect(health.state).toBe("unknown");
  });

  it("**理由里没有 host、账号、路径、栈**", async () => {
    const one = registry();
    const source = one.register(
      READ_ONLY,
      driver({
        probeThrows: new Error(
          "connect failed for admin:hunter2@db.internal:5432 reading /Users/someone/.pgpass\n    at Socket.emit",
        ),
      }),
    );
    const health = await one.probe(source.ref);
    const why = health.state === "unknown" ? health.why : "";
    expect(why).not.toContain("hunter2");
    expect(why).not.toContain("db.internal");
    expect(why).not.toContain("/Users/someone");
    expect(why).not.toContain("at Socket.emit");
  });

  it("脱敏函数单独用得上", () => {
    expect(redactDriverError("host=db.internal;password=hunter2")).not.toContain("hunter2");
    expect(redactDriverError({ message: "user:pw@h:1" })).toContain("[redacted connection]");
  });
});

describe("结构快照", () => {
  it("**列得出表名列名类型,没有路径也没有密钥**", async () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const snapshot = await one.inspect({ ref: source.ref });
    expect(snapshot.tables.map((t) => t.name)).toEqual(["orders", "customers"]);
    expect(snapshot.tables[0]?.columns[0]).toEqual({
      name: "id",
      type: "INTEGER",
      nullable: false,
    });
    // 只有名字和类型——**没有样本值**，那是数据不是结构。
    const keys = new Set(snapshot.tables.flatMap((t) => t.columns.flatMap((c) => Object.keys(c))));
    expect([...keys].sort()).toEqual(["name", "nullable", "type"]);
  });

  it("**带指纹,而且同一份结构给同一个指纹**", async () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const a = await one.inspect({ ref: source.ref });
    const b = await one.inspect({ ref: source.ref });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint.length).toBeGreaterThan(4);
  });

  it.each([
    [
      "少一张表",
      [TABLES[0] as TableShape],
    ],
    [
      "列改了类型",
      [
        {
          name: "orders",
          columns: [
            { name: "id", type: "TEXT", nullable: false },
            { name: "total", type: "REAL", nullable: true },
          ],
        },
        TABLES[1] as TableShape,
      ],
    ],
    [
      "列改了可空",
      [
        {
          name: "orders",
          columns: [
            { name: "id", type: "INTEGER", nullable: true },
            { name: "total", type: "REAL", nullable: true },
          ],
        },
        TABLES[1] as TableShape,
      ],
    ],
    [
      "多一列",
      [
        {
          name: "orders",
          columns: [
            ...(TABLES[0] as TableShape).columns,
            { name: "note", type: "TEXT", nullable: true },
          ],
        },
        TABLES[1] as TableShape,
      ],
    ],
  ])("**%s → 指纹就变**", async (_name, tables) => {
    /*
     * 只看表名不够：一张表把 `id` 从 INTEGER 改成 TEXT，表名一个字
     * 没动，而照着旧形状装出来的查询会拿错类型。
     */
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const before = await one.inspect({ ref: source.ref });
    const moved = registry();
    const other = moved.register(READ_ONLY, driver({ tables }));
    const after = await moved.inspect({ ref: other.ref });
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("**表太多就截,而且说出来**", async () => {
    // 不当这套库只有这么几张表。
    const many = Array.from({ length: 12 }, (_, at) => ({
      name: `t${at}`,
      columns: [{ name: "id", type: "INTEGER", nullable: false }],
    }));
    const one = registry();
    const source = one.register(READ_ONLY, driver({ tables: many }));
    const snapshot = await one.inspect({
      ref: source.ref,
      limits: { maxTables: 5, maxColumnsPerTable: 10 },
    });
    expect(snapshot.tables).toHaveLength(5);
    expect(snapshot.dropped).toBe(7);
  });

  it("**开读之前取消,一次都不问驱动**", async () => {
    let asked = 0;
    const one = registry();
    const source = one.register(READ_ONLY, {
      ...driver(),
      describe: async () => {
        asked += 1;
        return TABLES;
      },
    });
    const error = await failure(() =>
      one.inspect({ ref: source.ref, cancelled: () => true }),
    );
    expect(error.code).toBe("DATA_SOURCE_INSPECT_FAILED");
    expect(asked).toBe(0);
  });

  it("**读完了才取消,那份也不交出去**", async () => {
    /*
     * 读完之后再查一次取消，是因为**读结构可能很慢**：人在中途点了
     * 取消，而驱动那一边才刚返回。这时那份结构其实是完整的——但人
     * 点了取消，交出去等于当没看见。
     */
    let at = 0;
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const error = await failure(() =>
      one.inspect({
        ref: source.ref,
        // 第一次问（读之前）放行，第二次问（读完之后）说取消。
        cancelled: () => {
          at += 1;
          return at > 1;
        },
      }),
    );
    expect(error.code).toBe("DATA_SOURCE_INSPECT_FAILED");
    expect(error.message).toContain("cancelled");
  });

  it("**读结构失败时理由也脱敏**", async () => {
    const one = registry();
    const source = one.register(
      READ_ONLY,
      driver({ describeThrows: new Error("no such file /Users/someone/db.sqlite") }),
    );
    const error = await failure(() => one.inspect({ ref: source.ref }));
    expect(error.message).not.toContain("/Users/someone");
  });

  it("默认上界够用", () => {
    expect(DEFAULT_INSPECT_LIMITS.maxTables).toBeGreaterThan(50);
  });
});

describe("结构变了，旧的就不能用", () => {
  it("**指纹对得上就放行**", async () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const snapshot = await one.inspect({ ref: source.ref });
    expect(() => one.assertFresh(source.ref, snapshot.fingerprint)).not.toThrow();
  });

  it("**没看过结构时不许拿指纹来对**", async () => {
    /*
     * 放行的话，一个随手编的指纹会「对得上」——而那时根本没有一份
     * 结构可比。
     */
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const error = fail(() => one.assertFresh(source.ref, "deadbeef"));
    expect(error.code).toBe("DATA_SOURCE_SCHEMA_DRIFTED");
    /*
     * **报的是「还没看过」，不是「变了」。**
     *
     * 后者会让人去查一个根本没发生过的结构漂移；而该做的事是先看
     * 一次结构。
     */
    expect(error.message).toContain("has not been inspected");
  });

  it("**结构漂了旧游标就失效**", async () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    const old = await one.inspect({ ref: source.ref });
    // 换一份结构再读一次：指纹跟着变。
    const moved = registry();
    const other = moved.register(READ_ONLY, driver({ tables: [TABLES[0] as TableShape] }));
    await moved.inspect({ ref: other.ref });
    const error = fail(() => moved.assertFresh(other.ref, old.fingerprint));
    expect(error.code).toBe("DATA_SOURCE_SCHEMA_DRIFTED");
    expect(error.message).toContain("cannot be used");
  });
});

describe("驱动是进程内的", () => {
  it("**取得回来**", () => {
    const one = registry();
    const source = one.register(READ_ONLY, driver());
    expect(one.driverFor(source.ref).name).toBe("notes-sqlite");
  });

  it("**没登记过的明确说不在**", () => {
    const one = registry();
    expect(
      fail(() => one.driverFor({ kind: "data-source", id: "nope", revision: 1 } as never)).code,
    ).toBe("DATA_SOURCE_NOT_FOUND");
  });
});
