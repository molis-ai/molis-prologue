import { createPrologueError } from "../../kernel/core/index.js";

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
}

export interface HostStorage {
  get(input: { readonly kind: StorageKind; readonly id: string }): Promise<StorageRecord | undefined>;
  list(input: {
    readonly kind: StorageKind;
    readonly limit?: number;
    readonly cursor?: string;
  }): Promise<StorageListPage>;
  commit(input: StorageCommitInput): Promise<StorageRecord>;
  /** 一批要么全成要么全不成。 */
  commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]>;
  /** 先墓碑。带对版本才生效。 */
  remove(input: {
    readonly kind: StorageKind;
    readonly id: string;
    readonly expectedVersion: ExpectedVersion;
  }): Promise<StorageRecord>;
  /** 物理清除。只对已墓碑的记录生效，且必须显式调用。 */
  purge(input: { readonly kind: StorageKind; readonly id: string }): Promise<void>;
  /** 读加密正文。密钥不可用就失败，不返回半截数据。 */
  readSecure(input: { readonly kind: StorageKind; readonly id: string }): Promise<Uint8Array>;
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
