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
  /** 事件在这本账里的序号，从 0 起。**跳回去按它。** */
  readonly seq: number;
  readonly role: SessionSearchRole;
  /** 有界摘录，命中那一段在中间。 */
  readonly excerpt: string;
}

export interface SessionSearchReport {
  readonly hits: readonly SessionSearchHit[];
  /**
   * 命中到上限了，后面还有没扫的。
   *
   * **说出来**：一份看起来完整、其实截断了的结果，会让人以为「只有这
   * 几条」而放弃再找。
   */
  readonly truncated: boolean;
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
  /** 只搜这几条。不给就是**本应用、本主人**名下的所有会话。 */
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

export async function searchSessions(
  deps: SessionSearchDeps,
  query: SessionSearchQuery,
): Promise<SessionSearchReport> {
  if (query.text.length === 0) {
    // 空串命中一切。回一份「全都命中」的结果没有任何用处，而它看起来
    // 像是搜到了东西。
    throw createPrologueError("SESSION_SEARCH_QUERY_INVALID", "A search needs something to look for.");
  }
  const limit = Math.min(query.limit ?? SESSION_SEARCH_MAX_HITS, SESSION_SEARCH_MAX_HITS);
  const excerptChars = Math.min(query.excerptChars ?? SESSION_SEARCH_MAX_EXCERPT_CHARS, SESSION_SEARCH_MAX_EXCERPT_CHARS);
  const needle = query.caseSensitive === true ? query.text : query.text.toLowerCase();
  const roles = query.roles === undefined ? undefined : new Set(query.roles);
  const cancelled = deps.cancelled ?? ((): boolean => false);

  const hits: SessionSearchHit[] = [];
  const unreadable: { session: ExactRef<"session">; why: string }[] = [];
  let truncated = false;
  const finish = async (wasCancelled: boolean): Promise<SessionSearchReport> => {
    const visible = new Map<string, () => boolean>();
    for (const hit of hits) {
      if (visible.has(hit.session.id)) continue;
      const current = deps.captureSession(hit.session);
      const record = await deps.store.get({ kind: SESSION_KIND, id: hit.session.id });
      if (record && !record.tombstoned && readPersisted(record)?.state !== "purged") visible.set(hit.session.id, current);
    }
    return Object.freeze({ hits: Object.freeze(hits.filter(hit => visible.get(hit.session.id)?.())),
      truncated, cancelled: wasCancelled, unreadable: Object.freeze(unreadable) });
  };


  /** 点名了就只翻这几条。**不给就翻本应用名下的**——隔离由存储保证。 */
  const named = query.sessions === undefined ? undefined : new Set(query.sessions.map((one) => one.id));

  const rows: { id: string; runs: readonly string[] }[] = [];
  let cursor: string | undefined;
  while (rows.length < SESSION_SEARCH_MAX_SESSIONS) {
    if (cancelled()) {
      return finish(true);
    }
    const page = await deps.store.list(
      cursor === undefined
        ? { kind: SESSION_KIND, limit: 100 }
        : { kind: SESSION_KIND, limit: 100, cursor },
    );
    for (const record of page.records) {
      // Archive remains searchable; a purge decision hides all old bodies immediately.
      if (record.tombstoned) {
        continue;
      }
      if (named !== undefined && !named.has(record.id)) {
        continue;
      }
      let held: Persisted | undefined;
      try {
        held = readPersisted(record);
      } catch (error) {
        // 这条会话的记录坏了。**记一笔，不当成「这条没命中」**——和下面账读不出来同一个处理。
        unreadable.push({
          session: mintRef("session", record.id),
          why: (error as { safeMessage?: string }).safeMessage ?? "that session record could not be read",
        });
        continue;
      }
      if (held?.state !== "purged") rows.push({ id: record.id, runs: held?.runs ?? [] });
    }
    if (page.cursor === undefined) {
      break;
    }
    cursor = page.cursor;
  }

  for (const row of rows) {
    const sessionRef = mintRef("session", row.id);
    for (const runId of row.runs) {
      if (hits.length >= limit) {
        truncated = true;
        return finish(false);
      }
      if (cancelled()) {
        return finish(true);
      }
      let events: readonly ModelEvent[] | undefined;
      try {
        events = await readLedger(deps.store, row.id, runId);
      } catch (error) {
        // 解不开、账坏了。**记一笔，不当成「这条没命中」。**
        unreadable.push({
          session: sessionRef,
          why:
            (error as { safeMessage?: string }).safeMessage ??
            (error as Error).message ??
            "that ledger could not be read",
        });
        continue;
      }
      if (events === undefined) {
        continue;
      }
      if (query.withToolCalls === true && !events.some((one) => one.type === "tool-call")) {
        continue;
      }
      const runRef = mintRef("run", runId);
      for (const [seq, event] of events.entries()) {
        const held = searchable(event);
        if (held === undefined || (roles !== undefined && !roles.has(held.role))) {
          continue;
        }
        const haystack = query.caseSensitive === true ? held.text : held.text.toLowerCase();
        const at = haystack.indexOf(needle);
        if (at < 0) {
          continue;
        }
        if (hits.length >= limit) {
          truncated = true;
          break;
        }
        hits.push({
          session: sessionRef,
          run: runRef,
          seq,
          role: held.role,
          // 摘录从**原文**里切，不从小写化那份切——回给人看的要是
          // 他当时写下的样子。
          excerpt: excerptAround(held.text, at, needle.length, excerptChars),
        });
      }
    }
  }

  return finish(false);
}
