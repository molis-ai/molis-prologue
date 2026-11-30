import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.continuation-safety", appVersion: "0.1.0" };
const dispatch = (args: Record<string, unknown>) => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const calls = (name: string, args: Record<string, unknown>) => ({ frames: [
  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"t-${name}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const says = (text: string) => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
  'data: {"type":"message_stop"}\n',
] });
const finished = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<void>((resolve) => {
  run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(); });
});

async function setup(turns: readonly { frames: readonly string[] }[]) {
  const host = createMemoryHost({ network: { model: true }, script: { turns: turns.map(one => ({ frames: [...one.frames] })) } });
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { session, collaboration } = await bound(runtime);
  const start = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
    credentialRef: cred.ref, messages: [{ role: "user" as const, text: "parent task" }] };
  const model = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref };
  async function dispatchChild(extra: Record<string, unknown> = {}) {
    const { run } = await runtime.startAgentRun({ session, rootRef: grant.ref, collaboration, start,
      agent: { idempotencyKey: `p-${Math.random()}`, mode: "build", toolNames: ["read", "dispatch-subagent"], ...extra } });
    await finished(run);
    for (let i = 0; i < 200 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) await new Promise(r => setTimeout(r, 5));
    return runtime.subagents.list()[0]!;
  }
  return { runtime, session, grant, collaboration, start, model, dispatchChild, clock: host.clock };
}

describe("续跑的状态机与并发", () => {
  it("**两个并发续跑只开一跑**：第二次在起跑前就被拒，登记表不多一次尝试", { timeout: 30_000 }, async () => {
    const ctx = await setup([
      dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
      says("first"),
      says("one"), says("two"),
    ]);
    const child = await ctx.dispatchChild();
    const model = ctx.model;
    const [a, b] = await Promise.allSettled([
      ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "k1", mode: "build" } }),
      ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "y" }] }, agent: { idempotencyKey: "k2", mode: "build" } }),
    ]);
    const after = ctx.runtime.subagents.get(child.ref);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(after?.attempts).toHaveLength(2);
    const rejection = [a, b].find(one => one.status === "rejected") as PromiseRejectedResult;
    expect(rejection.reason).toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });
    await ctx.runtime.shutdown();
  });

  it("**同一幂等键再来一次是一次新尝试**：两跑各有自己的引用，不合并", { timeout: 30_000 }, async () => {
    const ctx = await setup([
      dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
      says("first"), says("same"), says("same"),
    ]);
    const child = await ctx.dispatchChild();
    const model = ctx.model;
    ctx.clock.advance(1000);
    const one = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "dup", mode: "build" } });
    // SAI-06/08: each continuation returns the original frozen policy, readable through the public API.
    expect(await ctx.runtime.loadPolicySnapshot(one.policy.ref.id)).toMatchObject({ ref: one.policy.ref, fingerprint: one.policy.fingerprint, rules: one.policy.rules, posture: one.policy.posture });
    expect(one.policy.takenAtMs).toBe(ctx.clock.read().wallTimeMs);
    await finished(one.run);
    ctx.clock.advance(1000);
    const two = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "dup", mode: "build" } }).catch(error => error);
    const after = ctx.runtime.subagents.get(child.ref);
    expect(two).not.toBeInstanceOf(Error);
    expect(await ctx.runtime.loadPolicySnapshot(two.policy.ref.id)).toMatchObject({ ref: two.policy.ref, fingerprint: two.policy.fingerprint, rules: two.policy.rules, posture: two.policy.posture });
    expect(two.policy.takenAtMs).toBe(one.policy.takenAtMs + 1000);
    expect(two.policy.ref).toEqual(one.policy.ref); // Identical policy content shares a fingerprint, not the freezing time.
    expect((two as { run: { ref: { id: string } } }).run.ref.id).not.toBe(one.run.ref.id);
    expect(after?.attempts).toHaveLength(3);
    await ctx.runtime.shutdown();
  });

  it("**续跑中取消掐的是新一跑**，不是已经结束的那一跑", { timeout: 30_000 }, async () => {
    const ctx = await setup([
      dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }),
      says("first"),
      calls("ask-user", { why: "wait" }),
    ]);
    const child = await ctx.dispatchChild();
    const model = ctx.model;
    const started = await ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { idempotencyKey: "cancel-me", mode: "build" } });
    for (let i = 0; i < 200 && !(ctx.runtime.subagents.get(child.ref)?.state === "running"); i += 1) await new Promise(r => setTimeout(r, 5));
    await ctx.runtime.subagents.cancel(child.ref);
    expect(ctx.runtime.subagents.get(child.ref)?.state).toBe("cancelled");
    await finished(started.run);
    await ctx.runtime.shutdown();
  });
});

describe("续跑的收窄面", () => {
  it("**宽一维就拒**：模式、沙箱、记忆都不许比派出时宽；预算、挂载可为新一跑重设", { timeout: 30_000 }, async () => {
    const ctx = await setup([dispatch({ instruction: "read a", idempotencyKey: "c1", tools: ["read"] }), says("first"), says("again")]);
    const child = await ctx.dispatchChild();
    const model = ctx.model;
    const attempt = (agent: Record<string, unknown>) => ctx.runtime.subagents.continue({ child: child.ref, start: { ...model, messages: [{ role: "user", text: "x" }] }, agent: { mode: "build", ...agent } as never });
    await expect(attempt({ mode: "read-only" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(attempt({ mode: "build", sandbox: "danger-full-access" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    // 记忆不比派出时宽：派出时不读，续跑点名要读或要写都是扩权。
    await expect(attempt({ idempotencyKey: "mem", mode: "build", memory: { recall: true, write: false } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(attempt({ idempotencyKey: "mem-w", mode: "build", memory: { recall: false, write: true } })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    // Guardrails and the working directory stay as dispatched.
    await expect(attempt({ mode: "build", guardrailNames: [] })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await expect(attempt({ mode: "build", workingDirectory: "src" })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    // Budget and mounts belong to the new attempt (App-trusted); its own start clamps them.
    const renewed = await attempt({ idempotencyKey: "renewed", mode: "build", budget: { maxTurns: 3 }, mount: { sources: [], artifacts: [] } });
    await finished(renewed.run);
    await ctx.runtime.shutdown();
  });
});

describe("App 模式孩子的那一步", () => {
  it("**App 模式的孩子拿得到自己那一步的 board 工具**：读得到、报得了", { timeout: 30_000 }, async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [
        dispatch({ instruction: "look up", idempotencyKey: "app-kid", tools: ["lookup"] }),
        calls("lookup", { id: "x" }), says("child done"), says("done"),
      ] } }),
      network: { model: true }, preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create({ pack: { id: "p", needs: { hostCapabilities: [] },
      permissions: { tools: ["lookup"], network: [], paths: [] }, memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: true }],
      planning: { plannedBy: "assistant", planFirst: false }, config: {}, tools: [{ executor: "lookup", registration: { name: "lookup", description: "look up",
        parameters: { type: "object", properties: {}, additionalProperties: false }, effectKind: "read", timeoutMs: 5000 } }] },
      executors: { lookup: async () => "x" } });
    const { collaboration } = await bound(runtime, session);
    const { run } = await runtime.startAgentRun({ session, collaboration, start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "go" }] },
      agent: { idempotencyKey: "app-parent", mode: "build", toolNames: ["lookup", "dispatch-subagent"] } });
    await finished(run);
    const child = runtime.subagents.list()[0]!;
    expect(child.tools).toContain("board-read");
    expect(child.tools).toContain("board-report");
    await runtime.shutdown();
  });
});
