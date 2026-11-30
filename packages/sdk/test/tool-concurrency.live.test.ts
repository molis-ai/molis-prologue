import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 同一轮的并发段与头尾截断（113-7 `T-04` / `T-05`）——**真实 Node Host**：真读盘、真写盘、真子进程，本机回环的模型。
 *
 * 一条回复里四条读、一条写、一条命令：读同飞、结果按原序；写和命令各自独占；命令那四百行输出在观察里留开头和结尾，
 * 全文进资源。只走公开入口。
 */

const APP = { appId: "prologue.tool-concurrency.live", appVersion: "0.1.0" };
const dirs: string[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("真实 Host：读同飞且按原序交回，写与命令独占，长输出头尾截断、全文进资源", async () => {
  const home = mkdtempSync(join(tmpdir(), "prologue-tool-concurrency-"));
  dirs.push(home);
  const project = join(home, "project");
  mkdirSync(project);
  for (const name of ["a", "b", "c", "d"]) writeFileSync(join(project, `${name}.txt`), `content ${name}\n`);

  const bodies: string[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (bodies.length > 1) {
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "done" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
      return;
    }
    const calls = [
      ["r1", "read", { path: "a.txt" }],
      ["r2", "read", { path: "b.txt" }],
      ["r3", "read", { path: "c.txt" }],
      ["r4", "read", { path: "d.txt" }],
      ["w1", "write", { path: "e.txt", text: "written\n" }],
      ["x1", "run-command", { executable: "node", argv: ["-e", "for (let i = 1; i <= 400; i++) console.log('row ' + i)"] }],
    ] as const;
    const entries = calls.map(([id, name, args], index) => ({ index, id, type: "function", function: { name, arguments: JSON.stringify(args) } }));
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: entries } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");

  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: join(home, "store") }),
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec"] }],
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const grant = await runtime.workspace.authorize({ path: project });
  const { run } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: `http://127.0.0.1:${String(address.port)}/chat`,
      credentialRef,
      model: "scripted",
      messages: [{ role: "user", text: "read, write and run" }],
    },
    agent: { idempotencyKey: `concurrency-live-${String(Date.now())}`, mode: "build" },
  });
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve();
    });
  });

  expect(seen.at(-1)?.type).toBe("completed");
  const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
  expect(results.map((one) => [one.callId, one.outcome])).toEqual([
    ["r1", "returned"], ["r2", "returned"], ["r3", "returned"], ["r4", "returned"], ["w1", "returned"], ["x1", "returned"],
  ]);
  // 四条读是一个并发段，按原序交回、各是各的内容；写与命令独自跑，不标段。
  expect(results.slice(0, 4).map((one) => one.group)).toEqual([1, 1, 1, 1]);
  for (const [index, name] of ["a", "b", "c", "d"].entries()) expect(results[index]!.text).toContain(`content ${name}`);
  expect(results[4]!.group).toBeUndefined();
  expect(results[5]!.group).toBeUndefined();
  expect(readFileSync(join(project, "e.txt"), "utf8")).toBe("written\n");

  // 命令的四百行：观察里有开头和结尾，中间一行省略说明，全文在资源里。
  const command = results[5]!;
  expect(command.truncated).toBe(true);
  expect(command.text).toContain("row 1\n");
  expect(command.text).toMatch(/\n…\(\d+ lines?, \d+ bytes? omitted\)…\n/);
  expect(command.text).toContain("row 400");
  expect(command.text).not.toContain("row 200\n");
  expect(command.text).toMatch(/…\(truncated; full output is in resource [^)]+\)$/);
  const full = new TextDecoder().decode(runtime.resources.read(command.resourceRef!, 0).bytes);
  expect(full).toContain("row 200\n");
  // 下一次模型请求里看得见命令输出的结尾。
  expect(bodies[1] ?? "").toContain("row 400");
}, 30_000);
