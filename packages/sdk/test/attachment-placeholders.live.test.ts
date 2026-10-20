import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 公开入口、真实 Node Host、真实 HTTP：一次调用带 11、21、50 张原图都发得出去。
 *
 * 以前序号没有结尾，`…-1` 是 `…-10` 的开头，Host 数到不止一处就整次拒发——带第 11 张起
 * 这次调用以 `MODEL_NETWORK_FAILED` 结束，本机模型一个请求都收不到。现在要看到的是：
 * 请求真的到了，体里每张图恰好一份，没有残留的占位串。
 */

const APP = { appId: "prologue.attachments.live", appVersion: "0.1.0" };
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** 每张图字节都不同、长度相同：一张的 base64 不会是另一张的一段。 */
const picture = (index: number) => Uint8Array.from([...SIGNATURE, index & 0xff, index >> 8, 7, 7]);
const occurrences = (text: string, needle: string) => text.split(needle).length - 1;

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

function ended(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    const stop = run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        stop();
        resolve(event);
      }
    });
  });
}

async function fixture(n: number) {
  const home = mkdtempSync(join(tmpdir(), "prologue-attachments-live-"));
  closers.push(async () => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, "photos"));
  for (let index = 0; index < n; index += 1) writeFileSync(join(home, "photos", `${String(index)}.png`), picture(index));

  const bodies: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    bodies.push(body);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "seen" }, finish_reason: null }] })}\n\n` +
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: join(home, "store") }),
    preset: "local-agent",
    require: ["resource.intake"],
    network: { model: true, loopback: true },
    // 一批默认最多 30 份；50 张放进同一批，看的是一次调用里的占位串，不是批次上限。
    config: { resource: { intake: { maxItemsPerBatch: 50 } } },
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  const root = await runtime.workspace.authorize({ path: home, posture: "read-only" });
  const batch = runtime.beginIntake(root.ref);
  const items = [];
  for (let index = 0; index < n; index += 1) items.push(await batch.add(`photos/${String(index)}.png`));
  await batch.publish();
  const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create();
  const run = await session.startRun({
    protocol: "openai-compatible",
    endpoint: `http://127.0.0.1:${String(address.port)}/v1/chat/completions`,
    credentialRef,
    model: "local-model",
    messages: [{ role: "user", text: "what are these?" }],
    attachments: items.map((item) => ({ ref: item.ref, as: "original" as const })),
  });
  return { run, bodies };
}

describe("一次调用带很多张原图：真实 Host 上每张恰好送出一份", () => {
  for (const n of [11, 21, 50]) {
    it(`${String(n)} 张原图：请求到了本机模型，每张图恰好一份、顺序不变，没有残留占位串`, async () => {
      const { run, bodies } = await fixture(n);
      const end = await ended(run);
      expect(end.type === "failed" ? end.error.code : end.type).toBe("completed");
      expect(bodies).toHaveLength(1);
      const body = bodies[0]!;
      expect(body).not.toContain("PROLOGUE-ATTACHMENT-");
      for (let index = 0; index < n; index += 1) {
        expect(occurrences(body, `data:image/png;base64,${Buffer.from(picture(index)).toString("base64")}"`)).toBe(1);
      }
      const sent = JSON.parse(body) as {
        messages: { role: string; content: { type: string; image_url?: { url: string } }[] }[];
      };
      // 模型收到的图按给定的顺序排：第 1 张在最前面。
      expect(
        sent.messages
          .at(-1)
          ?.content.filter((block) => block.type === "image_url")
          .map((block) => block.image_url?.url),
      ).toEqual(
        Array.from(
          { length: n },
          (_, index) => `data:image/png;base64,${Buffer.from(picture(index)).toString("base64")}`,
        ),
      );
    }, 20_000);
  }
});
