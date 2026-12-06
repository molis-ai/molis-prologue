import { DEFAULT_MEMORY_CONTENT_LIMITS, memoryDataFields, snapshotMemoryContent } from "./content.js";
import {
  createPrologueError,
  isPrologueError,
  redactRawPaths,
  redactSecrets,
  stableStringify,
} from "../../kernel/core/index.js";
import { assertMemoryMeta, type MemoryBusinessKey, type MemoryRecord, type MemoryMeta, type MemoryScope, type MemoryStore } from "./memory.js";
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

/** 导出的生命周期状态（停用原因同样经脱敏）。候选不导出。 */
export type ExportedMemoryState =
  | { readonly status: "active" }
  | { readonly status: "disabled"; readonly reason?: string; readonly atMs: number };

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

/**
 * 一次导出 / 导入的上界。**SDK 不给默认值**——导多少条是 App 的业务判断；
 * 不传就是不设上界。传了就照它办：超了整份不导、不静默截断。
 */
export interface ExportLimits {
  readonly maxEntries: number;
}

function scrub(text: string): {
  readonly text: string;
  readonly credentials: number;
  readonly paths: number;
} {
  const noKeys = redactSecrets(text, "[redacted credential]");
  // 只脱本机绝对路径（家目录、系统根、`file:///`、盘符）。`src/app`、`CI/CD/release`、
  // `/api/v1/users` 这类技术写法是记忆的正文，不是这台机器的位置。
  const noPaths = redactRawPaths(noKeys.text, "[redacted path]");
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
  const { sessionRef: _sessionRef, appliesWhen, evidence, kind, source, namespace, approvedBy, classification, ...rest } = meta;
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
  const cleanApprovedBy: ExportedMemoryMeta["approvedBy"] | undefined =
    approvedBy === undefined
      ? undefined
      : approvedBy.by === "policy"
        ? Object.freeze({
            by: "policy" as const,
            policy: cleanOptional(approvedBy.policy)!,
            version: approvedBy.version,
          })
        : Object.freeze({ by: "person" as const });
  let cleanClassification: ExportedMemoryMeta["classification"] | undefined;
  if (classification !== undefined) {
    const cleanScenes = scrubStringList(classification.scenes);
    credentials += cleanScenes.credentials;
    paths += cleanScenes.paths;
    const cleanLifecycle = cleanOptional(classification.lifecycle)!;
    let cleanExtra: Readonly<Record<string, string | readonly string[]>> | undefined;
    if (classification.extra !== undefined) {
      const nextExtra: Record<string, string | readonly string[]> = {};
      for (const [k, v] of Object.entries(classification.extra)) {
        const scrubbedKey = scrub(k);
        credentials += scrubbedKey.credentials;
        paths += scrubbedKey.paths;
        let outKey = scrubbedKey.text;
        if (Object.hasOwn(nextExtra, outKey)) {
          let suffix = 2;
          while (Object.hasOwn(nextExtra, `${outKey}#${suffix}`)) {
            suffix += 1;
          }
          outKey = `${outKey}#${suffix}`;
        }
        let cleanedValue: string | readonly string[];
        if (Array.isArray(v)) {
          const cleanedList = scrubStringList(v);
          credentials += cleanedList.credentials;
          paths += cleanedList.paths;
          cleanedValue = cleanedList.items;
        } else {
          cleanedValue = cleanOptional(v as string)!;
        }
        Object.defineProperty(nextExtra, outKey, {
          value: cleanedValue,
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
      cleanExtra = Object.freeze(nextExtra);
    }
    cleanClassification = Object.freeze({
      scenes: cleanScenes.items,
      lifecycle: cleanLifecycle,
      ...(cleanExtra === undefined ? {} : { extra: cleanExtra }),
    });
  }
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
      ...(cleanApprovedBy === undefined ? {} : { approvedBy: cleanApprovedBy }),
      ...(cleanClassification === undefined ? {} : { classification: cleanClassification }),
      ...(cleanWhen === undefined ? {} : { appliesWhen: cleanWhen }),
      ...(cleanEvidence === undefined ? {} : { evidence: cleanEvidence }),
    }),
    credentials,
    paths,
  };
}

function scrubState(entry: MemoryRecord): {
  readonly state: ExportedMemoryState;
  readonly credentials: number;
  readonly paths: number;
} {
  if (entry.disabled !== undefined) {
    if (entry.disabled.reason === undefined) {
      return { state: Object.freeze({ status: "disabled", atMs: entry.disabled.atMs }), credentials: 0, paths: 0 };
    }
    const clean = scrub(entry.disabled.reason);
    return {
      state: Object.freeze({ status: "disabled", reason: clean.text, atMs: entry.disabled.atMs }),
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
  const maxEntries = input.limits?.maxEntries;
  const entries: ExportedMemory[] = [];
  let credentials = 0;
  let paths = 0;

  const refs = new Map<string, MemoryRecord["ref"]>();
  for (const one of input.scopes) {
    for (const entry of await input.store.list(one)) refs.set(entry.ref.id, entry.ref);
    if (maxEntries !== undefined && refs.size > maxEntries) {
      throw createPrologueError("MEMORY_EXPORT_TOO_LARGE",
        `That export would carry more than ${maxEntries} entries; nothing was written.`);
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
  /**
   * 包里读不了、被跳过的条目下标（形状坏、业务键坏、带跨机禁带字段、状态坏）。
   * **一条坏不废全包**：其余条目照常经写入口导入，坏的那几条说出来，不当没发生。
   */
  readonly unreadable: readonly number[];
  /** 被取消了吗。取消之后已写入的那些留着——它们经过了正常写入口。 */
  readonly cancelled: boolean;
  /** 停在第几条。全部写完时是条目总数。 */
  readonly stoppedAt: number;
}

/**
 * 校验一个包的外壳：是对象、版本认得、有条目列表、归属重映射合法。
 *
 * **版本不认识就拒绝**，不做「尽力而为地读一部分」。单条条目读不了不在这里拒——
 * 导入时那一条跳过、记进 `unreadable`，其余照常导。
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
}

/** 一条条目读得了吗。读不了的那条导入时跳过，不拖累整包。 */
function entryReadable(one: ExportedMemory): boolean {
  if (one === null || typeof one !== "object" || Array.isArray(one)
    || Object.keys(one).some((key) => !["scope", "owner", "text", "origin", "tags", "key", "meta", "state"].includes(key))
    || !["user", "app", "character", "session", "project"].includes(one.scope)
    || typeof one.text !== "string" || typeof one.owner !== "string" || !one.owner.trim()
    || typeof one.origin !== "string" || !Array.isArray(one.tags)
    || one.tags.some((tag) => typeof tag !== "string")) {
    return false;
  }
  if (one.key !== undefined) {
    if (one.key === null || typeof one.key !== "object" || Array.isArray(one.key)
      || Object.keys(one.key).some((key) => !["domain", "key"].includes(key))
      || typeof one.key.domain !== "string" || !one.key.domain.trim()
      || typeof one.key.key !== "string" || !one.key.key.trim()) {
      return false;
    }
  }
  if (one.meta !== undefined) {
    if (one.meta === null || typeof one.meta !== "object" || Array.isArray(one.meta)
      || "sessionRef" in one.meta
      || (one.meta.appliesWhen !== undefined && (one.meta.appliesWhen === null || typeof one.meta.appliesWhen !== "object" || Array.isArray(one.meta.appliesWhen) || "goals" in one.meta.appliesWhen))) {
      return false;
    }
    try {
      assertMemoryMeta(one.meta, { contentLimits: { ...DEFAULT_MEMORY_CONTENT_LIMITS, maxContentChars: Number.MAX_SAFE_INTEGER } });
    } catch {
      return false;
    }
  }
  if (one.state !== undefined) {
    if (one.state === null || typeof one.state !== "object" || Array.isArray(one.state)) return false;
    if (one.state.status === "active") return Object.keys(one.state).length === 1;
    if (one.state.status !== "disabled") return false;
    const state: { readonly reason?: unknown; readonly atMs?: unknown } = one.state;
    if (Object.keys(one.state).some((key) => !["status", "reason", "atMs"].includes(key))
      || (state.reason !== undefined && (typeof state.reason !== "string" || !state.reason.trim() || state.reason.length > 200))
      || (state.atMs !== undefined && (typeof state.atMs !== "number" || !Number.isFinite(state.atMs)))) {
      return false;
    }
  }
  return true;
}

function canonicalImportState(state: ExportedMemoryState | undefined): ImportIntendedState {
  if (state === undefined || state.status === "active") return { status: "active" };
  return state.reason === undefined ? { status: state.status } : { status: state.status, reason: state.reason };
}

async function applyImportedState(
  store: MemoryStore,
  entry: MemoryRecord,
  state: ExportedMemoryState | undefined,
  itemOperationId: string,
  signal?: AbortSignal,
): Promise<{ readonly entry: MemoryRecord; readonly applied: boolean }> {
  if (entry.version !== 1) return { entry, applied: false };
  try {
    if (state?.status === "disabled" && entry.status === "active") {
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

function upsertScopeCache(list: MemoryRecord[], next: MemoryRecord): void {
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
): Promise<MemoryRecord> {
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
  existingList: MemoryRecord[],
  signal?: AbortSignal,
): Promise<"written" | "skipped"> {
  if (one.key !== undefined) {
    const existedBefore = existingList.some(
      (each) => stableStringify(each.key) === stableStringify(one.key) && each.meta.namespace === one.meta?.namespace,
    );
    let entry: MemoryRecord;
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
  /** App 给的条数上界；不给就不设。 */
  readonly maxEntries?: number;
  readonly limits?: ExportLimits;
  readonly signal?: AbortSignal;
  /** 每条之间问一次。**一条写到一半不切断。** */
  readonly cancelled?: () => boolean;
}): Promise<MemoryImportReceipt> {
  input = memoryDataFields(input, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  const limits = input.limits === undefined ? undefined : memoryDataFields(input.limits, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  const maxEntries = input.maxEntries ?? limits?.maxEntries;
  if (maxEntries !== undefined && (!Number.isSafeInteger(maxEntries) || maxEntries < 1)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory import limit must be a positive integer.");
  }
  const envelope = memoryDataFields(input.pack, DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes);
  if (!Array.isArray(envelope.entries) || (maxEntries !== undefined && envelope.entries.length > maxEntries)) {
    throw createPrologueError("MEMORY_PACKAGE_UNREADABLE", "That memory package exceeds the supported entry window.");
  }
  // Check the whole package before the first record is written. Each entry gets the
  // per-command content window, so the package window scales with its own entry count.
  const window = Math.max(1, envelope.entries.length);
  const pack = snapshotMemoryContent(envelope, {
    ...DEFAULT_MEMORY_CONTENT_LIMITS,
    maxContentChars: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentChars * window,
    maxContentNodes: DEFAULT_MEMORY_CONTENT_LIMITS.maxContentNodes * window,
  });
  assertPackageUsable(pack);
  snapshotMemoryContent(input.operationId, DEFAULT_MEMORY_CONTENT_LIMITS);
  if (typeof input.operationId !== "string" || !input.operationId.trim()) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory import needs a nonempty operation ID.");
  }

  const scopeEntries = new Map<string, MemoryRecord[]>();
  let written = 0;
  let skipped = 0;
  const unreadable: number[] = [];
  const receipt = (cancelled: boolean, stoppedAt: number): MemoryImportReceipt =>
    ({ written, skipped, unreadable: Object.freeze([...unreadable]), cancelled, stoppedAt });
  for (const [at, one] of pack.entries.entries()) {
    if (input.signal?.aborted || input.cancelled?.() === true) {
      return receipt(true, at);
    }
    if (!entryReadable(one)) {
      unreadable.push(at);
      continue;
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
      if (isPrologueError(error) && error.code === "CANCELLED") return receipt(true, at);
      throw error;
    }
  }
  return receipt(false, pack.entries.length);
}
