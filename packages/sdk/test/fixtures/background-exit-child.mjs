import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Starts a background command that outlives its run, then exits without closing the Runtime (a service stopped).
const [temp] = process.argv.slice(2);
const project = join(temp, "project");
mkdirSync(project, { recursive: true });
const runtime = await createRuntime({
  app: { appId: "prologue.background-exit", appVersion: "0.1.0" },
  host: createNodeHost({ storageRoot: join(temp, "store") }),
  preset: "local-agent",
  network: { model: true },
  posture: { sandbox: "workspace-write" },
  rules: [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }],
});
const grant = await runtime.workspace.authorize({ path: project });
const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
// Sleeps far past the test's timeout, so a command that was not stopped shows up as a failure, not as a natural exit.
const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo $$ > pid; exec sleep 600"] });
await mutator.startBackground(plan, await runtime.readClock(), { outlive: true });
// Ready means the shell ran and wrote its whole pid: `>` creates the file before `echo` writes "<pid>\n" in one write.
// The wait has no cap of its own; the test's timeout bounds it.
const written = () => { try { return /^\d+\n$/.test(readFileSync(join(project, "pid"), "utf8")); } catch { return false; } };
while (!written()) await new Promise((resolve) => setTimeout(resolve, 20));
process.exit(0);
