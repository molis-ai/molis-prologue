import { createPrologueError, isPrologueError, stableStringify } from "../../kernel/core/index.js";
import { assertStorageSegment, decodeMetadata, encodeMetadata, isPlainRecord, OWNER_SEPARATOR, type StorageCommitInput, type StorageRecord, type StorageObservation } from "../../host/core/index.js";
import type { ScopedStorage, ScopedStorageReader } from "./scope.js";

/**
 * 各域登记表**怎么落盘**的一份统一合同。
 *
 * Goal、任务图、Character、Skill、Artifact、投递这些表本来都活在进程
 * 内存里，重启就没了。这一份只规定**存法**——作用域怎么隔离、按谁
 * 隔离、形状怎么升级；**每张表自己的状态机仍归各自的分册**。
 *
 * 建在 `ScopedStorage` 上：按握手主人隔离、CAS、墓碑、按密钥作废那几样
 * 那一层已经有了，这里不重造。这一层加的是**作用域**、**版本即形状
 * 指纹**和**形状升级**。
 */

/**
 * 一行落在哪个作用域里。
 *
 * **同一主人下互不串。** 一条会话里登记的东西不该在另一条会话里冒出来；
 * 一个项目里的不该跟到别的项目去。
 */
export type RegistryScope =
  | { readonly kind: "global" }
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "project"; readonly id: string }
  /**
   * 按某个**归属者**隔离。
   *
   * 记忆用的就是这一种：一条 `user` 范围的记忆属于这个人，一条 `app`
   * 范围的属于这个应用——它们既不是会话也不是项目，而「不串」这件事
   * 和上面两种一模一样。硬塞进 `session` 会让存储里出现一堆根本不是
   * 会话的会话 id。
   */
  | { readonly kind: "owner"; readonly id: string };

export function scopeKey(scope: RegistryScope): string {
  return scope.kind === "global" ? "global" : `${scope.kind}.${scope.id}`;
}

/** 一行的状态。**停用不是删除**——停用过的还在，只是不能再拿来用。 */
export type RegistryRowState = "active" | "retired";

export interface RegistryRow<T> {
  readonly id: string;
  /** 实际存储版本；现役存储始终返回，用于读后提交同一行的 CAS。 */
  readonly at: number;
  /**
   * 版本。**它是形状指纹**，不是一个递增计数。
   *
   * 一次 Run 冻的是「这个 id 的这一版」；复用一个已经停用的版本号，
   * 等于让那份冻住的引用指向别的东西——而冻住的那一方完全看不出来。
   *
   * **不要把「改了几次」递进来。** 四个用它的表里有两个这么干过，
   * 症状一模一样：每个版本是一条独立记录，所以改一次就多一行，而
   * `list` 是按记录 id **字典序**回来的——`v1, v10, v11 … v2, v20 …
   * v9`。读回来时同一个 id 后写覆盖前写，最后落定的是 `v9`。
   *
   * 一张十二个节点的任务图跑完之后重启，显示只做了三分之一，而调度器
   * 会把那八个已经跑过的节点再派一遍。**九以下看不出来**：单个数字的
   * 字典序恰好等于数值序，所以小用例会一路绿着。
   *
   * 判据：这一栏该填的是「这份定义是哪一版」（Goal 的 `version` 是，
   * 一次 Run 会冻住它）；不是「这条记录被改过几回」（任务图的 CAS
   * 计数、记忆和资产的改动次数都不是）。后者填常量 1。
   */
  readonly version: number;
  readonly state: RegistryRowState;
  /** 这一行按哪一版形状写的。升级按它一步一步走。 */
  readonly shape: number;
  readonly value: T;
}

/** 一次写的回执。**崩溃之后按幂等键问得出「落没落盘」。** */
export interface RegistryWriteReceipt {
  readonly id: string;
  readonly version: number;
  /** 存储那一侧的记录版本。乐观并发按它。 */
  readonly at: number;
}

/** Fixed identities and current canonical rows; refresh cannot discover replacements. */
export interface RegistryObservation<T> {
  readonly rows: readonly RegistryRow<T>[];
  /** Explicit ordinary-list mode only: original order, with a row on cold reads.
   * An omitted row names only the caller's matching authenticated canonical proof. */
  readonly authenticated?: readonly { readonly id: string; readonly at: number; readonly proof?: object; readonly row?: RegistryRow<T> }[];
  readonly ids: readonly string[];
  readonly cost: Pick<RegistryScanCost, "metadataReads" | "bodyReads">;
  refresh(ids: readonly string[]): Promise<RegistryObservation<T>>;
}

export interface RegistryStore<T> {
  assertReadable?(): void;
  /** Optional complete-envelope batch capability. Each page has one local observation chain. */
  observations?(scope: RegistryScope): { list(reuse?: ReadonlyMap<string, object>): Promise<readonly RegistryObservation<T>[]> };
  put(input: {
    readonly scope: RegistryScope;
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: T;
    /** 点名所期望的存储版本；0 表示只允许创建，不覆盖已有记录。 */
    readonly expectedAt?: number;
    readonly signal?: AbortSignal;
    /** 领域提供的当前授权检查；异步准备之后、Host 提交派发之前执行。 */
    readonly beforeCommit?: () => Promise<void | (() => void)>;
  }): Promise<RegistryWriteReceipt>;
  /**
   * Several rows of this kind in one all-or-nothing Host commit (`commitBatch`), each compare-and-set on its own
   * expected storage version. The one fence runs before the single dispatch; a refusal or any stale row writes nothing.
   */
  putBatch(rows: readonly {
    readonly scope: RegistryScope;
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: T;
    readonly expectedAt: number;
  }[], options?: { readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void | (() => void)> }): Promise<readonly RegistryWriteReceipt[]>;
  get(scope: RegistryScope, id: string, version: number): Promise<RegistryRow<T> | undefined>;
  /** Internal single-identity proof; never reads secure content or enumerates records. */
  identity(scope: RegistryScope, id: string, version: number): Promise<{ readonly at: number; readonly tombstoned: boolean } | undefined>;
  inspectIdentity: RegistryStore<T>["identity"];
  /** The same canonical single-row read with actual Host read costs. */
  read(scope: RegistryScope, id: string, version: number, options?: { readonly signal?: AbortSignal }): Promise<{
    readonly row: RegistryRow<T> | undefined;
    readonly cost: Pick<RegistryScanCost, "metadataReads" | "bodyReads">;
  }>;
  /**
   * 这个作用域里的全部。**墓碑的不列。** 给了 `onUnreadable` 就逐行容错：读不出的那一行（正文坏了、信封坏了）不列、交给它
   * （读得出行编号时带上），别的照常列；不给时一行坏了整次失败（原来的样子）。整种列不出来照旧失败。
   */
  list(scope: RegistryScope, options?: { readonly onUnreadable?: (rowId: string | undefined, recordId: string) => void }): Promise<readonly RegistryRow<T>[]>;
  /** One bounded Host page; empty scoped results can still have a continuation. */
  scan(scope: RegistryScope, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }): Promise<RegistryScanPage<T>>;
  /** Same bounded page, but reject unclassifiable headers before scope filtering. No foreign bodies are read. */
  scanValidated(scope: RegistryScope, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }): Promise<RegistryScanPage<T>>;
  /** Internal offline coverage inspection. Never opens secure bodies or grants domain permissions. */
  scanIdentities(query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }): Promise<{
    readonly records: readonly ({ readonly valid: false } | { readonly valid: true; readonly cleared: true } | { readonly valid: true; readonly cleared: false; readonly scope: string;
      readonly id: string; readonly version: number; readonly shape: number; readonly at: number;
      readonly state: RegistryRowState; readonly tombstoned: boolean })[];
    readonly exhausted: boolean; readonly cursor?: string;
    /** Recheck this exact bounded metadata page once; not a cross-page snapshot. */
    verify(): Promise<void>;
  }>;
  /** 停用。**还在，但不能再拿来用**，而且这个版本号从此不可复用。 */
  retire(scope: RegistryScope, id: string, version: number): Promise<void>;
  /** 立墓碑再按密钥作废；retainIdentity 只保留无正文的墓碑，供领域拒绝复用首次创建键。 */
  purge(scope: RegistryScope, id: string, version: number, options?: { readonly retainIdentity?: boolean; readonly expectedAt?: number; readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void | (() => void)> }): Promise<void>;
  /**
   * 形状升级。
   *
   * **一步一步走，每步有回执。** 一次跨两版的升级出了错，没人说得清
   * 停在哪儿；而**落后形状的行不能当新行改**——那会拿新代码的假设去
   * 写一份按旧假设存下来的数据。
   */
  migrate(input: {
    readonly scope: RegistryScope;
    readonly to: number;
    readonly step: (from: number, value: T) => T;
  }): Promise<{ readonly migrated: number; readonly steps: readonly number[] }>;
}

export interface RegistryScanCost {
  readonly directoryEntries: number | "unknown";
  readonly directoryEnumerations: number | "unknown";
  readonly directoryTraversal: "full" | "bounded" | "unknown";
  readonly metadataReads: number | "unknown";
  readonly bodyReads: number;
}

export interface RegistryScanPage<T> {
  readonly observation?: RegistryObservation<T>;
  readonly rows: readonly RegistryRow<T>[];
  readonly cursor?: string;
  readonly exhausted: boolean;
  /** Actual consumed record slots, or the requested bound for a legacy Host with unknown cost. */
  readonly scanned: number;
  readonly cost: RegistryScanCost;
  /** Stored ids on this page the Host could not read; they are not in `rows`, the scan goes on. */
  readonly damaged?: readonly string[];
}

/** 落盘的那部分。正文进加密体，这里只有索引得着的事实。 */
interface Persisted {
  readonly scope: string;
  readonly rowId: string;
  readonly version: number;
  readonly state: RegistryRowState;
  readonly shape: number;
}

const isPersistedRow = (value: unknown): value is Persisted =>
  isPlainRecord(value) &&
  typeof value.scope === "string" &&
  typeof value.rowId === "string" &&
  typeof value.version === "number" &&
  (value.state === "active" || value.state === "retired") &&
  typeof value.shape === "number";

/** Shared header proof for coverage and strict scoped scans; never opens a body. */
function registryIdentity(record: StorageRecord) {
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
/**
 * 正文解开了、却不是能读的 JSON：这一行坏了，不是存储读不了。码照旧（`STORAGE_UNAVAILABLE`，对外不变）；逐行容错的那种列法
 * 靠这一份记号把它和一时的源级错误分开。
 */
const BAD_ROW_BODIES = new WeakSet<object>();
function badRegistryBody(): Error {
  const error = createPrologueError("STORAGE_UNAVAILABLE", "That registry body is not readable JSON.");
  BAD_ROW_BODIES.add(error);
  return error;
}

export function registryRecordId(scope: RegistryScope, id: string, version: number): string {
  return `${scopeKey(scope)}.${id}.v${version}`;
}

function assertRowMatchesIdentity(
  held: Persisted,
  wantScope: string,
  id: string,
  version: number,
): void {
  if (held.scope !== wantScope || held.rowId !== id || held.version !== version) {
    throw createPrologueError(
      "STORAGE_RECONCILE_REQUIRED",
      "A registry storage key collided with a row belonging to a different scope or identity.",
    );
  }
}

/** 一次持久读取：校验索引形状，并保证正文来自同一存储版本。 */
async function readRegistryRow<T>(store: Pick<ScopedStorage, "get" | "readSecure"> & Partial<Pick<ScopedStorage, "observations">>, kind: string, id: string, expectedScope?: string, expectedIdentity?: { readonly rowId: string; readonly version: number }): Promise<RegistryRow<T> | undefined> {
  const observer = store.observations?.(kind);
  if (observer !== undefined) {
    const source = await observer.capture([id]), record = source.records[0];
    if (record === undefined || record.tombstoned) return undefined;
    const held = decodeMetadata(record, isPersistedRow, "registry row");
    if (expectedScope !== undefined && held.scope !== expectedScope) return undefined;
    if (expectedIdentity !== undefined && (held.rowId !== expectedIdentity.rowId || held.version !== expectedIdentity.version)) return undefined;
    return registryObservation<T>(source, held.scope).rows[0];
  }
  const record = await store.get({ kind, id });
  if (record === undefined || record.tombstoned) {
    // 墓碑的**当成没有**。它的正文已经按密钥作废了。
    return undefined;
  }
  const held = decodeMetadata(record, isPersistedRow, "registry row");
  if (expectedScope !== undefined && held.scope !== expectedScope) return undefined;
  if (expectedIdentity !== undefined && (held.rowId !== expectedIdentity.rowId || held.version !== expectedIdentity.version)) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = await store.readSecure({ kind, id });
  } catch (error) {
    const after = await store.get({ kind, id });
    if (after?.version !== record.version || after.tombstoned) {
      throw createPrologueError("STORAGE_CONFLICT", "That registry row changed while its body was being read.");
    }
    throw error;
  }
  // 索引与加密正文是两个 Host 读取；同一版本前后夹住正文才可交给领域。
  // 版本号相同还不够：物理清除之后同一 id 重建会从版本 1 重新数，索引也要对得上。
  const after = await store.get({ kind, id });
  if (after?.version !== record.version || after.tombstoned) {
    throw createPrologueError("STORAGE_CONFLICT", "That registry row changed while its body was being read.");
  }
  const checked = decodeMetadata(after, isPersistedRow, "registry row");
  if (checked.shape !== held.shape || checked.state !== held.state || checked.scope !== held.scope
    || checked.rowId !== held.rowId || checked.version !== held.version) {
    throw createPrologueError("STORAGE_CONFLICT", "That registry row's shape changed while its body was being read.");
  }
  let value: T;
  try { value = JSON.parse(new TextDecoder().decode(bytes)) as T; }
  catch { throw badRegistryBody(); }
  return {
    id: held.rowId,
    at: record.version,
    version: held.version,
    state: held.state,
    shape: held.shape,
    value,
  };
}

/** Ordinary Memory list only; no canonical plaintext is retained by this Registry. */
function authenticatedRegistryObservation<T>(source: StorageObservation, want: string, reuse: ReadonlyMap<string, object>): RegistryObservation<T> {
  const selected: { record: StorageRecord; held: Persisted }[] = [];
  for (const record of source.records) {
    if (record === undefined || record.tombstoned || !isPlainRecord(record.metadata) || record.metadata.scope !== want) continue;
    const held = decodeMetadata(record, isPersistedRow, "registry row");
    if (record.id !== `${held.scope}.${held.rowId}.v${held.version}`)
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The observed registry identity is damaged.");
    selected.push({ record, held });
  }
  const results = source.readAuthenticatedMany!(selected.map(({ record }) => {
    const proof = reuse.get(record.id); return { id: record.id, ...(proof === undefined ? {} : { proof }) };
  }));
  const rows: RegistryRow<T>[] = [], authenticated: NonNullable<RegistryObservation<T>["authenticated"]>[number][] = [];
  const next = new Map<string, object>();
  let bodyReads = 0;
  try {
    if (!Array.isArray(results) || results.length !== selected.length || results.length > 1000)
      throw createPrologueError("HOST_RESPONSE_INVALID", "The authenticated body batch has an invalid size.");
    for (const [index, { record, held }] of selected.entries()) {
      const result = results[index];
      if (result === undefined || result === null || typeof result !== "object"
        || result.proof !== undefined && (result.proof === null || typeof result.proof !== "object")
        || result.body !== undefined && !(result.body instanceof Uint8Array)
        || result.body === undefined && (result.proof === undefined || result.proof !== reuse.get(record.id)))
        throw createPrologueError("HOST_RESPONSE_INVALID", "The authenticated body batch has an invalid proof or body.");
      let row: RegistryRow<T> | undefined;
      if (result.body !== undefined) {
        bodyReads += 1;
        let value: T;
        try { value = JSON.parse(new TextDecoder().decode(result.body)) as T; }
        catch { throw badRegistryBody(); }
        row = { id: held.rowId, at: record.version, version: held.version, state: held.state, shape: held.shape, value };
        rows.push(row);
      }
      if (result.proof !== undefined) next.set(record.id, result.proof);
      authenticated.push(Object.freeze({ id: held.rowId, at: record.version,
        ...(result.proof === undefined ? {} : { proof: result.proof }), ...(row === undefined ? {} : { row }) }));
    }
  } finally {
    if (Array.isArray(results)) for (const result of results) if (result?.body instanceof Uint8Array) result.body.fill(0);
  }
  return Object.freeze({ rows: Object.freeze(rows), authenticated: Object.freeze(authenticated), ids: Object.freeze([...source.ids]),
    cost: Object.freeze({ metadataReads: source.cost.metadataReads, bodyReads }),
    async refresh(ids: readonly string[]) { return registryObservation<T>(await source.refresh(ids), want, undefined, undefined, next); } });
}

/** Decode only matching scope bodies; generic callers retain the original single-chain behavior. */
function registryObservation<T>(source: StorageObservation, want: string,
  validate: (record: StorageRecord) => void = () => {}, previous?: { source: StorageObservation; observation: RegistryObservation<T> },
  reuse?: ReadonlyMap<string, object>): RegistryObservation<T> {
  if (reuse !== undefined && source.readAuthenticatedMany !== undefined) return authenticatedRegistryObservation<T>(source, want, reuse);
  let bodyReads = 0;
  const rows: RegistryRow<T>[] = [];
  const batch = source.readSecureMany;
  const pending: { record: StorageRecord; held: Persisted; old: RegistryRow<T> | undefined }[] = [];
  const ids: string[] = [];
  const oldRecords = new Set(previous?.source.records), oldRows = new Map<string, RegistryRow<T>>();
  for (const row of previous?.observation.rows ?? []) {
    const key = JSON.stringify([row.id, row.version]);
    if (!oldRows.has(key)) oldRows.set(key, row);
  }
  for (const record of source.records) {
    if (record === undefined) continue;
    validate(record);
    if (record.tombstoned || !isPlainRecord(record.metadata) || record.metadata.scope !== want) continue;
    const held = decodeMetadata(record, isPersistedRow, "registry row");
    if (record.id !== `${held.scope}.${held.rowId}.v${held.version}`)
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The observed registry identity is damaged.");
    const old = oldRecords.has(record) ? oldRows.get(JSON.stringify([held.rowId, held.version])) : undefined;
    if (batch !== undefined) {
      pending.push({ record, held, old });
      if (old === undefined) ids.push(record.id);
      continue;
    }
    if (old !== undefined) { rows.push(old); continue; }
    const bytes = source.readSecure(record.id); bodyReads += 1;
    let value: T;
    try { value = JSON.parse(new TextDecoder().decode(bytes)) as T; }
    catch { throw badRegistryBody(); }
    finally { bytes.fill(0); }
    rows.push({ id: held.rowId, at: record.version, version: held.version, state: held.state, shape: held.shape, value });
  }
  if (batch !== undefined) {
    const bodies = ids.length === 0 ? [] : batch.call(source, Object.freeze(ids));
    try {
      if (!Array.isArray(bodies) || bodies.length !== ids.length || bodies.length > 1000
        || bodies.some(bytes => !(bytes instanceof Uint8Array)))
        throw createPrologueError("HOST_RESPONSE_INVALID", "The observed body batch has an invalid size.");
      bodyReads += bodies.length;
      let index = 0;
      for (const { record, held, old } of pending) {
        if (old !== undefined) { rows.push(old); continue; }
        let value: T;
        try { value = JSON.parse(new TextDecoder().decode(bodies[index++])) as T; }
        catch { throw badRegistryBody(); }
        rows.push({ id: held.rowId, at: record.version, version: held.version, state: held.state, shape: held.shape, value });
      }
    } finally {
      if (Array.isArray(bodies)) for (const bytes of bodies) if (bytes instanceof Uint8Array) bytes.fill(0);
    }
  }
  const observation: RegistryObservation<T> = Object.freeze({ rows: Object.freeze(rows),
    ids: Object.freeze([...source.ids]), cost: Object.freeze({ metadataReads: source.cost.metadataReads, bodyReads }),
    async refresh(ids: readonly string[]) { return registryObservation(await source.refresh(ids), want, validate, { source, observation }); },
  });
  return observation;
}

async function observeRegistryList<T>(input: { readonly store: ScopedStorage; readonly kind: string }, scope: RegistryScope,
  reuse?: ReadonlyMap<string, object>): Promise<readonly RegistryObservation<T>[]> {
  const reader = input.store.observations(input.kind)!;
  const want = scopeKey(scope), candidate = `${want}.`;
  let prefix: string | undefined;
  if (reader.pagePrefix !== undefined && !candidate.includes(OWNER_SEPARATOR)) {
    // Previously legal empty scopes may not fit a storage address. Preserve their
    // ordinary enumeration rather than imposing a new scope-name restriction.
    try { prefix = assertStorageSegment(candidate, "id"); }
    catch (error) { if (!isPrologueError(error) || error.code !== "STORAGE_KEY_INVALID") throw error; }
  }
  const pages: RegistryObservation<T>[] = [];
  let cursor: string | undefined;
  for (;;) {
    const query = { limit: 200, ...(cursor === undefined ? {} : { cursor }), ...(reuse === undefined ? {} : { retainAuthentication: true as const }) };
    const page = prefix === undefined ? await reader.page(query) : await reader.pagePrefix!({ ...query, prefix });
    pages.push(registryObservation<T>(page.observation, want, undefined, undefined, reuse));
    if (page.cursor === undefined) break;
    if (page.cursor === cursor) throw createPrologueError("HOST_RESPONSE_INVALID", "Storage returned a non-progressing continuation.");
    cursor = page.cursor;
  }
  return Object.freeze(pages);
}

/** Consume one bounded Host page without decrypting foreign scopes. */
async function scanRegistryRows<T>(input: { readonly store: ScopedStorageReader; readonly kind: string },
  scope: RegistryScope, query: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }, validated = false): Promise<RegistryScanPage<T>> {
  const { limit, cursor, signal } = query;
  const want = scopeKey(scope);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw createPrologueError("STORAGE_KEY_INVALID", "A registry scan needs a limit from 1 to 1000.");
  }
  const check = (): void => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "That registry scan was cancelled.");
  };
  check();
  const observer = input.store.observations?.(input.kind);
  const captured = observer === undefined ? undefined : await observer.page({ limit, ...(cursor === undefined ? {} : { cursor }) });
  const page = captured === undefined ? await input.store.list({ kind: input.kind, limit,
    ...(cursor === undefined ? {} : { cursor }) }) : { records: captured.observation.records.filter((r): r is StorageRecord => r !== undefined),
      cost: captured.cost, ...(captured.cursor === undefined ? {} : { cursor: captured.cursor }),
      ...(captured.damaged === undefined ? {} : { damaged: captured.damaged }) };
  const damaged = page.damaged === undefined || page.damaged.length === 0 ? {} : { damaged: Object.freeze([...page.damaged]) };
  check();
  if (page.records.length > limit || (page.cursor !== undefined && page.cursor === cursor)
    || (page.cost !== undefined && (!Number.isSafeInteger(page.cost.scanned) || page.cost.scanned < page.records.length || page.cost.scanned > limit))) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "The storage list did not respect its bounded continuation contract.");
  }
  let metadataReads = 0;
  let bodyReads = 0;
  const validate = (record: StorageRecord): void => {
    if (!validated) return;
    const identity = registryIdentity(record);
    if (!identity.valid || (!identity.cleared && (
      (identity.scope !== "global" && !/^(session|project|owner)\..+$/.test(identity.scope))
      || (identity.scope !== want && record.id.startsWith(`${want}.`)))))
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A registry scan encountered an unclassifiable stored identity.");
  };
  if (captured !== undefined) {
    const observation = registryObservation<T>(captured.observation, want, validate);
    check();
    return Object.freeze({ rows: observation.rows, observation, exhausted: captured.cursor === undefined, ...damaged,
      ...(captured.cursor === undefined ? {} : { cursor: captured.cursor }), scanned: captured.cost.scanned,
      cost: Object.freeze({ ...captured.cost, bodyReads: observation.cost.bodyReads }) });
  }
  const reader = {
    async get(request: { kind: string; id: string }) {
      check(); metadataReads += 1;
      const record = await input.store.get(request);
      if (record !== undefined) validate(record);
      return record;
    },
    async readSecure(request: { kind: string; id: string }) { check(); bodyReads += 1; return input.store.readSecure(request); },
  };
  const rows: RegistryRow<T>[] = [];
  for (const record of page.records) {
    check();
    validate(record);
    if (record.tombstoned || !isPlainRecord(record.metadata) || record.metadata.scope !== want) continue;
    const row = await readRegistryRow<T>(reader, input.kind, record.id, want);
    check();
    if (row !== undefined) rows.push(row);
  }
  return Object.freeze({ rows: Object.freeze(rows), exhausted: page.cursor === undefined, ...damaged,
    ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
    scanned: page.cost?.scanned ?? limit,
    cost: Object.freeze({ directoryEntries: page.cost?.directoryEntries ?? "unknown",
      directoryEnumerations: page.cost?.directoryEnumerations ?? "unknown",
      directoryTraversal: page.cost?.directoryTraversal ?? "unknown",
      metadataReads: page.cost === undefined ? "unknown" : page.cost.metadataReads + metadataReads,
      bodyReads }),
  });
}

/** Measure the existing canonical read, including absence and cancellation. */
async function readRegistryRowWithCost<T>(input: { readonly store: ScopedStorage; readonly kind: string },
  scope: RegistryScope, id: string, version: number, options?: { readonly signal?: AbortSignal }) {
  const key = registryRecordId(scope, id, version), want = scopeKey(scope), signal = options?.signal;
  const check = (): void => { if (signal?.aborted) throw createPrologueError("CANCELLED", "That registry read was cancelled."); };
  const observer = input.store.observations(input.kind);
  if (observer !== undefined) {
    check(); const observation = registryObservation<T>(await observer.capture([key]), want); check();
    return { row: observation.rows[0], cost: observation.cost };
  }
  const cost = { metadataReads: 0, bodyReads: 0 };
  const reader = {
    async get(request: { kind: string; id: string }) { check(); cost.metadataReads += 1; return input.store.get(request); },
    async readSecure(request: { kind: string; id: string }) { check(); cost.bodyReads += 1; return input.store.readSecure(request); },
  };
  const row = await readRegistryRow<T>(reader, input.kind, key, want);
  check();
  return Object.freeze({ row, cost: Object.freeze(cost) });
}

/** Existing unbounded enumeration retained for non-management consumers. */
async function listRegistryRows<T>(input: { readonly store: ScopedStorage; readonly kind: string },
  scope: RegistryScope): Promise<readonly RegistryRow<T>[]> {
  if (input.store.observations(input.kind) !== undefined) return (await observeRegistryList<T>(input, scope)).flatMap(page => page.rows);
  const want = scopeKey(scope);
  const out: RegistryRow<T>[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await input.store.list(
      cursor === undefined
        ? { kind: input.kind, limit: 200 }
        : { kind: input.kind, limit: 200, cursor },
    );
    for (const record of page.records) {
      /*
       * 墓碑的不列。
       *
       * **守住它的其实是下面 `readRegistryRow`**：那一句同样认 `tombstoned`，
       * 会把这一行读成「没有」。这一句省的是「为一条已经死掉的记录
       * 去解一次密」——是笔开销，不是一道门。删掉它测试照样全绿，
       * 写明白免得下一个人以为它在守什么。
       */
      if (record.tombstoned) {
        continue;
      }
      // **作用域隔离在这里。** 别的作用域看起来像不存在——连自己说不清属于哪个作用域的记录也是：
      // 它不在任何人的视野里。真属于这个作用域而形状坏了的，下面 `readRegistryRow` 会明确失败。
      if (!isPlainRecord(record.metadata) || record.metadata.scope !== want) {
        continue;
      }
      const row = await readRegistryRow<T>(input.store, input.kind, record.id);
      if (row !== undefined) {
        out.push(row);
      }
    }
    if (page.cursor === undefined) break;
    if (seenCursors.has(page.cursor)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "The storage list cursor did not advance.");
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
  }
  return Object.freeze(out);
}

/**
 * 逐行容错的那一种列法：一页一页列元数据，每一行单独读。**只有这一行自己坏了才容错**：Host 报信封读不出（`damaged`）、
 * 元数据或身份对不上（`STORAGE_RECONCILE_REQUIRED`）、正文不是能读的 JSON；交给 `onUnreadable`（读得出行编号时带上，和盘上
 * 编号），别的照常。存储读不了、读的时候那一行变了这类一时的源级错误照旧整次失败。钥匙解不开（`STORAGE_ENCRYPTION_UNAVAILABLE`，
 * 坏密文和拿不到钥匙同一个码）先在这一次里重读一遍；仍解不开的，有别的正文读通了就按这几行坏了，全都解不开按源级整次失败。
 * 编号按 `<作用域>.<行编号>.v<版本>` 认行编号，认不出交 `undefined`。
 */
async function listRegistryRowsTolerant<T>(input: { readonly store: ScopedStorage; readonly kind: string },
  scope: RegistryScope, onUnreadable: (rowId: string | undefined, recordId: string) => void): Promise<readonly RegistryRow<T>[]> {
  const want = scopeKey(scope);
  const out: RegistryRow<T>[] = [];
  const seenCursors = new Set<string>();
  const rowIdOf = (recordId: string): string | undefined => {
    const match = recordId.startsWith(`${want}.`) ? /^(.+)\.v\d+$/.exec(recordId.slice(want.length + 1)) : null;
    return match?.[1];
  };
  const rowDamaged = (error: unknown): boolean =>
    BAD_ROW_BODIES.has(error as object) || (isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED");
  const keyRefused = (error: unknown): boolean => isPrologueError(error) && error.code === "STORAGE_ENCRYPTION_UNAVAILABLE";
  const refused: { readonly rowId: string | undefined; readonly recordId: string; readonly error: unknown }[] = [];
  const bad: { readonly rowId: string | undefined; readonly recordId: string }[] = [];
  let opened = 0;
  const read = async (recordId: string): Promise<RegistryRow<T> | undefined> => readRegistryRow<T>(input.store, input.kind, recordId);
  let cursor: string | undefined;
  for (;;) {
    const page = await input.store.list(cursor === undefined ? { kind: input.kind, limit: 200 } : { kind: input.kind, limit: 200, cursor });
    for (const record of page.records) {
      if (record.tombstoned) continue;
      if (!isPlainRecord(record.metadata) || record.metadata.scope !== want) {
        if (!isPersistedRow(record.metadata) && rowIdOf(record.id) !== undefined) bad.push({ rowId: rowIdOf(record.id), recordId: record.id });
        continue;
      }
      const rowId = typeof record.metadata.rowId === "string" ? record.metadata.rowId : rowIdOf(record.id);
      try {
        const row = await read(record.id);
        opened += 1;
        if (row !== undefined) out.push(row);
      } catch (error) {
        if (rowDamaged(error)) {
          // 正文解开了才算钥匙在（元数据坏了的那一行还没读到正文）。
          if (BAD_ROW_BODIES.has(error as object)) opened += 1;
          bad.push({ rowId, recordId: record.id });
          continue;
        }
        if (!keyRefused(error)) throw error;
        // 钥匙那一下可能只是一时拿不到：同一次里再读一遍。
        try {
          const row = await read(record.id);
          opened += 1;
          if (row !== undefined) out.push(row);
        } catch (again) {
          if (rowDamaged(again)) {
            if (BAD_ROW_BODIES.has(again as object)) opened += 1;
            bad.push({ rowId, recordId: record.id });
          } else if (keyRefused(again)) {
            refused.push({ rowId, recordId: record.id, error: again });
          } else {
            throw again;
          }
        }
      }
    }
    for (const id of page.damaged ?? []) {
      if (id.startsWith(`${want}.`)) bad.push({ rowId: rowIdOf(id), recordId: id });
    }
    if (page.cursor === undefined) break;
    if (seenCursors.has(page.cursor)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "The storage list cursor did not advance.");
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
  }
  // 解不开的那几行：别的正文都解不开（含只有这一行）时说不清是这几行坏了还是钥匙不在，按源级整次失败。
  if (refused.length > 0 && opened === 0) throw refused[0]!.error;
  for (const one of [...bad, ...refused]) onUnreadable(one.rowId, one.recordId);
  return Object.freeze(out);
}

/** Whole-App metadata coverage. No secure content is read by this maintenance port. */
async function scanRegistryIdentities(input: { readonly store: ScopedStorageReader; readonly kind: string },
  { limit, cursor, signal }: { readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw createPrologueError("STORAGE_KEY_INVALID", "A registry scan needs a limit from 1 to 1000.");
  const check = () => { if (signal?.aborted) throw createPrologueError("CANCELLED", "That registry scan was cancelled."); };
  const read = async () => {
    check();
    const page = await input.store.list({ kind: input.kind, limit, ...(cursor === undefined ? {} : { cursor }) });
    check();
    if (page.records.length > limit || (page.cursor !== undefined && page.cursor === cursor)
      || (page.cost !== undefined && (!Number.isSafeInteger(page.cost.scanned) || page.cost.scanned < page.records.length || page.cost.scanned > limit))) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "The storage list did not respect its bounded continuation contract.");
    }
    return page;
  };
  const page = await read();
  // Retain only metadata, including cleared/invalid rows and an empty boundary.
  // Opaque cursor ciphertext may change while the continuation remains the same.
  const observed = stableStringify({ records: page.records, exhausted: page.cursor === undefined });
  const records = page.records.map(registryIdentity);
  return Object.freeze({ records: Object.freeze(records), exhausted: page.cursor === undefined,
    ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
    async verify() {
      const current = await read();
      if (stableStringify({ records: current.records, exhausted: current.cursor === undefined }) !== observed)
        throw createPrologueError("STORAGE_CONFLICT", "A registry metadata page changed during inspection.");
    } });
}

async function retireRegistryRow(
  input: { readonly store: ScopedStorage; readonly kind: string },
  scope: RegistryScope,
  id: string,
  version: number,
): Promise<void> {
  const recordKey = registryRecordId(scope, id, version);
  const current = await input.store.get({ kind: input.kind, id: recordKey });
  if (current === undefined || current.tombstoned) {
    return;
  }
  const held = decodeMetadata(current, isPersistedRow, "registry row");
  assertRowMatchesIdentity(held, scopeKey(scope), id, version);
  const bytes = await input.store.readSecure({ kind: input.kind, id: recordKey });
  try {
    await input.store.commit({
      kind: input.kind,
      id: recordKey,
      expectedVersion: current.version,
      metadata: encodeMetadata({ ...held, state: "retired" } satisfies Persisted),
      secureBody: bytes,
    });
  } finally {
    bytes.fill(0);
  }
}

async function purgeRegistryRow(
  input: { readonly store: ScopedStorage; readonly kind: string },
  scope: RegistryScope,
  id: string,
  version: number,
  options?: Parameters<RegistryStore<unknown>["purge"]>[3],
): Promise<void> {
  const recordKey = registryRecordId(scope, id, version);
  const current = await input.store.get({ kind: input.kind, id: recordKey });
  if (current === undefined) {
    return;
  }
  if (!current.tombstoned) {
    const held = decodeMetadata(current, isPersistedRow, "registry row");
    assertRowMatchesIdentity(held, scopeKey(scope), id, version);
  }
  if (options?.expectedAt !== undefined && current.version !== options.expectedAt) {
    throw createPrologueError("STORAGE_CONFLICT", "That registry row changed before it could be purged.");
  }
  if (!current.tombstoned) {
    const assertCurrent = await options?.beforeCommit?.();
    assertCurrent?.();
    if (options?.signal?.aborted) throw createPrologueError("CANCELLED", "That registry purge was cancelled before commit dispatch.");
    await input.store.remove({
      kind: input.kind,
      id: recordKey,
      expectedVersion: current.version,
    });
  }
  if (options?.retainIdentity !== true) {
    const assertCurrent = await options?.beforeCommit?.();
    assertCurrent?.();
    if (options?.signal?.aborted) throw createPrologueError("CANCELLED", "That registry purge was cancelled before physical deletion.");
    await input.store.purge({ kind: input.kind, id: recordKey });
  }
}

export function createRegistryStore<T>(input: {
  readonly store: ScopedStorage;
  /** 存储里的种类名。**一张表一个**，不共用。 */
  readonly kind: string;
}): RegistryStore<T> {
  const encode = (value: T): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
  /** One row's Host commit, after the identity, shape and retirement checks every write shares. */
  const prepare = async ({ scope, id, version, shape, value, expectedAt }: {
    readonly scope: RegistryScope; readonly id: string; readonly version: number; readonly shape: number; readonly value: T; readonly expectedAt?: number;
  }): Promise<StorageCommitInput> => {
    const recordKey = registryRecordId(scope, id, version);
    const current = await input.store.get({ kind: input.kind, id: recordKey });
    if (current?.tombstoned && expectedAt !== current.version) {
      // 清除之后的写默认挡住（迟到的写不能把删掉的东西写回来）；要按原身份
      // 重建，就点名墓碑那一版（`identity()` 读得到），这是明确的出口。
      throw createPrologueError(
        "STORAGE_CONFLICT",
        "This registry identity was cleared; rebuild it by naming the cleared version as expectedAt.",
      );
    }
    const wantScope = scopeKey(scope);
    const held = current === undefined || current.tombstoned ? undefined : decodeMetadata(current, isPersistedRow, "registry row");
    if (held !== undefined) {
      assertRowMatchesIdentity(held, wantScope, id, version);
    }
    if (held !== undefined && held.shape > shape) {
      throw createPrologueError("REGISTRY_SHAPE_AHEAD", "A newer registry shape cannot be overwritten by an older writer.");
    }
    if (held?.state === "retired") {
      throw createPrologueError(
        "REGISTRY_VERSION_RETIRED",
        `Version ${version} of "${id}" was retired; publish a new version instead of reusing that number.`,
      );
    }
    return {
      kind: input.kind,
      id: recordKey,
      expectedVersion: expectedAt ?? current?.version ?? 0,
      metadata: encodeMetadata({ scope: wantScope, rowId: id, version, state: "active", shape } satisfies Persisted),
      secureBody: encode(value),
    };
  };

  return {
    ...(input.store.observations(input.kind) === undefined ? {} : { assertReadable: () => input.store.observations(input.kind)!.assertCurrent(), observations: (scope: RegistryScope) => ({ list: (reuse?: ReadonlyMap<string, object>) => observeRegistryList<T>(input, scope, reuse) }) }),
    async put({ scope, id, version, shape, value, expectedAt, signal, beforeCommit }): Promise<RegistryWriteReceipt> {
      const commit = await prepare({ scope, id, version, shape, value, ...(expectedAt === undefined ? {} : { expectedAt }) });
      const assertCurrent = await beforeCommit?.();
      assertCurrent?.();
      if (signal?.aborted) throw createPrologueError("CANCELLED", "That registry write was cancelled before commit dispatch.");
      const committed = await input.store.commit(commit);
      return { id, version, at: committed.version };
    },

    async putBatch(rows, options = {}): Promise<readonly RegistryWriteReceipt[]> {
      const commits = [];
      for (const row of rows) commits.push(await prepare(row));
      const assertCurrent = await options.beforeCommit?.();
      assertCurrent?.();
      if (options.signal?.aborted) throw createPrologueError("CANCELLED", "That registry write was cancelled before commit dispatch.");
      const committed = await input.store.commitBatch(commits);
      return rows.map((row, at) => ({ id: row.id, version: row.version, at: committed[at]!.version }));
    },

    async get(scope, id, version): Promise<RegistryRow<T> | undefined> {
      return readRegistryRow<T>(input.store, input.kind, registryRecordId(scope, id, version), scopeKey(scope), { rowId: id, version });
    },
    async identity(scope, id, version) {
      const record = await input.store.get({ kind: input.kind, id: registryRecordId(scope, id, version) });
      if (record === undefined) return undefined;
      if (!record.tombstoned) {
        const held = decodeMetadata(record, isPersistedRow, "registry row");
        if (held.scope !== scopeKey(scope) || held.rowId !== id || held.version !== version) return undefined;
      }
      return { at: record.version, tombstoned: record.tombstoned };
    },

    read: (scope, id, version, options) => readRegistryRowWithCost<T>(input, scope, id, version, options),
    scan: (scope, query) => scanRegistryRows<T>(input, scope, query),
    scanValidated: (scope, query) => scanRegistryRows<T>(input, scope, query, true),
    scanIdentities: (query) => scanRegistryIdentities(input, query),
    inspectIdentity: (scope, id, version) => inspectRegistryIdentity(input, scope, id, version),
    list: (scope, options) => options?.onUnreadable === undefined ? listRegistryRows<T>(input, scope)
      : listRegistryRowsTolerant<T>(input, scope, options.onUnreadable),
    retire: (scope, id, version) => retireRegistryRow(input, scope, id, version),
    purge: (scope, id, version, options) => purgeRegistryRow(input, scope, id, version, options),

    async migrate({ scope, to, step }): Promise<{
      readonly migrated: number;
      readonly steps: readonly number[];
    }> {
      const rows = await this.list(scope);
      const steps: number[] = [];
      let migrated = 0;
      for (const row of rows) {
        if (row.state === "retired") continue;
        if (row.shape > to) {
          /*
           * 这一行比这个构建还新。
           *
           * **不当新行改**：拿这一版代码的假设去写一份按更新的假设存
           * 下来的数据，写出来的东西两边都读不对。停在这儿，说出来。
           */
          throw createPrologueError(
            "REGISTRY_SHAPE_AHEAD",
            `"${row.id}" is at shape ${row.shape}; this build only understands ${to}.`,
          );
        }
        let value = row.value;
        // **一步一步走。** 跨两版一次改完，出了错没人说得清停在哪儿。
        for (let at = row.shape; at < to; at += 1) {
          value = step(at, value);
          steps.push(at + 1);
        }
        if (row.shape !== to) {
          await this.put({ scope, id: row.id, version: row.version, shape: to, value, expectedAt: row.at });
          migrated += 1;
        }
      }
      return { migrated, steps: Object.freeze(steps) };
    },
  };
}


/** Strict identity check of one exact registry address: header, scope, id and version must all agree. */
async function inspectRegistryIdentity(input: { readonly store: ScopedStorageReader; readonly kind: string }, scope: RegistryScope, id: string, version: number) {
  const key = registryRecordId(scope, id, version);
  const record = await input.store.get({ kind: input.kind, id: key });
  if (record === undefined) return undefined;
  const checked = registryIdentity(record);
  if (!checked.valid || !checked.cleared && (checked.scope !== scopeKey(scope) || checked.id !== id || checked.version !== version))
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "That registry identity cannot be verified.");
  return { at: record.version, tombstoned: checked.cleared };
}
