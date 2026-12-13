import { armBoundedTimeout } from "../../kernel/core/index.js";
import type { CommandProgress } from "../core/index.js";
import { PREVIEW_CHARS, PREVIEW_INTERVAL_MS, PREVIEW_LINES, previewLineFilter, progressSink } from "../core/index.js";

/** Bound partial lines independently so a split character or secret never crosses output streams. */
export function commandSampler(report: (frame: CommandProgress) => void) {
  const publish = progressSink(report);
  const visible = { stdout: previewLineFilter(), stderr: previewLineFilter() };
  const oversized = { stdout: false, stderr: false };
  const unfinished = { stdout: "", stderr: "" };
  const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const tail: string[] = [];
  let total = 0, ended = false;
  let timer: (() => void) | undefined;
  function sample(): void {
    timer = undefined;
    publish({ bytes: total, tail });
  }
  function add(stream: keyof typeof unfinished, chunk: Uint8Array): void {
    if (ended) return;
    total += chunk.byteLength;
    const text = decoders[stream].decode(chunk, { stream: true });
    let start = 0;
    for (;;) {
      const end = text.indexOf("\n", start);
      const fragment = unfinished[stream] + text.slice(start, end < 0 ? undefined : end);
      if (end < 0) {
        if (fragment.length > PREVIEW_CHARS + 1) {
          // Discard the line, but keep detecting markers across read boundaries.
          oversized[stream] = true;
          visible[stream](fragment);
          unfinished[stream] = fragment.slice(1 - "-----BEGIN ".length);
        } else unfinished[stream] = fragment;
        break;
      }
      const line = fragment.replace(/\r$/, "");
      if (visible[stream](line) && !oversized[stream] && line && line.length <= PREVIEW_CHARS) {
        tail.push(line);
        if (tail.length > PREVIEW_LINES) tail.shift();
      }
      unfinished[stream] = "";
      oversized[stream] = false;
      start = end + 1;
    }
    timer ??= armBoundedTimeout(PREVIEW_INTERVAL_MS, sample);
  }
  return {
    started: sample,
    add,
    finish(allowTail: boolean) {
      ended = true;
      timer?.();
      if (allowTail) sample();
    },
  };
}
