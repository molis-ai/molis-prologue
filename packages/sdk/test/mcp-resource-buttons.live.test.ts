import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

/**
 * **MCP 那一侧的资料，模型也读得到。**
 *
 * 工具早就进了目录，资料和提示模板一直只有 `runtime.readMcpResource`
 * 这个 App 入口——于是一台接了文档服务器的 Runtime 上，模型能调它的
 * 工具却读不了它的文档。
 *
 * 真实 Host 证据：真进程起的 stdio 服务，真握手，真读。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SERVER = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "mcpres-"));
  store = mkdtempSync(join(tmpdir(), "mcpres-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function bench(connect = true) {
  const runtime: Runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user", effect: "allow", match: { what: "tool" } },
      { source: "user", effect: "allow", kinds: ["mutate-external"] },
    ] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
  });
  const grant = await runtime.workspace.authorize({ path: project });
  if (connect) {
    const connection = runtime.mcp.add({
      id: "fixture",
      transport: "stdio",
      label: "the fixture server",
      protocolMajor: 1,
    });
    await runtime.connectMcp({
      ref: connection.ref,
      transport: { kind: "stdio", rootRef: grant.ref, executable: "node", argv: [SERVER] },
    });
  }
  return { runtime, grant, runner: runtime.createSystemToolRunner(grant.ref) };
}

async function press(
  kit: Awaited<ReturnType<typeof bench>>,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const out = await kit.runner({
    registration: kit.runtime.systemTools.find((one) => one.name === name)!.registration,
    args,
  });
  return typeof out === "string" ? out : JSON.stringify(out);
}

describe("MCP 资料的两个按钮", () => {
  it("**列得出对方声明的资料和提示模板**", async () => {
    const kit = await bench();
    const said = await press(kit, "list-mcp-resources", {});
    expect(said).toContain("fixture:");
    expect(said).toContain("file:///cfg.json");
    // 提示模板和资料**分开标**：一个是读的，一个是拿来填的。
    expect(said).toContain("prompt template");
    await kit.runtime.shutdown();
  }, 40_000);

  it("**没有 uri 的那条不进清单**——读不着的东西列出来只会让模型白试一次", async () => {
    const kit = await bench();
    expect(await press(kit, "list-mcp-resources", {})).not.toContain("nameless");
    await kit.runtime.shutdown();
  }, 40_000);

  it("**读得回正文**", async () => {
    const kit = await bench();
    const said = await press(kit, "read-mcp-resource", {
      connection: "fixture",
      uri: "file:///cfg.json",
    });
    expect(said).toContain("retries");
    await kit.runtime.shutdown();
  }, 40_000);

  it("**收不下的那一块说出来掉了多少**，不悄悄少给", async () => {
    // 不说的话模型会把半份当整份读，然后按一个不完整的前提往下推。
    const kit = await bench();
    const said = await press(kit, "read-mcp-resource", {
      connection: "fixture",
      uri: "file:///cfg.json",
    });
    expect(said).toMatch(/characters were dropped/);
    await kit.runtime.shutdown();
  }, 40_000);

  it("**长的那种回引用不回正文**", async () => {
    // 两个都给的话，「大正文不进事件账」就只是一句愿望。
    const kit = await bench();
    const said = await press(kit, "read-mcp-resource", {
      connection: "fixture",
      uri: "file:///big.txt",
    });
    expect(said).toContain("resource ");
    expect(said.length).toBeLessThan(500);
    await kit.runtime.shutdown();
  }, 40_000);

  it("**连接名认不出就明确失败**，不去别的连接上碰运气", async () => {
    /*
     * 两台服务器可以暴露同一个 uri，而它们的内容完全不同。挑一个「差不多
     * 的」读回来，是一次静默走样。
     */
    const kit = await bench();
    await expect(
      press(kit, "read-mcp-resource", { connection: "nope", uri: "file:///cfg.json" }),
    ).rejects.toMatchObject({ code: "MCP_NOT_CONNECTED" });
    await kit.runtime.shutdown();
  }, 40_000);

  it("**一台都没接就照实说空的**，不是报错", async () => {
    // 那不是「这台 Runtime 不会读 MCP 资料」——连接由 App 接，SDK 自己
    // 不带任何一个。
    const kit = await bench(false);
    expect(await press(kit, "list-mcp-resources", {})).toContain("No MCP server is connected");
    await kit.runtime.shutdown();
  }, 40_000);

  it("**停用的连接不列**——它还在表上，但这一次用不了", async () => {
    /*
     * 列出来的话，模型会去读它，然后拿到一句「这条连接停用了」——而它
     * 是照着我们给的清单点的。停用和没接在模型那边该是同一个样子。
     */
    const kit = await bench();
    const connection = kit.runtime.mcp.list()[0]!;
    kit.runtime.mcp.setEnabled(connection.ref, false);
    expect(await press(kit, "list-mcp-resources", {})).toContain("No MCP server is connected");
    await kit.runtime.shutdown();
  }, 40_000);

  it("点名一个不存在的连接，说的是**那个名字**不在", async () => {
    const kit = await bench();
    expect(await press(kit, "list-mcp-resources", { connection: "nope" })).toContain(
      'No MCP connection named "nope"',
    );
    await kit.runtime.shutdown();
  }, 40_000);
});

/**
 * **摘掉登记之后再去读，说得出为什么。**
 *
 * 这条路上原来写的是 `mcp.list().find(...) as never`。摘掉登记的时候会话
 * 那一侧会一起收掉，所以真正拦下来的是前面那道「有没有活会话」——但那个
 * 转换本身是个谎：它告诉类型系统「这里一定找得到」，而代码里另一处
 * （`markMcpDead`）明写着两本表会不同步。
 */
describe("摘掉登记之后", () => {
  it("**读不成而且说得出为什么**，不是一句读不懂的崩溃", async () => {
    const kit = await bench();
    const connection = kit.runtime.mcp.list()[0]!;
    // 只把登记摘掉：会话那一侧照旧活着。
    kit.runtime.mcp.remove(connection.ref);
    const failed = await kit.runtime
      .readMcpResource({ ref: connection.ref, uri: "file:///cfg.json" })
      .then(
        () => undefined,
        (error: unknown) => error as { code?: string; message?: string },
      );
    expect(failed?.code).toBe("MCP_NOT_CONNECTED");
    // 说的是**这条连接**，不是一句笼统的失败。
    expect(failed?.message).toContain("fixture");
    await kit.runtime.shutdown();
  }, 40_000);
});
