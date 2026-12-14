import { armBoundedTimeout, createPrologueError } from "../../kernel/core/index.js";
import { checkScan, type PatternExecutor, type PatternJob, type PatternMatch } from "../../kernel/core/index.js";

type Reply = readonly PatternMatch[];
interface Thread {
  postMessage(job: PatternJob): void;
  terminate(): void | Promise<number>;
}
declare const Worker: new (url: URL, options: { type: "module" }) => Thread & {
  onmessage: (event: { data: Reply }) => void;
  onerror: (event: { preventDefault(): void }) => void;
  onmessageerror: () => void;
};

function start(receive: (matches: Reply) => void, failed: () => void): Thread {
  const NodeWorker = typeof process !== "undefined" && process.getBuiltinModule?.("node:worker_threads")?.Worker;
  if (NodeWorker) {
    const here = new URL(import.meta.url);
    const extension = here.pathname.slice(here.pathname.lastIndexOf("."));
    const worker = new NodeWorker(new URL("./pattern-worker" + extension, here), { execArgv: [] });
    worker.on("message", receive).on("error", failed).on("messageerror", failed).on("exit", failed);
    return worker;
  }
  const worker = new Worker(new URL("./pattern-worker.js", import.meta.url), { type: "module" });
  worker.onmessage = event => receive(event.data);
  worker.onerror = event => { event.preventDefault(); failed(); };
  worker.onmessageerror = failed;
  return worker;
}

/** A search scans files serially on one worker. Only active scans hold threads. */
export function createPatternExecutor(timeoutMs: number): PatternExecutor {
  const shutdown = new AbortController();
  const active = new Set<() => Promise<void>>();
  return {
    signal: shutdown.signal,
    async close() {
      shutdown.abort();
      await Promise.all(Array.from(active, stop => stop()));
    },
    open(sources, signal, flags = "") {
      checkScan(signal);
      let worker: Thread | undefined;
      let stopped: Promise<void> | undefined;
      let deliver: ((result?: Reply) => void) | undefined;
      const close = (): Promise<void> => {
        stopped ??= Promise.resolve(worker?.terminate()).then(() => { active.delete(close); });
        return stopped;
      };
      const failed = () => { deliver?.(); void close(); };
      return {
        close,
        match(text, limit, excerpt, tail = false) {
          checkScan(signal);
          return new Promise<Reply>((resolve, reject) => {
            const finish = (matches?: Reply, timedOut = false) => {
              disarm();
              signal.removeEventListener("abort", abort);
              deliver = undefined;
              if (signal.aborted) reject(createPrologueError("CANCELLED", "Workspace scanning was cancelled."));
              else if (timedOut) reject(createPrologueError("TOOL_TIMEOUT", "Pattern matching timed out."));
              else if (!matches) reject(createPrologueError("TOOL_UNAVAILABLE", "The pattern worker is unavailable."));
              else resolve(matches);
            };
            const abort = () => { finish(); void close(); };
            const disarm = armBoundedTimeout(timeoutMs, () => { finish(undefined, true); void close(); });
            signal.addEventListener("abort", abort, { once: true });
            deliver = finish;
            if (stopped) return failed();
            try {
              const first = !worker;
              if (!worker) {
                worker = start(result => deliver?.(result), failed);
                active.add(close);
              }
              worker.postMessage({ ...(first ? { sources, flags } : {}), text, limit, excerpt, tail });
            } catch { failed(); }
          });
        },
      };
    },
  };
}
