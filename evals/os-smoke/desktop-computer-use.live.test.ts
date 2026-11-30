import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, type TestContext } from "vitest";
import { createRuntime, DESKTOP_NO_APP_SCOPE, surfaceRefusalOf, type PolicyRule, type PrologueError, type Runtime, type UiReadiness, type ExactRef, type ObservationKind } from "../../packages/sdk/src/index.js";
import { assertScope } from "../../packages/sdk/src/ui-control/core/index.js";
import { createMemoryHost } from "../../packages/sdk/src/testing/api/index.js";
import {
  appProbe,
  createMacDesktopSurface,
  macDesktopAvailable,
  resolveApplication,
  textEditProbe,
  type MacDesktopSurface,
} from "./fixtures/macos-desktop-surface.js";
import { fixtureSurfaceTarget } from "../../packages/sdk/test/fixtures/surface-target.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const TEXTEDIT = "com.apple.TextEdit";
const NOTES = "com.apple.Notes";
/** 往屏幕上真的注入事件时用的那个应用：**没有文档、不存人的任何东西**，开了自己关。 */
const CALCULATOR = "com.apple.calculator";
const ALLOW: readonly PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "surface" } }];
const ASK_ACTIONS: PolicyRule = {
  source: "user",
  effect: "ask",
  kinds: ["local_write", "external_send"],
  match: { what: "surface" },
};

const available = macDesktopAvailable();

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 一行证据，跑完从输出里收。 */
const evidence = (what: string, detail: Record<string, unknown>): void => {
  console.log(`[desktop-live] ${what} ${JSON.stringify(detail)}`);
};

/**
 * **真的 macOS 桌面，把整条链跑一遍。**
 *
 * 和 Chrome 那一组同一个问题：那份窄口在真东西上站得住吗？只是这一次「真东西」是人正在用的
 * 这台电脑，所以驱动比合同还保守（只碰 TextEdit、每个事件之前都核人在不在、不存盘、自己开的
 * 自己关），而且凡是要往屏幕上注入事件的那几条，**都先等人把电脑空出来**——等不到就照实写
 * 「没跑」，不硬跑。
 */
describe.skipIf(!available.ok)("真实 macOS 桌面上的 Computer Use", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const one of cleanups.splice(0).reverse()) {
      await one().catch(() => undefined);
    }
  });

  async function bench(
    rules: readonly PolicyRule[],
    initialApp?: string,
    allowApps?: readonly string[],
  ): Promise<{ runtime: Runtime; desk: MacDesktopSurface }> {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules,
      surfaces: { screenshots: "allow-raw" },
    });
    const desk = createMacDesktopSurface({
      ...(initialApp === undefined ? {} : { initialApp }),
      ...(allowApps === undefined ? {} : { allowApps }),
      resolveText: async (ref) => {
        const handle = runtime.resources.inspect(ref);
        const chunk = await runtime.resources.readChunk(ref, 0, handle?.byteLength ?? 0);
        return new TextDecoder().decode(chunk.bytes);
      },
    });
    cleanups.push(async () => {
      await runtime.shutdown();
      await desk.stop();
    });
    return { runtime, desk };
  }

  /**
   * **等人把电脑空出来。** 有界：等不到就跳过并照实说为什么——硬跑就是跟人抢鼠标。
   */
  async function untilReady(ctx: TestContext, desk: MacDesktopSurface, maxMs = 120_000): Promise<void> {
    const deadline = Date.now() + maxMs;
    let last: UiReadiness = "driver-unavailable";
    while (Date.now() < deadline) {
      last = await desk.readiness!();
      if (last === "ready" || last === "driver-unavailable" || last === "outside-target") break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (last !== "ready") {
      evidence("not-run", { why: last, waitedMs: maxMs - Math.max(0, deadline - Date.now()) });
      ctx.skip(`not run: the desktop answered ${last}`);
    }
  }

  // A9：就绪检查与观察之间，人可能重新操作。只重试尚未产生动作的观察，保留有界等待。
  async function observeWhenReady(ctx: TestContext, runtime: Runtime, desk: MacDesktopSurface, targetRef: ExactRef<"ui-target">, kind: ObservationKind = "window-metadata") {
    const deadline = Date.now() + 120_000;
    for (;;) {
      await untilReady(ctx, desk, Math.max(0, deadline - Date.now()));
      try {
        return await runtime.surfaces.observe({ targetRef, kind, nowMs: (await runtime.readClock()).wallTimeMs });
      } catch (error) {
        if (surfaceRefusalOf(error)?.reason !== "person-present") throw error;
        if (Date.now() >= deadline) ctx.skip("not run: the person is using the desktop");
      }
    }
  }

  it("**scope 就是系统自己报的 bundle id**：形状核过得去，大小写变体解析出来不相等（驱动于是拒），而且问一声不启动应用", async () => {
    const plist = execFileSync("/usr/bin/defaults", ["read", "/System/Applications/TextEdit.app/Contents/Info", "CFBundleIdentifier"], {
      encoding: "utf8",
    }).trim();
    const probe = textEditProbe();
    cleanups.push(() => probe.cleanUp());
    const runningBefore = await probe.running();
    expect(plist).toBe(TEXTEDIT);
    expect(assertScope("desktop", plist)).toBe(TEXTEDIT);
    expect(await resolveApplication(TEXTEDIT)).toBe(plist);
    // LaunchServices 认大小写变体，**而且解析回规范那一个**——驱动比对的正是这两个不相等。
    expect(await resolveApplication("com.apple.textedit")).toBe(plist);
    expect(await resolveApplication("com.example.no-such-app")).toBeNull();
    expect(await probe.running()).toBe(runningBefore);
    evidence("bundle-id", { plist, runningBefore, runningAfter: await probe.running() });
  }, 60_000);

  it("**真实的会话状态是什么，观察就照什么办**：不能用时一个字节都不拿，理由照实", async () => {
    // 不给目标应用：就绪时看到的只有「没有目标」，不读人任何一个窗口。
    const { runtime, desk } = await bench(ALLOW);
    const state = await desk.state();
    const readiness = await desk.readiness!();
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    if (readiness === "ready") {
      const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
      expect(seen.kind).toBe("window-metadata");
      expect(desk.captures()).toBe(1);
    } else {
      const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs }));
      expect(surfaceRefusalOf(refused)?.reason).toBe(readiness);
      expect(desk.captures()).toBe(0);
    }
    evidence("session", { locked: state.locked, onConsole: state.onConsole, saver: state.saver, idleMs: state.idleMs, readiness, captures: desk.captures() });
  }, 60_000);

  it("**拒绝 TextEdit 的规则连看都拦得住**：不管人在不在，截图零次", async () => {
    const { runtime, desk } = await bench(
      [...ALLOW, { source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: TEXTEDIT } }],
      TEXTEDIT,
    );
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "screenshot", nowMs }));
    expect(refused.code).toBe("UI_OBSERVATION_DENIED");
    expect(desk.captures()).toBe(0);
    evidence("deny-observe", { code: refused.code, captures: desk.captures() });
  }, 60_000);

  it("**拒绝 TextEdit 的规则连「切进去」都拦得住**：零动作，TextEdit 没被启动、也没被换到前台", async (ctx) => {
    const probe = textEditProbe();
    cleanups.push(() => probe.cleanUp());
    // **驱动这一侧一个应用都不许切**：就算策略那道门坏了，也碰不到人正开着的 TextEdit。
    const { runtime, desk } = await bench(
      [...ALLOW, { source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: TEXTEDIT } }],
      undefined,
      [],
    );
    const runningBefore = await probe.running();
    const frontBefore = (await desk.state()).frontmost;
    const target = runtime.surfaces.attach(desk);
    const seen = await observeWhenReady(ctx, runtime, desk, target.ref);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: TEXTEDIT }, now: await runtime.readClock(), nowMs });
    expect(proposal.effect.proposal.subject).toEqual({ what: "surface", surface: "desktop", scope: TEXTEDIT, action: "app" });
    expect(proposal.decision.outcome).toBe("deny");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.actions).toBe(0);
    expect(desk.acts()).toBe(0);
    // **去系统那一侧核**：TextEdit 在不在跑没变；没被换到前台。
    expect(await probe.running()).toBe(runningBefore);
    const frontAfter = (await desk.state()).frontmost;
    if (frontBefore !== TEXTEDIT) expect(frontAfter).not.toBe(TEXTEDIT);
    evidence("deny-switch", { decision: proposal.decision.reason, actions: receipt.actions, textEditRunningBefore: runningBefore, textEditRunningAfter: await probe.running(), frontAfterIsTextEdit: frontAfter === TEXTEDIT });
  }, 180_000);

  it("**对 TextEdit 的批准不盖「切到 Notes」**", async (ctx) => {
    const { runtime, desk } = await bench([ASK_ACTIONS]);
    const target = runtime.surfaces.attach(desk);
    const seen = await observeWhenReady(ctx, runtime, desk, target.ref);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    runtime.effects.remember({ source: "user", effect: "allow", standing: true, match: { what: "surface", surface: "desktop", scope: TEXTEDIT } });
    const toTextEdit = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: TEXTEDIT }, now: await runtime.readClock(), nowMs });
    const toNotes = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: NOTES }, now: await runtime.readClock(), nowMs });
    expect(toTextEdit.decision.reason).toBe("standing-approval");
    expect(toNotes.decision.outcome).toBe("ask");
    // 没人批，**谁都没被切过去**。
    await runtime.effects.cancel(toNotes.effect.ref);
    await runtime.effects.cancel(toTextEdit.effect.ref);
    expect(desk.acts()).toBe(0);
    evidence("approval-scope", { textEdit: toTextEdit.decision.reason, notes: toNotes.decision.outcome });
  }, 180_000);

  it("**切到计算器、点一下、打字、按键：去计算器里读回来**；切之前的观察切过之后用不了", async (ctx) => {
    const calc = await appProbe(CALCULATOR);
    cleanups.push(() => calc.cleanUp());
    if (await calc.running()) ctx.skip("not run: Calculator is already open; this test never touches what the person has open");
    const { runtime, desk } = await bench(ALLOW, undefined, [CALCULATOR]);
    const perform = desk.perform.bind(desk);
    let driverError: unknown;
    desk.perform = async (action, expected) => {
      try { await perform(action, expected); } catch (error) { driverError = error; throw error; }
    };
    const started = Date.now();
    const target = runtime.surfaces.attach(desk);
    const clock = async () => (await runtime.readClock()).wallTimeMs;
    const beforeSwitch = await observeWhenReady(ctx, runtime, desk, target.ref);
    expect(await desk.scope()).toBe(DESKTOP_NO_APP_SCOPE);

    // 切之前就从这一眼准备好一下点击——**切过之后它不该作数**。
    const early = await runtime.surfaces.prepare({
      observationRef: beforeSwitch.ref,
      action: { what: "pointer", x: 5, y: 5, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs: await clock(),
    });
    const switching = await runtime.surfaces.prepare({
      observationRef: beforeSwitch.ref,
      action: { what: "app", app: CALCULATOR },
      now: await runtime.readClock(),
      nowMs: await clock(),
    });
    expect(switching.effect.proposal.subject).toEqual({ what: "surface", surface: "desktop", scope: CALCULATOR, action: "app" });
    const switched = await runtime.surfaces.perform({ effectRef: switching.effect.ref, nowMs: await clock() });
    if (switched.refused !== undefined) ctx.skip(`not run: the desktop refused the switch (${switched.refused})`);
    expect(switched.state, driverError instanceof Error ? driverError.message : undefined).toBe("completed");
    // **去系统那一侧核**：前台真的是计算器，scope 就是它的 bundle id，身份带着进程和窗口。
    expect((await desk.state()).frontmost).toBe(CALCULATOR);
    expect(await desk.scope()).toBe(CALCULATOR);
    // 冷启动先到前台，再出现可见窗口；等待真实窗口编号，不重放切换动作。
    await expect.poll(() => desk.identity(), { timeout: 5000 }).toMatch(/^com\.apple\.calculator#\d+#\d+$/u);

    // A9：真实非目标落点仍拒绝，不能为了绕过透明 Dock 矩形而取消落点保护。
    const beforeOutside = desk.acts();
    const currentTarget = await fixtureSurfaceTarget(desk);
    const outside = await failure(() => desk.perform({ what: "pointer", x: 10, y: 100, button: "left", clicks: 1 }, currentTarget));
    expect(surfaceRefusalOf(outside)?.reason).toBe("outside-target");
    expect(desk.acts()).toBe(beforeOutside);

    const actsAfterSwitch = desk.acts();
    const stale = await runtime.surfaces.perform({ effectRef: early.effect.ref, nowMs: await clock() });
    expect(stale.actions).toBe(0);
    expect(desk.acts()).toBe(actsAfterSwitch);
    const refusedPrepare = await failure(async () =>
      runtime.surfaces.prepare({ observationRef: beforeSwitch.ref, action: { what: "hover", x: 5, y: 5 }, now: await runtime.readClock(), nowMs: await clock() }),
    );
    expect(refusedPrepare.code).toBe("UI_OBSERVATION_STALE");

    // 看一眼计算器自己的窗口，找到「7」那个键。
    const tree = await observeWhenReady(ctx, runtime, desk, target.ref, "accessibility-tree");
    const handle = runtime.resources.inspect(tree.body);
    interface Node { role?: string; id?: string; x?: number; y?: number; width?: number; height?: number; children?: Node[] }
    const parsed = JSON.parse(new TextDecoder().decode((await runtime.resources.readChunk(tree.body, 0, handle?.byteLength ?? 0)).bytes)) as { window: Node | null };
    const find = (node: Node | null | undefined, id: string): Node | undefined => {
      if (node === null || node === undefined) return undefined;
      if (node.id === id) return node;
      for (const child of node.children ?? []) {
        const hit = find(child, id);
        if (hit !== undefined) return hit;
      }
      return undefined;
    };
    const seven = find(parsed.window, "Seven");
    if (seven?.x === undefined) ctx.skip("not run: this Calculator does not expose its keys to accessibility");
    const x = Math.round(seven!.x! + (seven!.width ?? 0) / 2);
    const y = Math.round(seven!.y! + (seven!.height ?? 0) / 2);

    const pressSeen = await observeWhenReady(ctx, runtime, desk, target.ref);
    const press = await runtime.surfaces.prepare({ observationRef: pressSeen.ref, action: { what: "pointer", x, y, button: "left", clicks: 1 }, now: await runtime.readClock(), nowMs: await clock() });
    const pressed = await runtime.surfaces.perform({ effectRef: press.effect.ref, nowMs: await clock() });
    if (pressed.refused === "person-present" || pressed.refused === "screen-locked") ctx.skip(`not run: the person came back (${pressed.refused})`);
    expect(pressed.state, driverError instanceof Error ? driverError.message : JSON.stringify(pressed)).toBe("completed");
    await new Promise((resolve) => setTimeout(resolve, 300));
    // **去计算器里读回来，不看回执。**
    const afterClick = await calc.calculatorDisplay();
    expect(afterClick).toBe("7");

    const typeSeen = await observeWhenReady(ctx, runtime, desk, target.ref);
    const typedBody = new TextEncoder().encode("+2=");
    const stage = runtime.resources.stage({ mediaKind: "text", byteLength: typedBody.byteLength, label: "keys to type" });
    stage.write(typedBody);
    const typing = await runtime.surfaces.prepare({ observationRef: typeSeen.ref, action: { what: "text", body: stage.publish().ref }, now: await runtime.readClock(), nowMs: await clock() });
    const typed = await runtime.surfaces.perform({ effectRef: typing.effect.ref, nowMs: await clock() });
    if (typed.refused === "person-present" || typed.refused === "screen-locked") ctx.skip(`not run: the person came back (${typed.refused})`);
    expect(typed.state, driverError instanceof Error ? driverError.message : JSON.stringify(typed)).toBe("completed");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const afterTyping = await calc.calculatorDisplay();
    expect(afterTyping).toBe("9");

    const keySeen = await observeWhenReady(ctx, runtime, desk, target.ref);
    const clearing = await runtime.surfaces.prepare({ observationRef: keySeen.ref, action: { what: "key", keys: ["escape"] }, now: await runtime.readClock(), nowMs: await clock() });
    const cleared = await runtime.surfaces.perform({ effectRef: clearing.effect.ref, nowMs: await clock() });
    if (cleared.refused === "person-present" || cleared.refused === "screen-locked") ctx.skip(`not run: the person came back (${cleared.refused})`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const afterKey = await calc.calculatorDisplay();
    expect(afterKey).toBe("0");

    // 截图：只拍计算器最前面那一个窗口，真的是 PNG。
    const shot = await observeWhenReady(ctx, runtime, desk, target.ref, "screenshot");
    const shotBytes = runtime.resources.inspect(shot.body)?.byteLength ?? 0;
    const head = (await runtime.resources.readChunk(shot.body, 0, 8)).bytes;
    expect([...head.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    evidence("calculator-roundtrip", {
      switched: switched.state,
      staleActions: stale.actions,
      afterClick,
      afterTyping,
      afterKey,
      screenshotBytes: shotBytes,
      acts: desk.acts(),
      captures: desk.captures(),
      ms: Date.now() - started,
    });
  }, 240_000);
});

describe.skipIf(available.ok)("真实 macOS 桌面（这台机器上跑不了）", () => {
  it("**照实说没跑**", () => {
    evidence("not-run", { why: available.why });
    expect(available.ok).toBe(false);
  });
});
