import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createResourceContentMemoryAuthority,
  type ResourceContentMemoryAuthority,
} from "../../src/storage/resource-content-authority.js";

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  input: Readonly<Record<string, unknown>>;
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/resource-content-authority-v1.json", import.meta.url), "utf8"),
) as Fixture;

const OWNER = Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "fixture-owner" });
const REF = Object.freeze({ kind: "result-resource" as const, id: "resource-one", revision: 1 });
const MANIFEST =
  "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332" as const;
const PURGE_GUARD =
  "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb" as const;
const COMMAND =
  "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869" as const;
const PUT_FINGERPRINT =
  "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const CONFLICT_FINGERPRINT =
  "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
const STAGE_ID = "stage-one";

const REQUIRED_IDS = Object.freeze([
  "put-inspect-active",
  "destroy-ok",
  "destroy-replay",
  "destroy-conflict",
  "destroy-missing",
  "inspect-unknown-shape",
  "cleanup-complete",
  "cleanup-before-destroy",
  "orphan-destroy-ok",
  "invalid-extra-key",
  "secure-content-untouched",
]);

function putInput(overrides: Record<string, unknown> = {}) {
  return {
    ref: REF,
    manifestDigest: MANIFEST,
    idempotencyKey: "put-1",
    inputFingerprint: PUT_FINGERPRINT,
    ...overrides,
  };
}

function destroyInput(overrides: Record<string, unknown> = {}) {
  return {
    ref: REF,
    manifestDigest: MANIFEST,
    purgeGuardDigest: PURGE_GUARD,
    commandFingerprint: COMMAND,
    idempotencyKey: "destroy-1",
    ...overrides,
  };
}

function inspectInput() {
  return {
    ref: REF,
    manifestDigest: MANIFEST,
    purgeGuardDigest: PURGE_GUARD,
    commandFingerprint: COMMAND,
  };
}

function expectError(
  result: { status: string; error?: { name: string; message: string; code: string } },
  code: unknown,
): void {
  expect(result.status).toBe("error");
  if (result.status === "error" && result.error) {
    expect(result.error.name).toBe("ResourceContentAuthorityError");
    expect(result.error.code).toBe(code);
    expect(result.error.message).toBe(result.error.code);
  }
}

async function plantPublished(port: ResourceContentMemoryAuthority): Promise<void> {
  const planted = await port.putContentAuthority(putInput());
  expect(planted.status).toBe("ok");
}

async function runCase(row: FixtureCase): Promise<void> {
  const port = createResourceContentMemoryAuthority({ owner: OWNER });
  expect(port.securityEvidence).toBe("none");

  if (row.operation === "put-inspect") {
    await plantPublished(port);
    const inspect = await port.inspectContentDestruction(inspectInput());
    expect(inspect).toMatchObject(row.expected);
    return;
  }

  if (row.operation === "destroy") {
    await plantPublished(port);
    const destroyed = await port.destroyContentAuthority(destroyInput());
    expect(destroyed).toMatchObject(row.expected);
    if (destroyed.status === "ok") {
      expect(destroyed.keyDestroyed).toBe(true);
      const inspect = await port.inspectContentDestruction(inspectInput());
      expect(inspect).toMatchObject(row.expected);
    }
    return;
  }

  if (row.operation === "destroy-replay") {
    await plantPublished(port);
    const first = await port.destroyContentAuthority(destroyInput());
    const second = await port.destroyContentAuthority(destroyInput());
    expect(first).toMatchObject(row.expected);
    expect(second).toMatchObject(row.expected);
    if (first.status === "ok" && second.status === "ok") {
      expect(second.destructionReceiptDigest).toBe(first.destructionReceiptDigest);
      expect(second.cleanup).toBe(first.cleanup);
    }
    return;
  }

  if (row.operation === "destroy-conflict") {
    await plantPublished(port);
    const conflicted = await port.destroyContentAuthority(destroyInput({
      idempotencyKey: "put-1",
      commandFingerprint: CONFLICT_FINGERPRINT,
    }));
    expectError(conflicted, row.expected.code);
    const inspect = await port.inspectContentDestruction(inspectInput());
    expect(inspect).toMatchObject({ status: "ok", kind: row.expected.inspect });
    return;
  }

  if (row.operation === "destroy-missing") {
    const missing = await port.destroyContentAuthority(destroyInput());
    expectError(missing, row.expected.code);
    return;
  }

  if (row.operation === "inspect-unknown") {
    await plantPublished(port);
    port.injectInconsistentAuthority({
      kind: "published",
      ref: REF,
      defect: "destroyed_with_nonzero_key_blob",
    });
    const inspect = await port.inspectContentDestruction(inspectInput());
    expect(inspect).toMatchObject(row.expected);
    const again = await port.destroyContentAuthority(destroyInput());
    expectError(again, "PURGE_UNCERTAIN");
    return;
  }

  if (row.operation === "cleanup") {
    await plantPublished(port);
    const destroyed = await port.destroyContentAuthority(destroyInput());
    expect(destroyed.status).toBe("ok");
    if (destroyed.status !== "ok") return;
    const target = { kind: "published" as const, ref: REF };
    const first = await port.cleanupCiphertext({
      target,
      purgeGuardDigest: PURGE_GUARD,
      destructionReceiptDigest: destroyed.destructionReceiptDigest,
      commandFingerprint: COMMAND,
    });
    expect(first).toMatchObject(row.expected);
    const second = await port.cleanupCiphertext({
      target,
      purgeGuardDigest: PURGE_GUARD,
      destructionReceiptDigest: destroyed.destructionReceiptDigest,
      commandFingerprint: COMMAND,
    });
    expect(second).toMatchObject(row.expected);
    if (first.status === "ok" && second.status === "ok") {
      expect(second.cleanupReceiptDigest).toBe(first.cleanupReceiptDigest);
    }
    const inspect = await port.inspectContentDestruction(inspectInput());
    expect(inspect).toMatchObject({
      status: "ok",
      kind: "destroyed",
      keyDestroyed: true,
      cleanup: "complete",
    });
    return;
  }

  if (row.operation === "cleanup-before-destroy") {
    await plantPublished(port);
    const cleanup = await port.cleanupCiphertext({
      target: { kind: "published", ref: REF },
      purgeGuardDigest: PURGE_GUARD,
      destructionReceiptDigest:
        "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      commandFingerprint: COMMAND,
    });
    expectError(cleanup, row.expected.code);
    return;
  }

  if (row.operation === "orphan-destroy") {
    const planted = await port.putOrphanAuthority({
      stageId: STAGE_ID,
      authorityDigest: MANIFEST,
      idempotencyKey: "orphan-put-1",
      inputFingerprint: PUT_FINGERPRINT,
    });
    expect(planted.status).toBe("ok");
    const destroyed = await port.destroyOrphanAuthority({
      stageId: STAGE_ID,
      authorityDigest: MANIFEST,
      purgeGuardDigest: PURGE_GUARD,
      commandFingerprint: COMMAND,
    });
    expect(destroyed).toMatchObject(row.expected);
    if (destroyed.status === "ok") expect(destroyed.keyDestroyed).toBe(true);
    const inspect = await port.inspectOrphanDestruction({
      stageId: STAGE_ID,
      authorityDigest: MANIFEST,
      purgeGuardDigest: PURGE_GUARD,
      commandFingerprint: COMMAND,
    });
    expect(inspect).toMatchObject(row.expected);
    return;
  }

  if (row.operation === "put") {
    const payload = putInput(row.input.extra === true ? { unexpected: true } : {});
    const result = await port.putContentAuthority(payload);
    if (row.expected.status === "ok") {
      expect(result).toMatchObject({ status: "ok", revision: 1 });
    } else {
      expectError(result, row.expected.code);
    }
    return;
  }

  if (row.operation === "secure-content-untouched") {
    const source = readFileSync(new URL("../../src/storage/resource-content-authority.ts", import.meta.url), "utf8");
    expect(source.includes("SecureContent")).toBe(false);
    expect(source.includes("secure_content")).toBe(false);
    expect(source.includes("secure-content")).toBe(false);
    expect(source.includes("secure_destroy")).toBe(false);
    expect(row.expected.secureContentCalls).toBe(0);
    await plantPublished(port);
    const destroyed = await port.destroyContentAuthority(destroyInput());
    expect(destroyed.status).toBe("ok");
    return;
  }

  throw new Error(`unknown operation ${row.operation}`);
}

describe("WO-ITEM-02-014 resource-content authority", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-02-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("drives every fixture row through the production Memory port", async () => {
    for (const row of FIXTURE.cases) {
      await runCase(row);
    }
  });
});
