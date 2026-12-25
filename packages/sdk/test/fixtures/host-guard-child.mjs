import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { endWithHost, forgetGroup } from "../../dist/node.js";

// One program watched, one forgotten again. Then this process waits to be killed outright.
const start = () => { const child = spawn("/bin/sh", ["-c", "sleep 300 & wait"], { detached: true, stdio: "ignore" }); child.unref(); return child.pid; };
const watched = start(), forgotten = start();
endWithHost(watched); endWithHost(forgotten); forgetGroup(forgotten);
writeFileSync(process.argv[2], JSON.stringify({ watched, forgotten }));
setTimeout(() => process.stdout.write("ready\n"), 200);
setInterval(() => undefined, 1_000);
