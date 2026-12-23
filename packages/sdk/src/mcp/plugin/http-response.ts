import { createPrologueError } from "../../kernel/core/index.js";
import { MAX_MCP_FRAME_CHARS, MCP_MESSAGE_TOO_LARGE } from "../core/index.js";

/**
 * HTTP 响应正文组装。只负责把字节收成完整 JSON 或 SSE data，
 * 不识别 JSON-RPC 答复——那一份规则在 protocol 里。
 */

function httpMediaType(contentType: string | undefined): string {
  if (contentType === undefined) {
    return "";
  }
  return (contentType.split(";")[0] ?? "").trim().toLowerCase();
}

export function isSseMediaType(contentType: string | undefined): boolean {
  return httpMediaType(contentType) === "text/event-stream";
}

export function isJsonMediaType(contentType: string | undefined): boolean {
  return httpMediaType(contentType) === "application/json";
}

function bound(length: number, maxChars: number): void {
  if (length > maxChars) {
    throw createPrologueError(
      "MCP_PROTOCOL_UNSUPPORTED",
      `That response exceeded ${maxChars} characters.`,
      { reason: MCP_MESSAGE_TOO_LARGE },
    );
  }
}

/** JSON 有界读到 EOF，拼成一个完整对象的文本。 */
export function createHttpJsonAssembler(maxChars = MAX_MCP_FRAME_CHARS): {
  push(chunk: string): void;
  finish(): string | undefined;
  readonly pending: number;
} {
  let buffer = "";
  return {
    get pending() {
      return buffer.length;
    },
    push(chunk): void {
      buffer += chunk;
      bound(buffer.length, maxChars);
    },
    finish(): string | undefined {
      const text = buffer.trim();
      buffer = "";
      return text.length === 0 ? undefined : text;
    },
  };
}

/**
 * SSE 按事件边界组装 data。支持 CRLF、多 data 行、分块、注释和空事件。
 * 返回的是组装后的 data 文本，还没做 JSON-RPC 识别。
 */
export function createSseAssembler(maxChars = MAX_MCP_FRAME_CHARS): {
  push(chunk: string): readonly string[];
  finish(): readonly string[];
  readonly pending: number;
} {
  let buffer = "";
  let dataLines: string[] = [];
  let dataChars = 0;
  let sawData = false;

  const dispatch = (into: string[]): void => {
    if (sawData) {
      const payload = dataLines.join("\n");
      bound(payload.length, maxChars);
      into.push(payload);
    }
    dataLines = [];
    dataChars = 0;
    sawData = false;
  };

  const takeLine = (line: string, into: string[]): void => {
    if (line.length === 0) {
      dispatch(into);
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const at = line.indexOf(":");
    const field = at < 0 ? line : line.slice(0, at);
    let value = at < 0 ? "" : line.slice(at + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }
    if (field !== "data") {
      return;
    }
    sawData = true;
    dataChars += value.length + (dataLines.length > 0 ? 1 : 0);
    dataLines.push(value);
    bound(dataChars, maxChars);
  };

  const drain = (complete: boolean): string[] => {
    bound(buffer.length, maxChars);
    const out: string[] = [];
    let offset = 0;
    while (offset < buffer.length) {
      const cr = buffer.indexOf("\r", offset);
      const lf = buffer.indexOf("\n", offset);
      let end = -1;
      let next = -1;
      if (cr >= 0 && (lf < 0 || cr < lf)) {
        if (cr + 1 < buffer.length && buffer[cr + 1] === "\n") {
          end = cr;
          next = cr + 2;
        } else if (cr + 1 < buffer.length || complete) {
          end = cr;
          next = cr + 1;
        } else {
          break;
        }
      } else if (lf >= 0) {
        end = lf;
        next = lf + 1;
      } else {
        break;
      }
      takeLine(buffer.slice(offset, end), out);
      offset = next;
    }
    buffer = buffer.slice(offset);
    if (complete) {
      buffer = "";
      dataLines = [];
      sawData = false;
    }
    return out;
  };

  return {
    get pending() {
      return buffer.length;
    },
    push(chunk) {
      buffer += chunk;
      return drain(false);
    },
    finish() {
      return drain(true);
    },
  };
}
