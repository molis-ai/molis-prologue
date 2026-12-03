import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { createSessionLifecycle } from "./lifecycle.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { readLedger, readPersisted, SESSION_KIND, type Persisted } from "./records.js";

/**
 * 对**本机已落盘的会话正文**做有界全文检索，**包括已经被压缩拿掉、
 * 当前模型看不见的那些段**。
 *
 * 压缩换掉的是下一次请求的前缀，不是历史；事件账一条不删，所以三天前
 * 那句已经被摘要顶掉的话仍然在盘上，这里搜得到它。
 *
 * **只读。** 不改事件账，也不把命中塞回上下文——要带回去得走
 * `context/pack`，那条路上才有出处和信任级。
 */

/** 一条命中来自哪一类文本。**分开是为了能只搜人说的那半边。** */
export type SessionSearchRole =
  /** 人这一轮说的。 */
  | "prompt"
  /** 模型的正文。 */
  | "assistant"
  /** 模型的推理过程。和正文分开——它不是模型给出的答案。 */
  | "reasoning"
  /** 一次工具调用（名字和入参）。 */
  | "tool-call"
  /** 一次工具观察。 */
  | "tool-result";

/** 一条命中。**带出处**，否则人拿着一段摘录无从跳回去。 */
export interface SessionSearchHit {
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  /** 命中开头所在事件在这本账里的序号，从 0 起。**跳回去按它。** */
  readonly seq: number;
  /**
   * 命中结尾所在事件的序号。
   *
   * 模型的正文和推理是一片一片流出来的，一句话常被切进好几条事件；
   * 检索先把连续的片段合成一段再找，所以一条命中可以跨片。不跨片时
   * 它和 `seq` 相等。
   */
  readonly endSeq: number;
  readonly role: SessionSearchRole;
  /** 有界摘录，命中那一段在中间。 */
  readonly excerpt: string;
}

export interface SessionSearchReport {
  readonly hits: readonly SessionSearchHit[];
  /**
   * 没扫完就停了，后面可能还有。
   *
   * **说出来**：一份看起来完整、其实截断了的结果，会让人以为「只有这
   * 几条」而放弃再找。
   */
  readonly truncated: boolean;
  /**
   * 为什么停：命中数到了上限（`hits`），还是要翻的会话超过了
   * `SESSION_SEARCH_MAX_SESSIONS`（`sessions`）。没截断就没有这一项。
   */
  readonly truncatedBy?: "hits" | "sessions";
  /**
   * 完整扫过的会话条数。
   *
   * 和 `truncated`、`cancelled`、`unreadable` 一起说清这份结果覆盖到哪：
   * 「扫了没命中」和「根本没扫到」在 `hits` 上一模一样。
   */
  readonly scannedSessions: number;
  /**
   * 中途被取消了。
   *
   * 取消不是失败，已经扫出来的那些照给——但**要说清这不是全部**。
   */
  readonly cancelled: boolean;
  /**
   * 这几条会话没扫成（解不开、账坏了）。
   *
   * **列出来，不当成「没命中」**：两者在观感上一模一样，而前者的正文
   * 可能正是人要找的东西。
   */
  readonly unreadable: readonly {
    readonly session: ExactRef<"session">;
    readonly why: string;
  }[];
}

/** 一次查询最多回多少条。**有界**是分册要求。 */
export const SESSION_SEARCH_MAX_HITS = 100;
/** 一条摘录最多多长。 */
export const SESSION_SEARCH_MAX_EXCERPT_CHARS = 240;
/** 一次最多翻多少条会话。防止一条查询把整块盘读一遍。 */
export const SESSION_SEARCH_MAX_SESSIONS = 500;

export interface SessionSearchQuery {
  /**
   * 要找的那串字。**纯文本**。
   *
   * 这里不收正则：手上没有线性时间的正则引擎，而一个会灾难性回溯的
   * 模式卡在 `RegExp.exec` 里面是**打断不了的**——那会让「可取消」
   * 这条恰恰在最需要它的查询上失效。宁可少一样，不给一个假承诺。
   */
  readonly text: string;
  /** 默认不区分大小写：人记得的是那句话，不是当时的大小写。 */
  readonly caseSensitive?: boolean;
  /**
   * 只搜这几条，按 id 直接读，不翻别的会话。最多
   * `SESSION_SEARCH_MAX_SESSIONS` 条。不给就是**本应用、本主人**名下的
   * 所有会话。
   */
  readonly sessions?: readonly ExactRef<"session">[];
  /** 只搜这几类文本。不给就是全搜。 */
  readonly roles?: readonly SessionSearchRole[];
  /** 只要调用过工具的那几本账。**不给就是不筛。** */
  readonly withToolCalls?: boolean;
  readonly limit?: number;
  readonly excerptChars?: number;
}

/** 一条事件里可搜的那段文字。没有就是没有。 */
function searchable(event: ModelEvent): { role: SessionSearchRole; text: string } | undefined {
  switch (event.type) {
    case "prompt":
      return { role: "prompt", text: event.text };
    case "text-delta":
      return { role: "assistant", text: event.text };
    case "reasoning-delta":
      return { role: "reasoning", text: event.text };
    case "tool-call":
      return { role: "tool-call", text: `${event.call.name} ${JSON.stringify(event.call.input)}` };
    case "tool-result":
      return { role: "tool-result", text: event.text };
    default:
      // 其余的事件没有正文。**不硬凑一段**——把状态机的字段拼成
      // 「正文」，搜出来的是引擎自己的话，不是这场对话里说过的。
      return undefined;
  }
}

/** 命中那一段前后各留一点，好让人看得出上下文。 */
function excerptAround(text: string, at: number, length: number, max: number): string {
  if (text.length <= max) {
    return text;
  }
  const slack = Math.max(0, max - length);
  const from = Math.max(0, at - Math.floor(slack / 2));
  const to = Math.min(text.length, from + max);
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
}

interface SessionSearchDeps {
  readonly store: ScopedStorage;
  readonly captureSession: ReturnType<typeof createSessionLifecycle>["capture"];
  /**
   * 人喊停了没有。
   *
   * **可取消**是分册要求，而这里能做到是因为**这一整块不建索引**：
   * 扫到哪算哪，扔掉就干净了。有索引的话，取消会在盘上留下半个
   * ——那半个既不完整又看起来可用，比没有更糟。
   */
  readonly cancelled?: () => boolean;
}

/** 一条要翻的会话：它的身份和已终态的 Run。 */
interface SessionRow {
  readonly id: string;
  readonly runs: readonly string[];
}

type Unreadable = SessionSearchReport["unreadable"][number];

/**
 * 一段可搜的文字：一条事件，或者连续几片流式正文合成的一段。
 *
 * `pieces` 记每一片在 `text` 里从哪儿起、原来是第几条事件，命中的位置
 * 靠它换回事件序号。
 */
interface Passage {
  readonly role: SessionSearchRole;
  text: string;
  readonly streamed: boolean;
  readonly pieces: { readonly seq: number; readonly at: number }[];
}

/**
 * 把一本账切成可搜的段。
 *
 * 模型的正文、推理一片一片流出来，一句话常被切进好几条 `text-delta`。
 * 逐片比的话，跨片的那句话永远搜不到——而它和一整条写进去的话没有区别。
 * 所以**同一类的连续流式片段先合成一段**；中间夹了别的事件（工具调用、
 * 用量、换角色）就断开，不把两次回答拼成一句。
 */
function passagesOf(events: readonly ModelEvent[]): readonly Passage[] {
  const passages: Passage[] = [];
  let open: Passage | undefined;
  for (const [seq, event] of events.entries()) {
    const held = searchable(event);
    const streamed = event.type === "text-delta" || event.type === "reasoning-delta";
    if (held !== undefined && streamed && open?.streamed === true && open.role === held.role) {
      open.pieces.push({ seq, at: open.text.length });
      open.text += held.text;
      continue;
    }
    open = held === undefined ? undefined : { role: held.role, text: held.text, streamed, pieces: [{ seq, at: 0 }] };
    if (open !== undefined) passages.push(open);
  }
  return passages;
}

/** 段里第 `at` 个字落在哪一条事件上。 */
function seqAt(passage: Passage, at: number): number {
  let seq = passage.pieces[0]!.seq;
  for (const piece of passage.pieces) {
    if (piece.at > at) break;
    seq = piece.seq;
  }
  return seq;
}

const unreadableWhy = (error: unknown, fallback: string): string =>
  (error as { safeMessage?: string }).safeMessage ?? (error as Error).message ?? fallback;

/**
 * 点名的会话：**按 id 直接读**，不翻本应用的整张会话表。
 *
 * 原来先翻表再过滤，翻到上限就停——排在后面的点名会话被静默跳过，结果
 * 看起来就是「没命中」。点名本身已经有界（最多 `SESSION_SEARCH_MAX_SESSIONS` 条）。
 */
async function namedRows(
  store: ScopedStorage,
  named: readonly ExactRef<"session">[],
  unreadable: Unreadable[],
): Promise<readonly SessionRow[]> {
  const rows: SessionRow[] = [];
  for (const id of new Set(named.map((one) => one.id))) {
    const record = await store.get({ kind: SESSION_KIND, id });
    // 不存在、已清除：本应用名下没有这条会话，没有东西可搜。
    if (record === undefined || record.tombstoned) continue;
    const row = rowOf(record.id, () => readPersisted(record), unreadable);
    if (row !== undefined) rows.push(row);
  }
  return rows;
}

/** 本应用名下的会话，最多翻 `SESSION_SEARCH_MAX_SESSIONS` 条；**翻不完要说出来**。 */
async function listedRows(
  store: ScopedStorage,
  cancelled: () => boolean,
  unreadable: Unreadable[],
): Promise<{ readonly rows: readonly SessionRow[]; readonly more: boolean; readonly cancelled: boolean }> {
  const rows: SessionRow[] = [];
  let cursor: string | undefined;
  for (;;) {
    if (cancelled()) return { rows, more: false, cancelled: true };
    const page = await store.list(cursor === undefined ? { kind: SESSION_KIND, limit: 100 } : { kind: SESSION_KIND, limit: 100, cursor });
    for (const id of page.damaged ?? []) {
      unreadable.push({ session: mintRef("session", id), why: "that session record envelope is damaged" });
    }
    for (const record of page.records) {
      // Archive remains searchable; a purge decision hides all old bodies immediately.
      if (record.tombstoned) continue;
      const row = rowOf(record.id, () => readPersisted(record), unreadable);
      if (row === undefined) continue;
      if (rows.length >= SESSION_SEARCH_MAX_SESSIONS) return { rows, more: true, cancelled: false };
      rows.push(row);
    }
    if (page.cursor === undefined) return { rows, more: false, cancelled: false };
    cursor = page.cursor;
  }
}

function clampSearchBound(given: number | undefined, max: number): number {
  if (given === undefined || typeof given !== "number" || Number.isNaN(given)) {
    return max;
  }
  if (given <= 0) return 1;
  return Math.min(Math.floor(given), max);
}

/** 一条会话记录能不能翻：坏了的**记一笔，不当成「这条没命中」**；已清除的不翻。 */
function rowOf(id: string, read: () => Persisted | undefined, unreadable: Unreadable[]): SessionRow | undefined {
  let held: Persisted | undefined;
  try {
    held = read();
  } catch (error) {
    unreadable.push({ session: mintRef("session", id), why: unreadableWhy(error, "that session record could not be read") });
    return undefined;
  }
  return held?.state === "purged" ? undefined : { id, runs: held?.runs ?? [] };
}

export async function searchSessions(
  deps: SessionSearchDeps,
  query: SessionSearchQuery,
): Promise<SessionSearchReport> {
  if (query.text.length === 0) {
    // 空串命中一切。回一份「全都命中」的结果没有任何用处，而它看起来
    // 像是搜到了东西。
    throw createPrologueError("SESSION_SEARCH_QUERY_INVALID", "A search needs something to look for.");
  }
  if (query.sessions !== undefined && query.sessions.length > SESSION_SEARCH_MAX_SESSIONS) {
    throw createPrologueError("SESSION_SEARCH_QUERY_INVALID", `A search names at most ${SESSION_SEARCH_MAX_SESSIONS} sessions.`);
  }
  const limit = clampSearchBound(query.limit, SESSION_SEARCH_MAX_HITS);
  const excerptChars = clampSearchBound(query.excerptChars, SESSION_SEARCH_MAX_EXCERPT_CHARS);
  const needle = query.caseSensitive === true ? query.text : query.text.toLowerCase();
  const roles = query.roles === undefined ? undefined : new Set(query.roles);
  const cancelled = deps.cancelled ?? ((): boolean => false);

  const hits: SessionSearchHit[] = [];
  const unreadable: Unreadable[] = [];
  let scannedSessions = 0;
  const finish = async (stop: { cancelled?: true; truncatedBy?: "hits" | "sessions" } = {}): Promise<SessionSearchReport> => {
    const visible = new Map<string, () => boolean>();
    const checked = new Set<string>();
    for (const hit of hits) {
      if (checked.has(hit.session.id)) continue;
      checked.add(hit.session.id);
      const current = deps.captureSession(hit.session);
      const record = await deps.store.get({ kind: SESSION_KIND, id: hit.session.id });
      if (!record || record.tombstoned) continue;
      try {
        if (readPersisted(record)?.state !== "purged") visible.set(hit.session.id, current);
      } catch (error) {
        unreadable.push({ session: hit.session, why: unreadableWhy(error, "that session record could not be read") });
      }
    }
    return Object.freeze({
      hits: Object.freeze(hits.filter((hit) => visible.get(hit.session.id)?.())),
      truncated: stop.truncatedBy !== undefined,
      ...(stop.truncatedBy === undefined ? {} : { truncatedBy: stop.truncatedBy }),
      cancelled: stop.cancelled === true,
      scannedSessions,
      unreadable: Object.freeze(unreadable),
    });
  };

  let rows: readonly SessionRow[];
  let moreSessions = false;
  if (query.sessions === undefined) {
    const listed = await listedRows(deps.store, cancelled, unreadable);
    if (listed.cancelled) return finish({ cancelled: true });
    rows = listed.rows;
    moreSessions = listed.more;
  } else {
    rows = await namedRows(deps.store, query.sessions, unreadable);
  }

  for (const row of rows) {
    const sessionRef = mintRef("session", row.id);
    let complete = true;
    for (const runId of row.runs) {
      if (hits.length >= limit) return finish({ truncatedBy: "hits" });
      if (cancelled()) return finish({ cancelled: true });
      let events: readonly ModelEvent[] | undefined;
      try {
        events = await readLedger(deps.store, row.id, runId);
      } catch (error) {
        // 解不开、账坏了。**记一笔，不当成「这条没命中」。**
        unreadable.push({ session: sessionRef, why: unreadableWhy(error, "that ledger could not be read") });
        complete = false;
        continue;
      }
      if (events === undefined) continue;
      if (query.withToolCalls === true && !events.some((one) => one.type === "tool-call")) continue;
      const runRef = mintRef("run", runId);
      for (const passage of passagesOf(events)) {
        if (roles !== undefined && !roles.has(passage.role)) continue;
        const haystack = query.caseSensitive === true ? passage.text : passage.text.toLowerCase();
        const at = haystack.indexOf(needle);
        if (at < 0) continue;
        if (hits.length >= limit) return finish({ truncatedBy: "hits" });
        hits.push({
          session: sessionRef,
          run: runRef,
          seq: seqAt(passage, at),
          endSeq: seqAt(passage, at + needle.length - 1),
          role: passage.role,
          // 摘录从**原文**里切，不从小写化那份切——回给人看的要是
          // 他当时写下的样子。
          excerpt: excerptAround(passage.text, at, needle.length, excerptChars),
        });
      }
    }
    if (complete) scannedSessions += 1;
  }

  return finish(moreSessions ? { truncatedBy: "sessions" } : {});
}
