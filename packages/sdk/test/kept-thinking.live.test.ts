import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createLocalMemoryAuthority, DEFAULT_MEMORY_TAXONOMY, type ContextCompactor, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createThinkingStore } from "../src/session/core/kept-thinking.js";
import type { AgentHistoryRecord } from "../src/agent/core/compaction-history.js";
import { bringThinking, thinkingToKeep } from "../src/agent/core/thinking.js";
import type { KeptStep } from "../src/session/core/index.js";
import { bench, opensTheSame, PROTOCOLS, read, type Protocol, type Reply, type Bench } from "./support/scripted-provider.js";
import { pendingTools } from "./support/history-rows.js";

vi.setConfig({ testTimeout: 30_000 });

/**
 * 上一跑想过的，跟着它那一段回复进下一跑，只放内存。两种协议各按自己的规矩：Messages 的思考块连签名原样送回；
 * Chat 端点在 App 说了 `reasoningReplay` 时，每一段助手的话都带着 `reasoning_content`。
 */
const ON = { "openai-compatible": { reasoningReplay: true }, "anthropic-compatible": { thinking: "adaptive" } } as const;
const reading = (name: string, thinking = `THOUGHT ${name}`): Reply => ({ thinking, text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] });

type Said = { readonly role: string; readonly content: unknown; readonly tool_calls?: unknown; readonly reasoning_content?: string };
/** Every assistant message that carries calls but none of the reasoning its provider wants back with them. */
function callsWithoutThinking(body: { readonly messages: readonly unknown[] }): number {
  return (body.messages as readonly Said[]).filter(({ role, content, tool_calls: calls, reasoning_content: reasoning }) => role === "assistant" && (calls
    ? reasoning === undefined
    : Array.isArray(content) && content.some((one: { type: string }) => one.type === "tool_use") && !/thinking$/.test((content[0] as { type: string }).type))).length;
}
/** Nothing of what was thought is in this request, and it is one its provider takes. */
function withoutThoughts(body: { readonly messages: readonly unknown[] }): void {
  const text = JSON.stringify(body);
  expect(text).not.toMatch(/THOUGHT|SEALED|signed:/);
  expect(callsWithoutThinking(body)).toBe(0);
  expect(pendingTools(text)).toBe(false);
}

it.each(PROTOCOLS)("开着思考时，下一跑的第一次请求前面一个字节不差，想过的都在，步骤和只说话的那几段一样（%s）", async (protocol) => {
  let checks = 0;
  const params = ON[protocol];
  await bench(protocol, async (one) => {
    await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    await one.run("FIRST TASK", [{ ...reading("a"), redacted: "SEALED" }, { thinking: "THOUGHT too early", text: "Too early." },
      { thinking: "THOUGHT no words", calls: [["write", { path: "new.txt", text: "x" }]] }, { thinking: "THOUGHT the end", text: "Finished." }], { params });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [reading("b")], { params });
    opensTheSame(one, last);
    const next = one.bodies[last + 1]!, text = JSON.stringify(next);
    // The answer that closed the first Run was in none of its requests. It goes with its reasoning too.
    expect(text).toContain("THOUGHT the end");
    if (protocol === "anthropic-compatible") {
      expect((next.messages as readonly Said[]).filter((row) => row.role === "assistant").map((row) => (row.content as { type: string }[]).map((block) => block.type))).toEqual([
        ["thinking", "redacted_thinking", "text", "tool_use"], ["thinking", "text"], ["thinking", "tool_use"], ["thinking", "text"]]);
      expect(text).toContain('"signature":"signed:THOUGHT a"');
      expect(text).toContain('"data":"SEALED"');
    } else {
      expect((next.messages as readonly Said[]).filter((row) => row.role === "assistant").map((row) => row.reasoning_content)).toEqual(
        ["THOUGHT a", "THOUGHT too early", "THOUGHT no words", "THOUGHT the end"]);
    }
    const second = one.bodies.length - 1;
    await one.run("THIRD TASK", [], { params });
    opensTheSame(one, second);
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/THOUGHT a[^]*THOUGHT the end[^]*THOUGHT b/);
  }, { objectiveVerifiers: { done: () => ({ status: ++checks === 1 ? "continue" : "met" }) } });
});

it("App 没说要回传的 Chat 端点照旧：想的过程不带，步骤照原样；没想过的那一步在要回传的端点上也照原样", async () => {
  await bench("openai-compatible", async (one) => {
    await one.run("FIRST TASK", [reading("a")]);
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", []);
    opensTheSame(one, last);
    expect(JSON.stringify(one.bodies.at(-1))).not.toContain("THOUGHT");
  });
  for (const params of [ON["openai-compatible"], { reasoningReplay: true, thinking: "disabled" } as const]) await bench("openai-compatible", async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }], { params });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [], { params });
    opensTheSame(one, last);
  });
});

/** What a conversation can have been shown, and how each is taken back. */
const OWNER = { scope: "app", owner: "same-writing.example" } as const;
const READS = { memory: { consumer: "agent", currentScene: "general", resident: [] }, toolNames: ["read", "write", "run-command", "read-resource", "read-skill"] };
const SHOWN: Record<string, (runtime: Runtime) => Promise<{ readonly agent?: object; readonly uses?: Reply["calls"]; readonly take: (seen: readonly ModelEvent[]) => Promise<unknown> }>> = {
  "一条记忆": async (runtime) => {
    const { ref } = await runtime.memory.write({ ...OWNER, text: "The person prefers amber.", origin: "settings" });
    return { agent: { memory: { ...READS.memory, readMode: "explicit", resident: undefined, pinned: [ref] } }, take: async () => runtime.memory.remove(ref, { expectedVersion: 1, operationId: "taken-back" }) };
  },
  "一份挂上的资料": async (runtime) => {
    const stage = runtime.resources.stage({ mediaKind: "text", byteLength: 5, label: "board" });
    stage.write(new TextEncoder().encode("BOARD"));
    const { ref } = stage.publish();
    return { agent: { mount: { textResources: [{ ref, as: "original" }] } }, take: async () => runtime.resources.revoke(ref) };
  },
  "一个方法": async (runtime) => {
    const { ref } = runtime.skills.register({ id: "method", label: "do the method", tools: [], body: "THE METHOD" });
    return { uses: [["read-skill", { skill: "method" }]], take: async () => { runtime.skills.unregister(ref); } };
  },
  "一份存下的输出": async (runtime) => ({ take: async (seen) => {
    const { resourceRef } = seen.find((event) => event.type === "tool-result" && event.resourceRef !== undefined) as Extract<ModelEvent, { type: "tool-result" }>;
    await runtime.resources.revoke(resourceRef!);
  } }),
};
const long: Reply = { thinking: "THOUGHT long", calls: [["run-command", { executable: "node", argv: ["-e", "console.log('LINE '.repeat(20000))"] }]] };

it.each(PROTOCOLS.flatMap((protocol) => Object.keys(SHOWN).map((what) => [protocol, what] as const)))(
  "看过的有一样撤了，到此为止想过的一句也不带，再往后也不恢复（%s，%s）", async (protocol, what) => {
    const params = ON[protocol];
    await bench(protocol, async (one) => {
      const { agent, uses, take } = await SHOWN[what]!(one.runtime);
      const seen = await one.run("FIRST TASK", [reading("a"), { ...long, ...(uses && { calls: uses }) }], { params, agent: { ...READS, ...agent } });
      await one.run("SECOND TASK", [reading("b")], { params, agent: READS });
      // Signed reasoning holds only behind the same front, and these were part of it for one Run. What was thought since goes on.
      const moved = protocol === "anthropic-compatible" && what !== "一份存下的输出";
      expect(JSON.stringify(one.bodies.at(-1))).toMatch(moved ? /THOUGHT b/ : /THOUGHT a[^]*THOUGHT long[^]*THOUGHT b/);
      await take(seen);
      await one.run("THIRD TASK", [reading("c")], { params, agent: READS });
      withoutThoughts(one.bodies.at(-2)!);
      expect(JSON.stringify(one.bodies.at(-2))).toContain("historical tool-result");
      await one.run("FOURTH TASK", [], { params, agent: READS });
      const later = one.bodies.at(-1)!;
      expect(JSON.stringify(later)).toContain("THOUGHT c");
      expect(JSON.stringify(later)).not.toMatch(/THOUGHT (a|b|long)/);
      expect(callsWithoutThinking(later)).toBe(0);
    }, { memoryAuthority: createLocalMemoryAuthority() });
  });

it.each(PROTOCOLS)("跑到一半撤的：下一次请求就没有了，这一跑自己前面想的也走；派出那一刻才撤的，重写一份再发（%s）", async (protocol) => {
  const params = ON[protocol];
  let before: (() => Promise<void>) | undefined;
  const host = (storageRoot: string) => {
    const node = createNodeHost({ storageRoot });
    return Object.create(node, { prepareModelNetwork: { value: async (request: Parameters<typeof node.prepareModelNetwork>[0]) => {
      const handle = await node.prepareModelNetwork(request), act = before;
      before = undefined;
      await act?.();
      return handle;
    } } }) as typeof node;
  };
  for (const moment of ["between", "dispatch"] as const) await bench(protocol, async (one) => {
    const { agent, take } = await SHOWN["一条记忆"]!(one.runtime);
    await one.run("FIRST TASK", [reading("a")], { params, agent: agent! });
    let results = 0;
    const from = one.bodies.length;
    if (moment === "dispatch") before = async () => { await take([]); };
    await one.run("SECOND TASK", [reading("b"), reading("c"), reading("d")], { params, agent: READS }, (event, control) => {
      if (event.type !== "tool-result" || ++results !== 2 || moment !== "between") return;
      control.pause();
      void take([]).then(() => { control.resume(); });
    });
    const sent = one.bodies.slice(from);
    expect(sent).toHaveLength(4);
    if (moment === "dispatch") withoutThoughts(sent[0]!);
    else {
      // The memory stood in front of run 1's steps for that Run only, so what was signed behind it is out already.
      expect(JSON.stringify(sent[1])).toMatch(protocol === "anthropic-compatible" ? /THOUGHT b/ : /THOUGHT a[^]*THOUGHT b/);
      withoutThoughts(sent[2]!);
    }
    expect(JSON.stringify(sent[3])).toContain("THOUGHT d");
    expect(callsWithoutThinking(sent[3]!)).toBe(0);
  }, { memoryAuthority: createLocalMemoryAuthority(), host: host(join(process.env.TMPDIR ?? "/tmp", `kept-thinking-${process.pid}-${protocol}-${moment}`)) });
});

it.each(PROTOCOLS)("重启之后没有，换了模型、凭据、关了思考也没有，换回来不恢复，请求照样合法（%s）", async (protocol) => {
  const params = ON[protocol];
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [reading("a")], { params });
    await one.restart();
    await one.run("SECOND TASK", [reading("b")], { params });
    withoutThoughts(one.bodies.at(-2)!);
    expect(JSON.stringify(one.bodies.at(-2))).toContain("historical tool-result");
    const credentialRef = async () => (await one.runtime.credentials.write({ label: "another", secret: { plaintext: new TextEncoder().encode("another") } })).ref;
    for (const other of [{ model: "other", params }, { start: { credentialRef: await credentialRef() }, params }, { params: { thinking: "disabled" } as const }]) {
      await one.run("ELSEWHERE", [{ text: "Fine." }], other);
      expect(JSON.stringify(one.bodies.at(-1))).not.toContain("THOUGHT");
      await one.run("BACK", [reading("c")], { params });
      withoutThoughts(one.bodies.at(-2)!);
    }
  });
});

it("换了协议线也没有", async () => {
  await bench("anthropic-compatible", async (one) => {
    await one.run("FIRST TASK", [reading("a")], { params: ON["anthropic-compatible"] });
    await one.run("SECOND TASK", [reading("b")], { as: "openai-compatible", params: ON["openai-compatible"] });
    withoutThoughts(one.bodies.at(-2)!);
    await one.run("THIRD TASK", [], { params: ON["anthropic-compatible"] });
    withoutThoughts(one.bodies.at(-1)!);
  });
});

it.each(PROTOCOLS)("归档过、分叉出来的会话从没有开始（%s）", async (protocol) => {
  const params = ON[protocol];
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [reading("a")], { params });
    const { session: fork } = await one.session.fork({ inheritance: "all" });
    await one.run("IN THE FORK", [], { params, session: fork });
    withoutThoughts(one.bodies.at(-1)!);
    await one.run("SECOND TASK", [], { params });
    expect(JSON.stringify(one.bodies.at(-1))).toContain("THOUGHT a");
    await one.session.archive();
    await one.session.restore();
    await one.run("THIRD TASK", [], { params });
    withoutThoughts(one.bodies.at(-1)!);
  });
});

it.each(PROTOCOLS)("压缩拿走的步骤，想过的跟着走，留下的照原样；摘要器一句也拿不到（%s）", async (protocol) => {
  const params = ON[protocol], given: string[] = [];
  await bench(protocol, async (one) => {
    const compactor = (input: object) => { given.push(JSON.stringify(input)); return Promise.resolve("so far so good"); };
    let results = 0;
    const seen = await one.run("FIRST TASK", [..."abcdabcd"].map((name, at) => reading(name, `THOUGHT ${String(at)}-${".".repeat(200)}`)), { params, compactor },
      (event, control) => { if (event.type === "tool-result" && ++results === 5) control.compact(); });
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).not.toContain("THOUGHT 0-");
    await one.run("SECOND TASK", [], { params, compactor });
    opensTheSame(one, last);
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/THOUGHT 7-/);
    expect(given.length).toBeGreaterThan(0);
    expect(given.join()).not.toMatch(/THOUGHT|signed:/);
  });
});

it.each(PROTOCOLS)("接在上一次请求后面写的摘要看得见想过的：看过的都记成它的来源，撤了一样就作废；写之前刚撤的，这一次就不照着写（%s）", async (protocol) => {
  const params = ON[protocol];
  for (const taken of ["never", "after", "before"] as const) await bench(protocol, async (one) => {
    const { agent, take } = await SHOWN["一份挂上的资料"]!(one.runtime), warm: boolean[] = [];
    const from: number[] = [];
    const compactor: ContextCompactor = async (input) => {
      if (taken === "before") await take([]);
      from.push(one.bodies.length);
      const summary = await input.summarizeWithPrefix?.({ target: { protocol, ...one.at, model: "m" }, instruction: "Summarize." });
      warm.push(summary !== undefined);
      return summary ?? "COLD SUMMARY";
    };
    await one.run("FIRST TASK", [reading("a", "THOUGHT the code is 4711")], { params, agent: agent! });
    let results = 0;
    await one.run("SECOND TASK", [..."abcd"].map((name) => reading(name)).concat(taken === "before" ? [] : [{ text: "WARM SUMMARY" }]), { params, compactor },
      (event, control) => { if (event.type === "tool-result" && ++results === 4) control.compact(); });
    expect(warm).toEqual([taken !== "before"]);
    // Nothing thought before the withdrawal goes out again, in no request at all.
    if (taken === "before") for (const body of one.bodies.slice(from[0])) expect(JSON.stringify(body)).not.toContain("THOUGHT");
    if (taken === "after") await take([]);
    await one.run("THIRD TASK", [], { params, compactor });
    const last = JSON.stringify(one.bodies.at(-1));
    expect(last.includes(taken === "before" ? "COLD SUMMARY" : "WARM SUMMARY")).toBe(taken !== "after");
  });
});

it.each(PROTOCOLS)("跑到一半全部丢掉，那几步改用数据说：下一跑写出来的是同样的字（%s）", async (protocol) => {
  const params = ON[protocol];
  await bench(protocol, async (one) => {
    const { agent, take } = await SHOWN["一份挂上的资料"]!(one.runtime);
    await one.run("FIRST TASK", [reading("a"), reading("b")], { params, agent: agent! });
    let results = 0;
    await one.run("SECOND TASK", [reading("c"), reading("d")], { params }, (event, control) => {
      if (event.type !== "tool-result" || ++results !== 1) return;
      control.pause();
      void take([]).then(() => { control.resume(); });
    });
    const last = one.bodies.length - 1, text = JSON.stringify(one.bodies[last]);
    // Steps of both Runs, each under the Run that did it.
    expect(new Set(text.match(/\[historical tool-result [^\]]+\]/g)).size).toBe(2);
    expect(text.split("[historical tool-result run:")).toHaveLength(4);
    expect(text).toContain("THOUGHT d");
    await one.run("THIRD TASK", [], { params });
    opensTheSame(one, last);
  });
});

it.each(PROTOCOLS)("只在目录里列过的方法也算看过：注销之后，照着目录想过的不再带（%s）", async (protocol) => {
  const params = ON[protocol];
  await bench(protocol, async (one) => {
    const { ref } = one.runtime.skills.register({ id: "method", label: "THE LABEL", tools: [], body: "THE METHOD" });
    await one.run("FIRST TASK", [reading("a")], { params });
    expect(JSON.stringify(one.bodies.at(-1))).toContain("THE LABEL");
    await one.run("SECOND TASK", [], { params });
    expect(JSON.stringify(one.bodies.at(-1))).toContain("THOUGHT a");
    one.runtime.skills.unregister(ref);
    await one.run("THIRD TASK", [], { params });
    withoutThoughts(one.bodies.at(-1)!);
  }, { config: { skill: { autoSelect: true } } });
});

it.each(PROTOCOLS)("读记忆的许可在问过之后、派出之前收回：这一次请求也不带（%s）", async (protocol) => {
  const params = ON[protocol], context = { consumer: "person", currentScene: "general", purpose: "management" } as const;
  let allowed = true, act: (() => void) | undefined;
  const taken = new AbortController();
  const node = createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "kept-thinking-")) });
  const host = Object.create(node, { prepareModelNetwork: { value: async (request: Parameters<typeof node.prepareModelNetwork>[0]) => {
    const handle = await node.prepareModelNetwork(request);
    act?.();
    act = undefined;
    return handle;
  } } }) as typeof node;
  await bench(protocol, async (one) => {
    const { agent } = await SHOWN["一条记忆"]!(one.runtime);
    await one.run("FIRST TASK", [reading("a")], { params, agent: agent! });
    await one.run("SECOND TASK", [reading("b")], { params, agent: READS });
    expect(JSON.stringify(one.bodies.at(-1))).toContain("THOUGHT b");
    act = () => { allowed = false; taken.abort(); };
    const from = one.bodies.length;
    await one.run("THIRD TASK", [reading("c")], { params, agent: READS });
    withoutThoughts(one.bodies[from]!);
    expect(JSON.stringify(one.bodies.at(-1))).toContain("THOUGHT c");
  }, { host, config: { memory: { taxonomy: DEFAULT_MEMORY_TAXONOMY, matrix: { default: { read: { modes: ["explicit", "task"] } } } } },
    memoryAuthority: { defaultContext: context, authorize: async (request) => ({ allowed: allowed || request.context.purpose === "management", revoked: taken.signal }) } });
});

it.each(PROTOCOLS)("放不下了先放下前几跑想过的：没装摘要器的会话不会因为带着思考就停住（%s）", async (protocol) => {
  const params = ON[protocol], context = { windowTokens: 12_000 };
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [reading("a", `THOUGHT ${"x".repeat(24_000)}`)], { params, context });
    await one.run("SECOND TASK", [reading("b", `THOUGHT ${"y".repeat(24_000)}`)], { params, context });
    expect(JSON.stringify(one.bodies.at(-2))).toContain("xxxx");
    expect(JSON.stringify(one.bodies.at(-1))).toContain("yyyy");
    expect(JSON.stringify(one.bodies.at(-1))).not.toContain("xxxx");
    // Signed reasoning may be left out of a call that stays a call. `reasoning_content` may not.
    expect(callsWithoutThinking(one.bodies.at(-1)!)).toBe(protocol === "anthropic-compatible" ? 1 : 0);
  });
});

/** What each assistant message of a request says, and what it was thought with. */
const spoken = (body: Bench["bodies"][number]) => (body.messages as readonly Said[]).filter((row) => row.role === "assistant").map(({ content, reasoning_content }) => {
  const blocks = Array.isArray(content) ? content as { type: string; text?: string; thinking?: string }[] : [{ type: "text", text: content as string }];
  return [blocks.flatMap((block) => block.type === "text" ? [block.text] : []).join(""), (reasoning_content as string | undefined) ?? blocks.find((block) => block.type === "thinking")?.thinking ?? null];
});
it.each(PROTOCOLS.flatMap((protocol) => [true, false].flatMap((binds) => ["只有回答", "中间调了工具"].map((what) => [protocol, binds ? "核签名" : "不核签名", what] as const))))(
  "重启之后模型调用的编号从头数：新的回复不顶掉旧的，想过的只跟着自己那段话（%s，%s，%s）", async (protocol, checks, what) => {
  const params = ON[protocol], binds = protocol === "anthropic-compatible" && checks === "核签名";
  await bench(protocol, async (one) => {
    const answers = ["two", "Paris", "Jupiter", "100 C", "seven"], said: (readonly [string, string | null])[] = [];
    for (const [at, answer] of answers.entries()) {
      if (at === 2) await one.restart();
      const steps = what === "只有回答" ? [] : [reading("ab"[at % 2]!)], replies = [...steps, { thinking: `THOUGHT ${answer}`, text: `ANSWER ${answer}` }];
      const from = one.bodies.length;
      await one.run(`QUESTION ${String(at)}`, replies, { params });
      for (const [request, body] of one.bodies.slice(from).entries()) {
        // Every reply so far, in order, with its own words. Its own reasoning too, unless a restart lies in between: then with none.
        const expected = [...said, ...replies.slice(0, request).map((reply) => [reply.text!, reply.thinking!] as const)];
        const seen = spoken(body);
        expect(seen.map(([words]) => words)).toEqual(expected.map(([words]) => words));
        expect(seen.map(([, thought]) => thought)).toEqual(expected.map(([, thought]) => thought));
      }
      said.push(...replies.map((reply) => [reply.text!, reply.thinking!] as const));
      if (at === 1) said.splice(0, said.length, ...said.map(([words]) => [words, null] as const));
    }
    // The ids did start over: that is what this is about.
    const ids = await Promise.all((await one.session.conversation()).turns.map(async (turn) => (await one.session.replay(turn.runRef)).flatMap((event) => event.type === "usage-recorded" ? [event.callId] : [])));
    expect(ids[2]![0]).toBe(ids[0]![0]);
    expect(one.refused).toEqual([]);
  }, { binds });
});

it("留着的那一份字或调用对不上就不接，也不会留下：接上去只会多出思考，说过的话不会变", () => {
  const target = { protocol: "anthropic-compatible" as const, endpoint: "e", model: "m" };
  const native = (words: string) => [{ type: "thinking" as const, thinking: "T", signature: "S" }, { type: "text" as const, text: words }];
  const said: AgentHistoryRecord = { kind: "text", role: "assistant", text: "ANSWER two", source: "assistant", reply: "k" };
  const brought = (step: KeptStep) => { const history = [said]; bringThinking(history, new Map([["k", step]]), target); return history[0]!; };
  expect(brought({ text: "ANSWER two", native: native("ANSWER two") })).toMatchObject({ text: "ANSWER two", native: native("ANSWER two") });
  expect(brought({ text: "ANSWER Jupiter", native: native("ANSWER Jupiter") })).toBe(said);
  expect(brought({ text: "ANSWER two", native: [...native("ANSWER two"), { type: "tool_use", id: "c", name: "read", input: {} }] })).toBe(said);
  const kept = (words: string) => thinkingToKeep([{ ...said, native: native(words), nativeTarget: target }], target).size;
  expect([kept("ANSWER two"), kept("ANSWER Jupiter")]).toEqual([1, 0]);
});

it("留多少有上限：整台一共这么多，最久没用的会话先丢，从最早一步丢起", () => {
  const block = (name: string) => ({ text: "", native: [{ type: "reasoning_content" as const, content: name.repeat(100) }] });
  const kept = (...names: string[]) => ({ target: { protocol: "openai-compatible" as const, endpoint: "e", model: "m" }, readers: "r",
    steps: new Map(names.map((name) => [name, block(name)])), shown: { outputs: new Set<string>(), resources: new Map(), memories: new Map(), skills: new Map() } });
  const store = createThinkingStore(660);
  store.put("one", kept("a", "b"));
  store.put("two", kept("c", "d"));
  store.put("one", kept("a", "b"));
  expect([...store.get("two")!.steps.keys()]).toEqual(["c", "d"]);
  store.put("three", kept("e"));
  expect([...store.get("two")!.steps.keys()]).toEqual(["d"]);
  expect([...store.get("one")!.steps.keys()]).toEqual(["a", "b"]);
  store.put("four", kept("f", "g", "h", "i", "j"));
  expect(["one", "two", "three"].map((name) => store.get(name))).toEqual([undefined, undefined, undefined]);
  expect([...store.get("four")!.steps.keys()]).toEqual(["g", "h", "i", "j"]);
  store.drop("four");
  store.put("five", kept("a", "b", "c"));
  expect(store.get("five")!.steps.size).toBe(3);
});

it.each(PROTOCOLS)("超出上限丢掉的那几步，下一跑不带思考，其余照原样（%s）", async (protocol) => {
  const params = ON[protocol], context = { windowTokens: 100_000_000 };
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [reading("a", `THOUGHT a ${"x".repeat(9_000_000)}`), reading("b", `THOUGHT b ${"y".repeat(9_000_000)}`)], { params, context });
    await one.run("SECOND TASK", [], { params, context });
    const next = JSON.stringify(one.bodies.at(-1));
    expect(next).not.toContain("THOUGHT a");
    expect(next).toContain("THOUGHT b");
    // A signed step only loses its reasoning: told another way, it would undo every signature behind it.
    const signed = protocol === "anthropic-compatible";
    expect(callsWithoutThinking(one.bodies.at(-1)!)).toBe(signed ? 1 : 0);
    expect(next.split("[historical tool-result")).toHaveLength(signed ? 1 : 2);
  });
});

it("中途退到备选又换回来：主目标要思考、已经丢掉的那几步用数据说", async () => {
  const params = ON["openai-compatible"];
  await bench("openai-compatible", async (one) => {
    await one.run("FIRST TASK", [reading("a")], { params });
    const from = one.bodies.length;
    await one.run("SECOND TASK", [reading("b"), { status: 503 }, { calls: [["read", { path: "c.txt" }]] }], { params,
      start: { fallback: [{ protocol: "openai-compatible", ...one.at, model: "spare" }] } });
    const sent = one.bodies.slice(from).map((body) => [(body as unknown as { model: string }).model, JSON.stringify(body)] as const);
    expect(sent.map(([model]) => model)).toEqual(["m", "m", "spare", "m"]);
    expect(sent[1]![1]).toMatch(/THOUGHT a[^]*THOUGHT b/);
    expect(sent[2]![1]).not.toContain("THOUGHT");
    expect(sent[3]![1]).not.toContain("THOUGHT");
    // Both steps this model had thought about are told as data. The one call left is the other model's, which had none.
    expect(sent[3]![1].split("[historical tool-result")).toHaveLength(3);
    expect(callsWithoutThinking(one.bodies.at(-1)!)).toBe(1);
  }, { defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } } });
});

it.each(PROTOCOLS)("它只在内存和发给对方的请求里：账、导出、审计、磁盘、请求观察，哪里都搜不到（%s）", async (protocol) => {
  const params = ON[protocol], observed: string[] = [], audited: string[] = [];
  await bench(protocol, async (one) => {
    const events: ModelEvent[] = [];
    events.push(...await one.run("FIRST TASK", [{ ...reading("a"), redacted: "SEALED" }], { params }));
    events.push(...await one.run("SECOND TASK", [reading("b")], { params }));
    expect(JSON.stringify(one.bodies.at(-1))).toMatch(/THOUGHT a[^]*THOUGHT b/);
    events.push(...await one.run("THIRD TASK", [{ status: 400 }, { status: 400 }, { status: 400 }], { params, ends: "failed" }));
    // Refused with the reasoning in it, it was sent once more without, and that was all.
    expect(one.bodies.slice(-2).map((body) => /THOUGHT/.test(JSON.stringify(body)))).toEqual([true, false]);
    const replayed = (await Promise.all((await one.session.conversation()).turns.map((turn) => one.session.replay(turn.runRef)))).flat();
    // The Messages protocol has always shown the words of its reasoning as they arrive (`reasoning-delta`). Nothing else says them.
    const others = (from: readonly ModelEvent[]) => from.filter((event) => protocol === "openai-compatible" || event.type !== "reasoning-delta");
    const everywhere = JSON.stringify([others(events), others(replayed), await one.session.conversation(), observed, audited]);
    expect(everywhere).not.toMatch(/THOUGHT|signed:|SEALED/);
    expect(JSON.stringify([events, replayed])).not.toMatch(/signed:|SEALED/);
    expect(observed.length).toBe(one.bodies.length);
    expect(audited.length).toBeGreaterThan(0);
    const files = readdirSync(one.dir, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
    for (const file of files) expect(readFileSync(join(file.parentPath, file.name), "latin1")).not.toMatch(protocol === "openai-compatible" ? /THOUGHT|signed:|SEALED/ : /signed:|SEALED/);
  }, {
    onModelRequest: (request) => { observed.push(new TextDecoder().decode(request.body)); },
    slots: { exporter: { implementation: "test-exporter", version: "1", impl: { export: (entries) => { audited.push(JSON.stringify(entries)); } } } },
  });
});
