import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { PrologueHost, Runtime } from "../../src/index.js";
import { createNodeHost } from "../../src/node.js";

/**
 * Temporary directories and Runtimes for real Node Host tests. Call it inside a `describe`: that block's `afterEach`
 * shuts down every Runtime pushed onto `runtimes`, then removes every directory `temp` made.
 */
export function useNodeFixture(): { readonly temp: (prefix: string) => string; readonly runtimes: Runtime[] } {
  const dirs: string[] = [];
  const runtimes: Runtime[] = [];
  afterEach(async () => {
    while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });
  const temp = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  };
  return { temp, runtimes };
}

/** A real Node Host (disk, processes) whose model network replays `turns` of SSE frames in order instead of a Provider. */
export function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[], foregroundOutputBytes?: number) {
  const node = createNodeHost({ storageRoot, ...(foregroundOutputBytes !== undefined && { foregroundOutputBytes }) });
  let next = 0;
  let turn = 0;
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${(next += 1)}` };
    },
    async executeModelNetwork(exec) {
      for (const frame of turns[turn] ?? []) exec.onFrame(frame);
      turn += 1;
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return host;
}
