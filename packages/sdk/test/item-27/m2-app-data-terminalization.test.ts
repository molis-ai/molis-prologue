import { describe, expect, it } from "vitest";

import { createAtomicM2AppDataRecoveryTrackerV1 } from "../../src/app-data/adapters/atomic-m2-app-data-recovery-tracker.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.terminal", ownerSubjectId: "owner:terminal" });
const ZERO = "sha256:0000000000000000000000000000000000000000000000000000000000000000" as const;

describe("WO-ITEM-27-013 terminal authority gate", () => {
  it("rejects caller-shaped proof/citation expansion before tracker mutation", async () => {
    const tracker = createAtomicM2AppDataRecoveryTrackerV1({
      owner: OWNER,
      store: createAtomicStoreKernel({ cursorEpoch: ZERO }),
    });
    const result = await tracker.terminalize({
      schemaVersion: 1,
      key: { schemaVersion: 1, operation: "secure_create", idempotencyKey: "idem.terminal.01" },
      expectedRef: { kind: "app-data-secure-commit-recovery", id: "missing", revision: 1 },
      ownerProof: Object.freeze({}),
      citation: Object.freeze({ state: "committed" }),
    } as never);
    expect(result).toMatchObject({ status: "error", error: { code: "APP_DATA_RECORD_INVALID" } });
  });
});
