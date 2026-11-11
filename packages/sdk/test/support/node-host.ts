import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeHost, type NodeHostOptions } from "../../src/node.js";

/**
 * A Node Host whose storage is a fresh temporary directory. Without `storageRoot` the Host falls back to the person's own
 * `~/.prologue/store/<platform>-node`, so a test run would leave records in the real home (Molis BL-1077).
 */
export function testNodeHost(options: NodeHostOptions = {}) {
  return createNodeHost({ ...options, storageRoot: options.storageRoot ?? mkdtempSync(join(tmpdir(), "prologue-test-store-")) });
}
