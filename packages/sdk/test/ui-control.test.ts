import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { freezeRules, narrowestMatch, type ObservationKind, type PrologueError, type SurfaceKind, type UiAction, type UiControl, type UiSurface, redactSurfaceError } from "../src/index.js";
import { assertScope } from "../src/ui-control/core/index.js";
import { createUiControl } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const CLICK: UiAction = { what: "pointer", x: 10, y: 20, button: "left", clicks: 1 };

/** 这台界面上真的发生过什么。「动作次数为零」得数得出来。 */
interface Screen {
  /** `perform` 被叫了几次。**这就是动作次数。** */
  acts: number;
  /** 看过几次。 */
  looks: number;
  closed: number;
  done: UiAction[];
}

function surface(over: Partial<{
  kind: SurfaceKind;
  identity: () => string;
  scope: () => string;
  bytes: Uint8Array;
  observeThrows: unknown;
  performThrows: unknown;
  screen: Screen;
}> = {}): UiSurface {
  const screen = over.screen;
  return {
    kind: over.kind ?? "browser",
    identity: async () => (over.identity ?? (() => "https://example.com/orders#1"))(),
    scope: async () =>
      (over.scope ??
        (() => ((over.kind ?? "browser") === "browser" ? "https://example.com" : "com.example.Notes")))(),
    observe: async (kind: ObservationKind) => {
      if (screen !== undefined) {
        screen.looks += 1;
      }
      if (over.observeThrows !== undefined) {
        throw over.observeThrows;
      }
      void kind;
      return over.bytes ?? new TextEncoder().encode("<html><body>orders</body></html>");
    },
    perform: async (action: UiAction) => {
      if (screen !== undefined) {
        screen.acts += 1;
        screen.done.push(action);
      }
      if (over.performThrows !== undefined) {
        throw over.performThrows;
      }
    },
    close: async () => {
      if (screen !== undefined) {
        screen.closed += 1;
      }
    },
  };
}

const screen = (): Screen => ({ acts: 0, looks: 0, closed: 0, done: [] });

async function ready(over: Partial<{
  surface: UiSurface;
  screenshots: "redact" | "allow-raw";
  redactScreenshot: (bytes: Uint8Array) => Promise<Uint8Array>;
  limits: { observationTtlMs: number; maxObservationBytes: number };
}> = {}) {
  const runtime = await openForInspection({
    app: APP,
    host: createMemoryHost(),
    // **同一条门**：这一册只把动作递进去，不另开一条。
    rules: [{ source: "user", effect: "allow", match: { what: "surface" } }],
  });
  let ids = 0;
  const control: UiControl = createUiControl({
    chain: effectOwner(runtime),
    store: runtime.resources,
    newId: () => `u-${(ids += 1)}`,
    ...(over.limits === undefined ? {} : { limits: over.limits }),
    ...(over.screenshots === undefined ? {} : { screenshots: over.screenshots }),
    ...(over.redactScreenshot === undefined ? {} : { redactScreenshot: over.redactScreenshot }),
  });
  const target = control.attach(over.surface ?? surface());
  return { runtime, control, target, now: await runtime.readClock() };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

/** 走一遍：看一眼 → 准备 → 批 → 点。 */
async function fullCycle(
  kit: Awaited<ReturnType<typeof ready>>,
  over: Partial<{ action: UiAction; atMs: number; observeAtMs: number }> = {},
) {
  const observation = await kit.control.observe({
    targetRef: kit.target.ref,
    kind: "dom",
    nowMs: over.observeAtMs ?? 0,
  });
  const proposal = await kit.control.prepare({
    observationRef: observation.ref,
    action: over.action ?? CLICK,
    now: kit.now,
    nowMs: over.observeAtMs ?? 0,
  });
  const receipt = await kit.control.perform({
    effectRef: proposal.effect.ref,
    nowMs: over.atMs ?? 0,
  });
  return { observation, proposal, receipt };
}

describe("浏览器和桌面走同一套观察与动作", () => {
  it.each(["browser", "desktop"] as const)("**%s 上是同一条路**", async (kind) => {
    const seen = screen();
    const kit = await ready({ surface: surface({ kind, screen: seen }) });
    const { receipt } = await fullCycle(kit);
    expect(receipt.state).toBe("completed");
    expect(receipt.actions).toBe(1);
    expect(seen.done).toEqual([CLICK]);
    expect(kit.control.get(kit.target.ref)?.kind).toBe(kind);
    await kit.runtime.shutdown();
  });

  it("**四种动作都递得进去,而且原样到达**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const actions: readonly UiAction[] = [
      CLICK,
      { what: "key", keys: ["cmd", "s"] },
      { what: "navigate", url: "https://example.com/next" },
      { what: "wait", ms: 5 },
    ];
    for (const action of actions) {
      await fullCycle(kit, { action });
    }
    expect(seen.done).toEqual(actions);
    await kit.runtime.shutdown();
  });
});

describe("观察：正文只给引用，是数据不是指令", () => {
  it("**回来的是引用,不是整棵 DOM**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(observation.body.kind).toBe("resource");
    // 引用取得回正文——但正文没躺在观察这条记录里。
    expect(JSON.stringify(observation)).not.toContain("orders</body>");
    const chunk = kit.runtime.resources.read(observation.body, 0);
    expect(new TextDecoder().decode(chunk.bytes)).toContain("orders");
    await kit.runtime.shutdown();
  });

  it("**带时效,但那一刻的页面身份不跟着记录走**", async () => {
    /*
     * 身份原文是驱动报回来的，`?token=` 常待在那儿——和 `redactSurfaceError`
     * 挡的是同一个来源、同一个字符串。这份记录会被 App 序列化进日志，
     * 所以原文留在册子内部，不在这上面。
     */
    const kit = await ready({
      surface: surface({ identity: () => "https://example.com/orders?token=sk-live-9f3" }),
      limits: { observationTtlMs: 5_000, maxObservationBytes: 1_000 },
    });
    const one = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 1_000 });
    expect(one.takenAtMs).toBe(1_000);
    expect(one.expiresAtMs).toBe(6_000);
    const serialized = JSON.stringify(one);
    expect(serialized).not.toContain("sk-live-9f3");
    // 连站点都不留——**外流的不是「脱敏之后那份」，是一份都不外流**。
    expect(serialized).not.toContain("example.com");
    await kit.runtime.shutdown();
  });

  it("**超界整份失败,不给半份**", async () => {
    const kit = await ready({
      surface: surface({ bytes: new Uint8Array(2_000) }),
      limits: { observationTtlMs: 5_000, maxObservationBytes: 1_000 },
    });
    const error = await failure(() =>
      kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 }),
    );
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    await kit.runtime.shutdown();
  });
});

describe("截图按策略脱敏", () => {
  it("**默认脱敏,没装脱敏器就明确不可用**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const error = await failure(() =>
      kit.control.observe({ targetRef: kit.target.ref, kind: "screenshot", nowMs: 0 }),
    );
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    expect(error.safeMessage).toContain("redactor");
    await kit.runtime.shutdown();
  });

  it("**装了脱敏器,进资源库的是脱敏之后那份**", async () => {
    const kit = await ready({
      surface: surface({ bytes: new TextEncoder().encode("raw-pixels-with-a-password") }),
      redactScreenshot: async () => new TextEncoder().encode("redacted"),
    });
    const observation = await kit.control.observe({
      targetRef: kit.target.ref,
      kind: "screenshot",
      nowMs: 0,
    });
    const chunk = kit.runtime.resources.read(observation.body, 0);
    const body = new TextDecoder().decode(chunk.bytes);
    expect(body).toBe("redacted");
    expect(body).not.toContain("password");
    await kit.runtime.shutdown();
  });

  it("**明说要原图才给原图**", async () => {
    const kit = await ready({
      surface: surface({ bytes: new TextEncoder().encode("raw-pixels") }),
      screenshots: "allow-raw",
    });
    const observation = await kit.control.observe({
      targetRef: kit.target.ref,
      kind: "screenshot",
      nowMs: 0,
    });
    expect(new TextDecoder().decode(kit.runtime.resources.read(observation.body, 0).bytes)).toBe("raw-pixels");
    await kit.runtime.shutdown();
  });

  it("**非截图那几种不经脱敏器**", async () => {
    let redacted = 0;
    const kit = await ready({
      redactScreenshot: async (bytes) => {
        redacted += 1;
        return bytes;
      },
    });
    await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    await kit.control.observe({ targetRef: kit.target.ref, kind: "accessibility-tree", nowMs: 0 });
    expect(redacted).toBe(0);
    await kit.runtime.shutdown();
  });
});

describe("观察旧了就不得再点", () => {
  it("**过期的观察连提案都不给**", async () => {
    const seen = screen();
    const kit = await ready({
      surface: surface({ screen: seen }),
      limits: { observationTtlMs: 1_000, maxObservationBytes: 1_000 },
    });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const error = await failure(() =>
      kit.control.prepare({ observationRef: observation.ref, action: CLICK, now: kit.now, nowMs: 1_000 }),
    );
    expect(error.code).toBe("UI_OBSERVATION_STALE");
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**准备时还新鲜,执行时过期了 → 动作次数为零**", async () => {
    const seen = screen();
    const kit = await ready({
      surface: surface({ screen: seen }),
      limits: { observationTtlMs: 1_000, maxObservationBytes: 1_000 },
    });
    const { receipt } = await fullCycle(kit, { observeAtMs: 0, atMs: 2_000 });
    expect(receipt.state).toBe("failed");
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**页面跳走了 → 动作次数为零**,哪怕时间上还新鲜", async () => {
    const seen = screen();
    let where = "https://example.com/orders#1";
    const kit = await ready({ surface: surface({ screen: seen, identity: () => where }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    // 人还没点完「允许」，页面自己跳走了。
    where = "https://example.com/checkout";
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).toBe("failed");
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**只差一个查询串也算跳走**——身份是原样比对,不是脱敏之后再比", async () => {
    /*
     * 原文不外流，但**比对仍然照原文**。脱敏之后再比的话，`?page=1` 和
     * `?page=2` 会算成同一页——而那一下按坐标的点击，点到的是另一行。
     */
    const seen = screen();
    let where = "https://example.com/orders?page=1";
    const kit = await ready({ surface: surface({ screen: seen, identity: () => where }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    where = "https://example.com/orders?page=2";
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).toBe("failed");
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**问不出现在是哪一页也不点**", async () => {
    const seen = screen();
    let ask = 0;
    const kit = await ready({
      surface: surface({
        screen: seen,
        identity: () => {
          ask += 1;
          if (ask > 1) {
            throw new Error("the tab went away");
          }
          return "https://example.com/orders#1";
        },
      }),
    });
    const { receipt } = await fullCycle(kit);
    expect(receipt.state).toBe("failed");
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });
});

describe("过门：动作仍然是副作用", () => {
  it("**拒绝界面动作的策略下动作次数为零**", async () => {
    const seen = screen();
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "deny", kinds: ["external_send"], match: { what: "surface" } }],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ screen: seen }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = await control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: await runtime.readClock(),
      nowMs: 0,
    });
    expect(proposal.decision.outcome).toBe("deny");
    const receipt = await control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).toBe("denied");
    // **不因为是「点一下」就跳过授权。**
    expect(seen.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**等一下也过门**——显式规则拦得住它，不留一个能绕行的动作种类", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "deny", match: { what: "surface", action: "wait" } }],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface());
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = await control.prepare({
      observationRef: observation.ref,
      action: { what: "wait", ms: 5 },
      now: await runtime.readClock(),
      nowMs: 0,
    });
    expect(proposal.decision).toMatchObject({ outcome: "deny", reason: "rule-deny" });
    await runtime.shutdown();
  });

  it("**只放行只读的策略,放不过一次点击**", async () => {
    /*
     * 「让它随便看」是一条很常见的规则。动作要是被归成只读，那条规则
     * 就顺手把点击也放过去了——而写规则的人从没打算允许这件事。
     * `ask-all` 档下本机改动默认要问，只读那条规则替它免不掉。
     */
    const seen = screen();
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      approvalPolicy: { tier: "ask-all" },
      rules: [
        { source: "user", effect: "allow", kinds: ["read"], match: { what: "surface" } },
      ],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ screen: seen }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    for (const action of [CLICK, { what: "key", keys: ["Enter"] } as UiAction]) {
      const proposal = await control.prepare({
        observationRef: observation.ref,
        action,
        now: await runtime.readClock(),
        nowMs: 0,
      });
      expect(proposal.decision.outcome, action.what).not.toBe("allow");
    }
    expect(seen.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**换了一次观察就是另一笔**——旧画面上那份批准不跟过来", async () => {
    const kit = await ready();
    const first = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const one = await kit.control.prepare({
      observationRef: first.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    // 又看了一眼（页面可能已经变了，也可能没变——不由这一册猜）。
    const second = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const two = await kit.control.prepare({
      observationRef: second.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    // 同一个坐标、同一个键——**但绑的不是同一次观察**，所以不是同一笔。
    expect(two.effect.ref.id).not.toBe(one.effect.ref.id);
    await kit.runtime.shutdown();
  });

  it("**同一次观察上的两个动作也是两笔**——批了点击不等于批了跳页", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const click = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const go = await kit.control.prepare({
      observationRef: observation.ref,
      action: { what: "navigate", url: "https://example.com/checkout" },
      now: kit.now,
      nowMs: 0,
    });
    expect(go.effect.ref.id).not.toBe(click.effect.ref.id);
    await kit.runtime.shutdown();
  });

  it("**同一份批准点两次,只动一次**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    // 栅栏在链上。**一次。**
    expect(seen.acts).toBe(1);
    await kit.runtime.shutdown();
  });

  it("**摘要里不放要打的字**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const secret = new TextEncoder().encode("hunter2");
    const stage = kit.runtime.resources.stage({
      mediaKind: "text",
      byteLength: secret.byteLength,
      label: "typed text",
    });
    stage.write(secret);
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: { what: "text", body: stage.publish().ref },
      now: kit.now,
      nowMs: 0,
    });
    expect(proposal.effect.proposal.summary).not.toContain("hunter2");
    expect(proposal.effect.proposal.summary).toContain("resource");
    await kit.runtime.shutdown();
  });
});

describe("等待 / 取消：放弃了就不动手", () => {
  it("**动手之前放弃 → 动作次数为零**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const receipt = await kit.control.perform({
      effectRef: proposal.effect.ref,
      nowMs: 0,
      cancelled: () => true,
    });
    expect(receipt.state).toBe("failed");
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**没放弃就照做**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const receipt = await kit.control.perform({
      effectRef: proposal.effect.ref,
      nowMs: 0,
      cancelled: () => false,
    });
    expect(receipt.state).toBe("completed");
    expect(seen.acts).toBe(1);
    await kit.runtime.shutdown();
  });

  it("**一次等待也拦得住**——等和执行都可能很久", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: { what: "wait", ms: 10_000 },
      now: kit.now,
      nowMs: 0,
    });
    const receipt = await kit.control.perform({
      effectRef: proposal.effect.ref,
      nowMs: 0,
      cancelled: () => true,
    });
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });
});

describe("关闭之后动作次数必须为零", () => {
  it("**关了就看不了**", async () => {
    const kit = await ready();
    await kit.control.close(kit.target.ref);
    expect(
      (await failure(() => kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 }))).code,
    ).toBe("UI_TARGET_UNAVAILABLE");
    await kit.runtime.shutdown();
  });

  it("**关了就准备不了**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    await kit.control.close(kit.target.ref);
    expect(
      (await failure(() =>
        kit.control.prepare({ observationRef: observation.ref, action: CLICK, now: kit.now, nowMs: 0 }),
      )).code,
    ).toBe("UI_TARGET_UNAVAILABLE");
    await kit.runtime.shutdown();
  });

  it("**批过了但中途关了 → 动作次数为零**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    await kit.control.close(kit.target.ref);
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).toBe("failed");
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**关两次只真的关一次**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    await kit.control.close(kit.target.ref);
    await kit.control.close(kit.target.ref);
    expect(seen.closed).toBe(1);
    expect(kit.control.get(kit.target.ref)?.open).toBe(false);
    await kit.runtime.shutdown();
  });
});

describe("动作本身不成立就不准备", () => {
  it("**坐标不是数**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(
      (
        await failure(() =>
          kit.control.prepare({
            observationRef: observation.ref,
            action: { what: "pointer", x: Number.NaN, y: 1, button: "left", clicks: 1 },
            now: kit.now,
            nowMs: 0,
          }),
        )
      ).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });

  it("**等待是负数**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(
      (
        await failure(() =>
          kit.control.prepare({
            observationRef: observation.ref,
            action: { what: "wait", ms: -1 },
            now: kit.now,
            nowMs: 0,
          }),
        )
      ).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });

  it("**别处准备的那一笔派不出去**", async () => {
    const kit = await ready();
    const stray = await effectOwner(kit.runtime).prepare(
      {
        kind: "local_write",
        subject: { what: "other", label: "ui:browser:pointer" },
        summary: "not through this control",
        inputFingerprint: "stray",
      },
      kit.now,
    );
    expect(
      (await failure(() => kit.control.perform({ effectRef: stray.ref, nowMs: 0 }))).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });

  it("**没挂上的目标看不了**", async () => {
    const kit = await ready();
    expect(
      (
        await failure(() =>
          kit.control.observe({
            targetRef: { kind: "ui-target", id: "nope", revision: 1 },
            kind: "dom",
            nowMs: 0,
          }),
        )
      ).code,
    ).toBe("UI_TARGET_UNAVAILABLE");
    await kit.runtime.shutdown();
  });
});

describe("驱动说的话也不可信：脱一遍再走", () => {
  it("**地址栏那一截不跟着回执走**", async () => {
    const seen = screen();
    const kit = await ready({
      surface: surface({
        screen: seen,
        performThrows: new Error(
          "click failed at https://example.com/orders?token=sk-live-9f3&page=2 (/Users/me/driver.js:12)",
        ),
      }),
    });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    // 令牌最常待的地方就是查询串，而它对「为什么没点成」一点用都没有。
    expect(receipt.why).not.toContain("sk-live-9f3");
    expect(receipt.why).not.toContain("/Users/me");
    // 但**说得出是哪一页**——路径那一截留着。
    expect(receipt.why).toContain("https://example.com/orders");
    await kit.runtime.shutdown();
  });

  it("**栈不跟着走**", () => {
    const text = redactSurfaceError(
      new Error("boom\n    at run (/private/tmp/x.js:1:1)\n    at go (/private/tmp/y.js:2:2)"),
    );
    expect(text).toBe("boom");
  });

  it("**没什么可脱的就原样**", () => {
    expect(redactSurfaceError(new Error("the element was not visible"))).toBe("the element was not visible");
  });
});

describe("崩溃且结果未知不自动重放", () => {
  it("**那一下自己炸了 → 失败,而且不重来**", async () => {
    const seen = screen();
    const kit = await ready({
      surface: surface({ screen: seen, performThrows: new Error("the driver crashed") }),
    });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const first = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(first.state).toBe("failed");
    // 再叫一次撞在栅栏上——**不自动再点一次**。
    await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(seen.acts).toBe(1);
    await kit.runtime.shutdown();
  });

  it("**结果未知的留在对账里,不是失败**", async () => {
    const uncertain = new Error("the click may or may not have landed") as Error & { code: string };
    uncertain.code = "EFFECT_RECONCILE_REQUIRED";
    const kit = await ready({ surface: surface({ performThrows: uncertain }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).toBe("reconcile-required");
    expect(kit.runtime.effects.openEffects()).toHaveLength(1);
    await kit.runtime.shutdown();
  });
});

/**
 * **规则说得出「对谁动手」。**
 *
 * 这一组是这一册存在的理由里最晚补上的那一条。在它之前，策略主体是
 * `ui:browser:pointer`——界面种类加动作种类，写得出「禁止点桌面」，
 * 写不出「可以点浏览器，但别碰网银」。而后者才是人真正想说的那句。
 */
describe("按这一家、按这个应用挑目标", () => {
  /** 只放行指定 scope 的那一条规则；`ask-all` 档下其余本机改动落到默认询问。 */
  async function withRules(
    rules: Parameters<typeof openForInspection>[0]["rules"],
    over: Parameters<typeof surface>[0] = {},
  ) {
    const seen = screen();
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      approvalPolicy: { tier: "ask-all" },
      rules: rules as NonNullable<Parameters<typeof openForInspection>[0]["rules"]>,
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ ...over, screen: seen }));
    return { runtime, control, target, seen, now: await runtime.readClock() };
  }

  async function outcomeOn(
    scope: string,
    match: NonNullable<Parameters<typeof openForInspection>[0]["rules"]>[number]["match"],
    over: Parameters<typeof surface>[0] = {},
  ) {
    const kit = await withRules(
      [{ source: "user", effect: "allow", ...(match === undefined ? {} : { match }) }],
      { ...over, scope: () => scope },
    );
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    await kit.runtime.shutdown();
    return proposal.decision.outcome;
  }

  it("**放行的是这一家，别家落到默认询问**", async () => {
    const match = { what: "surface", scope: "https://github.com" } as const;
    expect(await outcomeOn("https://github.com", match)).toBe("allow");
    expect(await outcomeOn("https://bank.example", match)).toBe("ask");
  });

  it("**`https://bank.example` 的规则吃不进 `bank.example.evil.com`**", async () => {
    /*
     * 上一版的主体走 `{ what: "other", labelPrefix }`——**前缀匹配**，
     * 于是一条给 `https://bank.example` 写的规则会顺带盖住
     * `https://bank.example.evil.com`。`network` 那一类早就踩过这个洞，
     * 所以这一类一律精确比。
     */
    const match = { what: "surface", scope: "https://bank.example" } as const;
    expect(await outcomeOn("https://bank.example", match)).toBe("allow");
    expect(await outcomeOn("https://bank.example.evil.com", match)).toBe("ask");
  });

  it("**桌面按应用身份挑，`com.acme.Notes` 吃不进 `com.acme.NotesEvil`**", async () => {
    const match = { what: "surface", surface: "desktop", scope: "com.acme.Notes" } as const;
    const desktop = { kind: "desktop" } as const;
    expect(await outcomeOn("com.acme.Notes", match, desktop)).toBe("allow");
    expect(await outcomeOn("com.acme.NotesEvil", match, desktop)).toBe("ask");
    expect(await outcomeOn("com.acme.Vault", match, desktop)).toBe("ask");
  });

  it("**挑界面种类的规则不会认错另一种**", async () => {
    const match = { what: "surface", surface: "browser" } as const;
    expect(await outcomeOn("https://example.com", match)).toBe("allow");
    expect(await outcomeOn("com.example.Notes", match, { kind: "desktop" })).toBe("ask");
  });

  it("**一条只挑动作的规则管所有目标**——「哪儿都不许往外传文件」写得出来", async () => {
    const kit = await withRules([
      { source: "user", effect: "allow", match: { what: "surface" } },
      { source: "user", effect: "deny", match: { what: "surface", action: "upload" } },
    ]);
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const click = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const send = await kit.control.prepare({
      observationRef: observation.ref,
      action: { what: "upload", from: ["work", "notes.txt"] },
      now: kit.now,
      nowMs: 0,
    });
    expect(click.decision.outcome).toBe("allow");
    expect(send.decision.outcome).toBe("deny");
    await kit.runtime.shutdown();
  });

  it("**地址栏那一截进不了策略主体**", async () => {
    /*
     * `de79267e` 把身份原文从交给 App 的观察记录上挪走了。这一条守的
     * 是同一个字符串的另一条出路：**策略主体会进副作用账和审计投影**，
     * 一册之内不该只关一扇门。
     */
    const kit = await withRules([{ source: "user", effect: "allow", match: { what: "surface" } }], {
      identity: () => "https://example.com/pay?token=super-secret",
      scope: () => "https://example.com",
    });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    expect(JSON.stringify(proposal.effect.proposal)).not.toContain("super-secret");
    expect(proposal.effect.proposal.subject).toEqual({
      what: "surface",
      surface: "browser",
      scope: "https://example.com",
      action: "pointer",
    });
    await kit.runtime.shutdown();
  });

  it("**批过一次是批了「在这一家操作」，不是把上传也批了**", async () => {
    /*
     * `narrowestMatch` 从一次界面动作推出来的规则记**这一家**（哪一台、哪个 origin），不锁动作：
     * 点过一次之后打字、跳页不再问。上传把本机文件送出去，仍按动作记。
     */
    expect(
      narrowestMatch({ what: "surface", surface: "browser", scope: "https://github.com", action: "pointer" }),
    ).toEqual({ what: "surface", surface: "browser", scope: "https://github.com" });
    expect(
      narrowestMatch({ what: "surface", surface: "browser", scope: "https://github.com", action: "upload" }),
    ).toEqual({ what: "surface", surface: "browser", scope: "https://github.com", action: "upload" });
  });

  it("**每一家问一次**：第一次点要问，记住之后同一家的点击、打字不再问，换一家照样问；悬停、滚动从来不问", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    let ids = 0;
    const control = createUiControl({ chain: effectOwner(runtime), store: runtime.resources, newId: () => `site-${(ids += 1)}` });
    let origin = "https://github.com";
    const target = control.attach(surface({ identity: () => origin, scope: () => origin }));
    const act = async (action: UiAction) => {
      const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
      return control.prepare({ observationRef: observation.ref, action, now: await runtime.readClock(), nowMs: 0 });
    };
    const first = await act(CLICK);
    expect(first.decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect((await act({ what: "hover", x: 1, y: 1 })).decision.outcome).toBe("allow");
    expect((await act({ what: "scroll", x: 1, y: 1, dx: 0, dy: 40 })).decision.outcome).toBe("allow");
    await runtime.effects.answer(first.effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "session" } });
    expect((await act(CLICK)).decision).toMatchObject({ outcome: "allow", reason: "standing-approval" });
    const typed = new TextEncoder().encode("hi");
    const stage = runtime.resources.stage({ mediaKind: "text", byteLength: typed.byteLength, label: "typed text" });
    stage.write(typed);
    expect((await act({ what: "text", body: stage.publish().ref })).decision.reason).toBe("standing-approval");
    expect((await act({ what: "key", keys: ["Enter"] })).decision.reason).toBe("standing-approval");
    origin = "https://bank.example";
    expect((await act(CLICK)).decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    await runtime.shutdown();
  });

  /** 一台挂好的浏览器界面：`act` 每次现看一眼再准备，`allow` 点允许并记在这一会话。 */
  async function siteKit(start: string) {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    let ids = 0;
    const control = createUiControl({ chain: effectOwner(runtime), store: runtime.resources, newId: () => `kit-${(ids += 1)}` });
    let origin = start;
    const target = control.attach(surface({ identity: () => origin, scope: () => origin }));
    const act = async (action: UiAction) => {
      const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
      return control.prepare({ observationRef: observation.ref, action, now: await runtime.readClock(), nowMs: 0 });
    };
    const allow = async (proposal: Awaited<ReturnType<typeof act>>) =>
      runtime.effects.answer(proposal.effect.pending!.ref, { kind: "effect-approval", answer: "allow", remember: { scope: "session" } });
    return { runtime, act, allow, move: (next: string) => { origin = next; } };
  }

  it("**记住了这一家的点击，上传照样问**：整家的批准不替人批「把本机文件传出去」", async () => {
    const kit = await siteKit("https://github.com");
    await kit.allow(await kit.act(CLICK));
    expect((await kit.act(CLICK)).decision.reason).toBe("standing-approval");
    const upload = await kit.act({ what: "upload", from: ["work", "notes.txt"] });
    expect(upload.decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    await kit.runtime.shutdown();
  });

  it("**同源跳页盖得住，跨源跳页按目的地问**：记住后目的地那一家不再问", async () => {
    const kit = await siteKit("https://github.com");
    await kit.allow(await kit.act(CLICK));
    const same = await kit.act({ what: "navigate", url: "https://github.com/settings" });
    expect(same.decision.reason).toBe("standing-approval");
    const away = await kit.act({ what: "navigate", url: "https://evil.example/?leak=1" });
    expect(away.decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect(away.effect.proposal.subject).toMatchObject({ scope: "https://evil.example", action: "navigate" });
    await kit.allow(away);
    expect((await kit.act({ what: "navigate", url: "https://evil.example/other" })).decision.reason).toBe("standing-approval");
    await kit.runtime.shutdown();
  });

  it("**跳页目的地和规则同一个归一化**：`https://bank.example./` 躲不过写给 `https://bank.example` 的拒绝", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "deny", match: { what: "surface", surface: "browser", scope: "https://bank.example" } }],
    });
    let ids = 0;
    const control = createUiControl({ chain: effectOwner(runtime), store: runtime.resources, newId: () => `dot-${(ids += 1)}` });
    const target = control.attach(surface({ identity: () => "https://github.com", scope: () => "https://github.com" }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = await control.prepare({ observationRef: observation.ref, action: { what: "navigate", url: "https://bank.example./login" }, now: await runtime.readClock(), nowMs: 0 });
    expect(proposal.decision).toMatchObject({ outcome: "deny", reason: "rule-deny" });
    expect(proposal.effect.proposal.subject).toMatchObject({ scope: "https://bank.example" });
    await runtime.shutdown();
  });

  it("**占位页上的批准只记这一个动作**：`about:blank` 不是哪一家，记成整家等于记成到处都行", async () => {
    const kit = await siteKit("about:blank");
    await kit.allow(await kit.act(CLICK));
    expect((await kit.act(CLICK)).decision.reason).toBe("standing-approval");
    expect((await kit.act({ what: "key", keys: ["Enter"] })).decision.outcome).toBe("ask");
    await kit.runtime.shutdown();
  });
});

describe("驱动报的 scope 得是粗粒度的那一个", () => {
  it.each([
    ["https://example.com/orders", "带路径"],
    ["https://example.com/?token=x", "带查询串"],
    ["https://example.com#top", "带片段"],
    ["example.com", "不是 URL"],
    ["", "空的"],
  ])("**浏览器：`%s` 当场拒**（%s）", (raw) => {
    expect(fail(() => assertScope("browser", raw)).code).toBe("UI_SCOPE_INVALID");
  });

  it("**浏览器：origin 收下**，同一 origin 的别种写法归一化成规范形而不是拒", () => {
    expect(assertScope("browser", "https://example.com")).toBe("https://example.com");
    expect(assertScope("browser", "https://example.com:8443")).toBe("https://example.com:8443");
    expect(assertScope("browser", " https://example.com ")).toBe("https://example.com");
    expect(assertScope("browser", "https://example.com/")).toBe("https://example.com");
    expect(assertScope("browser", "HTTPS://Example.COM:443")).toBe("https://example.com");
    expect(assertScope("browser", " about:blank\n")).toBe("about:blank");
  });

  it("**浏览器：带凭据的照样拒**——不能让账号口令跟着声明进安装摘要，空的那一段也算", () => {
    expect(fail(() => assertScope("browser", "https://user:secret@example.com")).code).toBe("UI_SCOPE_INVALID");
    expect(fail(() => assertScope("browser", "https://:@a.com")).code).toBe("UI_SCOPE_INVALID");
    expect(fail(() => assertScope("browser", "https://@a.com")).code).toBe("UI_SCOPE_INVALID");
  });

  it("**浏览器：主机名末尾的点去掉**——`example.com.` 和 `example.com` 是同一台", () => {
    expect(assertScope("browser", "https://example.com.")).toBe("https://example.com");
    expect(assertScope("browser", "https://example.com.:8443/")).toBe("https://example.com:8443");
  });

  it("**规则那一侧的浏览器 scope 冻结时用同一个归一化**，写法不同也认得上", () => {
    const [rule] = freezeRules([
      { source: "user", effect: "deny", match: { what: "surface", surface: "browser", scope: "HTTPS://Bank.example./" } },
    ]);
    expect(rule?.match).toEqual({ what: "surface", surface: "browser", scope: "https://bank.example" });
    const [untyped] = freezeRules([{ source: "user", effect: "deny", match: { what: "surface", scope: "https://Bank.example:443" } }]);
    expect(untyped?.match).toEqual({ what: "surface", scope: "https://bank.example" });
    const [desktop] = freezeRules([{ source: "user", effect: "deny", match: { what: "surface", surface: "desktop", scope: "com.Apple.Notes" } }]);
    expect(desktop?.match).toEqual({ what: "surface", surface: "desktop", scope: "com.Apple.Notes" });
    expect(fail(() => freezeRules([{ source: "user", effect: "deny", match: { what: "surface", surface: "browser", scope: "https://bank.example/pay?token=x" } }])).code).toBe("UI_SCOPE_INVALID");
  });

  it("**浏览器：还没打开网站的空白页报 `about:blank`**，别的 about: 页不收", () => {
    expect(assertScope("browser", "about:blank")).toBe("about:blank");
    expect(fail(() => assertScope("browser", "about:blank#x")).code).toBe("UI_SCOPE_INVALID");
    expect(fail(() => assertScope("browser", "null")).code).toBe("UI_SCOPE_INVALID");
  });

  it.each([
    ["/Applications/Notes.app", "绝对路径"],
    ["~/Downloads/Thing.app", "家目录"],
    ["C:\\Program Files\\Thing.exe", "Windows 路径"],
  ])("**桌面：`%s` 当场拒**（%s）", (raw) => {
    /*
     * 按二进制文件在哪儿认应用是**可伪造的**——把一份可执行文件放到
     * 那个位置上，规则就认了它。要的是 bundle id / AUMID / 签名主体。
     */
    expect(fail(() => assertScope("desktop", raw)).code).toBe("UI_SCOPE_INVALID");
  });

  it("**桌面：应用身份才收**", () => {
    expect(assertScope("desktop", "com.apple.Safari")).toBe("com.apple.Safari");
    expect(assertScope("desktop", "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App")).toBe(
      "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App",
    );
  });

  it("**驱动报了一整条 URL，观察当场失败**——不是悄悄记下来", async () => {
    const kit = await ready({ surface: surface({ scope: () => "https://example.com/pay?token=x" }) });
    expect(
      (await failure(() => kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 }))).code,
    ).toBe("UI_SCOPE_INVALID");
    await kit.runtime.shutdown();
  });
});

describe("往外传文件是一种说得出口的动作", () => {
  it("**上传归 `external_send`，一条「本机随便改」的规则放不过去**", async () => {
    const seen = screen();
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      rules: [{ source: "user", effect: "allow", match: { what: "surface", action: "pointer" } }],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ screen: seen }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const now = await runtime.readClock();
    const click = await control.prepare({ observationRef: observation.ref, action: CLICK, now, nowMs: 0 });
    const send = await control.prepare({
      observationRef: observation.ref,
      action: { what: "upload", from: ["work", "notes.txt"] },
      now,
      nowMs: 0,
    });
    expect(click.decision.outcome).toBe("allow");
    // 放行点击的规则盖不住上传：上传把本机的字节送出这台机器，落到往外送的默认询问。
    expect(send.decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect(seen.acts).toBe(0);
    await runtime.shutdown();
  });

  it("**送出去的是哪个文件写在摘要里**——「上传一个文件」里没有人要判断的那件事", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: { what: "upload", from: ["work", "notes.txt"] },
      now: kit.now,
      nowMs: 0,
    });
    expect(proposal.effect.proposal.summary).toContain("work/notes.txt");
    await kit.runtime.shutdown();
  });

  it.each([
    [{ what: "upload", from: [".ssh", "id_rsa"] } as UiAction, "把私钥传出去"],
    [{ what: "download", to: [".ssh", "authorized_keys"] } as UiAction, "把下载落到私钥目录"],
  ])("**撞在任何姿态都拒的那张表上：零传输**（%#，%s）", async (action) => {
    /*
     * 这一笔的策略主体是**那一家网站**，而那张地板表管的是**路径**——
     * 两者对不上，所以不在准备阶段照它核一遍的话，`.ssh` 那条地板
     * 根本不会被问到。核的是同一张表，不是这一册自己再写一份。
     */
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(
      (
        await failure(() =>
          kit.control.prepare({ observationRef: observation.ref, action, now: kit.now, nowMs: 0 }),
        )
      ).code,
    ).toBe("UI_ACTION_DENIED");
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });

  it("**没有路径的传输不成立**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(
      (
        await failure(() =>
          kit.control.prepare({
            observationRef: observation.ref,
            action: { what: "upload", from: [] },
            now: kit.now,
            nowMs: 0,
          }),
        )
      ).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });
});

describe("判过之后这一家就不许再换", () => {
  it("**身份对得上但 scope 变了：动作次数为零**", async () => {
    /*
     * 这一条不是「再核一遍身份」的重复。身份是**驱动自己定义的不透明
     * 串**——一台拿标签页 id 当身份的驱动在跳站之后照样对得上，而那时
     * 候人批的那一家已经不是眼前这一家了。规则是照着 scope 判的，判过
     * 之后它就不许再变。
     */
    const seen = screen();
    let where = "https://github.com";
    const kit = await ready({
      surface: surface({
        screen: seen,
        // 身份一直是同一个标签页——**它对得上**。
        identity: () => "tab-7",
        scope: () => where,
      }),
    });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = await kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    expect(proposal.decision.outcome).toBe("allow");
    where = "https://bank.example";
    const receipt = await kit.control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    expect(receipt.state).not.toBe("completed");
    expect(receipt.actions).toBe(0);
    expect(seen.acts).toBe(0);
    await kit.runtime.shutdown();
  });
});

describe("跨源导航收紧：不让已批站点给未授权目标免审批放行", () => {
  it("同源直放、从空白页跳走照样过它那边的询问规则、未授权或显式 ask 目标必须待批、deny 目标直接拒绝", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "allow", standing: true, match: { what: "surface", surface: "browser", scope: "https://trusted.example" } },
        { source: "user", effect: "ask", match: { what: "surface", surface: "browser", action: "navigate" } },
        { source: "user", effect: "ask", match: { what: "surface", surface: "browser", scope: "https://review.example" } },
        { source: "user", effect: "deny", match: { what: "surface", surface: "browser", scope: "https://evil.example" } },
      ],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `nav-${(ids += 1)}`,
    });
    const now = await runtime.readClock();
    try {
      const trustedTarget = control.attach(surface({
        identity: () => "https://trusted.example/home",
        scope: () => "https://trusted.example",
      }));
      const trustedObs = await control.observe({ targetRef: trustedTarget.ref, kind: "dom", nowMs: 0 });

      // ① 已批准站点同源跳转仍直接 authorized。
      const sameOrigin = await control.prepare({
        observationRef: trustedObs.ref,
        action: { what: "navigate", url: "https://trusted.example/settings" },
        now,
        nowMs: 0,
      });
      expect(sameOrigin.effect.state).toBe("authorized");

      // ② about:blank -> 已批准站点仍在 about:blank 需审批。
      const blankTarget = control.attach(surface({
        identity: () => "about:blank",
        scope: () => "about:blank",
      }));
      const blankObs = await control.observe({ targetRef: blankTarget.ref, kind: "dom", nowMs: 1 });
      const fromBlank = await control.prepare({
        observationRef: blankObs.ref,
        action: { what: "navigate", url: "https://trusted.example/home" },
        now,
        nowMs: 1,
      });
      // 跨源跳页这一笔对的是目的地；离开空白页时，它那边「跳页都要问」的显式规则照样递进来。
      expect(fromBlank.effect.state).toBe("awaiting-approval");
      expect(fromBlank.effect.pending).toBeDefined();
      expect(fromBlank.effect.proposal.subject).toMatchObject({ what: "surface", scope: "https://trusted.example", action: "navigate" });

      // ③ 已批准站点 -> 未授权（命中兜底 ask）或显式 ask 目标源必须进入 awaiting-approval；gate.restrict="allow" 也不能削弱。
      const toUnapproved = await control.prepare({
        observationRef: trustedObs.ref,
        action: { what: "navigate", url: "https://untrusted.example/phish" },
        now,
        nowMs: 2,
      });
      expect(toUnapproved.effect.state).toBe("awaiting-approval");
      expect(toUnapproved.effect.pending).toBeDefined();

      const toExplicitAsk = await control.prepare({
        observationRef: trustedObs.ref,
        action: { what: "navigate", url: "https://review.example/checkout" },
        now,
        nowMs: 3,
        gate: { restrict: "allow" },
      });
      expect(toExplicitAsk.effect.state).toBe("awaiting-approval");
      expect(toExplicitAsk.effect.pending).toBeDefined();

      // ④ 已批准站点 -> deny 目标源直接拒绝。
      const toDenied = await control.prepare({
        observationRef: trustedObs.ref,
        action: { what: "navigate", url: "https://evil.example/exfil" },
        now,
        nowMs: 4,
      });
      expect(toDenied.effect.state).toBe("denied");
    } finally {
      await runtime.shutdown();
    }
  });

  it("没人批过的源站导航到显式要问的目标源：照样要问，不被任何一边放行带过去", async () => {
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "ask", match: { what: "surface", surface: "browser", scope: "https://review.example" } },
      ],
    });
    let ids = 0;
    const control = createUiControl({
      chain: effectOwner(runtime),
      store: runtime.resources,
      newId: () => `nav-mono-${(ids += 1)}`,
    });
    const now = await runtime.readClock();
    try {
      for (const [label, origin] of [
        ["about:blank", "about:blank"],
        ["未授权源站", "https://unauthorized.example"],
      ] as const) {
        const target = control.attach(surface({
          identity: () => origin,
          scope: () => origin,
        }));
        const obs = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
        const prepared = await control.prepare({
          observationRef: obs.ref,
          action: { what: "navigate", url: "https://review.example/checkout" },
          now,
          nowMs: 0,
        });
        expect(prepared.effect.state, `${label} 导航到要问的目标源不得被源站的默认放行带过去`).toBe("awaiting-approval");
        // 动手本身就归往外送、默认要问；目标那边的显式询问也递进来，结论只会更严。
        expect(prepared.decision.outcome).toBe("ask");
        expect(prepared.effect.pending).toBeDefined();
      }
    } finally {
      await runtime.shutdown();
    }
  });
});
