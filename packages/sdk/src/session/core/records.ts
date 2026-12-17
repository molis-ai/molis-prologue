import type { SessionPage, SessionSummary, SessionDeps } from "./session.js";
import { createPrologueError, isWireIdentifier, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { decodeMetadata, encodeMetadata, isPlainRecord, isStringArray, type StorageRecord } from "../../host/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { isStoredObjective, type StoredObjective } from "./objective.js";
import type { SessionEntry } from "./entries.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { deserializeEvents } from "./export.js";
import { isTerminalRunState, storedRunState } from "./run.js";

/**
 * Session 在盘上长什么样。**只有这一处知道。**
 *
 * 会话本体和检索都要读同一批记录；布局写在两个地方的话，改一处忘一处
 * 的结果是「搜出来的和回放出来的对不上」，而那种不一致查起来极难。
 */
export const SESSION_KIND = "sessions";
/**
 * Run 记录。**同一条从执行前写到终态**，正文进加密体。
 *
 * 元数据只留身份和生命周期；人和模型说的话不进明文。
 */
export const RUN_KIND = "runs";
/**
 * 一跑还没收场时的过程块。**只追加**：每块一行、CAS 新建，正文加密；明文只有会话、跑和起止号。
 * 停放、终态、恢复时并回 Run 记录（跑的中途累计到一定量也并一次）并删掉；已终态的 Run 没有块。
 */
export const RUN_BLOCK_KIND = "run-blocks";
/**
 * App 自有条目的记录。**一条会话一份**，正文进加密体——它是 App 的数据，
 * 不比对话正文更该躺在明文里。元数据只留身份和条数。
 */
export const ENTRIES_KIND = "entries";

/** 一条 Run 落盘记录的明文元数据。 */
export interface PersistedRun {
  readonly sessionId: string;
  readonly runId: string;
  readonly startedAtMs?: number;
  readonly state: string;
  /**
   * 正文里装了几条事件：过程块从这个号接着往下接。旧记录没有就按正文条数算。
   */
  readonly through?: number;
  /** 下一块过程块的块号：从这一块起往下接。没有就是 0（还没并过块）。 */
  readonly nextBlock?: number;
  /**
   * 正常关机时这一跑只在等人回答这一道题，就停放在它上面：进程走了，题还开着，回答后经恢复交给下一跑。
   * 记题号，和这一跑当时绑着的板上一步（板、节点、代次）。谁能回答、这一步还归不归它，都在回答那一刻按当时的事实现查；
   * 这里只说当时是哪一步、哪一代，不说谁有权。
   */
  readonly parked?: { readonly pending: string; readonly step?: ParkedStep };
  /** 这一跑事件账引用的资源编号（只留 id，不带正文），供清除预览准确计数。 */
  readonly resources?: readonly string[];
}

/** 停放时这一跑绑着的板上一步。 */
export interface ParkedStep {
  readonly board: string;
  readonly node: string;
  readonly generation: number;
}

/** 落盘的那部分。正文在加密体里，这里只有状态。 */
export interface Persisted {
  /** A handoff is linear. Both links are written in the same Host transaction. */
  readonly sessionSuccessor?: { readonly id: string; readonly request: string; readonly hasCheckFirst?: true };
  readonly lastArchive?: number;
  readonly handoffPredecessor?: string;
  readonly state: "active" | "archived" | "purged";
  /** 这条 Session 上已终态的 Run，按发生顺序。分叉锚点按它选。 */
  readonly runs?: readonly string[];
  /**
   * 已接受、还没进下一轮的注入条目。
   *
   * **必须落盘。** 放在 Session 对象的闭包里的话，别人 `open` 出来的是
   * 另一个实例，注入就进了一个没人看的队列——那等于「接受了但没进去」。
   */
  readonly injected?: readonly { envelope: string; from: string; text: string }[];
  /** 已收过的信封：消费队列后仍保留原回执，不把重试当成新注入。 */
  readonly injectionReceipts?: readonly { readonly envelope: string; readonly beforeRun: number }[];
  /**
   * 给人用的元数据：标签、收藏、标题、隐私开关。
   *
   * **跟着会话落盘**——重启后还在，否则「打了标签」这件事只在这个
   * 进程里成立，人下次打开就看不见了。
   */
  /**
   * 这条会话被回退过几次。**只增不减。**
   *
   * 「事件账不删，回退本身是一条事件」——但回退不是一次 Run，塞进
   * 某本账里会让那一轮多出一条从没发生过的事。记在这里：删掉的是
   * 视野，不是历史，而这几条正是「视野为什么比账短」的答案。
   */
  readonly rewinds?: readonly {
    readonly runId: string;
    readonly seq: number;
    readonly atMs: number;
    readonly restored: readonly string[];
  }[];
  /**
   * 这条会话上登记的目标。**跟着会话落盘**——重启后接着算，卡死计数
   * 不清零，不然一次崩溃就等于把它抹平，而那正是「无限烧预算」的入口。
   */
  readonly objective?: StoredObjective;
  readonly meta?: {
    readonly tags?: readonly string[];
    readonly favorite?: boolean;
    readonly title?: string;
    readonly privacy?: boolean;
  };
  /**
   * 这条会话装的场景包，**只记身份**。包的声明和执行器是活的、由 App 的 `packResolver` 在重开时还原；
   * 形状不对的当没有，不当损坏。
   */
  readonly pack?: { readonly id: string };
  /**
   * 这条会话是从哪条会话分出来的（分叉建它的那一笔里就写下，之后只读）。权限身份判「是不是孩子」只看它：
   * 有父亲、开跑没给身份、也没有落盘的孩子身份时问人。没有这一栏的（不是分叉出来的，或分叉早于这一栏）就是没有父亲。
   */
  readonly parent?: { readonly id: string };
}

const isInjection = (value: unknown): boolean =>
  isPlainRecord(value) &&
  typeof value.envelope === "string" &&
  typeof value.from === "string" &&
  typeof value.text === "string";

const isRewind = (value: unknown): boolean =>
  isPlainRecord(value) &&
  typeof value.runId === "string" &&
  typeof value.seq === "number" &&
  typeof value.atMs === "number" &&
  isStringArray(value.restored);

const isMeta = (value: unknown): boolean =>
  isPlainRecord(value) &&
  (value.tags === undefined || isStringArray(value.tags)) &&
  (value.favorite === undefined || typeof value.favorite === "boolean") &&
  (value.title === undefined || typeof value.title === "string") &&
  (value.privacy === undefined || typeof value.privacy === "boolean");

/**
 * 一条 Session 落盘记录的形状守卫。
 *
 * 只核读者要解引用的字段：`state` 必须是三种之一，其余都是可选的——旧记录没有后来才加的
 * 字段，那不是损坏；有但类型不对才是。多出来的字段放行（整份带走再提交靠的就是这一点）。
 */
export function isPersisted(value: unknown): value is Persisted {
  return (
    isPlainRecord(value) &&
    (value.lastArchive === undefined || (typeof value.lastArchive === "number" && Number.isSafeInteger(value.lastArchive) && value.lastArchive > 0)) &&
    (value.state === "active" || value.state === "archived" || value.state === "purged") &&
    (value.handoffPredecessor === undefined || typeof value.handoffPredecessor === "string") &&
    (value.sessionSuccessor === undefined || (value.state === "archived" && isPlainRecord(value.sessionSuccessor) &&
      typeof value.sessionSuccessor.id === "string" && typeof value.sessionSuccessor.request === "string" &&
      (value.sessionSuccessor.hasCheckFirst === undefined || value.sessionSuccessor.hasCheckFirst === true))) &&
    (value.runs === undefined || isStringArray(value.runs)) &&
    (value.injected === undefined || (Array.isArray(value.injected) && value.injected.every(isInjection))) &&
    (value.injectionReceipts === undefined || (Array.isArray(value.injectionReceipts) && value.injectionReceipts.every((one) => isPlainRecord(one) && typeof one.envelope === "string" && Number.isSafeInteger(one.beforeRun) && (one.beforeRun as number) > 0))) &&
    (value.rewinds === undefined || (Array.isArray(value.rewinds) && value.rewinds.every(isRewind))) &&
    (value.objective === undefined || isStoredObjective(value.objective)) &&
    (value.meta === undefined || isMeta(value.meta))
  );
}

/**
 * 这条 Session 在盘上的那份。没有这条记录就是 `undefined`；有记录而形状不对是**损坏**，
 * 明确失败（`STORAGE_RECONCILE_REQUIRED`），不是「读出一份缺字段的东西接着用」。
 */
export function readPersisted(record: StorageRecord | undefined): Persisted | undefined {
  return record === undefined ? undefined : decodeMetadata(record, isPersisted, "session");
}

/** One projection from the directory page. Opening each Session would fetch the same metadata again. */
export async function listSessions(deps: Pick<SessionDeps, "store" | "lifecycle">, query: {
  readonly limit?: number;
  readonly cursor?: string;
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
}): Promise<SessionPage> {
  const { favorite, limit = 50 } = query;
  const want = Math.floor(limit);
  const sessions: SessionSummary[] = [];
  let cursor = query.cursor;
  if (!(want > 0)) return { sessions, cursor };
  const requested = [...new Set(query.tags)];
  const read = deps.lifecycle.directoryRead();
  try {
    const filtered = requested.length > 0 || favorite !== undefined;
    let width: number | undefined = want;
    do {
      const page = await deps.store.list({
        kind: SESSION_KIND, ...(width === undefined ? {} : { limit: width }), ...(cursor !== undefined && { cursor }),
      });
      const start = sessions.length;
      let through = 0;
      for (const [index, { id, tombstoned, metadata }] of page.records.entries()) {
        if (tombstoned || !isWireIdentifier(id) || !isPersisted(metadata) || metadata.state === "purged" || !read.current(id)) continue;
        const tags = metadata.meta?.tags ?? [], starred = metadata.meta?.favorite ?? false;
        if (favorite !== undefined && favorite !== starred) continue;
        if (requested.length === 1 && !tags.includes(requested[0]!)) continue;
        if (requested.length > 1) {
          const present = new Set(tags);
          if (!requested.every(tag => present.has(tag))) continue;
        }
        sessions.push({ ref: mintRef("session", id), state: metadata.state, runs: metadata.runs?.length ?? 0,
          tags: [...tags], favorite: starred, title: metadata.meta?.title });
        if (sessions.length === want) through = index + 1;
        if (sessions.length > want) break;
      }
      // Host cursors are opaque. Narrow the read before crossing a page boundary with more matches.
      if (sessions.length > want) {
        sessions.length = start;
        width = through;
        continue;
      }
      cursor = page.cursor;
      width = sessions.length === start ? undefined : want - sessions.length;
    } while (cursor !== undefined && sessions.length < want && filtered);
    return { sessions: sessions.filter(one => read.current(one.ref.id)), cursor };
  } finally { read.close(); }
}

/** 这条会话记着的场景包身份。没记、记坏了都是 `undefined`。 */
export async function readSessionPackId(store: Pick<ScopedStorage, "get">, ref: ExactRef<"session">): Promise<string | undefined> {
  const record = await store.get({ kind: SESSION_KIND, id: ref.id });
  if (record === undefined || record.tombstoned) return undefined;
  const pack = readPersisted(record)?.pack as unknown;
  return isPlainRecord(pack) && typeof pack.id === "string" && pack.id.length > 0 ? pack.id : undefined;
}

/**
 * 记下（或清掉）这条会话装的场景包身份。**整份原样带走，只盖 `pack` 一栏**；别人刚好也在写这条记录、
 * 撞了版本就重读再盖，不覆盖对方刚写进去的东西。
 */
export async function recordSessionPack(store: ScopedStorage, sessionId: string, packId: string | undefined): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const current = await store.get({ kind: SESSION_KIND, id: sessionId });
    const held = readPersisted(current);
    if (current === undefined || current.tombstoned || held === undefined || held.state === "purged") return;
    if (held.pack?.id === packId) return;
    if (held.sessionSuccessor) throw createPrologueError("SESSION_NOT_ACTIVE", "Open the successor to change the Session pack.");
    const { pack: _previous, ...rest } = held;
    try {
      await store.commit({
        kind: SESSION_KIND,
        id: sessionId,
        expectedVersion: current.version,
        metadata: encodeMetadata({ ...rest, ...(packId === undefined ? {} : { pack: { id: packId } }) } satisfies Persisted),
        secureBody: secureBodyFor(sessionId),
      });
      return;
    } catch (error) {
      if (attempt >= 2 || (error as { code?: unknown } | undefined)?.code !== "STORAGE_CONFLICT") throw error;
    }
  }
}

/** Internal canonical lifecycle projection; ordinary open still hides permanently ended Sessions. */
export async function readSessionLifetime(store: Pick<ScopedStorage, "get">, ref: ExactRef<"session">, forEffect = false) {
  const record = await store.get({ kind: SESSION_KIND, id: ref.id });
  const persisted = readPersisted(record);
  if (!persisted || (forEffect && persisted.sessionSuccessor)) return undefined;
  return { state: record?.tombstoned ? "purged" as const : persisted.state, lastArchive: persisted.lastArchive ?? 0 };
}

export async function readSessionState(store: Pick<ScopedStorage, "get">, ref: ExactRef<"session">, forEffect = false): Promise<Persisted["state"] | undefined> {
  return (await readSessionLifetime(store, ref, forEffect))?.state;
}

export function secureBodyFor(id: string, checkFirst?: readonly import("./handoff.js").UnknownForHandoff[]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ sessionId: id, ...(checkFirst?.length && { checkFirst }) }));
}

/** Run 的落盘身份。**带上 Session**——别的 Session 不该翻到它。 */
export function runRecordId(sessionId: string, runId: string): string {
  return `${sessionId}.${runId}`;
}

/**
 * 从盘上读一本事件账。
 *
 * 读不出来就是「没有」，不是空账：一本空账看起来像「这次什么都没发生」，
 * 而实际上是这份记录丢了或者解不开。**账坏了会抛**，同样不当成空。
 */
export async function readLedger(
  store: ScopedStorage,
  sessionId: string,
  runId: string,
): Promise<readonly ModelEvent[] | undefined> {
  const id = runRecordId(sessionId, runId);
  const record = await store.get({ kind: RUN_KIND, id });
  if (record === undefined || record.tombstoned) {
    return undefined;
  }
  const state = (record.metadata as { state?: unknown }).state;
  if (typeof state !== "string" || !isTerminalRunState(storedRunState(state))) {
    // 缺状态或非终态账不能当回放：那会把损坏或还没结束的 Run 说成已经完成。
    return undefined;
  }
  // **先解密再看正文**——所以这件事只能在本机、由持有密钥的一方做。
  const bytes = await store.readSecure({ kind: RUN_KIND, id });
  try {
    return deserializeEvents(new TextDecoder().decode(bytes));
  } finally {
    bytes.fill(0);
  }
}

/** 读一条会话的条目。没有记录、或已墓碑，就是**一条都没有**。 */
export async function readEntries(
  store: ScopedStorage,
  sessionId: string,
): Promise<{ readonly entries: readonly SessionEntry[]; readonly version: number | undefined }> {
  const record = await store.get({ kind: ENTRIES_KIND, id: sessionId });
  if (record === undefined || record.tombstoned) {
    return { entries: [], version: record?.version };
  }
  const bytes = await store.readSecure({ kind: ENTRIES_KIND, id: sessionId });
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "This session's entry record is unreadable.");
  } finally {
    bytes.fill(0);
  }
  if (!Array.isArray(parsed)) {
    throw createPrologueError("SESSION_LEDGER_COMMIT_FAILED", "This session's entry record is unreadable.");
  }
  return { entries: parsed as readonly SessionEntry[], version: record.version };
}

/** 整份写回，按盘上版本 CAS。崩在中间要么有这一条要么没有，不出现半条。 */
export async function writeEntries(
  store: ScopedStorage,
  sessionId: string,
  entries: readonly SessionEntry[],
  expectedVersion: number | undefined,
): Promise<void> {
  await store.commit(entriesWrite(sessionId, entries, expectedVersion));
}

export function entriesWrite(sessionId: string, entries: readonly SessionEntry[], expectedVersion = 0) {
  return {
    kind: ENTRIES_KIND,
    id: sessionId,
    expectedVersion,
    metadata: { sessionId, count: entries.length },
    secureBody: new TextEncoder().encode(JSON.stringify(entries)),
  };
}

/** Pin the Session read by the input owner without mutating the Session itself. */
export function compareSession(owner: StorageRecord) {
  return { kind: SESSION_KIND, id: owner.id, expectedVersion: owner.version, batchAction: "compare" as const,
    metadata: owner.metadata, secureBody: secureBodyFor(owner.id) };
}
