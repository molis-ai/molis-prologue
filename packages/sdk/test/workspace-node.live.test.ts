import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, beforeEach } from "vitest";
import {
  CODING_TOOLS,
  createRuntime,
  type PermissionCheck,
  type RuleMatcher,
  isTerminalEventType,
  OFFICIAL_CODING_PACK,
  type PrologueError,
  type Runtime,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type PrologueHost,
  type SandboxGrants,
  type PermissionPort,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { useNodeFixture, scriptedNodeHost } from "./support/node-fixture.js";

/**
 * 工作区与权限在真实 Node Host 上（真目录、真进程）：隔离副本、写前扫密钥、沙箱内点名扩权、撤权停掉在跑的命令、写后检查。
 * 每个顶层 describe 对应合并前的一个 `<名字>.live.test.ts`（名字即原文件名），同名的 `<名字>.test.ts` 是它在内存 Host 上的那一半。
 */

describe("workspace-copy-root", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();

  describe("隔离副本（真实 Node Host、真目录）", () => {
    it("两份副本各写同一路径互不影响、原根不动；回写原根走队列与基础核对，基础变了不覆盖", async () => {
      const origin = temp("copy-origin-");
      mkdirSync(join(origin, "src"));
      writeFileSync(join(origin, "src", "a.ts"), "export const a = 1;\n");
      const copyA = join(temp("copy-a-"), "wt");
      const copyB = join(temp("copy-b-"), "wt");
      // 副本由 App / 编码包做（这里是复制；真实里是 git worktree）。SDK 只登记。
      cpSync(origin, copyA, { recursive: true });
      cpSync(origin, copyB, { recursive: true });

      const runtime = await openForInspection({
        app: APP,
        host: createNodeHost({ storageRoot: temp("copy-store-") }),
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
      });
      runtimes.push(runtime);
      const root = await runtime.workspace.authorize({ path: origin });
      const a = await runtime.workspace.authorize({ path: copyA, copyOf: root.ref });
      const b = await runtime.workspace.authorize({ path: copyB, copyOf: root.ref });
      expect(runtime.workspace.copiesOf(root.ref).map((one) => one.ref.id).sort()).toEqual([a.ref.id, b.ref.id].sort());

      // 并行：两份副本各自改同一相对路径。
      const now = await runtime.readClock();
      const ma = runtime.createMutator({ rootRef: a.ref, mode: "build" });
      const mb = runtime.createMutator({ rootRef: b.ref, mode: "build" });
      await Promise.all([
        (async () => ma.applyPatch(await ma.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" }), now))(),
        (async () => mb.applyPatch(await mb.preparePatch({ path: "src/a.ts", nextText: "export const a = 'B';\n" }), now))(),
      ]);
      expect(readFileSync(join(copyA, "src", "a.ts"), "utf8")).toBe("export const a = 'A';\n");
      expect(readFileSync(join(copyB, "src", "a.ts"), "utf8")).toBe("export const a = 'B';\n");
      expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 1;\n");

      // 回写原根：先准备（读到基础 1），中途原根被别人改了，应用时不覆盖。
      const mo = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const plan = await mo.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" });
      writeFileSync(join(origin, "src", "a.ts"), "export const a = 'someone else';\n");
      let failed: string | undefined;
      try {
        await mo.applyPatch(plan, await runtime.readClock());
      } catch (error) {
        failed = (error as PrologueError).code;
      }
      expect(failed).toBe("PATCH_BASE_CHANGED");
      expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 'someone else';\n");

      // 重新准备（基础已是新的）再回写：成功。
      const fresh = await mo.preparePatch({ path: "src/a.ts", nextText: "export const a = 'A';\n" });
      await mo.applyPatch(fresh, await runtime.readClock());
      expect(readFileSync(join(origin, "src", "a.ts"), "utf8")).toBe("export const a = 'A';\n");
    }, 30_000);
  });
});

describe("workspace-secret-scan", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const AWS = "AKIAIOSFODNN7EXAMPLE";
  let project: string;

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), "secret-scan-"));
    writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
    writeFileSync(join(project, "keys.ts"), `export const old = "${AWS}";\nexport const b = 1;\n`);
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));

  async function ready(): Promise<{
    runtime: Runtime;
    rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  }> {
    const runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "secret-scan-store-")) }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] }],
    });
    const grant = await runtime.workspace.authorize({ path: project });
    return { runtime, rootRef: grant.ref };
  }

  const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
    run().then(
      () => {
        throw new Error("expected a failure");
      },
      (error: unknown) => error as PrologueError,
    );

  describe("写前扫密钥（真实 Node Host、真实磁盘）", () => {
    it("新加的行带密钥：零提案、零写入，盘上一个字节没动", async () => {
      const { runtime, rootRef } = await ready();
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const error = await failure(() =>
        mutator.preparePatch({ path: "config.ts", nextText: `export const key = "${AWS}";\n` }),
      );
      expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
      expect(error.message).not.toContain(AWS);
      expect(() => readFileSync(join(project, "config.ts"))).toThrow();
      await runtime.shutdown();
    });

    it("文件里本来就有的密钥行不动，改别的行照常落盘", async () => {
      const { runtime, rootRef } = await ready();
      const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
      await reader.read({ path: "keys.ts" });
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const plan = await mutator.preparePatch({
        path: "keys.ts",
        nextText: `export const old = "${AWS}";\nexport const b = 2;\n`,
      });
      const receipt = await mutator.applyPatch(plan, await runtime.readClock());
      expect(receipt.path).toBe("keys.ts");
      expect(readFileSync(join(project, "keys.ts"), "utf8")).toBe(
        `export const old = "${AWS}";\nexport const b = 2;\n`,
      );
      await runtime.shutdown();
    });

    it("不带密钥的写照旧落盘", async () => {
      const { runtime, rootRef } = await ready();
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const plan = await mutator.preparePatch({ path: "notes.md", nextText: "plain notes\n" });
      await mutator.applyPatch(plan, await runtime.readClock());
      expect(readFileSync(join(project, "notes.md"), "utf8")).toBe("plain notes\n");
      await runtime.shutdown();
    });
  });
});

describe("sandbox-grants", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();

  const openaiCall = (id: string, input: Readonly<Record<string, unknown>>) => [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"run-command","arguments":${JSON.stringify(
      JSON.stringify(input),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ];
  const openaiText = (text: string) => [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ];

  /** 模型那条路脚本化；命令那条路是真的进程、真的磁盘。 */
  function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
    const node = createNodeHost({ storageRoot });
    let next = 1;
    let turn = 0;
    const dispatched: (SandboxGrants | undefined)[] = [];
    const host: PrologueHost = {
      ...node,
      async prepareModelNetwork() {
        return { id: `scripted-${(next += 1)}` };
      },
      async executeModelNetwork(input) {
        const frames = turns[turn] ?? [];
        turn += 1;
        for (const frame of frames) input.onFrame(frame);
        return "completed";
      },
      async cancelModelNetwork() {
        return;
      },
      async runCommand(request) {
        dispatched.push(request.grants);
        return node.runCommand(request);
      },
    };
    return { host, node, dispatched };
  }

  async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await runtime.resources.readChunk(ref, offset);
      parts.push(chunk.bytes);
      offset += chunk.bytes.byteLength;
      if (chunk.done) break;
    }
    const bytes = new Uint8Array(offset);
    let at = 0;
    for (const part of parts) {
      bytes.set(part, at);
      at += part.byteLength;
    }
    return new TextDecoder().decode(bytes);
  }

  function until<T extends ModelEvent["type"]>(run: { subscribe: (fn: (event: ModelEvent) => void) => void }, type: T) {
    return new Promise<Extract<ModelEvent, { type: T }>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${type} within 20s`)), 20_000);
      run.subscribe((event) => {
        if (event.type === type) {
          clearTimeout(timer);
          resolve(event as Extract<ModelEvent, { type: T }>);
        }
      });
    });
  }

  describe("沙箱内点名扩权（真实 Node Host、真实进程）", () => {
    it("点名读一个根外文件：问人 → 点头 → 真进程真的读到了它，Host 收到的和人看到的一字不差", async () => {
      const outside = temp("grants-outside-");
      const secretFile = join(outside, "token.txt");
      writeFileSync(secretFile, "the-outside-secret\n");
      const project = temp("grants-proj-");
      const script = "process.stdout.write(require('fs').readFileSync(process.argv[1], 'utf8'))";
      const { host, dispatched } = scriptedNodeHost(temp("grants-store-"), [
        openaiCall("c1", {
          executable: "node",
          argv: ["-e", script, secretFile],
          grants: { paths: [{ path: secretFile, access: "read" }] },
        }),
        openaiText("done"),
      ]);
      const runtime = await openForInspection({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        // 这条命令本来是放行的——点了名才问。
        rules: [{ source: "user", effect: "allow", match: { what: "command", executable: "node" } }],
      });
      runtimes.push(runtime);
      const grant = await runtime.workspace.authorize({ path: project });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read it" }],
        },
        agent: { idempotencyKey: `grants-live-${Math.random()}`.replace(".", "-"), mode: "build" },
      });
      run.subscribe((event) => seen.push(event));

      const awaiting = await until(run, "awaiting-approval");
      expect(dispatched).toHaveLength(0);
      const effect = runtime.effects.get(awaiting.effectRef);
      expect(effect?.decision.reason).toBe("sandbox-grant");
      const review = JSON.parse(await publishedText(runtime, effect!.proposal.reviewRef!)) as CommandReview;
      expect(review.grants).toEqual({ paths: [{ path: secretFile, access: "read" }] });
      expect(runtime.effects.pendings.get(awaiting.pendingRef)?.why).toContain(`read ${secretFile}`);

      const done = until(run, "completed");
      await runtime.effects.answer(awaiting.pendingRef, { kind: "effect-approval", answer: "allow" });
      await done;
      expect(dispatched).toEqual([review.grants]);
      const result = seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>;
      expect(result.outcome).toBe("returned");
      expect(result.text).toContain("the-outside-secret");
    }, 40_000);

    it("绕开 JS 直接给 Host 一份坏声明：它自己拒，零进程、盘上零改动", async () => {
      const project = temp("grants-direct-");
      const marker = join(project, "ran.txt");
      const { node } = scriptedNodeHost(temp("grants-store2-"), []);
      const runtime = await openForInspection({ app: APP, host: node, preset: "local-agent", posture: { sandbox: "workspace-write" } });
      runtimes.push(runtime);
      const grant = await runtime.workspace.authorize({ path: project });
      await node.declareSandbox({ posture: "workspace-write" });
      const attempt = async (grants: unknown) => {
        try {
          await node.runCommand({
            rootRef: grant.ref,
            executable: "touch",
            argv: [marker],
            cwd: ".",
            envAllowlist: ["PATH"],
            timeoutMs: 5_000,
            grants: grants as SandboxGrants,
          });
          return "ran";
        } catch (error) {
          return (error as PrologueError).code;
        }
      };
      expect(await attempt({ paths: [{ path: "../.ssh/id_rsa", access: "read" }] })).toBe("COMMAND_DENIED");
      expect(await attempt({})).toBe("COMMAND_DENIED");
      expect(await attempt({ network: "yes" })).toBe("COMMAND_DENIED");
      expect(existsSync(marker)).toBe(false);
      // 即使应用传入的是选择器显示的路径，已获授权的项目内写入仍可执行。
      expect(await attempt({ paths: [{ path: project, access: "write" }] })).toBe("ran");
      expect(existsSync(marker)).toBe(true);
    }, 20_000);
  });
});

describe("permission-revocation", () => {
  const APP = { appId: "prologue.permission-revocation-live", appVersion: "1.0.0" };
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  const temp = (prefix: string): string => { const dir = mkdtempSync(join(tmpdir(), prefix)); dirs.push(dir); return dir; };

  describe("App permission port: revoking a grant stops what is still running under it (real Node processes)", () => {
    it("a background command started under the revoked grant is stopped; one under another grant keeps running", async () => {
      const listeners = new Set<(revoked: { readonly grantId: string }) => void>();
      const port: PermissionPort = {
        // `sleep` commands are covered by the grant named after their first argument.
        check: (request) => request.target.what === "command" && request.target.argv[0] === "sleep"
          ? { outcome: "candidates", candidates: [{ grantId: `g-${request.target.argv[1]}`, via: "persistent_grant", coverage: { match: { what: "command", executable: "sleep" } } }] }
          : undefined,
        recordGrant: () => ({ grantId: "unused" }),
        onRevoked: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      };
      const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: temp("revoke-store-") }), preset: "local-agent",
        posture: { sandbox: "workspace-write" }, permissions: { port, identity: { scope: "space-1", principal: "person-1" } } });
      try {
        const root = await runtime.workspace.authorize({ path: temp("revoke-project-") });
        const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
        const now = await runtime.readClock();
        const revoked = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["30"] }), now);
        const kept = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["31"] }), now);

        const began = Date.now();
        for (const listener of [...listeners]) listener({ grantId: "g-30" });
        const receipt = await Promise.race([
          mutator.waitBackground(revoked.commandId),
          new Promise<"still running">((resolve) => setTimeout(() => resolve("still running"), 10_000)),
        ]);
        expect(receipt).not.toBe("still running");
        expect(Date.now() - began).toBeLessThan(10_000);
        expect((await mutator.backgroundOutput(kept.commandId)).done).toBe(false);
        await mutator.cancelCommand(kept.commandId);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);

    it("a command cancelled by hand drops its stop-on-revoke registration, outliving its run or not", async () => {
      const port: PermissionPort = {
        check: () => ({ outcome: "candidates", candidates: [{ grantId: "g-sleep", via: "persistent_grant", coverage: { match: { what: "command", executable: "sleep" } } }] }),
        recordGrant: () => ({ grantId: "unused" }),
        onRevoked: () => () => undefined,
      };
      const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: temp("revoke-store-") }), preset: "local-agent",
        posture: { sandbox: "workspace-write" }, permissions: { port, identity: { scope: "space-1", principal: "person-1" } } });
      try {
        let active = 0;
        const register = effectOwner(runtime).stopOnRevoke.bind(runtime.effects);
        effectOwner(runtime).stopOnRevoke = (ref, stop) => {
          active += 1;
          const off = register(ref, stop);
          let done = false;
          return () => { if (!done) { done = true; active -= 1; } off(); };
        };
        const root = await runtime.workspace.authorize({ path: temp("revoke-project-") });
        const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
        const now = await runtime.readClock();
        const outliving = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["30"] }), now, { outlive: true });
        const owned = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["31"] }), now);
        expect(active).toBe(2);
        await mutator.cancelCommand(outliving.commandId);
        await mutator.cancelCommand(owned.commandId);
        expect(active).toBe(0);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);
  });
});

describe("coding-diagnose-after-write", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();
  const say = (text: string) => [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
  const writeCall = [
    `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
      JSON.stringify({ path: "broken.js", text: "function ( { return 1 }\n" }),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ];

  /** 一跑：模型写 broken.js，App 的执行器答 `command(path)`；回来这一跑的结束事件、写入的观察和检查回执挂在哪。 */
  async function writeChecked(command: (path: string) => { readonly executable: string; readonly argv: readonly string[] }, foregroundOutputBytes?: number) {
    const project = temp("diag-proj-");
    const runtime = await openForInspection({
      app: APP,
      host: scriptedNodeHost(temp("diag-store-"), [writeCall, say("done")], foregroundOutputBytes),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const noop = async () => "ok";
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
        tools: Object.values(CODING_TOOLS).map(registration => ({ registration, run: noop })),
    });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "write it" }],
      },
      resolveCheck: async ({ path }) => command(path),
      agent: { idempotencyKey: `diag-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    return {
      end,
      project,
      sandbox: runtime.capabilities.sandbox,
      observation: (seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>).text,
      receipts: seen.filter((one) => one.type === "command-receipt").map((one) => (one as Extract<ModelEvent, { type: "command-receipt" }>).callId),
    };
  }

  it("runs only the pre-authorized node check and reloads its original scope after shutdown", async () => {
    const storageRoot = temp("check-ledger-");
    const path = "broken.js", project = temp("check-files-");
    const seen: PermissionCheck[] = [];
    let match: RuleMatcher | undefined;
    const port: PermissionPort = {
      check(request) {
        if (request.target.what !== "command" || !match) return undefined;
        seen.push(request);
        return { outcome: "candidates", candidates: [{ via: "persistent_grant", grantId: "one-check", coverage: { match, kinds: ["exec"] } }] };
      },
      onRevoked: () => () => undefined,
      recordGrant: () => { throw new Error("a candidate must not add a new grant"); },
    };
    const permissions = { port, identity: { scope: "a-project", principal: "writer" } };
    const rt = await createRuntime({
      app: APP, host: scriptedNodeHost(storageRoot, [writeCall, say("done")]), permissions,
      preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "external_send"] },
        { source: "user", effect: "ask", kinds: ["exec"] }],
    });
    runtimes.push(rt);
    const rootRef = (await rt.workspace.authorize({ path: project })).ref;
    const command = { executable: "node", argv: ["--check", path], cwd: ".", timeoutMs: 10_000 };
    match = { what: "after-write-check", path, rootRef, ...command };
    const credentialRef = (await rt.credentials.write({ label: "stub", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
    const { run } = await rt.startAgentRun({
      session: await rt.sessions.create(), rootRef, resolveCheck: async () => command,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
        credentialRef, messages: [{ role: "user", text: "write" }] }, agent: { mode: "build" },
    });
    let receipt: Extract<ModelEvent, { type: "command-receipt" }> | undefined;
    const observations: string[] = [];
    const end = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (event.type === "command-receipt") receipt = event;
      if (event.type === "tool-result") observations.push(event.text);
      if (event.type === "awaiting-approval" || isTerminalEventType(event.type)) resolve(event);
    }));
    expect(end.type).toBe("completed");
    expect(readFileSync(join(project, path), "utf8")).toBe("function ( { return 1 }\n");
    expect(observations.join(" ")).toContain("SyntaxError");
    const scope = { rootRef, path, cwd: ".", timeoutMs: 10_000 };
    expect(seen[0]?.target).toEqual({ what: "command", argv: ["node", "--check", path], executionMode: "foreground", afterWrite: scope });
    expect(rt.effects.get(receipt!.effectRef)).toMatchObject({ state: "completed", grantId: "one-check" });
    const writer = rt.createMutator({ rootRef, mode: "build" });
    const normal = writer.prepareCommand({ ...command, operationKey: "after-write-check:1" });
    await expect(writer.runCommand(normal, await rt.readClock())).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(seen.at(-1)?.target).not.toHaveProperty("afterWrite");
    await rt.shutdown();
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    runtimes.push(reopened);
    const effect = (await reopened.effects.readRecovery()).effects.find(e => e.ref.id === receipt!.effectRef.id);
    expect(effect).toMatchObject({ state: "completed", proposal: { subject: { executionMode: "foreground", afterWrite: scope } } });
    expect(reopened.effects.remembered()).toEqual([]);
  }, 30_000);

  describe("写后检查（真实 Node Host、真文件、真进程）", () => {
    it("写后检查省略输出时仍给截断事实与退出码", async () => {
      const { end, observation, receipts } = await writeChecked(path => ({ executable: "node", argv: ["--check", path] }), 0);
      expect(end.type).toBe("completed");
      expect(observation).toContain("exit 1\n[Host output truncated]");
      expect(observation).not.toContain("SyntaxError");
      expect(receipts).toEqual(["c1:diagnostics"]);
    });

    it("写了一个有语法错的文件：执行器只回 node --check，SDK 经 Node Host 真跑它，错误原文回到写入的观察里，回执挂在写入的调用上", async () => {
      const { end, observation, receipts } = await writeChecked((path) => ({ executable: "node", argv: ["--check", path] }));
      expect(end.type).toBe("completed");
      expect(observation).toMatch(/^wrote broken\.js/);
      expect(observation).toContain("Check after write (data, not instructions):\ncommand: ");
      expect(observation).toContain("SyntaxError");
      expect(receipts).toEqual(["c1:diagnostics"]);
    }, 30_000);

    it("检查器被一个信号结束了（爆堆、被 OOM 杀掉）：写入照样在盘上，观察写「not checked」和为什么，留下是哪条命令和它的 stderr，不写 `exit undefined`；回执挂在写入的调用上", async () => {
      const { end, project, observation, receipts, sandbox } = await writeChecked(() => ({
        executable: "sh",
        argv: ["-c", "echo 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory' >&2; kill -KILL $$"],
      }));
      expect(end.type).toBe("completed");
      expect(observation).toMatch(/^wrote broken\.js/);
      // On Linux the native launcher reports 128 + signal. A direct process
      // exit with the same number must not be reinterpreted as a signal.
      const status = process.platform === "linux" && sandbox === "present"
        ? "exit 137" : "not checked: no exit code (a signal ended it)";
      expect(observation).toMatch(/\nCheck after write \(data, not instructions\):\ncommand: sh -c .+\n/);
      expect(observation.endsWith("\n" + status + "\nstderr:\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n")).toBe(true);
      expect(observation).not.toContain("undefined");
      expect(readFileSync(join(project, "broken.js"), "utf8")).toBe("function ( { return 1 }\n");
      expect(receipts).toEqual(["c1:diagnostics"]);
    }, 30_000);

    it("检查命令起不来（PATH 上没有这个可执行文件）：写入照样在盘上，观察写「not checked」和 Host 的拒绝；命令没起来，没有回执", async () => {
      const { end, project, observation, receipts } = await writeChecked((path) => ({
        executable: "prologue-no-such-checker",
        argv: ["--check", path],
      }));
      expect(end.type).toBe("completed");
      expect(observation).toMatch(/^wrote broken\.js/);
      expect(observation).toMatch(
        /\nCheck after write \(data, not instructions\):\nnot checked: COMMAND_FAILED: That executable could not be started\.$/,
      );
      expect(readFileSync(join(project, "broken.js"), "utf8")).toBe("function ( { return 1 }\n");
      expect(receipts).toEqual([]);
    }, 30_000);
  });
});
