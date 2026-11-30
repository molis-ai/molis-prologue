import {
  createPrologueError,
  fingerprintText,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";

/**
 * 先看这套库长什么样，再决定能不能查、能不能改。
 *
 * 不拥有：查询、改写、具体驱动实现。
 *
 * 这一册的立场是「**能力真相**」：请求的驱动、方言、读写能力，对上
 * 实际具备的——**选不到就失败，不静默换一个**。净室笔记里那一条
 * 「不学静默 fallback 到随便一个 sqlite」说的就是它：换过去之后一切
 * 看起来正常，直到有人发现写进去的东西在另一个库里。
 */

/** 方言。**闭集**——驱动说自己会什么，得是这几样里的。 */
export type SqlDialect = "sqlite" | "postgres" | "mysql";

/** 一套驱动**实际**会什么。由驱动自己报，不由请求方声明。 */
export interface DriverCapabilities {
  readonly dialect: SqlDialect;
  /** 读得了吗。 */
  readonly read: boolean;
  /** 写得了吗。**只读驱动就写只读**，不能因为用户想写就假装能写。 */
  readonly write: boolean;
}

/** 一次登记要什么。 */
export interface DataSourceInput {
  readonly id: string;
  /** 精确驱动引用。**没有「随便找一个 sqlite」这回事。** */
  readonly driver: string;
  readonly dialect: SqlDialect;
  /** 这一次要读还是要写。**要不到就失败。** */
  readonly wants: { readonly read: boolean; readonly write: boolean };
  /**
   * 密钥。**只写**——这里只握引用，值从头到尾不进 JavaScript。
   *
   * SDK 不认识「这是订单库」这种产品含义，所以登记里也没有放它的
   * 地方：那属于 App 的领域词汇。
   */
  readonly credentialRef?: ExactRef<"credential">;
}

/** 能力真相回执：**要的**对上**实际给得出的**。 */
export interface CapabilityTruth {
  readonly requested: { readonly read: boolean; readonly write: boolean };
  readonly effective: { readonly read: boolean; readonly write: boolean };
}

export interface DataSource {
  readonly ref: ExactRef<"data-source">;
  readonly id: string;
  readonly driver: string;
  readonly dialect: SqlDialect;
  readonly truth: CapabilityTruth;
}

/** 一列。**只有名字和类型**——没有样本值，那是数据不是结构。 */
export interface ColumnShape {
  readonly name: string;
  readonly type: string;
  readonly nullable: boolean;
}

export interface TableShape {
  readonly name: string;
  readonly columns: readonly ColumnShape[];
}

/**
 * 一份结构快照。
 *
 * **带指纹。** 后续查询和改写都带上它——结构变了，旧游标和旧预览
 * 就该失效，而不是照着一份过期的形状继续装。
 */
export interface SchemaSnapshot {
  readonly sourceRef: ExactRef<"data-source">;
  readonly tables: readonly TableShape[];
  readonly fingerprint: string;
  /** 有几张没放下。**说出来**，不当这套库只有这么几张表。 */
  readonly dropped: number;
}

export interface InspectLimits {
  readonly maxTables: number;
  readonly maxColumnsPerTable: number;
}

export const DEFAULT_INSPECT_LIMITS: InspectLimits = {
  maxTables: 200,
  maxColumnsPerTable: 100,
};

/** 探测结果。**说得出连不连得上，说不出连的是谁。** */
export type Health =
  | { readonly state: "reachable" }
  /** 连不上。理由**已脱敏**：不含 host、账号、内部栈。 */
  | { readonly state: "unreachable"; readonly why: string }
  /**
   * 结果未知。**不自动重连**——重连可能落到一次写出上，而这一次
   * 我们连它做没做成都不知道。
   */
  | { readonly state: "unknown"; readonly why: string };

/**
 * 一个格子里能放什么。**闭集。**
 *
 * 参数和单元格用同一套：结果要经 JSON 落成资源再读回来，round-trip
 * 不回来的东西**在这里就不该存在**。`NaN` 会静默变成 `null`——那不是
 * 少了一个值，是换了一个值。二进制和时间由驱动自己渲染成这几样之一。
 */
export type QueryValue = string | number | boolean | null;

/**
 * 驱动一次吐出来的一块。
 *
 * `columns` 每块都带：**这一侧会核对它和第一块一样**——游标对外只报
 * 一份列名，第三块换了列的话那份列名就在骗人。
 */
export interface QueryBlock {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly QueryValue[])[];
  /** 还有没有后续块。 */
  readonly done: boolean;
}

/**
 * 一次只读查询要驱动做的事。
 *
 * **语句和参数分两个位置进来**——驱动这一侧也就没有「把它们拼起来」
 * 这个动作可做。`bounds` 是抄给驱动的一份上限，好让它把 `LIMIT` 推到
 * 库里去；**判超限的仍然是 SDK 这一侧**。
 */
export interface QueryRead {
  readonly statement: string;
  readonly params: readonly QueryValue[];
  readonly bounds: { readonly maxRows: number; readonly maxBytes: number; readonly maxMillis: number };
}

/**
 * 一套驱动。**App 或插件提供**，SDK 自己不带任何一个。
 *
 * 前三件是必答的：我会什么、连不连得上、结构长什么样。
 */
export interface DataSourceDriver {
  readonly name: string;
  capabilities(): DriverCapabilities;
  probe(): Promise<Health>;
  /** 读结构。**有界、可取消**由这一册管，驱动只管把它读出来。 */
  describe(): Promise<readonly TableShape[]>;
  /**
   * 跑一句参数化只读语句，**按块吐**。
   *
   * **必须跑在以只读方式打开的连接上**（SQLite 以 `readOnly` / `SQLITE_OPEN_READONLY`
   * 打开、Postgres / MySQL 用只有读权限的账号连）。语句自己关得掉的开关不算：
   * SQLite `PRAGMA query_only`、会话级 `SET … READ ONLY` 都能被下一句改回去。
   * 这一侧只按语句级形状把明显的写分到改写那条路上，不扫整句里的词；挡住漏网
   * 写语句的是这条只读连接。
   *
   * 可选：不实现就是「这套驱动查不了」，`runQuery` 当场失败而不是
   * 拿 `describe` 顶上。**取消靠不再向它要下一块**——异步迭代器停在
   * 哪里，驱动就停在哪里，不需要另发一个取消信号。
   */
  read?: (input: QueryRead) => AsyncIterable<QueryBlock>;
  /**
   * 估一下这一句会动多少行。**一行都不许真的动。**
   *
   * 可选：不实现就是「估不出来」，预览照实说未知——**未知该让人更
   * 小心，不是更放心**。`EXPLAIN` 这类是它该干的事。
   */
  explain?: (input: MutationRun) => Promise<MutationEstimate>;
  /**
   * 真的改一次。**只在批准并过完那条副作用门之后被叫到。**
   *
   * 回值只有两种：`done`（改了几行），和 `rejected`（库明确拒了，
   * **一行没动**，而且驱动确知这一点）。
   *
   * **其余一切都得抛。** 抛出来的若是库自己报的语句错（语法、约束、数据
   * 错：SQLSTATE `22` / `23` / `42` 类，或 SQLite 的 ERROR / CONSTRAINT /
   * MISMATCH / RANGE / READONLY），这一侧当「明确拒了」——那一句没生效。
   * 别的（断线、超时、认不出的错）一律当「结果未知」进对账，不当失败——
   * 把断线判成「没做成」的话，下一个人会重试，而那一次可能是第二遍。
   */
  mutate?: (input: MutationRun) => Promise<MutationEffect>;
}

/** 一次改写要驱动做的事。和只读那份一样，语句和参数分两个位置进来。 */
export interface MutationRun {
  readonly statement: string;
  readonly params: readonly QueryValue[];
  /** 提案上写的影响上限。抄给驱动，好让它自己也拦一道。 */
  readonly maxRows: number;
}

/** 预览用的估算。 */
export interface MutationEstimate {
  /** 大约几行。估不出来就不填——**别编一个数**。 */
  readonly rows?: number;
  /** 动到哪几张表。给人看的。 */
  readonly tables?: readonly string[];
}

/** 改写的回值。**只有这两种**，其余一切靠抛。 */
export type MutationEffect =
  | { readonly state: "done"; readonly rows: number; readonly returned?: QueryBlock }
  /** 库明确拒了，一行没动。**只有驱动确知这一点时才准报它。** */
  | { readonly state: "rejected"; readonly why: string };

/**
 * 报错脱敏。
 *
 * 数据库的内部错误里常有 host、账号、文件路径和整段栈——**那几样
 * 不该回给模型或界面**。和 MCP 那一份故意各写一份：那边脱的是外部
 * 服务的话，这边脱的是我们自己连的那套库。
 */
export function redactDriverError(raw: unknown): string {
  const text = typeof raw === "string" ? raw : ((raw as { message?: string })?.message ?? "");
  return text
    // 连接串里那一段：`user:pass@host:port`。
    .replace(/\b[\w.-]+:[^\s@/]+@[\w.-]+(?::\d+)?/g, "[redacted connection]")
    .replace(/\b(?:host|server|user|password|pwd|uid)\s*=\s*[^\s;,)]+/gi, "[redacted]")
    .replace(/(?:\/(?:Users|home|var|tmp|etc|opt|private)\/[^\s"']*|[A-Za-z]:\\[^\s"']*)/g, "[redacted path]")
    .split("\n")
    .filter((line) => !/^\s*at\s/.test(line))
    .join("\n")
    .slice(0, 300);
}

/** SQLSTATE 里「这一句被库拒了、没生效」的那几类：数据错、约束错、语法 / 权限错。 */
const DEFINITE_SQLSTATE_CLASSES = new Set(["22", "23", "42"]);
/** SQLite 主结果码里同样确知「这一句没生效」的那几个。 */
const DEFINITE_SQLITE_CODES = new Map<number, string>([
  [1, "SQLITE_ERROR"], [8, "SQLITE_READONLY"], [19, "SQLITE_CONSTRAINT"], [20, "SQLITE_MISMATCH"], [25, "SQLITE_RANGE"],
]);

/**
 * 驱动抛出来的是不是**库自己确知没生效**的语句错。
 *
 * 只认结构化的错误码，不看报错文本：Postgres / MySQL 驱动带的 SQLSTATE
 * （`code` 或 `sqlState`），SQLite 驱动带的结果码（`node:sqlite` 的数字
 * `errcode`、`better-sqlite3` 一类的 `SQLITE_*` 字符串）。认不出就是 `false`
 * ——那一笔照旧当结果未知去对账。
 */
export function isDefiniteStatementError(raw: unknown): boolean {
  if (raw === null || typeof raw !== "object") return false;
  const error = raw as { readonly code?: unknown; readonly sqlState?: unknown; readonly errcode?: unknown };
  for (const state of [error.sqlState, error.code]) {
    if (typeof state === "string" && /^[0-9A-Z]{5}$/.test(state) && DEFINITE_SQLSTATE_CLASSES.has(state.slice(0, 2))) return true;
  }
  if (typeof error.errcode === "number" && DEFINITE_SQLITE_CODES.has(error.errcode & 0xff)) return true;
  if (typeof error.code === "string") {
    const primary = /^SQLITE_[A-Z]+/.exec(error.code)?.[0];
    if (primary !== undefined && [...DEFINITE_SQLITE_CODES.values()].includes(primary)) return true;
  }
  return false;
}

/*
 * 结构指纹和改写提案的内容键都走 `kernel` 那条内容哈希。**不是密码学
 * 摘要**——它防的是「同一个提案被准备两遍」和「照着一份过期的形状继续
 * 装」，不是有人专门去撞它。
 *
 * 这个函数**不转出去**。它曾经定义在这一册，于是顺着这里的 `api/` 一路
 * 出到了根出口——一个 `kernel` 的通用工具从数据源的门出去，读的人会以为
 * 它是数据源的能力。搬回 `kernel` 之后那条路就是绕的，一并收掉。
 *
 * 也不从根出口另开一条：App 要判断「变没变」，比对我们给的两个指纹字符串
 * 就够了；让它自己能算，反而会诱导它去猜被指纹的那串是怎么拼的——那是内部
 * 拼法，不是合同。
 */
function fingerprintOf(tables: readonly TableShape[]): string {
  /*
   * **列的类型和可空也进指纹**，不只是表名。
   *
   * 一张表把 `id` 从 INTEGER 改成 TEXT，表名一个字没动——而照着旧形状
   * 装出来的查询会拿错类型。
   */
  return fingerprintText(
    tables
      .map((one) => `${one.name}(${one.columns.map((c) => `${c.name}:${c.type}:${c.nullable ? "?" : "!"}`).join(",")})`)
      .join("|"),
  );
}

export interface DataSourceRegistry {
  /**
   * 登记一套库。
   *
   * **能力真相在这里判**：要写而驱动只读，当场失败——不静默降成
   * 只读，也不换一个驱动。
   */
  register(input: DataSourceInput, driver: DataSourceDriver): DataSource;
  get(ref: ExactRef<"data-source">): DataSource;
  /**
   * 撤下一套库。**幂等**：没登记过或已经撤下的什么也不做。撤下之后同名可以
   * 再登记；已准备未派出的改写在执行前再核时对不上，执行次数为零。
   */
  unregister(ref: ExactRef<"data-source">): void;
  list(): readonly DataSource[];
  /** 探一下。**失败不泄漏 host、账号、内部栈。** */
  probe(ref: ExactRef<"data-source">): Promise<Health>;
  /** 读结构。**有界、可取消**，取消不留下假装完整的半份。 */
  inspect(input: {
    readonly ref: ExactRef<"data-source">;
    readonly limits?: InspectLimits;
    readonly cancelled?: () => boolean;
  }): Promise<SchemaSnapshot>;
  /**
   * 这份指纹还是当前那一份吗。
   *
   * **结构变了旧游标和旧预览就该失效**——照着一份过期的形状继续
   * 装，装出来的东西列对不上。
   */
  assertFresh(ref: ExactRef<"data-source">, fingerprint: string): void;
  /** 驱动是进程内的，**重启后必须重挂**——这里问它挂了没有。 */
  driverFor(ref: ExactRef<"data-source">): DataSourceDriver;
}

export function createDataSourceRegistry(newId: () => string): DataSourceRegistry {
  interface Held {
    readonly source: DataSource;
    readonly driver: DataSourceDriver;
    /** 最近一次读出来的结构指纹。没读过就是 `undefined`。 */
    fingerprint: string | undefined;
  }
  const held = new Map<string, Held>();

  const entryOf = (ref: ExactRef<"data-source">): Held => {
    const found = held.get(ref.id);
    if (found === undefined) {
      throw createPrologueError("DATA_SOURCE_NOT_FOUND", "That data source is not registered.");
    }
    return found;
  };

  return {
    register(input, driver): DataSource {
      /*
       * **按人给的 id 查重，按铸出来的引用存。**
       *
       * 两个键是两回事：`input.id` 是人写的名字（「同名登记两次是
       * 冲突」按它判），引用里那个是这一次铸的。用同一个的话，要么
       * 查不重、要么按引用取不到。
       */
      if ([...held.values()].some((one) => one.source.id === input.id)) {
        throw createPrologueError(
          "DATA_SOURCE_NOT_FOUND",
          `A data source called "${input.id}" is already registered; unregister it first.`,
        );
      }
      const actual = driver.capabilities();
      if (actual.dialect !== input.dialect) {
        /*
         * **方言对不上就失败，不静默换。**
         *
         * 换过去之后一切看起来正常，直到有人发现一句 Postgres 的
         * 语法在 SQLite 上意思不一样。
         */
        throw createPrologueError(
          "DATA_SOURCE_CAPABILITY_MISSING",
          `That driver speaks ${actual.dialect}, not ${input.dialect}; nothing was registered.`,
        );
      }
      const missing: string[] = [];
      if (input.wants.read && !actual.read) {
        missing.push("read");
      }
      if (input.wants.write && !actual.write) {
        /*
         * **不能因为用户想写就假装能写。**
         *
         * 假装的话，第一次改写会在驱动那一层失败——而那时人以为自己
         * 已经在写了。
         */
        missing.push("write");
      }
      if (missing.length > 0) {
        throw createPrologueError(
          "DATA_SOURCE_CAPABILITY_MISSING",
          `That driver cannot ${missing.join(" or ")}; nothing was registered and no other driver was substituted.`,
        );
      }
      const source: DataSource = {
        ref: mintRef("data-source", newId()),
        id: input.id,
        driver: input.driver,
        dialect: input.dialect,
        truth: {
          requested: { ...input.wants },
          /*
           * **实际给得出的是驱动说的那份**，不是请求的那份。
           *
           * 只写请求那份的话，回执上「能写」和真能写就是两件事了。
           */
          effective: { read: actual.read, write: actual.write },
        },
      };
      held.set(source.ref.id, { source, driver, fingerprint: undefined });
      return source;
    },

    get(ref): DataSource {
      return entryOf(ref).source;
    },

    unregister(ref): void {
      held.delete(ref.id);
    },

    list(): readonly DataSource[] {
      return Object.freeze([...held.values()].map((one) => one.source));
    },

    async probe(ref): Promise<Health> {
      const entry = entryOf(ref);
      try {
        return await entry.driver.probe();
      } catch (error) {
        /*
         * 驱动自己抛了——**结果未知，不是「连不上」**。
         *
         * 判成连不上的话，上层多半会重试；而重试可能落到一次写出上，
         * 那一次我们连它做没做成都不知道。
         */
        return { state: "unknown", why: redactDriverError(error) };
      }
    },

    async inspect({ ref, limits, cancelled }): Promise<SchemaSnapshot> {
      const entry = entryOf(ref);
      const bounds = limits ?? DEFAULT_INSPECT_LIMITS;
      if (cancelled?.() === true) {
        throw createPrologueError("DATA_SOURCE_INSPECT_FAILED", "That inspection was cancelled.");
      }
      let all: readonly TableShape[];
      try {
        all = await entry.driver.describe();
      } catch (error) {
        throw createPrologueError(
          "DATA_SOURCE_INSPECT_FAILED",
          `Reading that schema failed: ${redactDriverError(error)}`,
        );
      }
      if (cancelled?.() === true) {
        /*
         * **取消不留下假装完整的半份。**
         *
         * 读完了才取消的话，那份结构其实是完整的——但人点了取消，
         * 交出去等于当没看见。
         */
        throw createPrologueError("DATA_SOURCE_INSPECT_FAILED", "That inspection was cancelled.");
      }
      const tables = all.slice(0, bounds.maxTables).map((one) => ({
        name: one.name,
        columns: Object.freeze(one.columns.slice(0, bounds.maxColumnsPerTable)),
      }));
      const snapshot: SchemaSnapshot = {
        sourceRef: entry.source.ref,
        tables: Object.freeze(tables),
        fingerprint: fingerprintOf(tables),
        // **说出来**，不当这套库只有这么几张表。
        dropped: Math.max(0, all.length - tables.length),
      };
      entry.fingerprint = snapshot.fingerprint;
      return snapshot;
    },

    assertFresh(ref, fingerprint): void {
      const entry = entryOf(ref);
      if (entry.fingerprint === undefined) {
        throw createPrologueError(
          "DATA_SOURCE_SCHEMA_DRIFTED",
          "That data source has not been inspected yet; there is no schema to check against.",
        );
      }
      if (entry.fingerprint !== fingerprint) {
        throw createPrologueError(
          "DATA_SOURCE_SCHEMA_DRIFTED",
          "That schema changed since this cursor or preview was made; it cannot be used.",
        );
      }
    },

    driverFor(ref): DataSourceDriver {
      return entryOf(ref).driver;
    },
  };
}
