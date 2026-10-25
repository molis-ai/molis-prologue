import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("NSV-11: archived name failures are reconciled without changing caller or concurrency errors", () => {
  const result = spawnSync(process.execPath, ["--test", fileURLToPath(new URL("./fixtures/node-storage-inspection-names-consumer.mjs", import.meta.url))], {
    encoding: "utf8", timeout: 120_000,
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 125_000);
