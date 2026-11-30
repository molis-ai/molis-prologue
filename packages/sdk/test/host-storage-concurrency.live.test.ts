import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";

/** 先 build SDK；子进程消费真实构建入口，独立 event loop 无法替 Host 串行。 */
const sdk = new URL("../dist/index.js", import.meta.url).href;
const nodeSdk = new URL("../dist/node.js", import.meta.url).href;
async function race(mode: "storage" | "runtime") {
  const dir = mkdtempSync(join(tmpdir(), "prologue-storage-process-"));
  const worker = `
    import {createNodeHost} from ${JSON.stringify(nodeSdk)};
    import {createRuntime} from ${JSON.stringify(sdk)};
    import {appendFileSync} from 'node:fs';
    const host=createNodeHost({storageRoot:process.argv[1]});
    const runtime=${mode === "runtime" ? "await createRuntime({app:{appId:'prologue.cas.live',appVersion:'0.1.0'},host})" : "undefined"};
    process.send('ready');
    process.once('message',async()=>{
      try {
        ${mode === "runtime" ? `await runtime.idempotent({command:'once',key:'one',fingerprint:'f'.repeat(4000000)},async()=>{appendFileSync(process.argv[1]+'/effects','effect\\n');await new Promise(r=>setTimeout(r,100));return 'original'});` : `await host.storage.commit({kind:'race',id:'one',expectedVersion:0,metadata:{body:'x'.repeat(4000000)}});`}
        process.send('committed');
      } catch(error) { process.send(error.code??String(error)); }
      await runtime?.shutdown();
      process.disconnect();
    });`;
  const children: ReturnType<typeof spawn>[] = [];
  try {
    const host = createNodeHost({ storageRoot: dir });
    await host.storage.commit({ kind: "seed", id: "key", expectedVersion: 0, metadata: {}, secureBody: new Uint8Array([1]) });
    const workers = Array.from({ length: 4 }, () => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", worker, dir], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
      children.push(child);
      let ready!: () => void;
      let rejectStart!: (error: Error) => void;
      let result!: (value: string) => void;
      let reject!: (error: Error) => void;
      const started = new Promise<void>((resolve, fail) => { ready = resolve; rejectStart = fail; });
      const finished = new Promise<string>((resolve, fail) => { result = resolve; reject = fail; });
      void finished.catch(() => undefined);
      const timer = setTimeout(() => { const error = new Error("worker did not become ready"); rejectStart(error); reject(error); }, 5000);
      let errors = "";
      child.stderr?.on("data", (chunk: Buffer) => { errors += chunk.toString(); });
      child.on("message", (message) => { if (message === "ready") { clearTimeout(timer); ready(); } else result(String(message)); });
      child.on("error", (error) => { clearTimeout(timer); rejectStart(error); reject(error); });
      const exited = new Promise<void>((resolve) => child.once("exit", (code) => { clearTimeout(timer); if (code !== 0) { const error = new Error(errors || `worker exited ${code}`); rejectStart(error); reject(error); } resolve(); }));
      return { child, started, finished, exited };
    });
    await Promise.all(workers.map((one) => one.started));
    for (const one of workers) one.child.send("go");
    const results = await Promise.all(workers.map((one) => one.finished));
    await Promise.all(workers.map((one) => one.exited));
    expect(results.filter((one) => one === "committed")).toHaveLength(1);
    expect(results.filter((one) => one !== "committed").every((one) => one === "STORAGE_CONFLICT" || one === "STORAGE_RECONCILE_REQUIRED")).toBe(true);
    if (mode === "runtime") expect(readFileSync(join(dir, "effects"), "utf8")).toBe("effect\n");
    else expect((await host.storage.get({ kind: "race", id: "one" }))?.version).toBe(1);
  } finally {
    await Promise.all(children.map(async (child) => {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
        child.kill("SIGKILL");
        await exited;
      }
    }));
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("真实多进程存储 CAS 与幂等副作用", () => {
  it.each(["storage", "runtime"] as const)("%s 同一版本只有一个写主人", async (mode) => { await race(mode); }, 20_000);
  it("写进程死在事务中途：SQLite 自己回滚，已提交的那一版原样，之后照常按版本写——没有要人清的遗留锁", async () => {
    const dir = mkdtempSync(join(tmpdir(), "prologue-storage-crash-"));
    let child: ReturnType<typeof spawn> | undefined;
    try {
      const host = createNodeHost({ storageRoot: dir });
      await host.storage.commit({ kind: "held", id: "one", expectedVersion: 0, metadata: { done: true } });
      // 真实生产写入口：在 SQLite 写锁里、提交之前把进程挂住，再从外面强杀。
      const worker = `import {createNodeHost} from ${JSON.stringify(nodeSdk)};
        const host=createNodeHost({storageRoot:process.argv[1]});
        const proto=Object.getPrototypeOf(host.storage);
        const envelopeFor=proto.envelopeFor;
        proto.envelopeFor=function(...args){const out=envelopeFor.apply(this,args);process.send('locked');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);return out;};
        await host.storage.commit({kind:'held',id:'one',expectedVersion:1,metadata:{done:false}});`;
      child = spawn(process.execPath, ["--input-type=module", "-e", worker, dir], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
      const held = child;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("writer did not take the write lock")), 5000);
        held.once("message", () => { clearTimeout(timer); resolve(); });
        held.once("error", (error) => { clearTimeout(timer); reject(error); });
        held.once("exit", () => { clearTimeout(timer); reject(new Error("writer exited before taking the lock")); });
      });
      const exited = new Promise<void>((resolve) => held.once("exit", () => resolve()));
      held.kill("SIGKILL");
      await exited;
      expect((await host.storage.get({ kind: "held", id: "one" }))?.metadata).toEqual({ done: true });
      await expect(host.storage.commit({ kind: "held", id: "one", expectedVersion: 1, metadata: { done: "again" } })).resolves.toMatchObject({ version: 2 });
      await expect(createNodeHost({ storageRoot: dir }).storage.commit({ kind: "held", id: "one", expectedVersion: 2, metadata: {} }))
        .resolves.toMatchObject({ version: 3 });
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise<void>((resolve) => child!.once("exit", () => resolve()));
        child.kill("SIGKILL");
        await exited;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("批次里任一条版本不对就整批不写，之后照常可写", async () => {
    const dir = mkdtempSync(join(tmpdir(), "prologue-storage-batch-"));
    try {
      const host = createNodeHost({ storageRoot: dir });
      await host.storage.commit({ kind: "batch", id: "z", expectedVersion: 0, metadata: { original: true } });
      await expect(host.storage.commitBatch([
        { kind: "batch", id: "a", expectedVersion: 0, metadata: { created: true } },
        { kind: "batch", id: "z", expectedVersion: 7, metadata: { original: false } },
      ])).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await host.storage.get({ kind: "batch", id: "a" })).toBeUndefined();
      expect((await host.storage.get({ kind: "batch", id: "z" }))?.metadata).toEqual({ original: true });
      await expect(host.storage.commitBatch([{ kind: "batch", id: "a", expectedVersion: 0, metadata: {} }, { kind: "batch", id: "a", expectedVersion: 0, metadata: {} }]))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await expect(host.storage.commit({ kind: "batch", id: "a", expectedVersion: 0, metadata: {} })).resolves.toMatchObject({ version: 1 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
