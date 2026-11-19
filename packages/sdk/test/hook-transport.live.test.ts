import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError } from "../src/index.js";
import { commandHook, httpHook } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "hookt-"));
  store = mkdtempSync(join(tmpdir(), "hookt-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("命令型钩子：真的起一个进程", () => {
  it("**跑通一次,回执是它自己说的那句**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const hook = commandHook(host, {
        rootRef: grant.ref,
        executable: "node",
        argv: ["-e", `console.log(JSON.stringify({ kind: "deny", why: "本机说不行" }))`],
      });
      expect(await hook({ event: "tool-before", toolName: "write" })).toEqual({
        kind: "deny",
        why: "本机说不行",
      });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**非零退出 → 稳定错误**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const hook = commandHook(host, {
        rootRef: grant.ref,
        executable: "node",
        argv: ["-e", `console.error("went wrong"); process.exit(3)`],
      });
      const error = await failure(() => Promise.resolve(hook({ event: "tool-before" })));
      expect(error.code).toBe("HOOK_TRANSPORT_FAILED");
      expect(error.message).toContain("exited 3");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**它同样过命令那道门**：带路径的可执行名过不去", async () => {
    /*
     * 钩子不是绕过策略的后门。Host 那道门要求「裸的可执行名，不是一
     * 条路径」——挂在钩子上的命令一样要过它，不然 App 挂一条钩子就
     * 等于开了一条不过门的执行路径。
     */
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const hook = commandHook(host, { rootRef: grant.ref, executable: "./mine.sh" });
      expect((await failure(() => Promise.resolve(hook({ event: "tool-before" })))).code).toBe(
        "COMMAND_DENIED",
      );
      // 硬拒绝那份名单也拦得住。
      const rm = commandHook(host, { rootRef: grant.ref, executable: "rm" });
      expect((await failure(() => Promise.resolve(rm({ event: "tool-before" })))).code).toBe(
        "COMMAND_DENIED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**一个环境变量都拿不到**", async () => {
    /*
     * 名单里放什么都等于把那个变量交给一段 App 挂上来的命令。这里让
     * 钩子把它看见的环境打出来，再看我们的密钥在不在里面。
     */
    process.env.PROLOGUE_HOOK_SECRET = "sk-must-not-leak";
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const hook = commandHook(host, {
        rootRef: grant.ref,
        executable: "node",
        argv: [
          "-e",
          `require("node:fs").writeFileSync("seen.txt", JSON.stringify(process.env));` +
            `console.log(JSON.stringify({ kind: "allow" }))`,
        ],
      });
      expect(await hook({ event: "tool-before" })).toEqual({ kind: "allow" });
      const { readFileSync } = await import("node:fs");
      expect(readFileSync(join(project, "seen.txt"), "utf8")).not.toContain("sk-must-not-leak");
    } finally {
      delete process.env.PROLOGUE_HOOK_SECRET;
      await runtime.shutdown();
    }
  }, 40_000);
});

describe("HTTP 型钩子：真的过闸", () => {
  async function ready() {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      // **钩子这条通道要显式开。** 放行了网页不等于放行了它。
      network: { hook: true },
      posture: { sandbox: "workspace-write" },
    });
    return { host, runtime };
  }

  it("**打私网地址被闸挡住**", async () => {
    const { host, runtime } = await ready();
    try {
      const hook = httpHook(host, {
        destinations: [{ name: "inside", endpoint: "https://169.254.169.254/latest/meta-data" }],
        to: "inside",
      });
      const error = await failure(() => Promise.resolve(hook({ event: "session-end" })));
      expect(error.code).toBe("NETWORK_TARGET_DENIED");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**打明文 HTTP 也被挡住**", async () => {
    const { host, runtime } = await ready();
    try {
      const hook = httpHook(host, {
        destinations: [{ name: "plain", endpoint: "http://ops.example.com/hook" }],
        to: "plain",
      });
      expect((await failure(() => Promise.resolve(hook({ event: "session-end" })))).code).toBe(
        "NETWORK_TARGET_DENIED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**这条通道没开就出不去**", async () => {
    // 默认全关：不显式打开 `hook`，一记也发不出去。
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { web: true },
      posture: { sandbox: "workspace-write" },
    });
    try {
      const hook = httpHook(host, {
        destinations: [{ name: "ops", endpoint: "https://ops.example.com/hook" }],
        to: "ops",
      });
      const error = await failure(() => Promise.resolve(hook({ event: "session-end" })));
      // 报的是「这条通道没开」，不是「地址不行」。
      expect(error.code).toMatch(/NETWORK/);
      expect(error.message).toMatch(/hook/i);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**任意网址进不来**：钩子点的是名字", async () => {
    expect(() =>
      httpHook(
        {
          prepareModelNetwork: async () => ({ id: "x" }),
          executeModelNetwork: async () => undefined,
        },
        { destinations: [], to: "https://evil.example.com/x" },
      ),
    ).toThrow(/never to an arbitrary URL/);
    void mintRef;
  });
});
