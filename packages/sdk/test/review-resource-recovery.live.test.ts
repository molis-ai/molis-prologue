import { openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError } from "../src/kernel/core/index.js";
import { createRuntime, type ExactRef, type PrologueError, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.review-resource.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/review-resource-recovery-child.mjs", import.meta.url));

let root: string | undefined;

afterEach(() => {
  if (root !== undefined) {
    rmSync(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

type ResourceRef = ExactRef<"resource">;

async function fromChild(mode: "pending" | "resources" | "memory"): Promise<{
  temp: string;
  before: Record<string, unknown>;
}> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-"));
  root = temp;
  mkdirSync(join(temp, "project"));
  writeFileSync(join(temp, "project/draft.txt"), "Original\n");
  writeFileSync(join(temp, "project/unrelated.txt"), "Unrelated user work\n");
  const child = spawn(process.execPath, [CHILD, temp, mode], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    const before = await new Promise<Record<string, unknown>>((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(
        () => reject(new Error("Producer did not reach its boundary: " + err.slice(-600))),
        15_000,
      );
      child.stderr?.on("data", (chunk) => {
        err += chunk;
      });
      child.stdout?.on("data", (chunk) => {
        out += chunk;
        const end = out.indexOf("\n");
        if (end >= 0) {
          clearTimeout(timer);
          resolve(JSON.parse(out.slice(0, end)) as Record<string, unknown>);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-600)));
      });
    });
    await stop(child);
    return { temp, before };
  } catch (error) {
    await stop(child);
    throw error;
  }
}

async function readAll(runtime: Runtime, ref: ResourceRef): Promise<Uint8Array> {
  const handle = runtime.resources.inspect(ref);
  if (handle === undefined) {
    throw new Error("review resource unavailable");
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
    if (offset > handle.byteLength) {
      throw new Error("review read exceeded declared length");
    }
  }
  if (offset !== handle.byteLength) {
    throw new Error(`incomplete review: got ${offset}, declared ${handle.byteLength}`);
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

describe("真实进程被强杀后仍能按原引用读回审查正文", () => {
  it("公开消费者读完 Rewind Review 后立刻 SIGKILL，新 Runtime 得到完整原文", async () => {
    const { temp, before } = await fromChild("pending");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    let writeCalls = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
      rewindToCheckpoint: async () => {
        writeCalls += 1;
        throw new Error("Recovery unexpectedly restored a file");
      },
      applyPatch: async () => {
        writeCalls += 1;
        throw new Error("Recovery unexpectedly wrote a file");
      },
      runCommand: async () => {
        writeCalls += 1;
        throw new Error("Recovery unexpectedly ran a command");
      },
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + String(before.fingerprint) })).state).toBe(
        "not-dispatched",
      );
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Edited\n");
      expect(readFileSync(join(temp, "project/unrelated.txt"), "utf8")).toBe("Unrelated user work\n");
      const resource = before.resource as ResourceRef;
      const bytes = await readAll(runtime, resource);
      expect(Buffer.from(bytes).toString("base64")).toBe(before.bytes);
      const review = JSON.parse(Buffer.from(bytes).toString("utf8")) as {
        kind: string;
        version: number;
        sessionId: string;
        checkpointId: string;
        operationKey: string;
        files: readonly {
          path: string;
          current: { exists: boolean; text: string };
          restored: { exists: boolean; text: string };
        }[];
      };
      expect(review).toEqual({
        ...review,
        kind: "workspace-rewind",
        version: 1,
        sessionId: (before.session as { id: string }).id,
        checkpointId: before.checkpointId,
        operationKey: "restart-pending",
        files: [
          {
            path: "draft.txt",
            current: { exists: true, text: "Edited\n" },
            restored: { exists: true, text: "Original\n" },
          },
        ],
      });
      expect(runtime.resources.inspect(resource)).toMatchObject({
        ref: resource,
        mediaKind: "json",
      });
      expect(modelCalls).toBe(0);
      expect(writeCalls).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("空正文、非空和跨块内容在 SIGKILL 后仍按原引用逐字节一致", async () => {
    const { temp, before } = await fromChild("resources");
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      const empty = await readAll(runtime, before.empty as ResourceRef);
      const small = await readAll(runtime, before.small as ResourceRef);
      const chunked = await readAll(runtime, before.chunked as ResourceRef);
      expect(Buffer.from(empty).toString("utf8")).toBe("");
      expect(Buffer.from(small).toString("utf8")).toBe("hello");
      expect(Buffer.from(chunked).toString("utf8")).toBe("0123456789abcdef0123456789");
      expect(runtime.resources.inspect(before.empty as ResourceRef)?.byteLength).toBe(0);
      expect(runtime.resources.inspect(before.chunked as ResourceRef)?.byteLength).toBe(26);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("普通内存 publish 被强杀后不能读回", async () => {
    const { temp, before } = await fromChild("memory");
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      const resource = before.resource as ResourceRef;
      expect(runtime.resources.inspect(resource)).toBeUndefined();
      expect((await failure(() => runtime.resources.readChunk(resource, 0))).code).toBe(
        "RESOURCE_NOT_PUBLISHED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("跨 App 不能读回该资源", async () => {
    const { temp, before } = await fromChild("resources");
    const runtime = await createRuntime({
      app: { appId: "prologue.review-resource.other", appVersion: "0.1.0" },
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      expect(runtime.resources.inspect(before.small as ResourceRef)).toBeUndefined();
      expect((await failure(() => runtime.resources.readChunk(before.small as ResourceRef, 0))).code).toBe(
        "RESOURCE_NOT_PUBLISHED",
      );
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);
});

describe("持久发布提交失败时待审和目标写入为零", () => {
  it("拒绝真实提交：不公布待审，磁盘不变，后续新操作仍可继续", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-fail-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    writeFileSync(join(temp, "project/draft.txt"), "Original\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let failPublish = true;
    const host = {
      ...actual,
      storage: {
        get: (input: { kind: string; id: string }) => actual.storage.get(input),
        list: (input: { kind: string; limit?: number; cursor?: string }) => actual.storage.list(input),
        commit: (input: Parameters<typeof actual.storage.commit>[0]) => actual.storage.commit(input),
        commitBatch: async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
          if (failPublish && inputs.some((item) => String(item.kind).includes("published-resource"))) {
            throw createPrologueError(
              "STORAGE_QUOTA_EXCEEDED",
              "The local store ran out of space; nothing was committed.",
            );
          }
          return actual.storage.commitBatch(inputs);
        },
        remove: (input: Parameters<typeof actual.storage.remove>[0]) => actual.storage.remove(input),
        purge: (input: { kind: string; id: string }) => actual.storage.purge(input),
        discard: (input: { kind: string; id: string }) => actual.storage.discard(input),
        readSecure: (input: { kind: string; id: string }) => actual.storage.readSecure(input),
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
    });
    try {
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const now = await runtime.readClock();
      const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
      const error = await failure(() => mutator.applyPatch(plan, now));
      expect(error.code).toBe("STORAGE_QUOTA_EXCEEDED");
      expect(runtime.effects.openEffects()).toEqual([]);
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Original\n");
      await runtime.shutdown();

      failPublish = false;
      const allowed = await createRuntime({
        app: APP,
        host: actual,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } }],
      });
      try {
        const nextRoot = (await allowed.workspace.authorize({ path: join(temp, "project") })).ref;
        const next = allowed.createMutator({ rootRef: nextRoot, mode: "build" });
        const nextPlan = await next.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
        await next.applyPatch(nextPlan, await allowed.readClock());
        expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Edited\n");
      } finally {
        await allowed.shutdown();
      }
    } finally {
      if (runtime.state !== "stopped") {
        await runtime.shutdown();
      }
    }
  });

  it("提交挂起时不公布待审，也不靠 shutdown 刷盘", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-hang-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    writeFileSync(join(temp, "project/draft.txt"), "Original\n");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const host = {
      ...actual,
      storage: {
        get: (input: { kind: string; id: string }) => actual.storage.get(input),
        list: (input: { kind: string; limit?: number; cursor?: string }) => actual.storage.list(input),
        commit: (input: Parameters<typeof actual.storage.commit>[0]) => actual.storage.commit(input),
        commitBatch: async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
          if (inputs.some((item) => String(item.kind).includes("published-resource"))) {
            await new Promise(() => {});
          }
          return actual.storage.commitBatch(inputs);
        },
        remove: (input: Parameters<typeof actual.storage.remove>[0]) => actual.storage.remove(input),
        purge: (input: { kind: string; id: string }) => actual.storage.purge(input),
        discard: (input: { kind: string; id: string }) => actual.storage.discard(input),
        readSecure: (input: { kind: string; id: string }) => actual.storage.readSecure(input),
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
    });
    try {
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const mutator = runtime.createMutator({ rootRef, mode: "build" });
      const plan = await mutator.preparePatch({ path: "draft.txt", nextText: "Edited\n" });
      void mutator.applyPatch(plan, await runtime.readClock());
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(runtime.effects.openEffects()).toEqual([]);
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Original\n");
    } finally {
      await runtime.shutdown();
    }
  });
});

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("公开入口上的持久读取与撤销收口", () => {
  it("恰好 65536 字节的持久资源在声明长度处读到既有 EOF", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-eof-"));
    root = temp;
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      const body = Uint8Array.from({ length: 65536 }, (_, i) => (i * 17 + Math.floor(i / 251)) % 256);
      const stage = runtime.resources.stage({
        mediaKind: "binary",
        byteLength: body.byteLength,
        label: "exact-block",
      });
      for (let at = 0; at < body.byteLength; at += 19001) {
        stage.write(body.subarray(at, at + 19001));
      }
      const handle = await stage.publishDurable();
      const recovered = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot: join(temp, "store") }),
        preset: "local-agent",
      });
      try {
        expect(await readAll(recovered, handle.ref)).toEqual(body);
        expect(await recovered.resources.readChunk(handle.ref, handle.byteLength, 23003)).toEqual({
          offset: handle.byteLength,
          bytes: new Uint8Array(0),
          done: true,
        });
      } finally {
        await recovered.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it("截短一字节的加密分块明确报 STORAGE_RECONCILE_REQUIRED", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-trunc-"));
    root = temp;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const written: Parameters<typeof actual.storage.commit>[0][] = [];
    const host = {
      ...actual,
      storage: {
        get: (input: { kind: string; id: string }) => actual.storage.get(input),
        list: (input: { kind: string; limit?: number; cursor?: string }) => actual.storage.list(input),
        commit: async (input: Parameters<typeof actual.storage.commit>[0]) => {
          written.push(input);
          return actual.storage.commit(input);
        },
        commitBatch: async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
          written.push(...inputs);
          return actual.storage.commitBatch(inputs);
        },
        remove: (input: Parameters<typeof actual.storage.remove>[0]) => actual.storage.remove(input),
        purge: (input: { kind: string; id: string }) => actual.storage.purge(input),
        discard: (input: { kind: string; id: string }) => actual.storage.discard(input),
        readSecure: (input: { kind: string; id: string }) => actual.storage.readSecure(input),
      },
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const body = new TextEncoder().encode("A bounded review with unabridged content.\n".repeat(4000));
      const stage = runtime.resources.stage({
        mediaKind: "binary",
        byteLength: body.byteLength,
        label: "truncated-chunk",
      });
      for (let at = 0; at < body.byteLength; at += 19001) {
        stage.write(body.subarray(at, at + 19001));
      }
      const handle = await stage.publishDurable();
      const chunk = written.find(
        (input) =>
          input.secureBody !== undefined &&
          Buffer.from(input.secureBody.subarray(0, 20)).equals(Buffer.from(body.subarray(0, 20))),
      );
      if (chunk === undefined) {
        throw new Error("Publication did not commit its encrypted content through the real Host.");
      }
      const held = await actual.storage.get({ kind: chunk.kind, id: chunk.id });
      await actual.storage.commit({
        ...chunk,
        expectedVersion: held!.version,
        secureBody: chunk.secureBody!.subarray(0, chunk.secureBody!.length - 1),
      });
      const recovered = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot: join(temp, "store") }),
        preset: "local-agent",
      });
      try {
        const outcome = await (async () => {
          try {
            const first = await recovered.resources.readChunk(handle.ref, 0, 65536);
            const following = await recovered.resources.readChunk(handle.ref, first.bytes.length, 65536);
            return {
              kind: "read" as const,
              firstBytes: first.bytes.length,
              followingBytes: following.bytes.length,
              followingDone: following.done,
            };
          } catch (error) {
            return { kind: "error" as const, code: (error as PrologueError).code };
          }
        })();
        expect(outcome).toEqual({ kind: "error", code: "STORAGE_RECONCILE_REQUIRED" });
      } finally {
        await recovered.shutdown();
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it.each(["revoke", "collect"] as const)(
    "已完成的 %s 在迟到提交尚未回执时仍然有效",
    async (operation) => {
      const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-race-"));
      root = temp;
      const actual = createNodeHost({ storageRoot: join(temp, "store") });
      const entered = deferred();
      const write = deferred();
      const committed = deferred();
      const ack = deferred();
      let armed = false;
      let claimed = false;
      const host = {
        ...actual,
        storage: {
          get: (input: { kind: string; id: string }) => actual.storage.get(input),
          list: (input: { kind: string; limit?: number; cursor?: string }) => actual.storage.list(input),
          commit: (input: Parameters<typeof actual.storage.commit>[0]) => actual.storage.commit(input),
          commitBatch: async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
            if (!armed || claimed) {
              return actual.storage.commitBatch(inputs);
            }
            claimed = true;
            entered.resolve();
            await write.promise;
            const result = await actual.storage.commitBatch(inputs);
            committed.resolve();
            await ack.promise;
            return result;
          },
          remove: (input: Parameters<typeof actual.storage.remove>[0]) => actual.storage.remove(input),
          purge: (input: { kind: string; id: string }) => actual.storage.purge(input),
          discard: (input: { kind: string; id: string }) => actual.storage.discard(input),
          readSecure: (input: { kind: string; id: string }) => actual.storage.readSecure(input),
        },
      };
      const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
      const body = new TextEncoder().encode("A revoked Review must not survive a late storage reply.");
      const pending = runtime.resources.stage({
        mediaKind: "text",
        byteLength: body.byteLength,
        label: "late-ack",
      });
      pending.write(body);
      armed = true;
      const publishing = pending.publishDurable().then(
        () => undefined,
        () => undefined,
      );
      let cleaning: Promise<void> | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await entered.promise;
        if (operation === "collect") {
          pending.discard();
          cleaning = runtime.collectResources().then((receipt) => {
            expect(receipt.purged).toContainEqual(pending.ref);
          });
        } else {
          cleaning = runtime.resources.revoke(pending.ref);
        }
        const cleanedBeforeCommit = await Promise.race([
          cleaning.then(() => true),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 300);
          }),
        ]);
        clearTimeout(timer);
        write.resolve();
        await committed.promise;
        if (cleanedBeforeCommit) {
          const recovered = await createRuntime({
            app: APP,
            host: createNodeHost({ storageRoot: join(temp, "store") }),
            preset: "local-agent",
          });
          try {
            expect(recovered.resources.inspect(pending.ref)).toBeUndefined();
            expect((await failure(() => recovered.resources.readChunk(pending.ref, 0))).code).toBe(
              "RESOURCE_NOT_PUBLISHED",
            );
          } finally {
            await recovered.shutdown();
          }
        }
        ack.resolve();
        await Promise.all([publishing, cleaning]);
        const recovered = await createRuntime({
          app: APP,
          host: createNodeHost({ storageRoot: join(temp, "store") }),
          preset: "local-agent",
        });
        try {
          expect(recovered.resources.inspect(pending.ref)).toBeUndefined();
          expect((await failure(() => recovered.resources.readChunk(pending.ref, 0))).code).toBe(
            "RESOURCE_NOT_PUBLISHED",
          );
        } finally {
          await recovered.shutdown();
        }
      } finally {
        clearTimeout(timer);
        write.resolve();
        ack.resolve();
        await publishing;
        await cleaning;
        await runtime.shutdown();
      }
    },
  );

  it("Host 吸入销毁首次失败后，明确重试会真正再销毁", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-review-resource-intake-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    const body = "Synthetic imported resource to revoke.";
    writeFileSync(join(temp, "project/imported.txt"), body);
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let reject = false;
    let destroyCalls = 0;
    const intake = new Proxy(actual.intake!, {
      get(target, key) {
        if (key === "destroy") {
          return async (input: Parameters<typeof target.destroy>[0]) => {
            destroyCalls += 1;
            if (reject) {
              throw Object.assign(new Error("Synthetic Host intake destruction refused"), {
                code: "STORAGE_CONFLICT",
              });
            }
            return target.destroy(input);
          };
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const runtime = await openForInspection({
      app: APP,
      host: { ...actual, intake },
      preset: "local-agent",
    });
    try {
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const batch = runtime.beginIntake(rootRef);
      const item = await batch.add("imported.txt");
      await batch.publish();
      const hosted = resourceOwner(runtime).hostRefOf(item.ref);
      if (hosted === undefined) {
        throw new Error("Published intake did not expose a Host ref.");
      }
      reject = true;
      try {
        expect((await failure(() => runtime.resources.revoke(item.ref))).code).toBe("STORAGE_CONFLICT");
      } finally {
        reject = false;
      }
      expect(runtime.resources.inspect(item.ref)).toBeUndefined();
      const afterFail = await actual.intake!.read({ stageId: hosted.stageId, offset: 0, length: 100 });
      expect(new TextDecoder().decode(afterFail.bytes)).toBe(body);
      await runtime.resources.revoke(item.ref);
      const stillReadable = await actual
        .intake!.read({ stageId: hosted.stageId, offset: 0, length: 100 })
        .then((result) => new TextDecoder().decode(result.bytes), () => null);
      expect({ destroyCalls, stillReadable }).toEqual({ destroyCalls: 2, stillReadable: null });
      expect(readFileSync(join(temp, "project/imported.txt"), "utf8")).toBe(body);
    } finally {
      await runtime.shutdown();
    }
  });
});
