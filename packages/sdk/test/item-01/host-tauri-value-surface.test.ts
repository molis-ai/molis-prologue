import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createEntrypointPlan } from "../../../../scripts/generate-entrypoints.mjs";
import { createTauriHost } from "../../src/host-tauri-value.js";

const ROOT = new URL("../../../../", import.meta.url);

function read(rel: string): Buffer {
  return readFileSync(new URL(rel, ROOT));
}

describe("WO-ITEM-01-114 public host/tauri createTauriHost value", () => {
  it("binds ITEM-01 value barrel and named-exports createTauriHost", () => {
    const plan = createEntrypointPlan({
      exportManifestBytes: read("packages/sdk/test/fixtures/item-01/export-manifest.v2.json"),
      packageManifestBytes: read("packages/sdk/package.json"),
      sourceBindings: [
        { specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: read("packages/sdk/src/package-info.ts") },
        { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: read("packages/sdk/src/function-p0.ts") },
        { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: read("packages/sdk/src/model-p0.ts") },
        { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: read("packages/sdk/src/session-p0.ts") },
        { specifier: "@prologue/sdk/app-data", ownerItem: "ITEM-27", path: "packages/sdk/src/app-data-p0.ts", sourceBytes: read("packages/sdk/src/app-data-p0.ts") },
        { specifier: "@prologue/sdk/agent", ownerItem: "ITEM-08", path: "packages/sdk/src/agent-p0.ts", sourceBytes: read("packages/sdk/src/agent-p0.ts") },
        { specifier: "@prologue/sdk/tool", ownerItem: "ITEM-14", path: "packages/sdk/src/tool-p0.ts", sourceBytes: read("packages/sdk/src/tool-p0.ts") },
        { specifier: "@prologue/sdk/permissions", ownerItem: "ITEM-12", path: "packages/sdk/src/permissions-p0.ts", sourceBytes: read("packages/sdk/src/permissions-p0.ts") },
        { specifier: "@prologue/sdk/testing", ownerItem: "ITEM-01", path: "packages/sdk/src/testing-p0.ts", sourceBytes: read("packages/sdk/src/testing-p0.ts") },
        { specifier: "@prologue/sdk/host/tauri", ownerItem: "ITEM-01", path: "packages/sdk/src/host-tauri-value.ts", sourceBytes: read("packages/sdk/src/host-tauri-value.ts") },
      ],
    });
    const host = plan.entries.find((entry) => entry.specifier === "@prologue/sdk/host/tauri");
    expect(host?.state).toBe("implemented");
    expect(host?.generatedSourcePath).toBe("packages/sdk/src/host/tauri.ts");
    expect(host?.sourceRefs[0]?.ownerItem).toBe("ITEM-01");
    expect(host?.sourceRefs[0]?.path).toBe("packages/sdk/src/host-tauri-value.ts");
    expect(plan.generationIdentityDigest).toBe("sha256:84ef707be52b1ea8fe34e0bce6a325f5b6130d73bcac5ba8cfca438e6984ef65");
    expect(plan.planDigest).toBe("sha256:21ac67f5f0b7b35354d78cb4ba6bbefc8e62a4d346afcfbc448433cd278f0f8d");
    expect(typeof createTauriHost).toBe("function");
    expect(createTauriHost.length).toBe(0);
  });
});
