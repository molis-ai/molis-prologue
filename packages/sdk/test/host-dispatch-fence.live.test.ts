import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, createPrologueError } from "../src/index.js";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";

async function fixture(options: Pick<NodeHostOptions, "beforeModelDispatch" | "beforeNetworkDispatch"> = {}) {
  const home = mkdtempSync(join(tmpdir(), "host-dispatch-fence-")), requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    request.resume();
    response.writeHead(request.url === "/redirect" ? 307 : 200, request.url === "/redirect" ? { location: "/landed" } : {});
    response.end("observed");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("missing endpoint");
  const host = createNodeHost({ storageRoot: join(home, "store"), ...options });
  const runtime = await createRuntime({ app: { appId: "prologue.final-fence", appVersion: "1.0.0" }, host, network: { model: true, loopback: true } });
  return { host, requests, prepare: (path = "/chat", timeoutMs = 2000) => host.prepareModelNetwork({
    channel: "model", endpoint: `http://127.0.0.1:${address.port}${path}`, body: new TextEncoder().encode("{}"), authScheme: "none", timeoutMs,
  }), async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); } };
}

it("Node calls each handle's final fence after App guards and before sending", async () => {
  const order: string[] = [];
  const f = await fixture({ beforeNetworkDispatch: async () => { order.push("network"); }, beforeModelDispatch: async () => { order.push("model"); } });
  try {
    const handle = await f.prepare();
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => {
      order.push("authorize"); return () => { expect(f.requests).toEqual([]); order.push("fence"); };
    } })).resolves.toBe("completed");
    expect(order).toEqual(["network", "model", "authorize", "fence"]);
    expect(f.requests).toEqual(["/chat"]);
  } finally { await f.close(); }
});

it("Node keeps concurrent final fences bound to their own handles when released backwards", async () => {
  const f = await fixture(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  try {
    const first = await f.prepare("/first"), second = await f.prepare("/second");
    let permitted = true;
    const running = f.host.executeModelNetwork({ handle: first, onFrame() {}, beforeDispatch: async () => {
      entered.resolve(); await release.promise; return () => { if (!permitted) throw createPrologueError("MEMORY_SCOPE_DENIED", "First reference was revoked."); };
    } });
    const rejected = expect(running).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await entered.promise; permitted = false;
    await expect(f.host.executeModelNetwork({ handle: second, onFrame() {}, beforeDispatch: async () => () => {} })).resolves.toBe("completed");
    release.resolve(); await rejected;
    expect(f.requests).toEqual(["/second"]);
    expect(await f.host.inspectModelNetwork(first)).toMatchObject({ status: "failed", dispatched: false });
    expect(await f.host.inspectModelNetwork(second)).toMatchObject({ status: "completed", dispatched: true });
  } finally { release.resolve(); await f.close(); }
});

it("Node rechecks the final fence on a redirect and preserves the first hop's dispatch fact", async () => {
  const f = await fixture(); let checks = 0;
  try {
    const handle = await f.prepare("/redirect");
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => {
      checks++; return () => { if (checks === 2) throw createPrologueError("MEMORY_SCOPE_DENIED", "Reference revoked after the first hop."); };
    } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(checks).toBe(2); expect(f.requests).toEqual(["/redirect"]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: true, retryable: false });
  } finally { await f.close(); }
});

it("Node rejects an asynchronous final fence before any HTTP dispatch", async () => {
  const f = await fixture();
  try {
    const handle = await f.prepare();
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => async () => {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "Late asynchronous refusal.");
    } })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(f.requests).toEqual([]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false });
  } finally { await f.close(); }
});

it.each(["cancel", "timeout"] as const)("Node %s stops a waiting final fence without sending or invoking its late result", async (stop) => {
  const f = await fixture(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let fences = 0;
  try {
    const handle = await f.prepare("/chat", stop === "timeout" ? 100 : 2000);
    const running = f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => {
      entered.resolve(); await release.promise; return () => { fences++; };
    } });
    const settled = running.then((value) => ({ value }), (error: unknown) => ({ error }));
    await entered.promise;
    if (stop === "cancel") await f.host.cancelModelNetwork(handle);
    const outcome = await settled;
    if (stop === "cancel") expect(outcome).toEqual({ value: "cancelled" });
    else expect(outcome).toHaveProperty("error");
    release.resolve(); await Promise.resolve();
    expect(fences).toBe(0); expect(f.requests).toEqual([]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ dispatched: false, status: stop === "cancel" ? "cancelled" : "failed" });
  } finally { release.resolve(); await f.close(); }
});
