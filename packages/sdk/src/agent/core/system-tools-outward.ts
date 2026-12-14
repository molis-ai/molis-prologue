/**
 * 系统工具的一族：**往外够的**——读图、抓网页、搜索、生图、说话、转写，以及 MCP 的
 * 资料与工具。
 *
 * 从 `createSystemToolRunner` 的分派里拆出来，函数体原样搬过来，没有改行为。
 */

import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { MCP_TOOL_PREFIX } from "../../mcp/core/index.js";
import { mergeAbort, type ToolCall, type ToolContext } from "./system-tools-context.js";

async function withCallSignal<T>(call: ToolCall, work: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
  const scoped = mergeAbort(call.abort, call.signal);
  try { return await work(scoped.signal); }
  finally { scoped.dispose(); }
}

/** 这一族的执行体。 */
export function outwardTools(tool: ToolContext) {
  const { input, text, exactRef } = tool;

  return {
    async readImage({ args, abort, signal, assertOpen }: ToolCall) {
      if (input.readImage === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "read-image" tool has no executor wired on this Runtime.',
        );
      }
      const image = await input.readImage(text(args.path, "path"), () => {
        assertOpen?.();
        if (signal?.aborted || abort?.requested()) throw createPrologueError("CANCELLED", "The image read was cancelled.");
      });
      /*
       * 字里**只有引用和形状**，图本身挂在这一次工具结果的图片字段上（`imageRef`），由 Host 在派出时换成字节。
       *
       * 不回路径：那是本机布局，模型不该知道。不把 base64 写进字里：那会进事件账、撑满上下文。
       */
      const shape = `image ${image.ref} (${image.mediaType}, ${image.byteLength} bytes)`;
      if (image.attach === undefined) {
        // 没发图就**明说**，不让模型以为自己看过了。
        return `(image not attached: this Host cannot hold images for the model; only a reference is returned)\n${shape}`;
      }
      return { text: `${shape}; the image is attached to this result.`, imageRef: image.attach };
    },
    async fetchPage(call: ToolCall): Promise<string> {
      if (input.fetchPage === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "fetch-page" tool has no executor wired on this Runtime.',
        );
      }
      const url = text(call.args.url, "url");
      /*
       * 收 `http://` 和 `https://`，**明文放不放交 Host 出网策略**：地址闸（私网、回环、元数据地址、
       * 重定向换来源、明文只给显式放行的回环和点名的局域网主机）在出网那一侧，这里不重复一遍：判据只有一处。
       */
      if (!/^https?:\/\//i.test(url)) {
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          "fetch-page takes an http:// or https:// URL.",
        );
      }
      const page = await withCallSignal(call, signal => input.fetchPage!(url, call.registration.timeoutMs, signal));
      /*
       * 截过就**明说**。
       *
       * 不说的话模型会把半页当整页读——它看不出后面还有内容，于是
       * 按一个不完整的前提往下推。
       */
      return page.truncated
        ? `${page.text}\n[truncated: the page reader returned only part of this page]`
        : page.text;
    },
    async generateImage(call: ToolCall): Promise<string> {
      const { args } = call;
      if (input.generateImage === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "generate-image" tool has no image adapter wired on this Runtime.',
        );
      }
      const sized = (key: "size" | "aspectRatio"): string | undefined => {
        const raw = args[key];
        if (raw === undefined) {
          return undefined;
        }
        if (typeof raw !== "string") {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${key}" must be a string.`);
        }
        const shape = key === "size" ? /^\d+x\d+$/ : /^\d+:\d+$/;
        if (!shape.test(raw)) {
          /*
           * 形状不对**当场失败**，不原样递下去：对方多半会忽略它然后
           * 照默认出图，而调用方以为自己指定了尺寸。
           */
          throw createPrologueError(
            "TOOL_ARGUMENTS_INVALID",
            `"${key}" must look like ${key === "size" ? "1024x1024" : "16:9"}; got "${raw}".`,
          );
        }
        return raw;
      };
      const refs = (value: unknown, field: string): readonly ExactRef<"resource">[] =>
        (Array.isArray(value) ? value : []).map((one) => {
          if (typeof one !== "string") {
            throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${field}" holds resource ids.`);
          }
          return exactRef("resource", one);
        });
      const made = await withCallSignal(call, signal => input.generateImage!({
        ...(signal && { signal }),
        ...(typeof args.prompt === "string" ? { prompt: args.prompt } : {}),
        ...(typeof args.n === "number" ? { n: args.n } : {}),
        ...((): { size?: `${number}x${number}` } => {
          const value = sized("size");
          return value === undefined ? {} : { size: value as `${number}x${number}` };
        })(),
        ...((): { aspectRatio?: `${number}:${number}` } => {
          const value = sized("aspectRatio");
          return value === undefined ? {} : { aspectRatio: value as `${number}:${number}` };
        })(),
        ...(args.from === undefined ? {} : { from: refs(args.from, "from") }),
        ...(typeof args.mask === "string"
          ? { mask: exactRef("resource", args.mask) }
          : {}),
      }, call.callId));
      /*
       * **回引用，不回字节。** 一张图几百 KB，塞进这一轮的消息就等于
       * 把上下文烧掉——而模型对那串 base64 也做不了任何事。
       */
      return [
        `${String(made.images.length)} image(s) made.`,
        ...made.images.map((one, at) => `image ${String(at + 1)}: resource ${one.id}`),
        ...(made.revisedPrompt === undefined
          ? []
          : [`the provider rewrote the prompt as: ${made.revisedPrompt}`]),
      ].join("\n");
    },
    async listMcpResources({ args }: ToolCall): Promise<string> {
      if (input.mcpResources === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "list-mcp-resources" tool has no MCP registry wired on this Runtime.',
        );
      }
      const which = typeof args["connection"] === "string" ? args["connection"] : undefined;
      const listed = input.mcpResources(which);
      if (listed.length === 0) {
        // 当前工具范围可以比 Runtime 更窄；空名单不能宣称全局没有连接。
        return which === undefined
          ? "No MCP connections are available in this tool's current scope."
          : `MCP connection "${which}" is not available in this tool's current scope.`;
      }
      return listed
        .map((one) =>
          [
            `${one.connection}:`,
            ...(one.resources.length === 0
              ? ["  (no documents)"]
              : one.resources.map((uri) => `  document ${uri}`)),
            ...(one.prompts.length === 0
              ? []
              : one.prompts.map((name) => `  prompt template ${name}`)),
          ].join("\n"),
        )
        .join("\n");
    },
    async readMcpResource({ args }: ToolCall): Promise<string> {
      if (input.readMcpResource === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "read-mcp-resource" tool has no MCP registry wired on this Runtime.',
        );
      }
      const held = await input.readMcpResource({
        connection: text(args["connection"], "connection"),
        uri: text(args["uri"], "uri"),
        ...(args["resource"] === undefined ? {} : { resource: text(args["resource"], "resource") }),
        ...(args["offset"] === undefined ? {} : { offset: args["offset"] as number }),
        ...(args["max_bytes"] === undefined ? {} : { maxBytes: args["max_bytes"] as number }),
      });
      /*
       * 长的那种**回引用不回正文**，短的直接给。两个都给的话，「大正文
       * 不进事件账」这句就只是一句愿望。
       *
       * 掉了多少**说出来**：不说的话模型会把半份当整份读。
       */
      const tail = held.dropped > 0 ? `\n[${String(held.dropped)} characters were dropped]` : "";
      if (held.ref !== undefined && held.offset !== undefined) {
        return `resource ${held.ref}: bytes ${held.offset}..${held.nextOffset} of ${held.totalBytes}\n`
          + `${held.text ?? ""}\n` + (held.done ? "[End of resource]"
            : `[More content: call read-mcp-resource with the same connection, uri and resource; next_offset=${held.nextOffset}]`) + tail;
      }
      if (held.ref !== undefined) {
        return `resource ${held.ref} (${held.mimeType ?? "unknown type"})${tail}\nLong document stored. Call read-mcp-resource again with the same connection and uri, resource="${held.ref}", offset=0 to read bounded pages. This reference is only valid in this runner, and only while the server still lists that uri.`;
      }
      return `${held.text ?? ""}${tail}`;
    },
    async webSearch(call: ToolCall): Promise<string> {
      const { args } = call;
      if (input.webSearch === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "web-search" tool has no search adapter wired on this Runtime.',
        );
      }
      const domains = (value: unknown, field: string): readonly string[] | undefined => {
        if (value === undefined) {
          return undefined;
        }
        if (!Array.isArray(value) || value.some((one) => typeof one !== "string")) {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${field}" holds domain names.`);
        }
        return value as readonly string[];
      };
      const freshness = args["freshness"];
      if (
        freshness !== undefined &&
        !["day", "week", "month", "year"].includes(freshness as string)
      ) {
        /*
         * 闭集外的时间窗**当场失败**，不原样递下去：对方多半会忽略它
         * 然后照默认搜，而调用方以为自己限了时间窗——那是一次静默走样。
         */
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          '"freshness" is one of day, week, month or year.',
        );
      }
      const query = text(args["query"], "query");
      const includeDomains = domains(args["includeDomains"], "includeDomains");
      const excludeDomains = domains(args["excludeDomains"], "excludeDomains");
      const found = await withCallSignal(call, signal => input.webSearch!({
        query,
        ...(typeof args["limit"] === "number" ? { limit: args["limit"] } : {}),
        ...(includeDomains === undefined ? {} : { includeDomains }),
        ...(excludeDomains === undefined ? {} : { excludeDomains }),
        ...(freshness === undefined ? {} : { freshness: freshness as "day" | "week" | "month" | "year" }),
        ...(signal === undefined ? {} : { signal: signal }),
      }, call.callId));
      if (found.hits.length === 0 && found.answer === undefined) {
        /*
         * **一条也没有就说一条也没有。** 回一个空串的话，模型看到的
         * 和「工具坏了」是同一个样子，而它多半会换个词再搜一遍。
         */
        return `No results for "${query}".`;
      }
      return [
        /*
         * 对方那句直接回答**标出来是它写的**。
         *
         * 不标的话模型会把一句生成的话当成检索到的事实往下推——而它
         * 和下面那几条摘要在文本里长得一模一样。
         */
        ...(found.answer === undefined
          ? []
          : [`The search service wrote this answer itself: ${found.answer}`, ""]),
        ...found.hits.map((one, at) =>
          [
            `${String(at + 1)}. ${one.title}`,
            `   ${one.url}`,
            ...(one.publishedAt === undefined ? [] : [`   published ${one.publishedAt}`]),
            /*
             * 摘要**说清是对方写的**：它没经过这台机器上任何一道读取
             * 的门，也没有对应的字节在库里。当成正文用之前该先真的去
             * 抓那一页。
             */
            ...(one.snippet === undefined ? [] : [`   summary from the search service: ${one.snippet}`]),
          ].join("\n"),
        ),
      ].join("\n");
    },
    async speak(call: ToolCall): Promise<string> {
      const { args } = call;
      if (input.speak === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "speak" tool has no speech adapter wired on this Runtime.',
        );
      }
      const made = await withCallSignal(call, signal => input.speak!({
        ...(signal && { signal }),
        text: text(args["text"], "text"),
        ...(typeof args["voice"] === "string" ? { voice: args["voice"] } : {}),
        ...(typeof args["format"] === "string"
          ? { format: args["format"] as "mp3" | "wav" | "opus" | "aac" | "flac" | "pcm" }
          : {}),
        ...(typeof args["speed"] === "number" ? { speed: args["speed"] } : {}),
      }, call.callId));
      /*
       * **回引用，不回字节。** 一段音频几百 KB，塞进这一轮的消息就等于
       * 把上下文烧掉——而模型对那串 base64 也做不了任何事。
       */
      return `audio ${made.audio.id} (${made.mediaType ?? "unknown type"}, ${String(made.byteLength)} bytes)`;
    },
    async transcribe(call: ToolCall): Promise<string> {
      const { args } = call;
      if (input.transcribe === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "transcribe" tool has no transcription adapter wired on this Runtime.',
        );
      }
      const heard = await withCallSignal(call, signal => input.transcribe!({
        ...(signal && { signal }),
        audio: exactRef("resource", text(args["audio"], "audio")),
        ...(typeof args["language"] === "string" ? { language: args["language"] } : {}),
        ...(typeof args["hint"] === "string" ? { hint: args["hint"] } : {}),
      }, call.callId));
      /*
       * 文本直接回：它本来就是要读的东西，而观察那道上限会替它把长的
       * 截住并落成引用。分段和时间不回——模型要它们的场合极少，而它们
       * 能把一段五分钟的录音撑成几千行。
       */
      return heard.text;
    },
    async callMcpTool({ registration, args, abort }: ToolCall): Promise<string> {
      /*
       * MCP 带进来的那些。
       *
       * 名字长这样：`mcp:<连接>/<工具>`——前缀就是这儿的用处，不必
       * 再维护一张「哪个工具来自哪个连接」的表。**它们和闭集里的
       * 工具走同一道门**：到这一步，`invoke` 那一侧已经核过名字，
       * 也已经过完副作用链，这里只负责真的发出去。
       */
      if (registration.name.startsWith(MCP_TOOL_PREFIX)) {
        if (input.callMcpTool === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            `The "${registration.name}" tool needs an MCP connection this Runtime does not have.`,
          );
        }
        const rest = registration.name.slice(MCP_TOOL_PREFIX.length);
        const at = rest.indexOf("/");
        if (at < 0) {
          throw createPrologueError(
            "TOOL_ARGUMENTS_INVALID",
            `"${registration.name}" is not a well-formed MCP tool name.`,
          );
        }
        return input.callMcpTool({
          connection: rest.slice(0, at),
          tool: rest.slice(at + 1),
          args,
          ...(abort === undefined ? {} : { abort }),
        });
      }
      // 闭集里但这台 Runtime 没接的：明确不可用，不假装成功。
      throw createPrologueError(
        "TOOL_UNAVAILABLE",
        `The "${registration.name}" tool has no executor wired on this Runtime.`,
      );
    },
  };
}
