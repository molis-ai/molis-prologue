// 输入回执第三刀的强杀生产者：真实 Node 存储，模型是脚本。
// 一跑里收下一条补充、被模型读到（回复被留下）、模型却还没说明就挂在第三次请求上——
// 这时在 stdout 报告会话与 Run，由父进程 SIGKILL。
import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp] = process.argv.slice(2);
const app = { appId: "prologue.input-handling.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({ network: { model: true } });
const host = { ...actual };
for (const name of ["writeCredential", "replaceCredential", "deleteCredential", "inspectCredential", "inspectModelNetwork"]) host[name] = memory[name];

const says = (text) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`, "data: [DONE]\n"];
const tool = (id, name, input) => [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(input) } }] } }] })}\n`,
  "data: [DONE]\n",
];
let calls = 0;
let reportReady;
const ready = new Promise((resolve) => { reportReady = resolve; });
host.prepareModelNetwork = async () => ({ id: `child-${calls += 1}` });
host.cancelModelNetwork = async () => {};
host.executeModelNetwork = async (exec) => {
  const n = calls - 1;
  if (n === 0) { for (const frame of says("first")) exec.onFrame(frame); return "completed"; }
  if (n === 1) { for (const frame of tool("look-1", "context-remaining", {})) exec.onFrame(frame); return "completed"; }
  reportReady();
  return new Promise(() => {});
};

setInterval(() => {}, 1000);
const runtime = await createRuntime({ app, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
const session = await runtime.sessions.create();
const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic-only") } });
const { run, control } = await runtime.startAgentRun({
  session,
  rootRef: root,
  start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "local-script",
    credentialRef: credential.ref, messages: [{ role: "user", text: "Keep this synthetic task open." }] },
  agent: { mode: "plan", idempotencyKey: "input-handling-kill" },
});
run.subscribe((event) => {
  if (event.type === "text-delta" && event.text === "first") void control.steer({ text: "Keep the existing tests unchanged." });
});
await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error("never reached the third request")), 10000))]);
// 第三次请求已发出：补充已被读到、账已落盘（每个工具前都等进度落盘）。
process.stdout.write(`${JSON.stringify({ session: session.ref, run: run.ref })}\n`);
