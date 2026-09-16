import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp, mode] = process.argv.slice(2);
const app = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({
  network: { model: true },
  script:
    mode === "completed"
      ? {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"content":"Finished recovery fixture."}}]}\n',
            "data: [DONE]\n",
          ],
        }
      : { frames: [], hang: true },
});
const host = { ...actual };
for (const name of [
  "writeCredential",
  "replaceCredential",
  "deleteCredential",
  "inspectCredential",
  "prepareModelNetwork",
  "executeModelNetwork",
  "cancelModelNetwork",
  "inspectModelNetwork",
]) {
  host[name] = memory[name];
}
setInterval(() => {}, 1000);
const runtime = await createRuntime({
  app,
  host,
  preset: "local-agent",
  network: { model: true },
});
const session = await runtime.sessions.create({ ephemeral: mode === "ephemeral" });
const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
const credential = await runtime.credentials.write({
  label: "synthetic",
  secret: { plaintext: new TextEncoder().encode("synthetic-only") },
});
const { run } = await runtime.startAgentRun({
  session,
  rootRef: root,
  start: {
    protocol: "openai-compatible",
    endpoint: "https://example.com/v1/chat/completions",
    model: "local-script",
    credentialRef: credential.ref,
    messages: [{ role: "user", text: "Keep this synthetic task open." }],
  },
  agent: { mode: "plan", idempotencyKey: `recovery-${mode}` },
});
let startedAtMs;
if (mode === "completed") {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("fixture run did not complete")), 10_000);
    run.subscribe((event) => {
      if (event.type === "completed") {
        clearTimeout(timer);
        resolve(undefined);
      }
    });
  });
} else {
  const before = await runtime.listOpenWork();
  const item = before.items.find((one) => one.kind === "run" && one.id === run.ref.id);
  if (item === undefined) {
    throw new Error("Producer Run was not running");
  }
  startedAtMs = item.origin.startedAtMs;
}
process.stdout.write(JSON.stringify({ session: session.ref, run: run.ref, startedAtMs }) + "\n");
