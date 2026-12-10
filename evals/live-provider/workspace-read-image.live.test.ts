import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../../packages/sdk/src/index.js";
import { createNodeHost } from "../../packages/sdk/src/node.js";

const envFile = new URL("../../.env.local", import.meta.url);
const key = process.env.MINIMAX_API_KEY?.trim()
  || (existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")).MINIMAX_API_KEY?.trim() : undefined);

describe.skipIf(!key)("MiniMax reads a workspace image through the agent loop", () => {
  it.each([
    ["anthropic-compatible", "https://api.minimaxi.com/anthropic/v1/messages", "sample.png", "204817"],
    ["openai-compatible", "https://api.minimaxi.com/v1/chat/completions", "sample.jpg", "731592"],
  ] as const)("%s reads the digits at its live endpoint", async (protocol, endpoint, file, digits) => {
    const root = mkdtempSync(join(tmpdir(), "prologue-workspace-image-"));
    const storageRoot = mkdtempSync(join(tmpdir(), "prologue-image-store-"));
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createNodeHost({ storageRoot }),
      preset: "local-agent",
      require: ["resource.intake"],
      network: { model: true },
    });
    try {
      copyFileSync(new URL(`../../packages/sdk/test/fixtures/workspace-images/${file}`, import.meta.url), join(root, file));
      const { ref: credentialRef } = await runtime.credentials.write({
        label: "minimax", secret: { plaintext: new TextEncoder().encode(key) },
      });
      const grant = await runtime.workspace.authorize({ path: root });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol, endpoint, model: "MiniMax-M3", credentialRef,
          messages: [{ role: "user", text: `Use read-image on ${file}. Reply only with the six digits printed in the picture.` }],
        },
        agent: { mode: "plan", idempotencyKey: "read-workspace-image" },
      });
      let finalAnswer = "";
      let imageReturned = false;
      const usedTools: string[] = [];
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
        if (event.type === "tool-call") usedTools.push(event.call.name);
        if (event.type === "tool-result") {
          imageReturned = event.outcome === "returned";
          finalAnswer = "";
        }
        if (event.type === "text-delta" && imageReturned) finalAnswer += event.text;
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
      }));
      expect(terminal.type === "failed" ? terminal.error.code : terminal.type).toBe("completed");
      expect(new Set(usedTools)).toEqual(new Set(["read-image"]));
      expect(finalAnswer.match(/\b\d{6}\b/g)).toEqual([digits]);
    } finally {
      await runtime.shutdown();
      rmSync(root, { force: true, recursive: true });
      rmSync(storageRoot, { force: true, recursive: true });
    }
  }, 90_000);
});
