import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("NSV-01–06: the built public Node entry satisfies the real-disk offline verification contract", () => {
  const result = spawnSync(process.execPath, ["--test", fileURLToPath(new URL("./fixtures/node-storage-verification-consumer.mjs", import.meta.url))], {
    encoding: "utf8", timeout: 120_000,
  });
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 125_000);
