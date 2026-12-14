import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Starts a background command that outlives its run, then ends without closing the Runtime (a service stopped):
// `exit` calls process.exit; `signal` waits to be killed by a signal; `app-signal` waits too, with the App's own
// SIGTERM listener (which ends the process itself).
const [temp, how = "exit"] = process.argv.slice(2);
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
// Only fixture cleanup removes the marker. A leaked command stays observable throughout the test,
// then exits even on a failed assertion without addressing a PID outside its namespace.
const lock = process.platform === "linux" ? "flock -n 9 && " : "";
const plan = mutator.prepareCommand({
  executable: "sh",
  argv: ["-c", `exec 9>pid && ${lock}echo $$ >&9 && while test -f pid; do sleep 0.1; done`],
});
await mutator.startBackground(plan, await runtime.readClock(), { outlive: true });
// Ready means the shell ran and wrote its whole pid: `>` creates the file before `echo` writes "<pid>\n" in one write.
// The wait has no cap of its own; the test's timeout bounds it.
const written = () => { try { return /^\d+\n$/.test(readFileSync(join(project, "pid"), "utf8")); } catch { return false; } };
while (!written()) await new Promise((resolve) => setTimeout(resolve, 20));
if (how === "exit") process.exit(0);
if (how === "app-signal") process.on("SIGTERM", () => process.exit(7));
// Keeps the event loop alive until the signal comes; the test sends it once this line is out.
setInterval(() => {}, 1_000);
process.stdout.write("ready\n");
