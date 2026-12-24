import { expect, it } from "vitest";
import { bench, opensTheSame, PROTOCOLS, read, shared, type Reply } from "./support/scripted-provider.js";
import { dialogue, pendingTools } from "./support/history-rows.js";

/**
 * 下一跑的第一次请求，前面和上一跑最后一次请求一个字节不差：对方按前缀缓存，换个写法就整段按原价再读一遍。
 * 真的 Node Host、真的 HTTP、真的事件账；模型是本机一个照脚本回话的服务。
 */

it.each(PROTOCOLS)("上一跑的步骤、补的话、被打回后接着说的，下一跑照原样写（%s）", async (protocol) => {
  let checks = 0;
  await bench(protocol, async (one) => {
    await one.session.setObjective({ description: "Finish", conditions: [{ kind: "verifier", verifierId: "done" }] });
    let said = false;
    await one.run("FIRST TASK", [
      { text: "Two files.", calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }]] },
      { calls: [["write", { path: "new.txt", text: "x" }]] }, { text: "Too early." }, {}, { calls: [["run-command", { executable: "echo", argv: ["hi"] }]] },
      { text: "Checking.", calls: [["read", { path: "missing.txt" }]] },
    ], {}, (event, control) => {
      if (event.type !== "tool-result" || said) return;
      said = true;
      void control.steer({ text: "MIND THE NAMES" });
      void control.steer({ text: "a build finished", source: "app" });
    });
    const last = one.bodies.length - 1;
    await one.run("SECOND TASK", [{ calls: [["read", { path: "c.txt" }]] }]);
    opensTheSame(one, last);
    const second = one.bodies.length - 1;
    await one.run("THIRD TASK", []);
    opensTheSame(one, second);
  }, { objectiveVerifiers: { done: () => ({ status: ++checks === 1 ? "continue" : "met" }) } });
});

it.each(PROTOCOLS)("旧结果收成短标记、整理过的历史，下一跑也接得上同一份（%s）", async (protocol) => {
  const reads = (names: string): Reply[] => [...names].map((name) => ({ text: `Reading ${name}.`, calls: [["read", { path: `${name}.txt` }]] }));
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", reads("abcdabcda"));
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("observation compacted");
    const compactor = () => Promise.resolve("so far so good");
    let results = 0;
    const seen = await one.run("SECOND TASK", [{ calls: [["write", { path: "one.txt", text: "1" }]] }, { calls: [["run-command", { executable: "echo", argv: ["two"] }]] }, ...reads("abcd")],
      { compactor }, (event, control) => { if (event.type === "tool-result" && ++results === 4) control.compact(); });
    opensTheSame(one, last);
    expect(seen.some((event) => event.type === "compacted")).toBe(true);
    const second = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[second])).toContain("tool-receipt");
    await one.run("THIRD TASK", [], { compactor });
    opensTheSame(one, second);
  });
});

it.each(PROTOCOLS)("只属于那一跑的固定资料不带进下一跑：从它那里开始才不一样（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const stage = one.runtime.resources.stage({ mediaKind: "text", byteLength: 14, label: "board" });
    stage.write(new TextEncoder().encode("BOARD SNAPSHOT"));
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }], { agent: { mount: { textResources: [{ ref: stage.publish().ref, as: "original" }] } } });
    const last = one.bodies.length - 1;
    expect(JSON.stringify(one.bodies[last])).toContain("BOARD SNAPSHOT");
    await one.run("SECOND TASK", []);
    expect(JSON.stringify(one.bodies[last + 1])).not.toContain("BOARD SNAPSHOT");
    const at = read(one.bodies[last]!.messages).findIndex((row) => row.includes("BOARD SNAPSHOT"));
    expect(shared(one, last)).toBe(at);
    expect(read(one.bodies[last]!.messages)[at - 1]).toContain("FIRST TASK");
  });
});

it.each([["换了协议线", { as: "openai-compatible" }], ["换了模型", { model: "other" }]] as const)("%s：别人写的步骤照旧当数据带，不冒充它自己的调用", async (_what, next) => {
  await bench("anthropic-compatible", async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], next);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(body).not.toMatch(/tool_call_id|tool_use_id/);
    expect(body).toContain("[historical tool-result run:");
    expect(body).toContain("A line");
  });
});

it("停在一步中间的一跑：每个调用后面都紧跟着它的结果，下一次请求照样合法", async () => {
  await bench("openai-compatible", async (one) => {
    let stopped = false;
    const started = one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }], ["read", { path: "b.txt" }], ["read", { path: "c.txt" }]] }], {}, (event, control) => {
      if (event.type === "tool-result" && !stopped) { stopped = true; control.stop("cancelled"); }
    });
    await expect(started).rejects.toThrow();
    await one.run("SECOND TASK", []);
    const body = JSON.stringify(one.bodies.at(-1));
    expect(pendingTools(body)).toBe(false);
    expect(dialogue(body).filter((row) => row.content.includes('"kind":"tool-result"'))).toHaveLength(3);
    expect(body).toContain("tool_call_id");
  });
});

/** The ids of the calls a request carries as the provider's own frames. */
const callIds = (body: unknown): string[] => [...JSON.stringify(body).matchAll(/"id":"([^"]+)","(?:input|type":"function)/g)].map((one) => one[1]!);

it.each(PROTOCOLS)("这一跑一个工具都不给时，以前的步骤当数据带（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    await one.run("FIRST TASK", [{ calls: [["read", { path: "a.txt" }]] }]);
    await one.run("SECOND TASK", [], { agent: { toolNames: [] } });
    const body = one.bodies.at(-1)!;
    expect((body as { tools?: unknown }).tools).toBeUndefined();
    expect(callIds(body)).toEqual([]);
    expect(JSON.stringify(body)).toContain("[historical tool-result run:");
  });
});

it.each(PROTOCOLS)("从正文里提升出来的调用不是模型写的调用，下一跑当数据带；同一个编号不送两次（%s）", async (protocol) => {
  await bench(protocol, async (one) => {
    const lifted = (name: string): Reply => ({ text: `Let me look. <read><path>${name}.txt</path></read>` });
    await one.run("FIRST TASK", [lifted("a")]);
    await one.run("SECOND TASK", [lifted("b")]);
    const inRun = callIds(one.bodies.at(-1));
    expect(inRun).toHaveLength(1);
    await one.run("THIRD TASK", [{ calls: [["read", { path: "a.txt" }, "again"]] }]);
    await one.run("FOURTH TASK", [{ calls: [["read", { path: "b.txt" }, "again"]] }]);
    await one.run("FIFTH TASK", []);
    const last = one.bodies.at(-1)!;
    expect(callIds(last)).toEqual(["again"]);
    expect(pendingTools(JSON.stringify(last))).toBe(false);
    for (const line of ["A line", "B line"]) expect(JSON.stringify(last)).toContain(line);
  });
});
