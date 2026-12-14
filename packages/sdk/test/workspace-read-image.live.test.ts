import { crc32 } from "node:zlib";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testNodeHost } from "./support/node-host.js";
import { createRuntime, type ToolRunner, type ModelEvent, type ModuleConfig, type ScenarioPack, type PrologueError, type PrologueHost } from "../src/index.js";

const PNG = readFileSync(new URL("./fixtures/workspace-images/sample.png", import.meta.url));
// A legal private ancillary chunk before IEND makes a large file without a large decoded bitmap.
function largePng() {
  const chunk = Buffer.alloc(4_000_012);
  chunk.writeUInt32BE(chunk.length - 12);
  chunk.write("prOl", 4);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return Buffer.concat([PNG.subarray(0, -12), chunk, PNG.subarray(-12)]);
}
const JPEG = readFileSync(new URL("./fixtures/workspace-images/sample.jpg", import.meta.url));
const GIF = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "latin1");

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

function attached(result: Awaited<ReturnType<ToolRunner>>) {
  if (typeof result === "string" || result.imageRef === undefined) throw new Error("read-image should attach the image");
  return result;
}

function withoutIntake(): PrologueHost {
  const { intake, ...disk } = testNodeHost();
  return {
    ...disk,
    async handshake(input) {
      const receipt = await disk.handshake(input);
      return { ...receipt, manifest: { ...receipt.manifest, capabilities: { ...receipt.manifest.capabilities, "resource.intake": "absent" } } };
    },
  };
}

async function ready(host: PrologueHost = testNodeHost(), maxImageBytes?: number) {
  const at = mkdtempSync(join(tmpdir(), "img-"));
  closers.push(() => rmSync(at, { recursive: true, force: true }));
  writeFileSync(join(at, "shot.png"), PNG);
  writeFileSync(join(at, "photo.jpg"), JPEG);
  writeFileSync(join(at, "anim.gif"), GIF);
  writeFileSync(join(at, "notes.txt"), "not an image\n");
  // 认得出类型、但**不是图片**——`undefined` 那条拦不住它。
  writeFileSync(join(at, "paper.pdf"), "%PDF-1.4\n");
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host,
    ...(maxImageBytes === undefined ? {} : { config: { tool: { maxImageBytes } } }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  const grant = await runtime.workspace.authorize({ path: at });
  const runner = runtime.createSystemToolRunner(grant.ref);
  const registration = runtime.systemTools.find((one) => one.name === "read-image");
  const call = (path: unknown) => runner({ registration: registration!.registration, args: { path } });
  return { runtime, runner, call, at };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/**
 * **图挂在工具结果上，字里只有引用和形状**。
 *
 * 字进事件账和上下文：路径泄露本机布局，base64 会把一张图撑满上下文。图本身是 Host 暂存的一份，
 * 模型请求派出那一刻才由 Host 换成字节。
 */
describe("读工作区图片给模型", () => {
  it("字是引用和形状，**不是字节**；图作为引用挂在结果上", async () => {
    const { call } = await ready();
    const said = attached(await call("shot.png"));
    expect(said.text).toContain("image/png");
    expect(said.text).toContain(`${String(PNG.byteLength)} bytes`);
    expect(said.text).toContain("attached");
    // 整份 base64 不在里面。
    expect(said.text).not.toContain(PNG.toString("base64"));
    expect(said.imageRef.kind).toBe("resource");
  });

  it("磁盘路径不进观察——那是本机布局", async () => {
    const { call } = await ready();
    const said = attached(await call("shot.png"));
    expect(said.text).not.toContain(tmpdir());
    expect(said.text).not.toContain("/img-");
  });

  it("挂上的那份就是盘上那张图的字节（PNG 和 JPEG）", async () => {
    const { runtime, call } = await ready();
    for (const [path, bytes] of [["shot.png", PNG], ["photo.jpg", JPEG]] as const) {
      const said = attached(await call(path));
      const chunk = await runtime.resources.readChunk(said.imageRef, 0, bytes.byteLength);
      expect(Buffer.from(chunk.bytes).equals(bytes)).toBe(true);
      // 字里的编号就是挂上的那份。
      expect(said.text).toContain(said.imageRef.id);
    }
  });

  it("认不出的类型**拒**，不猜", async () => {
    const { call } = await ready();
    const failed = await failure(() => call("notes.txt"));
    /*
     * 猜错了下游会按错的类型编码。一张认不出的图片比一张被当成 PNG
     * 的 JPEG 好处理——前者能被发现，后者只会在很远的地方炸。
     */
    expect(failed.code).toBe("WORKSPACE_READ_FAILED");
    expect(failed.safeMessage).toContain("not a supported image");
  });

  it("认得出但不是图片的也拒——PDF 不是图片", async () => {
    const { call } = await ready();
    const failed = await failure(() => call("paper.pdf"));
    // 只判「认不出」的话，PDF 会被当成图片收下去。
    expect(failed.code).toBe("WORKSPACE_READ_FAILED");
    expect(failed.safeMessage).toContain("application/pdf");
  });

  it("GIF 返回结构化错误，资源未发布", async () => {
    const { runtime, call } = await ready();
    const before = runtime.resources.publishedBytes;
    const failed = await failure(() => call("anim.gif"));
    expect(failed.code).toBe("WORKSPACE_READ_FAILED");
    expect(failed.safeMessage).toContain("image/gif");
    expect(failed.safeMessage).toContain("PNG, JPEG or WebP");
    expect(runtime.resources.publishedBytes).toBe(before);
  });

  it("超限在 Host 打开文件时拒绝，资源未发布", async () => {
    const { at, runtime, call } = await ready(testNodeHost(), 4_000_000);
    writeFileSync(join(at, "huge.png"), largePng());
    const before = runtime.resources.publishedBytes;
    const failed = await failure(() => call("huge.png"));
    expect(failed.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(failed.safeMessage).toContain("4000000");
    expect(runtime.resources.publishedBytes).toBe(before);
  });

  it("判别真实字节，图片换名也可读，伪装成图片的文件被拒绝", async () => {
    const { at, call } = await ready();
    writeFileSync(join(at, "renamed"), JPEG);
    writeFileSync(join(at, "wrong.jpg"), "plain text");
    expect(attached(await call("renamed")).text).toContain("image/jpeg");
    await expect(call("wrong.jpg")).rejects.toMatchObject({ code: "WORKSPACE_READ_FAILED" });
  });

  it("路径必须给", async () => {
    const { call } = await ready();
    await expect(call(undefined)).rejects.toMatchObject({ code: "TOOL_ARGUMENTS_INVALID" });
  });

  it("Host 留不住图（没有 `resource.intake`）时只回引用，并**明说图没发**", async () => {
    const { call, runtime } = await ready(withoutIntake());
    const said = await call("shot.png");
    if (typeof said !== "string") throw new Error("A Host without intake should return a reference as text.");
    expect(said).toContain("image not attached");
    expect(said).toContain("image/png");
    const id = said.split("\nimage ")[1]?.split(" ")[0];
    expect(id).toBeTruthy();
    const chunk = await runtime.resources.readChunk({ kind: "resource", id: id!, revision: 1 }, 0, PNG.length);
    expect(Buffer.from(chunk.bytes)).toEqual(PNG);
  });

  it.each(["cancel", "close"] as const)("Host 发布期间 %s 会销毁暂存", async (stop) => {
    const host = testNodeHost();
    const intake = host.intake!;
    const { runtime, runner } = await ready(host);
    const invoker = runtime.createToolInvoker();
    const publish = intake.publish.bind(intake);
    const controller = new AbortController();
    let stageId = "";
    intake.publish = async (input) => {
      await publish(input);
      stageId = input.stageIds[0]!;
      if (stop === "cancel") controller.abort();
      else invoker.close();
    };
    const pending = invoker.invoke({
      request: { name: "read-image", args: { path: "shot.png" } },
      run: runner, signal: controller.signal, now: await runtime.readClock(), recheck: () => true,
    });
    await expect(pending).rejects.toMatchObject({ code: stop === "cancel" ? "CANCELLED" : "TOOL_OBSERVATION_LATE" });
    expect(runtime.resources.publishedBytes).toBe(0);
    expect(stageId).toBeTruthy();
    await expect(intake.read({ stageId, offset: 0, length: 1 })).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  });
});

/**
 * 真实 Node Host + 本机假模型：模型这一轮调 `read-image`，**下一轮请求里真的带着那张图的字节**。
 */
describe("模型调 read-image 之后，下一轮真的看得到那张图", () => {
  async function loop(
    protocol: "anthropic-compatible" | "openai-compatible", path: string,
    options: { host?: PrologueHost; pack?: ScenarioPack; config?: ModuleConfig; shot?: Buffer } = {},
  ) {
    const at = mkdtempSync(join(tmpdir(), "img-loop-"));
    closers.push(() => rmSync(at, { recursive: true, force: true }));
    writeFileSync(join(at, "shot.png"), options.shot ?? PNG);
    writeFileSync(join(at, "photo.jpg"), JPEG);
    const bodies: string[] = [];
    const server = createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      bodies.push(body);
      response.writeHead(200, { "content-type": "text/event-stream" });
      const first = bodies.length === 1;
      if (protocol === "anthropic-compatible") {
        const frames = first
          ? [
              { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "read-image", input: { path } } },
              { type: "message_delta", delta: { stop_reason: "tool_use" } },
              { type: "message_stop" },
            ]
          : [
              { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "a tiny image" } },
              { type: "message_delta", delta: { stop_reason: "end_turn" } },
              { type: "message_stop" },
            ];
        response.end(frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""));
        return;
      }
      const frames = first
        ? [
            { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "read-image", arguments: JSON.stringify({ path }) } }] }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
          ]
        : [
            { choices: [{ index: 0, delta: { content: "a tiny image" }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
          ];
      response.end(`${frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("")}data: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const port = (server.address() as { port: number }).port;
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: options.host ?? testNodeHost(),
      ...(options.config && { config: options.config }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const credentialRef = (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const grant = await runtime.workspace.authorize({ path: at });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(options.pack && { pack: options.pack }),
      rootRef: grant.ref,
      start: {
        protocol,
        endpoint: protocol === "anthropic-compatible"
          ? `http://127.0.0.1:${String(port)}/v1/messages`
          : `http://127.0.0.1:${String(port)}/v1/chat/completions`,
        model: "local-model",
        credentialRef,
        messages: [{ role: "user", text: `what is in ${path}?` }],
      },
      agent: { idempotencyKey: `read-image-${protocol}-${path}`, mode: "build" },
    });
    const events: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event: ModelEvent) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    const readStandalone = (path: string) => {
      const registration = runtime.systemTools.find(tool => tool.name === "read-image")!.registration;
      return runtime.createSystemToolRunner(grant.ref)({ registration, args: { path } });
    };
    return { events, bodies, runtime, readStandalone };
  }

  it.each(["anthropic-compatible", "openai-compatible"] as const)(
    "sends a complete PNG over four million bytes on %s", async protocol => {
      const shot = largePng();
      const { events, bodies } = await loop(protocol, "shot.png", {
        shot,
        ...(protocol === "openai-compatible" && {
          pack: { id: "pictures", config: { tool: { maxImageBytes: 1024 } } },
          config: { tool: { maxImageBytes: Infinity } },
        }),
      });
      expect(events.find(event => event.type === "tool-result")).toMatchObject({ outcome: "returned" });
      expect(events.at(-1)?.type).toBe("completed");
      expect(bodies).toHaveLength(2);
      expect(occurrences(bodies[1]!, shot.toString("base64"))).toBe(1);
      expect(JSON.stringify(events).includes(shot.toString("base64"))).toBe(false);
    });

  it("uses an explicit per-image budget from a scene only for that scene", async () => {
    const { events, readStandalone } = await loop("anthropic-compatible", "shot.png", {
      pack: { id: "pictures", config: { tool: { maxImageBytes: PNG.length - 1 } } },
    });
    expect(events.find(event => event.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_LIMIT_EXCEEDED" });
    expect(attached(await readStandalone("shot.png")).imageRef).toBeDefined();
  });

  it.each(["maxItemBytes", "maxBatchBytes"] as const)("场景包的 %s 在发图前生效，独立工具仍可读同一张图", async (key) => {
    const host = testNodeHost();
    const publish = vi.spyOn(host.intake!, "publish");
    const pack = { id: "image-limits", config: { resource: { intake: { [key]: PNG.length - 1 } } } };
    const { events, bodies, runtime, readStandalone } = await loop("anthropic-compatible", "shot.png", { pack, host });
    expect(events.find(event => event.type === "tool-result")).toMatchObject({
      name: "read-image", outcome: "failed", errorCode: "RESOURCE_LIMIT_EXCEEDED",
    });
    expect(publish).not.toHaveBeenCalled();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).not.toContain(PNG.toString("base64"));
    expect(bodies[1]).not.toContain('"type":"image"');

    const result = await readStandalone("shot.png");
    const stored = await runtime.resources.readChunk(attached(result).imageRef, 0, PNG.length);
    expect(Buffer.from(stored.bytes)).toEqual(PNG);
  });

  it("App 显式的单图限额优先于场景包，等于限额时发送完整图", async () => {
    const { events, bodies, readStandalone } = await loop("openai-compatible", "photo.jpg", {
      config: { resource: { intake: { maxItemBytes: JPEG.length } } },
      pack: { id: "image-limits", config: { resource: { intake: { maxItemBytes: JPEG.length - 1 } } } },
    });
    expect(events.find(event => event.type === "tool-result")).toMatchObject({ name: "read-image", outcome: "returned" });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain(`data:image/jpeg;base64,${JPEG.toString("base64")}`);
    await expect(readStandalone("shot.png")).rejects.toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
  });

  it("无暂存能力时也在发布引用前检查会话的字节限额", async () => {
    const { events, runtime, bodies } = await loop("anthropic-compatible", "shot.png", {
      host: withoutIntake(),
      pack: { id: "image-limits", config: { resource: { intake: { maxItemBytes: PNG.length - 1 } } } },
    });
    expect(events.find(event => event.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_LIMIT_EXCEEDED" });
    expect(runtime.resources.publishedBytes).toBe(0);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).not.toContain(PNG.toString("base64"));
  });

  const occurrences = (text: string, part: string): number => text.split(part).length - 1;

  it.each([
    ["shot.png", PNG, "image/png"],
    ["photo.jpg", JPEG, "image/jpeg"],
  ] as const)("Anthropic 线：%s 的字节在这一条 tool_result 的 image 块里，恰好一份", async (path, bytes, mediaType) => {
    const { events, bodies } = await loop("anthropic-compatible", path);
    const end = events.at(-1);
    expect(end?.type === "failed" ? end.error.code : end?.type).toBe("completed");
    expect(bodies).toHaveLength(2);
    const second = bodies[1]!;
    const encoded = bytes.toString("base64");
    expect(second).not.toContain("PROLOGUE-ATTACHMENT-");
    expect(occurrences(second, encoded)).toBe(1);
    const sent = JSON.parse(second) as { messages: { role: string; content: unknown }[] };
    const result = sent.messages
      .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
      .find((block) => (block as { type?: string }).type === "tool_result") as { tool_use_id: string; content: unknown[] };
    expect(result.tool_use_id).toBe("t1");
    expect(result.content).toContainEqual({ type: "image", source: { type: "base64", media_type: mediaType, data: encoded } });
    // 事件账里只有引用和形状，没有字节。
    const observed = events.find((event) => event.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(observed.outcome).toBe("returned");
    expect(observed.text).not.toContain(encoded);
  }, 20_000);

  it.each([
    ["shot.png", PNG, "image/png"], ["photo.jpg", JPEG, "image/jpeg"],
  ] as const)("OpenAI 兼容线：%s 的原图紧跟本轮工具消息，只发一份", async (path, bytes, mediaType) => {
    const { events, bodies } = await loop("openai-compatible", path);
    const end = events.at(-1);
    expect(end?.type === "failed" ? end.error.code : end?.type).toBe("completed");
    expect(bodies).toHaveLength(2);
    const second = bodies[1]!;
    const url = `data:${mediaType};base64,${bytes.toString("base64")}`;
    expect(second).not.toContain("PROLOGUE-ATTACHMENT-");
    expect(occurrences(second, bytes.toString("base64"))).toBe(1);
    const sent = JSON.parse(second) as { messages: { role: string; content: unknown }[] };
    const toolAt = sent.messages.findIndex((message) => message.role === "tool");
    expect(typeof sent.messages[toolAt]?.content).toBe("string");
    expect(sent.messages[toolAt + 1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Image returned by tool call t1 (read-image):" },
        { type: "image_url", image_url: { url } },
      ],
    });
  }, 20_000);
});

/**
 * `readBytes` 的 `digest` 是**整份内容的身份**，不是这一块的。
 *
 * 换成这一块的话，同一个文件在不同 offset 下看着像不同文件——而
 * 「盘上那份有没有变过」正是靠它判的。
 */
describe("按字节读的摘要", () => {
  it("不同 offset 读回来的摘要是同一个", async () => {
    const at = mkdtempSync(join(tmpdir(), "digest-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = testNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    const head = await host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 0, length: 4 });
    const mid = await host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 8, length: 4 });
    expect(head.digest).toBe(mid.digest);
    // 而且两块的内容确实不同——摘要一样不是因为读到了同一段。
    expect([...head.bytes]).not.toEqual([...mid.bytes]);
    // 整份大小两次都一样。
    expect(head.totalBytes).toBe(mid.totalBytes);
    expect(head.totalBytes).toBe(PNG.byteLength);
  });

  it("越界读回空，不炸", async () => {
    const at = mkdtempSync(join(tmpdir(), "oob-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = testNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    const past = await host.readBytes({
      rootRef: grant.ref,
      path: "shot.png",
      offset: 99_999,
      length: 4,
    });
    expect(past.bytes.byteLength).toBe(0);
    // 越界也说得出整份多大——调用方靠它判读完没有。
    expect(past.totalBytes).toBe(PNG.byteLength);
  });

  it("长度必须是正数", async () => {
    const at = mkdtempSync(join(tmpdir(), "len-"));
    writeFileSync(join(at, "shot.png"), PNG);
    const host = testNodeHost();
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: at });
    await expect(
      host.readBytes({ rootRef: grant.ref, path: "shot.png", offset: 0, length: 0 }),
    ).rejects.toMatchObject({ code: "WORKSPACE_READ_FAILED" });
  });
});
