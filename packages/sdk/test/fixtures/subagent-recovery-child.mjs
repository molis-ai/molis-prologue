import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp, mode] = process.argv.slice(2);
const app = { appId: "prologue.subagent-recovery.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({
  network: { model: true },
  script: {
    turns:
      mode === "completed"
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
            {
              frames: [
                `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"dispatch-subagent","arguments":${JSON.stringify(
                  JSON.stringify({
                    instruction: "keep-running",
                    tools: [],
                    idempotencyKey: "kid-1",
                    background: true,
                  }),
                )}}}]}}]}\n`,
                "data: [DONE]\n",
              ],
            },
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
if (mode === "completed") {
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
});

const report = async () => {
  const listed = runtime.subagents.list();
  const handle = listed[0];
  if (handle === undefined) {
    throw new Error("Producer never registered a child");
  }
  process.stdout.write(
    JSON.stringify({
      parentSession: session.ref,
      parentRun: run.ref,
      parentKey,
      handle,
    }) + "\n",
  );
};

if (mode === "completed") {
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
  await report();
  await runtime.shutdown();
  process.exit(0);
} else {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("child was not registered")), 15_000);
    run.subscribe((event) => {
      if (event.type === "subagent-started") {
        clearTimeout(timer);
        resolve(undefined);
      }
      if (event.type === "failed" || event.type === "cancelled") {
        clearTimeout(timer);
        reject(new Error(`parent ended before child started: ${event.type}`));
      }
    });
  });
  await report();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
