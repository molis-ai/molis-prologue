import { armBoundedTimeout, redactPublicText } from "../../kernel/core/index.js";
import type { CommandProgress } from "./contract.js";

/** Presentation envelope, independent of command duration and of the receipt's output limit. */
export const PREVIEW_LINES = 3;
export const PREVIEW_CHARS = 256;
export const PREVIEW_INTERVAL_MS = 200;

/** Recognize multiline envelopes before sampling. Keep only the fact that a block is open. */
export function previewLineFilter(): (line: string) => boolean {
  let hidden = false;
  return line => {
    const begin = line.lastIndexOf("-----BEGIN ");
    const end = line.lastIndexOf("-----END ");
    const show = !hidden && begin < 0 && end < 0;
    if (begin >= 0 || end >= 0) hidden = begin > end;
    return show;
  };
}

/** Only complete, bounded lines are eligible. Raw output is never an error message. */
export function progressSink(report: (progress: CommandProgress) => void): (frame: unknown) => void {
  let previous = -1;
  const visible = previewLineFilter();
  return frame => {
    if (typeof frame !== "object" || frame === null || !("bytes" in frame) || typeof frame.bytes !== "number" ||
        !Number.isSafeInteger(frame.bytes) || frame.bytes <= previous || !("tail" in frame) || !Array.isArray(frame.tail)) return;
    previous = frame.bytes;
    const tail: string[] = [];
    for (const value of frame.tail.slice(-PREVIEW_LINES)) {
      if (typeof value !== "string" || !value || !visible(value) || value.length > PREVIEW_CHARS || /[\u0000-\u001f\u007f-\u009f\ufffd]/u.test(value)) continue;
      const line = redactPublicText(value);
      if (line.length <= PREVIEW_CHARS) tail.push(line);
    }
    try { report({ bytes: previous, tail }); } catch { /* Observers cannot stop the child or change its receipt. */ }
  };
}

/** A Host may report every write. The Runtime only forwards the latest sample per interval. */
export function commandProgressRelay(report: (sample: CommandProgress) => void, active: () => boolean) {
  let timer: (() => void) | undefined;
  let pending: CommandProgress | undefined;
  let closed = false;
  const deliver = (sample: CommandProgress): void => {
    if (closed || !active()) return;
    if (sample.bytes) timer = armBoundedTimeout(PREVIEW_INTERVAL_MS, () => {
      timer = undefined;
      const latest = pending;
      pending = undefined;
      if (latest) deliver(latest);
    });
    report(sample);
  };
  return {
    push: progressSink(sample => {
      if (closed || !active()) return;
      if (timer === undefined) deliver(sample);
      else pending = sample;
    }),
    finish() {
      if (closed) return;
      closed = true;
      timer?.();
      const last = pending;
      pending = undefined;
      if (last && active()) report(last);
    },
  };
}
