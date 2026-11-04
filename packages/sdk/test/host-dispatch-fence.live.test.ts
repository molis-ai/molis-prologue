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
    expect(order).toEqual(["network", "model", "authorize", "fence", "fence"]);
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

it.each(["sdk", "app"] as const)("Node reports no dispatch when the %s transport fence refuses before fetch", async (owner) => {
  let checks = 0;
  const fence = () => {
    if (++checks === 2) throw createPrologueError("MEMORY_SCOPE_DENIED", "The reference is no longer available.");
  };
  const f = await fixture(owner === "app" ? { beforeNetworkDispatch: async () => fence } : {});
  try {
    const handle = await f.prepare();
    await expect(f.host.executeModelNetwork({ handle, onFrame() {},
      ...(owner === "sdk" ? { beforeDispatch: async () => fence } : {}),
    })).rejects.toMatchObject({ code: owner === "sdk" ? "MEMORY_SCOPE_DENIED" : "EFFECT_NOT_AUTHORIZED" });
    expect(checks).toBe(2);
    expect(f.requests).toEqual([]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false, retryable: false });
  } finally { await f.close(); }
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

it("Node preserves a completed redirect when the next transport fence refuses", async () => {
  const f = await fixture(); let checks = 0;
  try {
    const handle = await f.prepare("/redirect");
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => () => {
      if (++checks === 4) throw createPrologueError("MEMORY_SCOPE_DENIED", "The reference was revoked before the second send.");
    } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(checks).toBe(4); expect(f.requests).toEqual(["/redirect"]);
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

it("Node source fence rejects a change during the SDK's final authorization await with zero target requests", async () => {
  let revision = 1;
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const f = await fixture({ beforeNetworkDispatch: async () => {
    const read = revision;
    return () => { if (revision !== read) throw new Error("Source changed after App preparation."); };
  } });
  try {
    const handle = await f.prepare();
    const running = f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => {
      entered.resolve(); await release.promise; return () => {};
    } });
    const settled = running.then(value => ({ value }), (error: unknown) => ({ error }));
    await entered.promise; revision++; release.resolve();
    const outcome = await settled;
    // On the old implementation this is ["/chat"]: the awaited App hook's returned fence was discarded.
    expect(f.requests).toEqual([]);
    expect(outcome).toMatchObject({ error: { code: "EFFECT_NOT_AUTHORIZED" } });
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false, retryable: false });
  } finally { release.resolve(); await f.close(); }
});

it("Node source fence observes changes made by the existing SDK final authorization callback", async () => {
  let current = true;
  const f = await fixture({ beforeNetworkDispatch: async () => () => { if (!current) throw new Error("Source is no longer current."); } });
  try {
    const handle = await f.prepare();
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => () => { current = false; } })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(f.requests).toEqual([]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false });
  } finally { await f.close(); }
});

it("Node's App source fence cannot override the same handle's SDK refusal", async () => {
  let sourceChecks = 0;
  const f = await fixture({ beforeNetworkDispatch: async () => () => { sourceChecks++; } });
  try {
    const handle = await f.prepare();
    await expect(f.host.executeModelNetwork({ handle, onFrame() {}, beforeDispatch: async () => () => {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "SDK memory permission was withdrawn.");
    } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(sourceChecks).toBe(0); expect(f.requests).toEqual([]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false, retryable: false });
  } finally { await f.close(); }
});

it("Node rejects an App source fence returning a Promise before target dispatch", async () => {
  const f = await fixture({ beforeNetworkDispatch: async () => async () => { throw new Error("Late denial."); } });
  try {
    const handle = await f.prepare();
    const outcome = await f.host.executeModelNetwork({ handle, onFrame() {} }).then(value => ({ value }), (error: unknown) => ({ error }));
    expect(f.requests).toEqual([]);
    expect(outcome).toMatchObject({ error: { code: "HOST_RESPONSE_INVALID" } });
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: false });
  } finally { await f.close(); }
});

it("Node source fences are prepared again for each redirect while preserving earlier dispatch", async () => {
  let checks = 0;
  const f = await fixture({ beforeNetworkDispatch: async () => {
    const current = ++checks;
    return () => { if (current === 2) throw new Error("Source revoked before the next hop."); };
  } });
  try {
    const handle = await f.prepare("/redirect");
    await expect(f.host.executeModelNetwork({ handle, onFrame() {} })).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
    expect(checks).toBe(2); expect(f.requests).toEqual(["/redirect"]);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ status: "failed", dispatched: true, retryable: false });
  } finally { await f.close(); }
});
