import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createErrorCatalogService } from "../../src/observability/core/application/error-catalog-service.js";
import { createMemoryObservabilityModule } from "../../src/observability/adapters/memory-observability-module.js";
import { createRedactionService, redactSync } from "../../src/observability/core/application/redaction-service.js";
import { issueSecretScanDecisionV1 } from "../../src/observability/core/domain/secret-scan.js";
import { createMemorySecretScanner } from "../../src/observability/core/ports/secret-scanner.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "keys" | "secret-scan" | "redact" | "catalog-index-owned";
  input?: unknown;
  expected: Record<string, unknown>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-24-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-24/observability-module-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/observability/adapters/memory-observability-module.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "keys-five",
  "secret-scan-allow",
  "redact-canary",
  "catalog-index-owned",
] as const;
const MODULE_KEYS = Object.freeze([
  "audit",
  "catalog",
  "redactor",
  "secretScanner",
  "telemetry",
] as const);

describe("FX-ITEM-24-016 memory observability module", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-24-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const module = createMemoryObservabilityModule();
    expect(Object.isFrozen(module)).toBe(true);
    if (row.operation === "keys") {
      expect(Object.keys(module).sort()).toEqual([...MODULE_KEYS]);
      expect(Object.keys(module).sort()).toEqual(row.expected.keys);
      return;
    }
    if (row.operation === "secret-scan") {
      const viaModule = await module.secretScanner.scan(row.input);
      const viaIssuer = issueSecretScanDecisionV1(row.input);
      const viaPort = await createMemorySecretScanner().scan(row.input);
      expect(viaModule).toEqual(viaIssuer);
      expect(viaModule).toEqual(viaPort);
      expect(viaModule.status).toBe(row.expected.status);
      if (viaModule.status === "ok") {
        expect(viaModule.value.decision).toBe(row.expected.decision);
      }
      return;
    }
    if (row.operation === "redact") {
      const viaModule = await module.redactor.redact(
        row.input as { privacy: "standard" | "private"; payload: unknown },
      );
      const viaService = await createRedactionService().redact(
        row.input as { privacy: "standard" | "private"; payload: unknown },
      );
      expect(viaModule).toEqual(viaService);
      expect(viaModule).toEqual(redactSync(row.input));
      expect(viaModule.status).toBe(row.expected.status);
      if (viaModule.status === "error") {
        expect(viaModule.code).toBe(row.expected.code);
      }
      return;
    }
    const viaModule = module.catalog.indexOwned();
    const viaService = createErrorCatalogService().indexOwned();
    expect(viaModule).toEqual(viaService);
    expect(viaModule.status).toBe(row.expected.status);
    if (viaModule.status === "ok") {
      expect(Object.keys(viaModule.value.byCode).length).toBe(row.expected.ownedCount);
    }
  });

  it("memory sinks are present and callable", async () => {
    const module = createMemoryObservabilityModule();
    expect(typeof module.audit.append).toBe("function");
    expect(typeof module.audit.status).toBe("function");
    expect(typeof module.telemetry.emit).toBe("function");
    expect(typeof module.telemetry.health).toBe("function");
    const telemetryHealth = await module.telemetry.health();
    expect(telemetryHealth.status === "ok" || telemetryHealth.status === "error").toBe(true);
  });

  it("source stays an internal Memory assembly", () => {
    expect(SOURCE).toContain("createMemoryObservabilityModule");
    expect(SOURCE).toContain("createRedactionService");
    expect(SOURCE).toContain("createErrorCatalogService");
    expect(SOURCE).toContain("createMemoryAuditSinkV1");
    expect(SOURCE).toContain("createMemoryTelemetrySinkV1");
    expect(SOURCE).toContain("createMemorySecretScanner");
    expect(SOURCE).not.toContain("EvalReplay");
    expect(SOURCE).not.toContain("CompletionEvidence");
    expect(SOURCE).not.toContain("public/");
    expect(SOURCE).not.toContain("ITEM-13");
    expect(SOURCE).not.toContain("authorized-root");
  });
});
