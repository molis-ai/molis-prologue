import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import type { ConditionCheckers, JsonValue } from "../src/orchestration/core/index.js";

/**
 * A real Node Host, a real file, a real restart (docs/slices/taskboard-collaboration.md, 外部条件 and 重启): the App's
 * checker reads a file it may read (read-only, bounded); the looks run in the Runtime's own queue lane on disk; after a
 * restart the looks move to a new generation and the wait gets one look now.
 */
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fileChecker(root: string, looked: string[]): ConditionCheckers {
  const inside = (path: unknown): string | undefined => {
    if (typeof path !== "string") return undefined;
    const full = resolve(root, path);
    return full.startsWith(root + sep) ? full : undefined;
  };
  return {
    describe: (id, version) => (id === "file" && version === "1" ? {
      readOnly: true,
      checkParams: (params: JsonValue) => {
        const one = params as { path?: unknown; contains?: unknown } | null;
        if (inside(one?.path) === undefined) return "path is a file inside the watched folder";
        return typeof one?.contains === "string" && one.contains.length > 0 ? undefined : "contains is the text to wait for";
      },
    } : undefined),
    check: async ({ check }) => {
      const { path, contains } = check.params as { path: string; contains: string };
      looked.push(path);
      let text: string;
      try {
        text = (await readFile(inside(path) as string, "utf8")).slice(0, 4_096);
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return { status: "pending", note: "not there yet" };
        throw error;
      }
      return text.includes(contains) ? { status: "satisfied", source: { ref: path } } : { status: "pending", note: "not ready yet" };
    },
  };
}

describe("真实 Node Host：文件检查器、本机队列的检查道、重启只补一次", () => {
  it("等文件里出现 READY：重启前几次 pending；重启后代次 +1、当下补看一次，满足后接续 eligible", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-external-"));
    dirs.push(home);
    const watched = join(home, "watched");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(watched);
    const looked: string[] = [];
    const open = () => createRuntime({
      app: { appId: "prologue.external.live", appVersion: "1.0.0" }, host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent", network: { model: true },
      config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 60 } } },
      conditionCheckers: fileChecker(watched, looked),
    });
    let runtime: Runtime = await open();
    const me = (await runtime.sessions.create()).ref;
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "p", title: "waits on a file", dependsOn: [], onFailure: "block-for-human", assignee: me }] });
    await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
    const { wait } = await runtime.waits.arm({ session: me, by: "app", reason: "the build writes READY", arrangement: {
      scope: { board: board.ref.id, node: "p", generation: 1 },
      on: [{ kind: "external", check: { checker: { id: "file", version: "1" }, params: { path: "status.txt", contains: "READY" }, source: { kind: "file", id: "status.txt" } } }],
      mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: true } }, Date.now());
    await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "waiting" });
    for (const deadline = Date.now() + 5_000; looked.length < 2;) {
      if (Date.now() > deadline) throw new Error("the checker never looked");
      await new Promise((done) => setTimeout(done, 10));
    }
    expect(runtime.waits.get(wait.ref.id)?.state).toBe("waiting");
    await runtime.shutdown();

    writeFileSync(join(watched, "status.txt"), "build: READY\n");
    const before = looked.length;
    runtime = await open();
    try {
      for (const deadline = Date.now() + 5_000; runtime.waits.get(wait.ref.id)?.state === "waiting";) {
        if (Date.now() > deadline) throw new Error("the wait never settled after the restart");
        await new Promise((done) => setTimeout(done, 10));
      }
      const back = runtime.waits.get(wait.ref.id)!;
      expect([back.state, back.checks?.generation, back.observations[0]?.status]).toEqual(["satisfied", 2, "satisfied"]);
      // One look after the restart, not the ones missed while it was down.
      expect(looked.length - before).toBe(1);
      const step = runtime.boards.get(board.ref).nodes.find((one) => one.id === "p");
      expect(step?.continuation?.state).toBe("eligible");
      expect(runtime.ledgerFailures).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});
