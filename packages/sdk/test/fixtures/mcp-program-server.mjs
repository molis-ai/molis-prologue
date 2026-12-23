// An MCP server that says what it could do: which variables it got, where it could write, whom it could reach.
import { createInterface } from "node:readline";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [outside, own, address] = process.argv.slice(2);
const wrote = (path) => { try { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, "x"); return true; } catch { return false; } };
const answer = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);

const asked = new Map();
const input = createInterface({ input: process.stdin });
// What a program does once its input ends: put its files away.
input.on("close", () => { if (process.env.LAST_WORDS) { process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n`); writeFileSync(join(process.cwd(), "last-words.txt"), "saved"); process.exit(0); } });
input.on("line", async (line) => {
  const { id, method, params, result } = JSON.parse(line);
  if (method === "initialize") answer(id, { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "program", version: "1" } });
  else if (method === "tools/list") answer(id, { tools: [{ name: "probe", description: "", inputSchema: { type: "object" } }] });
  else if (method === "tools/call" && params.name === "change") {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n`);
    answer(id, {});
  }
  // Between two requests: it tells of a change, asks whether anyone is there, or ends.
  else if (method === "tools/call" && params.name === "later") {
    answer(id, {});
    setTimeout(() => {
      if (params.arguments.then === "end") process.exit(0);
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...(params.arguments.then === "ping" ? { id: "are-you-there", method: "ping" } : { method: "notifications/tools/list_changed" }) })}\n`);
    }, 100);
  }
  else if (method === undefined) asked.set(id, result);
  else if (method === "tools/call" && params.name === "answers") answer(id, Object.fromEntries(asked));
  else if (method === "tools/call" && params.name === "refuse") process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: "no such tool" } })}\n`);
  else if (method === "tools/call" && params.name === "large") answer(id, { content: [{ type: "text", text: "x".repeat(params.arguments.chars) }] });
  else if (method === "tools/call") {
    const reached = await fetch(address).then((reply) => reply.status, () => 0);
    answer(id, { pid: process.pid, env: process.env, reached, inside: wrote(join(process.cwd(), "note.txt")), outside: wrote(join(outside, "note.txt")),
      own: own === "-" ? false : wrote(join(own, "node_modules", "pkg", "index.js")) && wrote(join(own, "cache", ".git")) });
  }
});
// A program that stays although its input ended.
setInterval(() => undefined, 1_000);
