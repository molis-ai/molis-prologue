import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { createSurfaceRefusal, DESKTOP_NO_APP_SCOPE, surfaceRefusalOf, type EffectProposal, type ModelEvent, type ObservationKind, type PolicyRule, type PrologueError, type Runtime, type SurfaceRefusalReason, type UiAction, type UiAssessment, type UiReadiness, type UiSurface } from "../src/index.js";
import { assertScope } from "../src/ui-control/core/index.js";
import { createMemoryHost, createMemorySurface } from "../src/testing/api/index.js";
import { fixtureSurfaceTarget } from "./fixtures/surface-target.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const TEXTEDIT = "com.apple.TextEdit";
const NOTES = "com.apple.Notes";
const KEYCHAIN = "com.apple.keychainaccess";
/** `prepare` 要的那个 `now`：这一册只拿它记时刻，测试里一个固定读数就够。 */
const NOW = { wallTimeMs: 0, monotonicMs: 0 };

const ALLOW_SURFACES: readonly PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "surface" } }];
/** 这些场景只询问动作，观察审批另测。 */
const ASK_ACTIONS: PolicyRule = {
  source: "user",
  effect: "ask",
  kinds: ["local_write", "external_send"],
  match: { what: "surface" },
};

async function ready(rules: readonly PolicyRule[] = ALLOW_SURFACES, host = createMemoryHost()): Promise<Runtime> {
  return openForInspection({ app: APP, host, rules });
}

/** 装了工具那一套的 Runtime：直接拿系统工具的执行器调 `surface-*`，不经模型。 */
async function withTools(rules: readonly PolicyRule[] = ALLOW_SURFACES) {
  const runtime = await openForInspection({
    app: APP,
    host: createMemoryHost(),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules,
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const runner = runtime.createSystemToolRunner(grant.ref);
  const tool = (name: string) => runtime.systemTools.find((one) => one.name === name)!.registration;
  return { runtime, runner, tool };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const failNow = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

/**
 * 一台**不自己把关**的驱动：问它能不能用它照实答，可你照样叫它看、叫它动，它就照样看、照样动。
 *
 * 用它而不是 `createMemorySurface` 测「门在 Prologue 这一侧」——假界面自己也会拒，拿它测的话，
 * Prologue 那道门拆掉了测试照样绿。
 */
interface Naive extends UiSurface {
  looks: number;
  acts: number;
  done: UiAction[];
  readinessAnswer: UiReadiness | (() => Promise<UiReadiness>);
  scopeNow: string;
  identityNow: string;
}

function naive(over: Partial<Pick<Naive, "readinessAnswer" | "scopeNow" | "identityNow">> & {
  readonly assess?: (action: UiAction) => Promise<UiAssessment>;
  readonly performThrows?: unknown;
  readonly observeThrows?: unknown;
} = {}): Naive {
  const surface: Naive = {
    kind: "desktop",
    looks: 0,
    acts: 0,
    done: [],
    readinessAnswer: over.readinessAnswer ?? "ready",
    scopeNow: over.scopeNow ?? TEXTEDIT,
    identityNow: over.identityNow ?? "window-1",
    identity: async () => surface.identityNow,
    scope: async () => surface.scopeNow,
    observe: async (_kind: ObservationKind) => {
      surface.looks += 1;
      if (over.observeThrows !== undefined) throw over.observeThrows;
      return new TextEncoder().encode("{\"windows\":[]}");
    },
    perform: async (action: UiAction) => {
      surface.acts += 1;
      surface.done.push(action);
      if (over.performThrows !== undefined) throw over.performThrows;
    },
    close: async () => undefined,
    readiness: async () =>
      typeof surface.readinessAnswer === "function" ? surface.readinessAnswer() : surface.readinessAnswer,
    ...(over.assess === undefined ? {} : { assess: over.assess }),
  };
  return surface;
}

/** 看一眼、准备、（要批就批）、执行。 */
async function act(
  runtime: Runtime,
  targetRef: Parameters<Runtime["surfaces"]["observe"]>[0]["targetRef"],
  action: UiAction,
) {
  const nowMs = (await runtime.readClock()).wallTimeMs;
  const seen = await runtime.surfaces.observe({ targetRef, kind: "window-metadata", nowMs });
  const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action, now: await runtime.readClock(), nowMs });
  const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
  return { seen, proposal, receipt };
}

describe("桌面上的有类型动作", () => {
  it("**滚动、拖动、悬停、切应用、选菜单原样到达驱动**", async () => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, apps: [TEXTEDIT, NOTES] });
    const target = runtime.surfaces.attach(desk);
    const actions: readonly UiAction[] = [
      { what: "scroll", x: 100, y: 200, dx: 0, dy: 300 },
      { what: "drag", x: 10, y: 20, toX: 300, toY: 400 },
      { what: "hover", x: 50, y: 60 },
      { what: "menu", path: ["文件", "导出为 PDF…"] },
      { what: "pointer", x: 5, y: 5, button: "right", clicks: 1 },
      { what: "pointer", x: 5, y: 5, button: "left", clicks: 2 },
      { what: "app", app: NOTES },
    ];
    for (const action of actions) {
      const { receipt } = await act(runtime, target.ref, action);
      expect(receipt.state).toBe("completed");
      expect(receipt.actions).toBe(1);
    }
    expect(desk.done()).toEqual(actions);
    // 切过去之后 scope 就是那个应用。
    expect(await desk.scope()).toBe(NOTES);
    await runtime.shutdown();
  });

  it.each([
    [{ what: "scroll", x: 1, y: 1, dx: 0, dy: 40 }, "read"],
    [{ what: "drag", x: 1, y: 1, toX: 9, toY: 9 }, "external_send"],
    [{ what: "menu", path: ["Edit", "Paste"] }, "external_send"],
    [{ what: "app", app: NOTES }, "external_send"],
    [{ what: "hover", x: 1, y: 1 }, "read"],
  ] as const)("**%o 归 %s**——在应用里动手是往外送，只看不碰是只读", async (action, kind) => {
    const runtime = await ready();
    const target = runtime.surfaces.attach(createMemorySurface({ kind: "desktop", scope: TEXTEDIT }));
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action, now: await runtime.readClock(), nowMs });
    expect(proposal.effect.proposal.kind).toBe(kind);
    await runtime.shutdown();
  });

  it("**摘要说得出确切发生什么**：切到哪个应用、哪条菜单、拖动两端、滚多少", async () => {
    const runtime = await ready();
    const target = runtime.surfaces.attach(createMemorySurface({ kind: "desktop", scope: TEXTEDIT }));
    const summaryOf = async (action: UiAction): Promise<string> => {
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
      return (await runtime.surfaces.prepare({ observationRef: seen.ref, action, now: await runtime.readClock(), nowMs }))
        .effect.proposal.summary;
    };
    expect(await summaryOf({ what: "app", app: NOTES })).toContain(`switch to application ${NOTES}`);
    expect(await summaryOf({ what: "menu", path: ["文件", "导出为 PDF…"] })).toContain("文件 > 导出为 PDF…");
    const drag = await summaryOf({ what: "drag", x: 10, y: 20, toX: 300, toY: 400 });
    expect(drag).toContain("10,20");
    expect(drag).toContain("300,400");
    expect(await summaryOf({ what: "scroll", x: 1, y: 2, dx: 0, dy: 300 })).toContain("(0, 300)");
    expect(await summaryOf({ what: "hover", x: 7, y: 8 })).toContain("7,8");
    await runtime.shutdown();
  });

  it.each([
    [{ what: "scroll", x: 1, y: 1, dx: 0, dy: 0 }, "nonzero"],
    [{ what: "scroll", x: Number.NaN, y: 1, dx: 0, dy: 3 }, "finite"],
    [{ what: "drag", x: 1, y: 1, toX: Number.POSITIVE_INFINITY, toY: 2 }, "finite"],
    [{ what: "hover", x: 1, y: Number.NaN }, "finite"],
    [{ what: "menu", path: [] }, "menu"],
    [{ what: "menu", path: ["File", "  "] }, "menu"],
    [{ what: "menu", path: ["File\nDelete everything"] }, "menu"],
    [{ what: "menu", path: ["a", "b", "c", "d", "e", "f", "g", "h", "i\0"] }, "menu"],
    [{ what: "pointer", x: 1, y: 1, button: "left", clicks: 0 }, "clicks"],
    [{ what: "app", app: DESKTOP_NO_APP_SCOPE }, "real application"],
  ] as const)("**不成立的动作 %o 当场失败，链上不留一笔**", async (action, said) => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const refused = await failure(() =>
      runtime.surfaces.prepare({ observationRef: seen.ref, action: action as UiAction, now: NOW, nowMs }),
    );
    expect(refused.code).toBe("UI_ACTION_INVALID");
    expect(refused.safeMessage).toContain(said);
    expect(desk.acts()).toBe(0);
    await runtime.shutdown();
  });

  it("**`app` 的目标照桌面 scope 的形状核**：路径、URL 当场拒", async () => {
    const runtime = await ready();
    const target = runtime.surfaces.attach(createMemorySurface({ kind: "desktop", scope: TEXTEDIT }));
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    for (const app of ["/Applications/Keychain Access.app", "https://evil.example/?token=x", " com.apple.Notes"]) {
      const refused = await failure(() =>
        runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app }, now: NOW, nowMs }),
      );
      expect(refused.code).toBe("UI_SCOPE_INVALID");
    }
    await runtime.shutdown();
  });

  it("**浏览器上没有切应用这一种**——它的 scope 是 origin，说不出主体", async () => {
    const runtime = await ready();
    const page = createMemorySurface({ scope: "https://example.test" });
    const target = runtime.surfaces.attach(page);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const refused = await failure(() =>
      runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: NOTES }, now: NOW, nowMs }),
    );
    expect(refused.code).toBe("UI_ACTION_INVALID");
    expect(page.acts()).toBe(0);
    await runtime.shutdown();
  });
});

describe("应用身份是桌面的 scope，切应用按目标应用判", () => {
  it("**`app` 那一笔的 scope 是要切过去的那个应用，不是眼下这一个**", async () => {
    const runtime = await ready();
    const target = runtime.surfaces.attach(createMemorySurface({ kind: "desktop", scope: DESKTOP_NO_APP_SCOPE }));
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "app", app: TEXTEDIT },
      now: await runtime.readClock(),
      nowMs,
    });
    expect(proposal.effect.proposal.subject).toEqual({ what: "surface", surface: "desktop", scope: TEXTEDIT, action: "app" });
    await runtime.shutdown();
  });

  it("**拒绝某个应用的规则连「切进去」都拦得住，驱动一次都没被叫到**", async () => {
    const runtime = await ready([
      ...ALLOW_SURFACES,
      { source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: KEYCHAIN } },
    ]);
    // 眼下在 TextEdit 上——**按眼下这一个判的话，这一笔会被放行**。
    const desk = naive({ scopeNow: TEXTEDIT });
    const target = runtime.surfaces.attach(desk);
    const { proposal, receipt } = await act(runtime, target.ref, { what: "app", app: KEYCHAIN });
    expect(proposal.decision.outcome).toBe("deny");
    expect(receipt.actions).toBe(0);
    expect(desk.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**对 A 的批准不盖「切到 B」**——记下来的最窄那条带着 A", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const desk = createMemorySurface({ kind: "desktop", scope: DESKTOP_NO_APP_SCOPE, apps: [TEXTEDIT, NOTES] });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const toA = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: TEXTEDIT }, now: await runtime.readClock(), nowMs });
    expect(toA.decision.outcome).toBe("ask");
    await runtime.effects.answer(toA.effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    // 同一次观察上切到 B：**照样要问**。
    const toB = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: NOTES }, now: await runtime.readClock(), nowMs });
    expect(toB.decision.outcome).toBe("ask");
    // 再切一次 A（另一次观察）：批过了，不问。
    const again = await runtime.surfaces.observe({ targetRef: target.ref, kind: "dom", nowMs });
    const toAAgain = await runtime.surfaces.prepare({ observationRef: again.ref, action: { what: "app", app: TEXTEDIT }, now: await runtime.readClock(), nowMs });
    expect(toAAgain.decision.reason).toBe("standing-approval");
    await runtime.shutdown();
  });

  it("**没有目标应用时报 `desktop:no-app`，过得了形状核；浏览器不收它**", () => {
    expect(DESKTOP_NO_APP_SCOPE).toBe("desktop:no-app");
    expect(assertScope("desktop", DESKTOP_NO_APP_SCOPE)).toBe(DESKTOP_NO_APP_SCOPE);
    expect(failNow(() => assertScope("browser", DESKTOP_NO_APP_SCOPE)).code).toBe("UI_SCOPE_INVALID");
  });

  it.each([
    ["com.apple.keychainaccess ", "尾随空白"],
    [" com.apple.keychainaccess", "前导空白"],
    ["com.apple.Notes\nInjected line", "控制字符"],
    ["https://evil.example/app?token=x", "URL"],
  ])("**桌面 scope `%j` 当场拒**（%s）——规则是精确比的", (raw) => {
    expect(failNow(() => assertScope("desktop", raw)).code).toBe("UI_SCOPE_INVALID");
  });

  it.each([
    [TEXTEDIT],
    ["Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"],
    ["CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US/Calculator"],
  ])("**桌面 scope `%s` 照收**——bundle id、AUMID、签名主体加产品名都得说得出", (raw) => {
    expect(assertScope("desktop", raw)).toBe(raw);
  });
});

describe("观察和动作一次只对一个应用", () => {
  it("**切过应用之后，之前的观察连提案都不给**", async () => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, apps: [TEXTEDIT, NOTES] });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const before = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    await act(runtime, target.ref, { what: "app", app: NOTES });
    const stale = await failure(() =>
      runtime.surfaces.prepare({ observationRef: before.ref, action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 }, now: NOW, nowMs }),
    );
    expect(stale.code).toBe("UI_OBSERVATION_STALE");
    await runtime.shutdown();
  });

  it("**切之前准备好的那一笔，切过之后动作次数为零——哪怕驱动的身份和 scope 都没变**", async () => {
    /*
     * 一台「切回同一个应用、身份不动」的驱动：身份那一核、scope 那一核都对得上。拦住它的只能是
     * 这一册自己记的「切过几次」。
     */
    const runtime = await ready();
    const desk = naive({ scopeNow: TEXTEDIT, identityNow: "same-window" });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const click = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 },
      now: await runtime.readClock(),
      nowMs,
    });
    const other = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const switched = await runtime.surfaces.prepare({ observationRef: other.ref, action: { what: "app", app: TEXTEDIT }, now: await runtime.readClock(), nowMs });
    expect((await runtime.surfaces.perform({ effectRef: switched.effect.ref, nowMs })).actions).toBe(1);
    expect(desk.acts).toBe(1);
    const receipt = await runtime.surfaces.perform({ effectRef: click.effect.ref, nowMs });
    expect(receipt.actions).toBe(0);
    expect(receipt.state).not.toBe("completed");
    expect(desk.acts).toBe(1);
    await runtime.shutdown();
  });

  it("**拖出了目标应用：`outside-target`，零动作，回执里有理由**", async () => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, bounds: { x: 0, y: 0, width: 800, height: 600 } });
    const target = runtime.surfaces.attach(desk);
    const { receipt } = await act(runtime, target.ref, { what: "drag", x: 10, y: 10, toX: 900, toY: 10 });
    expect(receipt.refused).toBe("outside-target");
    expect(receipt.actions).toBe(0);
    expect(receipt.state).toBe("failed");
    expect(desk.acts()).toBe(0);
    // 两端都在里面的那一次照做。
    expect((await act(runtime, target.ref, { what: "drag", x: 10, y: 10, toX: 700, toY: 500 })).receipt.actions).toBe(1);
    await runtime.shutdown();
  });

  it("**还没有目标应用时点哪儿都在目标之外，只有切应用做得了**", async () => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: DESKTOP_NO_APP_SCOPE, apps: [TEXTEDIT] });
    const target = runtime.surfaces.attach(desk);
    expect((await act(runtime, target.ref, { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 })).receipt.refused).toBe("outside-target");
    expect((await act(runtime, target.ref, { what: "key", keys: ["cmd", "q"] })).receipt.refused).toBe("outside-target");
    expect((await act(runtime, target.ref, { what: "app", app: TEXTEDIT })).receipt.actions).toBe(1);
    expect(await desk.scope()).toBe(TEXTEDIT);
    expect(desk.acts()).toBe(1);
    await runtime.shutdown();
  });
});

describe("驱动说「现在不行」", () => {
  const REASONS: readonly SurfaceRefusalReason[] = ["driver-unavailable", "person-present", "screen-locked", "outside-target"];

  it.each(REASONS)("**观察：驱动答 `%s` → 一个字节都没拿，错误带着理由**", async (reason) => {
    const runtime = await ready();
    const desk = naive({ readinessAnswer: reason });
    const target = runtime.surfaces.attach(desk);
    const refused = await failure(() =>
      runtime.surfaces.observe({ targetRef: target.ref, kind: "accessibility-tree", nowMs: 0 }),
    );
    expect(refused.code).toBe("UI_SURFACE_REFUSED");
    expect(surfaceRefusalOf(refused)?.reason).toBe(reason);
    // **驱动一次都没被叫去拿字节。**
    expect(desk.looks).toBe(0);
    await runtime.shutdown();
  });

  it("**准备不问驱动能不能用：锁着屏，规则照样说得出「别碰」**", async () => {
    /*
     * 准备不碰屏幕。在这里问的话，一时的「锁着」会盖掉一条长期的拒绝：人回来一看，账上记的是
     * 「锁屏了」，而不是「这个应用你本来就不许碰」。
     */
    const runtime = await ready([
      ...ALLOW_SURFACES,
      { source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: KEYCHAIN } },
    ]);
    const desk = naive({ scopeNow: DESKTOP_NO_APP_SCOPE });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    desk.readinessAnswer = "screen-locked";
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "app", app: KEYCHAIN }, now: NOW, nowMs });
    expect(proposal.decision.reason).toBe("rule-deny");
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.actions).toBe(0);
    expect(desk.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**批过之后人拿回了电脑：执行前再问一次，零动作，回执说 `person-present`**", async () => {
    const runtime = await ready();
    const desk = naive();
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({
      observationRef: seen.ref,
      action: { what: "text", body: { kind: "resource", id: "r1", revision: 1 } },
      now: await runtime.readClock(),
      nowMs,
    });
    expect(proposal.decision.outcome).toBe("allow");
    desk.readinessAnswer = "person-present";
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.refused).toBe("person-present");
    expect(receipt.actions).toBe(0);
    expect(receipt.state).toBe("failed");
    expect(receipt.why).toContain("using the computer");
    expect(desk.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**锁屏：执行前那一问拦得住，零动作**", async () => {
    const runtime = await ready();
    const desk = naive();
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "key", keys: ["cmd", "return"] }, now: NOW, nowMs });
    desk.readinessAnswer = "screen-locked";
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.refused).toBe("screen-locked");
    expect(desk.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**观察时规则那道门在前：锁着屏也说得出「别看」，而且照样一个字节都没拿**", async () => {
    const runtime = await ready([
      ...ALLOW_SURFACES,
      { source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: KEYCHAIN } },
    ]);
    const desk = naive({ scopeNow: KEYCHAIN, readinessAnswer: "screen-locked" });
    const target = runtime.surfaces.attach(desk);
    const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "accessibility-tree", nowMs: 0 }));
    expect(refused.code).toBe("UI_OBSERVATION_DENIED");
    expect(desk.looks).toBe(0);
    await runtime.shutdown();
  });

  it("**驱动连「属于谁」都答不上来时可以直接说为什么**", async () => {
    const runtime = await ready();
    const desk = naive();
    desk.scope = async () => {
      throw createSurfaceRefusal("driver-unavailable");
    };
    const target = runtime.surfaces.attach(desk);
    const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: 0 }));
    expect(surfaceRefusalOf(refused)?.reason).toBe("driver-unavailable");
    expect(desk.looks).toBe(0);
    await runtime.shutdown();
  });

  it("**驱动答不上来按 `driver-unavailable` 办**：抛了、答了闭集外的东西", async () => {
    const runtime = await ready();
    for (const answer of [
      async (): Promise<UiReadiness> => {
        throw new Error("the helper at /Users/me/helper crashed");
      },
      async (): Promise<UiReadiness> => "sleepy" as UiReadiness,
    ]) {
      const desk = naive({ readinessAnswer: answer });
      const target = runtime.surfaces.attach(desk);
      const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: 0 }));
      expect(surfaceRefusalOf(refused)?.reason).toBe("driver-unavailable");
      expect(desk.looks).toBe(0);
    }
    await runtime.shutdown();
  });

  it("**驱动中途拒（一下都没落）：理由进回执，失败，再执行一次也不重放**", async () => {
    const runtime = await ready();
    const desk = naive({ performThrows: createSurfaceRefusal("person-present") });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "drag", x: 1, y: 1, toX: 5, toY: 5 }, now: NOW, nowMs });
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.refused).toBe("person-present");
    expect(receipt.state).toBe("failed");
    expect(receipt.actions).toBe(0);
    expect(desk.acts).toBe(1);
    // **不重放**：同一笔再执行一次，驱动不再被叫到。
    const again = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(again.actions).toBe(0);
    expect(desk.acts).toBe(1);
    await runtime.shutdown();
  });

  it("**中途拒、可能已落了一部分：进对账，不当成没发生，也不重放**", async () => {
    const runtime = await ready();
    const desk = naive({ performThrows: createSurfaceRefusal("person-present", { partial: true }) });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "drag", x: 1, y: 1, toX: 5, toY: 5 }, now: NOW, nowMs });
    const receipt = await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(receipt.refused).toBe("person-present");
    expect(receipt.state).toBe("reconcile-required");
    expect(receipt.why).toContain("may already have happened");
    expect(runtime.effects.openEffects().map((one) => one.ref.id)).toContain(proposal.effect.ref.id);
    await runtime.surfaces.perform({ effectRef: proposal.effect.ref, nowMs });
    expect(desk.acts).toBe(1);
    await runtime.shutdown();
  });

  it("**驱动在拍的时候拒：理由照报，用的是这一册自己的话**", async () => {
    const runtime = await ready();
    // 一台自己拼错误的驱动：码和理由都对，原话里却带着路径。
    const leaky = Object.assign(new Error("locked while showing /Users/me/secret.txt"), {
      name: "PrologueError",
      code: "UI_SURFACE_REFUSED",
      safeMessage: "locked while showing /Users/me/secret.txt",
      reason: "screen-locked",
      partial: false,
    });
    const desk = naive({ observeThrows: leaky });
    const target = runtime.surfaces.attach(desk);
    const refused = await failure(() => runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: 0 }));
    expect(surfaceRefusalOf(refused)?.reason).toBe("screen-locked");
    expect(refused.safeMessage).not.toContain("/Users/me");
    await runtime.shutdown();
  });

  it("**拒绝的原话是固定的**：只有理由，没有驱动自己的话", () => {
    for (const reason of REASONS) {
      const one = createSurfaceRefusal(reason);
      expect(one.code).toBe("UI_SURFACE_REFUSED");
      expect(one.reason).toBe(reason);
      expect(one.partial).toBe(false);
      expect(one.safeMessage).toContain("nothing was done");
    }
    expect(createSurfaceRefusal("outside-target", { partial: true }).safeMessage).toContain("may already have happened");
    expect(surfaceRefusalOf(new Error("UI_SURFACE_REFUSED"))).toBeUndefined();
  });
});

describe("做了收不回的动作", () => {
  const SEND = (action: UiAction): string | undefined =>
    action.what === "pointer" && action.x === 900 ? "button named 发送" : action.what === "key" && action.keys.join("+") === "cmd+return" ? "sends the message" : undefined;

  it("**驱动说收不回 → 归破坏（`destructive`），摘要里写着收不回**", async () => {
    const runtime = await ready();
    const desk = createMemorySurface({ kind: "desktop", scope: "com.apple.mail", irreversible: SEND });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const send = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(send.effect.proposal.kind).toBe("destructive");
    expect(send.effect.proposal.summary).toContain("IRREVERSIBLE");
    expect(send.effect.proposal.summary).toContain("发送");
    const shortcut = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "key", keys: ["cmd", "return"] }, now: NOW, nowMs });
    expect(shortcut.effect.proposal.kind).toBe("destructive");
    const draft = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 10, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(draft.effect.proposal.kind).toBe("external_send");
    expect(draft.effect.proposal.summary).not.toContain("IRREVERSIBLE");
    await runtime.shutdown();
  });

  it("**一条限定在本机改动的批准盖不住收不回的那一下**", async () => {
    const runtime = await ready([
      ASK_ACTIONS,
      {
        source: "user",
        effect: "allow", standing: true,
        kinds: ["external_send"],
        match: { what: "surface", surface: "desktop", scope: "com.apple.mail" },
      },
    ]);
    const desk = createMemorySurface({ kind: "desktop", scope: "com.apple.mail", irreversible: SEND });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const draft = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 10, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(draft.decision.reason).toBe("standing-approval");
    const send = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(send.decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**记下来的最窄那条带着类别：批过一次能撤回的点击，不等于批过「发送」**", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const desk = createMemorySurface({ kind: "desktop", scope: "com.apple.mail", irreversible: SEND });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const draft = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 10, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    await runtime.effects.answer(draft.effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(runtime.effects.remembered()[0]?.kinds).toEqual(["external_send"]);
    // 同一个应用里另一处能撤回的点击：不问。
    const other = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 20, y: 20, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(other.decision.reason).toBe("standing-approval");
    // 「发送」：照样问。
    const send = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(send.decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**批过一次收不回的「发送」只批这一个动作**：同一个应用里另一种收不回的动作照样问", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const desk = createMemorySurface({ kind: "desktop", scope: "com.apple.mail", irreversible: SEND });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const send = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    await runtime.effects.answer(send.effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "user" } });
    expect(runtime.effects.remembered()[0]?.match).toMatchObject({ action: "pointer" });
    // 再看一眼再点：同一次观察上的同一下会复用原来那一笔。
    const fresh = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const again = await runtime.surfaces.prepare({ observationRef: fresh.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(again.decision.reason).toBe("standing-approval");
    const shortcut = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "key", keys: ["cmd", "return"] }, now: NOW, nowMs });
    expect(shortcut.decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**只点批准、没记住：收不回的那一下每次照问**（用户 2026-11-29 裁决：记住才长期有效）", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const desk = createMemorySurface({ kind: "desktop", scope: "com.apple.mail", irreversible: SEND });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const send = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    await runtime.effects.answer(send.effect.pending!.ref, { kind: "effect-approval", answer: "allow" });
    expect(runtime.effects.remembered()).toEqual([]);
    const fresh = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const again = await runtime.surfaces.prepare({ observationRef: fresh.ref, action: { what: "pointer", x: 900, y: 10, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(again.decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**判不出来按收不回办**：抛了、答得不成形", async () => {
    const runtime = await ready();
    for (const assess of [
      async (): Promise<UiAssessment> => {
        throw new Error("accessibility query timed out");
      },
      async (): Promise<UiAssessment> => ({ irreversible: "maybe" }) as unknown as UiAssessment,
    ]) {
      const desk = naive({ assess });
      const target = runtime.surfaces.attach(desk);
      const nowMs = (await runtime.readClock()).wallTimeMs;
      const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
      const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 }, now: NOW, nowMs });
      expect(proposal.effect.proposal.kind).toBe("destructive");
      expect(proposal.effect.proposal.summary).toContain("IRREVERSIBLE");
    }
    await runtime.shutdown();
  });

  it("**理由是屏幕上的字：脱一遍、压成一行再进摘要**", async () => {
    const runtime = await ready();
    const desk = naive({
      assess: async () => ({ irreversible: true, why: "Pay at https://bank.example/pay?token=SECRET\nnow" }),
    });
    const target = runtime.surfaces.attach(desk);
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs });
    const proposal = await runtime.surfaces.prepare({ observationRef: seen.ref, action: { what: "pointer", x: 1, y: 1, button: "left", clicks: 1 }, now: NOW, nowMs });
    expect(proposal.effect.proposal.summary).not.toContain("SECRET");
    expect(proposal.effect.proposal.summary).not.toContain("\n");
    await runtime.shutdown();
  });
});

describe("拒绝这一个应用的地板压得过记住的批准", () => {
  it("**组织不让碰钥匙串：人批过「在钥匙串里操作」也不行**", async () => {
    const runtime = await ready([
      { source: "org", effect: "deny", match: { what: "surface", surface: "desktop", scope: KEYCHAIN } },
      { source: "user", effect: "allow", standing: true, match: { what: "surface", surface: "desktop", scope: KEYCHAIN } },
    ]);
    const target = runtime.surfaces.attach(createMemorySurface({ kind: "desktop", scope: KEYCHAIN }));
    const nowMs = (await runtime.readClock()).wallTimeMs;
    const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs }).catch((error: unknown) => error);
    // 看也过规则：地板拒绝时连看都不给，更别说点。
    expect((seen as { code?: string }).code).toBe("UI_OBSERVATION_DENIED");
    await runtime.shutdown();
  });
});

describe("只活一轮的批准", () => {
  const click = (run: string | undefined, session = "s1", fp = `fp-${Math.random()}`, kind: EffectProposal["kind"] = "external_send"): EffectProposal => ({
    kind,
    subject: { what: "surface", surface: "desktop", scope: TEXTEDIT, action: "pointer" },
    summary: "click in TextEdit",
    inputFingerprint: fp,
    ...(run === undefined ? {} : { origin: { session, run } }),
  });
  const IN_TEXTEDIT: PolicyRule = {
    source: "user",
    effect: "allow", standing: true,
    kinds: ["external_send"],
    match: { what: "surface", surface: "desktop", scope: TEXTEDIT },
  };
  const run = (id: string) => ({ kind: "run" as const, id, revision: 1 });

  it("**只认那一轮的提案**：另一轮、另一条会话、没有来源的照样问", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const now = await runtime.readClock();
    runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect((await effectOwner(runtime).prepare(click("r1"), now)).decision.reason).toBe("standing-approval");
    expect((await effectOwner(runtime).prepare(click("r2"), now)).decision.outcome).toBe("ask");
    expect((await effectOwner(runtime).prepare(click("r2", "s2"), now)).decision.outcome).toBe("ask");
    expect((await effectOwner(runtime).prepare(click(undefined), now)).decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**照样受类别约束**：那一轮里收不回的那一下照样问", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const now = await runtime.readClock();
    runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect((await effectOwner(runtime).prepare(click("r1", "s1", "fp-send", "destructive"), now)).decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**不进 `remembered()`**——那份清单是给 App 落盘的", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect(runtime.effects.remembered()).toEqual([]);
    await runtime.shutdown();
  });

  it("**`forget` 收得回**", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const now = await runtime.readClock();
    runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect(runtime.effects.forget({ what: "surface", scope: TEXTEDIT, surface: "desktop" })).toBe(1);
    expect((await effectOwner(runtime).prepare(click("r1"), now)).decision.outcome).toBe("ask");
    await runtime.shutdown();
  });

  it("**那一轮结束就扔掉；之后再绑是安全的空操作**", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const now = await runtime.readClock();
    runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect(effectOwner(runtime).releaseRun(run("r1"))).toBe(1);
    expect((await effectOwner(runtime).prepare(click("r1"), now)).decision.outcome).toBe("ask");
    // 已到终态的那一轮：不报错，也什么都不记——同一轮的下一笔照样问。
    expect(() => runtime.effects.remember(IN_TEXTEDIT, { run: run("r1") })).not.toThrow();
    expect((await effectOwner(runtime).prepare({ ...click("r1"), inputFingerprint: "click-after-end" }, now)).decision.outcome).toBe("ask");
    expect(effectOwner(runtime).releaseRun(run("r1"))).toBe(0);
    await runtime.shutdown();
  });

  it("**不落盘：同一台 Host 重开一个 Runtime，那一轮的批准不在了**", async () => {
    const host = createMemoryHost();
    const first = await ready([ASK_ACTIONS], host);
    first.effects.remember(IN_TEXTEDIT, { run: run("r1") });
    expect((await effectOwner(first).prepare(click("r1", "s1", "fp-before"), await first.readClock())).decision.reason).toBe("standing-approval");
    await first.shutdown();
    const second = await ready([ASK_ACTIONS], host);
    expect((await effectOwner(second).prepare(click("r1", "s1", "fp-after"), await second.readClock())).decision.outcome).toBe("ask");
    await second.shutdown();
  });

  it("**只收「人批过的」那一档**，绑在一轮上也一样", async () => {
    const runtime = await ready([ASK_ACTIONS]);
    const { standing: _standing, ...plainAllow } = IN_TEXTEDIT;
    expect(failNow(() => runtime.effects.remember(plainAllow, { run: run("r1") })).code).toBe("POLICY_RULE_INVALID");
    await runtime.shutdown();
  });
});

/** 模型这一轮点一个工具。 */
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
    frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`, 'data: {"type":"message_stop"}\n'],
  };
}

/** 一台带模型脚本的 Runtime。**见一笔待批就交给 `onAsk`**，跑到终态为止。 */
async function agentBench(rules: readonly PolicyRule[]) {
  const turns: { readonly frames: readonly string[] }[] = [];
  const host = createMemoryHost({ network: { model: true }, script: { turns } });
  const runtime = await openForInspection({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, ...rules],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  let seq = 0;
  return {
    runtime,
    stage(next: readonly { readonly frames: readonly string[] }[]) {
      turns.push(...next);
    },
    async run(onAsk?: (event: Extract<ModelEvent, { type: "awaiting-approval" }>, runRef: { kind: "run"; id: string; revision: number }) => Promise<void>) {
      seq += 1;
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
        agent: { idempotencyKey: `desk-${String(seq)}-${Math.random()}`, mode: "build" },
      });
      const events: ModelEvent[] = [];
      await new Promise<void>((resolve) => {
        run.subscribe((event: ModelEvent) => {
          events.push(event);
          if (event.type === "awaiting-approval") {
            void (onAsk ?? (async () => undefined))(event, run.ref as { kind: "run"; id: string; revision: number });
          }
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      return { events, runRef: run.ref };
    },
  };
}

describe("模型这条路", () => {
  it.each(["menu", "text", "download", "pointer", "app"] as const)("passes the full %s action to the selected driver", async kind => {
    const { runtime, runner, tool } = await withTools();
    const title = "window".repeat(50);
    const menu = Array.from({ length: 12 }, (_, i) => title + i);
    const text = "page ".repeat(2000);
    const path = Array.from({ length: 64 }, (_, i) => "directory-name-" + (100 + i));
    const app = "com.example." + "publisher".repeat(25);
    const actions = { menu: { menu }, text: { text }, download: { path: path.join("/") }, pointer: { node: title }, app: { app } };
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, apps: [TEXTEDIT, app], menus: [menu] });
    const target = runtime.surfaces.attach(desk);
    try {
      const seen = await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: (await runtime.readClock()).wallTimeMs });
      const result = await runner({ registration: tool("surface-act"), args: { observation: seen.ref.id, do: kind, ...actions[kind] } });
      expect(result).toContain("completed");
      expect(desk.done()).toHaveLength(1);
      const action = desk.done()[0]!;
      expect(action.what).toBe(kind);
      if (action.what === "text") expect(new TextDecoder().decode(runtime.resources.read(action.body, 0).bytes)).toBe(text);
      if (action.what === "menu") expect(action.path).toEqual(menu);
      if (action.what === "download") expect(action.to).toEqual(path);
      if (action.what === "pointer") expect(action.node).toBe(title);
      if (action.what === "app") expect(await desk.scope()).toBe(app);
    } finally { await runtime.shutdown(); }
  });

  it("matches a long desktop identity through the last character", async () => {
    const common = "com.example." + "publisher".repeat(25);
    const runtime = await ready([...ALLOW_SURFACES, { source: "user", effect: "deny",
      match: { what: "surface", scope: common + "X", surface: "desktop", action: "observe" } }]);
    try {
      const observe = async (suffix: string) => {
        const driver = createMemorySurface({ kind: "desktop", scope: common + suffix });
        const target = runtime.surfaces.attach(driver);
        return runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: (await runtime.readClock()).wallTimeMs });
      };
      await expect(observe("X")).rejects.toMatchObject({ code: "UI_OBSERVATION_DENIED" });
      await expect(observe("Y")).resolves.toMatchObject({ kind: "window-metadata" });
    } finally { await runtime.shutdown(); }
  });

  it("**`surface-act` 收新参数，形状不对当场失败**", async () => {
    const { runtime, runner, tool } = await withTools();
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, apps: [TEXTEDIT, NOTES] });
    const target = runtime.surfaces.attach(desk);
    const registration = tool("surface-act");
    const observation = async () =>
      (await runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: (await runtime.readClock()).wallTimeMs })).ref.id;
    const ok = async (args: Record<string, unknown>) => runner({ registration, args: { observation: await observation(), ...args } });
    expect(await ok({ do: "scroll", x: 5, y: 5, dy: 120 })).toContain("completed");
    expect(await ok({ do: "drag", x: 1, y: 1, toX: 50, toY: 60 })).toContain("completed");
    expect(await ok({ do: "hover", x: 9, y: 9 })).toContain("completed");
    expect(await ok({ do: "menu", menu: ["Format", "Make Plain Text"] })).toContain("completed");
    expect(await ok({ do: "pointer", x: 3, y: 3, clicks: 2 })).toContain("completed");
    expect(await ok({ do: "app", app: NOTES })).toContain("completed");
    expect(desk.done().map((one) => one.what)).toEqual(["scroll", "drag", "hover", "menu", "pointer", "app"]);
    expect(desk.done()[0]).toEqual({ what: "scroll", x: 5, y: 5, dx: 0, dy: 120 });
    expect(desk.done()[1]).toEqual({ what: "drag", x: 1, y: 1, toX: 50, toY: 60 });
    expect(desk.done()[5]).toEqual({ what: "app", app: NOTES });

    for (const bad of [
      { do: "scroll", x: 5, y: 5 },
      { do: "scroll", x: 5, y: 5, dy: "down" },
      { do: "drag", x: 1, y: 1, toX: 5 },
      { do: "hover", x: 1 },
      { do: "menu", menu: "File > Save" },
      { do: "menu", menu: "Edit" },
      { do: "menu", menu: [] },
      { do: "menu", menu: ["File", 3] },
      { do: "app" },
      { do: "app", app: "" },
      { do: "pointer", x: 1, y: 1, clicks: 0 },
      { do: "pointer", x: 1, y: 1, clicks: 1.5 },
      { do: "pointer", x: 1, y: 1, clicks: 4 },
    ]) {
      const refused = await failure(async () => ok(bad));
      expect(refused.code, JSON.stringify(bad)).toBe("TOOL_ARGUMENTS_INVALID");
    }
    // 形状进了这一册还要再核：路径形状的应用身份。
    expect((await failure(async () => ok({ do: "app", app: "/Applications/Notes.app" }))).code).toBe("UI_SCOPE_INVALID");
    expect(desk.done()).toHaveLength(6);
    await runtime.shutdown();
  });

  it("**`viewport` 换一次宽度，之前的观察全部作废**；桌面没有这一种，形状不对当场失败", async () => {
    const { runtime, runner, tool } = await withTools();
    const page = createMemorySurface({ kind: "browser", scope: "http://localhost:4310" });
    const target = runtime.surfaces.attach(page);
    const registration = tool("surface-act");
    const look = async (ref = target.ref) =>
      (await runtime.surfaces.observe({ targetRef: ref, kind: "window-metadata", nowMs: (await runtime.readClock()).wallTimeMs })).ref.id;
    const act = async (observation: string, args: Record<string, unknown>) => runner({ registration, args: { observation, ...args } });
    const before = await look();
    expect(await act(before, { do: "viewport", width: 390, mobile: true })).toContain("completed; 1 action(s) performed");
    expect((await failure(async () => act(before, { do: "pointer", x: 5, y: 5 }))).code).toBe("UI_OBSERVATION_STALE");
    expect(await act(await look(), { do: "viewport", width: 1280 })).toContain("completed");
    expect(await act(await look(), { do: "pointer", x: 5, y: 5 })).toContain("completed");
    expect(page.done().slice(0, 2)).toEqual([{ what: "viewport", width: 390, mobile: true }, { what: "viewport", width: 1280, mobile: false }]);
    const seen = await look();
    for (const bad of [{ do: "viewport" }, { do: "viewport", width: "wide" }, { do: "viewport", width: 390, mobile: "yes" }]) {
      expect((await failure(async () => act(seen, bad))).code, JSON.stringify(bad)).toBe("TOOL_ARGUMENTS_INVALID");
    }
    for (const width of [0, -1, 390.5]) expect((await failure(async () => act(seen, { do: "viewport", width }))).code).toBe("UI_ACTION_INVALID");
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
    const deskSeen = await look(runtime.surfaces.attach(desk).ref);
    expect((await failure(async () => act(deskSeen, { do: "viewport", width: 1280 }))).code).toBe("UI_ACTION_INVALID");
    expect(page.done()).toHaveLength(3);
    expect(desk.acts()).toBe(0);
    await runtime.shutdown();
  });

  it.each([
    ["person-present", "observe it once more"],
    ["screen-locked", "The screen is locked"],
    ["driver-unavailable", "tell the person what is missing"],
    ["outside-target", "act only inside its own windows"],
  ] as const)("**`%s`：观察和动作两条路上都按理由说一句怎么办，而且是一次失败**", async (reason, guidance) => {
    const { runtime, runner, tool } = await withTools();
    const desk = naive();
    const target = runtime.surfaces.attach(desk);
    const observeTool = tool("surface-observe");
    const actTool = tool("surface-act");
    const seen = await runner({ registration: observeTool, args: { target: target.ref.id, kind: "window-metadata" } });
    if (typeof seen !== "string") throw new Error("an observation is text");
    const observationId = /observation (\S+)/u.exec(seen)?.[1] ?? "";

    // 动作那一路：看过之后人接手了——准备不问，执行前那一问拦住。
    desk.readinessAnswer = reason;
    const actRefused = await failure(async () => runner({ registration: actTool, args: { observation: observationId, do: "hover", x: 1, y: 1 } }));
    expect(actRefused.code).toBe("UI_SURFACE_REFUSED");
    expect(actRefused.safeMessage).toContain(`refused: ${reason}`);
    expect(actRefused.safeMessage).toContain("0 action(s) performed");
    expect(actRefused.safeMessage).toContain(guidance);
    expect(desk.acts).toBe(0);

    // 观察那一路：一个字节都没拿。
    const looks = desk.looks;
    const observeRefused = await failure(async () => runner({ registration: observeTool, args: { target: target.ref.id, kind: "accessibility-tree" } }));
    expect(observeRefused.code).toBe("UI_SURFACE_REFUSED");
    expect(observeRefused.safeMessage).toContain(`refused: ${reason}`);
    expect(observeRefused.safeMessage).toContain(guidance);
    expect(observeRefused.safeMessage).toContain("Nothing was captured");
    expect(desk.looks).toBe(looks);
    await runtime.shutdown();
  });

  it.each(["allow", "deny", "moved"] as const)("模型观察等待明确批准，拒绝与换页不读内容 %s", async answer => {
    const kit = await agentBench([{ source: "user", effect: "ask", match: { what: "surface", action: "observe" } }]);
    try {
      const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
      const target = kit.runtime.surfaces.attach(desk);
      kit.stage([call("view", "surface-observe", { target: target.ref.id, kind: "window-metadata" }), say("end")]);
      const before: number[] = [];
      const { events } = await kit.run(async event => {
        before.push(desk.looks());
        if (answer === "moved") desk.goTo("org.example.Other");
        await kit.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: answer === "deny" ? "deny" : "allow" });
      });
      expect(before).toEqual([0]);
      expect(desk.looks()).toBe(answer === "allow" ? 1 : 0);
      expect(events.filter(e => e.type === "tool-result")).toMatchObject([{ outcome: answer === "allow" ? "returned" : "failed" }]);
    } finally { await kit.runtime.shutdown(); }
  });

  it("内存驱动在最终读写时核对原身份、范围与取消", async () => {
    const desk = createMemorySurface({ kind: "browser" });
    const old = await fixtureSurfaceTarget(desk);
    desk.goTo();
    await expect(desk.observe("dom", old)).rejects.toThrow();
    const moved = await fixtureSurfaceTarget(desk);
    await expect(desk.perform({ what: "wait", ms: 1 }, { ...moved, scope: "https://other.test" })).rejects.toThrow();
    await expect(desk.observe("dom", { ...moved, assertCurrent() { throw new Error("cancelled"); } })).rejects.toThrow("cancelled");
    expect([desk.looks(), desk.acts()]).toEqual([0, 0]);
  });

  it("**模型那一侧，拒绝是一次没成的工具调用**，不是一次成功", async () => {
    const kit = await agentBench(ALLOW_SURFACES);
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, readiness: "ready" });
    const target = kit.runtime.surfaces.attach(desk);
    const seen = await kit.runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: (await kit.runtime.readClock()).wallTimeMs });
    desk.setReadiness("person-present");
    kit.stage([call("t1", "surface-act", { observation: seen.ref.id, do: "pointer", x: 4, y: 5 }), say("waiting for the person")]);
    const { events } = await kit.run();
    const result = events.find((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(result?.outcome).toBe("failed");
    expect(result?.errorCode).toBe("UI_SURFACE_REFUSED");
    expect(result?.text).toContain("refused: person-present");
    expect(desk.acts()).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**「这一轮里在这个应用里都准」：那一轮不再问，那一轮结束就收回，下一轮照样问**", async () => {
    const kit = await agentBench([ASK_ACTIONS]);
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
    const target = kit.runtime.surfaces.attach(desk);
    const observe = async () =>
      (await kit.runtime.surfaces.observe({ targetRef: target.ref, kind: "window-metadata", nowMs: (await kit.runtime.readClock()).wallTimeMs })).ref.id;
    const IN_THIS_APP: PolicyRule = {
      source: "user",
      effect: "allow", standing: true,
      kinds: ["external_send"],
      match: { what: "surface", surface: "desktop", scope: TEXTEDIT },
      why: "Allowed in TextEdit until this round ends.",
    };

    // 第一轮：第一下问人，人点「这一轮里在这个应用里都准」；第二下不再问。
    const first = await observe();
    kit.stage([
      call("a1", "surface-act", { observation: first, do: "pointer", x: 4, y: 5 }),
      call("a2", "surface-act", { observation: first, do: "pointer", x: 6, y: 7 }),
      say("done"),
    ]);
    let asked = 0;
    const one = await kit.run(async (event, runRef) => {
      asked += 1;
      kit.runtime.effects.remember(IN_THIS_APP, { run: runRef });
      await kit.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" });
    });
    expect(one.events.at(-1)?.type).toBe("completed");
    expect(asked).toBe(1);
    expect(desk.acts()).toBe(2);

    // 那一轮结束了：**装配根真的收回了**——按那一轮的来源再来一笔照样问；再绑是安全的空操作。
    const after = await effectOwner(kit.runtime).prepare(
      {
        kind: "external_send",
        subject: { what: "surface", surface: "desktop", scope: TEXTEDIT, action: "pointer" },
        summary: "late click",
        inputFingerprint: "late-click",
        origin: { run: one.runRef.id },
      },
      await kit.runtime.readClock(),
    );
    expect(after.decision.outcome).toBe("ask");
    expect(() => kit.runtime.effects.remember(IN_THIS_APP, { run: one.runRef })).not.toThrow();

    // 第二轮（另一条会话）：照样问。
    const second = await observe();
    kit.stage([call("b1", "surface-act", { observation: second, do: "pointer", x: 8, y: 9 }), say("done")]);
    let askedAgain = 0;
    const two = await kit.run(async (event) => {
      askedAgain += 1;
      await kit.runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "deny" });
    });
    expect(two.events.at(-1)?.type).toBe("completed");
    expect(askedAgain).toBe(1);
    expect(desk.acts()).toBe(2);
    await kit.runtime.shutdown();
  });
});

describe("测试替身不比真驱动宽", () => {
  it("**切应用只认正好相等的身份**——大小写对不上不替它猜", async () => {
    const desk = createMemorySurface({ kind: "desktop", scope: DESKTOP_NO_APP_SCOPE, apps: [KEYCHAIN] });
    await expect(desk.perform({ what: "app", app: "com.apple.KeychainAccess" }, await fixtureSurfaceTarget(desk))).rejects.toThrow(/exactly/);
    expect(desk.acts()).toBe(0);
    expect(await desk.scope()).toBe(DESKTOP_NO_APP_SCOPE);
  });

  it("**不能用的时候自己也不看、不动，不算次数**", async () => {
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, readiness: "screen-locked" });
    const target = await fixtureSurfaceTarget(desk);
    expect(await desk.readiness?.()).toBe("screen-locked");
    await expect(desk.observe("screenshot", target)).rejects.toMatchObject({ code: "UI_SURFACE_REFUSED", reason: "screen-locked" });
    await expect(desk.perform({ what: "hover", x: 1, y: 1 }, target)).rejects.toMatchObject({ reason: "screen-locked" });
    expect(desk.looks()).toBe(0);
    expect(desk.acts()).toBe(0);
    desk.setReadiness("ready");
    await desk.perform({ what: "hover", x: 1, y: 1 }, target);
    expect(desk.acts()).toBe(1);
  });

  it("**桌面不跳页，浏览器没有菜单**", async () => {
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT });
    await expect(desk.perform({ what: "navigate", url: "https://example.test" }, await fixtureSurfaceTarget(desk))).rejects.toThrow(/does not navigate/);
    const page = createMemorySurface();
    await expect(page.perform({ what: "menu", path: ["File"] }, await fixtureSurfaceTarget(page))).rejects.toThrow(/no application menus/);
    expect(desk.acts() + page.acts()).toBe(0);
  });

  it("**菜单只认目标应用真有的那几条**", async () => {
    const desk = createMemorySurface({ kind: "desktop", scope: TEXTEDIT, menus: [["Format", "Make Plain Text"]] });
    const target = await fixtureSurfaceTarget(desk);
    await expect(desk.perform({ what: "menu", path: ["Format", "Make Rich Text"] }, target)).rejects.toThrow(/no such menu item/);
    await desk.perform({ what: "menu", path: ["Format", "Make Plain Text"] }, target);
    expect(desk.acts()).toBe(1);
  });

  it("**判断收不回的口照脚本答，也会抛**", async () => {
    const desk = createMemorySurface({ kind: "desktop", irreversible: (a) => (a.what === "key" ? "sends" : undefined) });
    const target = await fixtureSurfaceTarget(desk);
    expect(await desk.assess?.({ what: "key", keys: ["cmd", "return"] }, target)).toEqual({ irreversible: true, why: "sends" });
    expect(await desk.assess?.({ what: "hover", x: 1, y: 1 }, target)).toEqual({ irreversible: false });
    const flaky = createMemorySurface({ kind: "desktop", assessThrows: new Error("timeout") });
    await expect(flaky.assess?.({ what: "hover", x: 1, y: 1 }, await fixtureSurfaceTarget(flaky))).rejects.toThrow("timeout");
    expect(desk.assessments()).toBe(2);
  });
});
