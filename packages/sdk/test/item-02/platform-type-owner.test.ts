import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

describe("WO-ITEM-02-040 R-D Kernel Clock/Store type owner", () => {
  it("keeps clock and store declarations in Kernel without Host or Storage specifiers", () => {
    for (const path of [
      `${SRC}/kernel/clock.ts`,
      `${SRC}/kernel/store.ts`,
      `${SRC}/kernel/atomic-commit-fingerprint.ts`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    const clock = readFileSync(`${SRC}/kernel/clock.ts`, "utf8");
    const store = readFileSync(`${SRC}/kernel/store.ts`, "utf8");
    const fingerprint = readFileSync(`${SRC}/kernel/atomic-commit-fingerprint.ts`, "utf8");
    expect(clock).toContain("export interface ClockReading");
    expect(clock).toContain("export interface ClockPort");
    expect(clock).not.toContain("/host/");
    expect(clock).not.toContain("/storage/");
    expect(store).toContain("export interface AtomicStorePort");
    expect(store).not.toContain("/host/");
    expect(store).not.toContain("/storage/");
    expect(fingerprint).toContain("export function computeAtomicCommitFingerprint");
    expect(fingerprint).not.toContain("/storage/");
  });

  it("keeps Storage free of host/contract and host/errors specifiers", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(`${SRC}/storage`)) {
      const source = readFileSync(path, "utf8");
      if (source.includes("host/contract") || source.includes("host/errors")) {
        offenders.push(path.slice(SRC.length + 1));
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("WO-ITEM-02-041 R-D Host unused feature Port detach", () => {
  it("keeps host/contract free of unused feature Port specifiers and Policy core barrel", () => {
    const contract = readFileSync(`${SRC}/host/contract.ts`, "utf8");
    expect(contract).not.toContain("authorizedRoot");
    expect(contract).not.toContain("policyReceipt");
    expect(contract).not.toContain("/agent/");
    expect(contract).not.toContain("/policy/");
    expect(contract).not.toContain("policy/core/index");
    expect(contract).not.toContain("model/core/index");
    for (const token of [
      "FileWritePort",
      "CommandPort",
      "AuthorizationGrantPort",
      "DispatchFencePort",
      "HostSandboxPort",
      "ModelNetworkHostPort",
    ]) {
      expect(contract, token).not.toContain(token);
    }
  });
});

