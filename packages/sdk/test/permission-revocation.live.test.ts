import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PermissionPort } from "../src/index.js";

const APP = { appId: "prologue.permission-revocation-live", appVersion: "1.0.0" };
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const temp = (prefix: string): string => { const dir = mkdtempSync(join(tmpdir(), prefix)); dirs.push(dir); return dir; };

describe("App permission port: revoking a grant stops what is still running under it (real Node processes)", () => {
  it("a background command started under the revoked grant is stopped; one under another grant keeps running", async () => {
    const listeners = new Set<(revoked: { readonly grantId: string }) => void>();
    const port: PermissionPort = {
      // `sleep` commands are covered by the grant named after their first argument.
      check: (request) => request.target.what === "command" && request.target.argv[0] === "sleep"
        ? { outcome: "candidates", candidates: [{ grantId: `g-${request.target.argv[1]}`, via: "persistent_grant", coverage: { match: { what: "command", executable: "sleep" } } }] }
        : undefined,
      recordGrant: () => ({ grantId: "unused" }),
      onRevoked: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: temp("revoke-store-") }), preset: "local-agent",
      posture: { sandbox: "workspace-write" }, permissions: { port, identity: { scope: "space-1", principal: "person-1" } } });
    try {
      const root = await runtime.workspace.authorize({ path: temp("revoke-project-") });
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const now = await runtime.readClock();
      const revoked = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["30"] }), now);
      const kept = await mutator.startBackground(mutator.prepareCommand({ executable: "sleep", argv: ["31"] }), now);

      const began = Date.now();
      for (const listener of [...listeners]) listener({ grantId: "g-30" });
      const receipt = await Promise.race([
        mutator.waitBackground(revoked.commandId),
        new Promise<"still running">((resolve) => setTimeout(() => resolve("still running"), 10_000)),
      ]);
      expect(receipt).not.toBe("still running");
      expect(Date.now() - began).toBeLessThan(10_000);
      expect((await mutator.backgroundOutput(kept.commandId)).done).toBe(false);
      await mutator.cancelCommand(kept.commandId);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});
