import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("NSV-07–10: the public Node inspection rejects real filesystem interleavings", () => {
  const result = spawnSync(process.execPath, ["--test", fileURLToPath(new URL("./fixtures/node-storage-inspection-races-consumer.mjs", import.meta.url))], {
    encoding: "utf8", timeout: 120_000,
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 125_000);
