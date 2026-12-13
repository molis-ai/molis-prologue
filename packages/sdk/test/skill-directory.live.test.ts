import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assembleAgentContext, createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

it.each(["all", "forty", "some", "none", "untrusted", "trusted", "withdraw", "refresh", "compacted", "separate", "custom-withdraw", "handoff", "return", "disable", "disable-dispatch"] as const)(
  "uses the same skill directory for model preloading and discovery (%s)", async mode => {
    const dir = mkdtempSync(join(tmpdir(), "skill-directory-"));
    const project = join(dir, "project");
    mkdirSync(project);
    const handoff = mode === "handoff" || mode === "return";
    const disable = mode === "disable" || mode === "disable-dispatch";
    const beforeSend = mode === "withdraw" || mode === "custom-withdraw";
    const compacted = mode === "compacted" || mode === "separate";
    const afterFirst = mode === "refresh" || compacted;
    let withdrawAfterFirst: (() => void) | undefined;
    const requests: string[] = [];
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      requests.push(raw);
      if (requests.length === 1) withdrawAfterFirst?.();
      const args = mode === "forty" ? { limit: 40 } : mode === "some" ? { limit: 2 } : {};
      const next = (handoff || disable || mode === "separate") && requests.length === 1 ? { name: "list", arguments: '{"path":"."}' }
        : handoff && (requests.length === 2 || requests.length === 4) ? { name: "hand-off", arguments: '{"character":"narrow","why":"change role"}' }
        : mode === "return" && (requests.length === 3 || requests.length === 5) ? { name: "hand-off", arguments: '{"character":"wider","why":"resume"}' }
        : mode === "disable" && requests.length === 2 ? { name: "find-skills", arguments: "{}" }
        : requests.length === 1 ? { name: "find-skills", arguments: JSON.stringify(args) }
        : requests.length === 2 && (mode === "all" || mode === "forty") ? { name: "read-skill", arguments: '{"skill":"skill-39"}' }
        : undefined;
      const delta = next ? { tool_calls: [{ index: 0, id: "call" + requests.length, function: next }] } : { content: "done" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\ndata: [DONE]\n\n");
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No listener");
    let runtime: Runtime | undefined;
    try {
      let withdraw: (() => void) | undefined;
      const host = createNodeHost({ storageRoot: join(dir, "db"), beforeModelDispatch: async () => { withdraw?.(); } });
      runtime = await createRuntime({
        app: { appId: "directory.reader", appVersion: "1.0.0" }, host, preset: "local-agent",
        config: { skill: { autoSelect: mode === "untrusted" || mode === "trusted" || beforeSend || afterFirst || handoff || disable } },
        ...(mode === "custom-withdraw" && { slots: { "context-pack": { version: "1",
          impl: (args: Parameters<typeof assembleAgentContext>[0]) => assembleAgentContext({
            ...args, mounted: (args.mounted ?? []).map(item => ({ ...item, origin: "renamed" })),
          }),
        } } }),
        network: { model: true, loopback: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      const rootRef = (await runtime.workspace.authorize({ path: project, trusted: mode === "trusted" || beforeSend || afterFirst || handoff || disable })).ref;
      const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      const ids = Array.from({ length: 40 }, (_, i) => "skill-" + String(i).padStart(2, "0"));
      for (const id of ids) runtime.skills.register({ id, label: "app-" + id, tools: [], body: "body-of-" + id });
      const requiresCapabilities = [disable ? "custom-reader" : "read-skill"];
      if (disable) {
        runtime.tools.register({ name: "custom-reader", description: "Custom reader", effectKind: "read",
          parameters: { type: "object", properties: {} }, timeoutMs: 5000 });
        runtime.skills.register({ id: "a-gated", label: "gated-app", tools: [], body: "hidden", requiresCapabilities });
        const disableTool = () => runtime!.tools.setDisabled("custom-reader", true);
        if (mode === "disable-dispatch") withdraw = disableTool;
        else withdrawAfterFirst = disableTool;
      }
      runtime.skills.register({ id: "z-source", label: "repo-marker", tools: [], fromRoot: rootRef, body: "source-body", requiresCapabilities });
      if (handoff) {
        runtime.characters.create({ id: "narrow", name: "Narrow", role: "only list", tools: ["find-skills", "hand-off"] });
        runtime.characters.create({ id: "wider", name: "Wider", role: "read", tools: ["read-skill", "find-skills", "hand-off"] });
        runtime.skills.register({ id: "a-gated", label: "gated-app", tools: [], body: "hidden", requiresCapabilities });
      }

      // The most recent data item is retained. Give the compactor a separate, older declaration.
      const other = join(dir, "second");
      if (mode === "separate") mkdirSync(other);
      const olderRoot = mode === "separate" ? (await runtime.workspace.authorize({ path: other, trusted: true })).ref : rootRef;
      if (compacted) runtime.skills.register({
        id: "y-source", label: "repo-marker " + "details ".repeat(200), tools: [], fromRoot: olderRoot,
      });
      if (beforeSend) withdraw = () => runtime!.workspace.setTrusted(rootRef, false);
      if (afterFirst) withdrawAfterFirst = () => runtime!.workspace.setTrusted(rootRef, false);
      const { run, pack } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef,
        start: { protocol: "openai-compatible", model: "local", endpoint: `http://127.0.0.1:${addr.port}/demo`,
          credentialRef, messages: [{ role: "user", text: "directory" }] },
        ...(compacted && {
          context: { compactAboveTokens: 1, windowTokens: 100_000, continueWhenCompactionFails: false },
          compactor: async ({ older, retained }) => [...older, ...(retained ?? [])].some(row =>
            row.text.includes("repo-marker") || row.text.includes("derived-from-repo")) ? "derived-from-repo" : "public-summary",
        }),
        agent: { mode: "build", idempotencyKey: mode, toolNames: ["find-skills", "read-skill", ...(handoff ? ["hand-off", "list"] : disable ? ["custom-reader", "list"] : mode === "separate" ? ["list"] : [])],
          ...(mode === "none" && { skillNames: [] }) },
      });
      const terminal = await new Promise<ModelEvent>(resolve => run.subscribe(e => {
        if (e.type === "completed" || e.type === "failed" || e.type === "cancelled") resolve(e);
      }));
      if (beforeSend || mode === "disable-dispatch") {
        expect(requests.length).toBe(0);
        expect(terminal.type).toBe("failed");
        return;
      }
      expect(terminal.type).toBe("completed");
      if (mode === "all" || mode === "forty") {
        expect(requests[1]).toContain("app-skill-39");
        expect(requests[2]).toContain("body-of-skill-39");
      }
      if (handoff) {
        expect(requests[1]).toContain("gated-app");
        expect(requests[1]).toContain("repo-marker");
        expect(requests.length).toBe(mode === "return" ? 6 : 3);
        for (const again of mode === "return" ? [requests[3]!, requests[5]!] : []) {
          expect(again).not.toContain("[The full observation is no longer available.]");
          expect(again.split("repo-marker")).toHaveLength(2);
          expect(again.split("gated-app")).toHaveLength(2);
          const body = JSON.parse(again) as { messages: { content: string }[] };
          expect(body.messages.filter(message => message.content === "directory")).toHaveLength(1);
        }
        expect(requests[2]).toContain("app-skill-00");
        expect(requests[2]).not.toContain("gated-app");
        expect(requests[2]).not.toContain("repo-marker");
        expect(requests[2]).not.toContain("a-gated");
        expect(requests[2]).not.toContain("z-source");
      }
      if (mode === "disable") {
        expect(requests.length).toBe(3);
        expect(requests[0]).toContain("repo-marker");
        expect(requests[0]).toContain("gated-app");
        for (const request of requests.slice(1)) {
          expect(request).toContain("app-skill-00");
          expect(request).not.toContain("repo-marker");
          expect(request).not.toContain("gated-app");
          expect(request).not.toContain("a-gated");
        }
      }
      if (mode === "some") {
        expect(requests[1]).toContain("app-skill-01");
        expect(requests[1]).not.toContain("skill-02");
      }
      if (mode === "none") expect(requests.join("")).not.toContain("skill-00");
      if (mode === "untrusted") {
        expect(requests[0]).toContain("app-skill-00");
        expect(JSON.stringify(pack)).not.toContain("repo-marker");
        expect(requests.join("")).not.toContain("z-source");
      }
      if (afterFirst) {
        expect(requests[0]).toContain(compacted ? "derived-from-repo" : "repo-marker");
        expect(requests.length).toBe(2);
        expect(requests[1]).not.toContain("repo-marker");
        if (mode === "separate") expect(requests[1]).toContain("derived-from-repo");
        else expect(requests[1]).not.toContain("derived-from-repo");
        expect(requests[1]).not.toContain("y-source");
        expect(requests[1]).not.toContain("z-source");
        expect(requests[1]).toContain("app-skill-00");
      }
      if (mode === "trusted") {
        const { messages } = JSON.parse(requests[0]!) as { messages: { role: string; content: string }[] };
        expect(messages.filter(m => m.content.includes("repo-marker")).map(m => m.role)).toEqual(["user"]);
        expect(requests[0]).not.toContain("source-body");
      }
    } finally {
      await runtime?.shutdown();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
