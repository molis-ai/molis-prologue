import { createPrologueError } from "../../kernel/core/index.js";
import type { AppDataCollection } from "./collection.js";

/**
 * 整份集合导出、校验之后导入。
 *
 * **不迁密钥，也不迁授权根**——那两样绑这台机器和这次握手。搬得走
 * 数据，搬不走钥匙串里的密钥，也搬不走「用户点过哪个文件夹」。
 */
export const EXPORT_SCHEMA_VERSION = 1;

export interface ExportedRow {
  readonly id: string;
  readonly header: Readonly<Record<string, unknown>>;
  /** 这一行的形状版本。导入时按它判认不认得。 */
  readonly shapeVersion: number;
}

export interface CollectionExport {
  /** 写包时盖的版本戳。读包不按它拒：缺核心字段才拒，认不得的键忽略。 */
  readonly schemaVersion: number;
  readonly collectionId: string;
  readonly shapeVersion: number;
  readonly rows: readonly ExportedRow[];
  /** 因为有界而没导出的行数。**说出来**，不是悄悄截断。 */
  readonly omitted: number;
}

/** 一份包最多几行。 */
export const MAX_EXPORT_ROWS = 10_000;

/**
 * 头里不许出现的引用种类。
 *
 * 这两样**绑这台机器**：密钥在钥匙串里，授权根是用户在这台机器上点
 * 过的那个文件夹。搬过去之后它们指向的东西不存在，而包里那个 id
 * 看起来仍然像一个有效引用——那比缺了它更难查。
 */
const NEVER_EXPORTED = ["credential", "authorized-root"] as const;

const MAX_STRIP_DEPTH = 64;

function isLocalRef(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === "string" && (NEVER_EXPORTED as readonly string[]).includes(kind);
}

function stripNestedValue(value: unknown, ancestors: WeakSet<object>, depth: number): unknown {
  if (value === null || typeof value !== "object") return value;
  if (isLocalRef(value)) return undefined;
  if (depth >= MAX_STRIP_DEPTH || ancestors.has(value)) return undefined;
  if (Array.isArray(value)) {
    ancestors.add(value);
    try {
      const out: unknown[] = [];
      for (const item of value) {
        if (isLocalRef(item)) continue;
        const cleaned = stripNestedValue(item, ancestors, depth + 1);
        if (cleaned !== undefined || item === undefined) out.push(cleaned);
      }
      return Object.freeze(out);
    } finally {
      ancestors.delete(value);
    }
  }
  ancestors.add(value);
  try {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (isLocalRef(item)) continue;
      const cleaned = stripNestedValue(item, ancestors, depth + 1);
      if (cleaned !== undefined) {
        Object.defineProperty(out, key, {
          value: cleaned,
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
    }
    return Object.freeze(out);
  } finally {
    ancestors.delete(value);
  }
}

/** 递归把一行头里（含根对象、嵌套对象与数组）带着的本机绑定引用剔掉，带环与深度护栏。 */
function stripLocalRefs(
  header: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  if (isLocalRef(header)) {
    return Object.freeze({});
  }
  const cleaned = stripNestedValue(header, new WeakSet<object>(), 0);
  if (cleaned === null || typeof cleaned !== "object" || Array.isArray(cleaned)) {
    return Object.freeze({});
  }
  return cleaned as Readonly<Record<string, unknown>>;
}

/**
 * 导出一整份集合。
 *
 * **不导正文**：加密体的密钥不出这台机器，导了也读不出来——一份读不
 * 出来的密文在包里只会让人以为数据搬过去了。
 */
export async function exportCollection(input: {
  readonly collection: AppDataCollection;
  readonly maxRows?: number;
}): Promise<CollectionExport> {
  const cap = input.maxRows ?? MAX_EXPORT_ROWS;
  const rows: ExportedRow[] = [];
  let omitted = 0;
  let cursor: string | undefined;

  for (;;) {
    const page = await input.collection.list(cursor === undefined ? {} : { cursor });
    /*
     * **读不懂的那些不进包。**
     *
     * 它们在这台机器上就已经读不懂了；搬过去只会在新机器上再读不懂
     * 一次，而人会以为数据搬全了。它们留在原处，等着被修。
     */
    omitted += page.quarantined.length;
    for (const record of page.rows) {
      if (rows.length >= cap) {
        omitted += 1;
        continue;
      }
      rows.push({
        id: record.id,
        header: stripLocalRefs(record.header),
        shapeVersion: record.shapeVersion,
      });
    }
    if (page.cursor === undefined) {
      break;
    }
    cursor = page.cursor;
  }

  return Object.freeze({
    schemaVersion: EXPORT_SCHEMA_VERSION,
    collectionId: input.collection.info.id,
    shapeVersion: input.collection.info.shapeVersion,
    rows: Object.freeze(rows),
    omitted,
  });
}

export interface ImportReceipt {
  /** 落地了几行。 */
  readonly written: number;
  /** 拒掉的那些，**带路径**——不然人不知道该改哪一条。 */
  readonly rejected: readonly { readonly id: string; readonly why: string }[];
}

/**
 * 校验之后导入。
 *
 * - **宽容读取。** 不按版本戳拒；认不得的键忽略，只有核心字段（集合 id、
 *   行列表）缺失或损坏才整份拒绝。
 * - 单条形状不合**只拒那一条并报路径**，别的照常落地：一份三千行的
 *   包因为一行不合而整份退回，人得自己去找是哪一行。
 * - 逐条走集合自己的幂等写路径，**不绕过形状校验**；导入两次不产生
 *   重复行。
 */
export async function importCollection(input: {
  readonly collection: AppDataCollection;
  readonly held: CollectionExport;
  /** 幂等前缀。同一份包重放两次落地的是同一批。 */
  readonly operationPrefix: string;
}): Promise<ImportReceipt> {
  if (typeof input.held.collectionId !== "string" || !Array.isArray(input.held.rows)) {
    throw createPrologueError(
      "APPDATA_IMPORT_UNSUPPORTED",
      "That export is missing its collection id or rows. Nothing was imported.",
    );
  }
  if (input.held.collectionId !== input.collection.info.id) {
    // 往另一个集合里倒，一定是拿错了包。
    throw createPrologueError(
      "APPDATA_IMPORT_UNSUPPORTED",
      `That export is for "${input.held.collectionId}", not "${input.collection.info.id}". ` +
        "Nothing was imported.",
    );
  }

  const rejected: { id: string; why: string }[] = [];
  let written = 0;
  for (const row of input.held.rows as readonly (ExportedRow | null)[]) {
    if (row === null || typeof row !== "object") {
      // 一条坏行只跳过这一条，别的照常落地。
      rejected.push({ id: "", why: "row is not an object" });
      continue;
    }
    if (row.shapeVersion !== input.collection.info.shapeVersion) {
      // **只拒这一条。** 形状对不上的行落进去会带着错的字段。
      rejected.push({
        id: row.id,
        why: `row is shape ${row.shapeVersion}, collection is ${input.collection.info.shapeVersion}`,
      });
      continue;
    }
    try {
      // 走集合自己的写入口：**不绕过形状校验**，也拿到它的幂等。
      await input.collection.create({
        id: row.id,
        header: row.header,
        operationId: `${input.operationPrefix}:${row.id}`,
      });
      written += 1;
    } catch (error) {
      rejected.push({ id: row.id, why: (error as { safeMessage?: string }).safeMessage ?? "write failed" });
    }
  }
  return Object.freeze({ written, rejected: Object.freeze(rejected) });
}
