// P2j (docs/slices/taskboard-collaboration.md, 外部条件：检查器口): copy into a clean consumer after installing the packed SDK;
// no source imports. A step waits on something the App owns, looked at by the App's read-only checker in the Runtime's own
// queue lane: an unknown checker is refused, looks repeat while pending, a satisfied look ends the wait, and the App's own
// queue does not take the Runtime's kinds.
import assert from "node:assert/strict";
import { join } from "node:path";
import { createRuntime, DEFAULT_EXTERNAL_LIMITS } from "@prologue/sdk";
import { createNodeHost } from "@prologue/sdk/node";

assert.equal(typeof DEFAULT_EXTERNAL_LIMITS.maxErrors, "number");
let ready = false;
const looks = [];
const runtime = await createRuntime({
  app: { appId: "prologue.checks.consumer", appVersion: "1.0.0" },
  host: createNodeHost({ storageRoot: join(process.cwd(), "checks-store") }),
  preset: "local-agent",
  network: { model: true },
  config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 60 } } },
  conditionCheckers: {
    describe: (id, version) => (id === "build" && version === "1"
      ? { readOnly: true, checkParams: (params) => (typeof params?.job === "string" ? undefined : "names the build job") } : undefined),
    check: async ({ attempt }) => {
      looks.push(attempt);
      return ready ? { status: "satisfied", source: { ref: "job-7" } } : { status: "pending" };
    },
  },
});
const until = async (what, label) => {
  for (const deadline = Date.now() + 5_000; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
try {
  const me = (await runtime.sessions.create()).ref;
  const board = await boardIn(runtime.boards, { keepFinished: 5, nodes: [{ id: "p", title: "waits on the build", dependsOn: [], onFailure: "block-for-human", assignee: me }] });
  await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
  const arrangement = (checker) => ({
    scope: { board: board.ref.id, node: "p", generation: 1 },
    on: [{ kind: "external", check: { checker, params: { job: "nightly" } } }],
    mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: true,
  });
  await assert.rejects(runtime.waits.arm({ session: me, by: "app", reason: "the build", arrangement: arrangement({ id: "build", version: "9" }) }, Date.now()),
    (error) => error.code === "WAIT_CHECKER_UNKNOWN");
  const { wait } = await runtime.waits.arm({ session: me, by: "app", reason: "the build", arrangement: arrangement({ id: "build", version: "1" }) }, Date.now());
  await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "waiting" });
  await until(() => looks.length >= 2, "two looks");
  assert.equal(runtime.waits.get(wait.ref.id).state, "waiting");
  ready = true;
  await until(() => runtime.waits.get(wait.ref.id).state === "satisfied", "the wait being satisfied");
  assert.equal(runtime.boards.get(board.ref).nodes.find((node) => node.id === "p").continuation.state, "eligible");
  await assert.rejects(runtime.queue.enqueue({ key: "mine", sessionRef: me, work: { kind: "prologue:wait-check", payload: {} }, dueAtMs: Date.now() }),
    (error) => error.code === "QUEUE_KIND_RESERVED");
  assert.deepEqual(runtime.ledgerFailures, []);
  console.log("task board checks consumer check passed: unknown checker refused, looks paced while pending, satisfied ends the wait, reserved queue kind refused");
} finally {
  await runtime.shutdown();
}

/** 开一张新板（键每次不同），再把这一组步骤加上去。 */
async function boardIn(boards, { nodes, ...opening }) {
  const opened = await boards.open({ key: `fixture-${crypto.randomUUID()}`, ...opening });
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes });
}
