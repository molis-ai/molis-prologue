import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, type ModelEvent, type Run } from "../src/index.js";
import { resolveModuleConfig } from "../src/composition/core/config.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

/*
 * 单条不可信内容上限归 App 声明（`config.context.maxUntrustedChars`）：SDK 不带这个数。
 * 没声明就不截；声明了，超的截断、文字里留痕，并给 App 发一条 `context-truncated`。
 */

const cleanup: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
const say = (text: string) => ({ frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] });
const terminal = (run: Run) => vi.waitFor(() => expect(["completed", "failed", "cancelled"]).toContain(run.state));

describe("config.context.maxUntrustedChars 怎么叠", () => {
  it("没有默认值：谁都没声明就是不截", () => {
    expect(resolveModuleConfig().context.maxUntrustedChars).toBeUndefined();
  });

  it("App 盖得住包；写坏的值按没给算；Infinity 是明说不截，盖掉包给的数", () => {
    const pack = { context: { maxUntrustedChars: 1_000 } };
    expect(resolveModuleConfig(pack).context.maxUntrustedChars).toBe(1_000);
    expect(resolveModuleConfig(pack, { context: { maxUntrustedChars: 20_000.7 } }).context.maxUntrustedChars).toBe(20_000);
    expect(resolveModuleConfig(pack, { context: { maxUntrustedChars: -5 } }).context.maxUntrustedChars).toBe(1_000);
    expect(resolveModuleConfig({ context: { maxUntrustedChars: Number.NaN } }).context.maxUntrustedChars).toBeUndefined();
    expect(resolveModuleConfig(pack, { context: { maxUntrustedChars: Number.POSITIVE_INFINITY } }).context.maxUntrustedChars).toBeUndefined();
  });

  it("App 写坏了：照样装配，记一条开发期诊断", async () => {
    const runtime = await createRuntime({ app: { appId: "prologue.cap", appVersion: "1.0.0" }, host: createMemoryHost({}),
      config: { context: { maxUntrustedChars: 0 } } });
    cleanup.push(() => runtime.shutdown());
    expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail))
      .toEqual(["config.context.maxUntrustedChars asked for 0; it is not a number of at least 1, so it is ignored and untrusted items are not cut."]);
  });
});

/** 一条从别的会话来、已被接受的长信（信封自己的界是 16000 字），进下一跑的包（`cross-session` 数据）。 */
async function longInjection(config?: { readonly context: { readonly maxUntrustedChars: number } }) {
  const host = createMemoryHost({ network: { model: true }, script: { turns: [say("done")] } });
  const bodies: string[] = [];
  const runtime = await createRuntime({ app: { appId: "prologue.cap", appVersion: "1.0.0" }, host, preset: "local-agent", network: { model: true },
    ...(config === undefined ? {} : { config }), onModelRequest: event => bodies.push(new TextDecoder().decode(event.body)) });
  cleanup.push(() => runtime.shutdown());
  const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const target = await bound(runtime), from = await runtime.sessions.create();
  const letter = `Long notice ${"y".repeat(15_000 - 12)}`;
  const envelope = runtime.delivery.receiveInjection({ to: target.session.ref, from: from.ref, body: letter, idempotencyKey: "long" },
    (await runtime.readClock()).wallTimeMs);
  await runtime.delivery.flush();
  await runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
  const { run } = await runtime.startAgentRun({ ...target, start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages",
    model: "fixture", credentialRef, messages: [{ role: "user", text: "go" }] }, agent: { idempotencyKey: "go", mode: "plan" },
    context: { windowTokens: 1_000_000 } });
  await terminal(run);
  const events: readonly ModelEvent[] = await target.session.replay(run.ref);
  return { run, letter, body: bodies[0] ?? "", truncations: events.filter((event) => event.type === "context-truncated") };
}

describe("一跑里超长的不可信数据", () => {
  it("App 没声明：整封信进模型，不截、不发事件", async () => {
    const { run, letter, body, truncations } = await longInjection();
    expect(run.state).toBe("completed");
    expect(letter).toHaveLength(15_000);
    expect(body).toContain(letter);
    expect(body).not.toContain("[truncated:");
    expect(truncations).toEqual([]);
  });

  it("App 声明 5000：截到 5000、文字里留痕，App 收到一条只带来源种类和两个数的事件", async () => {
    const { run, letter, body, truncations } = await longInjection({ context: { maxUntrustedChars: 5_000 } });
    expect(run.state).toBe("completed");
    expect(body).toContain(letter.slice(0, 5_000));
    expect(body).not.toContain(letter.slice(0, 5_001));
    expect(body).toContain("cut at 5000 characters");
    expect(truncations).toEqual([{ type: "context-truncated", source: "cross-session", chars: 15_000, limit: 5_000 }]);
  });
});
