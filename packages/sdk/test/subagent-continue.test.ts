import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.continue", appVersion: "0.1.0" };

const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const finished = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }) => new Promise<void>((resolve) => {
  run.subscribe((event) => {
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
  });
});

describe("继续一个已经结束的子代理", () => {
  it("**续跑是同一子任务的新尝试，权限不越过原来那份；宽了就拒**", { timeout: 30_000 }, async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [
        dispatch({ instruction: "read something", idempotencyKey: "c1", tools: ["read"] }),
        says("first attempt"),
        says("parent done"),
        says("continued"),
        says("second attempt done"),
      ] } }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run: started } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "get help" }],
      },
      agent: { idempotencyKey: "parent", mode: "build" },
    });
    await finished(started);
    // 孩子的终态投影在父亲的 Run 收工之后才落地：等它一下，不假设同一拍。
    for (let i = 0; i < 200 && (runtime.subagents.list()[0]?.state ?? "running") === "running"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const child = runtime.subagents.list()[0];
    expect(child).toBeDefined();
    expect(child?.state).toBe("completed");
    expect(child?.attempts).toHaveLength(1);
    expect(child?.tools).toEqual(["read", "board-read", "board-report"]);

    const model = {
      protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary", credentialRef: cred.ref,
    };
    // 宽于原来的名单：拒，不静默削。
    await expect(runtime.subagents.continue({
      child: child!.ref,
      start: { ...model, messages: [{ role: "user", text: "carry on" }] },
      agent: { idempotencyKey: "cont-wide", mode: "build", toolNames: ["read", "write"] },
    })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });

    const continued = await runtime.subagents.continue({
      child: child!.ref,
      start: { ...model, messages: [{ role: "user", text: "carry on" }] },
      agent: { idempotencyKey: "cont-1", mode: "build", toolNames: ["read"] },
    });
    // 同一个子会话，新的一跑。
    expect(continued.run.ref.id).not.toBe(child!.run.id);
    const after = runtime.subagents.get(child!.ref);
    expect(after?.state).toBe("running");
    expect(after?.attempts).toHaveLength(2);
    expect(after?.attempts?.[0]?.id).toBe(child!.run.id);
    expect(after?.attempts?.[1]?.id).toBe(continued.run.ref.id);
    // 仍在跑时再续跑：拒。
    await expect(runtime.subagents.continue({
      child: child!.ref,
      start: { ...model, messages: [{ role: "user", text: "again" }] },
      agent: { idempotencyKey: "cont-2", mode: "build", toolNames: ["read"] },
    })).rejects.toMatchObject({ code: "SUBAGENT_STILL_RUNNING" });
    await finished(continued.run);
    expect(runtime.subagents.get(child!.ref)?.state).toBe("completed");
    // 名单不给就沿用派出时那一份；网络比原来宽（父亲没开 web）就拒，不静默削。
    const third = await runtime.subagents.continue({
      child: child!.ref,
      start: { ...model, messages: [{ role: "user", text: "once more" }] },
      agent: { idempotencyKey: "cont-3", mode: "build" },
    });
    await finished(third.run);
    await expect(runtime.subagents.continue({
      child: child!.ref,
      start: { ...model, messages: [{ role: "user", text: "wider net" }] },
      agent: { idempotencyKey: "cont-4", mode: "build", network: { model: true, web: true } },
    })).rejects.toMatchObject({ code: "SUBAGENT_ESCALATION" });
    await runtime.shutdown();
  });
});
