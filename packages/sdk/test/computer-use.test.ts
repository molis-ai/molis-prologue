import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type ObservationKind,
  type PrologueError,
  type Runtime,
  type SurfaceKind,
  type UiAction,
  type UiSurface,
} from "../src/index.js";
import { createMemoryHost, createMemorySurface, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { fixtureSurfaceTarget } from "./fixtures/surface-target.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 模型这一轮点一个工具。 */
function call(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        args,
      )}}}\n`,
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

/** 这台界面上真的发生过什么。**「动作次数为零」得数得出来。** */
interface Screen {
  acts: number;
  closed: number;
  done: UiAction[];
}

const screen = (): Screen => ({ acts: 0, closed: 0, done: [] });

function surface(
  over: Partial<{ kind: SurfaceKind; scope: () => string; screen: Screen }> = {},
): UiSurface {
  const seen = over.screen;
  const kind = over.kind ?? "browser";
  return {
    kind,
    identity: async () => "tab-1",
    scope: async () => (over.scope ?? (() => (kind === "browser" ? "https://example.com" : "com.example.Notes")))(),
    observe: async (what: ObservationKind) => new TextEncoder().encode(`<${what}/>`),
    perform: async (action: UiAction) => {
      if (seen !== undefined) {
        seen.acts += 1;
        seen.done.push(action);
      }
    },
    close: async () => {
      if (seen !== undefined) {
        seen.closed += 1;
      }
    },
  };
}

/** 一张压不小的 8 位 RGB PNG，用来撑过字节上限。 */
function noisyPng(width: number, height: number): Uint8Array {
  const raw = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width * 3; x += 1) raw[y * (width * 3 + 1) + 1 + x] = (x * 7919 + y * 104729 + ((x * y) ^ 0x5a)) % 251;
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.byteLength);
    out.writeUInt32BE(data.byteLength, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.byteLength);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/**
 * **Computer Use 是这台 Runtime 的一等能力，不是某个场景自带的产品面。**
 *
 * 这一组核的是那句话落在代码上的样子：`runtime.surfaces` 在公开入口上，
 * 闭集里有对应的三样工具，而「对谁动手」由这台 Runtime 的规则表判。
 */
describe("Runtime 上就有浏览器与桌面控制", () => {
  async function ready(rules: readonly unknown[] = [{ source: "user", effect: "allow", match: { what: "surface" } }]) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: rules as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
    return runtime;
  }

  it("**公开入口上挂得上、看得见、点得动**", async () => {
    const seen = screen();
    const runtime = await ready();
    const target = runtime.surfaces.attach(surface({ screen: seen }));
    expect(runtime.surfaces.list()).toHaveLength(1);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const observation = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: observation.ref,
      action: { what: "pointer", x: 1, y: 2, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.state).toBe("completed");
    expect(seen.acts).toBe(1);
    await runtime.shutdown();
  });

  it("**规则表在 Runtime 上，所以「别碰网银」写得出来**", async () => {
    /*
     * 这条就是把这一册接进装配根的**全部理由**：「对谁动手」归策略管，
     * 而规则表住在 Runtime 上。接线留给场景的话，每个场景得各自接一条
     * 副作用链。
     */
    const runtime = await ready([
      { source: "user", effect: "allow", match: { what: "surface" } },
      // **只拦点击那一根轴**：看还看得了，动不了。下面一条测另一根。
      { source: "user", effect: "deny", match: { what: "surface", scope: "https://bank.example", action: "pointer" } },
    ]);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const outcomeOn = async (scope: string) => {
      const target = runtime.surfaces.attach(surface({ scope: () => scope }));
      const observation = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
      const proposal = await runtime.surfaces.prepare({
        observationRef: observation.ref,
        action: { what: "pointer", x: 1, y: 2, button: "left", clicks: 1 },
        now: await runtime.readClock(),
        nowMs,
      });
      return proposal.decision.outcome;
    };
    expect(await outcomeOn("https://example.com")).toBe("allow");
    expect(await outcomeOn("https://bank.example")).toBe("deny");
    await runtime.shutdown();
  });

  it("**「别看密码管理器」也写得出来，而且字节没被截下来**", async () => {
    /*
     * **看得见和动得了是两根轴。** 只 gate 动作的话，规则写得出「别点
     * 密码管理器」，写不出「别看」——而看一眼就已经把那一屏收进资源
     * 库了。Codex 那边的 `access` 管的就是这一根。
     */
    let looks = 0;
    const runtime = await ready([
      { source: "user", effect: "allow", match: { what: "surface" } },
      { source: "user", effect: "deny", match: { what: "surface", scope: "com.acme.Vault" } },
    ]);
    const target = runtime.surfaces.attach({
      ...surface({ kind: "desktop", scope: () => "com.acme.Vault" }),
      observe: async () => {
        looks += 1;
        return new TextEncoder().encode("secrets on screen");
      },
    });
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const refused = await failure(() =>
      runtime.surfaces.observe({ targetRef: target.ref, kind: "screenshot", nowMs }),
    );
    expect(refused.code).toBe("UI_OBSERVATION_DENIED");
    // **次数为零。** 先拿字节再问规则的话，那一屏已经截下来了。
    expect(looks).toBe(0);
    await runtime.shutdown();
  });

  it("**没装脱敏器：截图连拍都不拍**", async () => {
    /*
     * 和规则那道门同一个道理：**门要在拿字节之前**。排在后面的话那一屏
     * 已经拍下来了，拒绝只是「拍了但不给你」——而错误正文写的正是
     * 「nothing was captured」。
     */
    let looks = 0;
    const runtime = await ready();
    const target = runtime.surfaces.attach({
      ...surface({ kind: "desktop" }),
      observe: async () => {
        looks += 1;
        return new TextEncoder().encode("a whole screen");
      },
    });
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const refused = await failure(() =>
      runtime.surfaces.observe({ targetRef: target.ref, kind: "screenshot", nowMs }),
    );
    expect(refused.code).toBe("UI_OBSERVATION_DENIED");
    expect(looks).toBe(0);
    // 同一台上换成 DOM 仍然看得了——拦的是截图这一种，不是这台界面。
    await expect(runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs })).resolves.toBeDefined();
    expect(looks).toBe(1);
    await runtime.shutdown();
  });

  it("**一条规则都没写时照旧看得了**——观察不是副作用，拿不到默认拒绝那一档", async () => {
    /*
     * 判据和工具经纪人那边同一条：**「没有哪条规则提到它」是没意见，
     * 不是拒绝**。真按默认拒绝办，这一册在一条规则都没写的 Runtime 上
     * 连看都看不了，而那不是它原来的合同。
     */
    const runtime = await ready([]);
    const target = runtime.surfaces.attach(surface());
    const nowMs = (await runtime.readClock()).wallTimeMs;
    await expect(
      runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs }),
    ).resolves.toBeDefined();
    await runtime.shutdown();
  });

  it("**关掉 Runtime：挂着的界面被关上，而且再也够不着**", async () => {
    /*
     * 和队列那一条相反，理由也相反：队列是跨重启的账，关机不动它；一台
     * 开着的浏览器**跨不过这个进程**，不关就是留一个没人管的窗口。
     */
    const seen = screen();
    const runtime = await ready();
    runtime.surfaces.attach(surface({ screen: seen }));
    await runtime.shutdown();
    expect(seen.closed).toBe(1);
    expect(() => runtime.surfaces).toThrow();
  });

  it("**驱动自己炸了也不拦住关机**", async () => {
    const runtime = await ready();
    runtime.surfaces.attach({
      ...surface(),
      close: async () => {
        throw new Error("the driver already died");
      },
    });
    await expect(runtime.shutdown()).resolves.toBeDefined();
  });
});

/**
 * **模型够得着它。**
 *
 * 分册写着「系统工具入口在 Tool」——名字在闭集里、接线在装配根，两处
 * 都得有，缺哪一半模型都够不着。
 */
describe("闭集里的三样界面工具", () => {
  interface Bench {
    readonly runtime: Runtime;
    readonly stage: (turns: readonly { readonly frames: readonly string[] }[]) => void;
    readonly run: () => Promise<readonly string[]>;
  }

  async function bench(rules: readonly unknown[], config?: NonNullable<Parameters<typeof createRuntime>[0]["config"]>): Promise<Bench> {
    const turns: { readonly frames: readonly string[] }[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns } });
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: rules as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
      ...(config === undefined ? {} : { config }),
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    let seq = 0;
    return {
      runtime,
      stage(next) {
        turns.push(...next);
      },
      async run() {
        seq += 1;
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: grant.ref,
          start: {
            protocol: "anthropic-compatible",
            endpoint: "https://api.anthropic.com/v1/messages",
            model: "primary",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "drive the screen" }],
          },
          agent: { idempotencyKey: `ui-${String(seq)}-${Math.random()}`, mode: "build" },
        });
        const results: string[] = [];
        await new Promise<void>((resolve) => {
          run.subscribe((event: ModelEvent) => {
            if (event.type === "tool-result") {
              results.push(event.text);
            }
            if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
              resolve();
            }
          });
        });
        return results;
      },
    };
  }

  const ALLOW = [
    { source: "user", effect: "allow", match: { what: "tool" } },
    { source: "user", effect: "allow", match: { what: "surface" } },
  ] as const;

  it("**一台都没挂：照实说空的，不是一次失败**", async () => {
    const kit = await bench([...ALLOW]);
    kit.stage([call("t1", "surface-list", {}), say("nothing attached")]);
    const results = await kit.run();
    expect(results[0]).toContain("No browser page or desktop window is attached");
    await kit.runtime.shutdown();
  });

  it("**看一眼 → 点一下，两步都从模型这条路走得通**", async () => {
    const seen = screen();
    const kit = await bench([...ALLOW]);
    const target = kit.runtime.surfaces.attach(surface({ screen: seen }));
    /*
     * 观察先走一遍公开入口，**为的是拿到那个 id**：它是开跑之前谁也说
     * 不出来的（和板的 id 一样）。模型这一路的观察在下面一行仍然跑，
     * 回执里核的就是它。
     */
    const seenRef = await kit.runtime.surfaces.observe({
      targetRef: target.ref,
      kind: "dom",
      nowMs: (await kit.runtime.readClock()).wallTimeMs,
    });
    kit.stage([
      call("t1", "surface-observe", { target: target.ref.id, kind: "dom" }),
      call("t2", "surface-act", { observation: seenRef.ref.id, do: "pointer", x: 4, y: 5 }),
      say("clicked"),
    ]);
    const results = await kit.run();
    // **正文只回引用**——整棵 DOM 不进这一轮的消息。
    expect(results[0]).toContain("body: resource");
    expect(results[0]).toContain("fresh until");
    expect(results[1]).toContain("completed");
    expect(seen.acts).toBe(1);
    expect(seen.done[0]).toEqual({ what: "pointer", x: 4, y: 5, button: "left", clicks: 1 });
    await kit.runtime.shutdown();
  });

  it("**按 origin 的拒绝挡得住模型这条路**", async () => {
    /*
     * 工具那一层放行了（`what: "tool"`），拦住它的是**主人自己送进链的
     * 那一笔**——人看到的是「在 bank.example 点一下」，不是「一个叫
     * surface-act 的工具」。
     */
    const seen = screen();
    const kit = await bench([
      ...ALLOW,
      { source: "user", effect: "deny", match: { what: "surface", scope: "https://bank.example", action: "pointer" } },
    ]);
    const target = kit.runtime.surfaces.attach(
      surface({ screen: seen, scope: () => "https://bank.example" }),
    );
    const seenRef = await kit.runtime.surfaces.observe({
      targetRef: target.ref,
      kind: "dom",
      nowMs: (await kit.runtime.readClock()).wallTimeMs,
    });
    kit.stage([
      call("t1", "surface-act", { observation: seenRef.ref.id, do: "pointer", x: 4, y: 5 }),
      say("blocked"),
    ]);
    await kit.run();
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**要打的字落成资源，不散在意图里**", async () => {
    const seen = screen();
    const kit = await bench([...ALLOW]);
    const target = kit.runtime.surfaces.attach(surface({ screen: seen }));
    const seenRef = await kit.runtime.surfaces.observe({
      targetRef: target.ref,
      kind: "dom",
      nowMs: (await kit.runtime.readClock()).wallTimeMs,
    });
    kit.stage([
      call("t1", "surface-act", { observation: seenRef.ref.id, do: "text", text: "hello there" }),
      say("typed"),
    ]);
    await kit.run();
    const typed = seen.done[0];
    expect(typed?.what).toBe("text");
    // 动作里带的是**引用**，不是那一整段。
    expect(JSON.stringify(typed)).not.toContain("hello there");
    await kit.runtime.shutdown();
  });

  it("**一次打字的上限归 `config.tool.surface`**：超了当场失败、零动作（113-7 A-10）", async () => {
    const seen = screen();
    const kit = await bench([...ALLOW], { tool: { surface: { maxTextChars: 5 } } });
    const target = kit.runtime.surfaces.attach(surface({ screen: seen }));
    const seenRef = await kit.runtime.surfaces.observe({
      targetRef: target.ref,
      kind: "dom",
      nowMs: (await kit.runtime.readClock()).wallTimeMs,
    });
    kit.stage([
      call("t1", "surface-act", { observation: seenRef.ref.id, do: "text", text: "hello there" }),
      say("too long"),
    ]);
    const results = await kit.run();
    expect(results.join("\n")).toContain('"text" must be 1 to 5 characters');
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**认不出来的动作当场失败，不挑一个替它**", async () => {
    const kit = await bench([...ALLOW]);
    const target = kit.runtime.surfaces.attach(surface());
    const nowMs = (await kit.runtime.readClock()).wallTimeMs;
    const seenRef = await kit.runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    kit.stage([
      call("t1", "surface-act", { observation: seenRef.ref.id, do: "evaluate", text: "fetch('//evil')" }),
      say("no"),
    ]);
    const results = await kit.run();
    expect(results.join("\n")).toContain("not one of this runtime's interface actions");
    await kit.runtime.shutdown();
  });

  it("**没接执行器时报不可用，而不是从闭集里消失**", async () => {
    /*
     * 这一条守的是那句贯穿全篇的规矩：**未装配的形状是标记不可用，不是
     * 消失**。工具还在目录里——否则模型会以为这台 Runtime 根本不会看
     * 屏幕，然后去找别的路。
     */
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
    const names = runtime.systemTools.map((one) => one.name);
    expect(names).toContain("surface-list");
    expect(names).toContain("surface-observe");
    expect(names).toContain("surface-act");
    await runtime.shutdown();
  });

  it("**截图缩过：模型拿到倍数，知道坐标要乘回去**（113-7 D-46）", async () => {
    const turns: { readonly frames: readonly string[] }[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns } }),
      network: { model: true },
      preset: "local-agent",
      rules: [...ALLOW] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
      surfaces: { screenshots: "allow-raw" },
      config: { "ui-control": { observationTtlMs: 60_000, maxObservationBytes: 2_000 } },
    });
    const target = runtime.surfaces.attach({ ...surface(), observe: async () => noisyPng(64, 64) });
    turns.push(call("t1", "surface-observe", { target: target.ref.id, kind: "screenshot" }), say("seen"));
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "look" }] },
      agent: { idempotencyKey: "shrunk", mode: "build", toolNames: ["surface-observe"] },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event: ModelEvent) => {
        if (event.type === "tool-result") results.push(event.text);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    expect(results[0]).toMatch(/shrunk \d+x to fit; multiply coordinates read off it by \d+/u);
    await runtime.shutdown();
  });

  it.each(["看得了", "看不了", "没说", "说的时候出错", "没当场说，后来又出错", "存图的时候解绑了"])("截图附不附给模型，听驱动按来看的这一跑说（%s）；文字观察从不带图，说不出来也不丢这一眼", async (says) => {
    const turns: { readonly frames: readonly string[] }[] = [], probe: MemoryHostPrepareProbe = {}, png = noisyPng(8, 8), asked: object[] = [], seen: ModelEvent[] = [];
    let holding: () => Promise<void> = () => Promise.resolve();
    const host = createMemoryHost({ network: { model: true }, script: { turns } }, probe), kept = new Map<string, Uint8Array>();
    const intake = { holdBytes: async ({ stageId, bytes }: { stageId: string; bytes: Uint8Array }) => { await holding(); kept.set(stageId, bytes); return { stageId, byteLength: bytes.byteLength, digest: stageId, mediaType: "image/png" }; },
      read: async ({ stageId, offset }: { stageId: string; offset: number }) => ({ bytes: kept.get(stageId)!.subarray(offset), done: true }), destroy: async ({ stageIds }: { stageIds: readonly string[] }) => { for (const id of stageIds) kept.delete(id); } };
    const runtime = await createRuntime({
      app: APP, host: { ...host, intake: intake as unknown as NonNullable<typeof host.intake> }, network: { model: true }, preset: "local-agent",
      rules: [...ALLOW] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>, surfaces: { screenshots: "allow-raw" },
    });
    try {
      const target = runtime.surfaces.attach({ ...surface(), observe: async (kind) => kind === "screenshot" ? png : new TextEncoder().encode("words"), ...(says !== "没说" && { showsModel: (asking) => {
        asked.push(asking);
        if (says === "说的时候出错") throw new Error("which model?");
        if (says === "没当场说，后来又出错") return Promise.reject(new Error("which model?")) as unknown as boolean;
        return says !== "看不了";
      } }) });
      if (says === "存图的时候解绑了") holding = () => runtime.surfaces.detach(target.ref);
      turns.push(call("t1", "surface-observe", { target: target.ref.id, kind: "dom" }), call("t2", "surface-observe", { target: target.ref.id, kind: "screenshot" }), say("seen"));
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } }), session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({
        session,
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "look" }] },
        agent: { idempotencyKey: "pictured", mode: "build", toolNames: ["surface-observe"] },
      });
      await new Promise<void>((resolve) => { run.subscribe((event: ModelEvent) => { seen.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }); });
      expect(probe.bodies!.map((body) => body.includes('"type":"image"'))).toEqual([false, false, says === "看得了"]);
      expect(probe.bodies![2]!.includes("If a picture is attached to this result")).toBe(says === "看得了");
      expect(seen.findLast((event) => event.type === "tool-result")).toMatchObject(says === "存图的时候解绑了" ? { outcome: "failed", errorCode: "UI_TARGET_UNAVAILABLE" } : { outcome: "returned", text: expect.stringContaining("body: resource") as string });
      expect(asked).toEqual(says === "没说" ? [] : [{ session: session.ref.id, run: run.ref.id }]);
      expect(JSON.stringify(seen)).not.toContain(Buffer.from(png).toString("base64").slice(0, 40));
      expect(kept.size).toBe(says === "看得了" ? 1 : 0);
    } finally { await runtime.shutdown(); }
  });

  it("脚本里截的图不发给模型，界面收走之后，脚本自己的长结果照样翻得到", async () => {
    const turns: { readonly frames: readonly string[] }[] = [], png = noisyPng(8, 8), seen: ModelEvent[] = [], long = `BEGIN ${"x".repeat(60_000)} END`;
    const runtime = await createRuntime({
      app: APP, host: createMemoryHost({ network: { model: true }, script: { turns }, files: { "long.txt": long } } as never), network: { model: true }, preset: "local-agent",
      rules: [...ALLOW] as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>, surfaces: { screenshots: "allow-raw" },
    });
    try {
      const target = runtime.surfaces.attach({ ...surface(), observe: async () => png, showsModel: () => true });
      turns.push(call("t1", "run-script", { steps: [{ id: "look", call: "surface-observe", args: { target: { literal: target.ref.id }, kind: { literal: "screenshot" } } }, { id: "long", call: "read", args: { path: { literal: "long.txt" } } }] }), say("seen"));
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } }), { ref: rootRef } = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create(), start = (text: string) => ({ protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user" as const, text }] });
      const over = async (key: string) => {
        const { run } = await runtime.startAgentRun({ session, rootRef, start: start(key), history: "session", agent: { idempotencyKey: key, mode: "build", toolNames: ["surface-observe", "read", "run-script", "read-resource"] } });
        await new Promise<void>((resolve) => { run.subscribe((event: ModelEvent) => { seen.push(event); if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }); });
      };
      await over("look");
      const stored = seen.flatMap((event) => event.type === "tool-result" && event.resourceRef ? [event.resourceRef.id] : [])[0]!;
      await runtime.surfaces.detach(target.ref);
      turns.push(call("t2", "read-resource", { resource: stored, offset: 0 }), say("read"));
      await over("again");
      expect(seen.findLast((event) => event.type === "tool-result")).toMatchObject({ name: "read-resource", outcome: "returned" });
    } finally { await runtime.shutdown(); }
  });

  it("**没挂目标时观察明确失败**", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    expect(
      (
        await failure(() =>
          runtime.surfaces.observe({
            targetRef: { kind: "ui-target", id: "nope", revision: 1 },
            kind: "dom",
            nowMs: 0,
          }),
        )
      ).code,
    ).toBe("UI_TARGET_UNAVAILABLE");
    await runtime.shutdown();
  });
});

/**
 * **消费 App 那条路：拿假界面把整条链走一遍。**
 *
 * 这一组不是又测一遍上面测过的东西——它测的是**那份窄口真的实现得
 * 出来**。一份没人实现过的合同看起来总是对的；`scope()` 和
 * `identity()` 分成两个口这件事，直到真写一遍才知道驱动那侧说不说
 * 得清。
 */
describe("拿测试替身把 Computer Use 用起来", () => {
  async function ready(rules: readonly unknown[] = [{ source: "user", effect: "allow", match: { what: "surface" } }]) {
    return createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: rules as NonNullable<Parameters<typeof createRuntime>[0]["rules"]>,
    });
  }

  it("**看一眼 → 点一下，用的是公开导出的那台假界面**", async () => {
    const runtime = await ready();
    const fake = createMemorySurface({ scope: "https://shop.test" });
    const target = runtime.surfaces.attach(fake);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 3, y: 4, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    expect(proposal.effect.proposal.subject).toEqual({
      what: "surface",
      surface: "browser",
      scope: "https://shop.test",
      action: "pointer",
    });
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.state).toBe("completed");
    expect(fake.acts()).toBe(1);
    expect(fake.looks()).toBe(1);
    await runtime.shutdown();
  });

  it("**跳走之后那一笔就不作数了**——假界面的 `goTo` 把两条路一起测掉", async () => {
    /*
     * 真实驱动里跳站一定既换身份又换 scope，所以假驱动默认也两样一起
     * 换。**固定身份更好写，但那台假驱动会纵容真机上过不了的测试。**
     */
    const runtime = await ready();
    const fake = createMemorySurface({ scope: "https://shop.test" });
    const target = runtime.surfaces.attach(fake);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 3, y: 4, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    fake.goTo("https://bank.test");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.state).not.toBe("completed");
    expect(receipt.actions).toBe(0);
    expect(fake.acts()).toBe(0);
    await runtime.shutdown();
  });

  it("**`goTo` 把身份和 scope 一起换**——真实驱动里跳站两样都会变", async () => {
    const fake = createMemorySurface({ scope: "https://shop.test" });
    const before = await fake.identity();
    fake.goTo("https://bank.test");
    expect(await fake.scope()).toBe("https://bank.test");
    // **身份也变了。** 固定一个不变的身份更好写，但那台假驱动会让
    // 「观察旧了就不得再点」在测试里永远是绿的。
    expect(await fake.identity()).not.toBe(before);
  });

  it("**明写固定身份就是「一台懒驱动」——而这正是 scope 要单独再核的理由**", async () => {
    /*
     * 身份是驱动自己定义的不透明串。一台拿标签页 id 当身份的驱动在
     * 跳站之后**照样对得上**——这一条把那台驱动摆出来，并核到即便
     * 身份没变，那一笔也不作数。
     */
    const runtime = await ready();
    const lazy = createMemorySurface({ scope: "https://shop.test", identity: "tab-7" });
    const target = runtime.surfaces.attach(lazy);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    lazy.goTo("https://bank.test");
    // 身份**真的没变**——所以拦住它的只可能是 scope 那一核。
    expect(await lazy.identity()).toBe("tab-7");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.actions).toBe(0);
    expect(lazy.acts()).toBe(0);
    await runtime.shutdown();
  });

  it("**同一家里翻一页：scope 不变，身份变**——这才是身份单独存在的理由", async () => {
    /*
     * `?page=1` 和 `?page=2` 是同一个 origin。只有 scope 的话这两页
     * 算同一页，而按坐标的点击在翻页之后点到的是**另一行**。
     */
    const runtime = await ready();
    const fake = createMemorySurface({ scope: "https://shop.test" });
    const target = runtime.surfaces.attach(fake);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    fake.goTo();
    // 还在同一家——**规则那一核过得去**，拦住它的是身份那一核。
    expect(await fake.scope()).toBe("https://shop.test");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.actions).toBe(0);
    expect(fake.acts()).toBe(0);
    await runtime.shutdown();
  });

  it("**假界面不比真驱动宽：关掉之后它自己也不动**", async () => {
    /*
     * 替身比真东西宽的话，消费者会写出在真机上过不了的测试——**而那比
     * 没有测试更坏**。链那一侧已经拦住了，这里核的是驱动这一侧也拦。
     */
    const fake = createMemorySurface();
    const target = await fixtureSurfaceTarget(fake);
    await fake.close();
    await expect(fake.perform({ what: "wait", ms: 1 }, target)).rejects.toThrow();
    expect(fake.acts()).toBe(0);
  });
});
