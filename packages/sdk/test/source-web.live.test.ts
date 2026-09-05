import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "srcweb-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

const ready = (network: Record<string, boolean> = { web: true }): Promise<Runtime> =>
  createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: network as never,
  });

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("公开网页摄入走同一道出网门", () => {
  it("**私网地址被闸挡住,而且一版索引都没建**", async () => {
    /*
     * 「用一个公网名字把流量引到内网」正是这道闸挡的事。摄资料另开
     * 一条抓取路径的话，这道闸对它就不存在了。
     */
    const runtime = await ready();
    try {
      const source = runtime.sources.register({
        id: "inside",
        kind: "web-page",
        label: "x",
      });
      const receipt = await runtime.ingestWebPage({
        ref: source.ref,
        url: "https://169.254.169.254/latest/meta-data",
      });
      // 抓失败按坏块算——一版残索引比抓不到更难查。
      expect(receipt.quarantined).toBe(1);
      expect(receipt.build.ready).toBe(false);
      expect(JSON.stringify(receipt.build.quarantined)).toMatch(/private|link-local|denied/i);
      // 没有就绪版本，所以搜索明确失败。
      expect(
        (await failure(async () => runtime.sources.search({ ref: source.ref, query: "x" }))).code,
      ).toBe("SOURCE_INDEX_NOT_READY");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**明文 HTTP 也被挡住**", async () => {
    const runtime = await ready();
    try {
      const source = runtime.sources.register({ id: "plain", kind: "web-page", label: "x" });
      const receipt = await runtime.ingestWebPage({
        ref: source.ref,
        url: "http://example.com/page",
      });
      expect(receipt.quarantined).toBe(1);
      expect(receipt.build.ready).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**没开 `web` 这条通道就出不去**", async () => {
    // 默认全关：不显式打开，一次也抓不了。
    const runtime = await ready({});
    try {
      const source = runtime.sources.register({ id: "any", kind: "web-page", label: "x" });
      const receipt = await runtime.ingestWebPage({
        ref: source.ref,
        url: "https://example.com/page",
      });
      expect(receipt.quarantined).toBe(1);
      expect(JSON.stringify(receipt.build.quarantined)).toMatch(/web|network|denied/i);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**开了 `mcp` 不等于开了 `web`**", async () => {
    // 每条通道各自显式：放行一条不等于放行另一条。
    const runtime = await ready({ mcp: true });
    try {
      const source = runtime.sources.register({ id: "any", kind: "web-page", label: "x" });
      const receipt = await runtime.ingestWebPage({
        ref: source.ref,
        url: "https://example.com/page",
      });
      expect(receipt.quarantined).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
