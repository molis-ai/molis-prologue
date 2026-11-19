import { DEFAULT_MEMORY_CONTENT_LIMITS, memoryDataFields, snapshotMemoryContent } from "./content.js";
import {
  createPrologueError,
  isPrologueError,
  redactRawPaths,
  redactSecrets,
  stableStringify,
} from "../../kernel/core/index.js";
import { assertMemoryMeta, type MemoryBusinessKey, type MemoryEntry, type MemoryMeta, type MemoryScope, type MemoryStore } from "./memory.js";
import { attachImportIntendedState, type ImportIntendedState } from "./memory-mutations.js";
import { appendCreationId } from "./memory-storage.js";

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
export const MEMORY_EXPORT_VERSION = 2;

/** 导出的有界结构化信息：不含本机/会话局部引用与旧 goals 字段。 */
export type ExportedMemoryMeta = Omit<MemoryMeta, "sessionRef" | "appliesWhen"> & {
  readonly appliesWhen?: Omit<NonNullable<MemoryMeta["appliesWhen"]>, "goals">;
};

/** 导出的生命周期状态（暂停或停用原因同样经脱敏）。 */
export type ExportedMemoryState =
  | { readonly status: "active" }
  | { readonly status: "paused" | "disabled"; readonly reason: string; readonly atMs: number };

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
  readonly key?: MemoryBusinessKey;
  readonly meta?: ExportedMemoryMeta;
  readonly state?: ExportedMemoryState;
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

function scrub(text: string): {
  readonly text: string;
  readonly credentials: number;
  readonly paths: number;
} {
  const noKeys = redactSecrets(text, "[redacted credential]");
  const noPaths = redactRawPaths(noKeys.text, "[redacted path]", { includeAnyMultiSegmentUnix: true });
  return { text: noPaths.text, credentials: noKeys.count, paths: noPaths.count };
}

function scrubStringList(items: readonly string[]): {
  readonly items: readonly string[];
  readonly credentials: number;
  readonly paths: number;
} {
  let credentials = 0;
  let paths = 0;
  const cleaned = items.map((item) => {
    const out = scrub(item);
    credentials += out.credentials;
    paths += out.paths;
    return out.text;
  });
  return { items: Object.freeze(cleaned), credentials, paths };
}

function scrubMeta(meta: MemoryMeta): {
  readonly meta: ExportedMemoryMeta;
  readonly credentials: number;
  readonly paths: number;
} {
  let credentials = 0;
  let paths = 0;
  const { sessionRef: _sessionRef, appliesWhen, evidence, kind, source, namespace, ...rest } = meta;
  const cleanOptional = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    const out = scrub(value);
    credentials += out.credentials;
    paths += out.paths;
    return out.text;
  };
  const cleanKind = cleanOptional(kind);
  const cleanSource = cleanOptional(source);
  const cleanNamespace = cleanOptional(namespace);
  let cleanWhen: ExportedMemoryMeta["appliesWhen"] | undefined;
  if (appliesWhen !== undefined) {
    const { goals: _goals, task, plugins, objectKinds, objects, ...whenRest } = appliesWhen;
    const cleanTask = cleanOptional(task);
    const cleanPlugins = plugins === undefined ? undefined : scrubStringList(plugins);
    const cleanObjectKinds = objectKinds === undefined ? undefined : scrubStringList(objectKinds);
    credentials += (cleanPlugins?.credentials ?? 0) + (cleanObjectKinds?.credentials ?? 0);
    paths += (cleanPlugins?.paths ?? 0) + (cleanObjectKinds?.paths ?? 0);
    const cleanObjects = objects === undefined ? undefined : Object.freeze(objects.map((obj) => Object.freeze({
      plugin: cleanOptional(obj.plugin)!,
      kind: cleanOptional(obj.kind)!,
      id: cleanOptional(obj.id)!,
    })));
    const nextWhen = {
      ...whenRest,
      ...(cleanPlugins === undefined ? {} : { plugins: cleanPlugins.items }),
      ...(cleanObjectKinds === undefined ? {} : { objectKinds: cleanObjectKinds.items }),
      ...(cleanObjects === undefined ? {} : { objects: cleanObjects }),
      ...(cleanTask === undefined ? {} : { task: cleanTask }),
    };
    if (Object.keys(nextWhen).length > 0) {
      cleanWhen = Object.freeze(nextWhen);
    }
  }
  let cleanEvidence: ExportedMemoryMeta["evidence"] | undefined;
  if (evidence !== undefined) {
    cleanEvidence = Object.freeze(evidence.map((item) => {
      const cleanEvidenceKind = cleanOptional(item.kind)!;
      const cleanText = cleanOptional(item.text);
      const cleanRef = cleanOptional(item.ref);
      return Object.freeze({
        ...item,
        kind: cleanEvidenceKind,
        ...(cleanText === undefined ? {} : { text: cleanText }),
        ...(cleanRef === undefined ? {} : { ref: cleanRef }),
      });
    }));
  }
  return {
    meta: Object.freeze({
      ...rest,
      ...(cleanKind === undefined ? {} : { kind: cleanKind }),
      ...(cleanSource === undefined ? {} : { source: cleanSource }),
      ...(cleanNamespace === undefined ? {} : { namespace: cleanNamespace }),
      ...(cleanWhen === undefined ? {} : { appliesWhen: cleanWhen }),
      ...(cleanEvidence === undefined ? {} : { evidence: cleanEvidence }),
    }),
    credentials,
    paths,
  };
}

function scrubState(entry: MemoryEntry): {
  readonly state: ExportedMemoryState;
  readonly credentials: number;
  readonly paths: number;
} {
  if (entry.disabled !== undefined) {
    const clean = scrub(entry.disabled.reason);
    return {
      state: Object.freeze({ status: "disabled", reason: clean.text, atMs: entry.disabled.atMs }),
      credentials: clean.credentials,
      paths: clean.paths,
    };
  }
  if (entry.paused !== undefined) {
    const clean = scrub(entry.paused.reason);
    return {
      state: Object.freeze({ status: "paused", reason: clean.text, atMs: entry.paused.atMs }),
      credentials: clean.credentials,
      paths: clean.paths,
    };
  }
  return { state: Object.freeze({ status: "active" }), credentials: 0, paths: 0 };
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
    const cleanTags = scrubStringList(entry.tags);
    const cleanKeyDomain = entry.key === undefined ? undefined : scrub(entry.key.domain);
    const cleanKeyVal = entry.key === undefined ? undefined : scrub(entry.key.key);
    const cleanMeta = scrubMeta(entry.meta);
    const cleanState = scrubState(entry);
    credentials +=
      clean.credentials +
      cleanOrigin.credentials +
      cleanTags.credentials +
      (cleanKeyDomain?.credentials ?? 0) +
      (cleanKeyVal?.credentials ?? 0) +
      cleanMeta.credentials +
      cleanState.credentials;
    paths +=
      clean.paths +
      cleanOrigin.paths +
      cleanTags.paths +
      (cleanKeyDomain?.paths ?? 0) +
      (cleanKeyVal?.paths ?? 0) +
      cleanMeta.paths +
      cleanState.paths;
    entries.push(Object.freeze({
      scope: entry.scope,
      owner: entry.owner,
      text: clean.text,
      origin: cleanOrigin.text,
      tags: cleanTags.items,
      ...(cleanKeyDomain === undefined || cleanKeyVal === undefined
        ? {}
        : { key: Object.freeze({ domain: cleanKeyDomain.text, key: cleanKeyVal.text }) }),
      meta: cleanMeta.meta,
      state: cleanState.state,
    }));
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
  const unreadable = (message: string): never => {
    throw createPrologueError("MEMORY_PACKAGE_UNREADABLE", message);
  };
  if (pack === null || typeof pack !== "object" || Array.isArray(pack)) {
    unreadable("That memory package is not an object.");
  }
  if (pack.version !== MEMORY_EXPORT_VERSION) {
    unreadable(
      `That package is version ${pack.version}; this build reads ${MEMORY_EXPORT_VERSION} and will not partially read another.`,
    );
  }
  if (!Array.isArray(pack.entries)) {
    unreadable("That package has no entries list.");
  }
  if (pack.ownerMapping === null || typeof pack.ownerMapping !== "object" || Array.isArray(pack.ownerMapping)) {
    unreadable("That package has an invalid owner mapping; nothing was imported.");
  }
  for (const [fromOwner, toOwner] of Object.entries(pack.ownerMapping)) {
    if (!fromOwner.trim() || typeof toOwner !== "string" || !toOwner.trim()) {
      unreadable("That package has an invalid owner mapping; nothing was imported.");
    }
  }
  for (const [at, one] of pack.entries.entries()) {
    if (one === null || typeof one !== "object" || Array.isArray(one)
      || Object.keys(one).some((key) => !["scope", "owner", "text", "origin", "tags", "key", "meta", "state"].includes(key))
      || !["user", "app", "character", "session", "project"].includes(one.scope)
      || typeof one.text !== "string" || typeof one.owner !== "string" || !one.owner.trim()
      || typeof one.origin !== "string" || !Array.isArray(one.tags)
      || one.tags.some((tag) => typeof tag !== "string")) {
      // 包损坏 → **拒绝，不半导入**。
      unreadable(`Entry ${at} in that package is not readable; nothing was imported.`);
    }
    if (one.key !== undefined) {
      if (one.key === null || typeof one.key !== "object" || Array.isArray(one.key)
        || Object.keys(one.key).some((key) => !["domain", "key"].includes(key))
        || typeof one.key.domain !== "string" || !one.key.domain.trim()
        || typeof one.key.key !== "string" || !one.key.key.trim()) {
        unreadable(`Entry ${at} in that package has an invalid business key; nothing was imported.`);
      }
    }
    if (one.meta !== undefined) {
      if (one.meta === null || typeof one.meta !== "object" || Array.isArray(one.meta)
        || "sessionRef" in one.meta
        || (one.meta.appliesWhen !== undefined && (one.meta.appliesWhen === null || typeof one.meta.appliesWhen !== "object" || Array.isArray(one.meta.appliesWhen) || "goals" in one.meta.appliesWhen))) {
        unreadable(`Entry ${at} in that package has unsupported metadata; nothing was imported.`);
      }
      assertMemoryMeta(one.meta);
    }
    if (one.state !== undefined) {
      if (one.state === null || typeof one.state !== "object" || Array.isArray(one.state)) {
        unreadable(`Entry ${at} in that package has an invalid state; nothing was imported.`);
      }
      if (one.state.status === "active") {
        if (Object.keys(one.state).length !== 1) unreadable(`Entry ${at} in that package has an invalid active state; nothing was imported.`);
      } else if (one.state.status === "paused" || one.state.status === "disabled") {
        if (Object.keys(one.state).some((key) => !["status", "reason", "atMs"].includes(key))
          || typeof one.state.reason !== "string" || !one.state.reason.trim() || one.state.reason.length > 200
          || (one.state.atMs !== undefined && (typeof one.state.atMs !== "number" || !Number.isFinite(one.state.atMs)))) {
          unreadable(`Entry ${at} in that package has an invalid ${one.state.status} state; nothing was imported.`);
        }
      } else {
        unreadable(`Entry ${at} in that package has an unknown state; nothing was imported.`);
      }
    }
  }
}

function canonicalImportState(state: ExportedMemoryState | undefined): ImportIntendedState {
  if (state === undefined || state.status === "active") return { status: "active" };
  return { status: state.status, reason: state.reason };
}

async function applyImportedState(
  store: MemoryStore,
  entry: MemoryEntry,
  state: ExportedMemoryState | undefined,
  itemOperationId: string,
  signal?: AbortSignal,
): Promise<{ readonly entry: MemoryEntry; readonly applied: boolean }> {
  if (entry.version !== 1) return { entry, applied: false };
  try {
    if (state?.status === "paused" && entry.paused === undefined && entry.disabled === undefined) {
      const updated = await store.pause(entry.ref, state.reason, {
        expectedVersion: 1,
        operationId: `${itemOperationId}.state`,
        ...(signal === undefined ? {} : { signal }),
      });
      return { entry: updated, applied: true };
    }
    if (state?.status === "disabled" && entry.disabled === undefined && entry.paused === undefined) {
      const updated = await store.disable(entry.ref, state.reason, {
        expectedVersion: 1,
        operationId: `${itemOperationId}.state`,
        ...(signal === undefined ? {} : { signal }),
      });
      return { entry: updated, applied: true };
    }
  } catch (error) {
    if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") {
      return { entry, applied: false };
    }
    throw error;
  }
  return { entry, applied: false };
}

function upsertScopeCache(list: MemoryEntry[], next: MemoryEntry): void {
  const index = list.findIndex((each) => each.ref.id === next.ref.id);
  if (index >= 0) list[index] = next;
  else list.push(next);
}

async function writeImportedMemory(
  store: MemoryStore,
  one: ExportedMemory,
  owner: string,
  itemOperationId: string,
  signal?: AbortSignal,
): Promise<MemoryEntry> {
  const controller = new AbortController();
  const onAbort = (): void => {
    controller.abort(signal?.reason);
  };
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener("abort", onAbort, { once: true });
  attachImportIntendedState(controller.signal, canonicalImportState(one.state));
  const shared = {
    scope: one.scope,
    owner,
    text: one.text,
    origin: one.origin,
    tags: one.tags,
    ...(one.meta === undefined ? {} : { meta: one.meta }),
    signal: controller.signal,
  };
  try {
    return await (one.key !== undefined
      ? store.write({ mode: "reject", key: one.key, expectedVersion: 0, operationId: itemOperationId, ...shared })
      : store.write({ idempotencyKey: itemOperationId, ...shared }));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

async function importOneEntry(
  store: MemoryStore,
  one: ExportedMemory,
  owner: string,
  itemOperationId: string,
  existingList: MemoryEntry[],
  signal?: AbortSignal,
): Promise<"written" | "skipped"> {
  if (one.key !== undefined) {
    const existedBefore = existingList.some(
      (each) => stableStringify(each.key) === stableStringify(one.key) && each.meta.namespace === one.meta?.namespace,
    );
    let entry: MemoryEntry;
    try {
      entry = await writeImportedMemory(store, one, owner, itemOperationId, signal);
    } catch (error) {
      if (isPrologueError(error) && error.code === "STORAGE_CONFLICT") return "skipped";
      throw error;
    }
    upsertScopeCache(existingList, entry);
    const transitioned = await applyImportedState(store, entry, one.state, itemOperationId, signal);
    upsertScopeCache(existingList, transitioned.entry);
    return !existedBefore || transitioned.applied ? "written" : "skipped";
  }

  const expectedId = await appendCreationId(one.scope, owner, itemOperationId);
  const ownEntry = existingList.find((each) => each.ref.id === expectedId);
  if (ownEntry === undefined && existingList.some((each) => each.text === one.text)) {
    return "skipped";
  }
  const existedBefore = ownEntry !== undefined;
  const entry = await writeImportedMemory(store, one, owner, itemOperationId, signal);
  upsertScopeCache(existingList, entry);
  const transitioned = await applyImportedState(store, entry, one.state, itemOperationId, signal);
  upsertScopeCache(existingList, transitioned.entry);
  return !existedBefore || transitioned.applied ? "written" : "skipped";
}

/**
 * 导入。
 *
 * **逐条经唯一写入口。** 这个函数只调 `store.write`、状态变更和 `store.list`
 * ——它没有别的写法，所以写入口那几道校验一次都绕不过去。
 */
export async function importMemories(input: {
  readonly store: MemoryStore;
  readonly pack: MemoryPackage;
  /** 同一导入重试沿用；每条只允许创建，不能借导入覆盖已有条目。 */
  readonly operationId: string;
  readonly maxEntries?: number;
  readonly limits?: ExportLimits;
  readonly signal?: AbortSignal;
  /** 每条之间问一次。**一条写到一半不切断。** */
  readonly cancelled?: () => boolean;
}): Promise<MemoryImportReceipt> {
  input = memoryDataFields(input, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  const limits = input.limits === undefined ? undefined : memoryDataFields(input.limits, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  const maxEntries = input.maxEntries ?? limits?.maxEntries ?? DEFAULT_EXPORT_LIMITS.maxEntries;
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > DEFAULT_EXPORT_LIMITS.maxEntries) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory import limit must be a positive integer within the export ceiling.");
  }
  const envelope = memoryDataFields(input.pack, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  if (!Array.isArray(envelope.entries) || envelope.entries.length > maxEntries) {
    throw createPrologueError("MEMORY_PACKAGE_UNREADABLE", "That memory package exceeds the supported entry window.");
  }
  // Check the whole package before the first record is written. This resource
  // window is distinct from each bound writer's per-command content limits.
  const pack = snapshotMemoryContent(envelope, {
    ...DEFAULT_MEMORY_CONTENT_LIMITS,
    maxContentChars: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentChars * maxEntries,
    maxContentNodes: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes * maxEntries,
  });
  assertPackageUsable(pack);
  snapshotMemoryContent(input.operationId, DEFAULT_MEMORY_CONTENT_LIMITS);
  if (typeof input.operationId !== "string" || !input.operationId.trim()) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory import needs a nonempty operation ID.");
  }

  const scopeEntries = new Map<string, MemoryEntry[]>();
  let written = 0;
  let skipped = 0;
  for (const [at, one] of pack.entries.entries()) {
    if (input.signal?.aborted || input.cancelled?.() === true) {
      return { written, skipped, cancelled: true, stoppedAt: at };
    }
    const owner = pack.ownerMapping[one.owner] ?? one.owner;
    const itemOperationId = `import.${input.operationId}.${at}`;
    const cacheKey = `${one.scope}\u0000${owner}`;
    try {
      let existingList = scopeEntries.get(cacheKey);
      if (existingList === undefined) {
        existingList = [...(await input.store.list({ scope: one.scope, owner }))];
        scopeEntries.set(cacheKey, existingList);
      }
      const outcome = await importOneEntry(input.store, one, owner, itemOperationId, existingList, input.signal);
      if (outcome === "written") written += 1;
      else skipped += 1;
    } catch (error) {
      if (isPrologueError(error) && error.code === "CANCELLED") return { written, skipped, cancelled: true, stoppedAt: at };
      throw error;
    }
  }
  return { written, skipped, cancelled: false, stoppedAt: pack.entries.length };
}
