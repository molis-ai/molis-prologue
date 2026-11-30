import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("NSV-07–10: the public Node inspection rejects real filesystem interleavings", () => {
  const result = spawnSync(process.execPath, ["--test", fileURLToPath(new URL("./fixtures/node-storage-inspection-races-consumer.mjs", import.meta.url))], {
    encoding: "utf8", timeout: 600_000, // ~1,000 fsync'd commits plus four tree copies: a hang limit, not a speed claim (20 s idle, 130 s seen under load)
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 610_000);
