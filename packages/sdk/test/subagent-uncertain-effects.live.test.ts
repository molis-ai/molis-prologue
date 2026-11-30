import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createPrologueError, createRuntime, isTerminalEventType, type ModelEvent, type PrologueHost } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

/**
 * The tree-wide pause on the real Node Host: real disk (effect ledger and dispatch fence), real processes. Only the
 * model line is scripted, routed by the request body. The child's command really runs and then loses its receipt.
 */

const tool = (id: string, name: string, args: object) => ({ index: 0, id, function: { name, arguments: JSON.stringify(args) } });
const callFrames = (id: string, name: string, args: object) => [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [tool(id, name, args)] } }] })}\n`, "data: [DONE]\n"];
const sayFrames = (text: string) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`, "data: [DONE]\n"];
const script = (name: string) => `import { appendFileSync } from "node:fs";\nappendFileSync("ran.log", "${name}\\n");\n`;

it("child's command outcome unknown → parent's write paused → person confirms it happened → parent writes again in the same Run, command not re-run", async () => {
  const home = mkdtempSync(join(tmpdir(), "paused-tree-live-"));
  const project = join(home, "project");
  mkdirSync(project);
  for (const name of ["a", "parent", "after"]) writeFileSync(join(project, `${name}.mjs`), script(name));
  const real = createNodeHost({ storageRoot: join(home, "store") });
  const scripts: Record<"parent" | "a", readonly (readonly string[])[]> = {
    parent: [
      callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: send once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
      callFrames("parent-write", "run-command", { executable: "node", argv: ["parent.mjs"] }),
      callFrames("parent-after", "run-command", { executable: "node", argv: ["after.mjs"] }),
      sayFrames("Parent done"),
    ],
    a: [callFrames("a-write", "run-command", { executable: "node", argv: ["a.mjs"] })],
  };
  const counters = { parent: 0, a: 0 };
  const bodyOf = new Map<string, string>();
  let next = 0;
  let confirmed!: () => void;
  const reconciled = new Promise<void>((resolve) => { confirmed = resolve; });
  const host: PrologueHost = {
    ...real,
    async prepareModelNetwork(prepared) {
      const id = `routed-${(next += 1)}`;
      bodyOf.set(id, new TextDecoder().decode(prepared.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      const body = bodyOf.get(exec.handle.id) ?? "";
      const parsed = JSON.parse(body) as { messages?: { role: string; content?: unknown }[] };
      const who = (parsed.messages ?? []).some((one) => one.role === "user" && JSON.stringify(one.content).includes("CHILD-A:")) ? "a" : "parent";
      const nth = counters[who];
      counters[who] += 1;
      if (who === "parent" && nth === 2) await reconciled;
      const frames = scripts[who][nth];
      if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${nth} for ${who}`);
      for (const frame of frames) exec.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() { return; },
    // The child's command really runs; its receipt is lost on the way back.
    async runCommand(request) {
      const receipt = await real.runCommand(request);
      if (request.argv[0] === "a.mjs") throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command ran but its receipt was lost.");
      return receipt;
    },
  };
  const runtime = await createRuntime({ app: { appId: "paused-tree-live", appVersion: "1.0.0" }, host, preset: "local-agent",
    network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", match: { what: "command" } },
      { source: "user", effect: "allow", match: { what: "tool" } },
    ] });
  try {
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const root = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();
    const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref,
      agent: { idempotencyKey: "parent", mode: "build", budget: { maxTurns: 10 } },
      start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "fixture", credentialRef: credential.ref,
        messages: [{ role: "user", text: "PARENT-TASK: delegate" }] } });
    const events: ModelEvent[] = [];
    const ended = new Promise<ModelEvent>((resolve) => started.run.subscribe((event) => { events.push(event); if (isTerminalEventType(event.type)) resolve(event); }));
    const resultOf = (callId: string) => events.find((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result" && event.callId === callId);
    for (let tries = 0; tries < 400 && resultOf("parent-write") === undefined; tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(resultOf("parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
    const ran = () => (existsSync(join(project, "ran.log")) ? readFileSync(join(project, "ran.log"), "utf8").trim().split("\n") : []);
    expect(ran()).toEqual(["a"]);
    const unknown = runtime.effects.openEffects()[0]!;
    expect(events.find((event) => event.type === "effect-unknown")).toMatchObject({ effectRef: unknown.ref, rootSession: { id: session.ref.id } });
    expect(await runtime.effects.reconcile(unknown.ref, { kind: "person-confirmed-happened", why: "the person saw it" }))
      .toMatchObject({ state: "completed", confirmedBy: { by: "person", why: "the person saw it" } });
    // The real fence on disk now says done.
    expect((await runtime.effects.inspectDispatch(unknown.ref)).state).toBe("dispatched");
    confirmed();
    expect((await ended).type).toBe("completed");
    expect(resultOf("parent-after")).toMatchObject({ outcome: "returned" });
    // a.mjs ran once and was not run again; the paused parent.mjs never ran.
    expect(ran()).toEqual(["a", "after"]);
  } finally {
    await runtime.shutdown();
    rmSync(home, { recursive: true, force: true });
  }
}, 30_000);
