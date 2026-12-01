import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";

const [storageRoot, endpoint, failure = "notice"] = process.argv.slice(2);
const host = createNodeHost({ storageRoot });
const runtime = await createRuntime({ app: { appId: "prologue.child-input-crash", appVersion: "1.0.0" }, host,
  preset: "local-agent", network: { model: true, loopback: true }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
});
const credentialRef = (await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
const session = await runtime.sessions.create();
const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
let observed;
const parent = await runtime.startAgentRun({ session, collaboration: { board: board.ref.id, node: "root" },
  start: { protocol: "openai-compatible", endpoint, model: "scripted", credentialRef, messages: [{ role: "user", text: "parent task" }] },
  agent: { idempotencyKey: "parent", mode: "build", toolNames: ["dispatch-subagent"] },
  subagents: { onStarted: child => { observed = child; child.control.pause(); } },
});
await new Promise((resolve, reject) => parent.run.subscribe(event => {
  if (event.type === "completed") resolve();
  else if (event.type === "failed") reject(new Error(event.error.code));
}));
if (!observed) throw new Error("No child dispatched");
const child = runtime.subagents.list()[0];
const commit = host.storage.commit.bind(host.storage);
host.storage.commit = async input => {
  const envelope = input.kind.endsWith("envelopes") && input.secureBody ? JSON.parse(new TextDecoder().decode(input.secureBody)) : undefined;
  if ((failure === "notice" && envelope) || (failure === "session" && input.kind.endsWith("sessions") && input.metadata.injected?.length)
    || (failure === "completion" && envelope?.state === "completed")) throw new Error("injected notification disk failure");
  return commit(input);
};
const receipt = await runtime.subagents.send({ child: child.ref, parent: { session: session.ref, run: parent.run.ref }, expectedRun: child.run,
  text: "Accepted original before notification failure", key: "input-before-crash" });
process.stdout.write(JSON.stringify({ child, receipt, parent: session.ref, failures: runtime.ledgerFailures.map(one => one.kind) }) + "\n", () => process.exit(0));

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
