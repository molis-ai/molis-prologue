import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/*
 * 不进 `pnpm quality` 的显式验证：
 *   · `live-provider/`：打真实外部 Provider（`MINIMAX_API_KEY`，环境变量或仓库根 `.env.local`），
 *     没有钥匙时整组 `skipIf`，报告里写「未跑」——跳过不等于通过。`pnpm test:live-provider`。
 *   · `os-smoke/`：要本机桌面 GUI / 专用测试引擎（PROLOGUE_TEST_CHROME 或 MOLIS_WORK_TEST_CHROME 的绝对路径） / macOS RAM 盘。`pnpm test:os-smoke`。
 */
export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  test: {
    include: ["evals/**/*.test.ts"],
    environment: "node",
    globalSetup: ["scripts/vitest-temporary.mjs"],
    reporters: ["default"],
  },
});
