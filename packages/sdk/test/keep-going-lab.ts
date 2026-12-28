import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntime, type AgentControl, type ContextCompactor, type DynamicTool, type ModelEvent, type Run, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/** 长会话的试验台：模型是本机一个真的 HTTP 服务，存储和事件账是真的。每一步是模型要调的几个工具，空的一步是只说一句话；步子走完就收工。 */
export type Step = readonly { readonly name: string; readonly args: object }[];
export const WINDOW = 12_000;
type StartAgentRun = Parameters<Runtime["startAgentRun"]>[0];

export interface RoundOptions {
  readonly compactor?: ContextCompactor;
  readonly window?: number;
  readonly above?: number;
  readonly keepTailRatio?: number;
  readonly material?: string;
  readonly toolNames?: readonly string[];
  readonly agent?: Partial<StartAgentRun["agent"]>;
  readonly promptCache?: "best-effort" | "off";
  readonly onEvent?: (event: ModelEvent, control: AgentControl) => void;
  /** Started without asking for the session's history, as an App starts a first round. */
  readonly fresh?: boolean;
  /** Works in another folder. */
  readonly elsewhere?: boolean;
  /** How the App gives earlier openings back, and where it learns which Run it started. */
  readonly start?: Pick<StartAgentRun, "readOpening" | "onAccepted">;
}

export interface Lab {
  readonly bodies: string[];
  readonly made: () => number;
  readonly summarize: ContextCompactor;
  /** The next requests are told they are too large for the window. */
  readonly refuse: (count: number) => void;
  readonly round: (key: string, said: string, steps: readonly Step[], options?: RoundOptions) => Promise<ModelEvent[]>;
  readonly compactNow: (options?: RoundOptions & { readonly signal?: AbortSignal }) => ReturnType<Runtime["compactSession"]>;
  readonly runs: () => Promise<number>;
  readonly runtime: () => Runtime;
  readonly session: () => StartAgentRun["session"];
  readonly target: () => { readonly protocol: "openai-compatible"; readonly endpoint: string; readonly model: string; readonly credentialRef: NonNullable<StartAgentRun["start"]["credentialRef"]> };
  readonly restart: () => Promise<void>;
}

export async function lab(use: (lab: Lab) => Promise<void>, options: {
  readonly tools?: readonly DynamicTool[];
  readonly toolNames?: readonly string[];
  readonly files?: Readonly<Record<string, string>>;
  /** The session keeps nothing, so no Run can save where it compacted to. */
  readonly ephemeral?: boolean;
  readonly runtime?: Partial<Parameters<typeof createRuntime>[0]>;
  readonly host?: (host: ReturnType<typeof createNodeHost>) => Parameters<typeof createRuntime>[0]["host"];
  /** What the model says to this request, instead of the next step. */
  readonly reply?: (body: string) => string | undefined;
  /** These requests are told they are too large for the window, whatever `refuse` was asked. */
  readonly tooLarge?: (body: string) => boolean;
} = {}): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "keep-going-"));
  const project = join(dir, "project");
  mkdirSync(project);
  for (const [name, text] of Object.entries(options.files ?? {})) writeFileSync(join(project, name), text);
  const bodies: string[] = [];
  let queue: Step[] = [], ids = 0, made = 0, refusals = 0;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    bodies.push(body);
    if (refusals > 0 || options.tooLarge?.(body)) {
      refusals = Math.max(0, refusals - 1);
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "This model's maximum context length is 9000 tokens", code: "context_length_exceeded" } }));
      return;
    }
    const said = options.reply?.(body), step = said === undefined ? queue.shift() : undefined;
    const delta = !step?.length ? { content: said ?? "Finished." } : { tool_calls: step.map((call, index) => ({ index, id: `id-${++ids}`, type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.args) } })) };
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`);
  });
  // 机器停顿几秒时别由服务端先断掉空闲连接：那样断的是试验台，不是要测的东西。
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("loopback required");
  const open = () => createRuntime({ app: { appId: "keep-going.example", appVersion: "1.0.0" }, preset: "local-agent",
    host: (options.host ?? ((one) => one))(createNodeHost({ storageRoot: join(dir, "store") })), network: { model: true, loopback: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    config: { context: { microCompaction: { keepRecentTurns: 1_000 } } }, ...options.runtime });
  let runtime = await open();
  const secret = async () => (await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } })).ref;
  const authorize = async () => (await runtime.workspace.authorize({ path: project })).ref;
  const summarize: ContextCompactor = () => Promise.resolve(`summary-${++made}`);
  try {
    let session = await runtime.sessions.create(options.ephemeral ? { ephemeral: true } : {}), credentialRef = await secret(), rootRef = await authorize();
    const target = () => ({ protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, model: "test", credentialRef });
    const recipe = async (of: RoundOptions) => {
      const stage = of.material === undefined ? undefined
        : runtime.resources.stage({ mediaKind: "text", byteLength: Buffer.byteLength(of.material), label: "board" });
      stage?.write(new TextEncoder().encode(of.material));
      const resource = stage?.publish().ref;
      return { session, ...(options.tools && { tools: options.tools }), ...(options.files && { rootRef: of.elsewhere ? (await runtime.workspace.authorize({ path: dir })).ref : rootRef }), compactor: of.compactor ?? summarize,
        context: { windowTokens: of.window ?? WINDOW, compactAboveTokens: of.above ?? 9_000,
          ...(of.keepTailRatio !== undefined && { keepTailRatio: of.keepTailRatio }) },
        agent: { toolNames: of.toolNames ?? options.toolNames ?? [], ...(resource && { mount: { textResources: [{ ref: resource, as: "original" as const }] } }), ...of.agent } };
    };
    const start = (of: RoundOptions) => ({ ...target(), promptCache: of.promptCache ?? "off" } as const);
    await use({ bodies, made: () => made, summarize, refuse: (count) => { refusals = count; },
      runtime: () => runtime, session: () => session, target,
      restart: async () => {
        const { ref } = session;
        await runtime.shutdown();
        runtime = await open();
        session = (await runtime.sessions.open(ref))!;
        credentialRef = await secret();
        rootRef = await authorize();
      },
      runs: async () => (await session.terminalRuns()).length,
      compactNow: async ({ signal, ...of } = {}) => runtime.compactSession({ ...await recipe(of), start: start(of), ...(signal && { signal }) }),
      round: async (key, said, steps, of = {}) => {
        queue = [...steps];
        const { agent, ...rest } = await recipe(of);
        const started = await runtime.startAgentRun({ ...rest, ...of.start, ...(!of.fresh && { history: "session" as const }), agent: { ...agent, idempotencyKey: key },
          start: { ...start(of), messages: [{ role: "user", text: said }] } });
        return ended(started.run, (event) => of.onEvent?.(event, started.control));
      } });
  } finally {
    await runtime.shutdown();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
}

function ended(run: Run, onEvent: (event: ModelEvent) => void): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => {
    seen.push(event);
    onEvent(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen);
  }));
}
export const kinds = (seen: readonly ModelEvent[]): string[] => seen.map((event) => event.type);
