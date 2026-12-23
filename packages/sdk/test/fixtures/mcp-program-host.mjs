// A Host process that starts one program and waits to be killed.
import { createNodeHost } from "../../dist/node.js";
import { openMcpStdio } from "../../dist/index.js";

const [store, project, server] = process.argv.slice(2);
const host = createNodeHost({ storageRoot: store });
await host.declareSandbox({ posture: "workspace-write" });
const { ref } = await host.authorizeRoot({ path: project });
for (const isolation of [undefined, "off"]) {
  const session = await openMcpStdio({ port: host, clientName: "killed", now: async () => performance.now(),
    spec: { rootRef: ref, executable: process.execPath, argv: [server, project, "-", "http://127.0.0.1:9"], program: isolation ? { isolation } : {} } });
  const { pid } = await session.request((id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "probe", arguments: {} } }));
  console.log(pid);
}
console.log("ready");
setInterval(() => undefined, 1_000);
