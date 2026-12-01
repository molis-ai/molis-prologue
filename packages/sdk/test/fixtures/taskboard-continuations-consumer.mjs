// P2i (docs/slices/taskboard-collaboration.md, 接续): copy into a clean consumer after installing the packed SDK; no source
// imports. A step's continuation through the public entries: once its wait is over the App is asked to start it (a refusal
// holds the step for a person), going on early makes it eligible at once, and a start the App answers is recorded on the step.
import assert from "node:assert/strict";
import { join } from "node:path";
import { createRuntime } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

const asked = [];
let answer = { refused: { code: "NO_BUDGET" } };
const runtime = await createRuntime({
  app: { appId: "prologue.continuations.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot: join(process.cwd(), "continuations-store") }),
  preset: "local-agent",
  network: { model: true },
  collaborationHost: {
    admitDispatch: async () => ({ admit: true }),
    startContinuation: async ({ continuation, scope }) => {
      asked.push({ node: scope.node, key: continuation.requestKey, state: continuation.state });
      return answer;
    },
  },
});
const NODE = { dependsOn: [], onFailure: "block-for-human" };
// The steps belong to sessions the Runtime holds: a continuation's material is resolved from its session (P2j).
const me = (await runtime.sessions.create()).ref;
const other = (await runtime.sessions.create()).ref;
const until = async (what, label) => {
  for (const deadline = Date.now() + 5_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
try {
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [
    { id: "p", title: "waits on c", ...NODE, assignee: me },
    { id: "q", title: "waits on d", ...NODE, assignee: me },
    { id: "c", title: "c", ...NODE, assignee: other },
    { id: "d", title: "d", ...NODE, assignee: other },
  ] });
  const ref = board.ref;
  const step = (id) => runtime.boards.get(ref).nodes.find((node) => node.id === id);
  const arm = async (node, on) => {
    await runtime.boards.transition({ ref, nodeId: node, to: "running" });
    const { wait } = await runtime.waits.arm({ session: me, by: "app", reason: `${on} done`, arrangement: {
      scope: { board: ref.id, node, generation: 1 }, on: [{ kind: "node", board: ref.id, node: on }], mode: "all", until: "success",
      onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: true } }, Date.now());
    await runtime.boards.transition({ ref, nodeId: node, to: "waiting" });
    return wait;
  };
  for (const id of ["c", "d"]) await runtime.boards.transition({ ref, nodeId: id, to: "running" });

  // Satisfied: the App is asked to start it under the request key; it refuses, and the step waits for a person.
  await arm("p", "c");
  await runtime.boards.transition({ ref, nodeId: "c", to: "succeeded" });
  await until(() => step("p").continuation?.state === "blocked", "the refused continuation being blocked");
  assert.deepEqual(asked.map((one) => [one.node, one.state]), [["p", "claimed"]]);
  assert.equal(asked[0].key, step("p").continuation.requestKey);
  assert.equal(step("p").state, "blocked");
  assert.equal(step("p").continuation.reason.code, "NO_BUDGET");

  // Going on early: eligible at once, the App is asked; the run it answers with is the step's continuation.
  answer = { run: { kind: "run", id: "app-run-1", revision: 1 } };
  const wait = await arm("q", "d");
  const went = await runtime.waits.continueEarly(wait.ref.id, Date.now(), "enough");
  assert.equal(went.state, "cancelled");
  assert.equal(went.continued, true);
  await until(() => step("q").continuation?.state === "started", "the continuation being started");
  assert.equal(step("q").continuation.run.id, "app-run-1");
  assert.deepEqual(runtime.ledgerFailures, []);
  console.log("task board continuations consumer check passed: asked to start, refusal held for a person, early continue started through the public entry");
} finally {
  await runtime.shutdown();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
