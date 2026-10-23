import { DEFAULT_MEMORY_CONTENT_LIMITS, memoryDataFields, snapshotMemoryContent } from "./content.js";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import type { MemoryEntry, MemoryScope, MemoryStore } from "./memory.js";

/**
 * 把记忆导出成一份**带版本、已脱敏、说清归属怎么重映射**的包。
 *
 * 不拥有：写入与召回、AppData 导出、Session 导出。
 *
 * **导出只读；导入走那一册的唯一写入口。** 这里不新增第二条写入路径
 * ——新增的话，导入进来的东西会绕过写入口那几道校验（空正文、缺出处）。
 */

/**
 * 包的 schema 版本。
 *
 * **不认识就拒绝**，不做「尽力而为地读一部分」：读一半的记忆包会把
 * 一批缺字段的条目写进库，而它们看起来和正常条目一样。
 */
export const MEMORY_EXPORT_VERSION = 1;

/** 一条导出的记忆。**没有引用、没有路径、没有密钥。** */
export interface ExportedMemory {
  readonly scope: MemoryScope;
  /**
   * 原来挂在谁名下。
   *
   * **它只是个标签**：导入端按重映射规则决定落到谁名下，不直接用它。
   * 直接用的话，一台机器上的 `alice` 会落进另一台机器的 `alice` ——
   * 而那可能是另一个人。
   */
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
}

/** 脱敏时拿掉了什么。**说出来**，不当没发生。 */
export interface RedactionNote {
  /** 哪一类。 */
  readonly kind: "credential" | "absolute-path";
  /** 拿掉了几处。**不写原文**——那正是要脱掉的东西。 */
  readonly count: number;
}

export interface MemoryPackage {
  readonly version: number;
  /** 导的是哪几个作用域。 */
  readonly scopes: readonly MemoryScope[];
  readonly entries: readonly ExportedMemory[];
  /**
   * 归属重映射规则：**包里原来那个 owner，导入端该落到谁名下**。
   *
   * 写在包里而不是让导入端自己猜：猜的话，两台机器上同名的两个人
   * 会被当成一个。
   */
  readonly ownerMapping: Readonly<Record<string, string>>;
  readonly redactions: readonly RedactionNote[];
}

/** 一次导出的上界。 */
export interface ExportLimits {
  readonly maxEntries: number;
}

export const DEFAULT_EXPORT_LIMITS: ExportLimits = { maxEntries: 5_000 };

/**
 * 长得像密钥的那几种。
 *
 * 和 Skill 安装那份是同一批形状——**故意各写一份**：那一册挡的是
 * 「别人的包里带着密钥」，这一册挡的是「我们自己的包里漏出密钥」。
 * 合成一份的话，改其中一个场景的规则会悄悄改掉另一个。
 */
const CREDENTIAL = /\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/g;

/**
 * 绝对路径。
 *
 * 它不是密钥，但它**泄漏本机布局**：`/Users/someone/work/client-x/`
 * 里的每一段都在说这台机器上有什么。
 */
const ABSOLUTE_PATH = /(?:^|\s)(?:\/[A-Za-z0-9._-]+){2,}\/?|(?:^|\s)[A-Za-z]:\\[^\s]+/g;

function scrub(text: string): {
  readonly text: string;
  readonly credentials: number;
  readonly paths: number;
} {
  let credentials = 0;
  let paths = 0;
  const noKeys = text.replace(CREDENTIAL, () => {
    credentials += 1;
    return "[redacted credential]";
  });
  const noPaths = noKeys.replace(ABSOLUTE_PATH, (hit) => {
    paths += 1;
    // 前面那个空白留着：吃掉的话两个词会粘在一起。
    return `${hit.startsWith(" ") || hit.startsWith("\n") ? hit[0] : ""}[redacted path]`;
  });
  return { text: noPaths, credentials, paths };
}

/**
 * 导出。**只读**——这个函数拿到的是 `MemoryStore`，收集引用后整批经 `getMany` 复核。
 */
export async function exportMemories(input: {
  readonly store: MemoryStore;
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  /** 归属重映射。**必填**——不给就等于让导入端自己猜。 */
  readonly ownerMapping: Readonly<Record<string, string>>;
  readonly limits?: ExportLimits;
}): Promise<MemoryPackage> {
  const limits = input.limits ?? DEFAULT_EXPORT_LIMITS;
  const entries: ExportedMemory[] = [];
  let credentials = 0;
  let paths = 0;

  const refs = new Map<string, MemoryEntry["ref"]>();
  for (const one of input.scopes) {
    for (const entry of await input.store.list(one)) refs.set(entry.ref.id, entry.ref);
    if (refs.size > limits.maxEntries) {
      throw createPrologueError("MEMORY_EXPORT_TOO_LARGE",
        `That export would carry more than ${limits.maxEntries} entries; nothing was written.`);
    }
  }
  // Reauthorize the cross-scope result as one grant snapshot before serialization.
  for (const entry of await input.store.getMany([...refs.values()])) {
    const clean = scrub(entry.text);
    const cleanOrigin = scrub(entry.origin);
    credentials += clean.credentials + cleanOrigin.credentials;
    paths += clean.paths + cleanOrigin.paths;
    entries.push({ scope: entry.scope, owner: entry.owner, text: clean.text,
      origin: cleanOrigin.text, tags: Object.freeze([...entry.tags]) });
  }

  return {
    version: MEMORY_EXPORT_VERSION,
    scopes: Object.freeze(input.scopes.map((one) => one.scope)),
    entries: Object.freeze(entries),
    ownerMapping: Object.freeze({ ...input.ownerMapping }),
    redactions: Object.freeze(
      [
        credentials > 0 ? { kind: "credential" as const, count: credentials } : undefined,
        paths > 0 ? { kind: "absolute-path" as const, count: paths } : undefined,
      ].filter((one): one is RedactionNote => one !== undefined),
    ),
  };
}

/**
 * 一次导入的结果。**说清写到哪一条。**
 *
 * 名字带 `Memory`：`app-data` 那一册也有一份导入回执，而分册明说
 * 「那是 App 自己的数据，这是记忆」——两份东西共用一个名字，迟早
 * 有人把其中一份的字段加到另一份上。
 */
export interface MemoryImportReceipt {
  readonly written: number;
  /** 已经有一模一样的了。**冲突不覆盖。** */
  readonly skipped: number;
  /** 被取消了吗。取消之后已写入的那些留着——它们经过了正常写入口。 */
  readonly cancelled: boolean;
  /** 停在第几条。全部写完时是条目总数。 */
  readonly stoppedAt: number;
}

/**
 * 校验一个包。
 *
 * **版本不认识就拒绝**，不做「尽力而为地读一部分」。
 */
export function assertPackageUsable(pack: MemoryPackage): void {
  if (pack.version !== MEMORY_EXPORT_VERSION) {
    throw createPrologueError(
      "MEMORY_PACKAGE_UNREADABLE",
      `That package is version ${pack.version}; this build reads ${MEMORY_EXPORT_VERSION} and will not partially read another.`,
    );
  }
  if (!Array.isArray(pack.entries)) {
    throw createPrologueError("MEMORY_PACKAGE_UNREADABLE", "That package has no entries list.");
  }
  for (const [at, one] of pack.entries.entries()) {
    if (typeof one?.text !== "string" || typeof one.owner !== "string") {
      // 包损坏 → **拒绝，不半导入**。
      throw createPrologueError(
        "MEMORY_PACKAGE_UNREADABLE",
        `Entry ${at} in that package is not readable; nothing was imported.`,
      );
    }
  }
}

/**
 * 导入。
 *
 * **逐条经唯一写入口。** 这个函数只调 `store.write` 和 `store.list`
 * ——它没有别的写法，所以写入口那几道校验一次都绕不过去。
 */
export async function importMemories(input: {
  readonly store: MemoryStore;
  readonly pack: MemoryPackage;
  /** 同一导入重试沿用；每条只允许创建，不能借导入覆盖已有条目。 */
  readonly operationId: string;
  readonly signal?: AbortSignal;
  /** 每条之间问一次。**一条写到一半不切断。** */
  readonly cancelled?: () => boolean;
}): Promise<MemoryImportReceipt> {
  input = memoryDataFields(input, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  const envelope = memoryDataFields(input.pack, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  if (!Array.isArray(envelope.entries) || envelope.entries.length > DEFAULT_EXPORT_LIMITS.maxEntries) {
    throw createPrologueError("MEMORY_PACKAGE_UNREADABLE", "That memory package exceeds the supported entry window.");
  }
  // Check the whole package before the first record is written. This resource
  // window is distinct from each bound writer's per-command content limits.
  const pack = snapshotMemoryContent(envelope, {
    ...DEFAULT_MEMORY_CONTENT_LIMITS,
    maxContentChars: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentChars * DEFAULT_EXPORT_LIMITS.maxEntries,
    maxContentNodes: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes * DEFAULT_EXPORT_LIMITS.maxEntries,
  });
  assertPackageUsable(pack);
  snapshotMemoryContent(input.operationId, DEFAULT_MEMORY_CONTENT_LIMITS);
  if (typeof input.operationId !== "string" || !input.operationId.trim()) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory import needs a nonempty operation ID.");
  }

  let written = 0;
  let skipped = 0;
  for (const [at, one] of pack.entries.entries()) {
    if (input.signal?.aborted || input.cancelled?.() === true) {
      /*
       * 取消之后**已写入的那些留着**。
       *
       * 它们经过了正常写入口，是真发生过的写入；回滚要另走一次删除，
       * 而那是人的决定。所以这里只说清停在哪一条。
       */
      return { written, skipped, cancelled: true, stoppedAt: at };
    }
    /*
     * **归属按包里那份规则重映射。**
     *
     * 没写规则的那个 owner 原样落——不是猜一个：猜的话，一台机器上
     * 的 `alice` 会落进另一台机器的 `alice`，而那可能是另一个人。
     */
    const owner = pack.ownerMapping[one.owner] ?? one.owner;
    /*
     * **冲突不覆盖，而且导两次不产生重复。**
     *
     * 判据是「同一作用域下同一段正文」——包里没有 id（id 是这台机器
     * 铸的，搬过去毫无意义），所以只能按内容认。
     */
    const already = (await input.store.list({ scope: one.scope, owner }))
      .some((each: MemoryEntry) => each.text === one.text);
    if (already) {
      skipped += 1;
      continue;
    }
    try {
      await input.store.write({
        idempotencyKey: `import.${input.operationId}.${at}`,
        scope: one.scope,
        owner,
        text: one.text,
        origin: one.origin,
        tags: one.tags,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    } catch (error) {
      if (isPrologueError(error) && error.code === "CANCELLED") return { written, skipped, cancelled: true, stoppedAt: at };
      throw error;
    }
    written += 1;
  }
  return { written, skipped, cancelled: false, stoppedAt: pack.entries.length };
}
