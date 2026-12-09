import { createServer, type RequestListener, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  DEFAULT_DIAGNOSTIC_COMMANDS,
  openMcpHttp,
  openMcpStdio,
  type PermissionCoverage,
  type PermissionPort,
  type PrologueError,
} from "../src/index.js";
import { createNodeHost, createNodeMcpAuthPort } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { isNamedCommand, readOnlyArgv } from "../src/workspace/core/mutate-contract.js";
import type { ModelNetworkPort, ModelNetworkPrepareInput } from "../src/host/core/index.js";
import { postOAuthForm } from "../src/mcp/plugin/oauth-node.js";
import { startAuthorization } from "../src/mcp/core/auth.js";
import { createNodeLeases } from "../src/host/plugin/node-lease.js";
import { watchRoot } from "../src/host/plugin/node-workspace.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.wave1.host", appVersion: "0.1.0" };
const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function expectErrorCode(run: () => Promise<unknown>, code: string): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code, err.safeMessage ?? String(error)).toBe(code);
    return err;
  }
  throw new Error(`Expected failure with code ${code}`);
}

async function withLoopbackServer(
  handler: RequestListener,
  run: (origin: string, port: number) => Promise<void>,
): Promise<void> {
  const server: Server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    await run(`http://127.0.0.1:${port}`, port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("V-P0-06 (Guardrail #1 / TS-19): read-only diagnostic commands & git hardening", () => {
  it("removes cat from DEFAULT_DIAGNOSTIC_COMMANDS and blocks git --no-index, escaping paths, and abbreviated flags while keeping git revision ranges working", () => {
    expect(DEFAULT_DIAGNOSTIC_COMMANDS).not.toContain("cat");

    const blocked = [
      "cat .env",
      "git diff --no-index /etc/passwd /etc/hosts",
      "git diff --no-in a b",
      "git diff --no-ind a b",
      "git diff /etc/passwd",
      "git diff ~/secret.txt",
      "git diff ../outside/a.ts",
      "git diff --outp=pwn.txt",
      "git diff --out=pwn.txt",
      "git diff --o=pwn.txt",
      "git diff --ext-d",
      "git show --textc HEAD",
      "git log --git-d=/tmp/evil",
      "git diff -O/etc/passwd",
      "git show HEAD:../.env",
      "ls /etc",
      "ls ../outside",
      "ls ~/",
    ];
    for (const cmd of blocked) {
      expect(isNamedCommand(DEFAULT_DIAGNOSTIC_COMMANDS, cmd), `must block: ${cmd}`).toBe(false);
    }

    // Guardrail #1: revision ranges (`..`, `...`) and `~N` MUST keep working!
    const allowed = [
      "git status",
      "git status --short",
      "git diff main..HEAD",
      "git diff origin/main...HEAD",
      "git diff A...B -- src/index.ts",
      "git show HEAD~1",
      "git diff HEAD~2..HEAD",
      "git log --oneline -5",
      "git log --format=%H -3",
      "git diff --exit-code",
      "git diff --text src/a.ts",
      "git diff --no-indent-heuristic HEAD~1..HEAD",
      "ls src",
    ];
    for (const cmd of allowed) {
      expect(isNamedCommand(DEFAULT_DIAGNOSTIC_COMMANDS, cmd), `must allow: ${cmd}`).toBe(true);
    }

    const limits = {
      mode: "read-only",
      mayMutateFiles: false,
      mayRunCommands: true,
      diagnosticCommands: DEFAULT_DIAGNOSTIC_COMMANDS,
    };
    expect(readOnlyArgv(limits, "git", ["status", "--short"])).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "status",
      "--short",
    ]);
    expect(readOnlyArgv(limits, "git", ["diff", "main..HEAD"])).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "main..HEAD",
    ]);
    expect(readOnlyArgv(limits, "git", ["log", "-1"])).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "log",
      "--no-ext-diff",
      "--no-textconv",
      "-1",
    ]);
    expect(readOnlyArgv(limits, "git", ["show", "HEAD~1"])).toEqual([
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "show",
      "--no-ext-diff",
      "--no-textconv",
      "HEAD~1",
    ]);
  });
});

describe("V-P0-01 (Guardrail #3 / TS-20): OAuth honors host & allowedPrivateHosts and respects loopback: false", () => {
  it("forwards the token endpoint’s effective address policy to the Host", async () => {
    const requests: ModelNetworkPrepareInput[] = [];
    const host: ModelNetworkPort = {
      async prepareModelNetwork(input) {
        requests.push(input);
        return { id: "token-call" };
      },
      async executeModelNetwork(input) {
        input.onResponse?.({ status: 200 });
        input.onFrame('{"access_token":"example"}');
        return "completed";
      },
      async cancelModelNetwork() {},
      async inspectModelNetwork() { return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined }; },
    };
    const options = { host, loopback: false, allowedPrivateHosts: ["login.corp.example:8443", "localhost:8080"] };
    const form = { grant_type: "authorization_code" };
    await postOAuthForm("https://login.corp.example:8443/token", form, 500, undefined, options);
    await postOAuthForm("https://login.corp.example/token", form, 500, undefined, options);
    await postOAuthForm("http://localhost:8080/token", form, 500, undefined, options);
    await postOAuthForm("https://public.example/token", form, 500, undefined, { host });
    expect(requests.map(request => request.addressPolicy)).toEqual([
      { loopback: false, privateNetwork: true },
      { loopback: false, privateNetwork: false },
      { loopback: true, privateNetwork: true },
      { loopback: false, privateNetwork: true },
    ]);
  });

  it("allows http:/https: authorizationEndpoint, blocks javascript:/file:/data:, honors host & allowedPrivateHosts, and refuses redirects", async () => {
    let seq = 0;
    const baseAuth = {
      connectionId: "corp",
      clientId: "cid",
      redirectUri: "http://127.0.0.1:4321/cb",
      scopes: ["read"],
      randomToken: () => `${"a".repeat(36)}${++seq}`,
      sha256Base64Url: (t: string) => `h-${t.slice(0, 10)}`,
    };
    expect(
      startAuthorization({ ...baseAuth, authorizationEndpoint: "http://idp.corp.lan/authorize" }).authorizeUrl,
    ).toContain("http://idp.corp.lan/authorize");
    expect(() =>
      startAuthorization({ ...baseAuth, authorizationEndpoint: "javascript:alert(1)" }),
    ).toThrow(/not allowed/);
    expect(() =>
      startAuthorization({ ...baseAuth, authorizationEndpoint: "data:text/html,hi" }),
    ).toThrow(/not allowed/);

    let hits = 0;
    await withLoopbackServer(
      (req, res) => {
        hits += 1;
        if (req.url === "/redirect") {
          res.writeHead(307, { location: "/token" });
          res.end();
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ access_token: "tok-corp-1", expires_in: 600 }));
      },
      async (origin, port) => {
        const store = makeTemp("oauth-host-");
        const host = createNodeHost({
          storageRoot: store,
          network: { allowedPrivateHosts: [`127.0.0.1:${port}`] },
        });
        try {
          await host.allowNetwork({ mcp: true, loopback: false });
          const authPort = createNodeMcpAuthPort(
            {
              writeCredential: (input) => host.writeCredential(input),
              replaceCredential: (input) => host.replaceCredential(input),
              deleteCredential: (input) => host.deleteCredential(input),
            },
            () => 10_000,
            { host, allowedPrivateHosts: [`127.0.0.1:${port}`] },
          );
          const common = {
            clientId: "cid",
            code: "c1",
            codeVerifier: "v".repeat(40),
            redirectUri: "http://127.0.0.1:4321/cb",
            label: "mcp-oauth:corp",
          };
          // Succeeds through Host even with loopback: false because host:port is in allowedPrivateHosts.
          const stowed = await authPort.exchangeToken({ ...common, tokenEndpoint: `${origin}/token` });
          expect(stowed.ref.kind).toBe("credential");
          expect(hits).toBe(1);

          // Same-origin 307 redirect MUST NOT be followed through Host!
          await expectErrorCode(
            () => authPort.exchangeToken({ ...common, tokenEndpoint: `${origin}/redirect` }),
            "MCP_AUTH_FAILED",
          );
          expect(hits).toBe(2);

          // Cloud metadata remains hard-blocked even through Host.
          await expectErrorCode(
            () => authPort.exchangeToken({ ...common, tokenEndpoint: "http://169.254.169.254/latest/meta-data" }),
            "NETWORK_TARGET_DENIED",
          );

          // Direct path with loopback: false denies loopback unless named in allowedPrivateHosts.
          await expectErrorCode(
            () =>
              postOAuthForm(`${origin}/token`, { grant_type: "authorization_code" }, 5_000, undefined, {
                loopback: false,
              }),
            "NETWORK_TARGET_DENIED",
          );
          const directAllowed = await postOAuthForm(
            `${origin}/token`,
            { grant_type: "authorization_code" },
            5_000,
            undefined,
            { loopback: false, allowedPrivateHosts: [`127.0.0.1:${port}`] },
          );
          expect(directAllowed.access_token).toBe("tok-corp-1");
        } finally {
          await host.closeStorage();
        }
      },
    );
  });
});

describe("V-P0-03 tail (TS-21): dangling intermediate symlinks, lstatSync, and changePath preflight/subject", () => {
  it("blocks dangling & escaping intermediate symlinks on read/write and blocks changePath to .env upfront", async () => {
    const rootDir = makeTemp("vp003-root-");
    const outsideDir = makeTemp("vp003-out-");
    const storeDir = makeTemp("vp003-store-");
    writeFileSync(join(rootDir, "src.txt"), "hello\n");
    symlinkSync(join(outsideDir, "missing-dir"), join(rootDir, "dangling_mid"));
    symlinkSync(outsideDir, join(rootDir, "escape_mid"));
    symlinkSync(join(rootDir, "src.txt"), join(rootDir, "leaf_link.txt"));

    const host = createNodeHost({ storageRoot: storeDir });
    try {
      await host.declareSandbox({ posture: "workspace-write" });
      const grant = await host.authorizeRoot({ path: rootDir });

      for (const path of ["dangling_mid/file.txt", "dangling_mid/sub/a.txt", "escape_mid/new.txt"]) {
        await expectErrorCode(() => host.readFile({ rootRef: grant.ref, path }), "ROOT_PATH_DENIED");
        await expectErrorCode(
          () => host.applyPatch({ rootRef: grant.ref, path, baseText: "", baseExists: false, nextText: "x" }),
          "ROOT_PATH_DENIED",
        );
      }
      // Leaf symlink refused on applyPatch (lstatSync / O_NOFOLLOW)
      await expectErrorCode(
        () =>
          host.applyPatch({
            rootRef: grant.ref,
            path: "leaf_link.txt",
            baseText: "hello\n",
            baseExists: true,
            nextText: "hijack\n",
          }),
        "ROOT_PATH_DENIED",
      );

      // Domain preflight rejects .env on canWrite and changePath({ to: ".env" }) before policy/Host.
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [
          { source: "user", effect: "deny", kinds: ["local_write"], match: { what: "path", anySegment: "blocked-dest" } },
          { source: "user", effect: "allow", kinds: ["local_write"] },
        ],
      });
      try {
        const ws = await runtime.workspace.authorize({ path: rootDir });
        expect(runtime.workspace.canWrite(ws.ref, ".env")).toBe(false);
        expect(runtime.workspace.canWrite(ws.ref, ".env.local")).toBe(false);
        expect(runtime.workspace.canWrite(ws.ref, ".env.example")).toBe(true);

        const mutator = runtime.createMutator({ rootRef: ws.ref, mode: "build" });
        const clock = await runtime.readClock();
        await expectErrorCode(() => mutator.changePath({ path: "src.txt", to: ".env" }, clock), "ROOT_PATH_PROTECTED");

        // Policy rule targeting `to` (`anySegment: "blocked-dest"`) matches because `changePath` includes `to` in `effect.subject.segments`.
        await expectErrorCode(
          () => mutator.changePath({ path: "src.txt", to: "blocked-dest/moved.txt" }, clock),
          "EFFECT_NOT_AUTHORIZED",
        );
        expect(readFileSync(join(rootDir, "src.txt"), "utf8")).toBe("hello\n");
        // Positive control: moving to a non-blocked destination succeeds.
        const moved = await mutator.changePath({ path: "src.txt", to: "allowed-dest/moved.txt" }, clock);
        expect(moved.to).toBe("allowed-dest/moved.txt");
        expect(readFileSync(join(rootDir, "allowed-dest", "moved.txt"), "utf8")).toBe("hello\n");
      } finally {
        await runtime.shutdown();
      }
    } finally {
      await host.closeStorage();
    }
  });
});

describe("V-P0-04 (TS-22): NodeStorage AEAD AAD binds (kind, id, version)", () => {
  it("rejects ciphertext swapped across id, kind, or version on both readSecure and observations", async () => {
    const storeDir = makeTemp("aad-node-");
    const host = createNodeHost({ storageRoot: storeDir });
    try {
      await host.storage.commit({
        kind: "secrets",
        id: "rec-a",
        expectedVersion: 0,
        metadata: { ok: true },
        secureBody: new TextEncoder().encode("confidential-body"),
      });
      expect(new TextDecoder().decode(await host.storage.readSecure({ kind: "secrets", id: "rec-a" }))).toBe(
        "confidential-body",
      );

      const db = new DatabaseSync(join(storeDir, "records.sqlite"));
      try {
        const row = db
          .prepare("SELECT envelope FROM records WHERE kind = ? AND id = ?")
          .get("secrets", "rec-a") as { envelope: Uint8Array };
        // 1. Copy into another id
        db.prepare("INSERT INTO records(kind, id, envelope) VALUES(?, ?, ?)").run("secrets", "rec-b", row.envelope);
        // 2. Copy into another kind
        db.prepare("INSERT INTO records(kind, id, envelope) VALUES(?, ?, ?)").run("other", "rec-a", row.envelope);
        // 3. Mutate version 1 -> 2 on rec-a
        const parsed = JSON.parse(Buffer.from(row.envelope).toString("utf8")) as Record<string, unknown>;
        parsed["version"] = 2;
        db.prepare("UPDATE records SET envelope = ? WHERE kind = ? AND id = ?").run(
          Buffer.from(JSON.stringify(parsed), "utf8"),
          "secrets",
          "rec-a",
        );
      } finally {
        db.close();
      }

      await expectErrorCode(
        () => host.storage.readSecure({ kind: "secrets", id: "rec-b" }),
        "STORAGE_ENCRYPTION_UNAVAILABLE",
      );
      await expectErrorCode(
        () => host.storage.readSecure({ kind: "other", id: "rec-a" }),
        "STORAGE_ENCRYPTION_UNAVAILABLE",
      );
      await expectErrorCode(
        () => host.storage.readSecure({ kind: "secrets", id: "rec-a" }),
        "STORAGE_ENCRYPTION_UNAVAILABLE",
      );

      const reader = host.storage.observations?.("secrets");
      expect(reader).toBeDefined();
      const obs = await reader!.capture(["rec-b"]);
      expect(() => obs.readSecure("rec-b")).toThrow(/authenticate/);
    } finally {
      await host.closeStorage();
    }
  });
});

describe("V-P0-05 + RT-NEW-01 (TS-23): fresh root handle + stable durableKey, cross-process changePath leases, and atomic node-lease serialization", () => {
  it("issues fresh handles (preventing posture overwrite) with stable durableKey across restarts/Hosts, leases changePath across processes, and serializes stale-lease races", async () => {
    const rootDir = makeTemp("stable-root-");
    const sharedStore = makeTemp("stable-store-shared-");
    writeFileSync(join(rootDir, "a.txt"), "A\n");
    writeFileSync(join(rootDir, "b.txt"), "B\n");

    const hostA = createNodeHost({ storageRoot: sharedStore });
    const hostB = createNodeHost({ storageRoot: sharedStore });
    try {
      const grantA = await hostA.authorizeRoot({ path: rootDir });
      const caseAlias = join(dirname(rootDir), basename(rootDir).toUpperCase());
      const grantB = await hostB.authorizeRoot({ path: existsSync(caseAlias) ? caseAlias : rootDir });
      // Fresh capability handles never collide or resurrect across restarts.
      expect(grantA.ref.id).not.toBe(grantB.ref.id);
      // Durable keys match deterministically across processes & restarts.
      expect(grantA.durableKey).toBe(grantB.durableKey);
      expect(grantA.durableKey).toMatch(/^root-[0-9a-f]{32}$/);

      const explicit = await hostA.authorizeRoot({ path: rootDir, id: "custom-root.1" });
      expect(explicit.ref.id).not.toBe(grantA.ref.id);
      expect(explicit.durableKey).toBe("custom-root.1");
      await expectErrorCode(() => hostA.authorizeRoot({ path: rootDir, id: "../bad" }), "RUNTIME_OPTIONS_INVALID");

      const mem = createMemoryHost();
      const memExplicit = await mem.authorizeRoot({ path: "/proj", id: "mem-root-1" });
      const memAuto = await mem.authorizeRoot({ path: "/proj" });
      const memRestarted = await createMemoryHost().authorizeRoot({ path: "/proj" });
      expect(new Set([memAuto.ref.id, memExplicit.ref.id, memRestarted.ref.id]).size).toBe(3);
      expect(memExplicit.durableKey).toBe("mem-root-1");
      expect(memAuto.durableKey).toBeDefined();
      expect(memRestarted.durableKey).toBe(memAuto.durableKey);
      expect(memExplicit.leaseKey).toBe(memAuto.leaseKey);
      expect((await mem.authorizeRoot({ path: "/other" })).leaseKey).not.toBe(memAuto.leaseKey);

      // Double authorize on the SAME runtime with read-only then workspace-write must NEVER overwrite read-only posture!
      const runtime = await createRuntime({
        app: APP,
        host: hostA,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
      });
      try {
        const readOnlyWs = await runtime.workspace.authorize({ path: rootDir, posture: "read-only" });
        const writableWs = await runtime.workspace.adopt(explicit, { posture: "workspace-write" });
        expect(readOnlyWs.ref.id).not.toBe(writableWs.ref.id);
        expect(readOnlyWs.durableKey).not.toBe(writableWs.durableKey);
        expect(writableWs.leaseKey).toBe(grantB.leaseKey);
        expect(runtime.workspace.canWrite(readOnlyWs.ref, "a.txt")).toBe(false);
        expect(runtime.workspace.canWrite(writableWs.ref, "a.txt")).toBe(true);

        // Host B's default grant and Host A's explicit permission id must share the write queue.
        const mutator = runtime.createMutator({ rootRef: writableWs.ref, mode: "build" });
        const plan = await mutator.preparePatch({ path: "dest.txt", nextText: "patch\n" });
        const heldDest = await hostB.acquireLease({ resource: `patch:${grantB.leaseKey}:dest.txt`, ttlMs: 10_000 });
        try {
          await expectErrorCode(() => mutator.applyPatch(plan, { wallTimeMs: 1000, monotonicMs: 1000 }), "LEASE_HELD");
          await expectErrorCode(
            () => mutator.changePath({ path: "a.txt", to: "dest.txt" }, { wallTimeMs: 1000, monotonicMs: 1000 }),
            "LEASE_HELD",
          );
        } finally {
          await hostB.releaseLease(heldDest.id);
        }
        const moved = await mutator.changePath(
          { path: "a.txt", to: "dest.txt" },
          { wallTimeMs: 1001, monotonicMs: 1001 },
        );
        expect(moved.to).toBe("dest.txt");
        expect(readFileSync(join(rootDir, "dest.txt"), "utf8")).toBe("A\n");
      } finally {
        await runtime.shutdown();
      }
    } finally {
      await hostA.closeStorage();
      await hostB.closeStorage();
    }

    // An expired holder cannot release the winning replacement lease.
    const leaseDir = makeTemp("lease-race-");
    let now = 1_000;
    const holder1 = createNodeLeases({ directory: leaseDir, holder: "proc-1", now: () => now });
    const holder2 = createNodeLeases({ directory: leaseDir, holder: "proc-2", now: () => now });
    const first = await holder1.acquire("patch:r:file.ts", 500);
    now = 2_000; // expired!
    const [r1, r2] = await Promise.allSettled([
      holder1.acquire("patch:r:file.ts", 5_000),
      holder2.acquire("patch:r:file.ts", 5_000),
    ]);
    const won = [r1, r2].filter((r) => r.status === "fulfilled");
    const lost = [r1, r2].filter((r) => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    // Original expired lease release MUST NOT delete the new winner's lease!
    await holder1.release(first.id);
    const active = await holder1.list();
    expect(active).toHaveLength(1);
    expect(active[0]?.expired).toBe(false);
  });

  it("RT-NEW-01: persistent path permissions in PermissionPort survive restart via stable durableKey while ref.id stays fresh", async () => {
    const rootDir = makeTemp("rt-new-01-root-");
    const storeDir = makeTemp("rt-new-01-store-");
    writeFileSync(join(rootDir, "note.txt"), "v0\n");

    const grantedByRoot = new Map<string, { readonly grantId: string; readonly coverage: PermissionCoverage }[]>();
    const checkedRootIds: (string | undefined)[] = [];
    let grantSeq = 0;
    const port: PermissionPort = {
      check(request) {
        if (request.target.what !== "path") return undefined;
        checkedRootIds.push(request.target.rootId);
        const held = request.target.rootId === undefined ? undefined : grantedByRoot.get(request.target.rootId);
        if (held !== undefined && held.length > 0) {
          return {
            outcome: "candidates",
            candidates: held.map((one) => ({
              grantId: one.grantId,
              via: "persistent_grant" as const,
              coverage: one.coverage,
            })),
          };
        }
        return undefined;
      },
      recordGrant(grant) {
        const grantId = `grant-${++grantSeq}`;
        if (grant.target.what === "path" && grant.target.rootId !== undefined) {
          const list = grantedByRoot.get(grant.target.rootId) ?? [];
          list.push({ grantId, coverage: grant.coverage });
          grantedByRoot.set(grant.target.rootId, list);
        }
        return { grantId };
      },
      onRevoked() {
        return () => undefined;
      },
    };

    let callNum = 0;
    await withLoopbackServer(
      (_req, res) => {
        callNum += 1;
        res.writeHead(200, { "content-type": "text/event-stream" });
        if (callNum % 2 === 1) {
          const args = JSON.stringify({ path: "created.txt", text: `run-${callNum}\n` });
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `tc-${callNum}`, type: "function", function: { name: "write", arguments: args } }] }, finish_reason: null }] })}\n\n`,
          );
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] })}\n\n`);
        }
        res.end("data: [DONE]\n\n");
      },
      async (origin) => {
        const bootAndRun = async (idempotencyKey: string, approveIfAsked: boolean) => {
          const host = createNodeHost({ storageRoot: storeDir });
          const runtime = await createRuntime({
            app: APP,
            host,
            preset: "local-agent",
            network: { model: true, loopback: true },
            posture: { sandbox: "workspace-write" },
            rules: [{ source: "user", effect: "ask", match: { what: "path" } }],
            permissions: { port, identity: { scope: "workspace", principal: "user-1" } },
          });
          try {
            const ws = await runtime.workspace.authorize({ path: rootDir });
            const cred = await runtime.credentials.write({
              label: "openai",
              secret: { plaintext: new TextEncoder().encode("sk-rt-new-01") },
            });
            const session = await runtime.sessions.create();
            let prompted = 0;
            const started = await runtime.startAgentRun({
              session,
              rootRef: ws.ref,
              identity: { scope: "workspace", principal: "user-1" },
              start: {
                protocol: "openai-compatible",
                endpoint: `${origin}/v1/chat/completions`,
                model: "m",
                credentialRef: cred.ref,
                messages: [{ role: "user", text: "write created.txt" }],
              },
              agent: {
                idempotencyKey,
                mode: "build",
                toolNames: ["write"],
              },
            });
            await new Promise<void>((resolve, reject) => {
              let done = false;
              const answered = new Set<string>();
              const answerOpen = () => {
                if (done) return;
                for (const pending of runtime.effects.pendings.openOf(session.ref.id)) {
                  if (pending.state !== "open" || answered.has(pending.ref.id)) continue;
                  answered.add(pending.ref.id);
                  prompted += 1;
                  void runtime.readClock().then((now) =>
                    runtime.effects.pendings.answer(
                      pending.ref,
                      approveIfAsked
                        ? { kind: "effect-approval", answer: "allow", remember: { scope: "user" } }
                        : { kind: "effect-approval", answer: "deny" },
                      now,
                    ),
                  );
                }
              };
              const unsubPending = runtime.effects.pendings.subscribe(answerOpen);
              const finish = (err?: Error) => {
                if (done) return;
                done = true;
                unsubPending();
                unsub();
                if (err) reject(err);
                else resolve();
              };
              const unsub = started.run.subscribe((ev) => {
                if (ev.type === "completed") finish();
                else if (ev.type === "failed" || ev.type === "cancelled") finish(new Error(ev.type));
              });
              answerOpen();
            });
            return { refId: ws.ref.id, durableKey: ws.durableKey, prompted };
          } finally {
            await runtime.shutdown();
            await host.closeStorage();
          }
        };

        const run1 = await bootAndRun("rt-new-01-a", true);
        expect(run1.prompted).toBe(1);
        expect(run1.durableKey).toMatch(/^root-[0-9a-f]{32}$/);
        expect(readFileSync(join(rootDir, "created.txt"), "utf8")).toBe("run-1\n");

        // Remove file so run 2 creates it again after a full restart; must NOT re-prompt!
        rmSync(join(rootDir, "created.txt"), { force: true });
        const run2 = await bootAndRun("rt-new-01-b", false);
        expect(run2.refId).not.toBe(run1.refId);
        expect(run2.durableKey).toBe(run1.durableKey);
        expect(run2.prompted).toBe(0);
        expect(readFileSync(join(rootDir, "created.txt"), "utf8")).toBe("run-3\n");
        expect(checkedRootIds.length).toBeGreaterThanOrEqual(2);
        expect(checkedRootIds.every((id) => id === run1.durableKey)).toBe(true);
      },
    );
  }, 20_000);
});

describe("V-P1-06 (TS-24): MCP tools/list multi-page pagination (HTTP, stdio, refreshMcp)", () => {
  it("collects tools across multiple pages on HTTP and stdio and bounds infinite cursor loops", async () => {
    const pages: Record<string, { tools: { name: string; description: string; inputSchema: Record<string, unknown> }[]; nextCursor?: string }> = {
      "": {
        tools: [{ name: "tool_p1", description: "page 1", inputSchema: { type: "object" } }],
        nextCursor: "c2",
      },
      c2: {
        tools: [{ name: "tool_p2", description: "page 2", inputSchema: { type: "object" } }],
        nextCursor: "c3",
      },
      c3: {
        tools: [{ name: "tool_p3", description: "page 3", inputSchema: { type: "object" } }],
      },
    };
    let infiniteMode = false;
    let infiniteSeq = 0;

    await withLoopbackServer(
      (req, res) => {
        let raw = "";
        req.on("data", (chunk: Buffer | string) => {
          raw += chunk;
        });
        req.on("end", () => {
          if (req.method === "DELETE") {
            res.writeHead(200).end();
            return;
          }
          const msg = JSON.parse(raw) as { id?: number; method: string; params?: { cursor?: string } };
          if (msg.method === "initialize") {
            res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s-page" });
            res.end(
              JSON.stringify({
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  protocolVersion: "2025-11-25",
                  serverInfo: { name: "paged-http" },
                  capabilities: { tools: {} },
                },
              }),
            );
            return;
          }
          if (msg.method === "notifications/initialized") {
            res.writeHead(202).end();
            return;
          }
          if (msg.method === "tools/list") {
            const cursor = msg.params?.cursor ?? "";
            const page = infiniteMode
              ? {
                  tools: [{ name: `inf_${++infiniteSeq}`, description: "inf", inputSchema: { type: "object" } }],
                  nextCursor: `next-${infiniteSeq}`,
                }
              : (pages[cursor] ?? { tools: [] });
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: page }));
            return;
          }
          res.writeHead(404).end();
        });
      },
      async (origin) => {
        const store = makeTemp("mcp-page-http-");
        const host = createNodeHost({ storageRoot: store });
        try {
          await host.allowNetwork({ mcp: true, loopback: true });
          const session = await openMcpHttp({
            port: host,
            spec: { endpoint: `${origin}/mcp` },
            clientName: "test",
          });
          try {
            expect(session.tools.map((t) => t.name)).toEqual(["tool_p1", "tool_p2", "tool_p3"]);
          } finally {
            await session.close();
          }

          // Runtime connectMcp + refreshMcp also paginate all pages!
          const runtime = await createRuntime({
            app: APP,
            host,
            preset: "local-agent",
            network: { mcp: true, loopback: true },
          });
          try {
            const conn = runtime.mcp.add({ id: "paged", transport: "http", label: "Paged", protocolMajor: 1 });
            const connected = await runtime.connectMcp({
              ref: conn.ref,
              transport: { kind: "http", endpoint: `${origin}/mcp` },
            });
            expect(connected.tools.map((t) => t.name)).toEqual(["tool_p1", "tool_p2", "tool_p3"]);

            pages["c3"] = {
              tools: [
                { name: "tool_p3", description: "page 3", inputSchema: { type: "object" } },
                { name: "tool_p4", description: "page 3 extra", inputSchema: { type: "object" } },
              ],
            };
            const refreshed = await runtime.refreshMcp({ ref: conn.ref });
            expect(refreshed.tools.map((t) => t.name)).toEqual(["tool_p1", "tool_p2", "tool_p3", "tool_p4"]);
            await runtime.disconnectMcp(conn.ref);
          } finally {
            await runtime.shutdown();
          }

          // Infinite cursor server is bounded by maxListPages!
          infiniteMode = true;
          infiniteSeq = 0;
          const bounded = await openMcpHttp({
            port: host,
            spec: { endpoint: `${origin}/mcp`, maxListPages: 2 },
            clientName: "test",
          });
          try {
            expect(bounded.tools).toHaveLength(2);
          } finally {
            await bounded.close();
          }
        } finally {
          await host.closeStorage();
        }
      },
    );

    // Stdio multi-page pagination
    const stdioDir = makeTemp("mcp-page-stdio-");
    const storeStdio = makeTemp("mcp-page-stdio-store-");
    const serverScript = join(stdioDir, "paged-stdio.mjs");
    writeFileSync(
      serverScript,
      `
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-11-25", serverInfo: { name: "paged-stdio" }, capabilities: { tools: {} } } }) + "\\n");
  } else if (msg.method === "tools/list") {
    const cursor = msg.params?.cursor;
    const result = cursor === "p2"
      ? { tools: [{ name: "stdio_t2", description: "p2", inputSchema: { type: "object" } }] }
      : { tools: [{ name: "stdio_t1", description: "p1", inputSchema: { type: "object" } }], nextCursor: "p2" };
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\\n");
  }
});
`,
    );
    const host = createNodeHost({ storageRoot: storeStdio });
    try {
      await host.declareSandbox({ posture: "workspace-write" });
      const root = await host.authorizeRoot({ path: stdioDir });
      const session = await openMcpStdio({
        port: host,
        now: async () => Date.now(),
        spec: {
          rootRef: root.ref,
          executable: "node",
          argv: ["paged-stdio.mjs"],
          envAllowlist: ["PATH"],
        },
        clientName: "test",
      });
      try {
        expect(session.tools.map((t) => t.name)).toEqual(["stdio_t1", "stdio_t2"]);
      } finally {
        await session.close();
      }
    } finally {
      await host.closeStorage();
    }
  }, 20_000);
});

describe("TS-07 + HS-20 + HS-09 + V-P1-08 + V-P1-07: channel separation, process drain, and bounded watch timer", () => {
  it("HS-20 enforces model vs mcp credential channel separation on NodeHost", async () => {
    await withLoopbackServer(
      (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
      },
      async (origin) => {
        const host = createNodeHost({ storageRoot: makeTemp("hs20-node-") });
        try {
          await host.allowNetwork({ model: true, mcp: true, loopback: true });
          const modelCred = await host.writeCredential({
            label: "openai-main",
            secret: { plaintext: new TextEncoder().encode("sk-model-1") },
          });
          const mcpCred = await host.writeCredential({
            label: "mcp-oauth:srv-1",
            secret: { plaintext: new TextEncoder().encode("mcp-token-1") },
          });

          // Same-channel allowed
          await expect(
            host.prepareModelNetwork({
              channel: "model",
              endpoint: `${origin}/v1`,
              credentialRef: modelCred.ref,
              body: new TextEncoder().encode("{}"),
              timeoutMs: 3000,
              authScheme: "bearer",
            }),
          ).resolves.toBeDefined();
          await expect(
            host.prepareModelNetwork({
              channel: "mcp",
              endpoint: `${origin}/mcp`,
              credentialRef: mcpCred.ref,
              body: new TextEncoder().encode("{}"),
              timeoutMs: 3000,
              authScheme: "bearer",
            }),
          ).resolves.toBeDefined();

          // Cross-channel rejected
          await expectErrorCode(
            () =>
              host.prepareModelNetwork({
                channel: "mcp",
                endpoint: `${origin}/mcp`,
                credentialRef: modelCred.ref,
                body: new TextEncoder().encode("{}"),
                timeoutMs: 3000,
                authScheme: "bearer",
              }),
            "MODEL_NETWORK_FAILED",
          );
          await expectErrorCode(
            () =>
              host.prepareModelNetwork({
                channel: "model",
                endpoint: `${origin}/v1`,
                credentialRef: mcpCred.ref,
                body: new TextEncoder().encode("{}"),
                timeoutMs: 3000,
                authScheme: "bearer",
              }),
            "MODEL_NETWORK_FAILED",
          );
        } finally {
          await host.closeStorage();
        }
      },
    );
  });

  it("HS-09 & V-P1-08: foreground reap clears pid and closeInteractive waits for pipe drain before done", async () => {
    const dir = makeTemp("proc-node-");
    const host = createNodeHost({ storageRoot: makeTemp("proc-store-") });
    try {
      await host.declareSandbox({ posture: "workspace-write" });
      const root = await host.authorizeRoot({ path: dir });

      const fg = await host.runCommand({
        rootRef: root.ref,
        executable: "echo",
        argv: ["hs09-ok"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
        commandId: "fg-hs09-node",
      });
      expect(fg.exitCode).toBe(0);
      expect(fg.stdout.trim()).toBe("hs09-ok");
      expect(await host.cancelCommand("fg-hs09-node")).toBe(false);

      const { sessionId } = await host.openInteractive({
        rootRef: root.ref,
        executable: "sh",
        argv: ["-c", "printf 'DRAIN_MARKER\\n'; sleep 30"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
      });
      let cursor = 0;
      let saw = "";
      for (let i = 0; i < 40 && !saw.includes("DRAIN_MARKER"); i += 1) {
        const page = await host.readInteractive({ sessionId, cursor, waitMs: 50 });
        saw += page.stdout;
        cursor = page.cursor;
      }
      expect(saw).toContain("DRAIN_MARKER");
      await host.closeInteractive(sessionId);
      const last = await host.readInteractive({ sessionId, cursor });
      expect(last.done).toBe(true);
    } finally {
      await host.closeStorage();
    }
  });

  it("V-P1-07: watchRoot uses armBoundedTimeout so coalesceMs > 2^31-1 does not fire immediately", async () => {
    const dir = makeTemp("watch-bound-");
    mkdirSync(dir, { recursive: true });
    const events: string[] = [];
    const watch = watchRoot({
      absolute: dir,
      coalesceMs: 3_000_000_000,
      onChange: (ev) => events.push(ev.path),
    });
    try {
      writeFileSync(join(dir, "touched.txt"), "1");
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(events).toEqual([]);
    } finally {
      await watch.close();
    }
  });
});
