import { createDeliveryBox } from "../src/delivery/core/index.js";
import { deliveryOwner, effectOwner, openForInspection } from "./support/storage-inspection.js";
import {
  createBackgroundRegistry,
  createLocalQueue,
  type StoredTask,
  type TaskRowStore,
} from "../src/orchestration/core/index.js";
import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  createCharacterRegistry,
  createNotifier,
  createSkillRegistry,
  discoverSkills,
  redactMcpError,
  scanPackage,
  type AuditEntry,
  type DomainRegistrar,
  type ElicitReply,
  type ElicitRequest,
  type PluginManifest,
  type PrologueError,
  type ScenarioPack,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { runRecipe } from "../src/skill/core/index.js";
import { createGitSkillFetcher } from "../src/skill/plugin/git.js";
import {
  createMcpResourcePages,
  readCallback,
  startAuthorization,
  type McpSnapshot,
} from "../src/mcp/core/index.js";
import { redactMcpText } from "../src/mcp/core/invoke.js";
import { createNodeMcpAuthPort } from "../src/mcp/plugin/oauth-node.js";
import { openMcpStdio, type McpProcessPort } from "../src/mcp/plugin/stdio.js";
import { resolveModuleConfig } from "../src/composition/core/config.js";
import { assembleAudit } from "../src/composition/core/assemble-integrations.js";
import { createPluginInstaller } from "../src/plugin/core/index.js";
import {
  createParkedRuns,
  createRunBoard,
  createSubagentRegistry,
  createWaitOwner,
  parkWaitingRuns,
  watchSubagentAuthority,
  type BackgroundRowStore,
  type StoredBackgroundTask,
  type StoredWait,
  type WaitRowStore,
} from "../src/orchestration/core/index.js";
import { lookOnce } from "../src/orchestration/core/external-checks.js";
import { createPatternExecutor } from "../src/host/plugin/pattern-runner.js";
import { releaseSessionPackBinding } from "../src/scenario-pack/core/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import type { EnvelopeRowStore, StoredEnvelope } from "../src/delivery/core/index.js";
import type { BackgroundOutput, PrologueHost } from "../src/host/core/index.js";
import type { Run } from "../src/session/core/index.js";

const APP = { appId: "prologue.audit", appVersion: "0.1.0" };

function expectErrorCode(go: () => unknown, code: string): PrologueError {
  try {
    go();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Expected PrologueError(${code})`);
}

async function expectAsyncErrorCode(go: () => Promise<unknown>, code: string): Promise<PrologueError> {
  try {
    await go();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code).toBe(code);
    return err;
  }
  throw new Error(`Expected async PrologueError(${code})`);
}

describe("P0-06: skill/core/recipe.ts rethrows reconcile/cancel & redacts failure why", () => {
  const recipe = {
    steps: [{ id: "step-1", tool: "deploy", args: { env: "prod" } }],
  };

  it("rethrows EFFECT_RECONCILE_REQUIRED instead of wrapping in a failed RecipeRun", async () => {
    const err = await expectAsyncErrorCode(
      () =>
        runRecipe({
          recipe,
          allowed: ["deploy"],
          run: async () => {
            throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "External deploy outcome unknown.");
          },
        }),
      "EFFECT_RECONCILE_REQUIRED",
    );
    expect(err.safeMessage).toContain("unknown");
  });

  it("rethrows CANCELLED instead of wrapping in a failed RecipeRun", async () => {
    await expectAsyncErrorCode(
      () =>
        runRecipe({
          recipe,
          allowed: ["deploy"],
          run: async () => {
            throw createPrologueError("CANCELLED", "Stopped by user.");
          },
        }),
      "CANCELLED",
    );
  });

  it("redacts secrets and raw filesystem paths in non-fatal step failure why", async () => {
    const receipt = await runRecipe({
      recipe,
      allowed: ["deploy"],
      run: async () => {
        throw new Error(
          "failed with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklm at /Users/alice/.ssh/id_rsa",
        );
      },
    });
    expect(receipt.state).toBe("failed");
    const first = receipt.steps[0];
    expect(first?.state).toBe("failed");
    if (first?.state === "failed") {
      expect(first.why).not.toContain("eyJhbGciOiJIUzI1NiJ9");
      expect(first.why).not.toContain("/Users/alice");
      expect(first.why).toContain("[redacted]");
      expect(first.why).toContain("[redacted-path]");
    }
  });
});

describe("P0-08: redaction & bounded exporter (MCP invoke, git skill fetcher, audit exporter)", () => {
  it("redactMcpText / redactMcpError strips Bearer, JWT, PEM, AWS, GitHub, URL creds, paths, custom tokens, and stacks before slicing", () => {
    const padding = "x".repeat(480);
    const sample = [
      "Header Bearer supersecretvalue123",
      "AWS AKIAIOSFODNN7EXAMPLE",
      "GH ghp_1234567890abcdefghij123456",
      "URL https://alice:hunter2@git.example.com/repo",
      "Path /Users/bob/secret/file.txt",
      "Custom token_abcdefgh12345",
      "    at internalFn (/Users/bob/app.ts:12:3)",
      padding,
      "Tail github_pat_11ABCDEFGH0123456789_abcdefghijklmnop",
    ].join("\n");
    const redactedText = redactMcpText(sample);
    expect(redactedText).not.toContain("supersecretvalue123");
    expect(redactedText).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(redactedText).not.toContain("ghp_1234567890");
    expect(redactedText).not.toContain("hunter2");
    expect(redactedText).not.toContain("/Users/bob");
    expect(redactedText).not.toContain("token_abcdefgh12345");
    expect(redactedText).not.toContain("at internalFn");
    expect(redactedText).not.toContain("github_pat_11ABCDEFGH");

    const redactedErr = redactMcpError(sample);
    expect(redactedErr.length).toBeLessThanOrEqual(500);
    expect(redactedErr).not.toContain("supersecretvalue123");
    expect(redactedErr).not.toContain("github_pat_11ABCDEFGH");

    const fromErr = redactMcpError(
      new Error("-----BEGIN RSA PRIVATE KEY-----\nabcdef123456\n-----END RSA PRIVATE KEY----- at /etc/passwd"),
    );
    expect(fromErr).not.toContain("BEGIN RSA PRIVATE KEY");
    expect(fromErr).not.toContain("/etc/passwd");
  });

  it("createGitSkillFetcher redacts stderr secrets/paths and handles repeated short-SHA fetches cleanly", async () => {
    const calls: { readonly argv: readonly string[]; readonly cwd: string }[] = [];
    let mode: "fail-stderr" | "short-sha" = "fail-stderr";
    const fetcher = createGitSkillFetcher({
      workRoot: mintRef("authorized-root", "root-1"),
      stagingDir: ".stage",
      egress: { resolveHost: async () => ["93.184.216.34"] },
      port: {
        async runCommand(req) {
          calls.push({ argv: req.argv, cwd: req.cwd });
          if (mode === "fail-stderr" && req.argv.includes("fetch")) {
            return {
              exitCode: 128,
              stdout: "",
              stderr: "fatal: unable to access 'https://bot:ghp_1234567890abcdefghij123456@example.com/r.git' in /Users/dev/repo",
              timedOut: false,
            };
          }
          if (mode === "short-sha") {
            const cmdIndex = req.argv.findIndex((arg) => arg === "fetch" || arg === "remote");
            const sub = cmdIndex >= 0 ? req.argv[cmdIndex] : "";
            if (sub === "fetch" && req.argv.includes("--depth")) {
              return {
                exitCode: 128,
                stdout: "",
                stderr: "server does not allow request for unadvertised object",
                timedOut: false,
              };
            }
            if (sub === "remote" && req.argv.includes("set-url")) {
              const hadAdd = calls.some((c) => c.argv.includes("add"));
              return { exitCode: hadAdd ? 0 : 2, stdout: "", stderr: hadAdd ? "" : "No such remote 'source'", timedOut: false };
            }
          }
          return { exitCode: 0, stdout: "", stderr: "", timedOut: false };
        },
        async listDir() {
          return { entries: [{ name: "SKILL.md", path: ".stage/SKILL.md", kind: "file" }] };
        },
        async readFile(req) {
          return { path: req.path, text: "# Skill\n" };
        },
      },
    });

    const err = await expectAsyncErrorCode(
      () => fetcher({ kind: "git", repository: "https://example.com/r.git", commit: "main" }, { maxFiles: 10, maxBytes: 10_000 }),
      "SKILL_FETCH_FAILED",
    );
    expect(err.safeMessage).not.toContain("ghp_1234567890");
    expect(err.safeMessage).not.toContain("/Users/dev/repo");
    expect(err.safeMessage).toContain("[redacted]");

    mode = "short-sha";
    const first = await fetcher(
      { kind: "git", repository: "https://example.com/r.git", commit: "abc1234" },
      { maxFiles: 10, maxBytes: 10_000 },
    );
    const second = await fetcher(
      { kind: "git", repository: "https://example.com/r.git", commit: "def5678" },
      { maxFiles: 10, maxBytes: 10_000 },
    );
    expect(first.files).toHaveLength(1);
    expect(second.files).toHaveLength(1);
    expect(calls.filter((c) => c.argv.includes("clean")).length).toBeGreaterThanOrEqual(4);
    expect(calls.filter((c) => c.argv.includes("--work-tree=.stage/.git") && c.argv.includes("clean")).length).toBeGreaterThanOrEqual(2);
    expect(calls.filter((c) => c.argv.includes("add") && c.argv.includes("source")).length).toBeGreaterThanOrEqual(2);
  });

  it("audit exporter failures redact secrets/paths and bound ledgerFailures and exportQueue", async () => {
    const recorded: AuditEntry[] = [];
    const ledgerFailures: AuditEntry[] = [];
    const host = createMemoryHost();
    const failingExporter = {
      export: async () => {
        throw new Error("export failed Bearer secret_abc123456789 at /Users/admin/vault.db");
      },
    };
    const probeRuntime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      slots: { exporter: { impl: failingExporter } },
    });
    const assembly = probeRuntime.assembly;
    await probeRuntime.shutdown();

    const audited = assembleAudit({
      assembly,
      input: {
        app: APP,
        host,
        audit: { record: (entry) => recorded.push(entry) },
        slots: { exporter: { impl: failingExporter } },
      },
      ledgerFailures,
      runtimeConfig: resolveModuleConfig(),
    });

    for (let i = 0; i < 270; i += 1) {
      audited.exportAudit({ seq: i + 1, kind: "effect-reconciled", detail: `call-${i}` });
      await audited.flushExports();
    }
    const failed = recorded.filter((e) => e.kind === "exporter-failed");
    expect(failed.length).toBe(270);
    for (const entry of failed) {
      expect(entry.detail ?? "").not.toContain("secret_abc123456789");
      expect(entry.detail ?? "").not.toContain("/Users/admin/vault.db");
      expect(entry.detail ?? "").toContain("[redacted]");
      expect(entry.detail ?? "").toContain("[redacted-path]");
    }
    expect(ledgerFailures.length).toBe(256);
  });
});

describe("P0-11: MCP OAuth authorizationEndpoint validation, SSRF, bounded body, redaction", () => {
  it("startAuthorization rejects dangerous schemes, non-loopback http, and embedded credentials", () => {
    let seq = 0;
    const base = {
      connectionId: "conn-1",
      clientId: "cid",
      redirectUri: "http://127.0.0.1:4321/cb",
      scopes: ["read"],
      randomToken: () => `${"r".repeat(36)}${++seq}`,
      sha256Base64Url: (text: string) => `h-${text.slice(0, 10)}`,
    };
    expectErrorCode(() => startAuthorization({ ...base, authorizationEndpoint: "javascript:alert(1)" }), "MCP_AUTH_FAILED");
    expectErrorCode(() => startAuthorization({ ...base, authorizationEndpoint: "file:///etc/passwd" }), "MCP_AUTH_FAILED");
    expectErrorCode(() => startAuthorization({ ...base, authorizationEndpoint: "data:text/html,<h1>x</h1>" }), "MCP_AUTH_FAILED");
    expectErrorCode(
      () => startAuthorization({ ...base, authorizationEndpoint: "https://u:p@auth.example.com/authorize" }),
      "MCP_AUTH_FAILED",
    );
    expect(
      startAuthorization({ ...base, authorizationEndpoint: "https://auth.example.com/authorize" }).authorizeUrl,
    ).toContain("https://auth.example.com/authorize");
    expect(
      startAuthorization({ ...base, authorizationEndpoint: "http://auth.example.com/authorize" }).authorizeUrl,
    ).toContain("http://auth.example.com/authorize");
    expect(
      startAuthorization({ ...base, authorizationEndpoint: "http://127.0.0.1:9999/authorize" }).authorizeUrl,
    ).toContain("http://127.0.0.1:9999/authorize");
  });

  it("readCallback redacts secrets/paths and truncates external error_description", () => {
    const attempt = startAuthorization({
      connectionId: "conn-1",
      authorizationEndpoint: "https://auth.example.com/authorize",
      clientId: "cid",
      redirectUri: "http://127.0.0.1:4321/cb",
      scopes: ["read"],
      randomToken: () => "token-value-123456789012345678901234567890",
      sha256Base64Url: (text: string) => `h-${text.slice(0, 10)}`,
    });
    const err = expectErrorCode(
      () =>
        readCallback(attempt, {
          state: attempt.state,
          error: "access_denied",
          error_description: `Bearer supersecret9999 /Users/alice/key.pem ${"z".repeat(500)}`,
        }),
      "MCP_AUTH_FAILED",
    );
    expect(err.safeMessage).not.toContain("supersecret9999");
    expect(err.safeMessage).not.toContain("/Users/alice/key.pem");
    expect(err.safeMessage.length).toBeLessThan(500);
  });

  it("createNodeMcpAuthPort blocks cloud metadata & private IP token endpoints, bounds response size, and redacts errors", async () => {
    const port = createNodeMcpAuthPort(
      {
        async writeCredential() {
          return { ref: mintRef("credential", "c1"), version: 1 };
        },
        async replaceCredential({ ref }) {
          return { ref, version: 2 };
        },
        async deleteCredential({ ref }) {
          return { ref, destroyed: true };
        },
      },
      () => 1_000,
    );

    const common = {
      clientId: "cid",
      code: "code",
      codeVerifier: "verifier",
      redirectUri: "http://127.0.0.1:4321/cb",
      label: "mcp-oauth",
    };
    await expectAsyncErrorCode(
      () => port.exchangeToken({ ...common, tokenEndpoint: "http://169.254.169.254/latest/meta-data" }),
      "NETWORK_TARGET_DENIED",
    );
    await expectAsyncErrorCode(
      () => port.exchangeToken({ ...common, tokenEndpoint: "https://10.0.0.1/oauth/token" }),
      "NETWORK_TARGET_DENIED",
    );
    await expectAsyncErrorCode(
      () => port.exchangeToken({ ...common, tokenEndpoint: "http://auth.example.com/oauth/token" }),
      "NETWORK_TARGET_DENIED",
    );

    let mode: "oversized" | "error" = "oversized";
    const server = createServer((_req, res) => {
      if (mode === "oversized") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ access_token: "x".repeat(300_000) }));
      } else {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: "invalid_grant",
            error_description: `Bearer leak_token_987654 /Users/ops/secret.env ${"q".repeat(400)}`,
          }),
        );
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const portNum = typeof address === "object" && address !== null ? address.port : 0;
    const tokenEndpoint = `http://127.0.0.1:${portNum}/token`;
    try {
      const oversizeErr = await expectAsyncErrorCode(
        () => port.exchangeToken({ ...common, tokenEndpoint }),
        "MCP_AUTH_FAILED",
      );
      expect(oversizeErr.safeMessage).toContain("exceeded");

      mode = "error";
      const oauthErr = await expectAsyncErrorCode(
        () => port.exchangeToken({ ...common, tokenEndpoint }),
        "MCP_AUTH_FAILED",
      );
      expect(oauthErr.safeMessage).not.toContain("leak_token_987654");
      expect(oauthErr.safeMessage).not.toContain("/Users/ops/secret.env");
      expect(oauthErr.safeMessage.length).toBeLessThan(500);

      // Guardrail #3: loopback: false blocks loopback unless explicitly listed in allowedPrivateHosts;
      // explicit allowedPrivateHosts permits enterprise/loopback host:port while cloud metadata remains hard-blocked.
      const noLoopbackPort = createNodeMcpAuthPort(
        {
          async writeCredential() { return { ref: mintRef("credential", "c2"), version: 1 }; },
          async replaceCredential({ ref }) { return { ref, version: 2 }; },
          async deleteCredential({ ref }) { return { ref, destroyed: true }; },
        },
        () => 1_000,
        { loopback: false },
      );
      await expectAsyncErrorCode(
        () => noLoopbackPort.exchangeToken({ ...common, tokenEndpoint }),
        "NETWORK_TARGET_DENIED",
      );

      const allowedPort = createNodeMcpAuthPort(
        {
          async writeCredential() { return { ref: mintRef("credential", "c3"), version: 1 }; },
          async replaceCredential({ ref }) { return { ref, version: 2 }; },
          async deleteCredential({ ref }) { return { ref, destroyed: true }; },
        },
        () => 1_000,
        { loopback: false, allowedPrivateHosts: [`127.0.0.1:${portNum}`, "169.254.169.254"] },
      );
      await expectAsyncErrorCode(
        () => allowedPort.exchangeToken({ ...common, tokenEndpoint: "http://169.254.169.254/latest/meta-data" }),
        "NETWORK_TARGET_DENIED",
      );
      // Named host:port reaches the server even with loopback: false (gets 400 invalid_grant -> MCP_AUTH_FAILED, not NETWORK_TARGET_DENIED).
      await expectAsyncErrorCode(
        () => allowedPort.exchangeToken({ ...common, tokenEndpoint }),
        "MCP_AUTH_FAILED",
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("P1-09: orchestration/core/queue.ts detachTimers guard & retry/cancel persistence race", () => {
  const SESSION = mintRef("session", "s-queue");
  const WORK = { kind: "job", payload: {} } as const;

  it("detachTimers prevents subsequent enqueue or in-flight retry from re-arming timers", async () => {
    const now = 1_000;
    let armedCount = 0;
    let nextId = 0;
    let releaseRun!: () => void;
    const holdRun = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });
    const queue = createLocalQueue({
      newId: () => `t-${++nextId}`,
      now: async () => now,
      detached: () => false,
      runner: async () => {
        await holdRun;
        return { outcome: "retry" };
      },
      arm: () => {
        armedCount += 1;
        return () => undefined;
      },
    });
    await queue.enqueue({
      key: "k-1",
      sessionRef: SESSION,
      work: WORK,
      dueAtMs: now,
      maxAttempts: 2,
    });
    const tickPromise = queue.tick(now);
    await Promise.resolve();
    queue.detachTimers();
    const armedAtDetach = armedCount;
    releaseRun();
    await tickPromise;
    await expect(queue.enqueue({ key: "k-2", sessionRef: SESSION, work: WORK, dueAtMs: now + 100 })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(queue.find("k-2")).toBeUndefined();
    expect(armedCount).toBe(armedAtDetach);
  });

  it("cancel during failed-attempt retry save wins cleanly without resurrecting the task", async () => {
    const now = 1_000;
    let nextId = 0;
    let putCount = 0;
    let releaseRetrySave!: () => void;
    const retrySaveBlocked = new Promise<void>((resolve) => {
      releaseRetrySave = resolve;
    });
    let retrySaveEntered!: () => void;
    const waitRetrySave = new Promise<void>((resolve) => {
      retrySaveEntered = resolve;
    });
    const rows = new Map<string, StoredTask>();
    const store: TaskRowStore = {
      async put({ id, value, beforeCommit, signal }) {
        const fence = await beforeCommit?.();
        fence?.();
        signal?.throwIfAborted();
        putCount += 1;
        // 1st put = enqueue, 2nd put = running, 3rd put = retry save ("queued").
        if (putCount === 3) {
          retrySaveEntered();
          await retrySaveBlocked;
        }
        rows.set(id, structuredClone(value));
      },
      async get(_scope, id) {
        const value = rows.get(id);
        return value === undefined ? undefined : { value, shape: 1 };
      },
      async list() {
        return [...rows.values()].map((value) => ({ value }));
      },
    };
    const queue = createLocalQueue({
      newId: () => `task-${++nextId}`,
      now: async () => now,
      detached: () => false,
      runner: async () => {
        return { outcome: "retry" };
      },
      arm: () => () => undefined,
      store,
    });
    const task = await queue.enqueue({
      key: "k-race",
      sessionRef: SESSION,
      work: WORK,
      dueAtMs: now,
      maxAttempts: 3,
    });
    const tickDone = queue.tick(now);
    await waitRetrySave;
    const cancelPromise = queue.cancel(task.ref);
    releaseRetrySave();
    await Promise.all([tickDone, cancelPromise]);
    expect(queue.get(task.ref)?.state).toBe("cancelled");
  });
});

describe("P1-11 & P8-06: config sanitization and runtime-handle ingestWebPage source limits", () => {
  it("resolveModuleConfig sanitizes invalid agent.sleep.maxMs values", () => {
    const base = resolveModuleConfig();
    expect(resolveModuleConfig({ agent: { sleep: { maxMs: Number.NaN } } }).agent.sleep.maxMs).toBe(base.agent.sleep.maxMs);
    expect(resolveModuleConfig({ agent: { sleep: { maxMs: -10 } } }).agent.sleep.maxMs).toBe(base.agent.sleep.maxMs);
    expect(resolveModuleConfig({ agent: { sleep: { maxMs: Number.POSITIVE_INFINITY } } }).agent.sleep.maxMs).toBe(
      base.agent.sleep.maxMs,
    );
    expect(resolveModuleConfig({ agent: { sleep: { maxMs: 5_000.8 } } }).agent.sleep.maxMs).toBe(5_000);
  });

  it("runtime.ingestWebPage forwards config.source chunk limits instead of ignoring them", async () => {
    const inner = createMemoryHost({ network: { web: true } });
    const webHost: PrologueHost = {
      ...inner,
      async executeModelNetwork(input) {
        input.onResponse?.({ status: 200, contentType: "text/plain" });
        input.onFrame("para one\n\npara two\n\npara three\n\npara four\n\npara five");
        return "completed";
      },
    };
    const runtime = await openForInspection({
      app: APP,
      host: webHost,
      network: { web: true },
      config: { source: { maxChunks: 2, maxChunkChars: 40 } },
    });
    try {
      const source = runtime.sources.register({ id: "web-1", kind: "web-page", label: "Web" });
      const receipt = await runtime.ingestWebPage({ ref: source.ref, url: "https://example.com/doc" });
      expect(receipt.build.truncated).toBe(true);
      expect(receipt.build.chunks).toHaveLength(2);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P1-12: RunPermissions.forgetSession cleans child identities on purge", () => {
  it("purging a session clears durable permission-child-identities records", async () => {
    const host = createMemoryHost();
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      permissions: {
        identity: { principal: "user-1", scope: "space-1" },
        port: {
          check() {
            return { outcome: "allow", via: "scope_default" };
          },
          recordGrant() {
            return { grantId: "g-1" };
          },
          onRevoked() {
            return () => undefined;
          },
        },
      },
    });
    try {
      const session = await runtime.sessions.create();
      const storageKind = `${APP.appId}~permission-child-identities`;
      await host.storage.commit({
        kind: storageKind,
        id: session.ref.id,
        expectedVersion: 0,
        metadata: { principal: "child-1", scope: "space-1" },
      });
      const before = await host.storage.list({ kind: storageKind });
      expect(before.records.filter((r) => !r.tombstoned).map((r) => r.id)).toContain(session.ref.id);

      const preview = await session.previewPurge();
      await runtime.sessions.purge(preview);

      const after = await host.storage.list({ kind: storageKind });
      expect(after.records.filter((r) => !r.tombstoned).map((r) => r.id)).not.toContain(session.ref.id);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P1-20 & P6-11: taskboard prune/limit, wait settle recovery, and delivery durability", () => {
  it("taskboard prune protects un-abandoned failed child steps under an active parent & clamps page limit >= 1", async () => {
    let id = 0;
    const board = createRunBoard(() => `n-${++id}`, undefined, { maxNodes: 20 });
    let state = await board.open({ key: "b-prune", keepFinished: 1 });
    state = await board.add({
      ref: state.ref,
      expectedVersion: state.version,
      nodes: [
        { id: "parent", title: "parent", dependsOn: [], onFailure: "block-for-human" },
        { id: "failed-child", title: "failed child", dependsOn: [], parent: "parent", onFailure: "block-for-human" },
      ],
    });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "parent", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "failed-child", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "failed-child", to: "failed" });

    for (let i = 0; i < 4; i += 1) {
      const name = `done-${i}`;
      state = await board.add({
        ref: state.ref,
        expectedVersion: state.version,
        nodes: [{ id: name, title: name, dependsOn: [], onFailure: "block-for-human" }],
      });
      state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: name, to: "running" });
      state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: name, to: "succeeded" });
    }

    // Failed child under active parent MUST survive keepFinished pruning so parent cannot falsely succeed.
    expect(state.nodes.some((n) => n.id === "failed-child")).toBe(true);
    await expectAsyncErrorCode(
      () => board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "parent", to: "succeeded" }),
      "TASKBOARD_CONFLICT",
    );

    expect(board.page({ ref: state.ref, limit: 0 }).nodes.length).toBe(1);
    expect(board.page({ ref: state.ref, limit: -5 }).nodes.length).toBe(1);
    expect(board.page({ ref: state.ref, limit: Number.NaN }).nodes.length).toBeGreaterThanOrEqual(1);
  });

  it("pruning an old finished parent clears dangling parent pointer on a newer surviving finished child", async () => {
    let id = 0;
    const board = createRunBoard(() => `p-${++id}`, undefined, { maxNodes: 20 });
    let state = await board.open({ key: "b-dangling", keepFinished: 1 });
    state = await board.add({
      ref: state.ref,
      expectedVersion: state.version,
      nodes: [
        { id: "done-parent", title: "done parent", dependsOn: [], onFailure: "block-for-human" },
        { id: "done-child", title: "done child", dependsOn: [], parent: "done-parent", onFailure: "block-for-human" },
      ],
    });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "done-parent", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "done-child", to: "running" });
    // Fail parent first (finishes at earlier seq), then finish child (finishes last, kept by keepFinished: 1).
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "done-parent", to: "failed" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "done-child", to: "succeeded" });

    expect(state.nodes.some((n) => n.id === "done-parent")).toBe(false);
    const survivor = state.nodes.find((n) => n.id === "done-child");
    expect(survivor).toBeDefined();
    expect(survivor?.parent).toBeUndefined();
  });

  it("end-step wait satisfied while child step is failed moves step cleanly to blocked & retries transient settle failure", async () => {
    let id = 0;
    const board = createRunBoard(() => `w-${++id}`);
    let state = await board.open({ key: "b-wait" });
    state = await board.add({
      ref: state.ref,
      expectedVersion: state.version,
      nodes: [
        { id: "parent", title: "parent", dependsOn: [], onFailure: "block-for-human" },
        { id: "child", title: "child", dependsOn: [], parent: "parent", onFailure: "block-for-human" },
        { id: "trigger", title: "trigger", dependsOn: [], onFailure: "block-for-human" },
      ],
    });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "parent", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "child", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "child", to: "failed" });

    let failFirstSettle = true;
    const waitRows = new Map<string, StoredWait>();
    const waitStore: WaitRowStore = {
      async put({ id: rowId, value }) {
        waitRows.set(rowId, structuredClone(value)); return { at: 1 };
      },
      async list() {
        return [...waitRows.values()].map((value) => ({ value, at: 1 }));
      },
    };
    const { registry: waits } = createWaitOwner({
      newId: () => `wait-${++id}`,
      now: async () => 1_000,
      store: waitStore,
      sources: {
        command: () => undefined,
        commandOutput: async () => undefined,
        envelope: () => undefined,
        replyTo: () => undefined,
        node: (bId, nId) => {
          const found = board.get(mintRef("task-board", bId)).nodes.find((n) => n.id === nId);
          return found === undefined ? undefined : { state: found.state };
        },
        question: () => undefined,
        pending: () => undefined,
        holds: (bId, nId, wId) => board.get(mintRef("task-board", bId)).nodes.find((n) => n.id === nId)?.wait?.ref.id === wId,
      },
      board: {
        arm: async (req) => {
          await board.armWait({
            ref: mintRef("task-board", req.scope.board),
            scope: { node: req.scope.node, generation: req.scope.generation },
            wait: req.wait,
            target: req.target,
            auto: req.auto,
            ...(req.ends === undefined ? {} : { ends: req.ends }),
          });
        },
        prepareStepCancellation: () => async () => undefined,
        settle: async (req) => {
          if (failFirstSettle) {
            failFirstSettle = false;
            throw new Error("transient board failure");
          }
          await board.settleWait({
            ref: mintRef("task-board", req.board),
            nodeId: req.node,
            wait: req.wait,
            outcome: req.outcome,
            onFailure: req.onFailure,
            ...(req.reason === undefined ? {} : { reason: req.reason }),
            ...(req.atMs === undefined ? {} : { atMs: req.atMs }),
          });
        },
      },
    });
    try {
      const parentGen = board.get(state.ref).nodes.find((n) => n.id === "parent")!.generation;
      const armed = await waits.arm(
        {
          session: mintRef("session", "s1"),
          by: "app",
          reason: "wait for trigger",
          arrangement: {
            scope: { board: state.ref.id, node: "parent", generation: parentGen },
            on: [{ kind: "node", board: state.ref.id, node: "trigger" }],
            mode: "all",
            until: "success",
            onFailure: "block",
            onEarlyContinue: "keep",
            deadlineMs: 60_000,
            autoContinue: false,
            afterwards: "end-step",
          },
        },
        1_000,
      );
      expect(armed.already).toBe(false);

      state = board.get(state.ref);
      state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "trigger", to: "running" });
      state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "trigger", to: "succeeded" });
      await expect(waits.check(1_500)).rejects.toThrow("transient board failure");
      expect(waits.get(armed.wait.ref.id)?.state).toBe("satisfied");

      // Next check() retries pendingBoardSettle and transitions parent cleanly to "blocked".
      await waits.check(1_600);
      const updated = board.get(state.ref).nodes.find((n) => n.id === "parent");
      expect(updated?.state).toBe("blocked");
      expect(updated?.wait).toBeUndefined();
    } finally {
      waits.close();
    }
  });

  it("delivery box persists/broadcasts lazy expiration, propagates concurrent flush errors with rollback, isolates corrupt hydrate rows, and flushes on runtime shutdown", async () => {
    let id = 0;
    const rows = new Map<string, StoredEnvelope>();
    let nextPutError: Error | undefined;
    const store: EnvelopeRowStore = {
      async put({ id: rowId, value }) {
        if (nextPutError !== undefined) {
          const err = nextPutError;
          nextPutError = undefined;
          throw err;
        }
        rows.set(rowId, structuredClone(value));
      },
      async list() {
        return [...rows.values()].map((value) => ({ value: structuredClone(value) }));
      },
    };
    const from = mintRef("session", "s-from");
    const to = mintRef("session", "s-to");
    const box = createDeliveryBox({
      newId: () => `env-${++id}`,
      canReceive: () => true,
      store,
    });
    const events: string[] = [];
    box.subscribe((ev) => events.push(`${ev.type}:${ev.envelope.ref.id}:${ev.envelope.state}`));

    const sent = box.send(
      { from, to, kind: "notice", body: "expires soon", idempotencyKey: "k1", ttlMs: 100 },
      1_000,
    );
    await box.flush();

    // Passing nowMs past TTL triggers lazy expiration, persists it, and broadcasts state event.
    const expired = box.cancel(sent.ref, undefined, 2_000);
    expect(expired.state).toBe("expired");
    await box.flush();
    expect(rows.get(sent.ref.id)?.state).toBe("expired");
    expect(events).toContain(`state:${sent.ref.id}:expired`);

    // Concurrent flush error propagation + memory rollback on failed state transition.
    const second = box.send(
      { from, to, kind: "notice", body: "rollback test", idempotencyKey: "k2", ttlMs: 60_000 },
      2_000,
    );
    await box.flush();
    nextPutError = new Error("disk full");
    box.markDelivered(second.ref, 2_100);
    const [f1, f2] = await Promise.allSettled([box.flush(), box.flush()]);
    expect(f1.status).toBe("rejected");
    expect(f2.status).toBe("rejected");
    expect(box.get(second.ref).state).toBe("queued");
    await expect(box.flush()).resolves.toBeUndefined();

    // Hydrate isolates a corrupted row while loading valid rows.
    const goodRow = rows.get(second.ref.id)!;
    const corruptListStore: EnvelopeRowStore = {
      put: async () => undefined,
      list: async () => {
        const corrupted: { value: StoredEnvelope } = JSON.parse('{"value":null}');
        return [corrupted, { value: structuredClone(goodRow) }];
      },
    };
    const rehydrated = createDeliveryBox({
      newId: () => `env-${++id}`,
      canReceive: () => true,
      store: corruptListStore,
    });
    await rehydrated.hydrate();
    expect(rehydrated.get(second.ref).state).toBe("queued");

    // Runtime shutdown flushes pending delivery writes before closing store.
    const host = createMemoryHost();
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent" });
    const s1 = await runtime.sessions.create();
    const env = deliveryOwner(runtime).send(
      { from: s1.ref, to: s1.ref, kind: "notice", body: "before shutdown", idempotencyKey: "k-sd" },
      1_000,
    );
    await runtime.shutdown();
    const restarted = await openForInspection({ app: APP, host, preset: "local-agent" });
    try {
      expect(restarted.delivery.get(env.ref).body).toBe("before shutdown");
    } finally {
      await restarted.shutdown();
    }
  });
});

describe("P1-21 & P2-01 & P6-04..10 & P7-04..08: stdio MCP, resource-pages, background, external-checks, ReDoS, subagent authority, run-parking, notify", () => {
  it("stdio MCP pauses deadline during elicitation, passes AbortSignal to onElicit, disarms timer on cancel, and ignores late frames", async () => {
    let now = 1_000;
    const pendingReads: ((out: BackgroundOutput) => void)[] = [];
    let buffered = "";
    let cursor = 0;

    const pushStdout = (text: string): void => {
      buffered += text;
      const waiter = pendingReads.shift();
      if (waiter !== undefined && buffered.length > 0) {
        const chunk = buffered;
        buffered = "";
        cursor += chunk.length;
        waiter({ stdout: chunk, stderr: "", cursor, done: false, exitCode: undefined, truncated: false });
      }
    };

    const port: McpProcessPort = {
      async openInteractive() {
        return { sessionId: "io-1" };
      },
      async writeInteractive({ text }) {
        const parsed = JSON.parse(text.trim()) as { id?: number; method?: string };
        if (parsed.method === "initialize" && parsed.id !== undefined) {
          queueMicrotask(() =>
            pushStdout(
              `${JSON.stringify({
                jsonrpc: "2.0",
                id: parsed.id,
                result: { protocolVersion: "2025-06-18", serverInfo: { name: "fake" }, capabilities: { tools: {} } },
              })}\n`,
            ),
          );
        } else if (parsed.method === "tools/list" && parsed.id !== undefined) {
          queueMicrotask(() =>
            pushStdout(`${JSON.stringify({ jsonrpc: "2.0", id: parsed.id, result: { tools: [] } })}\n`),
          );
        } else if (parsed.method === "tools/call" && parsed.id !== undefined) {
          queueMicrotask(() =>
            pushStdout(
              `${JSON.stringify({
                jsonrpc: "2.0",
                id: "elicit-1",
                method: "elicitation/create",
                params: {
                  message: "Pick one",
                  requestedSchema: { type: "object", properties: { choice: { type: "string", enum: ["a", "b"] } } },
                },
              })}\n`,
            ),
          );
        }
      },
      readInteractive() {
        if (buffered.length > 0) {
          const chunk = buffered;
          buffered = "";
          cursor += chunk.length;
          return Promise.resolve({ stdout: chunk, stderr: "", cursor, done: false, exitCode: undefined, truncated: false });
        }
        return new Promise<BackgroundOutput>((resolve) => {
          pendingReads.push(resolve);
        });
      },
      async closeInteractive() {
        while (pendingReads.length > 0) {
          pendingReads.shift()!({ stdout: "", stderr: "", cursor, done: true, exitCode: 0, truncated: false });
        }
      },
    };

    let releaseElicit!: (reply: ElicitReply) => void;
    let elicitSignal: AbortSignal | undefined;
    const onElicit = async (
      _req: ElicitRequest,
      call?: { readonly signal: AbortSignal },
    ): Promise<ElicitReply> => {
      elicitSignal = call?.signal;
      return new Promise<ElicitReply>((resolve) => {
        releaseElicit = resolve;
      });
    };

    const session = await openMcpStdio({
      port,
      spec: { rootRef: mintRef("authorized-root", "r1"), executable: "fake", requestTimeoutMs: 500 },
      clientName: "test",
      now: async () => now,
      onElicit,
    });
    try {
      const callPromise = session.request((id) => ({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "deploy", arguments: {} },
      }));
      await new Promise((r) => setTimeout(r, 15));
      expect(elicitSignal).toBeDefined();
      expect(elicitSignal?.aborted).toBe(false);
      // Advance virtual clock far past 500ms while waiting for human!
      now += 10_000;
      releaseElicit({ action: "accept", content: { choice: "a" } });
      await new Promise((r) => setTimeout(r, 15));
      pushStdout(`${JSON.stringify({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "ok" }] } })}\n`);
      const res = await callPromise;
      expect(res).toEqual({ content: [{ type: "text", text: "ok" }] });

      // Cancelling an in-flight request aborts elicitSignal and ignores late responses.
      const controller = new AbortController();
      const cancelledCall = session.request(
        (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "slow", arguments: {} } }),
        { signal: controller.signal },
      );
      await new Promise((r) => setTimeout(r, 15));
      expect(elicitSignal?.aborted).toBe(false);
      controller.abort();
      await expect(cancelledCall).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(elicitSignal?.aborted).toBe(true);
      pushStdout(`${JSON.stringify({ jsonrpc: "2.0", id: 4, result: { late: true } })}\n`);
    } finally {
      await session.close();
    }
  });

  it("createMcpResourcePages bounds issued map to 1,024 entries and cleans stale refs", async () => {
    const present = new Set<string>();
    const pages = createMcpResourcePages({
      maxBytes: 4096,
      maxChunkBytes: 4096,
      maxLines: 50,
      byteLength: (ref) => (present.has(ref.id) ? 5 : undefined),
      readChunk: async () => ({ bytes: new TextEncoder().encode("hello"), done: true }),
    });
    const snapshot: McpSnapshot = {
      connectionRef: mintRef("mcp-connection", "c1"),
      protocolMajor: 1,
      tools: [],
      resources: ["res://x"],
      prompts: [],
    };
    for (let i = 0; i < 1_050; i += 1) {
      const ref = mintRef("resource", `r-${i}`);
      present.add(ref.id);
      pages.remember({ ref, connection: "c1", uri: "res://x", snapshot, mimeType: "text/plain", dropped: 0 });
    }
    await expectAsyncErrorCode(
      () => pages.read({ resource: "r-0", connection: "c1", uri: "res://x", snapshot, offset: 0 }),
      "MCP_NOT_CONNECTED",
    );
    const ok = await pages.read({ resource: "r-1049", connection: "c1", uri: "res://x", snapshot, offset: 0 });
    expect(ok.text).toBe("hello");
    present.delete("r-1049");
    await expectAsyncErrorCode(
      () => pages.read({ resource: "r-1049", connection: "c1", uri: "res://x", snapshot, offset: 0 }),
      "RESOURCE_NOT_PUBLISHED",
    );
    await expectAsyncErrorCode(
      () => pages.read({ resource: "r-1049", connection: "c1", uri: "res://x", snapshot, offset: 0 }),
      "MCP_NOT_CONNECTED",
    );
  });

  it("background registry propagates worker timeouts and concurrent flush errors", async () => {
    let nextPutError: Error | undefined;
    const rows = new Map<string, StoredBackgroundTask>();
    const store: BackgroundRowStore = {
      async put({ id, value }) {
        if (nextPutError !== undefined) {
          const err = nextPutError;
          nextPutError = undefined;
          throw err;
        }
        rows.set(id, structuredClone(value));
      },
      async list() {
        return [...rows.values()].map((value) => ({ value }));
      },
    };
    let finishWait!: (receipt: { exitCode: number | undefined; cancelled: boolean; timedOut: boolean }) => void;
    const waitPromise = new Promise<{ exitCode: number | undefined; cancelled: boolean; timedOut: boolean }>((resolve) => {
      finishWait = resolve;
    });
    const reg = createBackgroundRegistry({
      patterns: createPatternExecutor(1),
      host: {
        wait: () => waitPromise,
        read: async () => ({
          stdout: "ready12ready23",
          stderr: "",
          cursor: 25,
          done: false,
          exitCode: undefined,
          truncated: false,
        }),
        cancel: async () => {
          finishWait({ exitCode: undefined, cancelled: true, timedOut: false });
          return true;
        },
      },
      now: async () => 1_000,
      store,
    });
    const task = reg.started({ id: "bg-1", session: mintRef("session", "s1"), summary: "build" }, 1_000);
    await reg.flush();

    await expectAsyncErrorCode(
      () => reg.wait({ ids: [task.id], until: "output", match: /(?:ready\d+)+/, timeoutMs: 5000 }),
      "TOOL_TIMEOUT",
    );
    await expectAsyncErrorCode(
      () => reg.peek(task.id, 0, /ready/),
      "TOOL_TIMEOUT",
    );
    expect(reg.get(task.id)?.state).toBe("running");

    nextPutError = new Error("write boom");
    await reg.stop(task.id);
    await new Promise((r) => setTimeout(r, 10));
    const [f1, f2] = await Promise.allSettled([reg.flush(), reg.flush()]);
    expect(f1.status).toBe("rejected");
    expect(f2.status).toBe("rejected");
    reg.close(2_000);
  });

  it("lookOnce aborts checker child AbortSignal on timeout", async () => {
    let observedSignal: AbortSignal | undefined;
    const outer = new AbortController();
    const result = await lookOnce({
      checkers: {
        describe: () => ({ readOnly: true, checkParams: () => undefined }),
        check: async (_req, signal) => {
          observedSignal = signal;
          await new Promise(() => undefined);
          return { status: "pending" };
        },
      },
      request: {
        check: { checker: { id: "ci", version: "1" }, params: {} },
        scope: { board: "b1", node: "n1", generation: 1 },
        wait: { ref: mintRef("wait", "w1"), checkGeneration: 1 },
        attempt: 1,
      },
      timeoutMs: 30,
      signal: outer.signal,
      nowMs: async () => 2_000,
    });
    expect(result.status).toBe("unknown");
    expect(result.checkerError?.code).toBe("CHECKER_TIMEOUT");
    expect(observedSignal?.aborted).toBe(true);
    expect(outer.signal.aborted).toBe(false);
  });

  it("log patterns execute on separate lines and report only the first match when requested", async () => {
    const executor = createPatternExecutor(5_000);
    const scan = executor.open(["READY:\\s+\\d+", "^Listening on http://127\\.0\\.0\\.1:\\d+$"], executor.signal);
    try {
      const text = "setting up\nListening on http://127.0.0.1:1234\nREADY: 1234";
      expect(await scan.match(text, 1, 256)).toEqual([{ pattern: 1, line: 2, offset: 11, width: 34, text: "Listening on http://127.0.0.1:1234" }]);
      expect(await scan.match("READY: 5678", 1, 0)).toEqual([{ pattern: 0, line: 1, offset: 0, width: 11, text: "" }]);
    } finally { await executor.close(); }
  });

  it("watchSubagentAuthority skips terminal runs and cleans up on initial assertCurrent failure", async () => {
    const board = createRunBoard(() => "b-1");
    let boardSubs = 0;
    const origSub = board.subscribe;
    const wrappedBoard = {
      ...board,
      subscribe: (listener: Parameters<typeof board.subscribe>[0]) => {
        boardSubs += 1;
        const off = origSub(listener);
        return () => {
          boardSubs -= 1;
          off();
        };
      },
    };
    let cancelCalls = 0;
    const makeRun = (state: Run["state"]): Run => ({
      ref: mintRef("run", `r-${state}`),
      state,
      subscribe: () => () => undefined,
      cancel: async () => {
        cancelCalls += 1;
      },
    });

    await watchSubagentAuthority(wrappedBoard, makeRun("completed"), () => undefined);
    expect(boardSubs).toBe(0);

    await expect(
      watchSubagentAuthority(wrappedBoard, makeRun("running"), () => {
        throw new Error("stale");
      }),
    ).rejects.toThrow("stale");
    expect(boardSubs).toBe(0);
    expect(cancelCalls).toBe(1);
  });

  it("parkWaitingRuns refuses to park a run whose session-create descendant has an unknown write", async () => {
    const host = createMemoryHost();
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    });
    try {
      const root = await runtime.sessions.create();
      const child = await runtime.sessions.create();
      const runRef = mintRef("run", "r-parent");
      const fakeRun: Run = {
        ref: runRef,
        state: "running",
        subscribe: () => () => undefined,
        cancel: async () => undefined,
      };
      const clock = await runtime.readClock();
      const openedPending = await effectOwner(runtime).pendings.open(
        {
          kind: "text",
          why: "continue?",
          origin: { session: root.ref.id, run: runRef.id },
          ttlMs: 60_000,
        },
        clock,
      );
      void effectOwner(runtime).pendings.whenSettled(openedPending.ref, clock).catch(() => undefined);

      // Prepare and dispatch a write effect on descendant session `child` whose executor reports unknown outcome.
      const prepared = await effectOwner(runtime).prepare(
        {
          kind: "local_write",
          subject: { what: "path", segments: ["foo.txt"] },
          summary: "write foo.txt",
          inputFingerprint: "fp-unk",
          origin: { session: child.ref.id, run: "r-child" },
        },
        clock,
      );
      await effectOwner(runtime)
        .dispatch(prepared.ref, {
          recheck: async () => true,
          run: async () => {
            throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "lost receipt");
          },
        })
        .catch(() => undefined);

      const parked = await parkWaitingRuns({
        live: new Set([fakeRun]),
        liveRuns: new Map([[runRef.id, { session: root.ref.id, startedAtMs: 100 }]]),
        runSeals: new Map([[runRef.id, async () => undefined]]),
        effects: effectOwner(runtime),
        subagents: createSubagentRegistry({
          newId: () => "sa-1",
          now: async () => 1_000,
          sleep: async () => undefined,
        }),
        sessionTreeEdges: () => [{ session: child.ref, parentSession: root.ref }],
        background: createBackgroundRegistry({
          patterns: createPatternExecutor(5000),
          host: {
            wait: async () => ({ exitCode: 0, cancelled: false, timedOut: false }),
            read: async () => ({ stdout: "", stderr: "", cursor: 0, done: true, exitCode: 0, truncated: false }),
            cancel: async () => true,
          },
          now: async () => 1_000,
        }),
        boards: createRunBoard(() => "b-1"),
        store: new ScopedStorage(host.storage, runtime.identity),
        parked: createParkedRuns(),
        ledgerFailures: [],
      });
      expect(parked).toEqual([]);
      await effectOwner(runtime).pendings.cancel(openedPending.ref);
    } finally {
      await runtime.shutdown();
    }
  });

  it("createNotifier bounds told deduplication set so memory does not grow unbounded", async () => {
    const delivered: string[] = [];
    const notifier = createNotifier({
      level: "always",
      sink: (n) => {
        delivered.push(n.runRef.id);
      },
    });
    const sessionRef = mintRef("session", "s1");
    for (let i = 0; i < 4_200; i += 1) {
      await notifier.settled({ runRef: mintRef("run", `r-${i}`), sessionRef, outcome: "completed" });
    }
    expect(delivered).toHaveLength(4_200);
    await notifier.settled({ runRef: mintRef("run", "r-4199"), sessionRef, outcome: "completed" });
    expect(delivered).toHaveLength(4_200);
    await notifier.settled({ runRef: mintRef("run", "r-0"), sessionRef, outcome: "completed" });
    expect(delivered).toHaveLength(4_201);
  });
});

describe("P7-07 / P7-09 / P7-10 / P7-11 / P7-14: plugin, skill, character, scenario-pack", () => {
  it("plugin installer serializes concurrent state transitions per id and isolates failing plugins in rehydrate", async () => {
    let releaseAdmit!: () => void;
    const admitGate = new Promise<void>((resolve) => {
      releaseAdmit = resolve;
    });
    let admitted = false;
    const registrar: DomainRegistrar = {
      domain: "tools",
      async admit(bound) {
        if (bound.manifest.id === "plugin-a") {
          await admitGate;
          admitted = true;
        }
        if (bound.manifest.id === "plugin-broken") {
          throw new Error("broken registrar");
        }
      },
      async withdraw(id) {
        if (id === "plugin-a") admitted = false;
      },
    };
    const manifests: Record<string, PluginManifest> = {
      "plugin-a": { id: "plugin-a", name: "A", tools: [] },
      "plugin-broken": { id: "plugin-broken", name: "Broken", tools: [] },
      "plugin-ok": { id: "plugin-ok", name: "OK", tools: [] },
    };
    const installer = createPluginInstaller({
      fetch: async (source) => {
        const key = source.from.kind === "directory" ? source.from.path : "plugin-a";
        return { manifest: manifests[key]! };
      },
      registrars: [registrar],
    });
    await installer.install({ source: { from: { kind: "directory", path: "plugin-a" } } });
    const enableP = installer.enable({ id: "plugin-a", executors: [] });
    const disableP = installer.disable("plugin-a");
    releaseAdmit();
    await Promise.all([enableP, disableP]);
    expect(installer.get("plugin-a")?.state).toBe("disabled");
    expect(admitted).toBe(false);

    await installer.install({ source: { from: { kind: "directory", path: "plugin-broken" } } });
    await installer.install({ source: { from: { kind: "directory", path: "plugin-ok" } } });
    const restored = await installer.rehydrate({
      enabled: [
        { id: "plugin-broken", executors: [] },
        { id: "plugin-ok", executors: [] },
      ],
    });
    expect(restored.map((p) => p.id)).toEqual(["plugin-ok"]);
    expect(installer.get("plugin-ok")?.state).toBe("enabled");
  });

  it("skill registry clones registered manifests, scanPackage resets /g lastIndex and catches broad credentials, discovery skips YAML frontmatter", async () => {
    const registry = createSkillRegistry();
    const tools = ["read"];
    const draft = { id: "s1", label: "S1", tools };
    const registered = registry.register(draft);
    tools.push("run-command");
    expect(registry.resolve(registered.ref).manifest.tools).toEqual(["read"]);

    const globalRule = [{ id: "custom-g", pattern: /DANGER/g, why: "test" }];
    const scan = scanPackage(
      {
        files: [
          { path: "a.txt", text: "DANGER github_pat_11ABCDEFGH0123456789_abcdefghijklmnop" },
          { path: "b.txt", text: "DANGER https://u:pass@example.com/x" },
        ],
      },
      globalRule,
    );
    expect(scan.filter((f) => f.patternId === "custom-g")).toHaveLength(2);
    expect(scan.filter((f) => f.patternId === "embedded-credential")).toHaveLength(2);

    const idx = await discoverSkills({
      maxSummaryChars: 200,
      dirs: ["skills"],
      read: async () => [
        {
          path: "skills/fm-desc/SKILL.md",
          text: "---\nname: fm-desc\ndescription: Deploy with canary checks\n---\n# Ignored heading\n",
        },
        {
          path: "skills/fm-body/SKILL.md",
          text: "---\nname: fm-body\n---\n# Real heading after frontmatter\nDetails\n",
        },
      ],
    });
    const byName = new Map(idx.candidates.map((c) => [c.name, c.summary]));
    expect(byName.get("fm-desc")).toBe("Deploy with canary checks");
    expect(byName.get("fm-body")).toBe("Real heading after frontmatter");
  });

  it("character registry clones inputs and freeze() clamps posture.network without mutating registry", () => {
    const characters = createCharacterRegistry();
    const posture: { sandbox: "danger-full-access" | "read-only"; network?: boolean } = {
      sandbox: "danger-full-access",
      network: true,
    };
    const tools = ["read", "write"];
    const created = characters.create({
      id: "agent-x",
      name: "Agent X",
      role: "helper",
      tools,
      posture,
    });
    tools.push("run-command");
    posture.sandbox = "read-only";
    expect(characters.resolve(created.ref).input.tools).toEqual(["read", "write"]);
    expect(characters.resolve(created.ref).input.posture?.sandbox).toBe("danger-full-access");

    const frozen = characters.freeze({
      ref: created.ref,
      ceilingTools: ["read"],
      ceilingSandbox: "workspace-write",
    });
    expect(frozen.posture).toEqual({ sandbox: "workspace-write" });
    expect(frozen.posture?.network).toBeUndefined();

    const offline = characters.create({
      id: "agent-offline",
      name: "Offline",
      role: "offline",
      posture: { sandbox: "workspace-write", network: false },
    });
    const frozenOffline = characters.freeze({
      ref: offline.ref,
      ceilingTools: ["read"],
      ceilingSandbox: "workspace-write",
    });
    expect(frozenOffline.posture).toEqual({ sandbox: "workspace-write", network: false });
  });

  it("scenario-pack releases unreferenced roster characters and stale executor names on session purge", async () => {
    const pack: ScenarioPack = {
      id: "acme.cleanable",
      roster: [{ role: "scout", skills: [], writes: false }],
      tools: [
        {
          registration: {
            name: "acme.probe",
            description: "probe",
            parameters: { type: "object", properties: {}, required: [] },
            effectKind: "read",
            timeoutMs: 1_000,
            idempotent: true,
          },
          executor: "acme.exec",
        },
      ],
    };
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
    });
    try {
      const s1 = await runtime.sessions.create({ pack, executors: { "acme.exec": async () => "1" } });
      const s2 = await runtime.sessions.create({ pack, executors: { "acme.exec": async () => "2" } });
      const scoutRef = runtime.sessions.rosterOf(s1.ref)!.byRole.get("scout")!;
      expect(runtime.characters.resolve(scoutRef).ref).toEqual(scoutRef);

      await runtime.sessions.purge(await s1.previewPurge());
      expect(runtime.characters.resolve(scoutRef).ref).toEqual(scoutRef);

      await runtime.sessions.purge(await s2.previewPurge());
      expectErrorCode(() => runtime.characters.resolve(scoutRef), "CHARACTER_NOT_FOUND");
    } finally {
      await runtime.shutdown();
    }

    const names = new Set(["exec-a", "exec-b"]);
    const chars = createCharacterRegistry();
    const refA = chars.create({ id: "p:a", name: "a", role: "a" }).ref;
    releaseSessionPackBinding({
      released: {
        installed: { id: "p", state: "enabled", tools: [], unavailable: [], why: undefined },
        pack: { id: "p" },
        executors: new Map([["exec-a", async () => ""]]),
        roster: { byRole: new Map([["a", refA]]), plannedBy: undefined, planFirst: true, missingSkills: new Map() },
      },
      remaining: [
        {
          installed: { id: "q", state: "enabled", tools: [], unavailable: [], why: undefined },
          pack: { id: "q" },
          executors: new Map([["exec-b", async () => ""]]),
          roster: { byRole: new Map(), plannedBy: undefined, planFirst: true, missingSkills: new Map() },
        },
      ],
      providedExecutorNames: names,
      characters: chars,
    });
    expect([...names]).toEqual(["exec-b"]);
    expectErrorCode(() => chars.resolve(refA), "CHARACTER_NOT_FOUND");
  });
});
