// 输入回执第四刀的强杀生产者：真实 Node 存储，模型是脚本。
// 一跑里收下一条补充、被模型读到，模型接着带 about 问了一个问题（ask-user，等人回答）——
// 这时在 stdout 报告会话、Run 与问题编号，由父进程 SIGKILL。
import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp] = process.argv.slice(2);
const app = { appId: "prologue.input-board-refs.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({ network: { model: true } });
const host = { ...actual };
for (const name of ["writeCredential", "replaceCredential", "deleteCredential", "inspectCredential", "inspectModelNetwork"]) host[name] = memory[name];

const says = (text) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`, "data: [DONE]\n"];
const tool = (id, name, input) => [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(input) } }] } }] })}\n`,
  "data: [DONE]\n",
];
const idsIn = (body) => [...body.matchAll(/has the id ([A-Za-z0-9._~-]+?)\. Use it/g)].map((one) => one[1]);
const bodies = new Map();
let calls = 0;
host.prepareModelNetwork = async (input) => {
  const id = `child-${(calls += 1)}`;
  bodies.set(id, new TextDecoder().decode(input.body));
  return { id };
};
host.cancelModelNetwork = async () => {};
host.executeModelNetwork = async (exec) => {
  const n = Number(exec.handle.id.slice("child-".length)) - 1;
  if (n === 0) { for (const frame of says("first")) exec.onFrame(frame); return "completed"; }
  if (n === 1) {
    const [steerId] = idsIn(bodies.get(exec.handle.id) ?? "");
    for (const frame of tool("ask-1", "ask-user", { why: "Which route should the new test cover?", about: steerId })) exec.onFrame(frame);
    return "completed";
  }
  return new Promise(() => {});
};

setInterval(() => {}, 1000);
const runtime = await createRuntime({
  app, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
});
const session = await runtime.sessions.create();
const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic-only") } });
const { run, control } = await runtime.startAgentRun({
  session,
  rootRef: root,
  start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "local-script",
    credentialRef: credential.ref, messages: [{ role: "user", text: "Keep this synthetic task open." }] },
  agent: { mode: "build", idempotencyKey: "input-board-refs-kill" },
});
let steerId;
run.subscribe((event) => {
  if (event.type === "text-delta" && event.text === "first") void control.steer({ text: "Also cover the signup route." }).then((receipt) => { steerId = receipt.steerId; });
  if (event.type === "awaiting-input") {
    // 问题已开、事件已发；给后台落盘一个窗口，然后报告，由父进程强杀。
    setTimeout(() => process.stdout.write(`${JSON.stringify({ session: session.ref, run: run.ref, pending: event.pendingRef.id, steerId })}\n`), 1500);
  }
});
await new Promise((resolve) => setTimeout(resolve, 20000));
throw new Error("never reached the question");
