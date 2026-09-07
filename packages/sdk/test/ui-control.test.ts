import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createUiControl,
  type ObservationKind,
  type PrologueError,
  type SurfaceKind,
  type UiAction,
  type UiControl,
  type UiSurface,
  redactSurfaceError,
} from "../src/index.js";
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
  bytes: Uint8Array;
  observeThrows: unknown;
  performThrows: unknown;
  screen: Screen;
}> = {}): UiSurface {
  const screen = over.screen;
  return {
    kind: over.kind ?? "browser",
    identity: async () => (over.identity ?? (() => "https://example.com/orders#1"))(),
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
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(),
    // **同一条门**：这一册只把动作递进去，不另开一条。
    rules: [{ source: "user", effect: "allow", match: { what: "other", labelPrefix: "ui:" } }],
  });
  let ids = 0;
  const control: UiControl = createUiControl({
    chain: runtime.effects,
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
  const proposal = kit.control.prepare({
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
    const error = fail(() =>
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
  it("**默认拒绝的策略下动作次数为零**", async () => {
    const seen = screen();
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    let ids = 0;
    const control = createUiControl({
      chain: runtime.effects,
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ screen: seen }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = control.prepare({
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

  it("**等一下也过门**——不留一个能绕行的动作种类", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    let ids = 0;
    const control = createUiControl({
      chain: runtime.effects,
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface());
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = control.prepare({
      observationRef: observation.ref,
      action: { what: "wait", ms: 5 },
      now: await runtime.readClock(),
      nowMs: 0,
    });
    expect(proposal.decision.outcome).not.toBe("allow");
    await runtime.shutdown();
  });

  it("**只放行只读的策略,放不过一次点击**", async () => {
    /*
     * 「让它随便看」是一条很常见的规则。动作要是被归成只读，那条规则
     * 就顺手把点击也放过去了——而写规则的人从没打算允许这件事。
     */
    const seen = screen();
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      rules: [
        { source: "user", effect: "allow", kinds: ["safe-read"], match: { what: "other", labelPrefix: "ui:" } },
      ],
    });
    let ids = 0;
    const control = createUiControl({
      chain: runtime.effects,
      store: runtime.resources,
      newId: () => `u-${(ids += 1)}`,
    });
    const target = control.attach(surface({ screen: seen }));
    const observation = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    for (const action of [CLICK, { what: "wait", ms: 5 } as UiAction]) {
      const proposal = control.prepare({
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
    const one = kit.control.prepare({
      observationRef: first.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    // 又看了一眼（页面可能已经变了，也可能没变——不由这一册猜）。
    const second = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const two = kit.control.prepare({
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
    const click = kit.control.prepare({
      observationRef: observation.ref,
      action: CLICK,
      now: kit.now,
      nowMs: 0,
    });
    const go = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
      fail(() =>
        kit.control.prepare({ observationRef: observation.ref, action: CLICK, now: kit.now, nowMs: 0 }),
      ).code,
    ).toBe("UI_TARGET_UNAVAILABLE");
    await kit.runtime.shutdown();
  });

  it("**批过了但中途关了 → 动作次数为零**", async () => {
    const seen = screen();
    const kit = await ready({ surface: surface({ screen: seen }) });
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    const proposal = kit.control.prepare({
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
      fail(() =>
        kit.control.prepare({
          observationRef: observation.ref,
          action: { what: "pointer", x: Number.NaN, y: 1, button: "left", clicks: 1 },
          now: kit.now,
          nowMs: 0,
        }),
      ).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });

  it("**等待是负数**", async () => {
    const kit = await ready();
    const observation = await kit.control.observe({ targetRef: kit.target.ref, kind: "dom", nowMs: 0 });
    expect(
      fail(() =>
        kit.control.prepare({
          observationRef: observation.ref,
          action: { what: "wait", ms: -1 },
          now: kit.now,
          nowMs: 0,
        }),
      ).code,
    ).toBe("UI_ACTION_INVALID");
    await kit.runtime.shutdown();
  });

  it("**别处准备的那一笔派不出去**", async () => {
    const kit = await ready();
    const stray = kit.runtime.effects.prepare(
      {
        kind: "mutate-local",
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
    const proposal = kit.control.prepare({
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
