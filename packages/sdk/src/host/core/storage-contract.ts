import { createPrologueError, stableStringify } from "../../kernel/core/index.js";

/**
 * 记录的种类。领域按 `kind` + `id` 寻址，**永远拿不到路径**——
 * 路径是 Host 的内部事实，泄出去就等于把落盘细节变成公开合同。
 */
export type StorageKind = string;

/** `0` 表示「这条记录必须还不存在」。其余表示「必须正好是这一版」。 */
export type ExpectedVersion = number;

export interface StorageRecord {
  readonly kind: StorageKind;
  readonly id: string;
  readonly version: number;
  readonly updatedAtMs: number;
  /** 不敏感的字段，明文存。 */
  readonly metadata: Readonly<Record<string, unknown>>;
  /** 有没有挂加密正文。读正文要单独调 `readSecure`。 */
  readonly hasSecureBody: boolean;
  /** 墓碑：记录还在账上，但内容已作废。物理清除要显式调用。 */
  readonly tombstoned: boolean;
}

export interface StorageCommitInput {
  readonly kind: StorageKind;
  readonly id: string;
  readonly expectedVersion: ExpectedVersion;
  readonly metadata: Readonly<Record<string, unknown>>;
  /** 敏感正文。给了就必须加密落盘；加密不可用则整次提交失败。 */
  readonly secureBody?: Uint8Array;
}

export interface StorageListPage {
  readonly records: readonly StorageRecord[];
  /** 继续翻页用。游标由 Host 给，调用方不自己发明。 */
  readonly cursor?: string;
  /** Actual work reported by this Host; omission means unknown, never zero. */
  readonly cost?: StorageListCost;
  /** Ids on this page whose stored envelope could not be read. They are left out of `records`; the page and cursor go on. */
  readonly damaged?: readonly string[];
}

export interface StorageListCost {
  readonly scanned: number;
  readonly directoryEntries: number;
  readonly directoryEnumerations: number;
  readonly directoryTraversal: "full" | "bounded";
  readonly metadataReads: number;
}

/** Ephemeral complete-envelope observation; no connection or plaintext survives in the Host snapshot.
 * Equal record object identity on refresh certifies full current bytes and the same owner.
 * Consumers may retain decoded values only inside this observation chain. */
export interface StorageObservation {
  readonly ids: readonly string[];
  readonly records: readonly (StorageRecord | undefined)[];
  /** Issued ids whose stored envelope could not be read; their records are `undefined`. The rest of the batch is unaffected. */
  readonly damaged?: readonly string[];
  readonly cost: { readonly metadataReads: number };
  readSecure(id: string): Uint8Array;
  /** Synchronous bounded issued identities only, in requested order (including duplicates).
   * Same owner/root/storage fences at both ends; each full envelope is authenticated.
   * No await or caller callback inside. Failure wipes every decoded body and returns none.
   * The successful consumer must wipe all returned bytes, including unconsumed later bodies. */
  readSecureMany?(ids: readonly string[]): readonly Uint8Array[];
  /** Explicit ordinary-list reuse only. Proofs are opaque, owner/key-bound evidence
   * of successful authentication, never grants. Each missing proof returns a fresh
   * authenticated body; failure wipes every body and returns no partial batch. */
  readAuthenticatedMany?(requests: readonly { readonly id: string; readonly proof?: object }[]): readonly {
    readonly proof?: object; readonly body?: Uint8Array;
  }[];
  refresh(ids: readonly string[]): Promise<StorageObservation>;
}
export interface StorageObservationReader {
  assertCurrent(): void;
  capture(ids: readonly string[]): Promise<StorageObservation>;
  page(input: { readonly limit: number; readonly cursor?: string; readonly retainAuthentication?: true }): Promise<{
    readonly observation: StorageObservation; readonly cursor?: string; readonly cost: StorageListCost;
    /** Issued ids whose stored envelope could not be read; their records are `undefined`. */
    readonly damaged?: readonly string[];
  }>;
  /** Optional candidate address range, not scope authority. Same bounded page rules;
   * its cursor continues only inside this prefix. */
  pagePrefix?(input: { readonly prefix: string; readonly limit: number; readonly cursor?: string; readonly retainAuthentication?: true }): ReturnType<StorageObservationReader["page"]>;
}

export interface HostStorage {
  observations?(kind: string): StorageObservationReader | undefined;
  get(input: { readonly kind: StorageKind; readonly id: string }): Promise<StorageRecord | undefined>;
  list(input: {
    readonly kind: StorageKind;
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<StorageListPage>;
  commit(input: StorageCommitInput): Promise<StorageRecord>;
  /** 一批要么全成要么全不成。 */
  commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]>;
  /** Optional local write fence. Run the synchronous check after Host preparation, immediately before committing this batch. A refusal writes nothing. */
  commitGuarded?(inputs: readonly StorageCommitInput[], assertCurrent: () => void): Promise<readonly StorageRecord[]>;
  /** 先墓碑。带对版本才生效。 */
  remove(input: {
    readonly kind: StorageKind;
    readonly id: string;
    readonly expectedVersion: ExpectedVersion;
  }): Promise<StorageRecord>;
  /** 物理清除。只对已墓碑的记录生效，且必须显式调用。 */
  purge(input: { readonly kind: StorageKind; readonly id: string }): Promise<void>;
  /**
   * 删掉一条索引已经作废的记录。
   *
   * 不读、不写墓碑。记录不在也成功，崩溃后续上删得掉。返回时这次删除已经落稳。
   * **不走 `remove`**：会话和 Effect 仍要先墓碑再清除。配掉这条区分，
   * 那些记录就会被直接抹掉，重启对不上账。I/O 失败就失败，不把没删掉的说成已经清掉。
   */
  discard(input: { readonly kind: StorageKind; readonly id: string }): Promise<void>;
  /** 读加密正文。密钥不可用就失败，不返回半截数据。 */
  readSecure(input: { readonly kind: StorageKind; readonly id: string }): Promise<Uint8Array>;
}

/**
 * 把某一种记录**整种翻完**：一页一页取，直到没有下一页。
 *
 * 每页一百条。只用 `list`——所以传 `Pick<HostStorage, "list">` 就够，
 * 不必递整个存储。两个模块各写过一份一模一样的这一段，合在合同旁边。
 */
export async function listAllOfKind(
  storage: Pick<HostStorage, "list">,
  kind: StorageKind,
  /** Host 报读不出信封的那几条（`StorageListPage.damaged`）：要知道「少了哪几条」的读者在这里收，别的读者照旧不管。 */
  onDamaged?: (id: string) => void,
): Promise<readonly StorageRecord[]> {
  const records: StorageRecord[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await storage.list(
      cursor === undefined ? { kind, limit: 100 } : { kind, limit: 100, cursor },
    );
    records.push(...page.records);
    if (onDamaged !== undefined) for (const id of page.damaged ?? []) onDamaged(id);
    if (page.cursor === undefined) {
      return records;
    }
    if (page.cursor === cursor) throw createPrologueError("HOST_RESPONSE_INVALID", "Storage returned a non-progressing continuation.");
    cursor = page.cursor;
  }
}

/** 一个普通对象：不是 `null`，也不是数组。各种记录的形状守卫都从它起手。 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 一个全是字符串的数组。 */
export function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((one) => typeof one === "string");
}

/**
 * 把一条存储记录的 `metadata` 读成某个形状。**形状不对就是损坏**，明确失败。
 *
 * 存储只保证「是个对象」，各读者各有各的形状。以前读者直接 `as unknown as` 强转：记录损坏、
 * 或者被别的写者写成了别的形状，要到远处以 `undefined` 访问的形式才炸；有的路径还会把坏的
 * 内容整份带走再提交，原样写回去。现在失败在读的这一刻，码是 `STORAGE_RECONCILE_REQUIRED`
 * ——和 Host 存储解不开一条记录是同一个码，说的也是同一件事：这条记录要人去对账。
 *
 * 守卫**只核读者真的要解引用的字段**。认得的字段类型不对才算坏；缺省的可选字段（旧记录没有
 * 后来才加的字段）和多出来的字段都放行，那不是损坏。`what` 是给人看的记录种类，不带 id 或路径。
 */
export function decodeMetadata<T>(
  record: Pick<StorageRecord, "metadata">,
  accepts: (metadata: unknown) => metadata is T,
  what: string,
): T {
  const metadata: unknown = record.metadata;
  if (!accepts(metadata)) {
    throw createPrologueError(
      "STORAGE_RECONCILE_REQUIRED",
      `A stored ${what} record is damaged and cannot be read as one; it needs to be reconciled by hand.`,
    );
  }
  return metadata;
}

/**
 * 把一个有形状的对象交给存储当 `metadata`。
 *
 * **这一个方向本来就安全**：任何对象都是一个字段表。需要这一处断言，只是因为 TypeScript 的
 * `interface` 没有索引签名，不能直接赋给 `Record<string, unknown>`。集中在这里，免得每个写者
 * 各写一遍 `as unknown as`——写者仍用 `satisfies <形状>` 让编译器核字段，这里不拷贝、不改值。
 */
export function encodeMetadata<T extends object>(value: T): Readonly<Record<string, unknown>> {
  return value as unknown as Readonly<Record<string, unknown>>;
}

/**
 * `kind` 与 `id` 是寻址片段，不是路径。只允许一段安全字符，
 * 挡住空字节、路径分隔符和 `..`——正规化在这里做完，
 * 而不是让每个调用方各自小心。
 *
 * `~` 在字符集里，但它是**保留的应用身份分隔符**：只有 Runtime 的
 * 按身份隔离视图可以拼它，调用方传进来的片段不许含它。那道拒绝在
 * `runtime/` 的边界上，因为「谁是主人」是 Runtime 的事实，不是存储的。
 */
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

export const OWNER_SEPARATOR = "~";

export function assertStorageSegment(value: string, field: "kind" | "id"): string {
  if (value.includes("\0")) {
    throw createPrologueError("STORAGE_KEY_INVALID", `A storage ${field} may not contain a null byte.`);
  }
  if (value === "." || value === ".." || !SAFE_SEGMENT.test(value)) {
    throw createPrologueError(
      "STORAGE_KEY_INVALID",
      `A storage ${field} must be one safe segment: letters, digits, dot, dash or underscore.`,
    );
  }
  return value;
}

/** Read the exact postcondition. A later overwrite, unknown body or partial batch is not proof of success. */
export async function readCommittedRecord(store: Pick<HostStorage, "get" | "readSecure">, input: StorageCommitInput): Promise<StorageRecord | undefined> {
  const key = { kind: input.kind, id: input.id };
  const record = await store.get(key);
  if (!record || record.tombstoned || record.version !== input.expectedVersion + 1 ||
      record.hasSecureBody !== (input.secureBody !== undefined) ||
      stableStringify(record.metadata) !== stableStringify(input.metadata)) return undefined;
  if (input.secureBody !== undefined) {
    const actual = await store.readSecure(key);
    try {
      if (actual.length !== input.secureBody.length || !input.secureBody.every((byte, i) => actual[i] === byte)) return undefined;
    } finally { actual.fill(0); }
    if ((await store.get(key))?.version !== record.version) return undefined;
  }
  return record;
}
