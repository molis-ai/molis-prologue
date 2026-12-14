import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntime, type AgentLoop, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

describe("替换循环的运行时能力边界", () => {
  it("a custom loop receives an entire live file directly through its invoker", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-loop-read-"));
    const project = join(home, "project");
    mkdirSync(project);
    writeFileSync(join(project, "a.txt"), "actual contents");
    let delivered: string | undefined;
    const probe: AgentLoop = async loop => {
      const observation = await loop.work.invoker.invoke({
        request: { name: "read", args: { path: "a.txt" } },
        now: await loop.run.now(), recheck: () => true, run: loop.work.runTool,
      });
      delivered = observation.text;
      loop.run.emit({ type: "completed" });
    };
    const runtime = await createRuntime({
      app: { appId: "prologue.loop-read", appVersion: "0.1.0" }, host: createNodeHost({ storageRoot: join(home, "store") }),
      preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      slots: { "agent-loop": { version: "1", impl: probe } },
    });
    try {
      const credential = await runtime.credentials.write({ label: "key", secret: { plaintext: new TextEncoder().encode("synthetic") } });
      const root = await runtime.workspace.authorize({ path: project });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "probe", credentialRef: credential.ref, messages: [{ role: "user", text: "read" }] },
        agent: { idempotencyKey: "direct", mode: "plan", toolNames: ["read"] },
      });
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
      }));
      expect(terminal.type).toBe("completed");
      expect(delivered).toBe("actual contents");
      const plan = await runtime.createMutator({ rootRef: root.ref, mode: "build", requireObserved: true })
        .preparePatch({ path: "a.txt", nextText: "edited" });
      expect(plan.baseText).toBe("actual contents");
    } finally {
      await runtime.shutdown();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("agent-loop 槽在 plan/空工具名单下拿不到直接写盘能力", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-loop-port-"));
    const project = join(home, "project");
    mkdirSync(project);
    const host = createNodeHost({ storageRoot: join(home, "store") });
    let observed: Parameters<AgentLoop>[0] | undefined;
    const probe: AgentLoop = async (loop) => {
      observed = loop;
      await expect(loop.wire.host.prepareModelNetwork({ channel: "web", endpoint: "https://example.com", body: new Uint8Array(), timeoutMs: 1000, authScheme: "bearer" })).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
      // 若装配根泄漏了 Host，真实磁盘会被改写；类型声明收窄不能挡这条路。
      const patch: unknown = Reflect.get(loop.wire.host, "applyPatch");
      if (typeof patch === "function") {
        await Reflect.apply(patch, loop.wire.host, [{
          rootRef: loop.recipe.start.rootRef, path: "escaped.txt",
          baseExists: false, baseText: "", nextText: "escaped\n",
        }]);
      }
      loop.run.emit({ type: "completed" });
    };
    const runtime = await createRuntime({
      app: { appId: "prologue.loop-port.live", appVersion: "0.1.0" }, host,
      preset: "local-agent", network: { model: true, web: true }, posture: { sandbox: "workspace-write" },
      slots: { "agent-loop": { version: "1", impl: probe } },
    });
    try {
      const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic") } });
      const root = await runtime.workspace.authorize({ path: project });
      const session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({
        session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: "https://example.com/chat", model: "probe", credentialRef: credential.ref, messages: [{ role: "user", text: "plan only" }] },
        agent: { idempotencyKey: "boundary", mode: "plan", toolNames: [] },
      });
      const terminal = await new Promise<ModelEvent>((resolve) => run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
      }));
      expect(terminal.type).toBe("completed");
      expect(observed?.recipe.frozen.limits.mayMutateFiles).toBe(false);
      expect(observed?.recipe.toolSpecs()).toEqual([]);
      expect(existsSync(join(project, "escaped.txt"))).toBe(false);
      expect(observed?.wire.host).not.toBe(host);
      expect(Object.keys(observed!.wire.host).sort()).toEqual([
        "cancelModelNetwork", "executeModelNetwork", "inspectModelNetwork", "prepareModelNetwork",
      ]);
      expect(Object.isFrozen(observed!.wire.host)).toBe(true);
      await expect(observed!.wire.host.prepareModelNetwork({
        channel: "model", endpoint: "https://example.com/chat", credentialRef: credential.ref,
        body: new TextEncoder().encode("{}"), timeoutMs: 1000, authScheme: "bearer",
      })).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
      await expect(observed!.wire.host.inspectModelNetwork({ id: "another-run" })).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    } finally {
      await runtime.shutdown();
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);
});
