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
  /** 未扫完时区分命中预算和应用指定的会话预算。 */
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

const DEFAULT_HITS = 100;
const DEFAULT_EXCERPT_CHARS = 240;
/** Storage fetch size. It never limits the search scope. */
const SESSION_PAGE_SIZE = 100;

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
  /** Direct, deduplicated lookups in this owner scope. Omit to search all visible sessions. */
  readonly sessions?: readonly ExactRef<"session">[];
  /** 只搜这几类文本。不给就是全搜。 */
  readonly roles?: readonly SessionSearchRole[];
  /** 只要调用过工具的那几本账。**不给就是不筛。** */
  readonly withToolCalls?: boolean;
  /** Optional scan budget for either scope. Omit for all sessions. */
  readonly maxSessions?: number;
  /** Number of hits. Default 100. Infinity returns all hits. */
  readonly limit?: number;
  /** Excerpt body in UTF-16 units, excluding ellipses. Default 240, zero for locations, Infinity for full passages. */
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
  if (max === 0) return "";
  const slack = Math.max(0, max - length);
  let from = Math.max(0, Math.min(text.length - max, at - Math.floor(slack / 2)));
  let to = Math.min(text.length, from + max);
  if (from && /[\uDC00-\uDFFF]/.test(text.charAt(from))) from++;
  if (to < text.length && /[\uD800-\uDBFF]/.test(text.charAt(to - 1))) to--;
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

/** Interleave Session and Run reads so cancellation and early results stop further page requests. */
async function* sessionRows(
  store: ScopedStorage,
  named: ReadonlySet<string> | undefined,
  cancelled: () => boolean,
  unreadable: Unreadable[],
): AsyncGenerator<SessionRow> {
  if (named !== undefined) {
    for (const id of named) {
      if (cancelled()) return;
      const record = await store.get({ kind: SESSION_KIND, id });
      if (!record || record.tombstoned) continue;
      const row = rowOf(record.id, () => readPersisted(record), unreadable);
      if (row) yield row;
    }
    return;
  }
  let cursor: string | undefined;
  do {
    if (cancelled()) return;
    const page = await store.list({ kind: SESSION_KIND, limit: SESSION_PAGE_SIZE,
      ...(cursor === undefined ? {} : { cursor }) });
    for (const id of page.damaged ?? []) {
      unreadable.push({ session: mintRef("session", id), why: "that session record envelope is damaged" });
    }
    for (const record of page.records) {
      if (cancelled()) return;
      if (record.tombstoned) continue;
      const row = rowOf(record.id, () => readPersisted(record), unreadable);
      if (row) yield row;
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
}

function searchBudget(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return value > 0 ? Math.max(1, Math.floor(value)) : 0;
}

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
  const limit = searchBudget(query.limit, DEFAULT_HITS);
  const excerptChars = searchBudget(query.excerptChars, DEFAULT_EXCERPT_CHARS);
  const maxSessions = searchBudget(query.maxSessions, Infinity);
  const { withToolCalls, caseSensitive } = query;
  const named = query.sessions === undefined ? undefined : new Set(query.sessions.map(session => session.id));
  const needle = caseSensitive ? query.text : query.text.toLowerCase();
  const roles = query.roles === undefined ? undefined : new Set(query.roles);
  let stopped = false;
  const cancelled = () => stopped ||= deps.cancelled?.() === true;

  const hits: SessionSearchHit[] = [];
  const unreadable: Unreadable[] = [];
  let scannedSessions = 0;
  const finish = async (stop: { cancelled?: true; truncatedBy?: "hits" | "sessions" } = {}): Promise<SessionSearchReport> => {
    const visible = new Map<string, () => boolean>();
    const checked = new Set<string>();
    for (const hit of hits) {
      if (cancelled()) break;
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
      cancelled: stop.cancelled === true || cancelled(),
      scannedSessions,
      unreadable: Object.freeze(unreadable),
    });
  };

  let started = 0;
  for await (const row of sessionRows(deps.store, named, cancelled, unreadable)) {
    if (cancelled()) return finish({ cancelled: true });
    if (started >= maxSessions) return finish({ truncatedBy: "sessions" });
    started++;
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
      if (cancelled()) return finish({ cancelled: true });
      if (events === undefined) continue;
      if (withToolCalls === true && !events.some((one) => one.type === "tool-call")) continue;
      const runRef = mintRef("run", runId);
      for (const passage of passagesOf(events)) {
        if (roles !== undefined && !roles.has(passage.role)) continue;
        const haystack = caseSensitive ? passage.text : passage.text.toLowerCase();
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

  return finish(cancelled() ? { cancelled: true } : {});
}
