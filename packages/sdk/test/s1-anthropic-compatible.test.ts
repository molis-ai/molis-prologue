import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { ModelEvent, Run } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function waitForTerminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(event);
      }
    });
  });
}

describe("s1 anthropic-compatible", () => {
  it("streams text from content_block_delta and uses x-api-key", async () => {
    const probe = {};
    const host = createMemoryHost(
      {
        script: {
          frames: [
            'event: content_block_delta\n',
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        },
      },
      probe,
    );
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    const snapshot = await runtime.credentials.write({
      label: "anthropic",
      secret: { plaintext: new Uint8Array([9]) },
    });
    const session = await runtime.sessions.create();
    const run = await session.startRun({
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "claude-test",
      credentialRef: snapshot.ref,
      messages: [{ role: "user", text: "hi" }],
    });
    const deltas: string[] = [];
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        deltas.push(event.text);
      }
    });
    const terminal = await waitForTerminal(run);
    expect(terminal.type).toBe("completed");
    expect(deltas.join("")).toBe("Hello");
    expect(probe).toMatchObject({ authScheme: "x-api-key" });
  });
});
