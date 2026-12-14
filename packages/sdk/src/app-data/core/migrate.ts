import { createPrologueError, redactPublicText } from "../../kernel/core/index.js";
import { commitCollection } from "./collection-commit.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { snapshotHeader, collectionKind, HEADER_KEY, SHAPE_KEY, type Migrator } from "./collection.js";

/** 一次升级跑完之后说得清发生了什么。 */
export interface MigrateReceipt {
  readonly collectionId: string;
  readonly targetVersion: number;
  /** 真的被搬了的行。已经是新版本的不算。 */
  readonly migrated: readonly string[];
  /** 本来就是目标版本，什么也没做。**再跑一次应该全落在这里。** */
  readonly alreadyCurrent: readonly string[];
  /** 读不懂或没有声明过的升级路径。**隔离，不猜。** */
  readonly quarantined: readonly { readonly id: string; readonly why: string }[];
  /**
   * 停在了声明过的安全点。`true` 表示这一批做完了但还有剩，
   * 再叫一次接着做——**不是「一半新一半旧还说成功」**。
   */
  readonly stoppedAtSafePoint: boolean;
  readonly cursor?: string;
}



/**
 * 把一个集合升到目标版本。
 *
 * **可重复执行**：已经是目标版本的行原样跳过，所以升到一半被杀掉之后
 * 再启动，接着升就行。
 *
 * **不认识就不动**：比目标还新的版本、或缺一步声明过的迁移器，都进隔离，
 * 不自动想办法修——猜着修一行坏数据比留着它更难收拾。
 */
export async function migrateCollection(input: {
  readonly store: ScopedStorage;
  readonly collectionId: string;
  readonly targetVersion: number;
  readonly migrators: readonly Migrator[];
  /** 一批最多搬多少行。搬完这批就停在安全点，剩下的下次接着。 */
  readonly batchSize?: number;
  readonly cursor?: string;
}): Promise<MigrateReceipt> {
  input = { ...input };
  const kind = collectionKind(input.store, input.collectionId);
  /*
   * 起点 → 从这儿出发的那几步。允许 `n → n+k` 跨版本跳：App 写一个 `1 → 3`
   * 就不必为了凑数补一个空的 `2`。只往前走——往回或原地的迁移器在 App 自己
   * 那份声明里就是错的，当场说出来。
   */
  const steps = new Map<number, Migrator[]>();
  for (const step of input.migrators) {
    const migrator = { from: step.from, to: step.to, migrate: step.migrate.bind(step) };
    if (!Number.isInteger(migrator.from) || !Number.isInteger(migrator.to) || migrator.to <= migrator.from) {
      throw createPrologueError(
        "APPDATA_MIGRATION_INVALID",
        `A migrator must go forward from n to n+k; got ${migrator.from} to ${migrator.to}.`,
      );
    }
    const from = steps.get(migrator.from) ?? [];
    if (from.some((one) => one.to === migrator.to)) {
      throw createPrologueError(
        "APPDATA_MIGRATION_INVALID",
        `Two migrators both go from version ${migrator.from} to ${migrator.to}.`,
      );
    }
    steps.set(migrator.from, [...from, migrator]);
  }
  /**
   * 从 `at` 走到目标的一条声明过的路，先试跳得远的。走不到就是 `undefined`。
   * 版本号只往前走，所以这张图没有环；同一个起点只算一次。
   */
  const paths = new Map<number, readonly Migrator[] | undefined>();
  const pathFrom = (at: number): readonly Migrator[] | undefined => {
    if (at === input.targetVersion) return [];
    if (paths.has(at)) return paths.get(at);
    let found: readonly Migrator[] | undefined;
    const choices = (steps.get(at) ?? []).filter((one) => one.to <= input.targetVersion).sort((a, b) => b.to - a.to);
    for (const step of choices) {
      const rest = pathFrom(step.to);
      if (rest !== undefined) {
        found = [step, ...rest];
        break;
      }
    }
    paths.set(at, found);
    return found;
  };

  const migrated: string[] = [];
  const alreadyCurrent: string[] = [];
  const quarantined: { id: string; why: string }[] = [];
  const budget = input.batchSize ?? Infinity;
  if (budget !== Infinity && (!Number.isSafeInteger(budget) || budget < 0)) {
    throw createPrologueError("APPDATA_MIGRATION_INVALID", "A batch size must be a nonnegative integer.");
  }

  let cursor = input.cursor;
  let stoppedAtSafePoint = budget === 0;
  while (!stoppedAtSafePoint) {
    const page = await input.store.list({
      kind,
      ...(Number.isFinite(budget) && { limit: budget - migrated.length }),
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const id of page.damaged ?? []) quarantined.push({ id, why: "Unreadable stored envelope." });
    for (const record of page.records) {
      if (record.tombstoned) {
        continue;
      }
      const from = record.metadata[SHAPE_KEY];
      if (typeof from !== "number" || !Number.isInteger(from)) {
        quarantined.push({ id: record.id, why: "no usable shape version" });
        continue;
      }
      if (from === input.targetVersion) {
        alreadyCurrent.push(record.id);
        continue;
      }
      if (from > input.targetVersion) {
        // 比目标还新。**fail closed**——这是「代码退版本了」，不是数据坏了。
        quarantined.push({
          id: record.id,
          why: `shape version ${from} is newer than the target ${input.targetVersion}`,
        });
        continue;
      }
      const header = record.metadata[HEADER_KEY];
      if (header === null || typeof header !== "object" || Array.isArray(header)) {
        quarantined.push({ id: record.id, why: "header is not an object" });
        continue;
      }

      let shape: Readonly<Record<string, unknown>> = header as Readonly<Record<string, unknown>>;
      const path = pathFrom(from);
      let broke: string | undefined = path === undefined ? `no declared migrator path from version ${from}` : undefined;
      for (const step of path ?? []) {
        try {
          shape = snapshotHeader(step.migrate(shape));
        } catch (error) {
          // 迁移器自己抛了。**这一行隔离，别的行照常升。**
          const detail = error instanceof Error && typeof error.message === "string" ? redactPublicText(error.message) : "unknown";
          broke = `migrator ${step.from} to ${step.to} failed: ${detail}`;
          break;
        }
      }
      if (broke !== undefined) {
        quarantined.push({ id: record.id, why: broke });
        continue;
      }

      let secureBody: Uint8Array | undefined;
      if (record.hasSecureBody) {
        try {
          secureBody = await input.store.readSecure({ kind, id: record.id });
        } catch (error) {
          const reason =
            typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string"
              ? (error as { message: string }).message
              : "unknown";
          quarantined.push({ id: record.id, why: `secure body could not be read: ${redactPublicText(reason)}` });
          continue;
        }
      }

      try {
        await commitCollection(input.store, {
          kind,
          id: record.id,
          expectedVersion: record.version,
          metadata: { [SHAPE_KEY]: input.targetVersion, [HEADER_KEY]: shape },
          ...(secureBody === undefined ? {} : { secureBody }),
        });
      } finally {
        secureBody?.fill(0);
      }
      migrated.push(record.id);
    }
    if (page.cursor === undefined || page.cursor === cursor) {
      break;
    }
    cursor = page.cursor;
    stoppedAtSafePoint = migrated.length >= budget;
  }

  return {
    collectionId: input.collectionId,
    targetVersion: input.targetVersion,
    migrated,
    alreadyCurrent,
    quarantined,
    stoppedAtSafePoint,
    ...(stoppedAtSafePoint && cursor !== undefined && { cursor }),
  };
}
