import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  sha256Bytes,
  sha256Digest,
  sha256Hex,
} from "../../src/kernel/sha256.js";
import {
  deriveOwnerNamespaceDigest,
  finalizeRuntimeIdentity,
  validateAppIdentity,
} from "../../src/kernel/identity.js";

type AppFixture = {
  appId: string;
  appVersion: string;
  dataCompatibilityVersion: number;
};

type VerifiedHostFixture = {
  ownerSubjectId: string;
  runtimeInstanceId: string;
  hostInstanceId: string;
  proofRef: string;
};

type StabilityCase = {
  caseId: string;
  app: AppFixture;
  verifiedHostIdentity: VerifiedHostFixture;
  namespaceDigest: string;
};

type NegativeCase = {
  caseId: string;
  surface: "app" | "verified-host";
  app?: unknown;
  verifiedHostIdentity?: unknown;
  expectedCode: "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED";
};

type IdentityFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-002";
  base: {
    app: AppFixture;
    verifiedHostIdentity: VerifiedHostFixture;
    namespaceDigest: string;
  };
  stabilityCases: StabilityCase[];
  negativeCases: NegativeCase[];
};

type StableIdentityError = Error & {
  readonly code: "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED";
  readonly retry: "never";
  readonly recovery: "fix_input" | "reopen_runtime";
};

const FIXTURE = new URL("../fixtures/item-02/owner-isolation-v1.json", import.meta.url);

async function loadFixture(): Promise<IdentityFixture> {
  return JSON.parse(await readFile(FIXTURE, "utf8")) as IdentityFixture;
}

function namespaceOracle(appId: string, ownerSubjectId: string): string {
  const preimage = "prologue-owner-namespace-v1\0" +
    `{"appId":${JSON.stringify(appId)},"ownerSubjectId":${JSON.stringify(ownerSubjectId)}}`;
  return `sha256:${createHash("sha256").update(preimage, "utf8").digest("hex")}`;
}

function namespacePreimage(appId: string, ownerSubjectId: string): string {
  return "prologue-owner-namespace-v1\0" +
    `{"appId":${JSON.stringify(appId)},"ownerSubjectId":${JSON.stringify(ownerSubjectId)}}`;
}

function sha256BytesOracle(input: Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(input).digest());
}

function sha256HexOracle(input: Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

function expectStableError(
  action: () => unknown,
  code: StableIdentityError["code"],
  recovery: StableIdentityError["recovery"],
): void {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }

  expect(thrown).toBeInstanceOf(Error);
  const safeError = thrown as StableIdentityError;
  expect(safeError.message).toBe(code);
  expect(safeError.code).toBe(code);
  expect(safeError.retry).toBe("never");
  expect(safeError.recovery).toBe(recovery);
  expect(Object.isFrozen(safeError)).toBe(true);
  expect(Object.keys(safeError).sort()).toEqual(["code", "recovery", "retry"]);
  expect(safeError.stack).toBeUndefined();
  expect("cause" in safeError).toBe(false);
}

function finalize(
  app: AppFixture,
  verifiedHostIdentity: VerifiedHostFixture,
) {
  return finalizeRuntimeIdentity({ app, verifiedHostIdentity });
}

describe("CTR-ITEM-02-001 Runtime identity seam", () => {
  it("matches independent Node SHA-256 vectors across empty, abc, and multi-block inputs", () => {
    const vectors = [
      { caseId: "empty", input: new Uint8Array() },
      { caseId: "abc", input: new TextEncoder().encode("abc") },
      { caseId: "multi-block-128-bytes", input: Uint8Array.from({ length: 128 }, (_, index) => index) },
    ];

    for (const { caseId, input } of vectors) {
      const expectedBytes = sha256BytesOracle(input);
      const expectedHex = sha256HexOracle(input);
      const actualBytes = sha256Bytes(input);

      expect(actualBytes, caseId).not.toBe(input);
      expect(Array.from(actualBytes), caseId).toEqual(Array.from(expectedBytes));
      expect(sha256Hex(input), caseId).toBe(expectedHex);
      expect(sha256Digest(input), caseId).toBe("sha256:" + expectedHex);

      const digestBeforeSourceMutation = Uint8Array.from(actualBytes);
      input.fill(0);
      expect(Array.from(actualBytes), caseId).toEqual(Array.from(digestBeforeSourceMutation));
    }
  });

  it("copies and freezes a closed canonical AppIdentity", async () => {
    const fixture = await loadFixture();
    const source = { ...fixture.base.app };

    const app = validateAppIdentity(source);

    expect(app).toEqual(fixture.base.app);
    expect(app).not.toBe(source);
    expect(Object.keys(app)).toEqual(["appId", "appVersion", "dataCompatibilityVersion"]);
    expect(Object.isFrozen(app)).toBe(true);
    source.appId = "com.prologue.changed";
    expect(app.appId).toBe(fixture.base.app.appId);
    expect(() => {
      (app as unknown as { appId: string }).appId = "com.prologue.changed";
    }).toThrow(TypeError);
  });

  it("derives the fixture namespace from the exact UTF-8 preimage", async () => {
    const fixture = await loadFixture();
    const expected = namespaceOracle(
      fixture.base.app.appId,
      fixture.base.verifiedHostIdentity.ownerSubjectId,
    );

    expect(expected).toBe(fixture.base.namespaceDigest);
    expect(sha256Digest(new TextEncoder().encode(namespacePreimage(
      fixture.base.app.appId,
      fixture.base.verifiedHostIdentity.ownerSubjectId,
    )))).toBe(expected);
    expect(deriveOwnerNamespaceDigest({
      appId: fixture.base.app.appId,
      ownerSubjectId: fixture.base.verifiedHostIdentity.ownerSubjectId,
    })).toBe(fixture.base.namespaceDigest);
  });

  it("finalizes an exact, deep-immutable RuntimeIdentity with no Host aliases", async () => {
    const fixture = await loadFixture();
    const identity = finalize(
      { ...fixture.base.app },
      { ...fixture.base.verifiedHostIdentity },
    );

    expect(identity).toEqual({
      app: fixture.base.app,
      ownerSubjectId: fixture.base.verifiedHostIdentity.ownerSubjectId,
      runtimeInstanceId: fixture.base.verifiedHostIdentity.runtimeInstanceId,
      namespaceDigest: fixture.base.namespaceDigest,
    });
    expect(Object.keys(identity)).toEqual([
      "app",
      "ownerSubjectId",
      "runtimeInstanceId",
      "namespaceDigest",
    ]);
    expect(Object.keys(identity.app)).toEqual(["appId", "appVersion", "dataCompatibilityVersion"]);
    expect(Object.isFrozen(identity)).toBe(true);
    expect(Object.isFrozen(identity.app)).toBe(true);
    expect("hostInstanceId" in identity).toBe(false);
    expect("proofRef" in identity).toBe(false);
  });

  it("accepts canonical field limits and rejects values beyond their fixed byte bounds", async () => {
    const fixture = await loadFixture();
    const maximumApp = {
      appId: "a".repeat(128),
      appVersion: `0.0.0+${"a".repeat(58)}`,
      dataCompatibilityVersion: 2_147_483_647,
    };
    const maximumHostField = `h${"x".repeat(255)}`;
    const maximumHost = {
      ownerSubjectId: maximumHostField,
      runtimeInstanceId: maximumHostField,
      hostInstanceId: maximumHostField,
      proofRef: maximumHostField,
    };

    expect(validateAppIdentity(maximumApp)).toEqual(maximumApp);
    expect(finalize(maximumApp, maximumHost).ownerSubjectId).toBe(maximumHostField);
    expect(finalize(
      { ...fixture.base.app, appVersion: "0.0.0-alpha.1+build.7" },
      { ...fixture.base.verifiedHostIdentity, ownerSubjectId: "owner:alpha/1" },
    ).namespaceDigest).toBe(namespaceOracle("com.prologue.sample", "owner:alpha/1"));

    expectStableError(
      () => validateAppIdentity({ ...maximumApp, appId: "a".repeat(129) }),
      "RUNTIME_OPTIONS_INVALID",
      "fix_input",
    );
    expectStableError(
      () => validateAppIdentity({ ...maximumApp, appVersion: `0.0.0+${"a".repeat(59)}` }),
      "RUNTIME_OPTIONS_INVALID",
      "fix_input",
    );
    expectStableError(
      () => finalize(maximumApp, { ...maximumHost, proofRef: `p${"x".repeat(256)}` }),
      "RUNTIME_IDENTITY_REJECTED",
      "reopen_runtime",
    );
  });

  it("keeps a namespace stable through upgrades and restart metadata while separating app and owner", async () => {
    const fixture = await loadFixture();
    const base = finalize({ ...fixture.base.app }, { ...fixture.base.verifiedHostIdentity });
    const identities = fixture.stabilityCases.map((testCase) => ({
      caseId: testCase.caseId,
      identity: finalize({ ...testCase.app }, { ...testCase.verifiedHostIdentity }),
      expected: testCase,
    }));

    for (const { identity, expected } of identities) {
      expect(identity.namespaceDigest).toBe(expected.namespaceDigest);
      expect(identity.runtimeInstanceId).toBe(expected.verifiedHostIdentity.runtimeInstanceId);
    }

    const upgrade = identities.find(({ caseId }) => caseId === "same-owner-upgrade-and-restart");
    const changedApp = identities.find(({ caseId }) => caseId === "changed-app");
    const changedOwner = identities.find(({ caseId }) => caseId === "changed-owner");
    expect(upgrade?.identity.namespaceDigest).toBe(base.namespaceDigest);
    expect(upgrade?.identity.runtimeInstanceId).not.toBe(base.runtimeInstanceId);
    expect(changedApp?.identity.namespaceDigest).not.toBe(base.namespaceDigest);
    expect(changedOwner?.identity.namespaceDigest).not.toBe(base.namespaceDigest);
    expect(changedApp?.identity.namespaceDigest).not.toBe(changedOwner?.identity.namespaceDigest);
  });

  it("rejects fixture invalid data before producing an identity and maps each error safely", async () => {
    const fixture = await loadFixture();

    for (const testCase of fixture.negativeCases) {
      if (testCase.surface === "app") {
        expectStableError(
          () => validateAppIdentity(testCase.app),
          testCase.expectedCode,
          "fix_input",
        );
      } else {
        expectStableError(
          () => finalizeRuntimeIdentity({
            app: fixture.base.app,
            verifiedHostIdentity: testCase.verifiedHostIdentity as VerifiedHostFixture,
          }),
          testCase.expectedCode,
          "reopen_runtime",
        );
      }
    }
  });

  it("rejects AppIdentity symbols, accessors, inherited/class/proxy inputs, extras, and noncanonical values", async () => {
    const fixture = await loadFixture();
    const base = fixture.base.app;
    const accessor = { ...base };
    let accessorReads = 0;
    Object.defineProperty(accessor, "appId", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        return base.appId;
      },
    });
    class AppCandidate {
      appId = base.appId;
      appVersion = base.appVersion;
      dataCompatibilityVersion = base.dataCompatibilityVersion;
    }
    const inherited = Object.create(base) as AppFixture;
    const symbolKey = { ...base, [Symbol("owner")]: "owner:injected" };
    const extra = { ...base, ownerSubjectId: "owner:injected" };
    const nonEnumerable = { ...base };
    Object.defineProperty(nonEnumerable, "appId", { enumerable: false, value: base.appId });
    const explodingProxy = new Proxy({ ...base }, {
      ownKeys() {
        throw new Error("untrusted-own-keys");
      },
    });

    for (const candidate of [
      null,
      [],
      Object.create(null),
      inherited,
      new AppCandidate(),
      accessor,
      symbolKey,
      extra,
      nonEnumerable,
      explodingProxy,
      { ...base, appId: "com..prologue" },
      { ...base, appId: "com.prologue.\\path" },
      { ...base, appVersion: "01.2.3" },
      { ...base, appVersion: "1.2" },
      { ...base, dataCompatibilityVersion: 0 },
      { ...base, dataCompatibilityVersion: 1.5 },
      { ...base, dataCompatibilityVersion: Number.NaN },
      { ...base, dataCompatibilityVersion: 2_147_483_648 },
    ]) {
      expectStableError(() => validateAppIdentity(candidate), "RUNTIME_OPTIONS_INVALID", "fix_input");
    }
    expect(accessorReads).toBe(0);
  });

  it("rejects unverified Host identity shape and values without treating shape as authentication", async () => {
    const fixture = await loadFixture();
    const app = fixture.base.app;
    const base = fixture.base.verifiedHostIdentity;
    const accessor = { ...base };
    let accessorReads = 0;
    Object.defineProperty(accessor, "proofRef", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        return base.proofRef;
      },
    });
    class HostCandidate {
      ownerSubjectId = base.ownerSubjectId;
      runtimeInstanceId = base.runtimeInstanceId;
      hostInstanceId = base.hostInstanceId;
      proofRef = base.proofRef;
    }
    const inherited = Object.create(base) as VerifiedHostFixture;
    const symbolKey = { ...base, [Symbol("proof")]: "proof:injected" };
    const extra = { ...base, clientHandshakeNonce: "nonce:injected" };
    const explodingProxy = new Proxy({ ...base }, {
      getOwnPropertyDescriptor() {
        throw new Error("untrusted-descriptor");
      },
    });

    for (const candidate of [
      null,
      [],
      Object.create(null),
      inherited,
      new HostCandidate(),
      accessor,
      symbolKey,
      extra,
      explodingProxy,
      { ownerSubjectId: base.ownerSubjectId, runtimeInstanceId: base.runtimeInstanceId, hostInstanceId: base.hostInstanceId },
      { ...base, ownerSubjectId: "" },
      { ...base, runtimeInstanceId: "runtime:bad\\path" },
      { ...base, hostInstanceId: "host:é" },
      { ...base, proofRef: "proof:has space" },
      { ...base, proofRef: `p${"x".repeat(256)}` },
    ]) {
      expectStableError(
        () => finalizeRuntimeIdentity({ app, verifiedHostIdentity: candidate as VerifiedHostFixture }),
        "RUNTIME_IDENTITY_REJECTED",
        "reopen_runtime",
      );
    }
    expect(accessorReads).toBe(0);
  });

  it("maps invalid finalizer wrappers and public App metadata to their separate stable errors", async () => {
    const fixture = await loadFixture();
    const baseInput = {
      app: fixture.base.app,
      verifiedHostIdentity: fixture.base.verifiedHostIdentity,
    };
    const accessor = { ...baseInput };
    Object.defineProperty(accessor, "app", {
      configurable: true,
      enumerable: true,
      get() {
        throw new Error("must-not-run");
      },
    });

    expectStableError(
      () => finalizeRuntimeIdentity({ ...baseInput, ownerSubjectId: "owner:injected" } as never),
      "RUNTIME_IDENTITY_REJECTED",
      "reopen_runtime",
    );
    expectStableError(
      () => finalizeRuntimeIdentity(accessor as never),
      "RUNTIME_IDENTITY_REJECTED",
      "reopen_runtime",
    );
    expectStableError(
      () => finalizeRuntimeIdentity({
        app: { ...fixture.base.app, appVersion: "v1.2.3" },
        verifiedHostIdentity: fixture.base.verifiedHostIdentity,
      }),
      "RUNTIME_OPTIONS_INVALID",
      "fix_input",
    );
    expectStableError(
      () => deriveOwnerNamespaceDigest({ appId: "com..prologue", ownerSubjectId: "owner:alice-01" }),
      "RUNTIME_OPTIONS_INVALID",
      "fix_input",
    );
    expectStableError(
      () => deriveOwnerNamespaceDigest({ appId: fixture.base.app.appId, ownerSubjectId: " owner:alice-01" }),
      "RUNTIME_IDENTITY_REJECTED",
      "reopen_runtime",
    );
    expectStableError(
      () => deriveOwnerNamespaceDigest({
        appId: fixture.base.app.appId,
        ownerSubjectId: fixture.base.verifiedHostIdentity.ownerSubjectId,
        runtimeInstanceId: "runtime:injected",
      } as never),
      "RUNTIME_IDENTITY_REJECTED",
      "reopen_runtime",
    );
  });

  it("does not retain caller-owned references and rejects post-finalization mutation", async () => {
    const fixture = await loadFixture();
    const sourceApp = { ...fixture.base.app };
    const sourceHost = { ...fixture.base.verifiedHostIdentity };
    const identity = finalize(sourceApp, sourceHost);

    sourceApp.appId = "com.prologue.changed";
    sourceApp.appVersion = "9.9.9";
    sourceApp.dataCompatibilityVersion = 99;
    sourceHost.ownerSubjectId = "owner:changed";
    sourceHost.runtimeInstanceId = "runtime:changed";

    expect(identity.app).toEqual(fixture.base.app);
    expect(identity.ownerSubjectId).toBe(fixture.base.verifiedHostIdentity.ownerSubjectId);
    expect(identity.runtimeInstanceId).toBe(fixture.base.verifiedHostIdentity.runtimeInstanceId);
    expect(identity.namespaceDigest).toBe(fixture.base.namespaceDigest);
    expect(identity.app).not.toBe(sourceApp);
    expect(() => {
      (identity as unknown as { app: { appId: string } }).app.appId = "com.prologue.changed";
    }).toThrow(TypeError);
    expect(() => {
      (identity as unknown as { ownerSubjectId: string }).ownerSubjectId = "owner:changed";
    }).toThrow(TypeError);
    expect(identity.app.appId).toBe(fixture.base.app.appId);
    expect(identity.ownerSubjectId).toBe(fixture.base.verifiedHostIdentity.ownerSubjectId);
  });

  it("never reflects rejected input into the stable error", async () => {
    const fixture = await loadFixture();
    const canary = "secret-input-must-not-appear";
    let thrown: unknown;
    try {
      validateAppIdentity({ ...fixture.base.app, appId: `${canary} ` });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect(String(thrown)).toBe("Error: RUNTIME_OPTIONS_INVALID");
    expect(JSON.stringify(thrown)).not.toContain(canary);
    expect((thrown as Error).stack).toBeUndefined();
  });
});
