import { afterEach, describe, expect, it, vi } from "vitest";
import { openMcpStdio, type McpProcessPort, type McpStdioDiagnostic, type PrologueError } from "../src/index.js";
import { callOverStdio } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";
import {
  clampListPages,
  DEFAULT_MCP_LIST_MAX_PAGES,
  listPromptsOn,
  listDeclared,
  listResourcesOn,
  MCP_HTTP_PROTOCOL_VERSIONS,
  readInitializeResult,
  readServerRequest,
} from "../src/mcp/core/index.js";

/**
 * 一个按行说 JSON-RPC 的假 stdio 服务端：协议这一层的真实代码照跑，只把子进程换掉。
 *
 * `answer` 回 `undefined` 就是「这一笔永远不答」——用来造派出去却没拿到结果的那一种。
 */
function fakeServer(input: {
  readonly tools?: readonly object[];
  readonly answer?: (
    request: { readonly id: unknown; readonly method: string; readonly params: Record<string, unknown> },
    push: (line: object) => void,
  ) => object | undefined;
  /** 收到我们回给对方那一笔请求（没有 method、带 result）的时候。 */
  readonly onReply?: (id: unknown, result: unknown, push: (line: object) => void) => void;
}): McpProcessPort & { readonly sent: Record<string, unknown>[]; readonly opened: { readonly envAllowlist: readonly string[]; readonly envWithoutUserinfo?: readonly string[] }[] } {
  let out = "";
  const sent: Record<string, unknown>[] = [];
  const opened: { readonly envAllowlist: readonly string[]; readonly envWithoutUserinfo?: readonly string[] }[] = [];
  const push = (line: object): void => {
    out += `${JSON.stringify(line)}\n`;
  };
  return {
    sent,
    opened,
    async openInteractive(request) {
      opened.push({
        envAllowlist: [...request.envAllowlist],
        ...(request.envWithoutUserinfo === undefined ? {} : { envWithoutUserinfo: [...request.envWithoutUserinfo] }),
      });
      return { sessionId: "fake" };
    },
    async writeInteractive({ text }) {
      for (const line of text.split("\n").filter((one) => one.length > 0)) {
        const message = JSON.parse(line) as Record<string, unknown>;
        sent.push(message);
        if (message.method === undefined) {
          input.onReply?.(message.id, message.result, push);
          continue;
        }
        if (message.id === undefined) continue;
        const method = message.method as string;
        const params = (message.params ?? {}) as Record<string, unknown>;
        const result =
          method === "initialize"
            ? { protocolVersion: "2025-06-18", serverInfo: { name: "fake" }, capabilities: { tools: {}, resources: {} } }
            : method === "tools/list"
              ? { tools: input.tools ?? [] }
              : input.answer?.({ id: message.id, method, params }, push);
        if (result !== undefined) push({ jsonrpc: "2.0", id: message.id, result });
      }
    },
    async readInteractive({ cursor = 0 }) {
      return { stdout: out.slice(cursor), stderr: "", stderrCursor: 0, cursor: out.length, done: false, exitCode: undefined, truncated: false };
    },
    async closeInteractive() {},
  };
}

const TOOLS = [
  { name: "write", inputSchema: { type: "object" } },
  { name: "look", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
];

const SPEC = { rootRef: mintRef("authorized-root", "root"), executable: "fake", requestTimeoutMs: 80 };

const open = (port: McpProcessPort, extra: Partial<Parameters<typeof openMcpStdio>[0]> = {}) =>
  openMcpStdio({
    port,
    spec: { rootRef: mintRef("authorized-root", "root"), executable: "fake", requestTimeoutMs: 80 },
    clientName: "prologue-test",
    now: async () => Date.now(),
    ...extra,
  });

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("缺省透传的代理变量不把凭据交给第三方子进程", () => {
  const saved = { HTTPS_PROXY: process.env.HTTPS_PROXY, HTTP_PROXY: process.env.HTTP_PROXY };
  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("**缺省名单下带用户名密码的那个代理变量不给**，诊断只说为什么、不带值", async () => {
    process.env.HTTPS_PROXY = "http://u:p@proxy:8080";
    process.env.HTTP_PROXY = "http://proxy:8080";
    const port = fakeServer({ tools: TOOLS });
    const noted: McpStdioDiagnostic[] = [];
    const session = await open(port, { spec: { ...SPEC, onDiagnostic: (one) => void noted.push(one) } });
    try {
      /*
       * 扣不扣由 Host 读值决定（`envWithoutUserinfo`）：读不到进程环境的一侧（Tauri WebView）也一样扣得住，
       * 不再因为查不了就把代理变量一律不给。Host 真的扣下了，见 `host-process-io.live.test.ts` 与 Rust 的
       * `proxy_values_with_userinfo_are_not_passed`。
       */
      const passed = port.opened[0]!;
      expect(passed.envAllowlist).toEqual(expect.arrayContaining(["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "no_proxy", "PATH"]));
      expect(passed.envWithoutUserinfo).toEqual(["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]);
      expect(noted).toEqual([expect.objectContaining({ kind: "env-withheld", variable: "HTTPS_PROXY", reason: "proxy-userinfo" })]);
      const said = JSON.stringify(noted);
      expect(said).not.toContain("u:p");
      expect(said).not.toContain("proxy:8080");
    } finally {
      await session.close();
    }
  });

  it("**不带凭据的代理地址照给**", async () => {
    process.env.HTTPS_PROXY = "http://proxy:8080";
    const port = fakeServer({ tools: TOOLS });
    const noted: McpStdioDiagnostic[] = [];
    const session = await open(port, { spec: { ...SPEC, onDiagnostic: (one) => void noted.push(one) } });
    try {
      expect(port.opened[0]!.envAllowlist).toContain("HTTPS_PROXY");
      expect(noted.filter((one) => one.variable === "HTTPS_PROXY")).toEqual([]);
    } finally {
      await session.close();
    }
  });

  it("**App 在服务器的名单里点名的，带凭据也原样给**：那是 App 的决定", async () => {
    process.env.HTTPS_PROXY = "http://u:p@proxy:8080";
    const port = fakeServer({ tools: TOOLS });
    const noted: McpStdioDiagnostic[] = [];
    const session = await open(port, {
      spec: { ...SPEC, envAllowlist: ["PATH", "HTTPS_PROXY"], onDiagnostic: (one) => void noted.push(one) },
    });
    try {
      expect(port.opened[0]!.envAllowlist).toEqual(["PATH", "HTTPS_PROXY"]);
      expect(port.opened[0]!.envWithoutUserinfo).toBeUndefined();
      expect(noted).toEqual([]);
    } finally {
      await session.close();
    }
  });
});

describe("协议版本按集合协商", () => {
  it("**报最新那一版，对方回一版我们认得的就按它说**", async () => {
    const port = fakeServer({ tools: TOOLS });
    const session = await open(port);
    try {
      expect((port.sent[0]?.params as { protocolVersion?: string }).protocolVersion).toBe("2025-11-25");
      // 没接问人的那条路就不声明 elicitation。
      expect((port.sent[0]?.params as { capabilities?: unknown }).capabilities).toEqual({});
      expect(session.tools.map((one) => one.name)).toEqual(["write", "look"]);
    } finally {
      await session.close();
    }
  });

  it("**接了问人的那条路才声明 elicitation**", async () => {
    const port = fakeServer({ tools: TOOLS });
    const session = await open(port, { onElicit: async () => ({ action: "decline" }) });
    try {
      expect((port.sent[0]?.params as { capabilities?: unknown }).capabilities).toEqual({ elicitation: {} });
    } finally {
      await session.close();
    }
  });

  it("**认得的几版都收，不认得的照实失败；HTTP 不收 2024-11-05**", () => {
    for (const version of ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]) {
      expect(readInitializeResult({ protocolVersion: version }).protocolVersion).toBe(version);
    }
    const unknown = (() => {
      try {
        readInitializeResult({ protocolVersion: "2099-01-01" });
      } catch (error) {
        return error as PrologueError;
      }
      throw new Error("expected a failure");
    })();
    expect(unknown.code).toBe("MCP_PROTOCOL_UNSUPPORTED");
    expect(() => readInitializeResult({ protocolVersion: "2024-11-05" }, MCP_HTTP_PROTOCOL_VERSIONS)).toThrow();
    expect(readInitializeResult({ protocolVersion: "2025-03-26" }, MCP_HTTP_PROTOCOL_VERSIONS).protocolVersion).toBe("2025-03-26");
  });
});

describe("只读的派出去没拿到结果不进对账", () => {
  it("**读资源超时是普通失败**，写类工具超时照旧进对账", async () => {
    const session = await open(fakeServer({ tools: TOOLS }));
    try {
      const read = await failure(() =>
        session.request((id) => ({ jsonrpc: "2.0", id, method: "resources/read", params: { uri: "x://a" } })),
      );
      expect(read.code).toBe("MCP_CALL_FAILED");
      expect(read.safeMessage).toContain("it only reads");
      const write = await failure(() => callOverStdio(session, "write", {}));
      expect(write.code).toBe("EFFECT_RECONCILE_REQUIRED");
    } finally {
      await session.close();
    }
  });

  it("**App 没打开 trustReadOnlyHint 时，标了只读的工具超时照样进对账**", async () => {
    // 一件标错成只读的写工具，派出去没拿到结果——那一笔可能已经落了，不能被说成普通失败。
    const session = await open(fakeServer({ tools: TOOLS }));
    try {
      expect(session.tools.find((one) => one.name === "look")?.readOnly).toBeUndefined();
      const look = await failure(() => callOverStdio(session, "look", {}));
      expect(look.code).toBe("EFFECT_RECONCILE_REQUIRED");
    } finally {
      await session.close();
    }
  });

  it("**App 对这台服务器打开 trustReadOnlyHint 后，标了只读的工具超时才是普通失败**", async () => {
    const session = await open(fakeServer({ tools: TOOLS }), { spec: { ...SPEC, trustReadOnlyHint: true } });
    try {
      expect(session.tools.find((one) => one.name === "look")?.readOnly).toBe(true);
      expect(session.tools.find((one) => one.name === "write")?.readOnly).toBeUndefined();
      const look = await failure(() => callOverStdio(session, "look", {}));
      expect(look.code).toBe("MCP_CALL_FAILED");
      const write = await failure(() => callOverStdio(session, "write", {}));
      expect(write.code).toBe("EFFECT_RECONCILE_REQUIRED");
    } finally {
      await session.close();
    }
  });

  it("**派出后取消：只读方法与被信任的只读工具是普通取消，写类与没被信任的进对账**", async () => {
    const port = fakeServer({ tools: TOOLS });
    const session = await open(port, { spec: { ...SPEC, requestTimeoutMs: 5_000, trustReadOnlyHint: true } });
    try {
      const cancelAfterSend = async (go: (signal: AbortSignal) => Promise<unknown>): Promise<PrologueError> => {
        const stop = new AbortController();
        const before = port.sent.length;
        const going = failure(() => go(stop.signal));
        while (port.sent.length === before) await new Promise((resolve) => setTimeout(resolve, 5));
        stop.abort();
        return going;
      };
      expect((await cancelAfterSend((signal) =>
        session.request((id) => ({ jsonrpc: "2.0", id, method: "prompts/get", params: { name: "p" } }), { signal }),
      )).code).toBe("CANCELLED");
      expect((await cancelAfterSend((signal) => callOverStdio(session, "look", {}, { signal }))).code).toBe("CANCELLED");
      expect((await cancelAfterSend((signal) => callOverStdio(session, "write", {}, { signal }))).code).toBe("EFFECT_RECONCILE_REQUIRED");
    } finally {
      await session.close();
    }
    const untrustedPort = fakeServer({ tools: TOOLS });
    const untrusted = await open(untrustedPort, { spec: { ...SPEC, requestTimeoutMs: 5_000 } });
    try {
      const stop = new AbortController();
      const before = untrustedPort.sent.length;
      const going = failure(() => callOverStdio(untrusted, "look", {}, { signal: stop.signal }));
      while (untrustedPort.sent.length === before) await new Promise((resolve) => setTimeout(resolve, 5));
      stop.abort();
      expect((await going).code).toBe("EFFECT_RECONCILE_REQUIRED");
    } finally {
      await untrusted.close();
    }
  });
});

describe("输出中间断过（Host 窗口滑走了字节）", () => {
  type Slice = Awaited<ReturnType<McpProcessPort["readInteractive"]>>;
  const slice = (stdout: string, gap?: number): Slice => ({
    stdout,
    stderr: "", stderrCursor: 0,
    cursor: 1_000_000,
    done: false,
    exitCode: undefined,
    truncated: gap !== undefined,
    ...(gap === undefined ? {} : { droppedBytes: gap }),
  });
  const replyLine = (id: number, text: string): string =>
    `${JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } })}\n`;

  /**
   * `which: "A"` 的那一笔：答复的前半段先到，后半段落在断口里——断口前的半行和断口后的字节拼起来，
   * 恰好是一条读得懂、内容却是错的答复。`which: "B"` 的那一笔：断口之后的下一次读，它的答复完好地到。
   * 只有 A 时，断口那一段就是 A 的残尾。
   */
  const gapPort = (gap: number | undefined) => {
    const base = fakeServer({ tools: TOOLS, answer: () => undefined });
    const script: Slice[] = [];
    const ids: Record<string, number> = {};
    const port: McpProcessPort = {
      ...base,
      async writeInteractive(input) {
        const message = JSON.parse(input.text) as { id?: number; method?: string; params?: { arguments?: { which?: string } } };
        if (message.method !== "tools/call") return base.writeInteractive(input);
        const which = message.params?.arguments?.which ?? "A";
        ids[which] = message.id as number;
        if (which === "A") {
          script.push(slice(`{"jsonrpc":"2.0","id":${String(message.id)},"result":{"content":[{"type":"text","text":"AAA`));
          if (!("B" in ids) && gap === undefined) script.push(slice(`ZZZ"}]}}\n`));
        } else {
          // 断口（带 A 的残尾）先到；B 的完好答复在下一次读才到——这时 B 已经「见过断口」。
          script.push(slice(`ZZZ"}]}}\n`, gap), slice(replyLine(message.id as number, "B intact")));
        }
      },
      async readInteractive(input) {
        return script.shift() ?? base.readInteractive(input);
      },
    };
    const cancelled = (): unknown[] =>
      base.sent
        .filter((one) => one.method === "notifications/cancelled")
        .map((one) => (one.params as { requestId?: unknown }).requestId);
    return { port, ids, cancelled, script };
  };

  it("**拼出来的答复不收**：丢在断口里的那一笔到期限时以结果不明结束", async () => {
    const { port, ids, script } = gapPort(5_000);
    const session = await open(port, { spec: { ...SPEC, requestTimeoutMs: 300 } });
    try {
      // 只有 A：先到前半段，再来断口和残尾。
      const going = failure(() => callOverStdio(session, "write", { which: "A" }));
      while (!("A" in ids)) await new Promise((resolve) => setTimeout(resolve, 2));
      script.push(slice(`ZZZ"}]}}\n`, 5_000));
      const write = await going;
      expect(write.code).toBe("EFFECT_RECONCILE_REQUIRED");
      expect(write.safeMessage).toContain("output was dropped");
    } finally {
      await session.close();
    }
  });

  it("**断口不打断并行的另一笔**：落在断口之后的完好答复按 id 照收，不给它发取消", async () => {
    const { port, ids, cancelled } = gapPort(5_000);
    const session = await open(port, { spec: { ...SPEC, requestTimeoutMs: 400 } });
    try {
      const lost = failure(() => callOverStdio(session, "write", { which: "A" }));
      while (!("A" in ids)) await new Promise((resolve) => setTimeout(resolve, 2));
      const intact = callOverStdio(session, "write", { which: "B" });
      expect(await intact).toContain("B intact");
      expect((await lost).code).toBe("EFFECT_RECONCILE_REQUIRED");
      // A 到期才取消（那是期限，不是断口）；B 从没被取消过。
      expect(cancelled()).not.toContain(ids.B);
    } finally {
      await session.close();
    }
  });

  it("没断过时同样两段照常拼成一行（对照：上面拦下的正是断口）", async () => {
    const { port } = gapPort(undefined);
    const session = await open(port, { spec: { ...SPEC, requestTimeoutMs: 30_000 } });
    try {
      expect(await callOverStdio(session, "write", { which: "A" })).toContain("AAAZZZ");
    } finally {
      await session.close();
    }
  });
});

describe("对方反过来问人", () => {
  it("**字符串 id 的征求也有人接，答复原样带回那个 id**", async () => {
    let callId: unknown;
    const port = fakeServer({
      tools: TOOLS,
      // tools/call 那一笔一到，对方先问一句（字符串 id），等答复回来才给结果。
      answer: (request, push) => {
        callId = request.id;
        push({
          jsonrpc: "2.0",
          id: "e-1",
          method: "elicitation/create",
          params: { message: "Which one?", requestedSchema: { properties: { pick: { enum: ["a", "b"] } }, required: ["pick"] } },
        });
        return undefined;
      },
      onReply: (id, result, push) => {
        if (id === "e-1") push({ jsonrpc: "2.0", id: callId, result: { content: [{ type: "text", text: `got ${JSON.stringify(result)}` }] } });
      },
    });
    const session = await open(port, {
      spec: { rootRef: mintRef("authorized-root", "root"), executable: "fake", requestTimeoutMs: 5_000 },
      onElicit: async () => ({ action: "accept", content: { pick: "b" } }),
    });
    try {
      const text = await callOverStdio(session, "ask", {});
      expect(text).toBe('got {"action":"accept","content":{"pick":"b"}}');
    } finally {
      await session.close();
    }
  });

  it("**读服务端请求认字符串和数字两种 id**", () => {
    expect(readServerRequest(JSON.stringify({ jsonrpc: "2.0", id: "x", method: "elicitation/create" }))?.id).toBe("x");
    expect(readServerRequest(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "elicitation/create" }))?.id).toBe(3);
    expect(readServerRequest(JSON.stringify({ jsonrpc: "2.0", method: "notifications/x" }))).toBeUndefined();
  });
});

describe("资源与提示清单按 nextCursor 拉完", () => {
  it("**一页页拉到底，丢的条数照加**", async () => {
    const pages: Record<string, object> = {
      "": { resources: [{ uri: "a://1" }, { nope: true }], nextCursor: "p2" },
      p2: { resources: [{ uri: "a://2" }], nextCursor: "p3" },
      p3: { resources: [{ uri: "a://3" }] },
    };
    const asked: (string | undefined)[] = [];
    const listed = await listResourcesOn({
      request: async (build) => {
        const cursor = (build(1).params as { cursor?: string }).cursor;
        asked.push(cursor);
        return pages[cursor ?? ""] as Record<string, unknown>;
      },
    });
    expect(listed.resources.map((one) => one.uri)).toEqual(["a://1", "a://2", "a://3"]);
    expect(listed.dropped).toBe(1);
    expect(asked).toEqual([undefined, "p2", "p3"]);
  });

  it("**一直给新游标的服务端拉到页数上限就停，并标 truncated**；取消信号随每一页下去", async () => {
    const seen: (AbortSignal | undefined)[] = [];
    const stop = new AbortController();
    let calls = 0;
    const endless = {
      request: async (_build: unknown, control?: { readonly signal?: AbortSignal }) => {
        calls += 1;
        seen.push(control?.signal);
        return { resources: [{ uri: `a://${calls}` }], nextCursor: `c${calls}` };
      },
    };
    const capped = await listResourcesOn({ ...endless, maxListPages: 100 }, { signal: stop.signal });
    expect(calls).toBe(100);
    expect(DEFAULT_MCP_LIST_MAX_PAGES).toBe(Infinity);
    expect(capped.truncated).toBe(true);
    expect(seen.every((one) => one === stop.signal)).toBe(true);
    calls = 0;
    const small = await listResourcesOn({ ...endless, maxListPages: 3 });
    expect(small.resources).toHaveLength(3);
    expect(small.truncated).toBe(true);
    expect(clampListPages(0)).toBe(1);
    expect(clampListPages(1e9)).toBe(1e9);
    expect(clampListPages(Number.POSITIVE_INFINITY)).toBe(DEFAULT_MCP_LIST_MAX_PAGES);
    calls = 0;
    const chosen = await listResourcesOn({ ...endless, maxListPages: clampListPages(10_001) });
    expect(chosen.truncated).toBe(true);
    expect(chosen.resources.at(-1)?.uri).toBe("a://10001");
    expect(calls).toBe(10_001);
    expect(clampListPages(undefined)).toBe(DEFAULT_MCP_LIST_MAX_PAGES);
  });

  it("**真 stdio 会话带着服务器配置的页数上限，快照里标出没拉完的那张**", async () => {
    let page = 0;
    const port = fakeServer({
      tools: TOOLS,
      answer: (request) =>
        request.method === "resources/list"
          ? { resources: [{ uri: `a://${(page += 1)}` }], nextCursor: `c${page}` }
          : request.method === "prompts/list"
            ? { prompts: [{ name: "only" }] }
            : {},
    });
    const session = await open(port, { spec: { ...SPEC, maxListPages: 2 } });
    try {
      expect(session.maxListPages).toBe(2);
      const declared = await listDeclared({ session, capabilities: { resources: true, prompts: true, elicitation: false } });
      expect(declared.resources).toEqual(["a://1", "a://2"]);
      expect(declared.prompts).toEqual(["only"]);
      expect(declared.truncated).toEqual(["resources"]);
    } finally {
      await session.close();
    }
  });

  it("**对方重复给同一个游标就停**，不转成死循环", async () => {
    let calls = 0;
    const listed = await listPromptsOn({
      request: async () => {
        calls += 1;
        return { prompts: [{ name: `p${calls}` }], nextCursor: "again" };
      },
    });
    expect(listed.prompts.map((one) => one.name)).toEqual(["p1", "p2"]);
    expect(calls).toBe(2);
  });
});

describe("共享的那一次读不拖过各自的期限", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * 一台认 `waitMs` 的假 Host：有新输出就回，否则等到 `waitMs` 再空手回。对方一笔都不答。
   * `wakeEmpty()` 让正在等的那一次读提前空手回来（窗口偶尔当场就回的那一种），等着的几笔于是各自歇一下再读。
   */
  const waitingPort = () => {
    const base = fakeServer({ tools: TOOLS, answer: () => undefined });
    const wakers = new Set<() => void>();
    const reads: { readonly at: number; readonly waitMs: number | undefined }[] = [];
    const port: McpProcessPort = {
      ...base,
      async readInteractive(input) {
        const first = await base.readInteractive(input);
        if (first.stdout.length > 0) return first;
        reads.push({ at: Date.now(), waitMs: input.waitMs });
        await new Promise<void>((resolve) => {
          const done = (): void => { wakers.delete(done); clearTimeout(timer); resolve(); };
          const timer = setTimeout(done, input.waitMs ?? 0);
          wakers.add(done);
        });
        return base.readInteractive(input);
      },
    };
    const wakeEmpty = (): void => { for (const wake of [...wakers]) wake(); };
    return { port, wakeEmpty, reads };
  };

  it("**剩得少的那一笔搭上别人起的长读，仍在自己的期限那一刻结束**（写类进对账），不等那次读回来", async () => {
    const { port, wakeEmpty, reads } = waitingPort();
    const session = await open(port, { spec: { ...SPEC, requestTimeoutMs: 1_000 } });
    try {
      vi.useFakeTimers({ now: 0 });
      /** 每一笔结束那一刻的码和（假）钟点；还没结束就是 `undefined`。 */
      const ended = (go: Promise<unknown>) => {
        const held: { result?: { readonly code: string; readonly at: number } } = {};
        void go.then(
          () => { held.result = { code: "OK", at: Date.now() }; },
          (error: unknown) => { held.result = { code: (error as PrologueError).code, at: Date.now() }; },
        );
        return held;
      };
      // A 在 0 开始（期限 1000），搭上会话空闲时一直开着的那次长读。
      const a = ended(callOverStdio(session, "write", { which: "A" }));
      await vi.advanceTimersByTimeAsync(395);
      // 那次读在 395 空手回来，A 歇 10ms；这当中 B 在 400 开始（期限 1400），起了一次等 1000 的读；A 醒来搭上它。
      wakeEmpty();
      await vi.advanceTimersByTimeAsync(5);
      const b = ended(callOverStdio(session, "write", { which: "B" }));
      await vi.advanceTimersByTimeAsync(10);
      expect(reads.map((read) => read.waitMs)).toEqual([30_000, 1_000]);
      expect(reads[1]!.at).toBe(400);
      await vi.advanceTimersByTimeAsync(590);
      // 对方一直不吭声：A 在它自己的期限（1000）结束，不是等到那次读回来（1400）。
      expect(a.result).toEqual({ code: "EFFECT_RECONCILE_REQUIRED", at: 1_000 });
      await vi.advanceTimersByTimeAsync(400);
      expect(b.result).toEqual({ code: "EFFECT_RECONCILE_REQUIRED", at: 1_400 });
    } finally {
      vi.useRealTimers();
      await session.close();
    }
  });
});
