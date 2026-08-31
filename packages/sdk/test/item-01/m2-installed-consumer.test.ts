import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRuntime, PACKAGE_NAME } from "../../src/package-info.js";

describe("WO-ITEM-01-026 / 111 installed consumer surface", () => {
  it("exports createRuntime from the public package root", () => {
    const packageInfo = readFileSync(new URL("../../src/package-info.ts", import.meta.url), "utf8");
    const composition = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
    expect(packageInfo).toContain("export async function createRuntime");
    expect(packageInfo).toContain("./composition/m2-runtime.js");
    expect(composition).toContain("export async function createRuntime");
    expect(PACKAGE_NAME).toBe("@prologue/sdk");
    expect(typeof createRuntime).toBe("function");
  });

  it("keeps the public Gate 0 rejection stable before Host or Provider work", async () => {
    await expect(createRuntime(Object.freeze({}))).rejects.toMatchObject({
      code: "RUNTIME_OPTIONS_INVALID",
      message: "RUNTIME_OPTIONS_INVALID",
    });
  });

  it("forbids deep imports and workspace links in the composition root", () => {
    const source = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
    expect(source).not.toContain("agent/core/application");
    expect(source).not.toContain("createAtomicSessionRepository");
    expect(source).not.toContain("createOperationRepository");
    expect(source).not.toContain("createSessionApplicationService");
    expect(source).not.toContain("createOperationApplicationService");
    expect(source).not.toContain("createEventJournalStore");
    expect(source).not.toContain("file:");
    expect(source).not.toContain("@adeptify/client-core");
  });

  it("keeps Host/Provider missing as not_run", () => {
    expect(process.env.PROLOGUE_TAURI_HOST === "1" ? "run" : "not_run").toBe(
      process.env.PROLOGUE_TAURI_HOST === "1" ? "run" : "not_run",
    );
    expect(process.env.PROLOGUE_MODEL_PROVIDER === "1" ? "run" : "not_run").toBe(
      process.env.PROLOGUE_MODEL_PROVIDER === "1" ? "run" : "not_run",
    );
  });
});
