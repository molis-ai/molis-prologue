import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/**
 * `available` 要回答「现在真的调得动」，不是「模块装了」。
 *
 * 出图 / 搜索 / 说话 / 听写还各自要有默认配置；执行器缺配置会抛
 * `TOOL_UNAVAILABLE`，模型名单不能在那之前把它们说成可用。
 */
describe("系统工具可用性跟执行器一致", () => {
  it("没配默认时不可用；配了之后同一份表变成可用", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
    });
    try {
      const image = runtime.systemTools.find((tool) => tool.name === "generate-image");
      expect(image).toMatchObject({
        available: false,
        unavailableBecause: expect.stringContaining("image defaults"),
      });

      runtime.webSearch.useDefaults({ protocol: "tavily", endpoint: "https://api.tavily.com/search" });
      const search = runtime.systemTools.find((tool) => tool.name === "web-search");
      expect(search?.available).toBe(true);
      expect(search?.unavailableBecause).toBeUndefined();

      // 另一项没有被顺带打开。
      expect(runtime.systemTools.find((tool) => tool.name === "speak")?.available).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });
});
