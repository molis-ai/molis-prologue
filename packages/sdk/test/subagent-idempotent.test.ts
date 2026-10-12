import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(
      args.idempotencyKey,
    )}${String(args.instruction)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(
      text,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

interface Ran {
  readonly events: readonly ModelEvent[];
  readonly toolResults: readonly string[];
  readonly children: number;
  readonly terminal: ModelEvent | undefined;
}

async function run(
  turns: readonly { frames: readonly string[] }[],
  maxConcurrent?: number,
): Promise<Ran> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      network: { model: true },
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
    }),
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(maxConcurrent === undefined
      ? {}
      : { config: { orchestration: { subagent: { maxConcurrent } } } }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run: started } = await runtime.startAgentRun({
    ...(await bound(runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `idem-${Math.random()}`, mode: "build" },
  });

  const events: ModelEvent[] = [];
  const toolResults: string[] = [];
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") {
        toolResults.push((event as { readonly text: string }).text);
      }
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  const children = runtime.subagents.list().length;
  await runtime.shutdown();
  return { events, toolResults, children, terminal: events.at(-1) };
}

describe("同一个幂等键重复派出", () => {
  it(
    "**前台派两次拿回同一个孩子的结果，Run 不挂住**",
    { timeout: 15_000 },
    async () => {
      /*
       * 第二次拿回的是同一个把手（对的，没有第二次执行），但它等的
       * 结果只经头一次那条路给出。**等错了对象，这次工具调用就不返回**
       * ——Run 停在一个既不是完成也不是失败的地方，不超时也不报错，
       * 而模型重试一次同样的派出就会踩到。
       *
       * 超时设在这里就是为了让「挂住」表现成一次失败而不是一次静默
       * 的通过：这条测试如果等不到终态，它必须红。
       */
      const { terminal, toolResults, children } = await run([
        dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
        says("looked around"),
        // 同一个键，还是前台。
        dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
        says("done"),
      ]);
      expect(terminal?.type).toBe("completed");
      // 两次都拿到了结果，而且是**同一个孩子说的那句话**。
      const reports = toolResults.filter((one) => one.includes("looked around"));
      expect(reports).toHaveLength(2);
      // 只有一个孩子。第二次不是第二次执行。
      expect(children).toBe(1);
    },
  );

  it("**重复派出不占并发的位子**", { timeout: 15_000 }, async () => {
    /*
     * `enter()` 紧跟上限检查、在 `claim` 之前占位（中间不留空档是对
     * 的），而 `leave()` 只挂在真正跑起来的那条路上——所以重复派出会
     * 占一个**不存在的孩子**的位子。攒够上限之后，下一次真的派出开始
     * 失败，而登记表上明明没那么多孩子。
     *
     * 把上限配成 1，一次泄漏就看得出来：第一个跑完之后位子空了，重复
     * 派出如果占着不放，那第三次派一个新键就会撞上限。
     *
     * **不靠连续派同一个键很多次来攒**——那本身会被熔断拦下（连续同样
     * 的调用就是原地打转），测出来的会是另一件事。
     */
    const { terminal, toolResults, children } = await run(
      [
        dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
        says("looked around"),
        // 同一个键再来一次：这一次不该占位子。
        dispatch({ instruction: "look", idempotencyKey: "same", tools: [] }),
        // 换一个键，真的派出去。
        dispatch({ instruction: "fresh", idempotencyKey: "other", tools: [] }),
        says("second child spoke"),
        says("done"),
      ],
      1,
    );
    expect(terminal?.type).toBe("completed");
    // 那个新的键真的派出去了，没被并发上限挡住。
    expect(toolResults.some((one) => one.includes("second child spoke"))).toBe(true);
    expect(toolResults.some((one) => one.includes("SUBAGENT_LIMIT_EXCEEDED"))).toBe(false);
    expect(children).toBe(2);
  });
});
