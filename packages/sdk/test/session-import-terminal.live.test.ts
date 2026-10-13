import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { buildExport } from "../src/session/core/export.js";
import type { ModelEvent } from "../src/model/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "session-import-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

const PROMPT: ModelEvent = { type: "prompt", role: "user", text: "hi", atMs: 1 };
const DONE: ModelEvent = { type: "cancelled" };

// 真实 Host 证据：真实磁盘落盘，没有模型参与——只验导入这道门。
describe("非终态事件账不可按完成导入", () => {
  it("最后一条非终态的包：明确失败、零落盘", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const dirty = buildExport({
      sessionId: "someone",
      runs: [{ runId: "r1", events: [PROMPT] }],
    });
    const error = await failure(() => runtime.sessions.import(dirty));
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
    await runtime.shutdown();
  });

  it("空账的包：同样失败，不编一个完成出来", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const empty = buildExport({ sessionId: "someone", runs: [{ runId: "r1", events: [] }] });
    const error = await failure(() => runtime.sessions.import(empty));
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
    await runtime.shutdown();
  });

  it("直接 adopt 非终态账：第二道门同样拦下，不编完成", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const session = await runtime.sessions.create();
    const error = await failure(() => session.adoptRun(mintRef("run", "r9"), [PROMPT]));
    expect(error.code).toBe("RUN_NOT_REPLAYABLE");
    await runtime.shutdown();
  });

  it("整轮回路：收养终态账→导出→换实例导入→回放一致", async () => {
    const first = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const before = await first.sessions.create();
    await before.adoptRun(mintRef("run", "r1"), [PROMPT, DONE]);
    const pack = await before.exportPackage();
    await first.shutdown();

    // 换实例 = 新进程等价物，不共享内存；包是唯一的交接物。
    const second = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const after = await second.sessions.import(pack);
    expect((await after.replay(mintRef("run", "r1"))).at(-1)?.type).toBe("cancelled");
    await second.shutdown();
  });

  it("终态结尾的包：照常导入、可回放", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      require: ["storage"],
    });
    const clean = buildExport({
      sessionId: "someone",
      runs: [{ runId: "r1", events: [PROMPT, DONE] }],
    });
    const session = await runtime.sessions.import(clean);
    expect((await session.replay(mintRef("run", "r1"))).at(-1)?.type).toBe("cancelled");
    await runtime.shutdown();
  });
});
