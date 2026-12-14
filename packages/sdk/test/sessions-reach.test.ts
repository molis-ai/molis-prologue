import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime, type SessionsReach } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

/**
 * App 的可达判定（`createRuntime({ sessionsReach })`）：谁能给谁寄信由产品定，SDK 只负责送。给了它时，寄信够得着 =
 * 同一棵会话树，或它说可以——不再看双方在板上有没有持有步骤；抛错或说不可以就 `DELIVERY_SCOPE_REFUSED`、零入队。
 * 交接仍只在同一张板上。不给时与原来逐条一致（见 `taskboard-access.test.ts`、`agent-collaboration.test.ts`）。
 */

const APP = { appId: "prologue.sessions-reach", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

type Turn = { readonly frames: readonly string[] };
function call(id: string, name: string, args: unknown): Turn {
  return { frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] };
}
function say(text: string): Turn {
  return { frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] };
}
/** Built when the model is asked, so it can name an envelope sent earlier in the test. */
function lazy(make: () => Turn): Turn {
  return { get frames() { return make().frames; } };
}

async function bench(sessionsReach?: SessionsReach) {
  const turns: Turn[] = [];
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ network: { model: true }, script: { turns } }),
    network: { model: true },
    preset: "local-agent",
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    ...(sessionsReach === undefined ? {} : { sessionsReach }),
  });
  return { runtime, turns };
}

async function runOn(runtime: Runtime, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, board: string, key: string): Promise<string[]> {
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const { run } = await runtime.startAgentRun({
    session,
    collaboration: { board, node: "root" },
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
      messages: [{ role: "user", text: "talk to the others" }] },
    agent: { idempotencyKey: key, mode: "build", budget: { maxTurns: 30 } },
  });
  const results: string[] = [];
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "tool-result") results.push(event.text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  expect(seen.at(-1)?.type, JSON.stringify(results)).toBe("completed");
  return results;
}

describe("sessions-reach", () => {
  it("判定说可以：没占格、没在跑的对话收得到，留到它下一轮回信；说不可以或抛错就拒、零入队；板上够得着不再算；交接仍要同一张板", async () => {
    const asked: string[] = [];
    let s = "", t = "", w = "", x = "";
    const { runtime, turns } = await bench((from, to) => {
      asked.push(`${from.id}>${to.id}`);
      if (to.id === x) throw new Error("rule failed");
      // Only s and t talk to each other; w is on a board s may change, but the App does not let them talk.
      return (from.id === s && to.id === t) || (from.id === t && to.id === s);
    });
    try {
      const sender = await runtime.sessions.create();
      const idle = await runtime.sessions.create();
      const walled = await runtime.sessions.create();
      const thrower = await runtime.sessions.create();
      s = sender.ref.id; t = idle.ref.id; w = walled.ref.id; x = thrower.ref.id;
      const home = await boardOf(runtime.boards, { nodes: [{ id: "root", title: "s", ...NODE, assignee: sender.ref }] });
      // w holds a step on a board both may change: without the App's rule that alone would reach it.
      await boardOf(runtime.boards, { nodes: [{ id: "root", title: "w", ...NODE, assignee: walled.ref }] });
      turns.push(
        call("c1", "session-send", { to: t, kind: "request", body: "can you check the numbers", idempotencyKey: "to-t" }),
        call("c2", "session-send", { to: t, kind: "notice", body: "fyi", idempotencyKey: "fyi-t" }),
        call("c3", "session-send", { to: w, kind: "request", body: "please", idempotencyKey: "to-w" }),
        call("c4", "session-send", { to: x, kind: "request", body: "please", idempotencyKey: "to-x" }),
        call("c5", "session-send", { to: t, kind: "handoff", body: "yours", idempotencyKey: "hand-t", steps: ["root"] }),
        say("done"),
      );
      const results = await runOn(runtime, sender, home.ref.id, "s-run");

      // t holds no step anywhere and is not running: both envelopes wait for it.
      expect(results[0]).toMatch(/envelope .* is queued/);
      expect(results[1]).toMatch(/envelope .* is queued/);
      const waiting = runtime.delivery.list({ to: idle.ref });
      expect(waiting.map((one) => [one.kind, one.state])).toEqual([["request", "queued"], ["notice", "queued"]]);
      // The App's answer is about reach only: no position on the board, no other subject.
      expect(waiting.every((one) => one.scope === undefined && one.from.id === s)).toBe(true);
      // Refused by the rule, even though w is reachable on a board; and a rule that throws refuses.
      expect(results[2]).toMatch(/DELIVERY_SCOPE_REFUSED: That session is not in this session tree, and the app does not let this session write to it/);
      expect(results[3]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(runtime.delivery.list({ to: walled.ref })).toHaveLength(0);
      expect(runtime.delivery.list({ to: thrower.ref })).toHaveLength(0);
      // A handoff still goes only to a session holding a step on the same board.
      expect(results[4]).toMatch(/DELIVERY_SCOPE_REFUSED: A handoff goes to a session holding a step/);
      expect(runtime.boards.get(home.ref).nodes[0]?.assignee).toEqual(sender.ref);
      expect(asked).toContain(`${s}>${t}`);
      expect(asked).toContain(`${s}>${w}`);

      // t's next round: it answers the request through the same rule; nothing about it needed a step on s's board.
      const request = waiting[0]!;
      const mine = await boardOf(runtime.boards, { nodes: [{ id: "root", title: "t", ...NODE, assignee: idle.ref }] });
      turns.push(
        lazy(() => call("r1", "session-send", { to: s, kind: "reply", body: "numbers are fine", idempotencyKey: "reply-s", inReplyTo: request.ref.id })),
        call("r2", "session-send", { to: w, kind: "notice", body: "hi", idempotencyKey: "t-to-w" }),
        say("done"),
      );
      const answered = await runOn(runtime, idle, mine.ref.id, "t-run");
      expect(answered[0]).toMatch(/envelope .* is queued/);
      expect(runtime.delivery.list({ to: sender.ref }).map((one) => [one.kind, one.inReplyTo?.id])).toEqual([["reply", request.ref.id]]);
      expect(answered[1]).toMatch(/DELIVERY_SCOPE_REFUSED/);
      expect(asked).toContain(`${t}>${s}`);
    } finally {
      await runtime.shutdown();
    }
  });

  it("App 自己投递也过同一个口：判定说不可以就拒、零入队；回的不是 true（例如一个 Promise）按不可以", async () => {
    let allowed = "";
    const { runtime } = await bench(((_from, to) => to.id === allowed ? true : Promise.resolve(true)) as SessionsReach);
    try {
      const a = await runtime.sessions.create();
      const b = await runtime.sessions.create();
      const c = await runtime.sessions.create();
      allowed = b.ref.id;
      expect((await runtime.delivery.post({ to: b.ref, from: a.ref, kind: "request", body: "hi", idempotencyKey: "a-b" })).state).toBe("queued");
      await expect(runtime.delivery.post({ to: c.ref, from: a.ref, kind: "notice", body: "hi", idempotencyKey: "a-c" }))
        .rejects.toMatchObject(expect.objectContaining({ code: "DELIVERY_SCOPE_REFUSED" }));
      expect(runtime.delivery.list({ to: c.ref })).toHaveLength(0);
    } finally {
      await runtime.shutdown();
    }
  });
});

it("归档后模型的普通信和注入都不再入队", async () => {
  const { runtime, turns } = await bench(() => true);
  try {
    const sender = await runtime.sessions.create(), target = await runtime.sessions.create();
    const board = await boardOf(runtime.boards, { nodes: [{ id: "root", title: "sender", ...NODE, assignee: sender.ref }] });
    await target.archive();
    turns.push(
      call("n", "session-send", { to: target.ref.id, kind: "notice", body: "notice", idempotencyKey: "post-archive" }),
      call("i", "session-inject", { session: target.ref.id, text: "note", idempotencyKey: "inject-archive" }),
      say("done")
    );
    const results = await runOn(runtime, sender, board.ref.id, "archived-target");
    expect(results).toHaveLength(2);
    for (const one of results) expect(one).toContain("DELIVERY_RECIPIENT_INVALID");
    expect(runtime.delivery.list({ to: target.ref })).toEqual([]);
  } finally { await runtime.shutdown(); }
});
