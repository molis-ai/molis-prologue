import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const [temp, mode] = process.argv.slice(2);
// "park": the run asks, then a normal shutdown parks it. No keep-alive here: the process must end on its own.
const withProgress = mode === "progress" || mode === "steer" || mode === "park";
const app = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
if (withProgress) writeFileSync(join(temp, "project", "value.txt"), "durable fixture content\n");
const toolTurn = (text, name, input, id) => ({ frames: [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(input) } }] } }] })}\n`,
  "data: [DONE]\n",
] });
const memory = createMemoryHost({
  network: { model: true },
  script:
    withProgress ? { turns: [
      toolTurn("Inspecting the file. ", "read", { path: "value.txt" }, "read-before-crash"),
      toolTurn("The durable content was read. ", "ask-user", { why: "Should tests run?" }, "question-before-crash"),
    ] } : mode === "completed"
      ? {
          frames: [
            'data: {"choices":[{"index":0,"delta":{"content":"Finished recovery fixture."}}]}\n',
            "data: [DONE]\n",
          ],
        }
      : { frames: [], hang: true },
});
let unknownReady;
const unknownBoundary = new Promise(resolve => { unknownReady = resolve; });
const host = { ...actual, ...(mode === "unknown" ? { applyPatch: async request => {
  await actual.applyPatch(request);
  unknownReady();
  return new Promise(() => {});
} } : {}) };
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
if (mode !== "park") setInterval(() => {}, 1000);
const runtime = await createRuntime({
  app,
  host,
  preset: "local-agent",
  network: { model: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: mode === "pending" ? "ask" : "allow", match: { what: "path", under: [] } },
    ...(withProgress ? [{ source: "user", effect: "allow", match: { what: "tool", name: "ask-user" } }] : [])],
});
const session = await runtime.sessions.create({ ephemeral: mode === "ephemeral" });
const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
const credential = await runtime.credentials.write({
  label: "synthetic",
  secret: { plaintext: new TextEncoder().encode("synthetic-only") },
});
const { run, control } = await runtime.startAgentRun({
  session,
  rootRef: root,
  start: {
    protocol: "openai-compatible",
    endpoint: "https://example.com/v1/chat/completions",
    model: "local-script",
    credentialRef: credential.ref,
    messages: [{ role: "user", text: "Keep this synthetic task open." }],
  },
  agent: { mode: withProgress ? "build" : "plan", idempotencyKey: `recovery-${mode}` },
});
let observed;
if (withProgress) {
  observed = [];
  await new Promise((resolve, reject) => {
    // Reaching the question depends on machine load; the parent times what happens after it separately.
    const timer = setTimeout(() => reject(new Error("Progress was not published")), 30000);
    run.subscribe(event => {
      observed.push(event);
      if (event.type === "awaiting-input") {
        clearTimeout(timer);
        if (mode === "park") process.stdout.write("asked\n");
        resolve();
      }
      if (event.type === "failed") { clearTimeout(timer); reject(new Error(event.error.safeMessage + " " + JSON.stringify(observed.filter(item => item.type === "tool-result")))); }
    });
  });
  if (mode === "steer") {
    await control.steer({ text: "Keep the existing tests unchanged.", source: "app",
      original: { text: "PERSON_RAW_BEFORE_SIGKILL", source: "person" } });
    await control.steer({ text: "This supplement is not my answer to the question." });
  }
}
if (["wrote", "pending", "unknown"].includes(mode)) {
  writeFileSync(join(temp, "project", "value.txt"), "before\n");
  const mutator = runtime.createMutator({ rootRef: root, mode: "build", sessionId: session.ref.id, runId: () => run.ref.id });
  const plan = await mutator.preparePatch({ path: "value.txt", nextText: "after\n" });
  if (mode === "wrote") await mutator.applyPatch(plan, await runtime.readClock());
  else if (mode === "unknown") {
    void mutator.applyPatch(plan, await runtime.readClock());
    await unknownBoundary;
  } else {
    let waiting;
    const reached = new Promise(resolve => { waiting = resolve; });
    void mutator.applyPatch(plan, await runtime.readClock(), { awaitApproval: async () => {
      waiting();
      return new Promise(() => {});
    } });
    await reached;
  }
}
if (mode === "question") {
  await runtime.effects.pendings.open({ kind: "text", why: "Should tests run?", ttlMs: 600000,
    origin: { session: session.ref.id, run: run.ref.id } }, await runtime.readClock());
}
let startedAtMs;
if (mode === "park") {
  await runtime.shutdown();
} else if (mode === "completed") {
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
process.stdout.write(JSON.stringify({ session: session.ref, run: run.ref, startedAtMs, observed }) + "\n");
