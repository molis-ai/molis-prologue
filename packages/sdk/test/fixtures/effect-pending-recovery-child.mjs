import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { join } from "node:path";

const [temp, mode] = process.argv.slice(2);
const app = { appId: "prologue.effect-pending.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
setInterval(() => {}, 1000);

function report(extra = {}) {
  process.stdout.write(JSON.stringify(extra) + "\n");
}

async function readAll(runtime, ref) {
  const parts = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
  }
  return Buffer.concat(parts);
}

if (mode === "expiry") {
  const host = {
    ...actual,
    readClock: async () => {
      const now = await actual.readClock();
      return { ...now, monotonicMs: now.monotonicMs + 3_600_000 };
    },
  };
  const runtime = await createRuntime({ app, host, preset: "local-agent" });
  const effect = await runtime.effects.submit({
    kind: "local_write", subject: { what: "tool", name: "confirm", input: "expiry" },
    summary: "Synthetic expiring question", inputFingerprint: "expiring", approvalTtlMs: 120,
  }, { restrict: "ask" });
  report({ pending: effect.pending.ref, deadlineWall: effect.preparedAtMs + 120 });
} else {
  let session;
  let effect;
  let checkpointId;
  const host = {
    ...actual,
    rewindToCheckpoint: async (input) => {
      const receipt = await actual.rewindToCheckpoint(input);
      if (mode === "dispatched") {
        report({
          session: session.ref,
          effect: effect?.ref,
          pending: effect?.pending?.ref,
          resource: effect?.proposal.reviewRef,
          fingerprint: effect?.proposal.inputFingerprint,
          checkpointId,
        });
        return new Promise(() => {});
      }
      return receipt;
    },
  };
  const runtime = await createRuntime({
    app,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
  });
  session = await runtime.sessions.create();
  const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
  const mutator = runtime.createMutator({ rootRef: root, sessionId: session.ref.id, mode: "build" });
  const approve = async (waiting) => {
    await runtime.effects.answer(
      waiting.pending.ref,
      { kind: "effect-approval", answer: "allow" },
    );
    return runtime.effects.get(waiting.ref);
  };
  if (mode === "patch") {
    const nextText = Array.from({ length: 201 }, (_, i) => "row " + i).join("\n");
    const proposal = await mutator.preparePatch({ path: "draft.txt", nextText });
    await mutator.applyPatch(proposal, await runtime.readClock(), {
      awaitApproval: async waiting => {
        const { preview } = JSON.parse((await readAll(runtime, waiting.proposal.reviewRef)).toString("utf8"));
        report({ effect: waiting.ref, resource: waiting.proposal.reviewRef,
          added: preview.hunks[0].lines.filter(line => line.startsWith("+")).length, last: preview.hunks[0].lines.at(-1) });
        return new Promise(() => {});
      },
    });
  }
  const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
  checkpointId = (
    await mutator.applyPatch(plan, await runtime.readClock(), { awaitApproval: approve })
  ).checkpointId;
  await mutator.rewind(
    checkpointId,
    await runtime.readClock(),
    undefined,
    {
      awaitApproval: async (waiting) => {
        effect = waiting;
        if (mode === "pending") {
          await readAll(runtime, waiting.proposal.reviewRef);
          report({
            session: session.ref,
            effect: waiting.ref,
            pending: waiting.pending.ref,
            resource: waiting.proposal.reviewRef,
            fingerprint: waiting.proposal.inputFingerprint,
            checkpointId,
          });
          return new Promise(() => {});
        }
        return approve(waiting);
      },
    },
    `recovery-${mode}`,
  );
  if (mode === "completed") {
    report({
      session: session.ref,
      effect: effect.ref,
      pending: effect.pending?.ref,
      resource: effect.proposal.reviewRef,
      fingerprint: effect.proposal.inputFingerprint,
      checkpointId,
    });
  }
}
