import { createServer } from "node:http";

/**
 * 严格的本机 Streamable HTTP MCP 服务。
 *
 * 缺 Accept 回 406；JSON 不依赖换行；可按事件边界吐 SSE；
 * initialize 之后收 notifications/initialized。
 */
export function startMcpHttpServer(options = {}) {
  const sessionEnabled = options.session === true;
  const deleteStatus = options.deleteStatus ?? 200;
  const jsonNewline = options.jsonNewline === true;
  const holdOpenMs = Number(options.holdOpenMs ?? 0);
  const seen = {
    methods: [],
    accept: [],
    versions: [],
    sessions: [],
    login: [],
    auth: [],
    httpMethods: [],
    cancelledIds: [],
    deleted: false,
    deleteSession: undefined,
    deleteVersion: undefined,
    deleteRejected: false,
    issuedSessions: [],
    elicitReplies: [],
    initializeParams: [],
  };
  /** 正在等人答的那一笔 SSE 流：征求的 id → 收到答复后把最终结果写回去。 */
  const awaitingElicit = new Map();
  let expireNext = options.expireAfter === true;
  let expiredOnce = false;
  let initialized = false;
  let currentSession = undefined;
  let sessionSeq = 0;

  const writeJson = (response, value, headers = {}) => {
    const body = JSON.stringify(value) + (jsonNewline ? "\n" : "");
    response.writeHead(200, {
      "content-type": "application/json",
      ...headers,
    });
    response.end(body);
  };

  const server = createServer((request, response) => {
    seen.httpMethods.push(request.method ?? "");
    seen.accept.push(request.headers.accept);
    seen.versions.push(request.headers["mcp-protocol-version"]);
    seen.sessions.push(request.headers["mcp-session-id"]);
    seen.login.push(request.headers["x-workspace-login"] === "fixture-value");
    seen.auth.push(request.headers.authorization);

    const accept = request.headers.accept ?? "";
    if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
      response.writeHead(406, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "accept" }));
      return;
    }

    if (request.method === "DELETE") {
      const sessionHeader = request.headers["mcp-session-id"];
      const versionHeader = request.headers["mcp-protocol-version"];
      seen.deleteSession = sessionHeader;
      seen.deleteVersion = versionHeader;
      if (!initialized || (sessionEnabled && (typeof sessionHeader !== "string" || sessionHeader !== currentSession))) {
        seen.deleteRejected = true;
        response.writeHead(400);
        response.end();
        return;
      }
      if (sessionEnabled && versionHeader !== "2025-11-25") {
        seen.deleteRejected = true;
        response.writeHead(400);
        response.end();
        return;
      }
      seen.deleted = true;
      currentSession = undefined;
      if (options.endDelay) {
        response.writeHead(deleteStatus, { "content-type": "application/json" });
        response.flushHeaders();
        setTimeout(() => response.end("{}"), options.endDelay);
        return;
      }
      response.writeHead(deleteStatus);
      response.end();
      return;
    }

    const chunks = [];
    request.on("data", (chunk) => {
      chunks.push(chunk);
    });
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let held = {};
      try {
        held = JSON.parse(raw);
      } catch {
        held = {};
      }
      if (typeof held.method === "string") {
        seen.methods.push(held.method);
      }
      // 对方（我们）回给征求的答复：没有 method，带着征求那一笔的 id。
      if (held.method === undefined && awaitingElicit.has(held.id)) {
        seen.elicitReplies.push(held);
        const finish = awaitingElicit.get(held.id);
        awaitingElicit.delete(held.id);
        response.writeHead(202);
        response.end();
        finish(held.result);
        return;
      }
      if (held.method === "notifications/cancelled") {
        const id = held.params?.requestId;
        if (typeof id === "number") {
          seen.cancelledIds.push(id);
        }
        if (options.endDelay) {
          response.writeHead(200, { "content-type": "application/json" });
          response.flushHeaders();
          setTimeout(() => response.end("{}"), options.endDelay);
          return;
        }
        response.writeHead(202);
        response.end();
        return;
      }
      if (held.method === "notifications/initialized") {
        if (sessionEnabled && request.headers["mcp-session-id"] !== currentSession) {
          response.writeHead(400);
          response.end();
          return;
        }
        initialized = true;
        response.writeHead(202);
        response.end();
        return;
      }
      if (typeof held.method === "string" && held.method.startsWith("notifications/")) {
        response.writeHead(202);
        response.end();
        return;
      }

      if (held.method === "initialize") {
        seen.initializeParams.push(held.params);
        initialized = false;
        if (sessionEnabled) {
          sessionSeq += 1;
          currentSession = `sess-http-${sessionSeq}`;
          seen.issuedSessions.push(currentSession);
        } else {
          currentSession = undefined;
        }
        const sessionHeaders = currentSession === undefined ? {} : { "mcp-session-id": currentSession };
        writeJson(
          response,
          {
            jsonrpc: "2.0",
            id: held.id,
            result: {
              protocolVersion: options.protocolVersion ?? "2025-11-25",
              serverInfo: { name: options.serverName ?? "http-fixture", version: "1" },
              capabilities: options.resourcesOnly ? { resources: {} } : { tools: {} },
            },
          },
          sessionHeaders,
        );
        return;
      }

      if (
        sessionEnabled &&
        held.method !== "initialize" &&
        request.headers["mcp-session-id"] !== currentSession
      ) {
        response.writeHead(404);
        response.end();
        return;
      }

      if (options.resourcesOnly && held.method === "resources/read") {
        writeJson(response, { jsonrpc: "2.0", id: held.id, result: {
          contents: [{ uri: "fixture://policy", text: "资料专用服务", mimeType: "text/plain" }],
        } });
        return;
      }
      if (options.resourcesOnly && held.method === "tools/list") {
        writeJson(response, { jsonrpc: "2.0", id: held.id, error: { code: -32601, message: "Tools are not supported" } });
        return;
      }
      if (held.method === "tools/list") {
        writeJson(response, {
          jsonrpc: "2.0",
          id: held.id,
          result: {
            tools: [
              {
                name: "lookup",
                description: "Look something up",
                inputSchema: {
                  type: "object",
                  properties: { q: { type: "string" } },
                  required: ["q"],
                },
              },
              {
                name: "boom",
                description: "Boom",
                inputSchema: { type: "object", properties: {} },
              },
              {
                name: "silent",
                description: "Silent",
                inputSchema: { type: "object", properties: {} },
              },
              {
                name: "drop",
                description: "Drop",
                inputSchema: { type: "object", properties: {} },
              },
              {
                name: "slow",
                description: "Slow",
                inputSchema: {
                  type: "object",
                  properties: { text: { type: "string" } },
                },
              },
              {
                name: "utf8",
                description: "UTF-8",
                inputSchema: { type: "object", properties: {} },
              },
            ],
          },
        });
        return;
      }

      const name = held.params?.name;
      if (expireNext && !expiredOnce && held.method === "tools/call") {
        expiredOnce = true;
        response.writeHead(404);
        response.end();
        return;
      }

      if (name === "boom") {
        writeJson(response, {
          jsonrpc: "2.0",
          id: held.id,
          error: { code: -32001, message: "it exploded" },
        });
        return;
      }
      if (name === "silent") {
        writeJson(response, { jsonrpc: "2.0", id: 9999, result: {} });
        return;
      }
      if (name === "drop") {
        request.socket.destroy();
        return;
      }
      if (held.method === "resources/read" && options.slowMs !== undefined) {
        setTimeout(() => {
          if (!response.writableEnded) {
            writeJson(response, { jsonrpc: "2.0", id: held.id, result: { contents: [{ uri: "x", text: "too-late" }] } });
          }
        }, Number(options.slowMs));
        return;
      }
      if (name === "ask") {
        // 在这一笔的 SSE 流里反过来问人（字符串 id），等答复回来再给最终结果。
        const askId = `el-${held.id}`;
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(`data: ${JSON.stringify({
          jsonrpc: "2.0",
          id: askId,
          method: "elicitation/create",
          params: {
            message: "Which environment?",
            requestedSchema: { properties: { env: { type: "string", enum: ["staging", "production"] } }, required: ["env"] },
          },
        })}\n\n`);
        awaitingElicit.set(askId, (result) => {
          const text = `answered:${JSON.stringify(result)}`;
          response.end(`data: ${JSON.stringify({ jsonrpc: "2.0", id: held.id, result: { content: [{ type: "text", text }] } })}\n\n`);
        });
        return;
      }
      if (name === "pulses") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(": opened\n\n");
        let left = 6;
        const beat = setInterval(() => {
          if (--left > 0) response.write(": alive\n\n");
          else {
            clearInterval(beat);
            setTimeout(() => response.end("data: " + JSON.stringify({
              jsonrpc: "2.0", id: held.id, result: { content: [{ type: "text", text: "stream finished" }] },
            }) + "\n\n"), options.pauseMs ?? 0);
          }
        }, options.pulseMs);
        response.on("close", () => clearInterval(beat));
        return;
      }
      if (name === "slow") {
        const delay = Number(options.slowMs ?? 800);
        setTimeout(() => {
          if (response.writableEnded) {
            return;
          }
          writeJson(response, {
            jsonrpc: "2.0",
            id: held.id,
            result: { content: [{ type: "text", text: "too-late" }] },
          });
        }, delay);
        return;
      }
      if (name === "utf8") {
        const text = JSON.stringify({
          jsonrpc: "2.0",
          id: held.id,
          result: { content: [{ type: "text", text: "你好世界" }] },
        });
        const payload = Buffer.from(`event: message\ndata: ${text}\n\n`, "utf8");
        response.writeHead(200, { "content-type": "text/event-stream" });
        const chinese = payload.indexOf(Buffer.from("你", "utf8"));
        const split = chinese >= 0 ? chinese + 2 : Math.min(12, payload.length - 1);
        response.write(payload.subarray(0, split));
        setTimeout(() => {
          if (!response.writableEnded) {
            response.end(payload.subarray(split));
          }
        }, 20);
        return;
      }

      if (options.notifyFirst === true && held.method === "tools/call") {
        const reply = JSON.stringify({
          jsonrpc: "2.0",
          id: held.id,
          result: { content: [{ type: "text", text: "found it" }] },
        });
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(": keep-alive\n\n");
        response.write("data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/ready\"}\n\n");
        response.write(
          `data: ${JSON.stringify({ jsonrpc: "2.0", id: held.id, method: "sampling/createMessage" })}\n\n`,
        );
        response.end(`data: ${reply}\n\n`);
        return;
      }

      const found = {
        jsonrpc: "2.0",
        id: held.id,
        result: { content: [{ type: "text", text: "found it" }] },
      };
      if (holdOpenMs > 0) {
        const payload = `data: ${JSON.stringify(found)}\n\n`;
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(payload);
        setTimeout(() => {
          if (!response.writableEnded) {
            response.end();
          }
        }, holdOpenMs);
        return;
      }
      writeJson(response, found);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      resolve({ server, port, seen });
    });
  });
}
