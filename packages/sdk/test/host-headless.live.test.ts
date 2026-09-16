import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createHeadlessHost, createNodeHost } from "../src/node.js";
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
describe("无界面 Host：同一份合同，另一张能力表", () => {
  it("**握手回同一形状的回执**", async () => {
    const { store, work } = scratch();
    const headless = await createHeadlessHost({ storageRoot: store, roots: [work] });
    const desktop = createNodeHost({ storageRoot: join(store, "desk") });

    const one = await headless.handshake({ app: APP });
    const other = await desktop.handshake({ app: APP });
    // 同一份合同：字段一个不多一个不少，协议号一样。
    expect(Object.keys(one).sort()).toEqual(Object.keys(other).sort());
    expect(Object.keys(one.manifest).sort()).toEqual(Object.keys(other.manifest).sort());
    expect(one.manifest.protocol).toEqual(other.manifest.protocol);
    expect(Object.keys(one.manifest.capabilities).sort()).toEqual(
      Object.keys(other.manifest.capabilities).sort(),
    );
  });

  it("**能力表照实：没有窗口就没有原生选择器**", async () => {
    const { store, work } = scratch();
    const runtime = await createRuntime({
      app: APP,
      host: await createHeadlessHost({ storageRoot: store, roots: [work] }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    expect(runtime.capabilities["resource.intake"]).toBe("absent");
    // 少的是能力，不是门：落盘、读写、跑命令这几条**照样在**。
    for (const capability of ["storage", "workspace.read", "workspace.write", "workspace.command"] as const) {
      expect(runtime.capabilities[capability], capability).toBe("present");
    }
    // 钥匙确实握得住、用得了——只是从环境进来，不是从钥匙串。
    expect(runtime.capabilities.secrets).toBe("present");
    await runtime.shutdown();
  });

  it("**桌面那台上它是 present**——差别是真的，不是写死的", async () => {
    const { store } = scratch();
    const desktop = createNodeHost({ storageRoot: store });
    expect((await desktop.handshake({ app: APP })).manifest.capabilities["resource.intake"]).toBe(
      "present",
    );
  });

  it("**要一个 absent 的能力就是明确失败**", async () => {
    const { store, work } = scratch();
    const host = await createHeadlessHost({ storageRoot: store, roots: [work] });
    const error = await failure(() =>
      createRuntime({ app: APP, host, require: ["resource.intake"] }),
    );
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
  });

  it("**本机吸入不是降级,是压根没有那条路**", async () => {
    const { store, work } = scratch();
    const host = await createHeadlessHost({ storageRoot: store, roots: [work] });
    // 合同要的是「这个键不存在」，不是「有这个键但值是 undefined」。
    expect("intake" in host).toBe(false);

    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: work });
    // 走 Runtime 自己那条入口，不是手搓一个 `intake: undefined`。
    let error: PrologueError | undefined;
    try {
      runtime.beginIntake(grant.ref);
    } catch (caught) {
      error = caught as PrologueError;
    }
    expect(error?.code).toBe("HOST_CAPABILITY_MISSING");
    await runtime.shutdown();
  });

  it("**发网带附件在准备那一步就失败**,不是跑到发网才说", async () => {
    const { store, work } = scratch();
    const headless = await createHeadlessHost({ storageRoot: store, roots: [work] });
    await headless.handshake({ app: APP });
    await headless.allowNetwork({ model: true, web: false, mcp: false, hook: false });
    const error = await failure(() =>
      headless.prepareModelNetwork({
        channel: "model",
        endpoint: "https://example.com/v1",
        body: new TextEncoder().encode("{}"),
        timeoutMs: 1_000,
        authScheme: "bearer",
        attachments: [
          // Real substitution shape; headless has no intake, so prepare must fail.
          { placeholder: "@one", stageId: "made-up" },
        ],
      }),
    );
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
  });
});

describe("授权根靠配置点名，不是靠人点", () => {
  it("**点了名的过得去**", async () => {
    const { store, work } = scratch();
    const runtime = await createRuntime({
      app: APP,
      host: await createHeadlessHost({ storageRoot: store, roots: [work] }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: work });
    expect(grant.ref.kind).toBe("authorized-root");
    await runtime.shutdown();
  });

  it("**没点名的一律拒**——不降级成「反正是 CI」", async () => {
    const { store, work } = scratch();
    const other = mkdtempSync(join(tmpdir(), "prologue-elsewhere-"));
    const runtime = await createRuntime({
      app: APP,
      host: await createHeadlessHost({ storageRoot: store, roots: [work] }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const error = await failure(() => runtime.workspace.authorize({ path: other }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("**一个都没点名就一个都过不去**", async () => {
    const { store, work } = scratch();
    const runtime = await createRuntime({
      app: APP,
      host: await createHeadlessHost({ storageRoot: store }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const error = await failure(() => runtime.workspace.authorize({ path: work }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("**点名的根底下的子目录不需要再授权一次**——也授不了", async () => {
    const { store, work } = scratch();
    const inside = join(work, "src");
    mkdirSync(inside);
    const runtime = await createRuntime({
      app: APP,
      host: await createHeadlessHost({ storageRoot: store, roots: [work] }),
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const error = await failure(() => runtime.workspace.authorize({ path: inside }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    // 但通过那个根**够得着**它。
    const grant = await runtime.workspace.authorize({ path: work });
    const listed = await runtime.workspace
      .reader(grant.ref, runtime.workspace.ignoreFor(grant.ref))
      .list({ path: "." });
    expect(listed.entries.map((one) => one.path)).toContain("src");
    await runtime.shutdown();
  });

  it("**配置里点了一个不存在的根 → 构造就失败**", async () => {
    const { store } = scratch();
    const error = await failure(() =>
      createHeadlessHost({ storageRoot: store, roots: [join(store, "nope")] }),
    );
    expect(error.code).toBe("ROOT_NOT_FOUND");
  });
});

describe("凭证从环境进去之后读不回明文", () => {
  const SECRET = "sk-headless-do-not-log-4Kq";

  it("**进得去,而且只拿得到引用**", async () => {
    const { store, work } = scratch();
    const headless = await createHeadlessHost({
      storageRoot: store,
      roots: [work],
      env: { MODEL_KEY: SECRET },
      credentials: { model: "MODEL_KEY" },
    });
    const ref = headless.credentialRefs.get("model");
    expect(ref?.kind).toBe("credential");
    const snapshot = await headless.inspectCredential({ ref: ref!, label: "model" });
    expect(snapshot.state).toBe("ready");
    // **回执里没有明文。** 整份序列化一遍也找不出来。
    expect(JSON.stringify(snapshot)).not.toContain(SECRET);
    expect(JSON.stringify([...headless.credentialRefs])).not.toContain(SECRET);
  });

  it("**握手回执里也没有**", async () => {
    const { store, work } = scratch();
    const headless = await createHeadlessHost({
      storageRoot: store,
      roots: [work],
      env: { MODEL_KEY: SECRET },
      credentials: { model: "MODEL_KEY" },
    });
    expect(JSON.stringify(await headless.handshake({ app: APP }))).not.toContain(SECRET);
  });

  it("**点了名而环境里没有 → 构造就失败**", async () => {
    const { store, work } = scratch();
    const error = await failure(() =>
      createHeadlessHost({
        storageRoot: store,
        roots: [work],
        env: {},
        credentials: { model: "MODEL_KEY" },
      }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    // **说得出是哪个变量。** 只说「密钥是空的」的话，人得自己去猜配错了哪一条。
    expect(error.safeMessage).toContain("MODEL_KEY");
    expect(error.safeMessage).toContain("model");
  });

  it("**空字符串也算没有**", async () => {
    const { store, work } = scratch();
    const error = await failure(() =>
      createHeadlessHost({
        storageRoot: store,
        roots: [work],
        env: { MODEL_KEY: "" },
        credentials: { model: "MODEL_KEY" },
      }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(error.safeMessage).toContain("MODEL_KEY");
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
    const host = await createHeadlessHost({
      storageRoot: store,
      // 环境注入：CI 里就是 `process.env`，这里点名喂进去好让用例确定。
      env: { MINIMAX_API_KEY: KEY as string },
      credentials: { minimax: "MINIMAX_API_KEY" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "model-only",
      require: ["secrets", "network", "clock"],
    });
    try {
      const ref = host.credentialRefs.get("minimax");
      expect(ref).toBeDefined();
      const session = await runtime.sessions.create();
      const run = await session.startRun({
        ...MINIMAX,
        credentialRef: ref!,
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
        JSON.stringify(await host.inspectCredential({ ref: ref!, label: "minimax" })),
      ).not.toContain(KEY as string);
    } finally {
      await runtime.shutdown();
    }
  }, 90_000);
});
