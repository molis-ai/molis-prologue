import { createPrologueError } from "../../kernel/core/index.js";
import type { WebSearchAdapter, WebSearchHit, WebSearchOutcome, WebSearchRequest } from "../core/search.js";

type Fields = Record<string, unknown>;
function record(value: unknown): Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {};
}
function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
function invalid(): never {
  throw createPrologueError("SOURCE_SEARCH_FAILED", "The provider did not return a usable search response.");
}
function parse(raw: string): Fields {
  try { return record(JSON.parse(raw)); } catch { return invalid(); }
}
function json(fields: Fields) {
  return { bytes: new TextEncoder().encode(JSON.stringify(fields)), contentType: "application/json" };
}
function decode(rows: unknown, map: (fields: Fields) => Partial<WebSearchHit>): WebSearchOutcome {
  if (!Array.isArray(rows)) return invalid();
  const hits: WebSearchHit[] = [];
  for (const [index, value] of (rows as unknown[]).entries()) {
    const fields = record(value);
    const url = text(fields["url"]);
    if (!url || !/^https?:\/\//iu.test(url) || !URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (parsed.username || parsed.password) continue;
    hits.push(Object.freeze({
      rank: index + 1, url, title: text(fields["title"]) ?? url,
      site: text(fields["site_name"]) ?? parsed.hostname,
      snippet: undefined, publishedAt: undefined, score: undefined, ...map(fields),
    }));
  }
  return Object.freeze({ hits: Object.freeze(hits), skipped: rows.length - hits.length,
    answer: undefined, spend: Object.freeze({ amount: undefined, currency: undefined }) });
}

function checkFilters(request: WebSearchRequest, freshness = false): void {
  if (request.includeDomains?.length || request.excludeDomains?.length || request.locale ||
      (!freshness && request.freshness)) {
    throw createPrologueError("SOURCE_SEARCH_UNSUPPORTED", "This search adapter cannot apply the requested filters.");
  }
}

export const DEEPSEEK_SEARCH: WebSearchAdapter = {
  protocol: "deepseek-search", authScheme: "bearer", maxPerCall: 50,
  extraHeaders: () => ({}),
  buildBody({ request }) {
    checkFilters(request);
    return json({ query: request.query, count: request.limit });
  },
  readOutcome(raw) {
    return decode(parse(raw)["results"], fields => ({
      snippet: text(fields["snippet"]) ?? text(fields["summary"]),
      ...(text(fields["summary"]) ? { summary: String(fields["summary"]) } : {}),
      publishedAt: text(fields["date"]),
      score: typeof fields["rerank_score"] === "number" ? fields["rerank_score"] : undefined,
    }));
  },
};

const period = { day: "pd", week: "pw", month: "pm", year: "py" } as const;
export const BRAVE_SEARCH: WebSearchAdapter = {
  protocol: "brave-search", authScheme: "x-subscription-token", maxPerCall: 20, method: "GET",
  extraHeaders: () => ({ accept: "application/json" }),
  buildBody({ request }) {
    checkFilters(request, true);
    return { bytes: new Uint8Array(), query: {
      q: request.query, text_decorations: "false",
      ...(request.limit === undefined ? {} : { count: String(request.limit) }),
      ...(request.freshness ? { freshness: period[request.freshness] } : {}),
    } };
  },
  readOutcome(raw) {
    return decode(record(parse(raw)["web"])["results"], fields => {
      const fragments = fields["extra_snippets"];
      return { snippet: text(fields["description"]), publishedAt: text(fields["page_age"]),
        ...(Array.isArray(fragments) ? { fragments: Object.freeze(fragments.filter((v): v is string => typeof v === "string")) } : {}) };
    });
  },
};

function anyRows(message: string): unknown {
  if (/^Free quota exhausted\b/iu.test(message)) {
    throw createPrologueError("SOURCE_SEARCH_FAILED", "AnySearch free quota exhausted.");
  }
  if (message.startsWith("{")) {
    const data = parse(message);
    return data["results"] ?? record(data["data"])["results"] ?? data["items"];
  }
  if (message.startsWith("[")) {
    try { return JSON.parse(message) as unknown; } catch { return invalid(); }
  }
  const [head, ...blocks] = message.replaceAll("\r\n", "\n").split(/^###\s+\d+\.\s+/mu);
  const count = /^## Search Results \((\d+) results?\b/iu.exec(head ?? "");
  if (!count || Number(count[1]) !== blocks.length) return invalid();
  return blocks.map(block => {
    const [title, ...lines] = block.split("\n");
    const index = lines.findIndex(line => /^-\s*\*\*URL\*\*:/u.test(line.trim()));
    if (index < 0) return {};
    return { title: title?.trim(), url: lines[index]?.split("**URL**:")[1]?.trim(),
      snippet: lines.slice(index + 1).join("\n").trim().replace(/^-\s+/u, "") };
  });
}

/** Stateless MCP over HTTPS. No generic remote tools or session credentials. */
export const ANYSEARCH: WebSearchAdapter = {
  protocol: "anysearch", authScheme: "none", maxPerCall: 10,
  extraHeaders: () => ({ accept: "application/json", "x-anysearch-client": "molis-prologue/1.0.0" }),
  buildBody({ request }) {
    checkFilters(request);
    return json({ jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "search", arguments: { query: request.query, max_results: request.limit ?? 10 } } });
  },
  readOutcome(raw) {
    const rpc = parse(raw);
    if (rpc["jsonrpc"] !== "2.0" || rpc["id"] !== 1 || rpc["error"]) return invalid();
    const result = record(rpc["result"]);
    const content = result["content"];
    const block = Array.isArray(content) ? content.map(record).find(part => part["type"] === "text") : undefined;
    const message = text(block?.["text"])?.trim();
    if (result["isError"] === true && !message?.startsWith("Free quota exhausted")) return invalid();
    const rows = record(result["structuredContent"])["results"] ?? (message ? anyRows(message) : undefined);
    return decode(rows, fields => ({ snippet: text(fields["snippet"]) ?? text(fields["content"]) ?? text(fields["description"]),
      publishedAt: text(fields["published_date"]) ?? text(fields["date"]) }));
  },
};
