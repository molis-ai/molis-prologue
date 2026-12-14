import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, createPrologueError } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createRegistryStore, ScopedStorage } from "../src/runtime/core/index.js";
import { withoutObservations } from "./support/node-host.js";

const app = { appId: "recovery.source", appVersion: "1.0.0" };

it.each(["artifacts", "envelopes", "taskboards", "waits", "queued-tasks", "wait-checks", "background-tasks", "subagents", "session-links"])(
  "preserves %s when its key is temporarily unavailable or its only envelope cannot authenticate", async kind => {
    const storageRoot = mkdtempSync(join(tmpdir(), "startup-"));
    try {
      const host = createNodeHost({ storageRoot }), seed = await createRuntime({ app, host });
      const store = new ScopedStorage(host.storage, seed.identity);
      await createRegistryStore({ store, kind }).put({ scope: { kind: "global" }, id: "original", shape: 1, value: { id: "original" } });
      await seed.shutdown();
      const address = app.appId + "~" + kind;
      for (const fault of ["key", "authentication"]) {
        const next = withoutObservations(createNodeHost({ storageRoot }));
        const db = new DatabaseSync(join(storageRoot, "records.sqlite"));
        try {
          const read = () => db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(address, "global.original")!.envelope as Uint8Array;
          if (fault === "key") {
            const open = next.storage.readSecure.bind(next.storage);
            next.storage.readSecure = async request => {
              if (request.kind === address) throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "temporary key outage");
              return open(request);
            };
          } else {
            const row = JSON.parse(Buffer.from(read()).toString());
            row.secure.tag = Buffer.alloc(16, 9).toString("base64");
            db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(row)), address, "global.original");
          }
          const original = read();
          const attempt = createRuntime({ app, host: next });
          if (kind === "session-links" || (kind === "subagents" && fault === "authentication")) {
            const runtime = await attempt;
            try {
              expect(runtime.ledgerFailures.some(e => e.kind === "stored-row-skipped")).toBe(true);
              expect(runtime.subagents.unreadable!()).toHaveLength(kind === "subagents" ? 1 : 0);
            } finally { await runtime.shutdown(); }
          } else {
            await expect(attempt).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE",
              ...(fault === "authentication" && { bodyRejected: true }) });
          }
          expect(read()).toEqual(original);
        } finally { db.close(); await next.closeStorage(); }
      }
    } finally { rmSync(storageRoot, { recursive: true, force: true }); }
  });
