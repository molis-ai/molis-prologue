import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntime, type AgentLoop, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

describe("替换循环的运行时能力边界", () => {
  it.each(["slot", "harness"] as const)("%s 在 plan/空工具名单下拿不到直接写盘能力", async (route) => {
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
      ...(route === "slot" ? { slots: { "agent-loop": { version: "1", impl: probe } } } : {}),
    });
    try {
      const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic") } });
      const root = await runtime.workspace.authorize({ path: project });
      const session = await runtime.sessions.create();
      if (route === "harness") {
        runtime.harnesses.register({ name: "port-probe", kind: "external", available: () => true, resetSession: async () => undefined, loop: probe });
        await runtime.harnesses.select({ sessionRef: session.ref, name: "port-probe" });
      }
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
