import { createRuntime } from "../../dist/index.js";
import { createNodeHost } from "../../dist/node.js";
import { existsSync, mkdirSync } from "node:fs";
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
const plan = mutator.prepareCommand({ executable: "sh", argv: ["-c", "echo $$ > pid; exec sleep 30"] });
await mutator.startBackground(plan, await runtime.readClock(), { outlive: true });
for (let i = 0; i < 200 && !existsSync(join(project, "pid")); i++) await new Promise((resolve) => setTimeout(resolve, 20));
process.exit(0);
