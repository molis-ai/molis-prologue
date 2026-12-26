import { expect, it, vi } from "vitest";
import { createRuntime } from "../src/index.js";
import { createNativeModelHost, type NativeModelTransport } from "../src/native.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const app = { appId: "example.native", appVersion: "1.0.0" };
function transport(escalation = false, sandbox = false) {
  const base = createMemoryHost({ capabilities: { "workspace.read": "absent", sandbox: sandbox ? "present" : "absent" } });
  const port: NativeModelTransport = {
    ...base,
    async handshake(input) {
      const receipt = await base.handshake(input);
      return { ...receipt, manifest: { ...receipt.manifest, commandEscalation: escalation } };
    },
  };
  return { port, base };
}
it("does not forward workspace operations, credential writes or other network channels", async () => {
  const { port, base } = transport();
  const prepare = vi.spyOn(port, "prepareModelNetwork");
  const allow = vi.spyOn(port, "allowNetwork");
  const host = createNativeModelHost(port);
  const rt = await createRuntime({ host, app, preset: "model-only" });
  allow.mockClear();
  await expect(host.allowNetwork({ web: true })).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
  await expect(host.prepareModelNetwork({
    channel: "web", endpoint: "https://example.test/", body: new Uint8Array(), timeoutMs: 50, authScheme: "none",
  })).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
  expect(allow).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
  await expect(host.authorizeRoot({ path: "anything" })).rejects.toMatchObject({code: "HOST_CAPABILITY_MISSING"});
  await expect(host.writeCredential({label:"any",secret:{plaintext:new Uint8Array([1])}})).rejects.toMatchObject({code:"HOST_CAPABILITY_MISSING"});
  expect(await base.listCredentials()).toEqual([]);
  await expect(rt.resources.claimModelImage("unused")).rejects.toMatchObject({code:"HOST_CAPABILITY_MISSING"});
  await rt.shutdown();
});
it.each([[true, false], [false, true]])("rejects unsupported escalation=%s or sandbox=%s", async (escalation, sandbox) => {
  const { port } = transport(escalation, sandbox);
  await expect(createRuntime({ host: createNativeModelHost(port), app, preset: "model-only" }))
    .rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
});
it("registers original native bytes without granting reads and destroys rejected or revoked grants", async () => {
  const { port, base } = transport();
  const purged: string[] = [];
  const consumed = new Set<string>();
  const host = createNativeModelHost({
    ...port,
    async claimModelImage(ticket) {
      if (consumed.has(ticket)) throw new Error("already claimed");
      consumed.add(ticket);
      return { stageId: ticket === "blank" ? " " : ticket, mediaType: "image/png", digest: "a".repeat(64), byteLength: 12,
        expiresAtMs: base.clock.read().wallTimeMs + (ticket === "expired" ? -1 : 500),
        async destroy() { purged.push(ticket); } };
    },
  });
  const rt = await createRuntime({ host, app, preset: "model-only" });
  const image = await rt.resources.claimModelImage("first");
  expect(image.mediaType).toEqual("image/png");
  await expect(rt.resources.readChunk(image.ref,0,3)).rejects.toMatchObject({code:"RESOURCE_NOT_PUBLISHED"});
  await expect(rt.resources.claimModelImage("first")).rejects.toThrow("already claimed");
  await expect(rt.resources.claimModelImage("expired")).rejects.toMatchObject({code:"RESOURCE_NOT_PUBLISHED"});
  await expect(rt.resources.claimModelImage("blank")).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
  expect(rt.resources.publishedBytes).toBe(12);
  await rt.resources.revoke(image.ref);
  expect(purged).toEqual(["expired", "blank", "first"]);
  await rt.shutdown();
});

it("destroys a grant received after shutdown without publishing it", async () => {
  const { port, base } = transport();
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const destroy = vi.fn(async () => {});
  const host = createNativeModelHost({
    ...port,
    async claimModelImage() {
      await barrier;
      return { stageId: "delayed", mediaType: "image/jpeg", digest: "a".repeat(64), byteLength: 12,
        expiresAtMs: base.clock.read().wallTimeMs + 500, destroy };
    },
  });
  const rt = await createRuntime({ host, app, preset: "model-only" });
  const pending = rt.resources.claimModelImage("late");
  await rt.shutdown();
  release();
  await expect(pending).rejects.toBeDefined();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(rt.resources.publishedBytes).toBe(0);
});
