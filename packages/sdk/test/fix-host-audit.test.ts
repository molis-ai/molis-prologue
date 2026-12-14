import { createRuntime } from "../src/index.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createTcpServer } from "node:net";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { classifyProviderRejection } from "../src/host/core/network-guard.js";
import { normalizeSandboxGrants } from "../src/host/core/sandbox-grants.js";
import { commandEnv } from "../src/host/plugin/node-command-env.js";
import {
  inspectRegularBytesWithFlags,
  NodeCheckpoints,
  snapshotToBytes,
} from "../src/host/plugin/node-checkpoints.js";
import { NodeIntake } from "../src/host/plugin/node-intake.js";
import { createNodeLeases } from "../src/host/plugin/node-lease.js";
import { openNodeLog } from "../src/host/plugin/node-log.js";
import { createOutboundTransport } from "../src/host/plugin/node-outbound.js";
import { CommandIsolation } from "../src/host/plugin/node-isolation.js";
import { NodeProcesses } from "../src/host/plugin/node-processes.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";
import { createTauriHost } from "../src/host/plugin/tauri.js";
import { createTauriModelDispatch } from "../src/host/plugin/tauri-model-network.js";
import { PLUGIN, type TauriIpc } from "../src/host/plugin/tauri-ipc.js";
import type { SandboxGrants } from "../src/host/core/index.js";

const mockInvoke = vi.fn();

class FakeChannel {
  onmessage: ((message: unknown) => void) | null = null;
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => mockInvoke(cmd, args),
  Channel: FakeChannel,
}));

const tempDirs: string[] = [];

function makeTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  mockInvoke.mockReset();
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    try {
      chmodSync(dir, 0o755);
    } catch {
      // ignore
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

async function withServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (addr === null || typeof addr === "string") {
    server.close();
    throw new Error("Could not bind loopback test server.");
  }
  try {
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("P0-01: Node Host hard-sensitive search & non-existent write/move guards", () => {
  it("workspace reader skips .env, .ssh, .aws, private .pem while keeping templates and normal files", async () => {
    const project = makeTemp("prologue-p0-01-search-");
    const store = makeTemp("prologue-p0-01-store-");
    mkdirSync(join(project, ".ssh"), { recursive: true });
    mkdirSync(join(project, ".aws"), { recursive: true });
    mkdirSync(join(project, "nested"), { recursive: true });
    writeFileSync(join(project, ".env"), "NEEDLE_TOKEN=from-dot-env\n");
    writeFileSync(join(project, ".env.production"), "NEEDLE_TOKEN=from-env-prod\n");
    writeFileSync(join(project, ".ssh", "id_rsa"), "NEEDLE_TOKEN=from-ssh-key\n");
    writeFileSync(join(project, ".aws", "credentials"), "NEEDLE_TOKEN=from-aws\n");
    writeFileSync(join(project, "nested", "private.pem"), "NEEDLE_TOKEN=from-pem\n");
    writeFileSync(join(project, ".env.example"), "NEEDLE_TOKEN=from-template\n");
    writeFileSync(join(project, "cert.pem"), "NEEDLE_TOKEN=from-public-cert\n");
    writeFileSync(join(project, "nested", "safe.txt"), "NEEDLE_TOKEN=from-safe\n");

    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({ app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host, preset: "local-agent", network: { model: true } });
    try {
      const root = (await runtime.workspace.authorize({ path: project })).ref;
      const reader = runtime.workspace.reader(root, runtime.workspace.ignoreFor(root));
      for (const regex of [false, true]) {
        const found = await reader.search({ query: "NEEDLE_TOKEN", path: ".", includeIgnored: true, regex });
        expect(found.matches.map(one => one.path).sort()).toEqual([".env.example", "cert.pem", "nested/safe.txt"]);
      }
    } finally { await runtime.shutdown(); }
  });

  it("applyPatch(baseExists:false) and changePath cannot create or move into non-existent sensitive files", async () => {
    const project = makeTemp("prologue-p0-01-write-");
    const store = makeTemp("prologue-p0-01-wstore-");
    writeFileSync(join(project, "plain.txt"), "hello\n");

    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    for (const badPath of [".env", ".env.local", ".ssh/id_rsa", ".aws/credentials", "secret.pem"]) {
      await expect(
        host.applyPatch({
          rootRef: root,
          path: badPath,
          baseExists: false,
          baseText: "",
          nextText: "SHOULD_NOT_EXIST=1\n",
        }),
      ).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
      expect(existsSync(join(project, badPath))).toBe(false);

      await expect(
        host.changePath({ rootRef: root, path: "plain.txt", to: badPath }),
      ).rejects.toMatchObject({ code: "ROOT_PATH_PROTECTED" });
      expect(existsSync(join(project, badPath))).toBe(false);
    }
    expect(readFileSync(join(project, "plain.txt"), "utf8")).toBe("hello\n");
  });
});

describe("P1-13: Tauri adapter contract guards & Node process guards", () => {
  function installMockTauri(invokeImpl: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
    mockInvoke.mockImplementation(invokeImpl);
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: mockInvoke };
    return mockInvoke;
  }

  it("Tauri prepareModelNetwork rejects non-empty attachments with HOST_CAPABILITY_MISSING and zero IPC", async () => {
    const invoke = installMockTauri(async () => ({ id: "call-1" }));
    const host = createTauriHost();
    await expect(
      host.prepareModelNetwork({
        channel: "model",
        endpoint: "https://api.example.com/v1/responses",
        body: new Uint8Array([123, 125]),
        timeoutMs: 5_000,
        authScheme: "none",
        attachments: [{ placeholder: "__IMG_0__", stageId: "s1" }],
      }),
    ).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("Tauri waitLease checks signal.aborted upfront without invoking lease_wait", async () => {
    const invoke = installMockTauri(async () => ({
      id: "l1",
      resource: "r",
      holder: "h",
      expiresAtMs: Date.now() + 10_000,
    }));
    const controller = new AbortController();
    controller.abort();
    const host = createTauriHost();
    await expect(
      host.waitLease({ resource: "r", ttlMs: 5_000, timeoutMs: 5_000, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "CANCELLED" });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("Tauri decoders guard null dispatch payloads and validate background/interactive/checkpoint fields", async () => {
    let reply: unknown = null;
    const invoke = installMockTauri(async () => reply);
    const host = createTauriHost();
    const rootRef = { kind: "authorized-root" as const, id: "r1", revision: 1 as const };

    reply = null;
    await expect(
      host.openDispatch({ fingerprint: "fp", policyReceipt: "pr", ttlMs: 1000 }),
    ).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    await expect(host.inspectDispatch({ fingerprint: "fp" })).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });

    reply = { stdout: "ok", stderr: 123, cursor: 0, done: false, truncated: false };
    await expect(host.readBackgroundOutput({ commandId: "c1", cursor: 0 })).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });
    await expect(host.readInteractive({ sessionId: "s1", cursor: 0 })).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });

    reply = [{ checkpointId: "", paths: ["a.ts"], takenAtMs: 1 }];
    await expect(host.listCheckpoints({ rootRef })).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });

    reply = { path: "a.ts", text: "hi", digest: "abc" };
    await host.readFile({ rootRef, path: "a.ts", maxBytes: -50.7 });
    expect(invoke).toHaveBeenLastCalledWith(`${PLUGIN}|workspace_read`, {
      rootRef,
      path: "a.ts",
      maxBytes: 0,
    });
    await host.readFile({ rootRef, path: "a.ts", maxBytes: Number.NaN });
    expect(invoke).toHaveBeenLastCalledWith(`${PLUGIN}|workspace_read`, {
      rootRef,
      path: "a.ts",
      maxBytes: undefined,
    });

    const lines = { from: "tail", take: 1 } as const;
    const range = { firstLine: 3, lastLine: 3, totalLines: 3, truncated: true };
    reply = { path: "a.ts", text: "last", digest: "abc", range };
    expect(await host.readFile({ rootRef, path: "a.ts", lines })).toEqual(reply);
    expect(invoke).toHaveBeenLastCalledWith(`${PLUGIN}|workspace_read`, {
      rootRef, path: "a.ts", maxBytes: undefined, lines,
    });
    reply = { path: "a.ts", text: "last", digest: "abc", range: { ...range, truncated: false } };
    await expect(host.readFile({ rootRef, path: "a.ts", lines })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    await expect(host.readFile({ rootRef, path: "a.ts" })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });

    reply = { commandId: "bg-1" };
    await host.startBackgroundCommand({
      rootRef,
      executable: "echo",
      argv: ["hi"],
      cwd: ".",
      envAllowlist: [],
      timeoutMs: 1000,
      grants: { network: true },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      `${PLUGIN}|workspace_start_background`,
      expect.objectContaining({ grants: { network: true } }),
    );

    reply = { sessionId: "pty-1" };
    await host.openInteractive({
      rootRef,
      executable: "cat",
      argv: [],
      cwd: ".",
      envAllowlist: [],
      timeoutMs: 1000,
      grants: { network: true },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      `${PLUGIN}|workspace_open_interactive`,
      expect.objectContaining({ grants: { network: true } }),
    );
  });

  it("Node startBackground/openInteractive/runCommand validate grants and reject duplicate active commandId", async () => {
    const project = makeTemp("prologue-p1-13-proc-");
    const store = makeTemp("prologue-p1-13-pstore-");
    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    const badGrants = { paths: [{ path: "../escape", access: "read" }] } as unknown as SandboxGrants;
    await expect(
      host.startBackgroundCommand({
        rootRef: root,
        executable: "node",
        argv: ["-e", "process.exit(0)"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
        grants: badGrants,
      }),
    ).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    await expect(
      host.openInteractive({
        rootRef: root,
        executable: "node",
        argv: ["-e", "process.exit(0)"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
        grants: badGrants,
      }),
    ).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    const bg = await host.startBackgroundCommand({
      rootRef: root,
      executable: "node",
      argv: ["-e", "setTimeout(() => {}, 10000)"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 10_000,
      commandId: "dup-cmd-1",
    });
    try {
      await expect(
        host.startBackgroundCommand({
          rootRef: root,
          executable: "node",
          argv: ["-e", "process.exit(0)"],
          cwd: ".",
          envAllowlist: ["PATH"],
          timeoutMs: 5_000,
          commandId: bg.commandId,
        }),
      ).rejects.toMatchObject({ code: "COMMAND_FAILED" });
      await expect(
        host.openInteractive({
          rootRef: root,
          executable: "node",
          argv: ["-e", "process.exit(0)"],
          cwd: ".",
          envAllowlist: ["PATH"],
          timeoutMs: 5_000,
          commandId: bg.commandId,
        }),
      ).rejects.toMatchObject({ code: "COMMAND_FAILED" });
      await expect(
        host.runCommand({
          rootRef: root,
          executable: "node",
          argv: ["-e", "process.exit(0)"],
          cwd: ".",
          envAllowlist: ["PATH"],
          timeoutMs: 5_000,
          commandId: bg.commandId,
        }),
      ).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    } finally {
      await host.cancelCommand(bg.commandId);
      await host.waitBackgroundCommand(bg.commandId);
    }
  });
});

describe("P1-14 & P2 network: REASON_READ_STATUSES, 429 quota non-retry, bodyless GET, 3xx body cancel", () => {
  it("classifies 401/403/404/429 rejection reasons and disables retry on 429 quota-exceeded", async () => {
    const store = makeTemp("prologue-p1-14-store-");
    const host = createNodeHost({ storageRoot: store });
    await host.allowNetwork({ model: true, loopback: true });

    await withServer(
      (req, res) => {
        if (req.url === "/401") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "invalid_api_key" } }));
        } else if (req.url === "/403") {
          res.writeHead(403, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "permission_denied for project" } }));
        } else if (req.url === "/404") {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "model_not_found" } }));
        } else if (req.url === "/429-quota") {
          res.writeHead(429, { "content-type": "application/json", "retry-after": "5" });
          res.end(JSON.stringify({ error: { code: "insufficient_quota" } }));
        } else {
          res.writeHead(429, { "content-type": "application/json", "retry-after": "2" });
          res.end(JSON.stringify({ error: { message: "rate limit reached, slow down" } }));
        }
      },
      async (baseUrl) => {
        const cases: readonly [string, string | undefined, boolean, number | undefined][] = [
          ["/401", "auth-invalid", false, undefined],
          ["/403", "auth-invalid", false, undefined],
          ["/404", "model-not-found", false, undefined],
          ["/429-quota", "quota-exceeded", false, undefined],
          ["/429-rate", undefined, true, 2000],
        ];
        for (const [path, expectedReason, expectedRetryable, expectedRetryAfter] of cases) {
          const handle = await host.prepareModelNetwork({
            channel: "model",
            endpoint: `${baseUrl}${path}`,
            body: new Uint8Array(Buffer.from("{}")),
            timeoutMs: 5_000,
            authScheme: "none",
          });
          await expect(
            host.executeModelNetwork({ handle, onFrame() {} }),
          ).rejects.toMatchObject({
            code: "MODEL_HTTP_ERROR",
            ...(expectedReason === undefined ? {} : { providerReason: expectedReason }),
          });
          const inspected = await host.inspectModelNetwork(handle);
          expect(inspected.retryable).toBe(expectedRetryable);
          expect(inspected.retryAfterMs).toBe(expectedRetryAfter);
        }
      },
    );
  });

  it("omits default content-type on bodyless GET while keeping it on POST, and cancels 3xx bodies", async () => {
    const store = makeTemp("prologue-p2-net-store-");
    let seenGetContentType: string | undefined = "sentinel";
    let seenPostContentType: string | undefined;

    await withServer(
      (req, res) => {
        if (req.url === "/get") {
          seenGetContentType = req.headers["content-type"];
          res.writeHead(200, { "content-type": "text/plain" });
          res.end("ok");
        } else if (req.url === "/post") {
          seenPostContentType = req.headers["content-type"];
          res.writeHead(200, { "content-type": "application/json" });
          res.end("{}");
        } else if (req.url === "/redir") {
          res.writeHead(302, { location: "/get" });
          res.end("redirect body that must be cancelled");
        } else {
          res.writeHead(404);
          res.end();
        }
      },
      async (baseUrl) => {
        const host = createNodeHost({
          storageRoot: store,
          network: { allowedPrivateHosts: [new URL(baseUrl).host] },
        });
        await host.allowNetwork({ web: true, mcp: true, model: true, loopback: true });

        const getHandle = await host.prepareModelNetwork({
          channel: "mcp",
          method: "GET",
          endpoint: `${baseUrl}/redir`,
          body: new Uint8Array(0),
          timeoutMs: 5_000,
          authScheme: "none",
        });
        let body = "";
        const outcome = await host.executeModelNetwork({
          handle: getHandle,
          onFrame(chunk) {
            body += chunk;
          },
        });
        expect(outcome).toBe("completed");
        expect(body).toBe("ok");
        expect(seenGetContentType).toBeUndefined();

        const postHandle = await host.prepareModelNetwork({
          channel: "model",
          method: "POST",
          endpoint: `${baseUrl}/post`,
          body: new Uint8Array(Buffer.from("{}")),
          timeoutMs: 5_000,
          authScheme: "none",
        });
        await host.executeModelNetwork({ handle: postHandle, onFrame() {} });
        expect(seenPostContentType).toBe("application/json");
      },
    );
  });
});

describe("P1-15: Node lease corrupt recovery, atomic renew, and pollMs clamping", () => {
  it("recovers from a corrupt .lease file instead of deadlocking on EEXIST and clamps pollMs", async () => {
    const dir = makeTemp("prologue-p1-15-lease-");
    const resource = "patch:/corrupt-test.ts";
    const stem = createHash("sha256").update(resource).digest("hex");
    writeFileSync(join(dir, `${stem}.lease`), "{corrupt-json", "utf8");

    const now = Date.now();
    const leases = createNodeLeases({
      directory: dir,
      holder: "holder-a",
      now: () => now,
      pollMs: 1e15,
    });

    const lease = await leases.acquire(resource, 10_000);
    expect(lease.resource).toBe(resource);
    const renewed = await leases.renew(lease.id, 20_000);
    expect(renewed.expiresAtMs).toBe(now + 20_000);
    await leases.release(lease.id);
  });

  it("renew throws STORAGE_UNAVAILABLE if the lease directory cannot be written", async () => {
    if (process.getuid?.() === 0) return;
    const dir = makeTemp("prologue-p1-15-ro-");
    const now = Date.now();
    const leases = createNodeLeases({ directory: dir, holder: "holder-ro", now: () => now });
    const lease = await leases.acquire("res-ro", 10_000);
    chmodSync(dir, 0o555);
    try {
      await expect(leases.renew(lease.id, 20_000)).rejects.toMatchObject({
        code: "STORAGE_UNAVAILABLE",
      });
    } finally {
      chmodSync(dir, 0o755);
    }
  });
});

describe("P2: binary changePath/rewind, ghost checkpoints, O_NOFOLLOW, intake, log, env, grants, storage, processes", () => {
  it("preserves binary bytes across changePath and rewind, while keeping includeContents text-only", async () => {
    const project = makeTemp("prologue-p2-bin-");
    const store = makeTemp("prologue-p2-bstore-");
    const srcBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x01]);
    const dstBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x80]);
    writeFileSync(join(project, "src.bin"), srcBytes);
    writeFileSync(join(project, "dst.bin"), dstBytes);

    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    const receipt = await host.changePath({ rootRef: root, path: "src.bin", to: "dst.bin" });
    expect(existsSync(join(project, "src.bin"))).toBe(false);
    expect(readFileSync(join(project, "dst.bin"))).toEqual(srcBytes);

    // Digest-only preview works on binary checkpoints; text content review still refuses with WORKSPACE_NOT_TEXT.
    const digestPreview = await host.previewRewind({
      rootRef: root,
      checkpointId: receipt.checkpointId,
    });
    expect(digestPreview.files).toHaveLength(2);
    await expect(
      host.previewRewind({
        rootRef: root,
        checkpointId: receipt.checkpointId,
        includeContents: true,
        maxBytes: 64 * 1024,
      }),
    ).rejects.toMatchObject({ code: "WORKSPACE_NOT_TEXT" });

    await host.rewindToCheckpoint({
      rootRef: root,
      checkpointId: receipt.checkpointId,
      expectPreview: digestPreview.fingerprint,
    });
    expect(readFileSync(join(project, "src.bin"))).toEqual(srcBytes);
    expect(readFileSync(join(project, "dst.bin"))).toEqual(dstBytes);
  });

  it("removes ghost checkpoints when applyPatch or changePath write fails and rejects symlinks via O_NOFOLLOW", async () => {
    if (process.getuid?.() === 0) return;
    const project = makeTemp("prologue-p2-ghost-");
    const store = makeTemp("prologue-p2-gstore-");
    mkdirSync(join(project, "ro"));
    writeFileSync(join(project, "ro", "a.txt"), "before");
    writeFileSync(join(project, "real.txt"), "real");
    symlinkSync(join(project, "real.txt"), join(project, "link.txt"));

    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    await expect(
      host.applyPatch({
        rootRef: root,
        path: "link.txt",
        baseExists: true,
        baseText: "real",
        nextText: "changed",
      }),
    ).rejects.toMatchObject({ code: "ROOT_PATH_DENIED" });

    chmodSync(join(project, "ro"), 0o555);
    try {
      await expect(
        host.applyPatch({
          rootRef: root,
          path: "ro/a.txt",
          baseExists: true,
          baseText: "before",
          nextText: "after",
        }),
      ).rejects.toMatchObject({ code: "PATCH_APPLY_FAILED" });
      await expect(
        host.changePath({ rootRef: root, path: "ro/a.txt" }),
      ).rejects.toMatchObject({ code: "PATCH_APPLY_FAILED" });
    } finally {
      chmodSync(join(project, "ro"), 0o755);
    }

    const listed = await host.listCheckpoints({ rootRef: root });
    expect(listed).toEqual([]);
    const cpDir = join(store, "checkpoints");
    const files = existsSync(cpDir) ? readdirSync(cpDir) : [];
    expect(files).toEqual([]);
  });

  it("NodeIntake checks stageId before opening FD and removes consumed sources", async () => {
    const project = makeTemp("prologue-p2-intake-");
    const store = makeTemp("prologue-p2-istore-");
    writeFileSync(join(project, "a.txt"), "hello");
    const workspace = new NodeWorkspace([store]);
    const root = workspace.authorize(project).ref;
    const intake = new NodeIntake(workspace, store);

    const openSpy = vi.spyOn(workspace, "openForIntake");
    const source = await intake.open({ rootRef: root, path: "a.txt", maxBytes: 1024 });
    openSpy.mockClear();

    await expect(intake.stage({ source: source.ref, stageId: "../bad" })).rejects.toMatchObject({
      code: "RESOURCE_INTAKE_DENIED",
    });
    expect(openSpy).not.toHaveBeenCalled();

    const receipt = await intake.stage({ source: source.ref, stageId: "ok-1" });
    expect(receipt.byteLength).toBe(5);
    // Source is consumed once staged, preventing unbounded accumulation.
    await expect(intake.stage({ source: source.ref, stageId: "ok-2" })).rejects.toMatchObject({
      code: "RESOURCE_INTAKE_DENIED",
    });
  });

  it("openNodeLog close() awaits in-flight flush before resolving", async () => {
    const dir = makeTemp("prologue-p2-log-");
    const log = await openNodeLog({ directory: dir, name: "audit" });
    const pending = log.append(new Uint8Array(Buffer.from("line-1")));
    await log.close();
    const receipt = await pending;
    expect(receipt.end).toBeGreaterThan(0);
    await expect(log.append(new Uint8Array(Buffer.from("line-2")))).rejects.toMatchObject({
      code: "STORAGE_UNAVAILABLE",
    });
  });

  it("commandEnv strips userinfo case-insensitively", () => {
    const key = "PROLOGUE_TEST_PROXY_CASE";
    process.env[key] = "http://user:pass@proxy.local:8080";
    try {
      const env = commandEnv([key], [key.toLowerCase()]);
      expect(env[key]).toBeUndefined();
    } finally {
      delete process.env[key];
    }
  });

  it("normalizeSandboxGrants folds . and .. in Windows drive and UNC paths without escaping root", () => {
    const drive = normalizeSandboxGrants({
      paths: [
        { path: "C:\\work\\sub\\..\\..\\..\\etc\\./hosts\\", access: "read" },
        { path: "C:/work/./a/../b/", access: "write" },
      ],
    });
    expect(drive.paths).toEqual([
      { path: "C:\\etc\\hosts", access: "read" },
      { path: "C:\\work\\b", access: "write" },
    ]);

    const unc = normalizeSandboxGrants({
      paths: [{ path: "\\\\fileserver\\share\\dir\\..\\..\\secret\\.\\file", access: "read" }],
    });
    expect(unc.paths).toEqual([{ path: "\\\\fileserver\\share\\secret\\file", access: "read" }]);
  });

  it("node storage observations guards limit = NaN", async () => {
    const store = makeTemp("prologue-p2-obs-");
    const host = createNodeHost({ storageRoot: store });
    await host.storage.commit({ kind: "items", id: "i1", expectedVersion: 0, metadata: { ok: true } });
    await host.storage.commit({ kind: "items", id: "i2", expectedVersion: 0, metadata: { ok: true } });
    const obs = host.storage.observations?.("items");
    expect(obs).toBeDefined();
    const page = await obs!.page({ limit: Number.NaN });
    expect(page.observation.ids).toHaveLength(1);
  });

  it("NodeProcesses does not retire a failed spawn (pid === undefined)", async () => {
    const project = makeTemp("prologue-p2-spawn-");
    const store = makeTemp("prologue-p2-sstore-");
    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    await expect(
      host.startBackgroundCommand({
        rootRef: root,
        executable: "definitely-missing-prologue-bin-xyz",
        argv: [],
        cwd: ".",
        envAllowlist: [],
        timeoutMs: 5_000,
        commandId: "never-started-1",
      }),
    ).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    await expect(host.readBackgroundOutput({ commandId: "never-started-1", cursor: 0 })).rejects.toMatchObject({
      code: "COMMAND_FAILED",
      safeMessage: "There is no background command by that id.",
    });
  });

  it("createOutboundTransport catches toResponse RangeError on invalid status instead of crashing", async () => {
    const server = createTcpServer((socket) => {
      socket.once("data", () => {
        socket.end("HTTP/1.1 199 Weird\r\nContent-Length: 0\r\n\r\n");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    if (addr === null || typeof addr === "string") {
      server.close();
      throw new Error("Could not bind loopback TCP server.");
    }
    try {
      const transport = createOutboundTransport({});
      await expect(
        transport.send(`http://127.0.0.1:${addr.port}/bad-status`, {
          method: "GET",
          headers: new Headers(),
          resolvedAddresses: ["127.0.0.1"],
          signal: AbortSignal.timeout(3_000),
          beforeSend: () => {},
        }),
      ).rejects.toThrow(/fetch failed/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("R2 host audit fixes (#2, #3, #4, #6, #7, #8, #9, #10, #11, #12)", () => {
  it("#2 node-lease: does not delete unreadable/EISDIR/in-flight 0-byte leases and never leaks raw host paths", async () => {
    if (process.getuid?.() === 0) return;
    const dir = makeTemp("prologue-r2-lease-");
    const now = Date.now();
    const leases = createNodeLeases({ directory: dir, holder: "holder-a", now: () => now });

    // Unreadable live lease (EACCES): must fail STORAGE_UNAVAILABLE and leave the file intact.
    const resourceA = "patch:/unreadable.ts";
    const stemA = createHash("sha256").update(resourceA).digest("hex");
    const fileA = join(dir, `${stemA}.lease`);
    const payloadA = JSON.stringify({ resource: resourceA, holder: "other", leaseId: "l-other", expiresAtMs: now + 60_000 });
    writeFileSync(fileA, payloadA, "utf8");
    chmodSync(fileA, 0o000);
    try {
      await expect(leases.acquire(resourceA, 10_000)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(existsSync(fileA)).toBe(true);
    } finally {
      chmodSync(fileA, 0o644);
    }
    expect(readFileSync(fileA, "utf8")).toBe(payloadA);

    // Directory at `<stem>.lease` (EISDIR): must fail STORAGE_UNAVAILABLE and never delete it.
    const resourceDir = "patch:/eisdir.ts";
    const stemDir = createHash("sha256").update(resourceDir).digest("hex");
    const dirPath = join(dir, `${stemDir}.lease`);
    mkdirSync(dirPath);
    await expect(leases.acquire(resourceDir, 10_000)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(existsSync(dirPath)).toBe(true);

    // Fresh 0-byte `.lease` file (wx write window): treated as in-flight LEASE_HELD and NOT deleted.
    const resourceEmpty = "patch:/inflight-empty.ts";
    const stemEmpty = createHash("sha256").update(resourceEmpty).digest("hex");
    const emptyFile = join(dir, `${stemEmpty}.lease`);
    writeFileSync(emptyFile, "");
    await expect(leases.acquire(resourceEmpty, 10_000)).rejects.toMatchObject({ code: "LEASE_HELD" });
    expect(existsSync(emptyFile)).toBe(true);

    // Once past the grace window, a stale 0-byte `.lease` file recovers cleanly.
    const past = new Date(Date.now() - 10_000);
    utimesSync(emptyFile, past, past);
    const recovered = await leases.acquire(resourceEmpty, 10_000);
    expect(recovered.resource).toBe(resourceEmpty);
    await leases.release(recovered.id);

    // `chmod 0o000` directory: `finally` rmSync error must not escape or leak host path.
    const lockedDir = makeTemp("prologue-r2-lease-locked-");
    const lockedLeases = createNodeLeases({ directory: lockedDir, holder: "holder-locked", now: () => now });
    chmodSync(lockedDir, 0o000);
    try {
      const err = await lockedLeases.acquire("res-locked", 10_000).then(
        () => null,
        (e: unknown) => e as { code?: string; message?: string; safeMessage?: string },
      );
      expect(err?.code).toBe("STORAGE_UNAVAILABLE");
      expect(`${err?.message ?? ""}${err?.safeMessage ?? ""}`).not.toContain(lockedDir);
    } finally {
      chmodSync(lockedDir, 0o755);
    }
  });

  it("#3 node-checkpoints: Windows fallback (noFollowFlag=0) rejects symlinks with ROOT_PATH_DENIED", () => {
    const dir = makeTemp("prologue-r2-win-symlink-");
    const real = join(dir, "real.txt");
    const link = join(dir, "link.txt");
    writeFileSync(real, "content", "utf8");
    symlinkSync(real, link);

    expect(() => inspectRegularBytesWithFlags(link, 0)).toThrowError(
      expect.objectContaining({ code: "ROOT_PATH_DENIED" }),
    );
    const ok = inspectRegularBytesWithFlags(real, 0);
    expect(ok).toEqual({ exists: true, bytes: Buffer.from("content", "utf8") });
  });

  it("#4 sandbox-grants: rejects invalid UNC server/share segments and Tauri host validates upfront", async () => {
    for (const bad of [
      "\\\\server\\..\\secret",
      "\\\\..\\..\\Windows\\System32",
      "\\\\server\\.",
      "\\\\.\\pipe\\secret",
      "\\\\?\\C:\\Windows",
      "\\\\\\server\\share",
      "\\\\server\\\\share",
      "\\\\server",
    ]) {
      expect(() =>
        normalizeSandboxGrants({ paths: [{ path: bad, access: "read" }] }),
      ).toThrowError(expect.objectContaining({ code: "COMMAND_DENIED" }));
    }

    mockInvoke.mockResolvedValue({});
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: mockInvoke };
    const host = createTauriHost();
    const rootRef = { kind: "authorized-root" as const, id: "r1", revision: 1 as const };
    await expect(
      host.runCommand({
        rootRef,
        executable: "echo",
        argv: ["hi"],
        cwd: ".",
        envAllowlist: [],
        timeoutMs: 1000,
        grants: { paths: [{ path: "\\\\server\\..\\secret", access: "read" }] },
      }),
    ).rejects.toMatchObject({ code: "COMMAND_DENIED" });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("#6 node-processes: openInteractive clears released set and runCommand rejects duplicate active id during cancel teardown", async () => {
    const project = makeTemp("prologue-r2-proc-");
    const store = makeTemp("prologue-r2-proc-store-");
    const workspace = new NodeWorkspace([store]);
    const root = workspace.authorize(project).ref;
    const procs = new NodeProcesses(
      (id, rel, opt) => workspace.resolveForWrite(id, rel, opt),
      (id, rel) => workspace.resolveScript(id, rel),
      new CommandIsolation(store),
      4096,
    );

    // Create enough background output (> 8 * 4096 bytes) to force `retired-id` out of `background` into `released`.
    const retired = await procs.startBackground({
      rootRef: root,
      executable: "node",
      argv: ["-e", "process.stdout.write('x'.repeat(4000))"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5_000,
      commandId: "retired-id",
    });
    await procs.waitBackground(retired.commandId);
    for (let i = 0; i < 10; i += 1) {
      const filler = await procs.startBackground({
        rootRef: root,
        executable: "node",
        argv: ["-e", "process.stdout.write('y'.repeat(4000))"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
        commandId: `filler-${i}`,
      });
      await procs.waitBackground(filler.commandId);
    }
    await expect(procs.readBackground("retired-id", 0)).rejects.toMatchObject({
      safeMessage: expect.stringContaining("output was released"),
    });

    // Reusing `retired-id` for openInteractive must clear `released`.
    await procs.openInteractive({
      rootRef: root,
      executable: "node",
      argv: ["-e", "process.stdin.resume()"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5_000,
      commandId: "retired-id",
    });
    await procs.closeInteractive("retired-id");
    const last = await procs.readBackground("retired-id", 0);
    expect(last.done).toBe(true);
    await expect(procs.readBackground("retired-id", 0)).rejects.toMatchObject({
      safeMessage: "There is no background command by that id.",
    });

    // Cancelling an active background command sets `running[id].cancelled = true` while still in teardown;
    // duplicate runCommand with same id must reject COMMAND_FAILED (not silently return `{ cancelled: true }`).
    const bg = await procs.startBackground({
      rootRef: root,
      executable: "node",
      argv: ["-e", "setTimeout(() => {}, 10000)"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 10_000,
      commandId: "teardown-dup",
    });
    const cancelling = procs.cancelCommand(bg.commandId);
    await expect(
      procs.runCommand({
        rootRef: root,
        executable: "node",
        argv: ["-e", "process.exit(0)"],
        cwd: ".",
        envAllowlist: ["PATH"],
        timeoutMs: 5_000,
        commandId: bg.commandId,
      }),
    ).rejects.toMatchObject({
      code: "COMMAND_FAILED",
      safeMessage: "That command identity is already in use.",
    });
    await cancelling;
    const receipt = await procs.waitBackground(bg.commandId);
    expect(receipt.cancelled).toBe(true);
  });

  it("orders same-millisecond checkpoints across restart independently of the wall clock and file name", async () => {
    const project = makeTemp("cp-order-");
    const storage = makeTemp("cp-data-");
    const workspace = new NodeWorkspace([storage]);
    const root = workspace.authorize(project).ref;
    const open = () => new NodeCheckpoints((id, path) => workspace.resolveForWrite(id, path), storage);
    const first = open();
    const directoryIdentity = first.identityFor(root.id);
    const write = (owner: NodeCheckpoints, id: string, takenAtMs: number, text: string) =>
      owner.remember({ id, directoryIdentity, takenAtMs, before: new Map([["note", text]]), sessionId: "s", runId: undefined });
    write(first, "cp-z", 55, "before");
    write(first, "cp-a", 55, "first edit");
    write(open(), "cp-b", 54, "second edit");
    const reopened = open();
    const history = await reopened.listCheckpoints(root.id, "s");
    expect(history.map(one => [one.checkpointId, one.takenAtMs])).toEqual([["cp-z",55],["cp-a",55],["cp-b",54]]);
    expect(reopened.get(history[1]!.checkpointId)?.before.get("note")).toBe("first edit");
  });

  it("#7 node-checkpoints: strict decodeBase64 rejects corrupt snapshots and remember() writes disk before memory", async () => {
    expect(() => snapshotToBytes({ base64: "not!valid@base64!!!" })).toThrowError(
      expect.objectContaining({ code: "PATCH_APPLY_FAILED" }),
    );

    const project = makeTemp("prologue-r2-cp-proj-");
    const cpDir = makeTemp("prologue-r2-cp-dir-");
    const workspace = new NodeWorkspace([cpDir]);
    const root = workspace.authorize(project).ref;
    const identity = new NodeCheckpoints((id, rel) => workspace.resolveForWrite(id, rel), cpDir).identityFor(root.id);
    writeFileSync(
      join(cpDir, "cp-bad-b64.json"),
      JSON.stringify({
        id: "cp-bad-b64",
        directoryIdentity: identity,
        takenAtMs: 1,
        before: [["a.bin", { base64: "not!valid@base64!!!" }]],
      }),
      "utf8",
    );
    const hydrated = new NodeCheckpoints((id, rel) => workspace.resolveForWrite(id, rel), cpDir);
    expect(await hydrated.listCheckpoints(root.id)).toEqual([]);

    if (process.getuid?.() !== 0) {
      const roCpDir = makeTemp("prologue-r2-cp-ro-");
      const checkpoints = new NodeCheckpoints((id, rel) => workspace.resolveForWrite(id, rel), roCpDir);
      chmodSync(roCpDir, 0o555);
      try {
        expect(() =>
          checkpoints.remember({
            id: "cp-ghost",
            directoryIdentity: identity,
            sessionId: undefined,
            runId: undefined,
            takenAtMs: 2,
            before: new Map([["a.txt", "hello"]]),
          }),
        ).toThrowError(expect.objectContaining({ code: "PATCH_APPLY_FAILED" }));
        expect(checkpoints.get("cp-ghost")).toBeUndefined();
        expect(await checkpoints.listCheckpoints(root.id)).toEqual([]);
      } finally {
        chmodSync(roCpDir, 0o755);
      }
    }
  });

  it("#8 node-mutation: changePath failure wraps in PATCH_APPLY_FAILED without path leak and deduplicates self-move", async () => {
    const project = makeTemp("prologue-r2-mut-");
    const store = makeTemp("prologue-r2-mut-store-");
    writeFileSync(join(project, "a.txt"), "hello", "utf8");
    const host = createNodeHost({ storageRoot: store });
    await host.declareSandbox({ posture: "workspace-write" });
    const root = (await host.authorizeRoot({ path: project })).ref;

    const selfMove = await host.changePath({ rootRef: root, path: "a.txt", to: "./a.txt" });
    const preview = await host.previewRewind({ rootRef: root, checkpointId: selfMove.checkpointId });
    expect(preview.files).toHaveLength(1);

    if (process.getuid?.() !== 0) {
      mkdirSync(join(project, "ro"));
      writeFileSync(join(project, "ro", "b.txt"), "x", "utf8");
      chmodSync(join(project, "ro"), 0o555);
      try {
        const err = await host.changePath({ rootRef: root, path: "ro/b.txt" }).then(
          () => null,
          (e: unknown) => e as { code?: string; message?: string; safeMessage?: string },
        );
        expect(err?.code).toBe("PATCH_APPLY_FAILED");
        expect(`${err?.message ?? ""}${err?.safeMessage ?? ""}`).not.toContain(project);
      } finally {
        chmodSync(join(project, "ro"), 0o755);
      }
    }
  });

  it("#9 node-intake: closes sink before removing temp on stage/holdBytes write failure without leaking host paths", async () => {
    const project = makeTemp("prologue-r2-intake-");
    const store = makeTemp("prologue-r2-intake-store-");
    writeFileSync(join(project, "a.txt"), "hello", "utf8");
    const workspace = new NodeWorkspace([store]);
    const root = workspace.authorize(project).ref;
    const intake = new NodeIntake(workspace, store);

    const source = await intake.open({ rootRef: root, path: "a.txt", maxBytes: 1024 });
    // Force `seal()` to throw while `sink` is open so we exercise catch -> closeSink -> removeTemp.
    vi.spyOn(intake as unknown as { seal: () => Buffer }, "seal").mockImplementation(() => {
      throw new Error("boom-seal");
    });

    const stageErr = await intake.stage({ source: source.ref, stageId: "s-fail" }).then(
      () => null,
      (e: unknown) => e as { code?: string; message?: string; safeMessage?: string },
    );
    expect(stageErr?.code).toBe("RESOURCE_INTAKE_DENIED");
    expect(`${stageErr?.message ?? ""}${stageErr?.safeMessage ?? ""}`).not.toContain(store);

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const holdErr = await intake.holdBytes({ stageId: "h-fail", bytes: png }).then(
      () => null,
      (e: unknown) => e as { code?: string; message?: string; safeMessage?: string },
    );
    expect(holdErr?.code).toBe("RESOURCE_INTAKE_DENIED");
    expect(`${holdErr?.message ?? ""}${holdErr?.safeMessage ?? ""}`).not.toContain(store);

    // Verify no `.partial` files left behind in intake directory.
    const intakeRoot = join(store, "intake");
    const walkPartials = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((entry) => {
        const p = join(d, entry.name);
        if (entry.isDirectory()) return walkPartials(p);
        return entry.name.endsWith(".partial") ? [p] : [];
      });
    expect(walkPartials(intakeRoot)).toEqual([]);
  });

  it("#10 tauri-model-network: cancelModelNetwork aborts a pending connect() call immediately", async () => {
    mockInvoke.mockResolvedValue(undefined);
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: mockInvoke };
    let resolveConnect!: (api: TauriIpc) => void;
    const connectPromise = new Promise<TauriIpc>((resolve) => {
      resolveConnect = resolve;
    });
    const dispatch = createTauriModelDispatch(() => connectPromise);
    const pending = dispatch.executeModelNetwork({
      handle: { id: "connect-wait" },
      onFrame() {},
    });
    await dispatch.cancelModelNetwork({ id: "connect-wait" });
    await expect(pending).resolves.toBe("cancelled");
    resolveConnect({ invoke: mockInvoke, Channel: FakeChannel as unknown as TauriIpc["Channel"] });
  });

  it("#11 & #12 node-network: cancelled 429 rejection does not set retryable:true and billing URL does not falsely trigger quota-exceeded", async () => {
    expect(
      classifyProviderRejection(
        "Rate limit reached; visit https://platform.example.com/settings/billing for tier details.",
      ),
    ).toBeUndefined();
    expect(classifyProviderRejection('{"error":{"code":"billing_hard_limit_reached"}}')).toBe("quota-exceeded");

    const store = makeTemp("prologue-r2-net-");
    const host = createNodeHost({ storageRoot: store });
    await host.allowNetwork({ model: true, loopback: true });

    let releaseServer!: () => void;
    let headersSent!: () => void;
    const sent = new Promise<void>((resolve) => {
      headersSent = resolve;
    });
    await withServer(
      (_req, res) => {
        res.writeHead(429, { "content-type": "application/json", "retry-after": "5" });
        res.flushHeaders();
        headersSent();
        releaseServer = () => {
          if (!res.writableEnded) res.end();
        };
      },
      async (baseUrl) => {
        try {
          const handle = await host.prepareModelNetwork({
            channel: "model",
            endpoint: `${baseUrl}/429-stall`,
            body: new Uint8Array(Buffer.from("{}")),
            timeoutMs: 10_000,
            authScheme: "none",
          });
          const pending = host.executeModelNetwork({ handle, onFrame() {} });
          await sent;
          await host.cancelModelNetwork(handle);
          await expect(pending).resolves.toBe("cancelled");
          const inspected = await host.inspectModelNetwork(handle);
          expect(inspected.status).toBe("cancelled");
          expect(inspected.retryable).toBe(false);
          expect(inspected.retryAfterMs).toBeUndefined();
        } finally {
          releaseServer?.();
        }
      },
    );
  });
});
