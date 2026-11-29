import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../../packages/sdk/src/node.js";
import { createRuntime, type ValidationResult } from "../../packages/sdk/src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../.env.local", import.meta.url));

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

/** App 自己的形状和校验。**Prologue 不认识「改写函数要有 title」这种业务。** */
const validators = {
  validateInput(input: unknown): ValidationResult {
    const held = input as { text?: unknown };
    if (typeof held?.text !== "string" || held.text.length < 1) {
      return { ok: false, why: "input.text must be a non-empty string" };
    }
    return { ok: true };
  },
  validateOutput(output: unknown, input: unknown): ValidationResult {
    const held = output as { title?: unknown };
    if (typeof held?.title !== "string" || held.title.length < 1) {
      return { ok: false, why: "output.title must be a non-empty string" };
    }
    // **按这次的输入验**：只验形状会漏掉「答非所问」。
    const source = (input as { text: string }).text;
    if (held.title.length > source.length + 40) {
      return { ok: false, why: "the title is longer than the text it summarises" };
    }
    return { ok: true };
  },
};

describe("真实 MiniMax 的一次类型化调用", () => {
  it.skipIf(KEY === undefined)(
    "拿到通过校验的类型化结果，再要一次不打模型",
    async () => {
      const runtime = await createRuntime({
        app: APP,
        // **每次跑各自一份落盘。** 幂等键是固定的，而尝试账现在真的
        // 落盘了——共用默认位置的话，第二次跑会「恢复」出第一次的结果，
        // 于是这条测的就不再是「打了一次模型」。
        host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "fn-live-")) }),
        network: { model: true },
        preset: "typed-function",
      });
      const contract = runtime.functions.register({ id: "title", version: 1, label: "Title a line" });
      runtime.functions.attach(contract.ref, validators);
      const credential = await runtime.credentials.write({
        label: "minimax",
        secret: { plaintext: new TextEncoder().encode(KEY as string) },
      });

      const wire = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
        model: "MiniMax-M3",
        credentialRef: credential.ref,
      };
      const receipt = await runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "the quick brown fox jumps over the lazy dog" },
        idempotencyKey: "live-1",
        prompt: (input) =>
          "Reply with only a JSON object of the form {\"title\": \"...\"} giving a short title for this text. " +
          `No prose, no code fence.\n\nText: ${(input as { text: string }).text}`,
        ...wire,
      });
      expect(typeof (receipt.output as { title: string }).title).toBe("string");
      expect((receipt.output as { title: string }).title.length).toBeGreaterThan(0);
      expect(receipt.replayed).toBe(false);

      // 再要一次同样的输入：**Provider 次数为零**。
      const again = await runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "the quick brown fox jumps over the lazy dog" },
        idempotencyKey: "live-1",
        ...wire,
      });
      expect(again.replayed).toBe(true);
      expect(again.output).toEqual(receipt.output);
      await runtime.shutdown();
    },
    90_000,
  );
});
