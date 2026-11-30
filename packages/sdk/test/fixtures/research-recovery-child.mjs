import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { join } from "node:path";

/**
 * 研究恢复的生产者：真实进程里起一次研究 Run，两次抓取，然后被父进程强杀。
 *
 * 用法：node research-recovery-child.mjs <临时目录> <站点 origin> <模型端口> <CA 证书> <代理端口>
 * 起跑之后立刻在 stdout 上打一行 JSON（Session 和 Run 的精确引用），之后一直跑到被杀。
 * 点头那一层在别处验过；这里的规则一律放行工具，专心看**杀进程之后**的事。
 */
const [temp, , modelPort, certPem, tunnelPort] = process.argv.slice(2);
// 和父进程同一条路：站点名钉到公网地址，经本机代理到站点（网页通道不吃回环开关）。
const host = createNodeHost({
  storageRoot: join(temp, "store"),
  resolveHost: async (hostname) => (hostname === "research.test" ? ["203.0.113.7"] : [hostname]),
  network: { extraCaFile: certPem, proxy: { url: `http://127.0.0.1:${tunnelPort}`, noProxy: ["127.0.0.1"] } },
});
setInterval(() => {}, 1000);
const runtime = await createRuntime({
  app: { appId: "prologue.research.live", appVersion: "0.1.0" },
  host,
  preset: "local-agent",
  network: { model: true, web: true, loopback: true },
  posture: { sandbox: "read-only", network: true },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
});
const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
const grant = await runtime.workspace.authorize({ path: join(temp, "project"), posture: "read-only" });
const session = await runtime.sessions.create();
const started = await runtime.startAgentRun({
  session,
  rootRef: grant.ref,
  start: {
    protocol: "openai-compatible",
    endpoint: `http://127.0.0.1:${modelPort}/chat`,
    credentialRef,
    model: "scripted",
    messages: [{ role: "user", text: "Research the pilot, then the slow report." }],
  },
  agent: { idempotencyKey: "research-recovery", mode: "build", toolNames: ["fetch-page"] },
});
process.stdout.write(JSON.stringify({ session: session.ref, run: started.run.ref }) + "\n");
