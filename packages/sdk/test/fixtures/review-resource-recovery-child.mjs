import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { join } from "node:path";

const [temp, mode] = process.argv.slice(2);
const app = { appId: "prologue.review-resource.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
setInterval(() => {}, 1000);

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

async function publishDurable(runtime, label, text) {
  const bytes = new TextEncoder().encode(text);
  const stage = runtime.resources.stage({
    mediaKind: "text",
    byteLength: bytes.byteLength,
    label,
  });
  if (bytes.byteLength > 0) {
    stage.write(bytes);
  }
  const handle = await stage.publishDurable();
  const read = await readAll(runtime, handle.ref);
  if (!read.equals(Buffer.from(bytes))) {
    throw new Error(`producer could not read back ${label}`);
  }
  return handle.ref;
}

if (mode === "pending") {
  const runtime = await createRuntime({
    app,
    host: actual,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
  });
  const session = await runtime.sessions.create();
  const root = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
  const mutator = runtime.createMutator({ rootRef: root, sessionId: session.ref.id, mode: "build" });
  const approve = async (effect) => {
    await runtime.effects.pendings.answer(
      effect.pending.ref,
      { kind: "effect-approval", answer: "allow" },
      await runtime.readClock(),
    );
    return runtime.effects.get(effect.ref);
  };
  const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
  const checkpointId = (
    await mutator.applyPatch(plan, await runtime.readClock(), { awaitApproval: approve })
  ).checkpointId;
  await mutator.rewind(
    checkpointId,
    await runtime.readClock(),
    undefined,
    {
      awaitApproval: async (effect) => {
        const resource = effect.proposal.reviewRef;
        const body = await readAll(runtime, resource);
        process.stdout.write(
          JSON.stringify({
            session: session.ref,
            resource,
            checkpointId,
            fingerprint: effect.proposal.inputFingerprint,
            bytes: body.toString("base64"),
          }) + "\n",
        );
        return new Promise(() => {});
      },
    },
    "restart-pending",
  );
} else if (mode === "memory") {
  const runtime = await createRuntime({ app, host: actual, preset: "local-agent" });
  const bytes = new TextEncoder().encode("memory-only");
  const stage = runtime.resources.stage({
    mediaKind: "text",
    byteLength: bytes.byteLength,
    label: "memory",
  });
  stage.write(bytes);
  const handle = stage.publish();
  process.stdout.write(JSON.stringify({ resource: handle.ref }) + "\n");
} else {
  const runtime = await createRuntime({
    app,
    host: actual,
    preset: "local-agent",
    config: { resource: { publish: { maxChunkBytes: 16 } } },
  });
  const empty = await publishDurable(runtime, "empty", "");
  const small = await publishDurable(runtime, "small", "hello");
  const chunked = await publishDurable(runtime, "chunked", "0123456789abcdef0123456789");
  process.stdout.write(JSON.stringify({ empty, small, chunked }) + "\n");
}
