import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "entries-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const node = (): Promise<Runtime> =>
  createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });

describe("App 自有条目（真实 Node Host、真实磁盘）", () => {
  it("记一条 → 关 Runtime → 换一个 Runtime 重开：条目还在，序号和时刻不变", async () => {
    const first = await node();
    const session = await first.sessions.create();
    const held = await session.appendEntry({ key: "ui.seen", data: { turn: 1, at: "2026-09-30" } });
    await first.shutdown();

    const second = await node();
    const reopened = await second.sessions.open(session.ref);
    const back = await reopened!.entries();
    expect(back).toHaveLength(1);
    expect(back[0]).toEqual(held);
    // 重开之后接着记，序号接着数。
    const next = await reopened!.appendEntry({ key: "ui.seen", data: { turn: 2 } });
    expect(next.seq).toBe(2);
    await second.shutdown();
  });

  it("导出在一台 Runtime，导入在另一台：条目脱敏后还原得回来", async () => {
    const first = await node();
    const session = await first.sessions.create();
    await session.appendEntry({ key: "note", data: "kept at /Users/me/private/notes" });
    const pkg = JSON.parse(JSON.stringify(await session.exportPackage())) as unknown;
    await first.shutdown();

    const second = await node();
    const imported = await second.sessions.import(pkg);
    const back = await imported.entries();
    expect(back).toHaveLength(1);
    expect(back[0]?.data).toBe("kept at [path]");
    await second.shutdown();
  });

  it("清除之后重开：会话没了，条目也没了", async () => {
    const first = await node();
    const session = await first.sessions.create();
    await session.appendEntry({ key: "k", data: 1 });
    await session.purge(await session.previewPurge());
    await first.shutdown();

    const second = await node();
    const reopened = await second.sessions.open(session.ref);
    expect(reopened === undefined || (await reopened.entries().catch(() => [])).length === 0).toBe(true);
    await second.shutdown();
  });
});
