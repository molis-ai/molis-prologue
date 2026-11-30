import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createRuntime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

// 数一数 Host 吸入那一侧真读了多少字节（只在点名的那一段里数）。
const counter = vi.hoisted(() => ({ on: false, bytes: 0 }));
vi.mock("node:fs", async (load) => {
  const real = await load<typeof import("node:fs")>();
  const readSync = ((...args: Parameters<typeof real.readSync>) => {
    const got = (real.readSync as (...a: Parameters<typeof real.readSync>) => number)(...args);
    if (counter.on) counter.bytes += got;
    return got;
  }) as typeof real.readSync;
  return { ...real, readSync, default: { ...real, readSync } };
});

it("签发之后文件被灌大：暂存只读到签发长度再多一个字节就拒，不跟着读到 EOF", async () => {
  const directory = mkdtempSync(join(tmpdir(), "intake-bounded-"));
  const store = join(directory, "store");
  writeFileSync(join(directory, "a.txt"), "aaaa");
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: { appId: "prologue.intake.bounded", appVersion: "1.0.0" }, host, preset: "local-agent" });
  try {
    const rootRef = (await runtime.workspace.authorize({ path: directory })).ref;
    const source = await host.intake!.open({ rootRef, path: "a.txt", maxBytes: 1024 });
    expect(source.byteLength).toBe(4);
    // 签发之后有人往里灌了 8 MiB。
    appendFileSync(join(directory, "a.txt"), new Uint8Array(8 * 1024 * 1024));
    counter.bytes = 0;
    counter.on = true;
    await expect(host.intake!.stage({ source: source.ref, stageId: "s1" })).rejects.toMatchObject({ code: "RESOURCE_INTAKE_DENIED" });
    counter.on = false;
    // 读了 4 + 1 个字节就看出来变了，没有把 8 MiB 搬进暂存。
    expect(counter.bytes).toBe(5);
  } finally {
    counter.on = false;
    await runtime.shutdown();
    rmSync(directory, { recursive: true, force: true });
  }
});
