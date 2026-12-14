import { assembleHookBus, type HookBus, type HookBusOptions, type ObserverScope } from "../core/index.js";

/** One counter per async call chain. WebViews do not need a Node import or a process polyfill. */
function observerScope(): ObserverScope {
  let local: { getStore(): number | undefined; run<T>(depth: number, call: () => T): T; disable(): void } | undefined;
  let stack = 0;
  let opened = false;
  return {
    current: () => local?.getStore() ?? stack,
    captureStack: () => stack,
    run(depth, call) {
      if (!opened) {
        opened = true;
        const AsyncLocal = typeof process !== "undefined" && process.getBuiltinModule?.("node:async_hooks")?.AsyncLocalStorage;
        if (AsyncLocal) local = new AsyncLocal<number>();
      }
      if (local) return local.run(depth, call);
      const before = stack;
      stack = depth;
      try { return call(); } finally { stack = before; }
    },
    close() { local?.disable(); local = undefined; },
  };
}

export function createHookBus(options: HookBusOptions = {}): HookBus {
  return assembleHookBus(options, observerScope());
}
