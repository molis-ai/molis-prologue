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
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { normalizeSandboxGrants } from "../src/host/core/sandbox-grants.js";
import { commandEnv } from "../src/host/plugin/node-command-env.js";
import { NodeIntake } from "../src/host/plugin/node-intake.js";
import { createNodeLeases } from "../src/host/plugin/node-lease.js";
import { openNodeLog } from "../src/host/plugin/node-log.js";
import { createOutboundTransport } from "../src/host/plugin/node-outbound.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";
import { createTauriHost } from "../src/host/plugin/tauri.js";
import { PLUGIN } from "../src/host/plugin/tauri-ipc.js";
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
  it("searchFiles skips .env, .ssh, .aws, private .pem while keeping templates and normal files", async () => {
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
    const root = (await host.authorizeRoot({ path: project })).ref;
    const found = await host.searchFiles({ rootRef: root, query: "NEEDLE_TOKEN", path: "." });
    const paths = found.matches.map((one) => one.path).sort();
    expect(paths).toEqual([".env.example", "cert.pem", "nested/safe.txt"]);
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
      ).rejects.toBeDefined();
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
    const log = openNodeLog({ directory: dir, name: "audit" });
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
