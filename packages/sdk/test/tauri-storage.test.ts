import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTauriHost } from "../src/tauri.js";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args: unknown) => invoke(command, args),
  Channel: class {},
}));
const holder = globalThis as { __TAURI_INTERNALS__?: unknown };
let previous: unknown;
beforeEach(() => { previous = holder.__TAURI_INTERNALS__; holder.__TAURI_INTERNALS__ = { invoke }; invoke.mockReset(); });
afterEach(() => { if (previous === undefined) delete holder.__TAURI_INTERNALS__; else holder.__TAURI_INTERNALS__ = previous; });
const cost = { scanned: 1, directoryEntries: 9, directoryEnumerations: 1, directoryTraversal: "full", metadataReads: 1 };

describe("Tauri storage page IPC boundary", () => {
  it("forwards continuation and preserves empty pages with real native costs", async () => {
    invoke.mockResolvedValue({ records: [], cursor: "opaque-next", cost });
    const page = await createTauriHost().storage.list({ kind: "notes", limit: 2, cursor: "opaque-prior" });
    expect(invoke).toHaveBeenCalledWith("plugin:prologue-host-tauri|storage_list", { kind: "notes", limit: 2, cursor: "opaque-prior" });
    expect(page).toEqual({ records: [], cursor: "opaque-next", cost });
  });
  it("passes null for the first page and accepts the cursor-free final page", async () => {
    invoke.mockResolvedValue({ records: [], cost: { ...cost, scanned: 0, metadataReads: 0 } });
    expect((await createTauriHost().storage.list({ kind: "notes" })).cursor).toBeUndefined();
    expect(invoke).toHaveBeenCalledWith("plugin:prologue-host-tauri|storage_list", { kind: "notes", limit: 100, cursor: null });
  });
  it.each([
    [], { records: [] }, { records: [], cost, cursor: 17 },
    { records: [], cost: { ...cost, scanned: -1 } },
    { records: [], cost: { ...cost, directoryEntries: 0.5 } },
    { records: [], cost: { ...cost, directoryTraversal: "pretend" } },
    { records: [], cost, root: "/private-store" },
  ])("rejects an invalid native page instead of inventing continuation/cost", async (raw) => {
    invoke.mockResolvedValue(raw);
    await expect(createTauriHost().storage.list({ kind: "notes" })).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });
});
