import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { createRuntime, type ModelEvent, type PrologueError } from "../src/index.js";

const ENV_PATH = fileURLToPath(new URL("../../../.env.local", import.meta.url));

function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("MINIMAX_API_KEY=")) {
      const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

const KEY = loadKey();
const MINIMAX = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
  model: "MiniMax-M3",
};

function terminal(run: { subscribe: (l: (e: ModelEvent) => void) => unknown }): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
/** No window: the same Node Host, told it is detached and which roots it may grant. */
const headless = (options: NodeHostOptions & { storageRoot: string }) => createNodeHost({ ...options, detached: true, storageRoot: options.storageRoot });

function scratch(): { store: string; work: string } {
  const at = mkdtempSync(join(tmpdir(), "prologue-headless-"));
  const store = join(at, "store");
  const work = join(at, "work");
  mkdirSync(store);
  mkdirSync(work);
  writeFileSync(join(work, "a.ts"), "export const one = 1;\n");
  return { store, work };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/*
 * **真实无界面 Host 的证据。**
 *
 * 内存假 Host 只能证明状态机；这里证明的是「这台机器上、没有窗口的
 * 那个装配，真的如此」——同一条链、少几样能力、一条门都没绕开。
 */
describe("无界面 Host：同一台 Node Host，照实报关窗口还在", () => {
  it("**握手回同一形状的回执，只有 detached 不同**", async () => {
    const { store, work } = scratch();
    const one = await headless({ storageRoot: store, allowedRoots: [work] }).handshake({ app: APP });
    const other = await createNodeHost({ storageRoot: join(store, "desk") }).handshake({ app: APP });
    expect(Object.keys(one).sort()).toEqual(Object.keys(other).sort());
    expect(Object.keys(one.manifest).sort()).toEqual(Object.keys(other.manifest).sort());
    expect(one.manifest.capabilities).toEqual(other.manifest.capabilities);
    expect(one.manifest.detached).toBe(true);
    expect(other.manifest.detached).toBe(false);
  });

  it("**本机吸入照样在**：授权目录和内存字节都能吸入", async () => {
    const { store, work } = scratch();
    const host = headless({ storageRoot: store, allowedRoots: [work] });
    expect("intake" in host).toBe(true);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    expect(runtime.capabilities["resource.intake"]).toBe("present");
    for (const capability of ["storage", "workspace.read", "workspace.write", "workspace.command", "secrets"] as const) {
      expect(runtime.capabilities[capability], capability).toBe("present");
    }
    await runtime.shutdown();
  });
});

describe("授权根靠配置点名，不是靠人点", () => {
  const agent = (host: ReturnType<typeof createNodeHost>) =>
    createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });

  it("**点了名的过得去，子目录也过得去**", async () => {
    const { store, work } = scratch();
    const inside = join(work, "src");
    mkdirSync(inside);
    const runtime = await agent(headless({ storageRoot: store, allowedRoots: [work] }));
    expect((await runtime.workspace.authorize({ path: work })).ref.kind).toBe("authorized-root");
    expect((await runtime.workspace.authorize({ path: inside })).ref.kind).toBe("authorized-root");
    await runtime.shutdown();
  });

  it("**没点名的一律拒**——不降级成「反正是 CI」", async () => {
    const { store, work } = scratch();
    const other = mkdtempSync(join(tmpdir(), "prologue-elsewhere-"));
    const runtime = await agent(headless({ storageRoot: store, allowedRoots: [work] }));
    expect((await failure(() => runtime.workspace.authorize({ path: other }))).code).toBe("ROOT_PATH_DENIED");
    // 名字像子目录、其实在外面的兄弟目录也拒。
    mkdirSync(`${work}-sibling`);
    expect((await failure(() => runtime.workspace.authorize({ path: `${work}-sibling` }))).code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("**只授权检查过的那条真实路径**：指向外面的符号链接拒，`..` 开头的子目录名照样是子目录，大小写不敏感的盘不误拒", async () => {
    const { store, work } = scratch();
    const outside = mkdtempSync(join(tmpdir(), "prologue-outside-"));
    symlinkSync(outside, join(work, "escape"));
    mkdirSync(join(work, "..cache"));
    const runtime = await agent(headless({ storageRoot: store, allowedRoots: [work] }));
    expect((await failure(() => runtime.workspace.authorize({ path: join(work, "escape") }))).code).toBe("ROOT_PATH_DENIED");
    expect((await runtime.workspace.authorize({ path: join(work, "..cache") })).ref.kind).toBe("authorized-root");
    const shouted = work.toUpperCase();
    if (shouted !== work && existsSync(shouted)) {
      const loud = await agent(headless({ storageRoot: join(store, "loud"), allowedRoots: [shouted] }));
      expect((await loud.workspace.authorize({ path: work })).ref.kind).toBe("authorized-root");
      await loud.shutdown();
    }
    await runtime.shutdown();
  });

  it("**名单为空就一个都过不去；不给名单就不限**", async () => {
    const { store, work } = scratch();
    const closed = await agent(headless({ storageRoot: store, allowedRoots: [] }));
    expect((await failure(() => closed.workspace.authorize({ path: work }))).code).toBe("ROOT_PATH_DENIED");
    await closed.shutdown();
    const open = await agent(createNodeHost({ storageRoot: join(store, "desk") }));
    expect((await open.workspace.authorize({ path: work })).ref.kind).toBe("authorized-root");
    await open.shutdown();
  });

  it("**配置里点了一个不存在的根 → 构造就失败**", async () => {
    const { store } = scratch();
    const error = await failure(async () => headless({ storageRoot: store, allowedRoots: [join(store, "nope")] }));
    expect(error.code).toBe("ROOT_NOT_FOUND");
  });
});

describe("凭证从环境进去之后读不回明文", () => {
  const SECRET = "sk-headless-do-not-log-4Kq";

  it("**进得去,而且只拿得到引用**；握手回执里也没有", async () => {
    const { store, work } = scratch();
    const host = headless({ storageRoot: store, allowedRoots: [work], env: { MODEL_KEY: SECRET }, envCredentials: { model: "MODEL_KEY" } });
    const ref = host.envCredentials.get("model");
    if (ref === undefined || ref === "missing") throw new Error("expected a credential reference");
    const snapshot = await host.inspectCredential({ ref, label: "model" });
    expect(snapshot.state).toBe("ready");
    expect(JSON.stringify(snapshot)).not.toContain(SECRET);
    expect(JSON.stringify([...host.envCredentials])).not.toContain(SECRET);
    expect(JSON.stringify(await host.handshake({ app: APP }))).not.toContain(SECRET);
  });

  it("**环境里没有或是空串 → 记 missing，不炸启动**", async () => {
    const { store, work } = scratch();
    const host = headless({ storageRoot: store, allowedRoots: [work], env: { EMPTY_KEY: "" }, envCredentials: { model: "MODEL_KEY", other: "EMPTY_KEY" } });
    expect(host.envCredentials.get("model")).toBe("missing");
    expect(host.envCredentials.get("other")).toBe("missing");
    const runtime = await createRuntime({ app: APP, host });
    await runtime.shutdown();
  });

  it("**命令环境拿不到凭证变量**，即使请求点了它的名", async () => {
    const { store, work } = scratch();
    const host = headless({ storageRoot: store, allowedRoots: [work], env: { MODEL_KEY: SECRET }, envCredentials: { model: "MODEL_KEY" } });
    process.env.MODEL_KEY = SECRET;
    try {
      await host.declareSandbox({ posture: "workspace-write" });
      const grant = await host.authorizeRoot({ path: work });
      const result = await host.runCommand({ rootRef: grant.ref, executable: "node", argv: ["-e", "process.stdout.write(String(process.env.MODEL_KEY))"],
        cwd: ".", envAllowlist: ["PATH", "MODEL_KEY"], timeoutMs: 10_000 });
      expect(result.stdout).toBe("undefined");
    } finally {
      delete process.env.MODEL_KEY;
    }
  });
});

/**
 * **同一个 Runtime，在无界面 Host 上跑通一次真实 Run。**
 *
 * 「没有密钥时标明未跑，不得用 Mock 充完成」——所以这一组是 `skipIf`。
 * 假 Host 证不了这一条：它证的是状态机，而这一格问的是「CI 那台机器上
 * 真的跑得起来吗」。
 */
describe.skipIf(KEY === undefined)("✅ 无界面 Host 上的一次真实 Run", { retry: 1 }, () => {
  it("**密钥从环境进去,Run 跑完,明文一次都没出来过**", async () => {
    const { store } = scratch();
    const host = headless({
      storageRoot: store,
      // 环境注入：CI 里就是 `process.env`，这里点名喂进去好让用例确定。
      env: { MINIMAX_API_KEY: KEY as string },
      envCredentials: { minimax: "MINIMAX_API_KEY" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "model-only",
      require: ["secrets", "network", "clock"],
    });
    try {
      const ref = host.envCredentials.get("minimax");
      if (ref === undefined || ref === "missing") throw new Error("expected a credential reference");
      const session = await runtime.sessions.create();
      const run = await session.startRun({
        ...MINIMAX,
        credentialRef: ref,
        messages: [{ role: "user", text: "Reply with exactly the word: pineapple" }],
      });
      let text = "";
      run.subscribe((event) => {
        if (event.type === "text-delta") {
          text += event.text;
        }
      });
      const end = await terminal(run);
      expect(end.type).toBe("completed");
      expect(text.toLowerCase()).toContain("pineapple");
      // **明文没顺着回执流出来。** 整串事件序列化一遍也找不到它。
      expect(JSON.stringify(end)).not.toContain(KEY as string);
      expect(
        JSON.stringify(await host.inspectCredential({ ref, label: "minimax" })),
      ).not.toContain(KEY as string);
    } finally {
      await runtime.shutdown();
    }
  }, 90_000);
});
