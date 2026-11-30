import { describe, expect, it } from "vitest";
import {
  createTodoList,
  createRuntime,
  DEFAULT_TODO_LIMITS,
  type ModelEvent,
  type PrologueError,
  type TodoEvent,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

function list() {
  const events: TodoEvent[] = [];
  let n = 0;
  const todo = createTodoList({ emit: (event) => events.push(event), newId: () => `t${(n += 1)}` });
  return { todo, events };
}

describe("待办清单", () => {
  it("登记三步，每一步的变化都发一条事件", () => {
    const { todo, events } = list();
    todo.replace([{ text: "read config" }, { text: "patch call sites" }, { text: "run tests" }]);
    expect(todo.items.map((one) => one.state)).toEqual(["pending", "pending", "pending"]);
    todo.setState("t1", "in-progress");
    todo.setState("t1", "done");
    // 界面照着画：一次登记 + 两次改状态 = 三条。
    expect(events).toHaveLength(3);
    expect(events.at(-1)?.items[0]?.state).toBe("done");
  });

  it("可以同时几条在进行中（113-7 A-02）", () => {
    const { todo } = list();
    todo.replace([{ text: "a" }, { text: "b" }]);
    todo.setState("t1", "in-progress");
    todo.setState("t2", "in-progress");
    expect(todo.items.map((one) => one.state)).toEqual(["in-progress", "in-progress"]);
  });

  it("做完的、放弃的都可以重开（113-7 A-02）", () => {
    const { todo } = list();
    todo.replace([{ text: "a" }, { text: "b" }]);
    todo.setState("t1", "done");
    todo.setState("t1", "in-progress");
    todo.setState("t2", "abandoned");
    todo.setState("t2", "pending");
    expect(todo.items.map((one) => one.state)).toEqual(["in-progress", "pending"]);
  });

  it("不认识的状态拒", () => {
    const { todo } = list();
    todo.replace([{ text: "a" }]);
    expect(failure(() => todo.setState("t1", "finished" as never)).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("编号收任意非空文字；空编号、同一份里重复的编号拒", () => {
    const { todo } = list();
    todo.replace([{ text: "a", id: "第一步 / setup" }]);
    todo.setState("第一步 / setup", "done");
    expect(todo.items[0]).toMatchObject({ id: "第一步 / setup", state: "done" });
    expect(failure(() => todo.replace([{ text: "a", id: " " }])).code).toBe("AGENT_CONTROL_INVALID");
    expect(failure(() => todo.replace([{ text: "a", id: "x" }, { text: "b", id: "x" }])).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("改成同一个状态不算变化，也不发事件", () => {
    const { todo, events } = list();
    todo.replace([{ text: "a" }]);
    todo.setState("t1", "pending");
    expect(events).toHaveLength(1);
  });

  it("超了条数、长度就截断并报出截了多少，不拒（113-7 A-02）；默认 100 条、1000 字", () => {
    expect(DEFAULT_TODO_LIMITS).toEqual({ maxItems: 100, maxChars: 1000 });
    const events: TodoEvent[] = [];
    let n = 0;
    const todo = createTodoList({ emit: (event) => events.push(event), newId: () => `t${(n += 1)}`, limits: { maxItems: 2, maxChars: 5 } });
    const trim = todo.replace([{ text: "first item" }, { text: "b" }, { text: "c" }]);
    expect(trim).toEqual({ droppedItems: 1, shortenedItems: 1 });
    expect(todo.items.map((one) => one.text)).toEqual(["first", "b"]);
    expect(todo.replace([{ text: "ok" }])).toEqual({ droppedItems: 0, shortenedItems: 0 });
    // 截在代理对中间时少截一个单元，不留半个字符。
    const short = createTodoList({ emit: () => undefined, newId: () => "s1", limits: { maxItems: 5, maxChars: 2 } });
    short.replace([{ text: "a😀b" }]);
    expect(short.items[0]?.text).toBe("a");
    // 上限只有一个单元、第一个字符在辅助平面：留下整个字符，不截成空的一条。
    const tiny = createTodoList({ emit: () => undefined, newId: () => "t1", limits: { maxItems: 5, maxChars: 1 } });
    tiny.replace([{ text: "😀 wave" }]);
    expect(tiny.items[0]?.text).toBe("😀");
    // 空话仍然不是一条。
    expect(failure(() => todo.replace([{ text: "  " }])).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("整批换掉：重排步骤是给一份新清单，不是打补丁", () => {
    const { todo } = list();
    todo.replace([{ text: "a" }, { text: "b" }]);
    todo.replace([{ text: "c" }]);
    expect(todo.items.map((one) => one.text)).toEqual(["c"]);
  });

  it("引用任务图节点只是给人看的", () => {
    // 引用不是同步关系——清单仍然不是任务图的投影。
    const { todo } = list();
    todo.replace([{ text: "a", nodeRef: "node-7" }]);
    expect(todo.items[0]?.nodeRef).toBe("node-7");
  });

  it("找不到的条目直接拒", () => {
    const { todo } = list();
    todo.replace([{ text: "a" }]);
    expect(failure(() => todo.setState("nope", "done")).code).toBe("AGENT_CONTROL_INVALID");
  });

  it("结束之后不再收改动，而且**未完成的不改写成完成**", () => {
    // 一次被取消的跑，清单上那两条没做的就是没做。抹平成「完成」，
    // 事后看这次跑就成了一次圆满收工——而它不是。
    const { todo } = list();
    todo.replace([{ text: "a" }, { text: "b" }]);
    todo.setState("t1", "done");
    todo.finish();
    expect(todo.items.map((one) => one.state)).toEqual(["done", "pending"]);
    expect(failure(() => todo.setState("t2", "done")).code).toBe("AGENT_CONTROL_INVALID");
    expect(failure(() => todo.replace([{ text: "c" }])).code).toBe("AGENT_CONTROL_INVALID");
    // 结束是幂等的。
    todo.finish();
    expect(todo.closed).toBe(true);
  });
});

// ── 跑起来之后 ───────────────────────────────────────────────────────

const WRITES_TODO = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"update-todo","arguments":"{\\"items\\":[{\\"text\\":\\"read config\\"},{\\"text\\":\\"run tests\\"}]}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
  ],
};

describe("一次普通 Run 里的清单", () => {
  it("**没有任务图**也能登记，并且订阅得到变化", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: WRITES_TODO, files: {} }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run, todo } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "plan it" }],
      },
      agent: { idempotencyKey: `td-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    // 模型经工具写进去了。
    expect(todo.items.map((one) => one.text)).toEqual(["read config", "run tests"]);
    // 变化走同一条事件流——界面接一根线就够。
    const changes = seen.filter(
      (one): one is Extract<ModelEvent, { type: "todo-changed" }> => one.type === "todo-changed",
    );
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]?.items).toHaveLength(2);
    // Run 结束，清单跟着结束。
    expect(todo.closed).toBe(true);
  });

  it("条数上限归 config.agent.todo：超了截断，工具结果里说清（113-7 A-02）", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: WRITES_TODO, files: {} }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      config: { agent: { todo: { maxItems: 1 } } },
    });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run, todo } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "plan it" }] },
      agent: { idempotencyKey: "td-limit", mode: "plan" },
    });
    await new Promise<void>((resolve) => run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    }));
    expect(todo.items.map((one) => one.text)).toEqual(["read config"]);
    const result = seen.find((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result" && one.name === "update-todo");
    expect(result?.outcome).toBe("returned");
    expect(result?.text).toContain("1 item(s) past this run's limit were left out");
    await runtime.shutdown();
  });
});
