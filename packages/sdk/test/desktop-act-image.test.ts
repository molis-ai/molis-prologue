import { appendFileSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { historyToWire, toolResultRecord } from "../src/agent/core/compaction-history.js";
import { NodeIntake, spliceAttachments } from "../src/host/plugin/node-intake.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";
import { mintRef } from "../src/kernel/core/index.js";
import { buildAnthropicCompatibleBody } from "../src/model/plugin/anthropic-compatible.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import type { WireMessage } from "../src/model/core/types.js";
import {
  createRuntime,
  type ModelEvent,
  type PolicyRule,
  type PrologueError,
  type UiAction,
  type UiSurface,
} from "../src/index.js";
import { createMemoryHost, createMemorySurface, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const TEXTEDIT = "com.apple.TextEdit";
const ALLOW: readonly PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "surface" } }];
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const WEBP = Uint8Array.from([...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);
const GIF = Uint8Array.from([...new TextEncoder().encode("GIF89a"), 1, 0, 1, 0]);

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

function desk(picture?: Uint8Array): { surface: UiSurface; done: UiAction[] } {
  const done: UiAction[] = [];
  return {
    done,
    surface: {
      kind: "desktop",
      identity: async () => "window-1",
      scope: async () => TEXTEDIT,
      observe: async () => new TextEncoder().encode("{}"),
      perform: async (action) => {
        done.push(action);
        return picture === undefined ? undefined : { image: picture };
      },
      close: async () => undefined,
      readiness: async () => "ready",
    },
  };
}

async function withTools() {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    surfaces: { screenshots: "allow-raw" },
    rules: ALLOW,
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const runner = runtime.createSystemToolRunner(grant.ref);
  const tool = (name: string) => runtime.systemTools.find((one) => one.name === name)!.registration;
  return { runtime, runner, tool };
}

function call(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

async function agentRun(picture: Uint8Array | undefined, args: Record<string, unknown>, maxImageBytes?: number) {
  const turns: { readonly frames: readonly string[] }[] = [];
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { turns } }, probe);
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    ...(maxImageBytes === undefined ? {} : { config: { tool: { maxImageBytes } } }),
    posture: { sandbox: "workspace-write" },
    surfaces: { screenshots: "allow-raw" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, ...ALLOW],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const held = desk(picture);
  const target = runtime.surfaces.attach(held.surface);
  const seen = await runtime.surfaces.observe({
    targetRef: target.ref,
    kind: "window-metadata",
    nowMs: (await runtime.readClock()).wallTimeMs,
  });
  turns.push(
    call("t1", "surface-act", { observation: seen.ref.id, ...args }),
    say("done"),
  );
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "work in TextEdit" }],
    },
    agent: { idempotencyKey: `desk-image-${Math.random()}`, mode: "build" },
  });
  const events: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event: ModelEvent) => {
      events.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  return { runtime, probe, events, done: held.done };
}

function decode(body: Uint8Array): {
  messages: { role: string; content: unknown }[];
} {
  return JSON.parse(new TextDecoder().decode(body)) as { messages: { role: string; content: unknown }[] };
}

describe("树不够时的一张窗口图", () => {
  it("回执带上这一张图；没有图时回执里没有", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      surfaces: { screenshots: "allow-raw" },
      rules: ALLOW,
    });
    const pictured = desk(PNG);
    const plain = desk();
    const picturedTarget = runtime.surfaces.attach(pictured.surface);
    const plainTarget = runtime.surfaces.attach(plain.surface);
    const act = async (targetRef: typeof picturedTarget.ref) => {
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const seen = await runtime.surfaces.observe({ targetRef, kind: "window-metadata", nowMs });
      const proposal = await runtime.surfaces.prepare({
        observationRef: seen.ref,
        action: { what: "pointer", x: 3, y: 4, button: "left", clicks: 1 },
        now: await runtime.readClock(),
        nowMs,
      });
      return runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    };
    const withPicture = await act(picturedTarget.ref);
    const without = await act(plainTarget.ref);
    expect(withPicture.modelImage).toEqual(PNG);
    expect(without.modelImage).toBeUndefined();
    await runtime.shutdown();
  });

  it("节点标识原样到达驱动，摘要不把 0,0 当成落点", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), rules: ALLOW });
    const held = desk();
    const target = runtime.surfaces.attach(held.surface);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const action: UiAction = { what: "pointer", x: 0, y: 0, button: "left", clicks: 1, node: "ax-7" };
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action,
      now: await runtime.readClock(),
      nowMs,
    });
    expect(proposal.effect.proposal.summary).toContain("click node ax-7");
    expect(proposal.effect.proposal.summary).not.toContain("at 0,0");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.state).toBe("completed");
    expect(held.done[0]).toEqual(action);
    await runtime.shutdown();
  });

  it("非法节点被拒；有节点且不给坐标也能点", async () => {
    const { runtime, runner, tool } = await withTools();
    const held = desk();
    const target = runtime.surfaces.attach(held.surface);
    const registration = tool("surface-act");
    const observation = (
      await runtime.surfaces.observe({
        targetRef: target.ref,
        kind: "window-metadata",
        nowMs: (await runtime.readClock()).wallTimeMs,
      })
    ).ref.id;
    const bad = await failure(() => runner({ registration, args: { observation, do: "pointer", node: "has space" } }));
    expect(bad.code).toBe("TOOL_ARGUMENTS_INVALID");
    const produced = await runner({ registration, args: { observation, do: "pointer", node: "ax-7" } });
    expect(typeof produced).toBe("string");
    expect(produced).toContain("completed");
    expect(held.done[0]).toMatchObject({ what: "pointer", node: "ax-7", x: 0, y: 0 });
    await runtime.shutdown();
  });

  it("有图时工具结果是字加这一张图；不是图时仍是字", async () => {
    const { runtime, runner, tool } = await withTools();
    const pictured = desk(PNG);
    const target = runtime.surfaces.attach(pictured.surface);
    const registration = tool("surface-act");
    const observation = (
      await runtime.surfaces.observe({
        targetRef: target.ref,
        kind: "window-metadata",
        nowMs: (await runtime.readClock()).wallTimeMs,
      })
    ).ref.id;
    const produced = await runner({ registration, args: { observation, do: "pointer", x: 2, y: 3 } });
    expect(produced).toEqual({
      text: expect.stringContaining("The attached picture is this one target window"),
      image: PNG,
    });
    const memory = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
    const other = runtime.surfaces.attach(memory);
    const seen = (
      await runtime.surfaces.observe({
        targetRef: other.ref,
        kind: "window-metadata",
        nowMs: (await runtime.readClock()).wallTimeMs,
      })
    ).ref.id;
    const plain = await runner({ registration, args: { observation: seen, do: "pointer", x: 2, y: 3 } });
    expect(typeof plain).toBe("string");
    expect(plain).not.toContain("attached picture");
    await runtime.shutdown();
  });

  it("占位串只出现在这一条工具结果的图片字段里", () => {
    const image = { placeholder: "PROLOGUE-ATTACHMENT-nonce-0-END", mediaType: "image/png" as const };
    const transcript: readonly WireMessage[] = [
      { kind: "text", role: "user", text: "work in TextEdit" },
      {
        kind: "assistant-tools",
        text: "",
        calls: [{ id: "t1", name: "surface-act", input: { do: "pointer" } }],
      },
      {
        kind: "tool-result",
        callId: "t1",
        name: "surface-act",
        text: "completed; 1 action(s) performed",
        image,
      },
    ];
    const anthropic = decode(buildAnthropicCompatibleBody({ model: "m", messages: [], transcript }));
    const first = anthropic.messages[0];
    expect(first?.role).toBe("user");
    expect(first?.content).toBe("work in TextEdit");
    const raw = JSON.stringify(anthropic);
    expect(raw.split(image.placeholder).length - 1).toBe(1);
    expect(raw).toContain(`"data":"${image.placeholder}"`);
    expect(raw).not.toContain(`performed\\n${image.placeholder}`);

    const openai = decode(buildOpenAICompatibleBody({ model: "m", messages: [], transcript }));
    const user = openai.messages.find((message) => message.role === "user");
    expect(user?.content).toBe("work in TextEdit");
    const openaiRaw = JSON.stringify(openai);
    expect(openaiRaw.split(image.placeholder).length - 1).toBe(1);
    expect(openaiRaw).toContain(`data:image/png;base64,${image.placeholder}`);
    // Chat Completions 的工具消息只收文本：图紧跟在这串工具消息后面的一条用户消息里。
    const toolAt = openai.messages.findIndex((message) => message.role === "tool");
    expect(openai.messages[toolAt]?.content).toBe("completed; 1 action(s) performed");
    const follow = openai.messages[toolAt + 1] as { role: string; content: { type: string; text?: string; image_url?: { url: string } }[] };
    expect(follow.role).toBe("user");
    expect(follow.content).toEqual([
      { type: "text", text: "Image returned by tool call t1 (surface-act):" },
      { type: "image_url", image_url: { url: `data:image/png;base64,${image.placeholder}` } },
    ]);
  });

  it("OpenAI 线上：一轮里几次工具调用各带一张图，工具消息先连着发完，图再一起跟在后面", () => {
    const transcript: readonly WireMessage[] = [
      { kind: "text", role: "user", text: "look" },
      {
        kind: "assistant-tools",
        text: "",
        calls: [
          { id: "a", name: "read-image", input: { path: "a.png" } },
          { id: "b", name: "read", input: { path: "notes.txt" } },
          { id: "c", name: "read-image", input: { path: "c.jpg" } },
        ],
      },
      { kind: "tool-result", callId: "a", name: "read-image", text: "image A", image: { placeholder: "PA-0-END", mediaType: "image/png" } },
      { kind: "tool-result", callId: "b", name: "read", text: "notes" },
      { kind: "tool-result", callId: "c", name: "read-image", text: "image C", image: { placeholder: "PC-1-END", mediaType: "image/jpeg" } },
      { kind: "text", role: "user", text: "and now?" },
    ];
    const sent = decode(buildOpenAICompatibleBody({ model: "m", messages: [], transcript })).messages;
    expect(sent.map((message) => message.role)).toEqual(["user", "assistant", "tool", "tool", "tool", "user", "user"]);
    expect(sent.slice(2, 5).map((message) => message.content)).toEqual(["image A", "notes", "image C"]);
    expect(sent[5]?.content).toEqual([
      { type: "text", text: "Image returned by tool call a (read-image):" },
      { type: "image_url", image_url: { url: "data:image/png;base64,PA-0-END" } },
      { type: "text", text: "Image returned by tool call c (read-image):" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,PC-1-END" } },
    ]);
    expect(sent[6]?.content).toBe("and now?");
  });

  it("没有占位串时不把这一步的图悄悄丢掉", () => {
    const record = toolResultRecord({
      callId: "t1",
      name: "surface-act",
      text: "completed",
      rereadable: false,
      imageRef: mintRef("resource", "window-1"),
    });
    expect(() => historyToWire([record])).toThrow(/without sending a picture on every step/);
  });

  it("模型下一轮只在这一次工具结果里看到占位串，完整树则没有图", async () => {
    const pictured = await agentRun(PNG, { do: "pointer", node: "ax-7" });
    expect(pictured.events.at(-1)?.type).toBe("completed");
    expect(pictured.done[0]).toMatchObject({ what: "pointer", node: "ax-7" });
    const second = pictured.probe.bodies?.[1] ?? "";
    const placeholders = second.match(/PROLOGUE-ATTACHMENT-[A-Za-z0-9]+-\d+-END/g) ?? [];
    expect(placeholders).toHaveLength(1);
    const body = JSON.parse(second) as { messages: { role: string; content: unknown }[] };
    expect(body.messages[0]?.content).toBe("work in TextEdit");
    expect(second).toContain(`"data":"${placeholders[0]}"`);
    expect(second).not.toContain(Buffer.from(PNG).toString("base64"));
    await pictured.runtime.shutdown();

    const plain = await agentRun(undefined, { do: "pointer", x: 4, y: 5 });
    expect(plain.events.at(-1)?.type).toBe("completed");
    const plainSecond = plain.probe.bodies?.[1] ?? "";
    expect(plainSecond).not.toContain("PROLOGUE-ATTACHMENT-");
    expect(plainSecond).not.toContain('"type":"image"');
    await plain.runtime.shutdown();
  });

  it.each([
    ["JPEG", JPEG, "image/jpeg"],
    ["WebP", WEBP, "image/webp"],
  ] as const)("%s 窗口图照样发：下一轮请求里的图片字段带上它自己的类型", async (_label, bytes, mediaType) => {
    const pictured = await agentRun(bytes, { do: "pointer", node: "ax-7" });
    expect(pictured.events.at(-1)?.type).toBe("completed");
    const second = pictured.probe.bodies?.[1] ?? "";
    expect(second.match(/PROLOGUE-ATTACHMENT-[A-Za-z0-9]+-\d+-END/g) ?? []).toHaveLength(1);
    expect(second).toContain(`"media_type":"${mediaType}"`);
    expect(second).not.toContain('"media_type":"image/png"');
    await pictured.runtime.shutdown();
  });

  it("OpenAI 线上同样按图的类型写 data URL", () => {
    const transcript: readonly WireMessage[] = [
      { kind: "assistant-tools", text: "", calls: [{ id: "t1", name: "surface-act", input: { do: "pointer" } }] },
      { kind: "tool-result", callId: "t1", name: "surface-act", text: "completed", image: { placeholder: "P-0-END", mediaType: "image/jpeg" } },
    ];
    const raw = JSON.stringify(decode(buildOpenAICompatibleBody({ model: "m", messages: [], transcript })));
    expect(raw).toContain("data:image/jpeg;base64,P-0-END");
  });

  it.each([
    ["认不出的类型（GIF）", GIF, "not a PNG, JPEG or WebP image"],
    ["超过单图上限", Buffer.concat([PNG, Buffer.alloc(4_000_000)]), "over the 4000000-byte limit for one picture"],
  ] as const)("%s：这一轮不停，只发字，模型和事件账都看得见图没发、为什么", async (_label, bytes, why) => {
    const run = await agentRun(bytes, { do: "pointer", node: "ax-7" }, 4_000_000);
    expect(run.events.at(-1)?.type).toBe("completed");
    const result = run.events.find((event) => event.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
    expect(result.outcome).toBe("returned");
    expect(result.text).toMatch(/^\(window picture not sent: /);
    expect(result.text).toContain(why);
    expect(result.text).toContain("this step returns text only");
    const second = run.probe.bodies?.[1] ?? "";
    expect(second).toContain("window picture not sent");
    expect(second).not.toContain("PROLOGUE-ATTACHMENT-");
    expect(second).not.toContain('"type":"image"');
    await run.runtime.shutdown();
  });

  it.each(["local_write", "read"] as const)("reports real picture store I/O failure after %s without losing the operation", async effectKind => {
    const root = mkdtempSync(join(tmpdir(), "prologue-picture-io-"));
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "tool", name: "picture" } }] });
    try {
      writeFileSync(join(root, "intake"), "unavailable");
      const operation = join(root, "operation.txt");
      runtime.tools.register({ name: "picture", description: "Return one frame", effectKind,
        parameters: { type: "object", properties: {} }, timeoutMs: 5_000 });
      const invoker = runtime.createToolInvoker();
      const now = await runtime.readClock();
      const before = runtime.resources.publishedBytes;
      const issue = () => invoker.invoke({ request: { name: "picture", args: {}, idempotencyKey: "frame-one" },
        now, recheck: () => true, run: async () => {
          if (effectKind === "local_write") appendFileSync(operation, "done");
          return { text: "frame receipt", image: PNG };
        } });
      if (effectKind === "local_write") {
        const result = await issue();
        expect(result.storageError).toBe("RESOURCE_INTAKE_DENIED");
        expect(result.text).toContain("frame receipt");
        expect(result.text).toContain("image not attached");
        expect(result.text).not.toContain(root);
        expect(result.imageRef).toBeUndefined();
        expect(await issue()).toEqual(result);
        expect(readFileSync(operation, "utf8")).toBe("done");
      } else {
        await expect(issue()).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
      }
      expect(runtime.resources.publishedBytes).toBe(before);
    } finally {
      await runtime.shutdown();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(["close", "cancel-read", "cancel-write"] as const)("%s while Node holds a screenshot destroys it without publishing", async (stop) => {
    const root = mkdtempSync(join(tmpdir(), "prologue-window-close-"));
    const host = createNodeHost({ storageRoot: root });
    const intake = host.intake!;
    const hold = intake.holdBytes.bind(intake);
    const held = Promise.withResolvers<string>();
    const release = Promise.withResolvers<void>();
    vi.spyOn(intake, "holdBytes").mockImplementation(async (input) => {
      const receipt = await hold(input);
      held.resolve(input.stageId);
      await release.promise;
      return receipt;
    });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool", name: "picture" } }] });
    try {
      runtime.tools.register({ name: "picture", description: "Return one frame", effectKind: stop === "cancel-write" ? "local_write" : "read",
        parameters: { type: "object", properties: {} }, timeoutMs: 5_000 });
      const invoker = runtime.createToolInvoker();
      const now = await runtime.readClock();
      const before = runtime.resources.publishedBytes;
      const cancel = new AbortController();
      const pending = invoker.invoke({ request: { name: "picture", args: {} }, signal: cancel.signal,
        now, recheck: () => true, run: async () => ({ text: "frame receipt", image: PNG }) });
      const stageId = await held.promise;
      const read = () => intake.read({ stageId, offset: 0, length: PNG.byteLength });
      expect((await read()).bytes).toEqual(PNG);
      if (stop === "close") invoker.close();
      else cancel.abort();
      release.resolve();
      if (stop === "cancel-write") {
        await expect(pending).resolves.toMatchObject({ text: "frame receipt", resourceRef: undefined });
        expect((await pending).imageRef).toBeUndefined();
      } else {
        await expect(pending).rejects.toMatchObject({ code: stop === "close" ? "TOOL_OBSERVATION_LATE" : "CANCELLED" });
      }
      expect(runtime.resources.publishedBytes).toBe(before);
      await expect(read()).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
    } finally {
      release.resolve();
      await runtime.shutdown();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("Host 在派出时把占位串换成这一张图，而且只换一次", async () => {
    const root = mkdtempSync(join(tmpdir(), "prologue-window-"));
    try {
      const intake = new NodeIntake(new NodeWorkspace(), root);
      await intake.holdBytes({ stageId: "window-1", bytes: PNG });
      const placeholder = "PROLOGUE-ATTACHMENT-nonce-0-END";
      const body = new TextEncoder().encode(JSON.stringify({
        messages: [{
          role: "user",
          content: [{
            type: "tool_result",
            content: [
              { type: "text", text: "completed" },
              { type: "image", source: { type: "base64", data: placeholder } },
            ],
          }],
        }],
      }));
      const spliced = new TextDecoder().decode(await spliceAttachments(body, [{ placeholder, stageId: "window-1" }], intake));
      const encoded = Buffer.from(PNG).toString("base64");
      expect(spliced).not.toContain(placeholder);
      expect(spliced.split(encoded).length - 1).toBe(1);
      const twice = new TextEncoder().encode(placeholder + placeholder);
      const refused = await failure(() => spliceAttachments(twice, [{ placeholder, stageId: "window-1" }], intake));
      expect(refused.code).toBe("MODEL_NETWORK_FAILED");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
