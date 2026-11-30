import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createIgnoreRules,
  createRuntime,
  SYSTEM_TOOL_NAMES,
  type PrologueError,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const RUNNER = fileURLToPath(new URL("../src/agent/core/system-tools.ts", import.meta.url));

/** 执行器认得哪几个名字。 */
function handled(): ReadonlySet<string> {
  const text = readFileSync(RUNNER, "utf8");
  return new Set([...text.matchAll(/case "([a-z-]+)"/g)].map((m) => m[1] as string));
}

/**
 * **闭集的意义是「能被模型点名且有人干活」。** 只有前半截不算成立。
 *
 * 一个有名字没执行器的项，模型点得到它、然后收到一句「不可用」——
 * 那不是闭集，那是一张写着承诺的清单。
 */
describe("闭集里每个名字都有人干活", () => {
  it("每个名字都有一条明写的分支——**没有一个落到兜底里**", () => {
    const known = handled();
    const orphans = SYSTEM_TOOL_NAMES.filter((name) => !known.has(name));
    /*
     * 落到兜底 `default` 的那些报的是「这台 Runtime 没接」——那句话
     * 对一个**整个 SDK 都没做**的项是错的：一个该去装，一个装不了。
     *
     * 所以每个名字都要有自己那一条分支：干活的干活，没做的说清没做。
     * 新加一个名字而不给分支，这条就红——「闭集里多一个名字」不该是
     * 件顺手就做了的事。
     */
    expect(orphans).toEqual([]);
  });

  it("没接执行器的名字**仍在闭集里**，报不可用而不是消失", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      // 只调模型：Agent 和工作区都没装。
      preset: "model-only",
      network: { model: true },
    });
    const names = runtime.systemTools.map((one) => one.name);
    // 一个都不许少——从清单消失就等于假装它从来没有过。
    expect(names).toEqual([...SYSTEM_TOOL_NAMES]);
    expect(runtime.systemTools.every((one) => one.unavailableBecause !== undefined || one.available)).toBe(
      true,
    );
    // 而且不可用的说得出为什么。
    const off = runtime.systemTools.filter((one) => !one.available);
    expect(off.length).toBeGreaterThan(0);
    expect(off.every((one) => (one.unavailableBecause ?? "").length > 0)).toBe(true);
  });
});

describe("离开计划", () => {
  it("落成一笔确认等待，而且说清点头不等于批准任何写入", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "leave-plan");
    const text = await runner({ registration: registration!.registration, args: {} });

    // 走的是同一个等待实体，不另开一条「离开计划」的路。
    expect(text).toContain("waiting on");
    const open = await runtime.restorePendings();
    expect(text).toContain(open[0]?.ref.id ?? "no-pending");
    expect(open[0]?.kind).toBe("confirmation");
    // **点头不等于批准后续任何写入**——这句话要在人看得到的地方。
    expect(open[0]?.why).toContain("not approval for any specific write");
  });
});

/**
 * 抓一页公开网页。**只读、有界、不是通用 HTTP 后门。**
 */
describe("网页只读抓取", () => {
  async function ready(network: { model?: boolean; web?: boolean; loopback?: boolean } = { model: true, web: true }) {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["<html>hello</html>"] } }),
      preset: "local-agent",
      network,
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    const fetch = (url: unknown) =>
      runner({ registration: registration!.registration, args: { url } });
    return { runtime, fetch };
  }

  it("抓得回正文", async () => {
    const { fetch } = await ready();
    expect(await fetch("https://example.com/page")).toContain("hello");
  });

  it("http 与 https 过同一道网页地址闸（113-7 A-10 / R4-01 M1）：公网明文、回环、私网、云元数据都拒——App 为本机模型开了回环也一样", async () => {
    for (const network of [{ model: true, web: true }, { model: true, web: true, loopback: true }]) {
      const { fetch } = await ready(network);
      for (const url of [
        "http://example.com/page", "http://127.0.0.1:8080/page", "https://127.0.0.1:8080/page", "http://localhost/page", "https://localhost/page",
        "http://10.0.0.5/page", "https://10.0.0.5/page", "http://192.168.1.2/page", "http://169.254.169.254/latest/meta-data", "https://169.254.169.254/latest/meta-data",
      ]) {
        let failure: PrologueError | undefined;
        await fetch(url).catch((caught) => {
          failure = caught as PrologueError;
        });
        expect(failure?.code, `${url} ${JSON.stringify(network)}`).toBe("NETWORK_TARGET_DENIED");
      }
    }
    // 不是网址的照旧在工具这一层拒。
    const { fetch } = await ready();
    let bad: PrologueError | undefined;
    await fetch("ftp://example.com/x").catch((caught) => { bad = caught as PrologueError; });
    expect(bad?.code).toBe("TOOL_ARGUMENTS_INVALID");
  });

  it("App 连同端口点名的回环主机 fetch-page 到得了；同一台主机没点名的端口照旧拒（113-7 R4-01，Memory Host 同一条规则）", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["<html>hello</html>"] }, allowedPrivateHosts: ["127.0.0.1:8888"] }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page")!.registration;
    expect(await runner({ registration, args: { url: "http://127.0.0.1:8888/page" } })).toContain("hello");
    let failure: PrologueError | undefined;
    await runner({ registration, args: { url: "http://127.0.0.1:8889/page" } }).catch((caught) => { failure = caught as PrologueError; });
    expect(failure?.code).toBe("NETWORK_TARGET_DENIED");
    await runtime.shutdown();
  });

  it("出网放行没开 `web` 就发不出去——**它不蹭模型那条通道**", async () => {
    const { fetch } = await ready({ model: true });
    let failure: PrologueError | undefined;
    await fetch("https://example.com/page").catch((caught) => {
      failure = caught as PrologueError;
    });
    // 蹭 model 通道的话，一个只开了模型出网的 App 会被顺带开了网页抓取。
    expect(failure?.code).toBe("NETWORK_CHANNEL_DENIED");
  });

  it("正文有界——够读，不把整站搬进上下文", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ script: { frames: ["x".repeat(5000)] } }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      config: { tool: { observation: { maxBytes: 100 } } },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    const text = await runner({ registration: registration!.registration, args: { url: "https://example.com/big" } });
    if (typeof text !== "string") throw new Error("a page is text");
    // 正文本身被截到上界。
    expect(text.split("\n")[0]?.length).toBe(100);
    // **截过就明说**——不说的话模型会把半页当整页读。
    expect(text).toContain("truncated");
  });

  it("抓回来的正文**真的被截**，不是只在返回值上看着短", async () => {
    const host = createMemoryHost({ script: { frames: ["y".repeat(5000)] } });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
      config: { tool: { observation: { maxBytes: 64 } } },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    const text = await runner({
      registration: registration!.registration,
      args: { url: "https://example.com/big" },
    });
    if (typeof text !== "string") throw new Error("a page is text");
    // 攒的时候就有上界，返回时再截一次——两道都要在。
    // 攒的时候就有界：只在返回时截的话，两 GB 的页面会先整个进内存。
    expect(text.split("\n")[0]?.length).toBe(64);
    expect(text).toContain("truncated");
  });

  it("**一个认证头都不加**——公开网页没有钥匙", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { frames: ["<html/>"] } }, probe);
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const runner = runtime.createSystemToolRunner(grant.ref);
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    await runner({ registration: registration!.registration, args: { url: "https://example.com/p" } });
    /*
     * 带 `bearer` 的话，一把模型的钥匙会被送到任意一个网页地址去
     * ——那是把凭证漏给第三方，不是抓网页。
     */
    expect(probe.authScheme).toBe("none");
  });

  it("执行器没接就明确不可用——**不静默返回空**", async () => {
    const { createSystemToolRunner } = await import("../src/index.js");
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost({ files: { "a.ts": "x\n" } }),
      preset: "local-agent",
      network: { model: true, web: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    // 拿真依赖建一份，**但故意不给 `fetchPage`**。
    const runner = createSystemToolRunner({
      workspace: runtime.workspace,
      rootRef: grant.ref,
      mutator: runtime.createMutator({ rootRef: grant.ref, mode: "build" }),
      pendings: runtime.effects.pendings,
      ignore: createIgnoreRules(),
      now: () => runtime.readClock(),
    });
    const registration = runtime.systemTools.find((one) => one.name === "fetch-page");
    let failure: PrologueError | undefined;
    await runner({ registration: registration!.registration, args: { url: "https://example.com/p" } }).catch(
      (caught) => {
        failure = caught as PrologueError;
      },
    );
    // 返回空字符串的话，模型会以为那一页真的是空的。
    expect(failure?.code).toBe("TOOL_UNAVAILABLE");
  });

  it("URL 必须给，而且是字符串", async () => {
    const { fetch } = await ready();
    for (const bad of [undefined, "", 42]) {
      await expect(fetch(bad)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
    }
  });
});
