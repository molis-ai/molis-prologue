import { describe, expect, it } from "vitest";
import {
  credentialAdminConformanceFactory,
} from "../../src/model/admin-registration.js";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  runAdminConformanceKit,
} from "../../src/testing/admin-conformance.js";

describe("WO-ITEM-03-005-A credential production conformance", () => {
  it("runs the accepted production runner against real Credential CRUD/freeze/use", async () => {
    const result = await runAdminConformanceKit(
      credentialAdminConformanceFactory,
      { suiteVersion: "1", seed: "item03-credential-admin-conformance-v1" },
    );

    expect(credentialAdminConformanceFactory.implementationKind).toBe("production_adapter");
    expect(credentialAdminConformanceFactory.descriptor).toMatchObject({
      suiteVersion: "1",
      kind: "credential",
      definitionSchemaVersion: "1",
      filterSchemaVersion: "1",
      summarySchemaVersion: "1",
      registrationVersion: 1,
      deleteCapability: "enabled",
      deletePolicy: "revoke_on_next_use",
    });
    expect(credentialAdminConformanceFactory.descriptor.capabilities).toEqual([
      "create", "update", "delete", "get", "list", "freeze",
    ]);
    expect(credentialAdminConformanceFactory.descriptor.stableSortFields).toEqual([
      "id", "revision",
    ]);
    expect(credentialAdminConformanceFactory.descriptor.excludedHostClaims).toEqual(
      ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    );

    expect(result.evidenceKind).toBe("production_adapter");
    expect(result.domainMatrixEligible).toBe(true);
    expect(result.kind).toBe("credential");
    expect(result.scenarioDigests).toHaveLength(10);
    expect(result.passedContractIds).toEqual([
      "CTR-ITEM-06-001",
      "CTR-ITEM-06-002",
      "CTR-ITEM-06-003",
      "CTR-ITEM-06-004",
      "CTR-ITEM-06-005",
      "CTR-ITEM-06-007",
    ]);
    expect(result.passedContractIds).not.toContain("CTR-ITEM-06-006");
    expect(result.excludedHostClaims).toEqual(ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS);
  });
});
