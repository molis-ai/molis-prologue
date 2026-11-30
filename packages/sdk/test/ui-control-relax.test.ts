import { crc32, deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_UI_LIMITS,
  type ClockReading,
  type Effect,
  type ObservationKind,
  type PolicyRule,
  type PrologueError,
  type UiAction,
  type UiControl,
  type UiLimits,
  type UiSurface,
} from "../src/index.js";
import { createUiControl } from "../src/experimental.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/*
 * 113-7 PL-34 / D-46：观察新鲜期放宽、规则说「问」时观察照常问人、锚点与追踪参数不算换页、超界截图整张缩小。
 * 每一条都对着原来的行为写：原来那份代码上这里的断言是红的。底线那几条（没门就拒、人拒了零字节、解开超物理上限
 * 照样拒、文字类超界整份失败、哈希路由和换查询串仍算换页）也在这里点名。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const CLICK: UiAction = { what: "pointer", x: 10, y: 20, button: "left", clicks: 1 };

interface Counts { looks: number; acts: number }

function page(over: { identity?: () => string; bytes?: Uint8Array; counts?: Counts } = {}): UiSurface {
  return {
    kind: "browser",
    identity: async () => (over.identity ?? (() => "https://example.com/orders"))(),
    scope: async () => "https://example.com",
    observe: async (_kind: ObservationKind) => {
      if (over.counts) over.counts.looks += 1;
      return over.bytes ?? new TextEncoder().encode("<html>orders</html>");
    },
    perform: async () => {
      if (over.counts) over.counts.acts += 1;
    },
    close: async () => undefined,
  };
}

async function kit(over: { rules?: readonly PolicyRule[]; limits?: UiLimits; screenshots?: "allow-raw" } = {}) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(),
    rules: over.rules ?? [{ source: "user", effect: "allow", match: { what: "surface" } }],
  });
  let ids = 0;
  const control = createUiControl({
    chain: runtime.effects,
    store: runtime.resources,
    newId: () => `r-${(ids += 1)}`,
    ...(over.limits === undefined ? {} : { limits: over.limits }),
    ...(over.screenshots === undefined ? {} : { screenshots: over.screenshots }),
  });
  return { runtime, control, now: await runtime.readClock() };
}

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as PrologueError);

describe("观察的新鲜期缺省两分钟，仍然可配", () => {
  it("**缺省一分钟之后照样准备得了、点得了**（原来十秒就过期）", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control, now } = await kit();
    const target = control.attach(page({ counts }));
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    expect(DEFAULT_UI_LIMITS.observationTtlMs).toBe(120_000);
    expect(seen.expiresAtMs).toBe(120_000);
    const proposal = await control.prepare({ observationRef: seen.ref, action: CLICK, now, nowMs: 60_000 });
    const receipt = await control.perform({ effectRef: proposal.effect.ref, nowMs: 60_000 });
    expect(receipt.state).toBe("completed");
    expect(counts.acts).toBe(1);
    await runtime.shutdown();
  });

  it("**过了新鲜期仍然不点**（底线：旧观察不许点），App 配得短就按它的", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control, now } = await kit({ limits: { observationTtlMs: 1_000, maxObservationBytes: DEFAULT_UI_LIMITS.maxObservationBytes } });
    const target = control.attach(page({ counts }));
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const error = await failure(() => control.prepare({ observationRef: seen.ref, action: CLICK, now, nowMs: 1_000 }));
    expect(error.code).toBe("UI_OBSERVATION_STALE");
    expect(counts.acts).toBe(0);
    await runtime.shutdown();
  });
});

describe("规则对这一眼说「问」时照常问人", () => {
  const ASK_LOOK: readonly PolicyRule[] = [
    { source: "user", effect: "allow", match: { what: "surface" } },
    { source: "user", effect: "ask", match: { what: "surface", action: "observe" } },
  ];

  /** 一道会等人的门：记下问过的那一笔，按 `answer` 答复。 */
  function waitingGate(runtime: Awaited<ReturnType<typeof kit>>["runtime"], answer: "allow" | "deny") {
    const asked: Effect[] = [];
    const gate: NonNullable<Parameters<UiControl["observe"]>[0]["gate"]> = {
      awaitApproval: async (effect: Effect, now: ClockReading) => {
        asked.push(effect);
        await runtime.effects.pendings.answer(effect.pending!.ref, { kind: "effect-approval", answer }, now);
        return runtime.effects.whenSettled(effect.ref, now);
      },
    };
    return { gate, asked };
  }

  it("**带着等人的门：问一次，人批了才拿字节**（原来当场拒）", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control, now } = await kit({ rules: ASK_LOOK });
    const target = control.attach(page({ counts }));
    const { gate, asked } = waitingGate(runtime, "allow");
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0, now, gate, clockMs: async () => 5_000 });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.proposal.kind).toBe("read");
    expect(asked[0]!.proposal.subject).toMatchObject({ what: "surface", scope: "https://example.com", action: "observe" });
    expect(counts.looks).toBe(1);
    // 新鲜期从人批完、真拿到字节那一刻算。
    expect(seen.takenAtMs).toBe(5_000);
    // 这一眼是一笔照实走完的只读：完成，派出一次，不进对账。
    expect(runtime.effects.get(asked[0]!.ref)?.state).toBe("completed");
    expect(new TextDecoder().decode(runtime.resources.read(seen.body, 0).bytes)).toContain("orders");
    await runtime.shutdown();
  });

  it("**人拒了：一个字节都不拿**", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control, now } = await kit({ rules: ASK_LOOK });
    const target = control.attach(page({ counts }));
    const { gate, asked } = waitingGate(runtime, "deny");
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0, now, gate }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    expect(asked).toHaveLength(1);
    expect(counts.looks).toBe(0);
    await runtime.shutdown();
  });

  it("**没带门（App 直接调、不打算等）：和原来一样当场拒，零字节**", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control } = await kit({ rules: ASK_LOOK });
    const target = control.attach(page({ counts }));
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    expect(counts.looks).toBe(0);
    await runtime.shutdown();
  });

  it("**明写的「别看」仍然当场拒，门问都不问**", async () => {
    const counts = { looks: 0, acts: 0 };
    const { runtime, control, now } = await kit({ rules: [
      { source: "user", effect: "allow", match: { what: "surface" } },
      { source: "user", effect: "deny", match: { what: "surface", action: "observe" } },
    ] });
    const target = control.attach(page({ counts }));
    const { gate, asked } = waitingGate(runtime, "allow");
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0, now, gate }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    expect(asked).toHaveLength(0);
    expect(counts.looks).toBe(0);
    await runtime.shutdown();
  });
});

describe("锚点跳转和追踪参数不算换了一页", () => {
  async function clickAfter(from: string, to: string) {
    const counts = { looks: 0, acts: 0 };
    let where = from;
    const { runtime, control, now } = await kit();
    const target = control.attach(page({ counts, identity: () => where }));
    const seen = await control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 });
    const proposal = await control.prepare({ observationRef: seen.ref, action: CLICK, now, nowMs: 0 });
    where = to;
    const receipt = await control.perform({ effectRef: proposal.effect.ref, nowMs: 0 });
    await runtime.shutdown();
    return { receipt, acts: counts.acts };
  }

  it.each([
    ["https://example.com/orders", "https://example.com/orders#totals"],
    ["https://example.com/orders#top", "https://example.com/orders#bottom"],
    ["https://example.com/orders?page=2", "https://example.com/orders?page=2&utm_source=mail&gclid=abc"],
  ])("**%s → %s 照样点**（原来动作次数为零）", async (from, to) => {
    const { receipt, acts } = await clickAfter(from, to);
    expect(receipt.state).toBe("completed");
    expect(acts).toBe(1);
  });

  it.each([
    ["https://example.com/app#/inbox", "https://example.com/app#/settings"],
    ["https://example.com/app#!/inbox", "https://example.com/app#!/settings"],
    ["https://example.com/orders?page=1", "https://example.com/orders?page=2&utm_source=mail"],
    ["https://example.com/orders", "https://example.com/checkout"],
  ])("**%s → %s 仍算跳走：动作次数为零**", async (from, to) => {
    const { receipt, acts } = await clickAfter(from, to);
    expect(receipt.state).toBe("failed");
    expect(acts).toBe(0);
  });
});

/** 一张 8 位 PNG：每个点的通道值由 `pixel` 给。 */
function png(width: number, height: number, channels: 3 | 4, pixel: (x: number, y: number, k: number) => number): Uint8Array {
  const raw = Buffer.alloc(height * (width * channels + 1));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let k = 0; k < channels; k += 1) raw[y * (width * channels + 1) + 1 + x * channels + k] = pixel(x, y, k) & 0xff;
    }
  }
  return assemble(width, height, channels === 4 ? 6 : 2, deflateSync(raw));
}

function assemble(width: number, height: number, colorType: number, idat: Uint8Array): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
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
  header.set([8, colorType, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]));
}

/** 读回宽高和第一个点：核得出缩过之后还是一张解得开的 PNG。 */
function readPng(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes);
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20), colorType = buffer[25];
  const idat: Buffer[] = [];
  for (let at = 8; at < buffer.byteLength;) {
    const length = buffer.readUInt32BE(at), type = buffer.toString("ascii", at + 4, at + 8);
    if (type === "IDAT") idat.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return { width, height, colorType, rawBytes: raw.byteLength };
}

describe("超界截图整张缩小，不再整份丢掉（D-46）", () => {
  // 伪随机噪点：压不小，原图稳稳超过上限。
  const noise = (x: number, y: number, k: number) => ((x * 7919 + y * 104729 + k * 1299709) ^ (x * y * 31)) % 251;

  it("**超了上限的 PNG 截图缩成放得下的一张，倍数交出来**（原来 `UI_OBSERVATION_DENIED`）", async () => {
    const counts = { looks: 0, acts: 0 };
    const original = png(240, 160, 4, noise);
    const limit = Math.floor(original.byteLength / 3);
    const { runtime, control } = await kit({ screenshots: "allow-raw", limits: { observationTtlMs: 60_000, maxObservationBytes: limit } });
    const target = control.attach(page({ counts, bytes: original }));
    const seen = await control.observe({ targetRef: target.ref, kind: "screenshot", nowMs: 0 });
    expect(seen.shrunkBy).toBeGreaterThanOrEqual(2);
    const stored = runtime.resources.read(seen.body, 0).bytes;
    expect(stored.byteLength).toBeLessThanOrEqual(limit);
    const decoded = readPng(stored);
    expect(decoded.width).toBe(Math.ceil(240 / seen.shrunkBy!));
    expect(decoded.height).toBe(Math.ceil(160 / seen.shrunkBy!));
    expect(decoded.colorType).toBe(6);
    expect(decoded.rawBytes).toBe(decoded.height * (decoded.width * 4 + 1));
    await runtime.shutdown();
  });

  it("**放得下的截图原样存，不带倍数**", async () => {
    const original = png(16, 16, 3, () => 200);
    const { runtime, control } = await kit({ screenshots: "allow-raw" });
    const target = control.attach(page({ bytes: original }));
    const seen = await control.observe({ targetRef: target.ref, kind: "screenshot", nowMs: 0 });
    expect(seen.shrunkBy).toBeUndefined();
    expect(Buffer.from(runtime.resources.read(seen.body, 0).bytes).equals(Buffer.from(original))).toBe(true);
    await runtime.shutdown();
  });

  it("**不是认得出的 PNG：照原来整份失败**", async () => {
    const jpegish = new Uint8Array(4_000).fill(0xab);
    jpegish.set([0xff, 0xd8, 0xff, 0xe0], 0);
    const { runtime, control } = await kit({ screenshots: "allow-raw", limits: { observationTtlMs: 60_000, maxObservationBytes: 1_000 } });
    const target = control.attach(page({ bytes: jpegish }));
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "screenshot", nowMs: 0 }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    await runtime.shutdown();
  });

  it("**L5：声明了十万乘十万的图不解，照样整份失败**", async () => {
    const bomb = assemble(100_000, 100_000, 6, deflateSync(Buffer.alloc(1024)));
    const { runtime, control } = await kit({ screenshots: "allow-raw", limits: { observationTtlMs: 60_000, maxObservationBytes: 10 } });
    const target = control.attach(page({ bytes: bomb }));
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "screenshot", nowMs: 0 }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    await runtime.shutdown();
  });

  it("**L5：声明 4×4、解开却没完没了的数据当场停，整份失败**", async () => {
    const bomb = assemble(4, 4, 6, deflateSync(Buffer.alloc(8 * 1024 * 1024)));
    const { runtime, control } = await kit({ screenshots: "allow-raw", limits: { observationTtlMs: 60_000, maxObservationBytes: 100 } });
    const target = control.attach(page({ bytes: bomb }));
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "screenshot", nowMs: 0 }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    await runtime.shutdown();
  });

  it("**文字类超界仍然整份失败，不给半份**", async () => {
    const { runtime, control } = await kit({ limits: { observationTtlMs: 60_000, maxObservationBytes: 100 } });
    const target = control.attach(page({ bytes: new Uint8Array(2_000).fill(0x61) }));
    const error = await failure(() => control.observe({ targetRef: target.ref, kind: "dom", nowMs: 0 }));
    expect(error.code).toBe("UI_OBSERVATION_DENIED");
    await runtime.shutdown();
  });
});
