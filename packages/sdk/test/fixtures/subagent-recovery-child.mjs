import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp, mode] = process.argv.slice(2);
// "resumed" runs the "completed" producer, then continues the finished child and stops every storage write once the step is
// handed back to it: the process is left between the continuation taking the step and its first attempt.
const queued = mode === "queued" || mode === "siblings";
let admitted = 0;
const completes = mode === "completed" || mode === "resumed";
const app = { appId: "prologue.subagent-recovery.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({
  network: { model: true },
  script: {
    turns:
      completes
        ? [
            {
              frames: [
                `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"dispatch-subagent","arguments":${JSON.stringify(
                  JSON.stringify({
                    instruction: "child-output-marker",
                    tools: [],
                    idempotencyKey: "kid-1",
                    character: "reviewer",
                  }),
                )}}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"content":"child-output-marker"}}]}\n',
                "data: [DONE]\n",
              ],
            },
            {
              frames: [
                'data: {"choices":[{"index":0,"delta":{"content":"parent-finished"}}]}\n',
                "data: [DONE]\n",
              ],
            },
          ]
        : [
            ...(mode === "siblings" ? [1, 2] : [1]).map(index => ({
              frames: [
                `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c${index}","function":{"name":"dispatch-subagent","arguments":${JSON.stringify(
                  JSON.stringify({
                    instruction: "keep-running",
                    tools: [],
                    idempotencyKey: `kid-${index}`,
                    ...(mode === "queued" ? { yield: true } : { background: true }),
                  }),
                )}}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            })),
            ...(mode === "siblings" ? [{ frames: ['data: {"choices":[{"index":0,"delta":{"content":"dispatched"}}]}\n', "data: [DONE]\n"] }] : []),
          ],
  },
});
const hangIds = new Set();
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
let frozen = false;
if (mode === "resumed") {
  const writes = new Set(["commit", "commitBatch", "commitGuarded", "remove", "purge", "discard"]);
  host.storage = new Proxy(actual.storage, {
    get(target, name) {
      const value = Reflect.get(target, name, target);
      if (typeof value !== "function") return value;
      if (!writes.has(name)) return value.bind(target);
      return async (...args) => {
        if (frozen) await new Promise(() => {});
        return value.apply(target, args);
      };
    },
  });
}
if (mode === "running") {
  host.prepareModelNetwork = async (input) => {
    const prepared = await memory.prepareModelNetwork(input);
    if (new TextDecoder().decode(input.body).includes("keep-running")) {
      hangIds.add(prepared.id);
    }
    return prepared;
  };
  host.executeModelNetwork = async (input) => {
    if (hangIds.has(input.handle.id)) {
      await new Promise(() => {});
    }
    return memory.executeModelNetwork(input);
  };
}
setInterval(() => {}, 1000);
const runtime = await createRuntime({
  app,
  host,
  preset: "local-agent",
  network: { model: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  config: { orchestration: { subagent: { maxDepth: 1, maxConcurrent: 3 } } },
});
if (completes) {
  runtime.characters.create({
    id: "reviewer",
    name: "Reviewer",
    role: "reads and comments",
  });
}
const session = await runtime.sessions.create();
const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
const credential = await runtime.credentials.write({
  label: "synthetic",
  secret: { plaintext: new TextEncoder().encode("synthetic-only") },
});
const parentKey = `recovery-${mode}`;
// A dispatch happens under the step the run is bound to: a board with one step, held by this session.
const board = await boardIn(runtime.boards, {
  keepFinished: 5,
  nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }],
});
const { run } = await runtime.startAgentRun({
  session,
  collaboration: { board: board.ref.id, node: "root" },
  rootRef: root,
  start: {
    protocol: "openai-compatible",
    endpoint: "https://example.com/v1/chat/completions",
    model: "local-script",
    credentialRef: credential.ref,
    messages: [{ role: "user", text: "Dispatch a child." }],
  },
  agent: { mode: "build", idempotencyKey: parentKey },
  ...(queued && { subagents: { onStarted({ defer }) { defer(`held-${++admitted}`, new Promise(() => {})); } } }),
});

const report = async () => {
  const listed = runtime.subagents.list();
  const handle = listed[0];
  if (handle === undefined) {
    throw new Error("Producer never registered a child");
  }
  const step = handle.authority === undefined ? undefined
    : runtime.boards.get(handle.authority.board).nodes.find((node) => node.id === handle.authority.node);
  process.stdout.write(
    JSON.stringify({
      parentSession: session.ref,
      parentRun: run.ref,
      parentKey,
      handle,
      step,
    }) + "\n",
  );
  return handle;
};

if (completes) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("fixture run did not complete")), 15_000);
    run.subscribe((event) => {
      if (event.type === "completed") {
        clearTimeout(timer);
        resolve(undefined);
      }
      if (event.type === "failed" || event.type === "cancelled") {
        clearTimeout(timer);
        reject(new Error(`fixture ended as ${event.type}`));
      }
    });
  });
  const handle = await report();
  if (mode === "completed") {
    await runtime.shutdown();
    process.exit(0);
  }
  // The step is back with the child once the resume lands; from then on nothing reaches the disk, the first attempt included.
  runtime.boards.subscribe((event) => {
    if (frozen || event.board !== handle.authority.board.id || event.nodeId !== handle.authority.node) return;
    frozen = true;
    process.stdout.write("resumed\n");
  });
  void runtime.subagents.continue({
    child: handle.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://example.com/v1/chat/completions",
      model: "local-script",
      credentialRef: credential.ref,
      messages: [{ role: "user", text: "Go on." }],
    },
    agent: { mode: "build" },
  }).catch((error) => {
    process.stderr.write(`continue failed: ${String(error?.code ?? error)}\n`);
  });
} else {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("child was not registered")), 15_000);
    run.subscribe((event) => {
      if (event.type === (queued ? "completed" : "subagent-started")) {
        clearTimeout(timer);
        resolve(undefined);
      }
      if (event.type === "failed" || event.type === "cancelled") {
        clearTimeout(timer);
        reject(new Error(`parent ended before child started: ${event.type}`));
      }
    });
  });
  // A terminal event precedes the durable background wait. Crash at the intended boundary.
  if (queued && !runtime.waits.list().length) await new Promise(resolve => {
    const off = runtime.waits.subscribe(() => { off(); resolve(); });
  });
  await report();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
