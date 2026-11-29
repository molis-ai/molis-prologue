import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryScope, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-list-scopes", appVersion: "1.0.0" };
const USER = { scope: "user" as const, owner: "alice" };
const PROJECT = { scope: "project" as const, owner: "e74cb036-2310-4c49-9990-61c87071d599" };
const OTHER = { scope: "user" as const, owner: "bob" };
const roots: string[] = [], runtimes: Runtime[] = [];

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function ready() {
  const root = mkdtempSync(join(tmpdir(), "prologue-list-scopes-"));
  roots.push(root);
  const fixture = memoryFixture(APP.appId, [USER, PROJECT, OTHER], ["write", "read"]);
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), config: fixture.config, memoryAuthority: fixture.memoryAuthority });
  runtimes.push(runtime);
  return runtime;
}

const write = (scope: { readonly scope: MemoryScope; readonly owner: string }, idempotencyKey: string, text: string) =>
  ({ ...scope, idempotencyKey, text, origin: "person" });

describe("complete granted collection reads", () => {
  it("reads several scopes in one call, de-duplicated and in scope order, with a final authorization", async () => {
    const runtime = await ready();
    const user = await runtime.memory.write(write(USER, "u1", "keep the user note"));
    const project = await runtime.memory.write(write(PROJECT, "p1", "keep the project note"));
    const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
    const listed = await view.listScopes({ scopes: [USER, PROJECT, USER], readMode: "explicit" });
    expect(listed.map((one) => one.ref.id)).toEqual([user.ref.id, project.ref.id]);
    expect(listed.map((one) => one.text)).toEqual(["keep the user note", "keep the project note"]);
    expect(await view.listScopes({ scopes: [] })).toEqual([]);
    // Recall over no scopes is "nothing to look at", not an invalid query.
    expect(await view.recall({ receiptId: "empty", scopes: [] })).toMatchObject({ outcome: "none", hits: [] });
  });

  it("drops an entry whose scope is not granted, and refuses an invalid shape or resident mode", async () => {
    const runtime = await ready();
    const user = await runtime.memory.write(write(USER, "u1", "only the granted note"));
    const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
    const listed = await view.listScopes({ scopes: [USER, OTHER], readMode: "explicit" });
    expect(listed.map((one) => one.ref.id)).toEqual([user.ref.id]);
    await expect(view.listScopes({ scopes: [USER], readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(view.listScopes({ scopes: [{ scope: "user", owner: "  " }] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(view.listScopes({ scopes: [{ scope: "user", owner: "alice", extra: true } as never] })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("refuses cancellation before returning the collection", async () => {
    const runtime = await ready();
    await runtime.memory.write(write(USER, "u1", "cancelled collection"));
    const view = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
    const controller = new AbortController();
    const pending = view.listScopes({ scopes: [USER], readMode: "explicit", signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
  });
});
