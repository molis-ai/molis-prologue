import type { PatternJob, PatternMatch } from "../../kernel/core/index.js";

// One operation owns the worker. No filesystem, dynamic code or arbitrary callbacks.
let patterns: RegExp[] = [];
function scan({ sources, flags, text, limit, excerpt, tail }: PatternJob): PatternMatch[] {
  if (sources) patterns = sources.map(source => new RegExp(source, flags));
  const matches: PatternMatch[] = [];
  for (let start = 0, line = 1; start <= text.length; line++) {
    const end = text.indexOf("\n", start);
    const value = text.slice(start, end < 0 ? undefined : end);
    for (const [pattern, re] of patterns.entries()) {
      re.lastIndex = 0;
      const match = re.exec(value);
      if (!match) continue;
      const preview = excerpt === 0 ? "" : value.length <= excerpt ? value
        : tail ? "…" + value.slice(value.length - excerpt + (/[\udc00-\udfff]/.test(value[value.length - excerpt]!) ? 1 : 0))
          : value.slice(0, excerpt - (/[\ud800-\udbff]/.test(value[excerpt - 1]!) ? 1 : 0)) + "…";
      matches.push({ line, pattern, offset: start + match.index, width: match[0].length, text: preview });
      if (matches.length >= limit) return matches;
      break;
    }
    if (end < 0) break;
    start = end + 1;
  }
  return matches;
}

declare const self: {
  onmessage: (event: { data: PatternJob }) => void;
  postMessage(matches: PatternMatch[]): void;
};
const port = typeof process !== "undefined" && process.getBuiltinModule?.("node:worker_threads")?.parentPort;
if (port) port.on("message", (job: PatternJob) => port.postMessage(scan(job)));
else self.onmessage = event => self.postMessage(scan(event.data));
