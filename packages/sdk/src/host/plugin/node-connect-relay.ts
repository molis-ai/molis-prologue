/**
 * Runs only inside a command's private Linux network namespace.
 * This process never resolves a destination. It forwards the local CONNECT
 * conversation to the Host, which alone accepts or refuses each destination.
 */
import { connect, createServer } from "node:net";
import { spawn } from "node:child_process";

const [pipe, executable, ...args] = process.argv.slice(2);
if (!pipe || !executable) process.exit(1);
const relay = createServer(local => {
  const host = connect(pipe);
  local.on("error", () => host.destroy());
  host.on("error", () => local.destroy());
  host.on("close", () => local.destroy());
  local.on("close", () => host.destroy());
  host.pipe(local);
  local.pipe(host);
});
relay.on("error", () => process.exit(1));
relay.listen(0, "127.0.0.1", () => {
  const address = relay.address();
  if (!address || typeof address === "string") process.exit(1);
  const endpoint = "http://127.0.0.1:" + address.port;
  for (const key of ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "all_proxy"]) {
    process.env[key] = endpoint;
  }
  const child = spawn(executable, args, { stdio: "inherit", shell: false });
  child.once("error", () => process.exit(1));
  child.once("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 1);
  });
});
