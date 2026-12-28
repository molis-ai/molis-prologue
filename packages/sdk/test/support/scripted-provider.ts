import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { createRuntime, type AgentControl, type ModelEvent, type Runtime } from "../../src/index.js";
import { createNodeHost } from "../../src/node.js";

/** A provider on loopback that answers from a script, a real Node Host in front of it, and a real ledger behind. */
export const PROTOCOLS = ["openai-compatible", "anthropic-compatible"] as const;
export type Protocol = (typeof PROTOCOLS)[number];
/** `thinking: ""`: the provider keeps the words back and sends the signature only; `unsigned`: not even that. `redacted`: a thinking block it keeps to itself. `status`: it refuses instead of answering. */
export type Reply = { readonly text?: string; readonly thinking?: string; readonly unsigned?: true; readonly redacted?: string; readonly status?: number; readonly calls?: readonly (readonly [name: string, args: object, id?: string])[] };
type Message = { readonly role: string; readonly content: unknown };
type StartInput = Parameters<Runtime["startAgentRun"]>[0];

let ids = 0, thoughts = 0;

type Block = { readonly type: string; readonly [key: string]: unknown };
const plain = (value: unknown): unknown => Array.isArray(value) ? value.map(plain) : value !== null && typeof value === "object"
  ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "cache_control").sort(([a], [b]) => a < b ? -1 : 1).map(([key, one]) => [key, plain(one)])) : value;
const isThought = (block: Block): boolean => block.type === "thinking" || block.type === "redacted_thinking";
const rowsOf = (messages: readonly Message[]) => messages.flatMap(({ role, content }) =>
  (typeof content === "string" ? [{ type: "text", text: content }] : content as Block[]).map((block) => ({ role, block: plain(block) as Block })));
/**
 * What Claude models with preserved thinking sign a thought with, and compare when it comes back: `system`, the tools that are not
 * deferred, and every message before it. The thoughts themselves are not compared, but each names the one it was produced after.
 * https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks
 */
function frontOf(body: Body, before: ReturnType<typeof rowsOf>): string {
  const system = typeof body.system === "string" ? body.system : (body.system as { text: string }[] | undefined ?? []).map((one) => one.text).join("\n");
  return createHash("sha256").update(JSON.stringify([system, plain((body.tools as { defer_loading?: boolean }[] | undefined ?? []).filter((tool) => !tool.defer_loading)),
    before.filter(({ block }) => !isThought(block))])).digest("hex");
}
function sign(body: Body): string {
  const rows = rowsOf(body.messages), last = rows.findLast(({ block }) => block.type === "thinking")?.block.signature as string | undefined;
  return ["signed", frontOf(body, rows), last?.split(":")[3] ?? "none", String(++thoughts)].join(":");
}
/** The first thought this request may not carry. */
function unbound(body: Body): string | undefined {
  const rows = rowsOf(body.messages);
  let previous: string | undefined;
  for (const [at, { block }] of rows.entries()) {
    if (block.type !== "thinking") continue;
    const [, front, after, own] = (block.signature as string).split(":");
    if (front !== frontOf(body, rows.slice(0, at)) || (previous !== undefined && after !== previous)) return String(block.thinking);
    previous = own;
  }
  return undefined;
}

/** The first call that comes without the reasoning its provider wants back with it. */
const bare = (body: Body): string | undefined => (body.messages as readonly { tool_calls?: readonly { id: string }[]; reasoning_content?: string }[])
  .find((message) => message.tool_calls && !message.reasoning_content)?.tool_calls?.[0]?.id;

function frames(protocol: Protocol, { text, thinking, unsigned, redacted, calls = [] }: Reply, signature?: string): string {
  if (protocol === "openai-compatible") {
    const deltas = [...(thinking ? [{ reasoning_content: thinking }] : []), ...(text ? [{ content: text }] : []), ...(calls.length ? [{ tool_calls: calls.map(([name, args, id = `c${++ids}`], index) => ({ index, id, type: "function",
      function: { name, arguments: JSON.stringify(args) } })) }] : [])];
    return deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`).join("") +
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`;
  }
  const out: object[] = [{ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "m", content: [], usage: { input_tokens: 1, output_tokens: 0 } } }];
  const block = (content_block: object, deltas: object[]) => {
    const index = out.filter((one) => (one as { type: string }).type === "content_block_start").length;
    out.push({ type: "content_block_start", index, content_block }, ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })), { type: "content_block_stop", index });
  };
  if (thinking !== undefined) block({ type: "thinking", thinking: "", signature: "" }, [...(thinking ? [{ type: "thinking_delta", thinking }] : []),
    ...(unsigned ? [] : [{ type: "signature_delta", signature: signature ?? `signed:${thinking.slice(0, 40)}` }])]);
  if (redacted) block({ type: "redacted_thinking", data: redacted }, []);
  if (text) block({ type: "text", text: "" }, [{ type: "text_delta", text }]);
  for (const [name, args, id = `c${++ids}`] of calls) block({ type: "tool_use", id, name, input: {} }, [{ type: "input_json_delta", partial_json: JSON.stringify(args) }]);
  out.push({ type: "message_delta", delta: { stop_reason: calls.length ? "tool_use" : "end_turn" }, usage: { output_tokens: 1 } }, { type: "message_stop" });
  return out.map((one) => `event: ${(one as { type: string }).type}\ndata: ${JSON.stringify(one)}\n\n`).join("");
}

type Body = { readonly messages: readonly Message[]; readonly system?: unknown; readonly tools?: unknown };

export interface Bench {
  readonly bodies: Body[];
  /** What this provider refused a request for: a thought, when it checks what it signed (`binds`), or a call without its reasoning (`replays`). */
  readonly refused: string[];
  readonly dir: string;
  /** Where the scripted provider answers, as a Run names it. */
  readonly at: Pick<StartInput["start"], "endpoint" | "credentialRef">;
  readonly runtime: Runtime;
  readonly session: StartInput["session"];
  /** Another process: a new Runtime on the same storage, and the same conversation opened from it. */
  readonly restart: () => Promise<void>;
  readonly run: (said: string, replies: readonly Reply[], extra?: Omit<Partial<StartInput>, "agent" | "start"> & { readonly agent?: Partial<StartInput["agent"]>; readonly as?: Protocol; readonly model?: string; readonly params?: StartInput["start"]["params"];
    readonly start?: Partial<StartInput["start"]>; readonly ends?: "completed" | "failed" | "cancelled";
    /** Does not look back at what was said before. */
    readonly fresh?: boolean },
    during?: (event: ModelEvent, control: AgentControl) => void) => Promise<ModelEvent[]>;
}

export async function bench(protocol: Protocol, use: (bench: Bench) => Promise<void>, { binds, replays, lines = 80, dispatch, answers, ...options }: Partial<Parameters<typeof createRuntime>[0]> & { /** Answers this request, instead of the next line of the script. */ readonly answers?: (body: string) => Reply | undefined; readonly dispatch?: Pick<NonNullable<Parameters<typeof createNodeHost>[0]>, "beforeModelDispatch">; readonly binds?: boolean; readonly replays?: boolean; readonly lines?: number } = {}): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "same-writing-")), project = join(dir, "project");
  mkdirSync(project);
  for (const name of ["a", "b", "c", "d"]) writeFileSync(join(project, `${name}.txt`), `${name.toUpperCase()} line\n`.repeat(lines));
  const bodies: Body[] = [], refused: string[] = [];
  let script: Reply[] = [], starts = 0, speaking = protocol;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const asked = JSON.parse(body) as Body;
    bodies.push(asked);
    const broken = binds ? unbound(asked) : replays ? bare(asked) : undefined;
    if (broken !== undefined) {
      refused.push(broken);
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: binds ? "messages.1.content.0: The block is bound to a different conversation" : "The reasoning_content of a call must be passed back" } }));
      return;
    }
    const reply = answers?.(body) ?? script.shift() ?? { text: "All done." };
    response.writeHead(reply.status ?? 200, { "content-type": reply.status ? "application/json" : "text/event-stream" });
    response.end(reply.status ? JSON.stringify({ error: { message: "try later" } }) : frames(request.url?.startsWith("/anthropic") ? "anthropic-compatible" : speaking, reply, binds ? sign(asked) : undefined));
  });
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("loopback required");
  const open = async () => {
    const runtime = await createRuntime({ app: { appId: "same-writing.example", appVersion: "1.0.0" }, preset: "local-agent",
      host: createNodeHost({ storageRoot: join(dir, "store"), ...dispatch }), network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "allow", kinds: ["exec", "local_write"] }], ...options });
    return { runtime, credentialRef: (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } })).ref,
      rootRef: (await runtime.workspace.authorize({ path: project })).ref };
  };
  let now = await open();
  const endpoint = `http://127.0.0.1:${String(address.port)}/model`;
  try {
    let session = await now.runtime.sessions.create();
    await use({ bodies, refused, dir, get at() { return { endpoint, credentialRef: now.credentialRef }; }, get runtime() { return now.runtime; }, get session() { return session; },
      restart: async () => {
        await now.runtime.shutdown();
        now = await open();
        session = (await now.runtime.sessions.open(session.ref))!;
      },
      run: async (said, replies, { agent, as = protocol, model = "m", params, start, ends = "completed", fresh, ...extra } = {}, during) => {
        const { runtime, credentialRef, rootRef } = now;
        script = [...replies];
        speaking = as;
        const { run, control } = await runtime.startAgentRun({ session, rootRef, ...(!fresh && { history: "session" as const }),
          start: { protocol: as, endpoint, model, credentialRef, promptCache: "best-effort", ...(params && { params }),
            messages: [{ role: "system", text: "Keep it short." }, { role: "user", text: said }], ...start }, ...extra,
          agent: { idempotencyKey: `run-${String(++starts)}`, mode: "build", toolNames: ["read", "write", "run-command", "read-resource"], ...agent } });
        const seen: ModelEvent[] = [];
        await new Promise<void>((resolve) => run.subscribe((event) => {
          seen.push(event);
          during?.(event, control);
          if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
        }));
        expect(seen.at(-1)?.type).toBe(ends);
        return seen;
      } });
  } finally {
    await now.runtime.shutdown();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The messages as the provider reads them: where a cache breakpoint sits is not part of the text. */
export const read = (messages: readonly Message[]): string[] => messages.map(({ role, content }) => {
  const blocks = Array.isArray(content) ? content.map(({ cache_control: _mark, ...block }: Record<string, unknown>) => block) : [{ text: content, type: "text" }];
  return JSON.stringify({ role, blocks });
});
/** How many of the last request's messages the next request opens with. */
export function shared({ bodies }: Bench, last: number): number {
  const before = read(bodies[last]!.messages), after = read(bodies[last + 1]!.messages);
  const parts = before.findIndex((one, index) => one !== after[index]);
  return parts < 0 ? before.length : parts;
}
/** The next request says everything the last one did, the same way and in the same order. */
export const opensTheSame = (one: Bench, last: number): void => {
  const { messages: _said, ...before } = one.bodies[last]!, { messages: _next, ...after } = one.bodies[last + 1]!;
  expect(after).toEqual(before);
  expect(read(one.bodies[last + 1]!.messages).slice(0, one.bodies[last]!.messages.length)).toEqual(read(one.bodies[last]!.messages));
};

