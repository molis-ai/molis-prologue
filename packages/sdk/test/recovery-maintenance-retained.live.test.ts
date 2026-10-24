import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createRuntime, type ExactRef, type PurgePreview, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryMaintenance, type NodeRecoveryMaintenanceInput } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const OWNER = { scope: "project" as const, owner: "retained-control" };
function bytes(root: string) {
  const result: Record<string, string> = {};
  const visit = (path: string) => { for (const entry of readdirSync(path, { withFileTypes: true })) {
    const next = join(path, entry.name), key = relative(root, next);
    if (entry.isDirectory()) { result[key] = "directory"; visit(next); } else result[key] = readFileSync(next).toString("base64");
  } };
  visit(root); return result;
}
function options(root: string, appId: string, sessionPurges: readonly PurgePreview[]): NodeRecoveryMaintenanceInput {
  const fixture = memoryFixture(appId, [OWNER], ["manage-read", "delete"]);
  return { storageRoot: root, app: { appId, appVersion: "0.1.0" }, sessionPurges, assertCurrent: () => {},
    memory: { policy: fixture.config.memory, context: fixture.binding.context, scopes: [OWNER],
      authority: { ...fixture.memoryAuthority, authorizeAdoption: async () => true } } };
}
async function selected(runtime: Runtime) {
  const session = await runtime.sessions.create(); await session.appendEntry({ key: "selected", data: "Explicitly selected private data" });
  return { ref: session.ref, preview: await session.previewPurge() };
}
async function preserve(root: string, appId: string, target: Awaited<ReturnType<typeof selected>>) {
  const before = bytes(root), writer = await openNodeRecoveryMaintenance(options(root, appId, [target.preview]));
  try {
    expect(bytes(root)).toEqual(before);
    expect(await writer.purgeSession({ ref: target.ref })).toMatchObject({ state: "purged", preview: target.preview });
  } finally { await writer.close(); }
  const unchanged = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([path]) => !path.includes(target.ref.id)));
  expect(unchanged(bytes(root))).toEqual(unchanged(before));
}
async function until(test: () => boolean) {
  const deadline = Date.now() + 5000;
  while (!test()) { if (Date.now() > deadline) throw new Error("The public control fixture did not reach its expected state."); await delay(10); }
}

it("leaves a checked external wait and an eligible continuation byte-identical without delivering new Session input", async () => {
  const home = mkdtempSync(join(tmpdir(), "prologue-retained-wait-")), root = join(home, "store"), appId = "prologue.retained-wait";
  let runtime: Runtime | undefined, checks = 0;
  try {
    runtime = await createRuntime({ app: { appId, appVersion: "0.1.0" }, host: createNodeHost({ storageRoot: root }),
      conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }), check: async () => { checks++; return { status: "pending" }; } },
      config: { waits: { autoContinue: false, external: { minFirstMs: 20, maxIntervalMs: 60 } } } });
    const session = await runtime.sessions.create(), worker = await runtime.sessions.create(), target = await selected(runtime);
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: ["wait", "continue"].map(id => ({
      id, title: `Retained ${id}`, dependsOn: [], onFailure: "block-for-human" as const, assignee: id === "wait" ? worker.ref : session.ref,
    })) });
    for (const nodeId of ["wait", "continue"]) await runtime.boards.transition({ ref: board.ref, nodeId, to: "running" });
    const waiting = await runtime.waits.arm({ session: worker.ref, by: "app", reason: "Retained external progress", arrangement: {
      scope: { board: board.ref.id, node: "wait", generation: 1 }, on: [{ kind: "external", check: {
        checker: { id: "retained", version: "1" }, params: { original: true }, source: { kind: "job", id: "retained-job" },
      } }], mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60000, autoContinue: false,
    } }, Date.now());
    await until(() => checks > 0);
    expect(runtime.waits.get(waiting.wait.ref.id)).toMatchObject({ state: "waiting", checks: { generation: 1 } });
    const early = await runtime.waits.arm({ session: session.ref, by: "app", reason: "Retained continuation", arrangement: {
      scope: { board: board.ref.id, node: "continue", generation: 1 }, on: [{ kind: "node", board: board.ref.id, node: "wait" }],
      mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60000, autoContinue: false,
    } }, Date.now());
    await runtime.boards.transition({ ref: board.ref, nodeId: "continue", to: "waiting" });
    await runtime.waits.continueEarly(early.wait.ref.id, Date.now(), "App retains the eligible continuation");
    expect(runtime.boards.get(board.ref).nodes.find(one => one.id === "continue")?.continuation?.state).toBe("eligible");
    // Persist the real eligible decision. Maintenance must not run the ordinary resume driver or create input.
    expect((await session.inputQueue()).queued).toEqual([]);
    await runtime.shutdown(); runtime = undefined; const beforeChecks = checks;
    await preserve(root, appId, target); await delay(80); expect(checks).toBe(beforeChecks);
  } finally { await runtime?.shutdown(); rmSync(home, { recursive: true, force: true }); }
});

type Producer = { readonly session: ExactRef<"session">; readonly run?: ExactRef<"run">; readonly effect?: ExactRef<"effect">; readonly pending?: ExactRef<"pending"> };
async function produce(home: string, fixture: string, mode: string): Promise<Producer> {
  const child = spawn(process.execPath, [fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url)), home, mode], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    const produced = await new Promise<Producer>((resolve, reject) => {
      let out = "", err = ""; const timer = setTimeout(() => reject(new Error(`Control fixture timed out: ${err}`)), 10000);
      child.stderr!.on("data", chunk => { err += String(chunk); });
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", code => { clearTimeout(timer); if (code !== 0) reject(new Error(`Control fixture exited ${String(code)}: ${err}`)); });
      child.stdout!.on("data", chunk => { out += String(chunk);
        const line = out.split("\n").find(one => one.startsWith("{") && one.endsWith("}"));
        if (line !== undefined) { clearTimeout(timer); resolve(JSON.parse(line) as Producer); }
      });
    });
    if (mode === "park" && child.exitCode === null) await once(child, "exit");
    return produced;
  } finally {
    if (child.exitCode === null && child.signalCode === null) { const ended = once(child, "exit"); child.kill("SIGKILL"); await ended; }
  }
}

it.each([
  { label: "parked question", appId: "prologue.run-recovery.live", fixture: "run-recovery-child.mjs", mode: "park" },
  { label: "undispatched Effect awaiting approval", appId: "prologue.effect-pending.live", fixture: "effect-pending-recovery-child.mjs", mode: "pending" },
])("preserves an unselected $label from a stopped real Node producer", async ({ appId, fixture, mode }) => {
  const home = mkdtempSync(join(tmpdir(), "prologue-retained-control-")), root = join(home, "store");
  mkdirSync(join(home, "project")); writeFileSync(join(home, "project", "draft.txt"), "Original\n");
  let runtime: Runtime | undefined;
  try {
    const host = createNodeHost({ storageRoot: root });
    runtime = await createRuntime({ app: { appId, appVersion: "0.1.0" }, host });
    const target = await selected(runtime); await runtime.shutdown(); runtime = undefined;
    // Existing public production fixtures: synthetic in-memory protocol for ask-user; real local Effect preparation for rewind.
    // No remote model/network. The parked producer exits normally; the waiting Effect producer is killed before maintenance opens.
    const producer = await produce(home, fixture, mode);
    if (mode === "park") {
      const runs = (await host.storage.list({ kind: `${appId}~runs` })).records;
      expect(runs.find(record => record.metadata.runId === producer.run?.id)?.metadata).toMatchObject({ parked: { pending: expect.any(String) } });
    } else {
      expect(producer.effect).toBeDefined();
      expect(await host.storage.get({ kind: `${appId}~effects`, id: producer.effect!.id })).toMatchObject({ hasSecureBody: true });
      expect(await host.storage.get({ kind: `${appId}~pendings`, id: producer.pending!.id })).toMatchObject({ tombstoned: false });
    }
    await preserve(root, appId, target);
  } finally { await runtime?.shutdown(); rmSync(home, { recursive: true, force: true }); }
}, 20000);
