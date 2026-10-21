import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";

/**
 * 一条记录的敏感度。
 *
 * - `header-only`：整条都能进列表。
 * - `secure-body`：**正文必须加密**，头里只放能安全展示的字段。
 */
export type CollectionSensitivity = "header-only" | "secure-body";

/** 一步升级。**App 提供**——SDK 不认识「旅程」的字段含义。 */
export interface Migrator {
  readonly from: number;
  readonly to: number;
  /** 只搬头。正文在加密体里，迁移器碰不到，也不该碰。 */
  migrate(header: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
}

export interface CollectionInput {
  readonly id: string;
  /** 当前形状版本。**遇到比它新的存量记录就失败，不猜着修。** */
  readonly shapeVersion: number;
  readonly sensitivity: CollectionSensitivity;
  /** 已声明的旧→新矩阵。没声明的那一跳不会被自动想办法。 */
  readonly migrators?: readonly Migrator[];
}

export interface Collection {
  readonly ref: ExactRef<"collection">;
  readonly id: string;
  readonly shapeVersion: number;
  readonly sensitivity: CollectionSensitivity;
}

export interface RecordHeader {
  readonly id: string;
  readonly version: number;
  readonly shapeVersion: number;
  /** 能安全进列表的字段。**不含正文，不含密钥。** */
  readonly header: Readonly<Record<string, unknown>>;
  readonly hasSecureBody: boolean;
}

/** 列表里那一行读不懂。**隔离它，别让整张表列不出来。** */
export interface QuarantinedRow {
  readonly id: string;
  readonly why: string;
}

export interface ListPage {
  readonly rows: readonly RecordHeader[];
  /** 读不懂的行。它们没被修，只是被拿到一边。 */
  readonly quarantined: readonly QuarantinedRow[];
  /** 继续翻页用。**绑着当时那一版**——中间有人写过就作废。 */
  readonly cursor?: string;
}

export interface WriteInput {
  readonly id: string;
  /**
   * 这一笔操作的标识。**同一个标识同一份内容回放原结果**。
   *
   * 不给就不幂等：每次都是新的一笔。写路径上重发是常事（网络抖动、
   * 用户手抖点两下），而重发一次创建就成了两行。
   */
  readonly operationId?: string;
  /** `0` 表示「必须还不存在」。其余表示「必须正好是这一版」。 */
  readonly expectedVersion: number;
  readonly header: Readonly<Record<string, unknown>>;
  /** 敏感正文。给了就必须加密落盘；加密不可用则**整次提交失败**。 */
  readonly body?: Uint8Array;
}

export interface AppDataCollection {
  readonly info: Collection;
  create(input: Omit<WriteInput, "expectedVersion">): Promise<RecordHeader>;
  update(input: WriteInput): Promise<RecordHeader>;
  get(id: string): Promise<RecordHeader | undefined>;
  /** 读加密正文。密钥不可用就失败，不返回半截。 */
  readBody(id: string): Promise<Uint8Array>;
  /** 先墓碑。默认列表里看不见，过保留窗口再物理清除。 */
  remove(input: { readonly id: string; readonly expectedVersion: number }): Promise<RecordHeader>;
  purge(id: string): Promise<void>;
  list(input?: { readonly limit?: number; readonly cursor?: string }): Promise<ListPage>;
  /** 一批要么全成要么全不成。 */
  writeBatch(inputs: readonly WriteInput[]): Promise<readonly RecordHeader[]>;
}

/** 头里不许出现的东西。夹带一次，列表就会把它显示出来。 */
const SECRET_HINTS = ["password", "secret", "token", "apikey", "api_key", "credential", "privatekey"];

/**
 * 头的体检。
 *
 * 需求把「头夹带正文或密钥」直接算成**合同失败**——因为头是要进列表的，
 * 夹带一次就等于泄一次，而且泄在最显眼的地方。
 */
export function assertHeaderIsSafe(header: Readonly<Record<string, unknown>>): void {
  const reject = (): never => {
    throw createPrologueError(
      "APPDATA_HEADER_UNSAFE",
      "A header must contain only JSON metadata without secret fields or raw bytes.",
    );
  };
  const ancestors = new Set<object>();
  const visit = (value: unknown): void => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    if (typeof value !== "object" || value === null) return reject();
    if (ancestors.has(value)) return reject();
    const array = Array.isArray(value);
    if (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
      return reject();
    }
    ancestors.add(value);
    for (const key of Reflect.ownKeys(value)) {
      if (array && key === "length") continue;
      if (typeof key !== "string") return reject();
      const lowered = key.toLowerCase().replace(/[^a-z_]/g, "");
      if (SECRET_HINTS.some((hint) => lowered.includes(hint))) return reject();
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable) return reject();
      visit(descriptor.value);
    }
    ancestors.delete(value);
  };
  if (header === null || typeof header !== "object" || Array.isArray(header)) return reject();
  visit(header);
}

/**
 * 落盘那两把键。
 *
 * **只有这一处定义**，改写那一侧（`migrate.ts`）从这儿取。两份的话，
 * 改一处另一处就读不出来了——而这是已经落了盘的数据，读不出来不是
 * 一次报错，是一条记录突然没有形状版本。
 */
export const SHAPE_KEY = "__shapeVersion";
export const HEADER_KEY = "__header";

interface Registered {
  readonly input: CollectionInput;
  readonly ref: ExactRef<"collection">;
  /** 每次写都 +1。游标绑着它——中间有人写过，翻页就作废。 */
  epoch: number;
}

/** One admission path for single and batch writes; snapshot validated metadata before awaiting I/O. */
function checkedWrite(entry: Registered, input: WriteInput): WriteInput {
  assertHeaderIsSafe(input.header);
  if (entry.input.sensitivity === "header-only" && input.body !== undefined) {
    throw createPrologueError(
      "APPDATA_HEADER_UNSAFE",
      `Collection "${entry.input.id}" is header-only; it has no place to put an encrypted body.`,
    );
  }
  return { ...input, header: structuredClone(input.header) };
}

export interface CollectionRegistry {
  register(input: CollectionInput): Collection;
  open(id: string): AppDataCollection;
  list(): readonly Collection[];
}

export function createCollectionRegistry(deps: {
  readonly store: ScopedStorage;
  readonly mintRef: <K extends string>(kind: K, id: string) => ExactRef<K>;
}): CollectionRegistry {
  const registered = new Map<string, Registered>();

  const entryOf = (id: string): Registered => {
    const held = registered.get(id);
    if (held === undefined) {
      throw createPrologueError(
        "APPDATA_COLLECTION_NOT_FOUND",
        `Collection "${id}" is not registered; register it at startup before using it.`,
      );
    }
    return held;
  };

  /**
   * 把落盘的 metadata 读成一行。
   *
   * 读不懂就抛——调用方**隔离这一行**，而不是让整张表列不出来。
   * 比当前版本更新的结构也在这里失败：不认识就不认识，不自动猜着修。
   */
  const toRow = (
    entry: Registered,
    record: {
      id: string;
      version: number;
      metadata: Readonly<Record<string, unknown>>;
      hasSecureBody: boolean;
    },
  ): RecordHeader => {
    const shapeVersion = record.metadata[SHAPE_KEY];
    if (typeof shapeVersion !== "number" || !Number.isInteger(shapeVersion)) {
      throw createPrologueError("APPDATA_ROW_UNREADABLE", "That row has no usable shape version.");
    }
    if (shapeVersion > entry.input.shapeVersion) {
      // 比这套代码认识的还新。**fail closed**——半懂不懂地读写比读不出来更坏。
      throw createPrologueError(
        "APPDATA_SHAPE_UNKNOWN",
        `That row is shape version ${shapeVersion} but this build only knows up to ` +
          `${entry.input.shapeVersion}; it was not read and not repaired.`,
      );
    }
    const header = record.metadata[HEADER_KEY];
    if (header === null || typeof header !== "object" || Array.isArray(header)) {
      throw createPrologueError("APPDATA_ROW_UNREADABLE", "That row's header is not an object.");
    }
    return {
      id: record.id,
      version: record.version,
      shapeVersion,
      header: header as Readonly<Record<string, unknown>>,
      hasSecureBody: record.hasSecureBody,
    };
  };

  /**
   * 写路径的幂等账：操作标识 → 内容指纹 + 那一次的结果。
   *
   * 只活在进程内：这一档挡的是**同一次操作被重发**（网络抖动、
   * 用户点两下），而那都是一次会话里的事。跨重启的幂等由调用方的
   * 版本号管——`expectedVersion` 本来就答得了「这一版是不是我以为的
   * 那一版」。
   */
  const operations = new Map<string, { fingerprint: string; result: RecordHeader }>();

  /** 一笔写的内容指纹。同一个操作标识配不同内容是冲突，不是重发。 */
  const contentOf = (entry: Registered, input: WriteInput): string =>
    JSON.stringify([
      entry.input.id,
      input.id,
      input.expectedVersion,
      input.header,
      input.body === undefined ? null : [...input.body],
    ]);

  const write = async (entry: Registered, input: WriteInput): Promise<RecordHeader> => {
    input = checkedWrite(entry, input);
    if (input.operationId !== undefined) {
      const held = operations.get(input.operationId);
      if (held !== undefined) {
        if (held.fingerprint !== contentOf(entry, input)) {
          // 同一把钥匙开两扇门。**这是冲突，不是「又写一次」。**
          throw createPrologueError(
            "APPDATA_COLLECTION_CONFLICT",
            `Operation "${input.operationId}" was already used with different content.`,
          );
        }
        // 同标识同内容：**回放原结果，落盘次数为零**。
        return held.result;
      }
    }

    /*
     * **落后形状拦住改写。**
     *
     * 集合升到新形状之后，一行旧形状的内容不能当新行写回去：写进去
     * 之后它头上盖的是新形状的版本号，而里面装的是旧形状的字段——
     * 从那一刻起没有任何地方看得出它其实没升级过。
     *
     * 判据是**盘上那一行现在是什么形状**：比当前形状旧，就得先升级
     * 再改。`expectedVersion` 管的是「这一版是不是我以为的那一版」，
     * 它答不了「这一行是什么形状」。
     *
     * `expectedVersion > 0` 这一层**只是省一次读**：新建那种情况下
     * 盘上本来就没有行，读回来也是空的。不是判据。
     */
    if (input.expectedVersion > 0) {
      const current = await deps.store.get({ kind: entry.input.id, id: input.id });
      const shape = current?.metadata?.[SHAPE_KEY];
      if (typeof shape === "number" && shape < entry.input.shapeVersion) {
        throw createPrologueError(
          "APPDATA_SHAPE_STALE",
          `"${input.id}" is still at shape ${shape} while "${entry.input.id}" is at ` +
            `${entry.input.shapeVersion}; migrate it before writing to it.`,
        );
      }
    }
    // 头和加密体**一次提交**。Host 那边加密不可用就整次失败——
    // 不会留下「头在、正文没有」的悬挂让人以为对象还在。
    const record = await deps.store.commit({
      kind: entry.input.id,
      id: input.id,
      expectedVersion: input.expectedVersion,
      metadata: { [SHAPE_KEY]: entry.input.shapeVersion, [HEADER_KEY]: input.header },
      ...(input.body === undefined ? {} : { secureBody: input.body }),
    });
    entry.epoch += 1;
    const row = toRow(entry, record);
    if (input.operationId !== undefined) {
      operations.set(input.operationId, { fingerprint: contentOf(entry, input), result: row });
    }
    return row;
  };

  return {
    register(input): Collection {
      if (registered.has(input.id)) {
        throw createPrologueError(
          "APPDATA_COLLECTION_CONFLICT",
          `Collection "${input.id}" is already registered.`,
        );
      }
      if (!Number.isInteger(input.shapeVersion) || input.shapeVersion < 1) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A shape version must be a positive integer.");
      }
      const entry: Registered = { input, ref: deps.mintRef("collection", input.id), epoch: 0 };
      registered.set(input.id, entry);
      return {
        ref: entry.ref,
        id: input.id,
        shapeVersion: input.shapeVersion,
        sensitivity: input.sensitivity,
      };
    },

    list(): readonly Collection[] {
      return [...registered.values()].map((entry) => ({
        ref: entry.ref,
        id: entry.input.id,
        shapeVersion: entry.input.shapeVersion,
        sensitivity: entry.input.sensitivity,
      }));
    },

    open(id): AppDataCollection {
      const entry = entryOf(id);
      return {
        info: {
          ref: entry.ref,
          id: entry.input.id,
          shapeVersion: entry.input.shapeVersion,
          sensitivity: entry.input.sensitivity,
        },

        async create(input): Promise<RecordHeader> {
          return write(entry, { ...input, expectedVersion: 0 });
        },

        async update(input): Promise<RecordHeader> {
          return write(entry, input);
        },

        async get(recordId): Promise<RecordHeader | undefined> {
          const held = await deps.store.get({ kind: entry.input.id, id: recordId });
          if (held === undefined || held.tombstoned) {
            // 墓碑对读者就是「没有」。报「已删」会泄漏它存在过。
            return undefined;
          }
          return toRow(entry, held);
        },

        async readBody(recordId): Promise<Uint8Array> {
          return deps.store.readSecure({ kind: entry.input.id, id: recordId });
        },

        async remove(input): Promise<RecordHeader> {
          const record = await deps.store.remove({
            kind: entry.input.id,
            id: input.id,
            expectedVersion: input.expectedVersion,
          });
          entry.epoch += 1;
          return {
            id: record.id,
            version: record.version,
            shapeVersion: entry.input.shapeVersion,
            header: {},
            hasSecureBody: false,
          };
        },

        async purge(recordId): Promise<void> {
          await deps.store.purge({ kind: entry.input.id, id: recordId });
          entry.epoch += 1;
        },

        async list(input = {}): Promise<ListPage> {
          // 游标绑着写代数。中间有人写过就明确失败，**不把新旧行混成
          // 一份假装连续的页**。
          if (input.cursor !== undefined) {
            const [epoch, inner] = splitCursor(input.cursor);
            if (epoch !== entry.epoch) {
              throw createPrologueError(
                "APPDATA_PAGE_STALE",
                "This collection changed while paging; start the listing again.",
              );
            }
            input = { ...input, cursor: inner };
          }
          const page = await deps.store.list({
            kind: entry.input.id,
            ...(input.limit === undefined ? {} : { limit: input.limit }),
            ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
          });
          const rows: RecordHeader[] = [];
          const quarantined: QuarantinedRow[] = [];
          for (const record of page.records) {
            if (record.tombstoned) {
              // 墓碑默认不进列表。
              continue;
            }
            try {
              rows.push(toRow(entry, record));
            } catch (error) {
              // **一行读不懂不该让整张表列不出来。**记下来，放到一边。
              quarantined.push({
                id: record.id,
                why: (error as { message?: string }).message ?? "unreadable",
              });
            }
          }
          return {
            rows,
            quarantined,
            ...(page.cursor === undefined ? {} : { cursor: `${entry.epoch}:${page.cursor}` }),
          };
        },

        async writeBatch(inputs): Promise<readonly RecordHeader[]> {
          inputs = inputs.map(input => checkedWrite(entry, input));
          // 校验全过之后才提交。**一条不合格就零变化。**
          const records = await deps.store.commitBatch(
            inputs.map((input) => ({
              kind: entry.input.id,
              id: input.id,
              expectedVersion: input.expectedVersion,
              metadata: { [SHAPE_KEY]: entry.input.shapeVersion, [HEADER_KEY]: input.header },
              ...(input.body === undefined ? {} : { secureBody: input.body }),
            })),
          );
          entry.epoch += 1;
          return records.map((record) => toRow(entry, record));
        },
      };
    },
  };
}

function splitCursor(cursor: string): [number, string] {
  const at = cursor.indexOf(":");
  if (at < 1) {
    throw createPrologueError("APPDATA_PAGE_STALE", "That cursor did not come from this collection.");
  }
  const epoch = Number.parseInt(cursor.slice(0, at), 10);
  if (!Number.isInteger(epoch)) {
    throw createPrologueError("APPDATA_PAGE_STALE", "That cursor did not come from this collection.");
  }
  return [epoch, cursor.slice(at + 1)];
}
