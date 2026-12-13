import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type PolicyRule } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.metadata", appVersion: "0.1.0" };
const ALLOW_EXTERNAL: PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["exec", "external_send"] }];

let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "prologue-effect-metadata-"));
});

afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

/**
 * 副作用快照的元数据是明文，不能装工具参数原文。
 *
 * 走真实 Node Host：看的是**落盘记录**的 metadata，而不是内存对象。
 * 正文仍应在 secureBody 里；`inputFingerprint` 只以摘要形式进索引。
 */
describe("effect metadata 不保存参数原文", () => {
  it("工具正文只进 secureBody；metadata 只有指纹摘要", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: ALLOW_EXTERNAL,
    });
    try {
      const effect = await effectOwner(runtime).prepare({
        kind: "external_send",
        subject: { what: "tool", name: "deliver", input: '{"body":"TOPSECRET-VALUE"}' },
        summary: "deliver a message",
        inputFingerprint: 'deliver@1:[["body","TOPSECRET-VALUE"]]',
      }, await runtime.readClock());
      const record = await host.storage.get({ kind: `${APP.appId}~effects`, id: effect.ref.id });
      expect(record).toBeDefined();
      expect(JSON.stringify(record?.metadata)).not.toContain("TOPSECRET-VALUE");
      expect(record?.metadata.fingerprint).toBeUndefined();
      expect(record?.hasSecureBody).toBe(true);
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  });
});
