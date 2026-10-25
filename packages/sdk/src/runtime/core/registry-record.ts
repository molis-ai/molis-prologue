import { isPlainRecord, type StorageRecord } from "../../host/core/index.js";
import type { RegistryScope, RegistryRowState } from "./registry-store.js";

export function scopeKey(scope: RegistryScope): string {
  return scope.kind === "global" ? "global" : `${scope.kind}.${scope.id}`;
}

/** 落盘的那部分。正文进加密体，这里只有索引得着的事实。 */
export interface Persisted {
  readonly scope: string;
  readonly rowId: string;
  readonly version: number;
  readonly state: RegistryRowState;
  readonly shape: number;
}

export const isPersistedRow = (value: unknown): value is Persisted =>
  isPlainRecord(value) &&
  typeof value.scope === "string" &&
  typeof value.rowId === "string" &&
  typeof value.version === "number" &&
  (value.state === "active" || value.state === "retired") &&
  typeof value.shape === "number";

/** Shared header proof for coverage and strict scoped scans; never opens a body. */
export function registryIdentity(record: StorageRecord) {
  if (record.tombstoned) return Number.isSafeInteger(record.version) && record.version > 0 && record.hasSecureBody === false ? { valid: true as const, cleared: true as const } : { valid: false as const };
  const meta = record.metadata;
  if (!isPersistedRow(meta) || !Number.isSafeInteger(meta.version) || meta.version < 1
    || !Number.isSafeInteger(meta.shape) || meta.shape < 1 || !Number.isSafeInteger(record.version) || record.version < 1
    || record.id !== `${meta.scope}.${meta.rowId}.v${meta.version}`) return { valid: false as const };
  return { valid: true as const, cleared: false as const, scope: meta.scope, id: meta.rowId, version: meta.version, shape: meta.shape,
    state: meta.state, at: record.version, tombstoned: record.tombstoned };
}

/**
 * 一行的落盘身份。
 *
 * **作用域和版本都进 id。** 不带作用域，两条会话的同名登记会互相覆盖；
 * 不带版本，一次「停用旧的、发布新的」会把旧那份抹掉，而冻住旧版本的
 * 那一次 Run 立刻就指向空了。
 */
export function registryRecordId(scope: RegistryScope, id: string, version: number): string {
  return `${scopeKey(scope)}.${id}.v${version}`;
}
