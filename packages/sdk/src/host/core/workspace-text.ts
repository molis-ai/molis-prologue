import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

export interface TextWindow {
  readonly from: "head" | "tail";
  readonly skip?: number;
  readonly take: number;
}

export interface WorkspaceTextRequest {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly path: string;
  /** Reject files larger than this explicit byte count. No implicit file-size policy. */
  readonly maxBytes?: number;
  /** A display selection. A Host without projection support can return the entire file. */
  readonly lines?: TextWindow;
  readonly previewBytes?: number;
}

export interface WorkspaceTextFile {
  readonly path: string;
  readonly digest: string;
  readonly text: string;
  /** Required when returning a selection. A digest always identifies the entire file. */
  readonly range?: {
    readonly firstLine: number;
    readonly lastLine: number;
    readonly partialFirstLine?: true;
    readonly totalLines: number;
    readonly truncated: boolean;
  };
}

type Selection = Pick<WorkspaceTextFile, "text" | "range">;

export function validateTextWindow(window: TextWindow): void {
  const skip = window.skip ?? 0;
  if ((window.from !== "head" && window.from !== "tail") || !Number.isSafeInteger(window.take) ||
      window.take < 1 || !Number.isSafeInteger(skip) || skip < 0 || skip === Number.MAX_SAFE_INTEGER) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A line window needs head or tail, a positive count and a nonnegative skip.");
  }
}

export function fileByteLimit(value: number | undefined): number | undefined {
  return value === undefined || !Number.isFinite(value)
    ? undefined : Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(value)));
}

/** Skip or retain lines while the Host hashes the entire file. The tail ring grows
 * only as lines actually arrive. A final LF terminates a line, never adds one. */
class LineSelection {
  private readonly lines: string[] = [];
  private readonly skip: number;
  private readonly keep: number;
  private partial = "";
  private count = 0;

  constructor(private readonly window: TextWindow) {
    validateTextWindow(window);
    this.skip = window.skip ?? 0;
    this.keep = this.skip + window.take;
  }

  push(part: string): void {
    let start = 0;
    for (let end = part.indexOf("\n"); end >= 0; end = part.indexOf("\n", start)) {
      if (this.retain()) this.partial += part.slice(start, end);
      this.endLine();
      start = end + 1;
    }
    if (start < part.length && this.retain()) this.partial += part.slice(start);
  }

  private retain(): boolean {
    return this.window.from === "tail" || (this.count >= this.skip && this.count < this.keep);
  }

  private endLine(): void {
    if (this.window.from === "tail") this.lines[this.count % this.keep] = this.partial;
    else if (this.retain()) this.lines.push(this.partial);
    this.partial = "";
    this.count++;
  }

  finish(unterminated: boolean): Selection {
    if (unterminated) this.endLine();
    const start = this.window.from === "head" ? this.skip : Math.max(0, this.count - this.keep);
    let taken = this.lines;
    if (this.window.from === "tail") {
      const first = start % this.keep;
      const length = Math.max(0, this.lines.length - this.skip);
      taken = this.lines.slice(first, first + length);
      if (taken.length < length) taken = taken.concat(this.lines.slice(0, length - taken.length));
    }
    return {
      text: taken.join("\n"),
      range: { totalLines: this.count, firstLine: start + 1, lastLine: start + taken.length, truncated: taken.length < this.count },
    };
  }
}

export function selectLines(text: string, window: TextWindow): Selection {
  const selection = new LineSelection(window);
  selection.push(text);
  return selection.finish(text.length > 0 && !text.endsWith("\n"));
}

/** A single strict UTF-8 pass including data outside the selected window. */
export class WorkspaceTextDecoder {
  private readonly decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  private readonly lines?: LineSelection;
  private readonly preview?: number;
  private readonly prefix?: InstanceType<typeof TextDecoder>;
  private text = "";
  private bytes = 0;
  private newlines = 0;
  private shown = 0;
  private unterminated = false;

  constructor(size: number, options: { readonly maxBytes?: number; readonly lines?: TextWindow; readonly previewBytes?: number }) {
    const limit = fileByteLimit(options.maxBytes);
    if (limit !== undefined && size > limit) {
      throw createPrologueError("WORKSPACE_TOO_LARGE",
        `That file is ${size} bytes, over the ${limit}-byte limit for one whole read. Try a line window or byte range.`);
    }
    if (options.lines) this.lines = new LineSelection(options.lines);
    else {
      const preview = fileByteLimit(options.previewBytes);
      if (preview !== undefined && preview < size) {
        this.preview = preview;
        this.prefix = new TextDecoder("utf-8", { ignoreBOM: true });
      }
    }
  }

  push(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    const content = this.decode(chunk);
    this.unterminated = chunk.at(-1) !== 10;
    if (this.lines) this.lines.push(content);
    else if (this.preview !== undefined && this.prefix) {
      const remaining = Math.max(0, this.preview - this.bytes);
      if (remaining) this.text += this.prefix.decode(chunk.subarray(0, remaining), { stream: true });
      for (let i = chunk.indexOf(10); i >= 0; i = chunk.indexOf(10, i + 1)) {
        this.newlines++;
        if (i < remaining) this.shown++;
      }
    } else this.text += content;
    this.bytes += chunk.byteLength;
  }

  finish(): Selection {
    this.decode();
    if (this.lines) return this.lines.finish(this.unterminated);
    if (this.preview === undefined || this.bytes <= this.preview) return { text: this.text };
    const last = this.text.lastIndexOf("\n");
    return {
      text: last === -1 ? this.text : this.text.slice(0, last),
      range: {
        firstLine: 1, lastLine: this.shown || Number(this.text.length > 0),
        ...(this.shown === 0 && { partialFirstLine: true as const }),
        totalLines: this.newlines + Number(this.unterminated), truncated: true,
      },
    };
  }

  private decode(chunk?: Uint8Array): string {
    if (!chunk?.includes(0)) {
      try { return this.decoder.decode(chunk, { stream: chunk !== undefined }); }
      catch { /* invalid UTF-8 */ }
    }
    throw createPrologueError("WORKSPACE_NOT_TEXT", "That file is not text. Read it as a resource instead.");
  }
}
