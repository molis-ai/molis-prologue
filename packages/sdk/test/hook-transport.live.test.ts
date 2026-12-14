import { createServer, type ServerResponse } from "node:http";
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

  it("**它同样过命令那道门**：根外的绝对路径和硬拒绝名单都过不去", async () => {
    /*
     * 钩子不是绕过策略的后门。Host 那道门只认裸名或根里的本地脚本——挂在钩子上的命令
     * 一样要过它，不然 App 挂一条钩子就等于开了一条不过门的执行路径。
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
      const hook = commandHook(host, { rootRef: grant.ref, executable: "/bin/sh" });
      expect((await failure(() => Promise.resolve(hook({ event: "tool-before" })))).code).toBe(
        "COMMAND_DENIED",
      );
      // 硬拒绝那份名单也拦得住。
      const sudo = commandHook(host, { rootRef: grant.ref, executable: "sudo" });
      expect((await failure(() => Promise.resolve(sudo({ event: "tool-before" })))).code).toBe(
        "COMMAND_DENIED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**退出 0 而且什么也没说 → 放行**", async () => {
    // 只做记录、格式化的脚本不必学会说 `{"kind":"allow"}`。
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const hook = commandHook(host, { rootRef: grant.ref, executable: "node", argv: ["-e", ""] });
      expect(await hook({ event: "tool-after", toolName: "write" })).toEqual({ kind: "allow" });
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**名单外的变量拿不到,密钥样子的点了名也拿不到**", async () => {
    /*
     * 缺省名单只给几样普通环境。这里让钩子把它看见的环境打出来，
     * 再看我们的密钥在不在里面。
     */
    process.env.PROLOGUE_HOOK_SECRET = "sk-must-not-leak";
    process.env.PROLOGUE_HOOK_API_KEY = "sk-named-but-still-secret";
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: project });
      const dump =
        `require("node:fs").writeFileSync("seen.txt", JSON.stringify(process.env));` +
        `console.log(JSON.stringify({ kind: "allow" }))`;
      const hook = commandHook(host, { rootRef: grant.ref, executable: "node", argv: ["-e", dump] });
      expect(await hook({ event: "tool-before" })).toEqual({ kind: "allow" });
      const { readFileSync } = await import("node:fs");
      const seen = JSON.parse(readFileSync(join(project, "seen.txt"), "utf8")) as Record<string, string>;
      expect(JSON.stringify(seen)).not.toContain("sk-must-not-leak");
      expect(JSON.stringify(seen)).not.toContain("sk-named-but-still-secret");
      // 普通环境给了：脚本找得到用户目录。
      expect(seen["HOME"]).toBe(process.env.HOME);

      // 点了名的密钥样子的变量，Host 拼环境时照样剥掉。
      const named = commandHook(host, {
        rootRef: grant.ref,
        executable: "node",
        argv: ["-e", dump],
        envAllowlist: ["PATH", "PROLOGUE_HOOK_API_KEY"],
      });
      expect(await named({ event: "tool-before" })).toEqual({ kind: "allow" });
      expect(readFileSync(join(project, "seen.txt"), "utf8")).not.toContain("sk-named-but-still-secret");
    } finally {
      delete process.env.PROLOGUE_HOOK_SECRET;
      delete process.env.PROLOGUE_HOOK_API_KEY;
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

it("does not use a valid prefix after the real Host cancels an oversized HTTP reply", async () => {
  const prefix = '{"kind":"allow"}';
  let reply: ServerResponse | undefined;
  const server = createServer((req, res) => {
    req.resume();
    reply = res;
    res.write(prefix);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: APP, host, network: { hook: true, loopback: true } });
  try {
    const execute = host.executeModelNetwork.bind(host);
    const frames: string[] = [];
    host.executeModelNetwork = request => execute({ ...request, onFrame(chunk) {
      frames.push(chunk);
      if (frames.join("") === prefix) reply!.end("more");
      request.onFrame(chunk);
    } });
    const hook = httpHook(host, { destinations: [{ name: "local", endpoint: `http://127.0.0.1:${address.port}/hook` }],
      to: "local", maxOutputChars: prefix.length });
    await expect(Promise.resolve(hook({ event: "session-end" }))).rejects.toMatchObject({ code: "HOOK_VERDICT_UNREADABLE" });
    expect(frames.join("")).toBe(prefix + "more");
  } finally {
    server.closeAllConnections();
    server.close();
    await runtime.shutdown();
  }
});
