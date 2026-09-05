import { describe, expect, it } from "vitest";
import { PROBE_MAX_TOKENS, PROBE_PROMPT, createRuntime, type ExactRef } from "../src/index.js";

/** 一个格式对、但目录里没有的引用。 */
const STRANGER = { kind: "model", id: "never-registered" } as ExactRef<"model">;
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const CAPS = { structuredOutput: false, promptCache: false, tools: true } as const;

async function ready() {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({}, probe);
  const runtime = await createRuntime({ app: APP, host, network: { model: true }, randomSeed: 5 });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-secret-value-here") },
  });
  return { probe, runtime, credentialRef: written.ref };
}

function register(
  runtime: Awaited<ReturnType<typeof ready>>["runtime"],
  name: string,
  purposes: readonly string[],
  protocol = "openai-compatible" as const,
) {
  return runtime.models.register({
    name,
    protocol,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: name,
    purposes,
    capabilities: CAPS,
  });
}

describe("model readiness", () => {
  it("answers all five states without sending anything", async () => {
    const { probe, runtime } = await ready();

    const live = register(runtime, "live", ["coding"]);
    const off = register(runtime, "off", ["coding"]);
    const broken = register(runtime, "broken", ["coding"]);
    runtime.models.setDisabled(off.ref, true);
    runtime.models.noteFailure(broken.ref, "The provider returned 500.");

    expect(runtime.models.readinessOf(live.ref).readiness).toBe("ready");
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("error");
    expect(runtime.models.readinessOf(STRANGER).readiness).toBe("missing");

    // 从磁盘恢复的一行，写着这个构建说不了的协议。
    const alien = runtime.models.register({
      name: "alien",
      protocol: "gemini-native" as never,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "alien",
      purposes: ["coding"],
      capabilities: CAPS,
    });
    expect(runtime.models.readinessOf(alien.ref).readiness).toBe("unknown");

    // 一次都没发网——五个答案全是从目录里读出来的。
    expect(probe.prepareCount).toBeUndefined();
  });

  it("keeps `missing` and `disabled` apart", async () => {
    const { runtime } = await ready();
    const off = register(runtime, "off", ["coding"]);
    runtime.models.setDisabled(off.ref, true);

    // 一个该去打开，一个该去登记——报同一个状态就分不出该做哪件事。
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
    expect(runtime.models.readinessOf(STRANGER).readiness).toBe("missing");

    runtime.models.setDisabled(off.ref, false);
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("ready");
  });

  it("suggests same-purpose alternatives after a failure, and does not re-run it", async () => {
    const { probe, runtime } = await ready();
    const broken = register(runtime, "broken", ["coding"]);
    const sibling = register(runtime, "sibling", ["coding", "writing"]);
    const unrelated = register(runtime, "unrelated", ["writing"]);
    const alsoOff = register(runtime, "also-off", ["coding"]);
    runtime.models.setDisabled(alsoOff.ref, true);
    const alsoBroken = register(runtime, "also-broken", ["coding"]);
    runtime.models.noteFailure(alsoBroken.ref, "That one is down too.");

    // 没失败之前不给备选：那会变成一份没人问的推荐列表。
    expect(runtime.models.readinessOf(broken.ref).alternatives).toEqual([]);

    runtime.models.noteFailure(broken.ref, "The provider returned 500.");
    const report = runtime.models.readinessOf(broken.ref);
    expect(report.readiness).toBe("error");
    expect(report.why).toBe("The provider returned 500.");
    const suggested = report.alternatives.map((one) => one.id);
    expect(suggested).toEqual([sibling.ref.id]);
    // 用途不沾边的不推荐；停用的也不推荐——推过去还是用不了。
    expect(suggested).not.toContain(unrelated.ref.id);
    expect(suggested).not.toContain(alsoOff.ref.id);
    // 刚刚也挂了的那个更不能推——推过去就是第二次同样的失败。
    expect(suggested).not.toContain(alsoBroken.ref.id);
    // 只是建议：**没有**替 Run 重开失败的那一次。
    expect(probe.prepareCount).toBeUndefined();

    // 人确认换掉了，才回到按登记算。
    runtime.models.clearFailure(broken.ref);
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("ready");
  });

  it("reports the failure first when a model is both failed and turned off", async () => {
    const { runtime } = await ready();
    const both = register(runtime, "both", ["coding"]);
    runtime.models.noteFailure(both.ref, "The provider returned 500.");
    runtime.models.setDisabled(both.ref, true);

    /*
     * 停用往往正是**因为**它挂了。先报 `disabled` 只会让人去把它打开，
     * 然后再挂一次；先报 `error` 才把人引到真正的原因和可换目标上。
     */
    const report = runtime.models.readinessOf(both.ref);
    expect(report.readiness).toBe("error");
    expect(report.why).toBe("The provider returned 500.");

    // 确认换掉之后，剩下的才是「它还被关着」。
    runtime.models.clearFailure(both.ref);
    expect(runtime.models.readinessOf(both.ref).readiness).toBe("disabled");
  });

  it("probes with one fixed minimal request that spends no reasoning budget", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const live = register(runtime, "live", ["coding"]);

    const result = await runtime.probeModel({ ref: live.ref, credentialRef });
    expect(result.reachable).toBe(true);
    expect(probe.prepareCount).toBe(1);

    const body = JSON.parse(probe.bodyText ?? "{}");
    expect(body.messages).toEqual([{ role: "user", content: PROBE_PROMPT }]);
    expect(body.max_tokens).toBe(PROBE_MAX_TOKENS);
    expect(PROBE_MAX_TOKENS).toBe(1);
  });

  it("refuses to send for a model it cannot address", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const alien = runtime.models.register({
      name: "alien",
      protocol: "gemini-native" as never,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "alien",
      purposes: ["coding"],
      capabilities: CAPS,
    });

    const gone = await runtime.probeModel({ ref: STRANGER, credentialRef });
    expect(gone.reachable).toBe(false);
    const cannotSpeak = await runtime.probeModel({ ref: alien.ref, credentialRef });
    expect(cannotSpeak.reachable).toBe(false);
    expect(cannotSpeak.why).toContain("gemini-native");

    expect(probe.prepareCount).toBeUndefined();
  });

  it("still probes a disabled model, so you can check before turning it back on", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const off = register(runtime, "off", ["coding"]);
    runtime.models.setDisabled(off.ref, true);

    const result = await runtime.probeModel({ ref: off.ref, credentialRef });
    expect(result.reachable).toBe(true);
    expect(probe.prepareCount).toBe(1);
    // 探通了也**不**自己把它打开：开不开是人的决定。
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
  });
});
