import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "agent-collaboration-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function say(response: ServerResponse, text: string): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}

async function modelServer() {
  const requests: unknown[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw));
    say(response, "done");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("missing endpoint");
  return {
    requests,
    endpoint: `http://127.0.0.1:${String(address.port)}/chat`,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function open(): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: root }),
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write", approval: "untrusted" },
    permissionMode: { mode: "ask-always" },
  });
}

async function runBound(runtime: Runtime, endpoint: string, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, collaboration: { board: string; node: string }) {
  const cred = await runtime.credentials.write({ label: `k-${key}`, secret: { plaintext: new TextEncoder().encode("synthetic") } });
  const { run } = await runtime.startAgentRun({
    session,
    workspace: "none",
    collaboration,
    start: { protocol: "openai-compatible", endpoint, credentialRef: cred.ref, model: "m", messages: [{ role: "user", text: "do the step" }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: [] },
  });
  const events: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      events.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  for (let tries = 0; tries < 300; tries += 1) {
    const live = runtime.boards.get(runtime.boards.attemptOf(run.ref)!.board).nodes.some((node) => node.attempts.some((one) => one.state === "running" || one.state === "dispatching"));
    if (!live) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return { run, last: events.at(-1)?.type };
}

describe("COLLAB-05 绑定的跑落在真盘上：尝试、代次、Run 索引重开后原样读回，并能接着开下一跑（真实 Node Host）", () => {
  it("跑完收场的尝试在新 Runtime 里一模一样；同一节点用新键再开一跑，尝试累加、代次不变", async () => {
    const model = await modelServer();
    try {
      const first = await open();
      const session = await first.sessions.create();
      const board = await first.boards.admit({ standing: { keepFinished: 5 }, idempotencyKey: "project:1", nodes: [
        { id: "root", title: "root", ...NODE, assignee: session.ref },
      ] });
      const one = await runBound(first, model.endpoint, session, "run-1", { board: board.ref.id, node: "root" });
      expect(one.last).toBe("completed");
      const written = first.boards.get(board.ref);
      const sessionId = session.ref.id;
      const runId = one.run.ref.id;
      await first.shutdown();

      const second = await open();
      try {
        const back = second.boards.get(board.ref);
        expect(back.version).toBe(written.version);
        const node = back.nodes[0]!;
        expect(node).toMatchObject({ state: "running", generation: 1 });
        expect(node.attempts).toEqual(written.nodes[0]?.attempts);
        expect(node.attempts[0]).toMatchObject({ state: "settled", generation: 1, run: { id: runId }, session: { id: sessionId }, requestKey: "start:run-1" });
        expect(second.boards.attemptOf({ kind: "run", id: runId, revision: 1 })).toEqual({ board: board.ref, node: "root", attempt: node.attempts[0]?.id, generation: 1 });

        // 重开之后接着走：同一个会话在同一个节点上新键再开一跑。
        const again = (await second.sessions.open(session.ref))!;
        const two = await runBound(second, model.endpoint, again, "run-2", { board: board.ref.id, node: "root" });
        expect(two.last).toBe("completed");
        const after = second.boards.get(board.ref).nodes[0]!;
        expect(after.attempts.map((one) => [one.requestKey, one.state, one.generation])).toEqual([
          ["start:run-1", "settled", 1],
          ["start:run-2", "settled", 1],
        ]);
        // 同一个键再用一次：拒绝，不出网。
        const requests = model.requests.length;
        await expect(runBound(second, model.endpoint, again, "run-2", { board: board.ref.id, node: "root" })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
        expect(model.requests.length).toBe(requests);
      } finally {
        await second.shutdown();
      }
    } finally {
      await model.close();
    }
  }, 30_000);
});
