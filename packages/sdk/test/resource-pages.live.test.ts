import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { collectRun, createRuntime, type DynamicTool, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { canPageText, renderObservationPage } from "../src/resource/core/observation-pages.js";

const encoder = new TextEncoder();
const source = "行\\\"😀\r\n".repeat(600) + "唯一针\n" + "x".repeat(7000);
const marker = encoder.encode(source.slice(0, source.indexOf("唯一"))).length;
const page = (text: string) => {
  const [header, content] = [text.slice(0, text.indexOf(" ")), text.slice(text.indexOf(" ") + 1)];
  return { next: header === "end" ? undefined : Number(header.slice(5)), content: JSON.parse(content) };
};

it("reassembles exact UTF-8 under every page budget, with no new resource or split scalar", () => {
  const bytes = encoder.encode("\uFEFFa\n中😀\\\r".repeat(48) + "last");
  for (const size of [19, 23, 32, 55, 200]) {
    let offset = 0, found = "";
    for (;;) {
      const output = renderObservationPage(bytes, { resource: "r", offset, limit: 31 }, size);
      expect(encoder.encode(output).length).toBeLessThanOrEqual(size);
      const { next, content } = page(output);
      found += content;
      if (next === undefined) break;
      expect(next).toBeGreaterThan(offset);
      offset = next;
    }
    expect(found).toBe("\uFEFFa\n中😀\\\r".repeat(48) + "last");
  }
  expect(() => renderObservationPage(bytes, { resource: "r", offset: 2 }, 100)).toThrow();
  expect(() => renderObservationPage(bytes, { resource: "r", limit: 1 }, 30)).toThrow();
  expect(() => renderObservationPage(bytes, { resource: "r", offset: -1 }, 30)).toThrow();
  expect(() => renderObservationPage(bytes, { resource: "r", query: "" }, 30)).toThrow();
});

it("fits the first scalar even when following control characters expand six-fold", () => {
  const bytes = encoder.encode("🎵" + "\0".repeat(30));
  expect(page(renderObservationPage(bytes, { resource: "r" }, 14))).toEqual({ next: 4, content: "🎵" });
});

it("reports exactly whether the real page cursor reaches EOF, including digit transitions", () => {
  for (const source of ["", "a", "a\\b", "\0", "😀", "\uFEFF", "x".repeat(105), "\n".repeat(12),
    "z".repeat(98) + "🙂😀", "a".repeat(10) + "\0z", "🎵\r\n\t\\中\u0001".repeat(20)]) {
    const bytes = encoder.encode(source);
    for (let budget = 1; budget <= 24; budget++) {
      let next: number | undefined = 0, text = "", reached = true;
      while (next !== undefined) {
        const at: number = next;
        let output: string;
        try { output = renderObservationPage(bytes, { resource: "r", offset: at }, budget); }
        catch (error) {
          expect(error).toMatchObject({ code: "RESOURCE_LIMIT_EXCEEDED" });
          reached = false;
          break;
        }
        expect(encoder.encode(output).byteLength).toBeLessThanOrEqual(budget);
        const parsed = page(output);
        if (parsed.next !== undefined) expect(parsed.next).toBeGreaterThan(at);
        text += parsed.content;
        next = parsed.next;
      }
      if (reached) expect(text).toBe(source);
      expect(canPageText(bytes, budget), JSON.stringify([source, budget])).toBe(reached);
    }
  }
});

it("paginates overlapping literal hits and includes byte zero and EOF", () => {
  const bytes = encoder.encode("aaaa.中.中.");
  const search = (query: string, offset = 0) =>
    page(renderObservationPage(bytes, { resource: "r", query, limit: 2, offset }, 20));
  expect(search("aa")).toEqual({ content: [0, 1], next: 2 });
  expect(search("aa", 2)).toEqual({ content: [2], next: undefined });
  expect(search(".")).toEqual({ content: [4, 8], next: 12 });
  expect(search(".", 12)).toEqual({ content: [12], next: undefined });
  expect(search(".*")).toEqual({ content: [], next: undefined });
});

it("binds large results to the originating Agent, current tools and roots; bytes cannot confer access", async () => {
  let next: { name: string; args: object } | undefined;
  let requests = 0;
  let revokeBeforeDispatch: (() => Promise<void>) | undefined;
  let last: ModelEvent | undefined;
  const server = createServer((request, response) => {
    requests++;
    request.resume();
    const call = next;
    next = undefined;
    const output = call
      ? { type: "function_call", id: "fc", call_id: "call", name: call.name, arguments: JSON.stringify(call.args) }
      : { type: "message", role: "assistant", content: [{ type: "output_text", text: "done" }] };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end("data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", model: "example",
      output: [output], usage: { input_tokens: 10, output_tokens: 8 } } }) + "\r\n\r\n");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const root = await mkdtemp(join(tmpdir(), "tools-pages-"));
  const other = await mkdtemp(join(tmpdir(), "tools-other-"));
  const store = await mkdtemp(join(tmpdir(), "tools-durable-"));
  onTestFinished(async () => {
    server.closeAllConnections();
    server.close();
    await Promise.all([root, other, store].map(path => rm(path, { recursive: true, force: true })));
  });
  const host = createNodeHost({ storageRoot: store });
  const prepare = host.prepareModelNetwork.bind(host);
  host.prepareModelNetwork = async request => {
    const handle = await prepare(request);
    if (revokeBeforeDispatch && new TextDecoder().decode(request.body).includes("TAIL-CANARY")) {
      const action = revokeBeforeDispatch;
      revokeBeforeDispatch = undefined;
      await action();
    }
    return handle;
  };
  const runtime = await createRuntime({ app: { appId: "prologue.pages", appVersion: "1.0.0" },
    host, preset: "local-agent", network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    config: { tool: { observation: { maxBytes: 80, maxLines: 3 } } },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  try {
    await writeFile(join(root, "readme.txt"), source);
    const session = await runtime.sessions.create();
    const primary = (await runtime.workspace.authorize({ path: root })).ref;
    const second = (await runtime.workspace.authorize({ path: other })).ref;
    let request = 0;
    async function issue(name: string, args: object, who = session, at = primary, tools = ["read", "grep-resource", "read-resource"], dynamic?: DynamicTool, skillNames?: string[]) {
      next = { name, args };
      const { run } = await runtime.startAgentRun({ session: who, rootRef: at, ...(dynamic && { tools: [dynamic] }),
        start: { protocol: "openai-responses", model: "example", endpoint: "http://127.0.0.1:" +
          String((server.address() as { port: number }).port) + "/v1/responses", messages: [{ role: "user", text: name }] },
        agent: { idempotencyKey: "page-" + ++request, mode: tools.some(name => ["run-script", "invoke-skill"].includes(name)) ? "build" : "plan", toolNames: tools, ...(skillNames && { skillNames }) } });
      const events: ModelEvent[] = [];
      run.subscribe(e => events.push(e));
      await collectRun(run, { maxEvents: 100, maxTextChars: 1000, signal: AbortSignal.timeout(7000) });
      last = events.at(-1);
      const result = events.find(e => e.type === "tool-result");
      expect(result, events.map(e => e.type).join(" ")).toBeDefined();
      return result!;
    }
    const origin = await issue("read", { path: "readme.txt" });
    expect(origin).toMatchObject({ outcome: "returned", truncated: true });
    const ref = origin.resourceRef!;
    expect(runtime.workspace.observedOn(primary).seen("readme.txt")).toBeDefined();
    const resource = ref.id;
    const startBytes = runtime.resources.publishedBytes;
    await writeFile(join(root, "readme.txt"), "replaced");
    const hits = await issue("grep-resource", { resource, query: "唯一针" });
    expect(hits).toMatchObject({ outcome: "returned", text: "end [" + marker + "]" });
    const found = await issue("read-resource", { resource, offset: marker, limit: 9 });
    expect(page(found.text)).toEqual({ content: "唯一针", next: marker + 9 });
    expect(found.resourceRef).toBeUndefined();
    expect(runtime.resources.publishedBytes).toBe(startBytes);
    const denied = { outcome: "failed", errorCode: "RESOURCE_NOT_PUBLISHED" };
    expect(await issue("read-resource", { resource }, await runtime.sessions.create())).toMatchObject(denied);
    expect(await issue("read-resource", { resource }, session, second)).toMatchObject(denied);
    expect(await issue("read-resource", { resource }, session, primary, ["read-resource"])).toMatchObject(denied);
    const tool = (value: string): DynamicTool => ({
      registration: { name: "project-lookup", description: "Lookup", parameters: { type: "object" },
        effectKind: "read", timeoutMs: 5_000 },
      run: async () => ({ text: value }),
    });
    const names = ["project-lookup", "read-resource"];
    const prior = await issue("project-lookup", {}, session, primary, names, tool("old".repeat(120)));
    expect(prior).toMatchObject({ outcome: "returned", truncated: true });
    expect.soft(await issue("read-resource", { resource: prior.resourceRef!.id }, session, primary, names, tool("new"))).toMatchObject(denied);

    const stable = await runtime.sessions.create({ tools: [tool("stable".repeat(70))] });
    const held = await issue("project-lookup", {}, stable, primary, names);
    expect(held).toMatchObject({ outcome: "returned", truncated: true });
    expect(page((await issue("read-resource", { resource: held.resourceRef!.id }, stable, primary, names)).text).content).toContain("stable");
    expect(await issue("read-resource", { resource: held.resourceRef!.id }, stable, primary, names, tool("shadow"))).toMatchObject(denied);

    const composite = ["read", "read-resource", "run-script"];
    const steps = ["first", "middle", "last"].map(id => ({ id, call: "read", args: { path: { literal: "readme.txt" } } }));
    const script = await issue("run-script", { steps }, session, primary, composite);
    expect(script).toMatchObject({ outcome: "returned", truncated: true });
    const scriptPage = { resource: script.resourceRef!.id };
    const permitted = await issue("read-resource", scriptPage, session, primary, composite);
    expect(permitted.outcome).toBe("returned");
    expect(page(permitted.text).content).toContain("replaced");
    expect(await issue("read-resource", scriptPage, session, primary, ["read-resource", "run-script"])).toMatchObject(denied);
    const recipeTools = ["read", "read-resource", "invoke-skill"];
    const bundle = runtime.skills.register({ id: "bundle", label: "Read the project notes", tools: ["read"], recipe: {
      steps: [{ id: "load", tool: "read", args: { path: "readme.txt" } }],
    } });
    const recipe = await issue("invoke-skill", { skill: "bundle", mode: "inline" }, session, primary, recipeTools);
    expect(recipe).toMatchObject({ outcome: "returned", truncated: true });
    const recipePage = { resource: recipe.resourceRef!.id };
    const allowedRecipe = await issue("read-resource", { ...recipePage, offset: 50 }, session, primary, recipeTools);
    expect(page(allowedRecipe.text).content).toContain("replaced");
    expect(await issue("read-resource", recipePage, session, primary, ["read-resource", "invoke-skill"])).toMatchObject(denied);
    expect(await issue("read-resource", recipePage, session, primary, recipeTools, undefined, [])).toMatchObject(denied);
    runtime.skills.unregister(bundle.ref);
    expect(await issue("read-resource", recipePage, session, primary, recipeTools)).toMatchObject(denied);
    runtime.skills.register(bundle.manifest);
    expect(await issue("read-resource", recipePage, session, primary, recipeTools)).toMatchObject(denied);
    const literal = runtime.skills.register({ id: "guide", label: "Help", tools: [], body: "instructions".repeat(160) });
    const reading = ["read-resource", "read-skill"];
    const guide = await issue("read-skill", { skill: "guide" }, session, primary, reading);
    expect(guide).toMatchObject({ outcome: "returned", truncated: true });
    const heldGuide = { resource: guide.resourceRef!.id };
    expect((await issue("read-resource", heldGuide, session, primary, reading)).outcome).toBe("returned");
    runtime.skills.update({ ...literal.manifest, body: "other" });
    expect(await issue("read-resource", heldGuide, session, primary, reading)).toMatchObject(denied);
    runtime.skills.register({ id: "paged", label: "Pages", tools: [], body: "r".repeat(2000) + "TAIL-CANARY" });
    const pageSource = (await issue("read-skill", { skill: "paged" }, session, primary, reading)).resourceRef!;
    const before = requests;
    revokeBeforeDispatch = async () => { await runtime.resources.revoke(pageSource); };
    const derived = await issue("read-resource", { resource: pageSource.id, offset: 2000 }, session, primary, reading);
    expect(derived.text).toContain("TAIL-CANARY");
    expect(derived.observationIds).toEqual([pageSource.id]);
    expect(revokeBeforeDispatch).toBeUndefined();
    expect(last).toMatchObject({ type: "failed", error: { code: "RESOURCE_NOT_PUBLISHED" } });
    expect(requests).toBe(before + 1);
    expect(await issue("read-resource", { resource: pageSource.id }, session, primary, reading)).toMatchObject(denied);
    const fake = runtime.resources.stage({ label: "read observation", mediaKind: "text" });
    fake.write(encoder.encode("outside"));
    expect(await issue("read-resource", { resource: fake.publish().ref.id })).toMatchObject(denied);
    runtime.resources.expireAt(ref, (await runtime.readClock()).wallTimeMs - 1);
    expect(await issue("read-resource", { resource })).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_EXPIRED" });
    await runtime.resources.revoke(ref);
    expect(await issue("grep-resource", { resource, query: "x" })).toMatchObject(denied);
  } finally { await runtime.shutdown(); }
}, 40000);

it.each([
  { appBytes: undefined, denyPages: false }, { appBytes: undefined, denyPages: true },
  { appBytes: 3, denyPages: false }, { appBytes: Infinity, denyPages: false },
  { appBytes: undefined, denyPages: false, tiny: true },
])("waits for delivery and applies each Session's read preview, App = $appBytes, denyPages = $denyPages", async ({ appBytes, denyPages, tiny = false }) => {
  const dir = await mkdtemp(join(tmpdir(), "tool-reading-"));
  const root = join(dir, "project");
  await mkdir(root);
  let next: { name: string; args: object } | undefined;
  const bodies: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    bodies.push(Buffer.concat(chunks).toString("utf8"));
    const tool = next;
    next = undefined;
    const output = tool ? { type: "function_call", id: "fc", call_id: "call", name: tool.name, arguments: JSON.stringify(tool.args) }
      : { type: "message", role: "assistant", content: [{ type: "output_text", text: "done" }] };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ type: "response.completed", response: { status: "completed", model: "example",
      output: [output], usage: { input_tokens: 10, output_tokens: 8 } } }) + "\r\n\r\n");
  });
  onTestFinished(async () => { server.closeAllConnections(); server.close(); await rm(dir, { recursive: true, force: true }); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const host = createNodeHost({ storageRoot: join(dir, "store") });
  const original = host.readFile.bind(host);
  let release!: () => void, reached!: () => void;
  const started = new Promise<void>(resolve => { reached = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  host.readFile = async input => {
    const result = await original(input);
    if (input.path === "late.txt") { reached(); await held; }
    return result;
  };
  const appRead = appBytes === undefined ? {} : { wholeReadBytes: appBytes };
  const runtime = await createRuntime({ app: { appId: "prologue.read", appVersion: "1.0.0" },
    host, preset: "local-agent", network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    config: { workspace: { read: appRead }, tool: { observation: { maxBytes: tiny ? 8 : 300, maxLines: 20 } },
      resource: { publish: { maxBytes: 128 * 1024 } } },
    rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } },
      ...(denyPages ? [{ source: "user", effect: "deny", match: { what: "tool", name: "read-resource" } } as const] : [])] });
  try {
    const session = await runtime.sessions.create();
    const pack = await runtime.sessions.create({ pack: { id: "acme.preview", config: { workspace: { read: { wholeReadBytes: 4 } } } } });
    const project = (await runtime.workspace.authorize({ path: root })).ref;
    expect.soft("note" in runtime.workspace.observedOn(project)).toBe(false);
    const seen = runtime.workspace.observedOn(project);
    let sequence = 0;
    async function call(who: typeof session, path: string, text?: string) {
      next = text === undefined ? { name: "read", args: { path } } : { name: "write", args: { path, text } };
      const { run } = await runtime.startAgentRun({ session: who, rootRef: project,
        start: { protocol: "openai-responses", model: "example", endpoint: "http://127.0.0.1:" +
          String((server.address() as { port: number }).port) + "/v1/responses", messages: [{ role: "user", text: next.name }] },
        agent: { idempotencyKey: "read-" + ++sequence, mode: "build", toolNames: denyPages || tiny ? ["read", "write", "read-resource"] : ["read", "write"] } });
      const events: ModelEvent[] = [];
      run.subscribe(event => events.push(event));
      const done = collectRun(run, { maxEvents: 100, maxTextChars: 2000, signal: AbortSignal.timeout(8000) });
      if (path === "late.txt") {
        await started;
        const closing = run.cancel();
        release();
        await closing;
      }
      await done;
      return events.find(e => e.type === "tool-result");
    }
    await writeFile(join(root, "part.txt"), "abcdef");
    const body = (preview?: number) => preview && preview < 6 ? "abcdef".slice(0, preview) + "\n[truncated," : "abcdef";
    const clipped = await call(pack, "part.txt");
    if (tiny) expect(clipped?.truncated).toBe(true);
    else expect.soft(clipped?.text.startsWith(body(appBytes ?? 4))).toBe(true);
    if (appBytes !== Infinity) expect.soft(seen.seen("part.txt")).toBeUndefined();
    expect.soft((await call(session, "part.txt"))?.text.startsWith(body(appBytes))).toBe(true);
    if (appBytes !== undefined) return;
    expect(seen.seen("part.txt")).toBeDefined();
    await mkdir(join(root, "nested"));
    await writeFile(join(root, "nested", "a.txt"), "old");
    expect((await call(session, "nested/./a.txt"))?.text).toBe("old");
    expect.soft(await call(session, "nested/./a.txt", "new")).toMatchObject({ outcome: "returned" });
    expect.soft(await readFile(join(root, "nested", "a.txt"), "utf8")).toBe("new");
    const unavailable = "HEAD" + "z".repeat(1024) + "TAIL";
    await writeFile(join(root, "no-tool.txt"), unavailable);
    const preview = await call(session, "no-tool.txt");
    expect.soft(preview).toMatchObject({ outcome: "returned", truncated: true });
    if (tiny) {
      expect(preview?.text).toContain("HEAD");
      expect(preview?.text).toContain("TAIL");
      expect(bodies.at(-1)).toContain("HEAD");
      expect(bodies.at(-1)).toContain("TAIL");
      expect(bodies.at(-1)).not.toContain("z".repeat(128));
      next = { name: "read-resource", args: { resource: preview!.resourceRef!.id } };
      const { run } = await runtime.startAgentRun({ session, rootRef: project,
        start: { protocol: "openai-responses", model: "example", endpoint: "http://127.0.0.1:" +
          String((server.address() as { port: number }).port) + "/v1/responses", messages: [{ role: "user", text: "load" }] },
        agent: { idempotencyKey: "retry-page", mode: "build", toolNames: ["read", "read-resource"] } });
      const events: ModelEvent[] = [];
      run.subscribe(event => events.push(event));
      await collectRun(run, { maxEvents: 100, maxTextChars: 2000, signal: AbortSignal.timeout(8000) });
      expect(events.find(e => e.type === "tool-result")).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_LIMIT_EXCEEDED" });
    }
    expect.soft(seen.seen("no-tool.txt")).toBeUndefined();
    expect.soft(await call(session, "no-tool.txt", "overwritten")).toMatchObject({ outcome: "failed", errorCode: "WORKSPACE_NOT_OBSERVED" });
    expect.soft((await readFile(join(root, "no-tool.txt"), "utf8")) === unavailable).toBe(true);
    const disk = "start" + "Y".repeat(180 * 1024) + "end";
    await writeFile(join(root, "unpublished.txt"), disk);
    expect.soft(await call(session, "unpublished.txt")).toMatchObject({ outcome: "failed", errorCode: "RESOURCE_LIMIT_EXCEEDED" });
    expect.soft(seen.seen("unpublished.txt")).toBeUndefined();
    expect.soft(await call(session, "unpublished.txt", "overwritten")).toMatchObject({ outcome: "failed", errorCode: "WORKSPACE_NOT_OBSERVED" });
    expect.soft((await readFile(join(root, "unpublished.txt"), "utf8")) === disk).toBe(true);
    await writeFile(join(root, "late.txt"), "v1");
    await call(session, "late.txt");
    expect(seen.seen("late.txt")).toBeUndefined();
  } finally { release(); await runtime.shutdown(); }
}, 30000);
