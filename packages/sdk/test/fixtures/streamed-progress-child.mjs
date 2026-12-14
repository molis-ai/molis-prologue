// Producer for streamed-progress.live: real Node storage, a block write that never returns (the crash point between
// "pushed" and "saved"), then the parent SIGKILLs this process.
import { sessionCommands } from "../../dist/session/core/index.js";
import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { createMemoryHost } from "../../dist/testing/api/index.js";
import { join } from "node:path";

const [temp] = process.argv.slice(2);
const app = { appId: "prologue.streamed-progress.live", appVersion: "0.1.0" };
const actual = createNodeHost({ storageRoot: join(temp, "store") });
const memory = createMemoryHost({ network: { model: true }, script: { frames: [], hang: true } });

/** How many ledger events are on disk right now: the Run record's `through`, or the end of the last block. */
let persistedTo = 0;
let hang = false;
const note = (inputs) => {
  for (const input of inputs) {
    if (input.kind.endsWith("~run-blocks")) persistedTo = Math.max(persistedTo, input.metadata.to);
    else if (input.kind.endsWith("~runs") && typeof input.metadata.through === "number") persistedTo = Math.max(persistedTo, input.metadata.through);
  }
};
const gate = (inputs) => hang && inputs.some((input) => input.kind.endsWith("~run-blocks"));
const storage = actual.storage;
const wrapped = {
  ...storage,
  get: storage.get.bind(storage),
  list: storage.list.bind(storage),
  readSecure: storage.readSecure.bind(storage),
  remove: storage.remove.bind(storage),
  purge: storage.purge.bind(storage),
  discard: storage.discard.bind(storage),
  ...(storage.observations === undefined ? {} : { observations: storage.observations.bind(storage) }),
  commit: async (input) => {
    if (gate([input])) return new Promise(() => {});
    const record = await storage.commit(input);
    note([input]);
    return record;
  },
  commitBatch: async (inputs) => {
    if (gate(inputs)) return new Promise(() => {});
    const records = await storage.commitBatch(inputs);
    note(inputs);
    return records;
  },
  ...(storage.commitGuarded === undefined ? {} : { commitGuarded: async (inputs, fence) => {
    if (gate(inputs)) return new Promise(() => {});
    const records = await storage.commitGuarded(inputs, fence);
    note(inputs);
    return records;
  } }),
};
const host = { ...actual, storage: wrapped };
for (const name of ["writeCredential", "replaceCredential", "deleteCredential", "inspectCredential",
  "prepareModelNetwork", "executeModelNetwork", "cancelModelNetwork", "inspectModelNetwork"]) {
  host[name] = memory[name];
}
setInterval(() => {}, 1000);
const runtime = await createRuntime({ app, host, network: { model: true } });
const session = await runtime.sessions.create();
const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic-only") } });

const observed = [];
/** Boundary events a subscriber received while they were not yet on disk. Must stay empty. */
const earlyBoundary = [];
let pushedUnsaved;
const reached = new Promise((resolve) => { pushedUnsaved = resolve; });
const run = await sessionCommands(session).startRun({
  protocol: "openai-compatible",
  endpoint: "https://example.com/v1/chat/completions",
  model: "local-script",
  credentialRef: credential.ref,
  messages: [{ role: "user", text: "Stream something." }],
}, async ({ emit, flushProgress }) => {
  for (let i = 0; i < 20; i += 1) emit({ type: "text-delta", text: `saved ${i} ` });
  emit({ type: "tool-call", call: { id: "c1", name: "read", input: { path: "a.txt" } } });
  await flushProgress();
  for (let i = 0; i < 30; i += 1) emit({ type: "text-delta", text: `pushed ${i} ` });
  hang = true;
  emit({ type: "fallback", from: "local-script", to: "local-backup", why: "synthetic boundary" });
  for (let i = 0; i < 10; i += 1) emit({ type: "reasoning-delta", text: `behind ${i} ` });
  setTimeout(pushedUnsaved, 50);
  await new Promise(() => {});
});
run.subscribe((event) => {
  const seq = observed.length;
  observed.push(event);
  if (event.type !== "text-delta" && event.type !== "reasoning-delta" && seq >= persistedTo) earlyBoundary.push({ seq, type: event.type });
});
await reached;
process.stdout.write(JSON.stringify({ session: session.ref, run: run.ref, observed, earlyBoundary, persistedTo }) + "\n");
