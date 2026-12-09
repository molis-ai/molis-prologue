import { armBoundedTimeout, createPrologueError, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import { createModelResponses, unknownUsage, type ModelResponses, type UsageLedger } from "../../model/core/index.js";
import { assertWebSearchLimit, assertWebSearchRequest, type SelectWebSearchAdapter, type WebSearchHit, type WebSearchRequest } from "./search.js";

/** 单次网页搜索响应的物理体积护栏（`L5` 防 OOM）。 */
const DEFAULT_MAX_SEARCH_RESPONSE_BYTES = 10 * 1024 * 1024;
const UTF8_ENCODER = new TextEncoder();

/**
 * 网页搜索接在装配根上。
 *
 * 和出图同一个道理：**App 不起 Agent 也要搜得了**。参照物里几家都只把
 * 搜索做成一个给模型点的工具，于是他们的 App 想搜一次，得先假装派一个
 * Agent 出来。
 *
 * 这一层只干**接线**：读 adapter、过 Host 那道门、记账。搜索本身那几条
 * 判断（空查询、条数上限、结果怎么解）在 `source/core/search.ts` 里——
 * 装配根不拥有领域逻辑。
 */

/** 一次搜索的回执。 */
export interface WebSearchReceipt {
  readonly hits: readonly WebSearchHit[];
  /** 对方顺带写的那句直接回答。**它是模型写的**，所以单独放。 */
  readonly answer: string | undefined;
}

export interface WebSearchInput extends WebSearchRequest {
  readonly protocol: string;
  readonly endpoint: string;
  /**
   * 这一次用哪把钥匙。
   *
   * **只有 adapter 声明 `none` 时才可以不给**：自建的那几家（SearxNG
   * 一类）没有钥匙。声明了 `bearer` 却不给，Host 会在派出前就报「凭证
   * 不可用」——那句话是对的，但要到出网那一刻才听得到。
   */
  readonly credentialRef?: ExactRef<"credential">;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

/** 模型那条路用哪一份配置。**模型说不出这几样，也不该说得出。** */
export interface WebSearchDefaults {
  readonly protocol: string;
  readonly endpoint: string;
  readonly credentialRef?: ExactRef<"credential">;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface WebSearchSurface {
  search(input: WebSearchInput): Promise<WebSearchReceipt>;
  /**
   * 定下模型那条路用哪一家、往哪发、拿哪把钥匙。
   *
   * **为什么不让模型点名**：让模型在工具参数里点 provider 和钥匙，等于
   * 把选服务和选钥匙的权力交给了提示词——而提示词可能是从网页上读来
   * 的，正好就是这次搜索会带回来的那种网页。
   *
   * 不设就是模型那条路不可用——工具**仍在闭集里**，调用时照实报。
   */
  useDefaults(defaults: WebSearchDefaults): void;
  defaults(): WebSearchDefaults | undefined;
}

/**
 * 把 GET 的查询参数接到地址上。**按 URL 解析再加**：手拼字符串会把参数接到 `#…` 片段后面，
 * 对方根本收不到。地址解析不了就原样交给 Host，由那道网页地址闸照实拒。
 */
function withQuery(endpoint: string, query: Readonly<Record<string, string>>): string {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return endpoint;
  }
  for (const [key, value] of Object.entries(query)) url.searchParams.append(key, value);
  return url.toString();
}

function responsesForHost(host: PrologueHost): ModelResponses {
  return createModelResponses({
    ...host,
    executeModelNetwork(req) {
      let sawBytes = false;
      return host.executeModelNetwork({
        ...req,
        ...(req.onBytes === undefined
          ? {}
          : {
              onBytes: (chunk) => {
                sawBytes = true;
                req.onBytes!(chunk);
              },
            }),
        onFrame: (frame) => {
          req.onFrame(frame);
          if (!sawBytes && req.onBytes !== undefined) {
            req.onBytes(UTF8_ENCODER.encode(frame));
          }
        },
      });
    },
  });
}

export function createWebSearchSurface(
  deps: (
    | { readonly responses: ModelResponses; readonly host?: undefined }
    | { readonly host: PrologueHost; readonly responses?: undefined }
  ) & {
    readonly usage: UsageLedger;
    readonly selectAdapter: SelectWebSearchAdapter;
    readonly assertReady: () => void;
    readonly defaultTimeoutMs: number;
    readonly maxResponseBytes?: number;
  },
): WebSearchSurface {
  const rawCap = deps.maxResponseBytes;
  const maxResponseBytes =
    rawCap !== undefined && Number.isFinite(rawCap)
      ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, Math.floor(rawCap)))
      : DEFAULT_MAX_SEARCH_RESPONSE_BYTES;
  const responses = deps.responses ?? responsesForHost(deps.host);
  let defaults: WebSearchDefaults | undefined;

  return {
    useDefaults(next): void {
      deps.assertReady();
      defaults = next;
    },

    defaults(): WebSearchDefaults | undefined {
      return defaults;
    },

    search(input): Promise<WebSearchReceipt> {
      return responses.run(input.signal, async (lifecycle) => {
        deps.assertReady();
        const timeoutMs = input.timeoutMs ?? deps.defaultTimeoutMs;
        const timeout = new AbortController();
        const disarm = armBoundedTimeout(timeoutMs, () => {
          timeout.abort(createPrologueError("MODEL_NETWORK_FAILED", "The web search request timed out."));
        });
        try {
          const signal = AbortSignal.any([lifecycle, timeout.signal]);
          signal.throwIfAborted();
          const adapter = deps.selectAdapter(input.protocol);
          // **都在出网之前。** 空查询拒；条数夹到这家一次给得出的那么多，发出去的就是夹过的数
          // ——有几家是截到上限就静默返回，原样递过去调用方会以为自己拿到的是全部。
          assertWebSearchRequest(input);
          const limit = assertWebSearchLimit(input, adapter);
          // **出网前先过用量预算门**——预算已经撞顶时，网页搜索同样零出网。
          deps.usage.assertCanDispatch();
          const { limit: _asked, ...rest } = input;
          const request: WebSearchRequest = limit === undefined ? rest : { ...rest, limit };

          const body = adapter.buildBody({ request });
          const get = adapter.method === "GET";
          const endpoint = get && body.query !== undefined ? withQuery(input.endpoint, body.query) : input.endpoint;
          signal.throwIfAborted();

          let raw: string;
          try {
            const response = await responses.request(
              {
                /*
                 * **`web`，不是 `model`。**
                 *
                 * 一台只放行了模型的 Runtime 搜不了，这是对的：往搜索服务发的
                 * 那句话和往模型发的那句话是两次不同的外泄，而且去的是两家。
                 */
                channel: "web",
                ...(get ? { method: "GET" as const } : {}),
                // GET 的参数接在地址后面；地址照样过 Host 那道网页地址闸。
                endpoint,
                ...(input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef }),
                body: get ? new Uint8Array(0) : body.bytes,
                timeoutMs,
                maxResponseBytes,
                authScheme: adapter.authScheme,
                extraHeaders: {
                  ...adapter.extraHeaders(),
                  ...(get || body.contentType === undefined ? {} : { "content-type": body.contentType }),
                },
              },
              signal,
            );
            raw = new TextDecoder().decode(response.bytes);
          } catch (error) {
            if (isPrologueError(error) && error.code === "MODEL_RESPONSE_INVALID") {
              throw createPrologueError(
                "SOURCE_SEARCH_FAILED",
                `That web search response exceeded the ${String(maxResponseBytes)}-byte ceiling.`,
              );
            }
            throw error;
          }
          signal.throwIfAborted();
          const outcome = adapter.readOutcome(raw);

          /*
           * 记一笔。**token 那几项留空，不补零**——按次计费的调用报 0 token
           * 会让预算那本账把一次真花了钱的调用算成免费。
           */
          deps.usage.record({
            ...unknownUsage(),
            ...(outcome.spend.amount === undefined && outcome.spend.currency === undefined
              ? {}
              : {
                  cost: {
                    source: "reported" as const,
                    amount: outcome.spend.amount,
                    currency: outcome.spend.currency,
                  },
                }),
          });

          return Object.freeze({ hits: outcome.hits, answer: outcome.answer });
        } finally {
          disarm();
        }
      });
    },
  };
}
