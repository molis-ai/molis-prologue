import { DEFAULT_MEMORY_CONTENT_LIMITS, snapshotMemoryContent, type MemoryContentLimits } from "./content.js";
import { createPrologueError, isPrologueError, mintRef, validateExactRef, type ExactRef, type PrologueError } from "../../kernel/core/index.js";
import type { MemoryClassification } from "./policy.js";
import type { MemorySourceIdentity } from "./candidate-sources.js";

/**
 * 记忆记录的输入、持久形状和恢复证明；不拥有存储或写入队列。
 * Shape 2: candidates and approved records share one row with `status`. A reader of shape 1 refuses these rows
 * (`REGISTRY_SHAPE_AHEAD`) instead of reading a candidate as approved memory.
 */
export const MEMORY_ROW_SHAPE = 2;

/**
 * 一条记忆能被谁看见。
 *
 * **彼此隔离。** 会话范围的记忆不该在另一条会话里冒出来。
 *
 * `project`：App 自己的一个项目（归属者是项目标识）。同一个人在两个项目里记下的东西各在各的格子里，
 * 不因为是同一个人、同一个角色就互相召回——不是给个人记忆贴一张项目标签。
 */
export type MemoryScope = "user" | "app" | "character" | "session" | "project";

/** 通用对象适用条件引用（插件、对象种类与对象标识）。 */
export interface MemoryObjectRef {
  readonly plugin: string;
  readonly kind: string;
  readonly id: string;
}

/**
 * App 记在条目上的**有界**结构化信息：是什么、什么时候用、凭什么、谁批准的、什么时候到期。
 *
 * **它不是第二份正文**：只放短字段，整份 JSON 有上限，超了就拒绝写，不静默截断。
 * 召回只认其中两件事——`expiresAtMs`（到期不召回）和 `kind`（按类别过滤）；
 * 其余是 App 自己的解释，这一册原样保存、原样交还。
 */
export interface MemoryMeta {
  /** App 的类别，例如 preference / convention / fact / experience。 */
  readonly kind?: string;
  readonly classification?: MemoryClassification;
  /** Bound by the trusted caller and checked through the Session owner's port. */
  readonly sessionRef?: ExactRef<"session">;
  /** App 的来源，例如 said / accepted / auto / imported / manual。 */
  readonly source?: string;
  readonly basis?: "explicit" | "repeated" | "inferred";
  /** 什么时候适用。字符串数组各不超过 20 项。 */
  readonly appliesWhen?: {
    readonly plugins?: readonly string[];
    readonly objectKinds?: readonly string[];
    readonly objects?: readonly MemoryObjectRef[];
    readonly goals?: readonly string[];
    readonly task?: string;
    readonly fromMs?: number;
    readonly untilMs?: number;
  };
  /** 依据：原话摘录或对象引用。最多 6 条，原话长度由调用方配置（不设时受 contentLimits 约束）。 */
  readonly evidence?: readonly {
    readonly kind: string;
    readonly text?: string;
    readonly ref?: string;
    readonly atMs?: number;
  }[];
  /** 到期时刻。**过了就不召回**，条目还在，由 App 决定停用还是删。 */
  readonly expiresAtMs?: number;
  /**
   * 谁批准它进库的。**模型不能自己批准自己**：要么是人，要么是 App 登记过的确定性策略（带版本）。
   * 经候选箱 `accept` / `promote` 进库的条目由候选箱写上，不从调用方读。
   */
  readonly approvedBy?: MemoryApproval;
  /** 插件自己的命名空间：只有它自己能读写。 */
  readonly namespace?: string;
}

export type MemoryApproval =
  | { readonly by: "person" }
  | { readonly by: "policy"; readonly policy: string; readonly version: number };

/** 结构化信息的上限。**超了拒绝**——一个塞进几万字的 meta 就是第二份正文；引文原文长度归调用方配置。 */
export const MEMORY_META_LIMITS = Object.freeze({
  maxJsonChars: 4096,
  maxEvidence: 6,
  maxListItems: 20,
  maxShortText: 200,
});

export interface MemoryMetaCheckLimits {
  readonly contentLimits?: MemoryContentLimits;
  readonly maxEvidenceText?: number;
}

interface MemoryContent {
  readonly signal?: AbortSignal;
  readonly scope: MemoryScope;
  /** 作用域内的归属者。`app` 范围下是应用身份，`session` 下是那条 Session。 */
  readonly owner: string;
  readonly text: string;
  /** 出处。**召回时要带着**——注入的东西必须说得出从哪来。 */
  readonly origin: string;
  readonly tags?: readonly string[];
  readonly meta?: MemoryMeta;
}

export interface MemoryBusinessKey { readonly domain: string; readonly key: string }
export interface MemoryAppendInput extends MemoryContent {
  readonly mode?: "append";
  /** One creation retry identity, distinct from a business fact key. */
  readonly idempotencyKey?: string;
  readonly key?: never;
}
export interface MemoryKeyCreateInput extends MemoryContent {
  readonly mode: "reject"; readonly key: MemoryBusinessKey;
  readonly expectedVersion: 0; readonly operationId: string; readonly idempotencyKey?: never;
}
export interface MemoryKeyReplaceInput extends MemoryContent {
  readonly mode: "replace"; readonly key: MemoryBusinessKey; readonly ref: ExactRef<"memory">;
  readonly expectedVersion: number; readonly operationId: string; readonly idempotencyKey?: never;
  readonly tags: readonly string[]; readonly meta: MemoryMeta;
}
export type MemoryInput = MemoryAppendInput | MemoryKeyCreateInput | MemoryKeyReplaceInput;

/** 修改必须点名看到的领域版本和本次操作；重试沿用两者。 */
export interface MemoryMutationOptions {
  /** Where to locate a record after restart. This grants no additional rights. */
  readonly identity?: { readonly scope: MemoryScope; readonly owner: string };
  readonly expectedVersion: number;
  readonly operationId: string;
  readonly note?: string;
  readonly signal?: AbortSignal;
}

/** 恢复到保留窗口内的指定历史版本。 */
export interface MemoryRestoreOptions extends MemoryMutationOptions {
  readonly version: number;
}

/** 单条记忆在保留窗口内的一份版本快照。 */
export interface MemoryRevision {
  readonly version: number;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly meta: MemoryMeta;
  readonly status: MemoryStatus;
  readonly disabled?: MemoryRecord["disabled"];
  readonly supersedes?: MemoryRecord["supersedes"];
  readonly updatedAtMs: number;
  readonly note?: string;
}

/** 单条记忆的有界版本历史与裁剪水位。 */
export interface MemoryHistory {
  readonly ref: ExactRef<"memory">;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly key?: MemoryBusinessKey;
  readonly currentVersion: number;
  readonly prunedThroughVersion: number;
  readonly revisions: readonly MemoryRevision[];
}

/** A fixed deletion locator; it never grants access or changes the observed version. */
export interface MemoryPurgeOptions extends MemoryMutationOptions {
  readonly selection?: import("./purge-selection.js").MemorySessionPurgeSelection;
}

/** 正文、出处与批准信息在同一行提交；不改变条目身份。 */
export interface MemoryChange {
  readonly text: string;
  readonly origin?: string;
  readonly meta?: MemoryMeta;
}

export type MemoryCommand =
    | { readonly kind: "update"; readonly change: MemoryChange }
    | { readonly kind: "replace"; readonly change: MemoryChange; readonly tags: readonly string[] }
    | { readonly kind: "setMeta"; readonly meta: MemoryMeta }
    | { readonly kind: "renew"; readonly expiresAtMs: number }
    | { readonly kind: "restore"; readonly version: number; readonly note?: string }
    | { readonly kind: "disable"; readonly reason?: string }
    | { readonly kind: "resume" | "remove" | "purge" }
    /** Candidate → active in one CAS on the same record; only a person or an App-registered policy approves. */
    | { readonly kind: "approve"; readonly approvedBy: MemoryApproval;
        readonly change: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta } };

export interface MemoryStoredRow {
  readonly id: string;
  readonly value: unknown;
  readonly shape: number;
  readonly at: number;
}

/**
 * Where one record stands. `candidate`: proposed (a model or extractor can only create this) and never read by a task;
 * only a person (`accept`) or an App-registered policy (`promote`) moves it to `active`, in one CAS on the same record.
 * `disabled`: switched off by the App, kept and listable but never recalled; only `resume` makes it active again.
 */
export type MemoryStatus = "candidate" | "active" | "disabled";

/** The one memory record: proposals and approved memory share this shape, one storage kind and one write owner. */
export interface MemoryRecord {
  readonly ref: ExactRef<"memory">;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly key?: MemoryBusinessKey;
  readonly supersedes?: { readonly ref: ExactRef<"memory">; readonly version: number };
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly version: number;
  readonly status: MemoryStatus;
  /** 墓碑。**默认召回不见**，过保留窗口再物理清除。 */
  readonly tombstoned: boolean;
  /** 结构化信息。没有就是空对象。 */
  readonly meta: MemoryMeta;
  /** When (and, if one was given, why) it was disabled; present exactly while `status` is `disabled`. */
  readonly disabled?: { readonly reason?: string; readonly atMs: number };
  /** Trusted source identities a proposal was formed from; kept after approval as provenance. */
  readonly sources?: readonly MemorySourceIdentity[];
  /** A candidate for a new version of this existing record: it settles only into that exact target and version. */
  readonly replacement?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number };
  /** Extractor advice, never approval; whether an inferred candidate may be promoted is the App policy's decision. */
  readonly suggestedBasis?: "explicit" | "inferred";
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

/**
 * 记忆怎么落盘。**装配根接上**——这一册不认识存储。
 *
 * 形状和 Goal / 任务图那两份一样：作用域进 key、墓碑不算删、真删按
 * 密钥作废。存法的合同在 `runtime/registry-store`，这里只声明用得着
 * 的那几件。
 */
export interface MemoryRowStore {
  assertReadable?(): void;
  readonly observations?: import("../../runtime/core/index.js").RegistryStore<unknown>["observations"];
  readonly scanIdentities?: import("../../runtime/core/index.js").RegistryStore<unknown>["scanIdentities"];
  readonly inspectIdentity?: MemoryRowStore["identity"];
  /** Optional retained-identity proof for resolving a cancelled creation. */
  identity?(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<{ readonly at: number; readonly tombstoned: boolean } | undefined>;
  /** Optional bounded read capability; management must not emulate it with full list. */
  scan?(scope: { readonly kind: "owner"; readonly id: string }, query: {
    readonly limit: number; readonly cursor?: string; readonly signal?: AbortSignal;
  }): Promise<{
    readonly observation?: import("../../runtime/core/index.js").RegistryObservation<unknown>;
    readonly rows: readonly MemoryStoredRow[]; readonly cursor?: string; readonly exhausted: boolean; readonly scanned: number;
    readonly cost: {
      readonly directoryEntries: number | "unknown"; readonly directoryEnumerations: number | "unknown";
      readonly directoryTraversal: "full" | "bounded" | "unknown"; readonly metadataReads: number | "unknown"; readonly bodyReads: number;
    };
  }>;
  /** Strict header validation before scope filtering; required for online purge completeness. */
  scanValidated?: MemoryRowStore["scan"];
  put(input: {
    readonly scope: { readonly kind: "owner"; readonly id: string };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredMemory;
    readonly expectedAt: number;
    readonly signal?: AbortSignal;
    readonly beforeCommit?: () => Promise<void | (() => void)>;
  }): Promise<{ readonly at: number }>;
  /** Optional all-or-nothing commit of several rows, each CAS on its own expected storage version; settling a candidate needs it. */
  putBatch?(rows: readonly {
    readonly scope: { readonly kind: "owner"; readonly id: string }; readonly id: string; readonly version: number;
    readonly shape: number; readonly value: StoredMemory; readonly expectedAt: number;
  }[], options?: { readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void | (() => void)> }): Promise<readonly { readonly at: number }[]>;
  /** Optional measured single-row read; required with scan for truthful management costs. */
  read?(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number,
    options?: { readonly signal?: AbortSignal }): Promise<{
      readonly row: MemoryStoredRow | undefined;
      readonly cost: { readonly metadataReads: number | "unknown"; readonly bodyReads: number };
    }>;
  /** 修改必须重读同一条的领域版本、形状和存储版本。 */
  get(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<MemoryStoredRow | undefined>;
  list(scope: {
    readonly kind: "owner";
    readonly id: string;
  }): Promise<readonly MemoryStoredRow[]>;
  /** 真删正文；有幂等键时只保留墓碑身份，避免清除后重试复活。 */
  purge(
    scope: { readonly kind: "owner"; readonly id: string },
    id: string,
    version: number,
    options: { readonly retainIdentity: true; readonly expectedAt: number; readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void | (() => void)> },
  ): Promise<void>;
}

/** 落盘那一行长什么样：候选与正式记忆是同一种行。 */
export interface StoredMemory {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly key?: MemoryBusinessKey;
  readonly supersedes?: MemoryRecord["supersedes"];
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly version: number;
  readonly status: MemoryStatus;
  readonly tombstoned: boolean;
  readonly meta?: MemoryMeta;
  /** Only tombstones retain this minimal authorization identity; live metadata is the sole truth. */
  readonly deletedIdentity?: MemoryDeletedIdentity;
  readonly disabled?: MemoryRecord["disabled"];
  readonly sources?: MemoryRecord["sources"];
  readonly replacement?: MemoryRecord["replacement"];
  readonly suggestedBasis?: MemoryRecord["suggestedBasis"];
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  readonly note?: string;
  /** 保留窗口内的历史版本（不含当前版本）；墓碑不保留任何历史版本。 */
  readonly revisions?: readonly MemoryRevision[];
  /** 已裁剪掉的最大版本号；大于零时落盘。 */
  readonly prunedThroughVersion?: number;
  /** 首次创建的输入，后续更新仍保留；只在加密正文里，不进入公开条目。 */
  readonly creationInput?: string;
  /** 只保留最后操作；删除时换成无正文的删除命令。 */
  readonly lastOperation?: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly kind: "create" | "replace" | "update" | "setMeta" | "disable" | "resume" | "renew" | "restore" | "remove" | "purge" | "approve" | "settle";
    readonly input: string;
    /** Disable only: the status before it, so a replay asks the Authority its first question. */
    readonly before?: { readonly status: MemoryStatus };
  };
}

export type MemoryDeletedIdentity = Pick<MemoryMeta, "namespace" | "kind" | "classification" | "sessionRef">;

/** Public record snapshots cannot mutate the owner's nested metadata or references. */
export function freezeMemoryValue<T>(value: T): T {
  const cloned = JSON.parse(JSON.stringify(value)) as T;
  return freezeOwnedMemoryValue(cloned);
}

/** Internal only: the caller must already own a detached plain-data snapshot. */
function freezeOwnedMemoryValue<T>(value: T): T {
  const freeze = (item: unknown): void => {
    if (item === null || typeof item !== "object") return;
    for (const child of Object.values(item)) freeze(child);
    Object.freeze(item);
  };
  freeze(value);
  return value;
}

/** 一次按范围删除的预览。**先看见再确认。** */
export function assertMemoryMutation(options: MemoryMutationOptions): void {
  if (options === undefined || !Number.isSafeInteger(options.expectedVersion) || options.expectedVersion < 1
    || typeof options.operationId !== "string" || options.operationId.trim().length === 0
    || (options.note !== undefined && (typeof options.note !== "string" || !options.note.trim() || options.note.length > MEMORY_META_LIMITS.maxShortText))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory mutation needs its observed version and a nonempty operation ID.");
  }
  const identity = options.identity;
  if (identity !== undefined && (identity === null || typeof identity !== "object" || Array.isArray(identity)
    || Object.keys(identity).some(key => !["scope", "owner"].includes(key))
    || !["user", "app", "project", "session", "character"].includes(identity.scope)
    || typeof identity.owner !== "string" || !identity.owner.trim())) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory mutation needs a complete scope and owner identity.");
  }
}

/** Validate command input for the selected write channel; caller authority is checked separately. */
export function assertMemoryCommand(command: MemoryCommand, renewalAllowed: boolean, metaLimits?: MemoryMetaCheckLimits): void {
  if (command.kind === "renew" && (!renewalAllowed || !Number.isSafeInteger(command.expiresAtMs) || command.expiresAtMs < 0)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "Renewal needs an explicit absolute expiry and a management save.");
  }
  if (command.kind === "restore" && (!renewalAllowed || !Number.isSafeInteger(command.version) || command.version < 1
    || (command.note !== undefined && (typeof command.note !== "string" || !command.note.trim() || command.note.length > MEMORY_META_LIMITS.maxShortText)))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "Restore needs a positive target version and a management save.");
  }
  if (command.kind === "update" || command.kind === "replace") assertMemoryChange(command.change, undefined, metaLimits);
  if (command.kind === "disable" && command.reason !== undefined && (typeof command.reason !== "string" || command.reason.trim().length > 200)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A disable reason, when given, is text of at most 200 characters.");
  }
  if (command.kind === "approve") {
    const change: unknown = command.change;
    if (change === null || typeof change !== "object" || Array.isArray(change)
      || Object.keys(change).some((field) => !["text", "origin", "meta"].includes(field))
      || [(change as MemoryChange).text, (change as MemoryChange).origin].some((value) => value !== undefined && typeof value !== "string")) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "An approval can only change the candidate's text, origin and metadata.");
    }
    assertMemoryMeta({ approvedBy: command.approvedBy }, metaLimits);
  }
  const suppliedMeta = command.kind === "update" || command.kind === "replace" || command.kind === "approve" ? command.change.meta
    : command.kind === "setMeta" ? command.meta : undefined;
  if (suppliedMeta !== undefined) assertMemoryMeta(suppliedMeta, metaLimits);
}

/** Validate candidate-only intent at the proposal and formation boundaries. */
export function assertCandidateIntent(value: Pick<MemoryRecord, "replacement" | "suggestedBasis">): void {
  const target = value.replacement;
  try {
    if (value.suggestedBasis !== undefined && !["explicit", "inferred"].includes(value.suggestedBasis)) throw new Error();
    if (target === undefined) return;
    if (target === null || typeof target !== "object" || Array.isArray(target)
      || Object.keys(target).some((key) => !["ref", "expectedVersion"].includes(key))
      || !Number.isSafeInteger(target.expectedVersion) || target.expectedVersion < 1
      || validateExactRef(target.ref, "memory").revision !== 1
      || Object.keys(target.ref).some((key) => !["kind", "id", "revision"].includes(key))) throw new Error();
  } catch { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate replacement or basis suggestion is invalid."); }
}

export function checkMemoryCancellation(signal?: AbortSignal): void {
  if (signal?.aborted) throw createPrologueError("CANCELLED", "That memory mutation was cancelled before commit.");
}

/** 结构化信息合不合形状、超没超界。**不合就拒绝写**，不修剪。 */
export function assertMemoryMeta(meta: MemoryMeta, limits?: MemoryMetaCheckLimits): void {
  try { meta = snapshotMemoryContent(meta, limits?.contentLimits ?? DEFAULT_MEMORY_CONTENT_LIMITS, { scanSecrets: false }); }
  catch { throw createPrologueError("MEMORY_META_INVALID", "Memory metadata must be bounded plain JSON."); }
  const fail = (why: string): never => {
    throw createPrologueError("MEMORY_META_INVALID", `Memory metadata is not usable: ${why}`);
  };
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) fail("it must be an object.");
  const known = ["kind", "classification", "sessionRef", "source", "basis", "appliesWhen", "evidence", "expiresAtMs", "approvedBy", "namespace"];
  for (const key of Object.keys(meta)) if (!known.includes(key)) fail(`"${key}" is not a metadata field.`);
  const short = (value: unknown, what: string): void => {
    if (value !== undefined && (typeof value !== "string" || value.length > MEMORY_META_LIMITS.maxShortText)) {
      fail(`${what} must be text of at most ${MEMORY_META_LIMITS.maxShortText} characters.`);
    }
  };
  const time = (value: unknown, what: string): void => {
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) fail(`${what} must be a time in milliseconds.`);
  };
  const list = (value: unknown, what: string): void => {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > MEMORY_META_LIMITS.maxListItems
      || value.some((one) => typeof one !== "string" || one.length > MEMORY_META_LIMITS.maxShortText)) {
      fail(`${what} must be at most ${MEMORY_META_LIMITS.maxListItems} short texts.`);
    }
  };
  short(meta.kind, "kind");
  short(meta.source, "source");
  short(meta.namespace, "namespace");
  if (meta.sessionRef !== undefined) {
    try {
      if (validateExactRef(meta.sessionRef, "session").revision !== 1
        || Object.keys(meta.sessionRef).some(key => !["kind", "id", "revision"].includes(key))) throw new Error();
    } catch { fail("sessionRef must be a canonical Session reference."); }
  }
  if (meta.classification !== undefined) {
    const classification = meta.classification;
    if (classification === null || typeof classification !== "object" || Array.isArray(classification)) fail("classification must be an object.");
    for (const key of Object.keys(classification)) if (!["scenes", "lifecycle", "extra"].includes(key)) fail("unknown classification field.");
    list(classification.scenes, "classification.scenes");
    if (classification.scenes === undefined || classification.scenes.length === 0) fail("classification.scenes is required.");
    short(classification.lifecycle, "classification.lifecycle");
    if (!classification.lifecycle) fail("classification.lifecycle is required.");
    if (classification.extra !== undefined) {
      if (classification.extra === null || typeof classification.extra !== "object" || Array.isArray(classification.extra)) fail("classification.extra must be an object.");
      for (const [key, value] of Object.entries(classification.extra)) {
        short(key, "classification dimension");
        if (typeof value === "string") short(value, "classification value"); else list(value, "classification values");
      }
    }
  }
  if (meta.basis !== undefined && !["explicit", "repeated", "inferred"].includes(meta.basis)) fail("basis must be explicit, repeated or inferred.");
  time(meta.expiresAtMs, "expiresAtMs");
  if (meta.appliesWhen !== undefined) {
    const when = meta.appliesWhen;
    if (when === null || typeof when !== "object" || Array.isArray(when)) fail("appliesWhen must be an object.");
    for (const key of Object.keys(when)) {
      if (!["plugins", "objectKinds", "objects", "goals", "task", "fromMs", "untilMs"].includes(key)) fail(`appliesWhen.${key} is not a field.`);
    }
    list(when.plugins, "appliesWhen.plugins");
    list(when.objectKinds, "appliesWhen.objectKinds");
    if (when.objects !== undefined) {
      if (!Array.isArray(when.objects) || when.objects.length > MEMORY_META_LIMITS.maxListItems) {
        fail(`appliesWhen.objects must be at most ${MEMORY_META_LIMITS.maxListItems} object references.`);
      }
      for (const item of when.objects) {
        if (item === null || typeof item !== "object" || Array.isArray(item)
          || Object.keys(item).some((key) => !["plugin", "kind", "id"].includes(key))
          || [item.plugin, item.kind, item.id].some((part) => typeof part !== "string" || !part.trim() || part.length > MEMORY_META_LIMITS.maxShortText)) {
          fail("each appliesWhen.objects item needs nonempty plugin, kind, and id.");
        }
      }
    }
    list(when.goals, "appliesWhen.goals");
    short(when.task, "appliesWhen.task");
    time(when.fromMs, "appliesWhen.fromMs");
    time(when.untilMs, "appliesWhen.untilMs");
  }
  if (meta.evidence !== undefined) {
    if (!Array.isArray(meta.evidence) || meta.evidence.length > MEMORY_META_LIMITS.maxEvidence) fail(`evidence must be at most ${MEMORY_META_LIMITS.maxEvidence} items.`);
    for (const one of meta.evidence) {
      if (one === null || typeof one !== "object" || typeof one.kind !== "string" || one.kind.length > 32) fail("each evidence item needs a short kind.");
      if (one.text !== undefined && (typeof one.text !== "string"
        || (limits?.maxEvidenceText !== undefined && one.text.length > limits.maxEvidenceText))) {
        fail(`evidence text is at most ${limits?.maxEvidenceText} characters.`);
      }
      short(one.ref, "evidence ref");
      time(one.atMs, "evidence atMs");
    }
  }
  if (meta.approvedBy !== undefined) {
    const by = meta.approvedBy as { by?: unknown; policy?: unknown; version?: unknown };
    if (by.by === "person") {
      if (Object.keys(by).length !== 1) fail("approvedBy person takes no other fields.");
    } else if (by.by === "policy") {
      if (typeof by.policy !== "string" || !by.policy || by.policy.length > 120 || !Number.isSafeInteger(by.version) || (by.version as number) < 1) {
        fail("approvedBy policy needs a policy name and a version.");
      }
    } else fail("approvedBy is a person or a policy.");
  }
  const bounded = meta.evidence === undefined ? meta
    : { ...meta, evidence: meta.evidence.map(({ text: _text, ...rest }) => rest) };
  if (JSON.stringify(bounded).length > MEMORY_META_LIMITS.maxJsonChars) fail(`it is longer than ${MEMORY_META_LIMITS.maxJsonChars} characters.`);
}

/**
 * 把归属者编成一个**存储放得下的段**。
 *
 * 归属者是 App 给的：一个 `user` 范围的归属者很可能是邮箱，里面有
 * `@`——而存储的段只收字母、数字、点、横杠、下划线。
 *
 * 编码必须**一一对应**：把不安全的字符一律换成同一个符号，两个不同
 * 的人就会挤进同一格记忆里。所以 `_` 自己先转义成 `__`，其余不安全
 * 的按码位转成 `_xx`——原样解得回去，也就撞不了。
 */
const UTF8_ENCODER = new TextEncoder();

export function encodeMemoryOwner(text: string): string {
  let out = "";
  for (const ch of text) {
    if (ch === "_") {
      out += "__";
    } else if (/[A-Za-z0-9.-]/.test(ch)) {
      out += ch;
    } else {
      for (const byte of UTF8_ENCODER.encode(ch)) {
        out += `_${byte.toString(16).padStart(2, "0")}`;
      }
    }
  }
  return out;
}

/**
 * Decode one persisted row. The Host's single SQLite store is the authenticated owner of these bytes, so this checks only
 * what the read itself relies on: the row shape, that the row is the one asked for (identity, scope and owner) and the
 * fields every reader touches. Revision history is checked when it is read (history, restore), not on every read.
 */
export function decodeMemoryRow(stored: MemoryStoredRow, expected: { readonly scope: MemoryScope; readonly owner: string; readonly id?: string }): StoredMemory {
  if (!Number.isSafeInteger(stored.shape) || stored.shape !== MEMORY_ROW_SHAPE) {
    throw createPrologueError("REGISTRY_SHAPE_AHEAD", "That memory shape is not supported by this writer.");
  }
  const row = stored.value as StoredMemory | null;
  if (!Number.isSafeInteger(stored.at) || stored.at < 1 || row === null || typeof row !== "object"
    || typeof row.id !== "string" || row.id !== stored.id || row.scope !== expected.scope || row.owner !== expected.owner
    || (expected.id !== undefined && row.id !== expected.id)
    || typeof row.text !== "string" || typeof row.origin !== "string" || !Array.isArray(row.tags)
    || !Number.isSafeInteger(row.version) || row.version < 1 || typeof row.tombstoned !== "boolean"
    || !["candidate", "active", "disabled"].includes(row.status)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That stored memory does not match its identity or shape.");
  }
  return row;
}

/** A row that cannot be read is skipped alone by scans and lists; it never fails the rest. */
export function isBadMemoryRow(error: unknown): boolean {
  return isPrologueError(error) && ["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD"].includes(error.code);
}

export function restoreMemoryRecord(row: StoredMemory): MemoryRecord {
  return freezeMemoryValue({
    ref: mintRef("memory", row.id), scope: row.scope, owner: row.owner,
    ...(row.key === undefined ? {} : { key: row.key }),
    ...(row.supersedes === undefined ? {} : { supersedes: row.supersedes }),
    text: row.text, origin: row.origin, tags: Object.freeze([...row.tags]),
    version: row.version, status: row.status, tombstoned: row.tombstoned,
    meta: Object.freeze({ ...(row.meta ?? {}) }),
    ...(row.disabled === undefined ? {} : { disabled: row.disabled }),
    ...(row.sources === undefined ? {} : { sources: row.sources }),
    ...(row.replacement === undefined ? {} : { replacement: row.replacement }),
    ...(row.suggestedBasis === undefined ? {} : { suggestedBasis: row.suggestedBasis }),
    createdAtMs: row.createdAtMs ?? 0, updatedAtMs: row.updatedAtMs ?? 0,
  });
}

export interface MemoryRecordCondition {
  readonly expectedAt: number;
  readonly signal?: AbortSignal;
  readonly creationInput?: string;
  readonly lastOperation?: StoredMemory["lastOperation"];
  readonly deletedIdentity?: MemoryDeletedIdentity;
  readonly revisions?: readonly MemoryRevision[];
  readonly prunedThroughVersion?: number;
  readonly note?: string;
  readonly beforeCommit?: () => Promise<void | (() => void)>;
}

export function serializeMemoryRecord(entry: MemoryRecord, condition: MemoryRecordCondition): StoredMemory {
  return {
    id: entry.ref.id, scope: entry.scope, owner: entry.owner, text: entry.text, origin: entry.origin,
    ...(entry.key === undefined ? {} : { key: entry.key }),
    ...(entry.supersedes === undefined ? {} : { supersedes: entry.supersedes }),
    tags: [...entry.tags], version: entry.version, status: entry.status, tombstoned: entry.tombstoned, meta: entry.meta,
    ...(entry.disabled === undefined ? {} : { disabled: entry.disabled }),
    ...(entry.sources === undefined ? {} : { sources: entry.sources }),
    ...(entry.replacement === undefined ? {} : { replacement: entry.replacement }),
    ...(entry.suggestedBasis === undefined ? {} : { suggestedBasis: entry.suggestedBasis }),
    createdAtMs: entry.createdAtMs, updatedAtMs: entry.updatedAtMs,
    ...(condition.note === undefined ? {} : { note: condition.note }),
    ...(condition.revisions === undefined || condition.revisions.length === 0 ? {} : { revisions: condition.revisions }),
    ...(condition.prunedThroughVersion === undefined || condition.prunedThroughVersion === 0 ? {} : { prunedThroughVersion: condition.prunedThroughVersion }),
    ...(condition.creationInput === undefined ? {} : { creationInput: condition.creationInput }),
    ...(condition.lastOperation === undefined ? {} : { lastOperation: condition.lastOperation }),
    ...(condition.deletedIdentity === undefined ? {} : { deletedIdentity: condition.deletedIdentity }),
  };
}

function assertStoredRevisions(row: { readonly version: number; readonly revisions?: readonly MemoryRevision[] | undefined; readonly prunedThroughVersion?: number | undefined }, metaLimits?: MemoryMetaCheckLimits): void {
  const invalid = (): never => {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That stored memory has an invalid revision history.");
  };
  if (row.revisions !== undefined) {
    if (!Array.isArray(row.revisions) || row.revisions.length === 0 || row.revisions.length >= row.version) invalid();
    const startVersion = row.version - row.revisions.length;
    for (const [index, rev] of row.revisions.entries()) {
      if (rev === null || typeof rev !== "object" || Array.isArray(rev)
        || Object.keys(rev).some((key) => !["version", "text", "origin", "tags", "meta", "status", "disabled", "supersedes", "updatedAtMs", "note"].includes(key))
        || rev.version !== startVersion + index
        || typeof rev.text !== "string" || !rev.text.trim()
        || typeof rev.origin !== "string" || !rev.origin.trim()
        || !Array.isArray(rev.tags) || rev.tags.some((tag: unknown) => typeof tag !== "string")
        || rev.meta === null || typeof rev.meta !== "object" || Array.isArray(rev.meta)
        || !Number.isFinite(rev.updatedAtMs)
        || !["candidate", "active", "disabled"].includes(rev.status)
        || (rev.disabled !== undefined && (rev.disabled === null || typeof rev.disabled !== "object" || !Number.isFinite(rev.disabled.atMs)
          || (rev.disabled.reason !== undefined && (typeof rev.disabled.reason !== "string" || !rev.disabled.reason.trim() || rev.disabled.reason.length > 200))))
        || (rev.note !== undefined && (typeof rev.note !== "string" || !rev.note.trim() || rev.note.length > MEMORY_META_LIMITS.maxShortText))) {
        invalid();
      }
      if (rev.supersedes !== undefined) {
        try {
          if (validateExactRef(rev.supersedes.ref, "memory").revision !== 1
            || !Number.isSafeInteger(rev.supersedes.version) || rev.supersedes.version < 1) invalid();
        } catch { invalid(); }
      }
      assertMemoryMeta(rev.meta, metaLimits);
    }
    if (startVersion > 1 && row.prunedThroughVersion !== startVersion - 1) invalid();
  }
  if (row.prunedThroughVersion !== undefined) {
    const expectedPruned = row.revisions?.[0] !== undefined ? row.revisions[0].version - 1 : row.version - 1;
    if (!Number.isSafeInteger(row.prunedThroughVersion) || row.prunedThroughVersion < 1
      || row.prunedThroughVersion >= row.version || row.prunedThroughVersion !== expectedPruned) {
      invalid();
    }
  }
}

export function revisionFromRecord(entry: MemoryRecord, note?: string): MemoryRevision {
  return freezeMemoryValue({
    version: entry.version,
    text: entry.text,
    origin: entry.origin,
    tags: [...entry.tags],
    meta: { ...entry.meta },
    status: entry.status,
    ...(entry.disabled === undefined ? {} : { disabled: entry.disabled }),
    ...(entry.supersedes === undefined ? {} : { supersedes: entry.supersedes }),
    updatedAtMs: entry.updatedAtMs,
    ...(note === undefined ? {} : { note }),
  });
}

export function appendMemoryRevision(
  previous: {
    readonly entry: MemoryRecord;
    readonly revisions?: readonly MemoryRevision[];
    readonly prunedThroughVersion?: number;
    readonly note?: string;
  },
  maxRevisionsPerEntry: number,
): { readonly revisions?: readonly MemoryRevision[]; readonly prunedThroughVersion?: number } {
  const maxPrior = Math.max(0, maxRevisionsPerEntry - 1);
  if (maxPrior === 0) {
    return {
      ...(previous.entry.version > 0 ? { prunedThroughVersion: previous.entry.version } : {}),
    };
  }
  const combined = [...(previous.revisions ?? []), revisionFromRecord(previous.entry, previous.note)];
  const kept = combined.length > maxPrior ? combined.slice(combined.length - maxPrior) : combined;
  const prunedThroughVersion = kept[0]!.version - 1;
  return {
    ...(kept.length === 0 ? {} : { revisions: Object.freeze(kept) }),
    ...(prunedThroughVersion === 0 ? {} : { prunedThroughVersion }),
  };
}

export function historyFromHeld(held: {
  readonly entry: MemoryRecord;
  readonly revisions?: readonly MemoryRevision[];
  readonly prunedThroughVersion?: number;
  readonly note?: string;
}, metaLimits?: MemoryMetaCheckLimits): MemoryHistory {
  assertStoredRevisions({ version: held.entry.version, revisions: held.revisions, prunedThroughVersion: held.prunedThroughVersion }, metaLimits);
  const prior = held.revisions ?? [];
  const prunedThroughVersion = held.prunedThroughVersion
    ?? (prior[0] !== undefined ? prior[0].version - 1 : held.entry.version - 1);
  return freezeMemoryValue({
    ref: held.entry.ref,
    scope: held.entry.scope,
    owner: held.entry.owner,
    ...(held.entry.key === undefined ? {} : { key: held.entry.key }),
    currentVersion: held.entry.version,
    prunedThroughVersion,
    revisions: [...prior, revisionFromRecord(held.entry, held.note)],
  });
}

export function assertMemoryChange(change: MemoryChange, previousMeta?: MemoryMeta, metaLimits?: MemoryMetaCheckLimits): void {
  if (Object.keys(change).some((field) => !["text", "origin", "meta"].includes(field))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory change cannot change its identity.");
  }
  if (typeof change.text !== "string" || !change.text.trim()
    || (change.origin !== undefined && (typeof change.origin !== "string" || !change.origin.trim()))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory change needs usable text and origin.");
  }
  if (change.meta !== undefined) {
    assertMemoryMeta(change.meta, metaLimits);
    if (previousMeta !== undefined && change.meta.namespace !== previousMeta.namespace) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "A memory mutation cannot change its namespace.");
    }
  }
}

const confirmedUncommitted = new WeakSet<PrologueError>();

/** Only the domain's own final synchronous refusal proves this dispatch never started. */
export function refuseMemoryDispatch(error: unknown): never {
  if (isPrologueError(error) && (error.code === "CANCELLED" || error.code === "MEMORY_SCOPE_DENIED")) {
    const refusal = createPrologueError(error.code, error.message);
    confirmedUncommitted.add(refusal);
    throw refusal;
  }
  throw error;
}

/** 只有下一版明确属于另一操作，旧版本的所有在途 CAS 才已不可能提交。 */
export function memoryMutationConflict(current: MemoryRecord, last: StoredMemory["lastOperation"], options: MemoryMutationOptions): PrologueError {
  const error = createPrologueError("STORAGE_CONFLICT", "That memory changed since it was observed.");
  if (current.version === options.expectedVersion + 1 && last?.expectedVersion === options.expectedVersion
    && last.id !== options.operationId) confirmedUncommitted.add(error);
  return error;
}

/** 内部恢复证明不暴露在公开 options 或可伪造的错误字符串里。 */
export function isUncommittedMemoryMutation(error: unknown): boolean {
  return error instanceof Error && confirmedUncommitted.has(error as PrologueError);
}


/** Shared canonical address for formal memory and candidates, independent of domain version. */
export const MEMORY_REGISTRY_VERSION = 1;
export const memoryRegistryScope = (scope: MemoryScope, owner: string) =>
  ({ kind: "owner" as const, id: `${scope}-${encodeMemoryOwner(owner)}` });
