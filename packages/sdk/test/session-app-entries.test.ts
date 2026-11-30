import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueError, type Runtime, type Session } from "../src/index.js";
import { MAX_ENTRY_KEY_CHARS } from "../src/session/api/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SAY = {
  frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"],
};

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function finished(run: { subscribe: (fn: (event: ModelEvent) => void) => void }): Promise<void> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
}

async function ready(input?: {
  readonly turns?: number;
  readonly config?: { readonly session?: { readonly maxEntries?: number; readonly maxEntryBytes?: number } };
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      script: { turns: Array.from({ length: input?.turns ?? 1 }, () => SAY) },
      files: { "a.ts": "export const a = 1;\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(input?.config === undefined ? {} : { config: input.config }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const start = () => ({
    protocol: "openai-compatible" as const,
    endpoint: "https://example.com/v1",
    model: "m",
    credentialRef: cred.ref,
    messages: [{ role: "user" as const, text: "hi" }],
  });
  /** 跑一次到终态，回它的引用。 */
  const runOnce = async (session: Session) => {
    const run = await session.startRun(start());
    await finished(run);
    return run.ref;
  };
  return { runtime, probe, start, runOnce };
}

describe("App 自有条目：记、列、校验", () => {
  it("记一条、列得出来、序号只增、时刻来自 Host 的钟", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    const first = await session.appendEntry({ key: "ui.seen", data: { at: 1 } });
    const second = await session.appendEntry({ key: "ui.folded", data: true });
    expect(first.seq).toBe(1);
    expect(second.seq).toBe(2);
    expect(typeof first.atMs).toBe("number");
    const all = await session.entries();
    expect(all.map((one) => one.key)).toEqual(["ui.seen", "ui.folded"]);
    expect(await session.entries({ key: "ui.folded" })).toHaveLength(1);
    await runtime.shutdown();
  });

  it("指向 Run：必须是这条会话的；按 Run 筛得出来", async () => {
    const { runtime, runOnce } = await ready({ turns: 1 });
    const session = await runtime.sessions.create();
    const runRef = await runOnce(session);
    const held = await session.appendEntry({ key: "ui.seen", data: 42, about: { run: runRef } });
    expect(held.about?.run.id).toBe(runRef.id);
    expect(await session.entries({ run: runRef })).toHaveLength(1);
    const error = await failure(() =>
      session.appendEntry({
        key: "ui.seen",
        data: 1,
        about: { run: { kind: "run", id: "not-mine", revision: 1 } },
      }),
    );
    expect(error.code).toBe("SESSION_ENTRY_INVALID");
    expect(await session.entries()).toHaveLength(1);
    await runtime.shutdown();
  });

  it("键非法、体积超限：零写入；条数满了先进先出，序号不复用", async () => {
    const { runtime } = await ready({ config: { session: { maxEntries: 2, maxEntryBytes: 16 } } });
    const session = await runtime.sessions.create();
    for (const key of ["", "-lead", "with space", "a".repeat(MAX_ENTRY_KEY_CHARS + 1), "new\nline"]) {
      expect((await failure(() => session.appendEntry({ key, data: 1 }))).code).toBe("SESSION_ENTRY_INVALID");
    }
    const big = await failure(() => session.appendEntry({ key: "k", data: "x".repeat(17) }));
    expect(big.code).toBe("SESSION_ENTRY_INVALID");
    expect(big.message).toContain("16 bytes");
    await session.appendEntry({ key: "k", data: 1 });
    await session.appendEntry({ key: "k", data: 2 });
    const third = await session.appendEntry({ key: "k", data: 3 });
    expect(third.seq).toBe(3);
    expect((await session.entries()).map(one => [one.seq, one.data])).toEqual([[2, 2], [3, 3]]);
    await runtime.shutdown();
  });

  it("数据必须是纯 JSON：函数、字节串、非有限数都不是数据", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    for (const data of [
      { fn: () => 1 } as never,
      new Uint8Array([1, 2]) as never,
      Number.POSITIVE_INFINITY,
      new Date() as never,
    ]) {
      expect((await failure(() => session.appendEntry({ key: "k", data }))).code).toBe("SESSION_ENTRY_INVALID");
    }
    expect(await session.entries()).toHaveLength(0);
    await runtime.shutdown();
  });

  it("`undefined` 照 JSON.stringify 处理：属性上的忽略、数组里记成 null；临时与落盘读回一致", async () => {
    const { runtime } = await ready();
    for (const ephemeral of [true, false]) {
      const session = await runtime.sessions.create({ ephemeral });
      const entry = await session.appendEntry({ key: "k", data: { nested: [1, undefined, { deep: undefined, kept: true }] } as never });
      expect(entry.data).toEqual({ nested: [1, null, { kept: true }] });
      expect(Object.keys((entry.data as { nested: [unknown, unknown, object] }).nested[2])).toEqual(["kept"]);
      expect((await session.entries())[0]!.data).toEqual(entry.data);
    }
    await runtime.shutdown();
  });
});

describe("App 自有条目：模型永远看不见", () => {
  it("记了条目之后跑一次 Agent：实际请求体和对话投影里都没有它", async () => {
    const { runtime, probe, start } = await ready({ turns: 1 });
    const session = await runtime.sessions.create();
    const marker = "ENTRY-MARKER-7f3a";
    await session.appendEntry({ key: "ui.note", data: { text: marker } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: start(),
      agent: { idempotencyKey: "entries-invisible-1", mode: "plan" },
    });
    await finished(run);
    expect(probe.bodyText ?? "").not.toContain(marker);
    expect(JSON.stringify(await session.conversation())).not.toContain(marker);
    // 账上也没有它：账是执行事实，条目不是。
    expect(JSON.stringify(await session.replay(run.ref))).not.toContain(marker);
    await runtime.shutdown();
  });
});

describe("App 自有条目：分叉、导出、清除", () => {
  it("分叉：all 全带、anchored 只带指向已继承 Run 的、none 一条不带；序号按新线重编", async () => {
    const { runtime, runOnce } = await ready({ turns: 2 });
    const session = await runtime.sessions.create();
    const first = await runOnce(session);
    const second = await runOnce(session);
    await session.appendEntry({ key: "about.first", data: 1, about: { run: first } });
    await session.appendEntry({ key: "about.second", data: 2, about: { run: second } });
    await session.appendEntry({ key: "loose", data: 3 });

    const all = await session.fork({ inheritance: "all" });
    expect((await all.session.entries()).map((one) => [one.key, one.seq])).toEqual([
      ["about.first", 1],
      ["about.second", 2],
      ["loose", 3],
    ]);

    const anchored = await session.fork({ inheritance: "anchored", anchor: first });
    expect((await anchored.session.entries()).map((one) => one.key)).toEqual(["about.first"]);

    const none = await session.fork({ inheritance: "none" });
    expect(await none.session.entries()).toHaveLength(0);
    await runtime.shutdown();
  });

  it("导出：数据过脱敏、键不动；导入还原", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.appendEntry({
      key: "sk-looks-like-a-key-but-is-a-key-name",
      data: { note: "see /Users/me/secret.txt and token sk-abcdefghijklmnop" },
    });
    const pkg = await session.exportPackage();
    expect(pkg.entries).toHaveLength(1);
    const note = (pkg.entries?.[0]?.data as { note: string }).note;
    expect(note).not.toContain("/Users/me");
    expect(note).not.toContain("sk-abcdefghijklmnop");
    expect(note).toContain("[path]");
    expect(note).toContain("[redacted]");
    expect(pkg.entries?.[0]?.key).toBe("sk-looks-like-a-key-but-is-a-key-name");

    const imported = await runtime.sessions.import(JSON.parse(JSON.stringify(pkg)));
    const back = await imported.entries();
    expect(back).toHaveLength(1);
    expect(back[0]?.key).toBe("sk-looks-like-a-key-but-is-a-key-name");
    expect((back[0]?.data as { note: string }).note).toBe(note);
    await runtime.shutdown();
  });

  it("导出包重排键序、重新格式化、带旧 digest 也照常导入；条目坏了才拒", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.appendEntry({ key: "k", data: { b: 1, a: 2 } });
    const pkg = JSON.parse(JSON.stringify(await session.exportPackage())) as Record<string, unknown> & {
      entries: { data: unknown }[];
    };
    const reordered = { digest: "from-an-older-package", entries: pkg.entries.map(one => ({ ...one, data: { a: 2, b: 1 } })),
      runs: pkg.runs, sessionId: pkg.sessionId, formatVersion: pkg.formatVersion };
    const imported = await runtime.sessions.import(JSON.parse(JSON.stringify(reordered, null, 2)));
    expect((await imported.entries())[0]!.data).toEqual({ a: 2, b: 1 });
    expect((await failure(() => runtime.sessions.import({ ...pkg, entries: [{ ...pkg.entries[0]!, data: () => 1 }] }))).code).toBe("SESSION_EXPORT_INVALID");
    await runtime.shutdown();
  });

  it("清除之后条目读不到、也记不了", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.appendEntry({ key: "k", data: 1 });
    await session.purge(await session.previewPurge());
    expect((await failure(() => session.entries())).code).toBe("SESSION_NOT_ACTIVE");
    expect((await failure(() => session.appendEntry({ key: "k", data: 2 }))).code).toBe("SESSION_NOT_ACTIVE");
    await runtime.shutdown();
  });
});
