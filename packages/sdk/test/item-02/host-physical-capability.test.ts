import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createHostPhysicalCapabilitySourceV1 } from "../../src/host/physical-capability.js";
import { encodeCanonicalExactRefV1 } from "../../src/kernel/core/index.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  computePermissionSnapshotContentHashV1,
  getCurrentHardDenyCorpus,
} from "../../src/policy/core/index.js";

type Expected = Readonly<{
  status: "ok" | "error";
  contentDigest?: `sha256:${string}`;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type RuntimeOptionsError = Error & {
  readonly name: "RuntimeHostError";
  readonly code: "RUNTIME_OPTIONS_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
};

type AuthorizedRoot = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/host-physical-capability-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/host/physical-capability.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "current-legal",
  "current-instance-stable",
  "current-root-id",
  "current-root-revision",
  "current-extra-key",
  "current-path",
  "current-grant",
  "current-instance-fields",
  "current-wrong-kind",
]);
const LEGAL_ROOT: AuthorizedRoot = Object.freeze({
  kind: "authorized-root",
  id: "root:ceiling-a",
  revision: 1,
});
const TEXT_ENCODER = new TextEncoder();
const ORACLE_TAG = "prologue-host-physical-capability-v1\0";
const SNAPSHOT_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const SECRET_PATH = "/secret/host/absolute-path-ceiling";
const SECRET_GRANT = "file-write-ceiling-grant";
const SECRET_INSTANCE = "host-instance-ceiling";
const SECRET_ATTESTATION = "attestation-ceiling";
const ACCESSOR_TRAP = "RAW_PATH_GRANT_INSTANCE_TRAP";

function oracleConcat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function oracleU32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

function oracleFrame(bytes: Uint8Array): Uint8Array {
  return oracleConcat([oracleU32(bytes.byteLength), bytes]);
}

function oracleText(value: string): Uint8Array {
  return oracleFrame(TEXT_ENCODER.encode(value));
}

function exactRefBytes(root: AuthorizedRoot): Uint8Array {
  const result = encodeCanonicalExactRefV1(root, "authorized-root");
  if (result.status !== "ok") throw new Error("exact-ref");
  return result.bytes;
}

function oracleContentDigest(root: AuthorizedRoot): `sha256:${string}` {
  return sha256Digest(oracleConcat([
    TEXT_ENCODER.encode(ORACLE_TAG),
    oracleU32(1),
    oracleText("host-physical-capability-v1"),
    oracleFrame(exactRefBytes(root)),
    oracleText("proven"),
    oracleText("closed"),
    oracleText("none"),
    oracleU32(0),
    oracleText("closed"),
    oracleText("none"),
  ]));
}

function legalDigest(): `sha256:${string}` {
  const legal = FIXTURE.cases[0];
  const digest = legal?.expected.contentDigest;
  if (legal?.id !== "current-legal" || digest === undefined) {
    throw new Error("FX-ITEM-02-021 current-legal contentDigest missing");
  }
  return digest;
}

function legalInput(root: AuthorizedRoot = LEGAL_ROOT) {
  return Object.freeze({
    schemaVersion: 1 as const,
    selectedAuthorizedRoot: root,
  });
}

function currentOf(root: AuthorizedRoot = LEGAL_ROOT) {
  return createHostPhysicalCapabilitySourceV1(legalInput(root)).current();
}

function expectRuntimeOptionsInvalid(action: () => unknown, forbidden: readonly string[] = []): void {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  const error = thrown as RuntimeOptionsError;
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.retry).toBe("never");
  expect(error.recovery).toBe("fix_input");
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  const serialized = `${error.message}\n${error.code}\n${JSON.stringify(error)}`;
  for (const token of forbidden) {
    expect(serialized).not.toContain(token);
  }
}

function snapshotBinding(
  sourceVersion: string,
  sourceRef: Readonly<{ kind: string; id: string; revision: number }> | null,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion,
    sourceRef,
    contentDigest: SNAPSHOT_DIGEST,
  });
}

function snapshotValue(hostPhysicalCapability: unknown) {
  const hardDeny = getCurrentHardDenyCorpus();
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    composition: snapshotBinding("composition-v1", {
      kind: "composition",
      id: "comp-1",
      revision: 1,
    }),
    parent: null,
    hostPhysicalCapability,
    sandboxMode: "read_only" as const,
    approvalPolicy: "on_request" as const,
    ruleSets: Object.freeze([
      snapshotBinding("permission-rule-set-definition-v1", {
        kind: "permission-rule-set",
        id: "rules-1",
        revision: 1,
      }),
    ]),
    ruleLayers: Object.freeze({
      managed: SNAPSHOT_DIGEST,
      user: SNAPSHOT_DIGEST,
      project: SNAPSHOT_DIGEST,
      runtime: SNAPSHOT_DIGEST,
    }),
    islands: Object.freeze({
      character: Object.freeze([]),
      skill: Object.freeze([]),
      subagent: Object.freeze([]),
    }),
    startInputOverride: null,
    hardDeny: Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion: hardDeny.sourceVersion,
      sourceRef: null,
      contentDigest: hardDeny.contentDigest,
    }),
  });
}

describe("WO-ITEM-02-028 createHostPhysicalCapabilitySourceV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-02-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("independent encoder matches handwritten fixture digest", () => {
    expect(oracleContentDigest(LEGAL_ROOT)).toBe(legalDigest());
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.id === "current-legal") {
      const inputRoot = { kind: "authorized-root" as const, id: "root:ceiling-a", revision: 1 };
      const source = createHostPhysicalCapabilitySourceV1({
        schemaVersion: 1,
        selectedAuthorizedRoot: inputRoot,
      });
      const binding = source.current();
      expect(Object.keys(binding)).toEqual([
        "schemaVersion",
        "sourceVersion",
        "sourceRef",
        "contentDigest",
      ]);
      expect(binding.schemaVersion).toBe(1);
      expect(binding.sourceVersion).toBe("host-physical-capability-v1");
      expect(binding.sourceRef).toEqual(LEGAL_ROOT);
      expect(binding.sourceRef).not.toBe(inputRoot);
      expect(binding.contentDigest).toBe(row.expected.contentDigest);
      expect(binding.contentDigest).toBe(oracleContentDigest(LEGAL_ROOT));
      expect(Object.isFrozen(binding)).toBe(true);
      expect(Object.isFrozen(binding.sourceRef)).toBe(true);
      inputRoot.id = "root:ceiling-mutated";
      const again = source.current();
      expect(again).not.toBe(binding);
      expect(again.sourceRef).not.toBe(binding.sourceRef);
      expect(again.sourceRef.id).toBe("root:ceiling-a");
      expect(again.contentDigest).toBe(row.expected.contentDigest);
      return;
    }
    if (row.id === "current-instance-stable") {
      const first = currentOf();
      const second = currentOf();
      expect(first.contentDigest).toBe(row.expected.contentDigest);
      expect(second.contentDigest).toBe(first.contentDigest);
      expect(first).not.toBe(second);
      expect(first.sourceRef).not.toBe(second.sourceRef);
      expect(first.sourceRef).toEqual(LEGAL_ROOT);
      return;
    }
    if (row.id === "current-root-id") {
      const other = Object.freeze({
        kind: "authorized-root" as const,
        id: "root:ceiling-b",
        revision: 1,
      });
      const binding = currentOf(other);
      expect(binding.contentDigest).not.toBe(legalDigest());
      expect(binding.contentDigest).toBe(oracleContentDigest(other));
      expect(binding.sourceRef.id).toBe("root:ceiling-b");
      return;
    }
    if (row.id === "current-root-revision") {
      const other = Object.freeze({
        kind: "authorized-root" as const,
        id: "root:ceiling-a",
        revision: 2,
      });
      const binding = currentOf(other);
      expect(binding.contentDigest).not.toBe(legalDigest());
      expect(binding.contentDigest).toBe(oracleContentDigest(other));
      expect(binding.sourceRef.revision).toBe(2);
      return;
    }
    if (row.id === "current-extra-key") {
      expect(row.expected.code).toBe("RUNTIME_OPTIONS_INVALID");
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: LEGAL_ROOT,
        extra: true,
      })));
      return;
    }
    if (row.id === "current-path") {
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: SECRET_PATH,
      })), [SECRET_PATH, "root:ceiling-a"]);
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: LEGAL_ROOT,
        path: SECRET_PATH,
        absolutePath: SECRET_PATH,
        nativePath: SECRET_PATH,
      })), [SECRET_PATH]);
      return;
    }
    if (row.id === "current-grant") {
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: LEGAL_ROOT,
        grant: Object.freeze({
          capabilities: Object.freeze([SECRET_GRANT, "execute"]),
          purpose: "policy-receipt-ceiling",
        }),
      })), [SECRET_GRANT, "policy-receipt-ceiling", "root:ceiling-a"]);
      return;
    }
    if (row.id === "current-instance-fields") {
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: LEGAL_ROOT,
        hostInstanceId: SECRET_INSTANCE,
        attestationRef: SECRET_ATTESTATION,
        clock: Object.freeze({ now: 1 }),
        manifestDigest: "sha256:deadbeef",
        nonce: "nonce-ceiling",
        platform: "darwin",
      })), [SECRET_INSTANCE, SECRET_ATTESTATION, "nonce-ceiling", "root:ceiling-a"]);
      return;
    }
    if (row.id === "current-wrong-kind") {
      expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
        schemaVersion: 1,
        selectedAuthorizedRoot: Object.freeze({
          kind: "composition",
          id: "root:ceiling-a",
          revision: 1,
        }),
      })), ["composition", "root:ceiling-a"]);
      return;
    }
    throw new Error(`unhandled fixture case ${row.id}`);
  });

  it("rejects closed-shape traps without echoing input", () => {
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(null));
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(undefined));
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
      selectedAuthorizedRoot: LEGAL_ROOT,
    })));
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(Object.freeze({
      schemaVersion: -0,
      selectedAuthorizedRoot: LEGAL_ROOT,
    })));
    const inherited = Object.create(legalInput()) as unknown;
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(inherited));
    const withSymbol = {
      schemaVersion: 1 as const,
      selectedAuthorizedRoot: LEGAL_ROOT,
    };
    Object.defineProperty(withSymbol, Symbol("injected"), { enumerable: true, value: SECRET_PATH });
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(withSymbol), [SECRET_PATH]);
    let accessorReads = 0;
    const accessor = {
      schemaVersion: 1 as const,
      selectedAuthorizedRoot: LEGAL_ROOT,
    };
    Object.defineProperty(accessor, "selectedAuthorizedRoot", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error(ACCESSOR_TRAP);
      },
    });
    expectRuntimeOptionsInvalid(() => createHostPhysicalCapabilitySourceV1(accessor), [ACCESSOR_TRAP, SECRET_PATH]);
    expect(accessorReads).toBe(0);
  });

  it("source stays a Host-owned honest ceiling producer", () => {
    expect(SOURCE).toContain("createHostPhysicalCapabilitySourceV1");
    expect(SOURCE).toContain("prologue-host-physical-capability-v1");
    expect(SOURCE).toContain("host-physical-capability-v1");
    expect(SOURCE).toContain("proven");
    expect(SOURCE).toContain("closed");
    expect(SOURCE).toContain("none");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("createRuntimeHostError");
    expect(SOURCE).not.toContain("manifestDigest");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("policy/domain");
    expect(SOURCE).not.toContain("seatbelt");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toContain("prologue-sandbox");
    expect(SOURCE).not.toContain("JSON.stringify");
    expect(SOURCE).not.toContain("permission-snapshot-hash");
    expect(SOURCE).not.toContain("host/manifest");
    expect(SOURCE).not.toContain("host/contract");
  });

  it("plugs current() into snapshot hostPhysicalCapability and changes hash with root revision", () => {
    const first = currentOf();
    const second = currentOf(Object.freeze({
      kind: "authorized-root",
      id: "root:ceiling-a",
      revision: 2,
    }));
    const hashedFirst = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: snapshotValue(first),
    }));
    const hashedSecond = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: snapshotValue(second),
    }));
    expect(hashedFirst.status).toBe("ok");
    expect(hashedSecond.status).toBe("ok");
    if (hashedFirst.status !== "ok" || hashedSecond.status !== "ok") return;
    expect(hashedFirst.value.hash.startsWith("sha256:")).toBe(true);
    expect(hashedFirst.value.hash.length).toBe(71);
    expect(hashedFirst.value.hash).not.toBe(hashedSecond.value.hash);
  });
});
