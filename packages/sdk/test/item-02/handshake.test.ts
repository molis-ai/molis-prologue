import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createRuntimeHostError } from "../../src/host/errors.js";
import { validateClockReading } from "../../src/kernel/clock.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostManifestDigest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
  validateHostManifest,
} from "../../src/host/manifest.js";

type CapabilityRequestFixture = {
  id: string;
  minMajor: number;
  minMinor: number;
  required: boolean;
};

type ManifestCapabilityFixture = {
  id: string;
  major: number;
  minor: number;
  commandIds: string[];
};

type RequestFixture = {
  clientProtocol: {
    min: { major: number; minor: number };
    max: { major: number; minor: number };
  };
  app: {
    appId: string;
    appVersion: string;
    dataCompatibilityVersion: number;
  };
  requiredCapabilities: CapabilityRequestFixture[];
  optionalCapabilities: CapabilityRequestFixture[];
};

type ReceiptFixture = {
  identityProof: {
    clientHandshakeNonce: string;
    ownerSubjectId: string;
    runtimeInstanceId: string;
    proofRef: string;
  };
  manifest: {
    schemaVersion: number;
    protocol: { major: number; minor: number };
    hostInstanceId: string;
    platform: string;
    capabilities: ManifestCapabilityFixture[];
    attestationRef: string;
    manifestDigest: string;
  };
  clockBaseline: {
    wallTimeMs: number;
    monotonicMs: number;
    clockFingerprint: string;
  };
  negotiatedDigest: string;
};

type HandshakeInputFixture = {
  request: RequestFixture;
  receipt: ReceiptFixture;
};

type VerifiedHostIdentityFixture = {
  ownerSubjectId: string;
  runtimeInstanceId: string;
  hostInstanceId: string;
  proofRef: string;
};

type Mutation =
  | "protocol_major_mismatch"
  | "host_minor_too_new"
  | "duplicate_capability_or_command"
  | "unknown_manifest_capability"
  | "extra_or_bootstrap_command"
  | "reused_command"
  | "missing_known_command"
  | "required_capability_absent"
  | "unknown_required_capability"
  | "required_version_insufficient"
  | "invalid_request_flag_or_duplicate"
  | "identity_binding_mismatch"
  | "manifest_digest_mismatch"
  | "negotiated_digest_mismatch"
  | "invalid_nonce"
  | "unsafe_clock"
  | "closed_shape_attack"
  | "unsafe_error_context";

type ErrorCode =
  | "RUNTIME_OPTIONS_INVALID"
  | "RUNTIME_IDENTITY_REJECTED"
  | "HOST_PROTOCOL_INCOMPATIBLE"
  | "HOST_MANIFEST_INVALID"
  | "HOST_CAPABILITY_MISSING"
  | "HOST_COMMAND_MISSING"
  | "HOST_RESPONSE_INVALID";

type Fixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-001";
  validCase: {
    request: RequestFixture;
    receipt: ReceiptFixture;
    manifestPreimage: string;
    manifestDigest: string;
    negotiatedPreimage: string;
    negotiatedDigest: string;
    verifiedHostIdentity: VerifiedHostIdentityFixture;
  };
  negativeCases: readonly {
    caseId: string;
    mutation: Mutation;
    expectedCode: ErrorCode;
  }[];
};

type SafeRuntimeHostError = Error & {
  readonly code: string;
  readonly retry: string;
  readonly recovery: string;
  readonly safeRef?: string;
  readonly causeRef?: string;
};

const FIXTURE = new URL("../fixtures/item-02/host-handshake-v1.json", import.meta.url);

const ERROR_POLICIES = [
  ["RUNTIME_OPTIONS_INVALID", "never", "fix_input"],
  ["RUNTIME_IDENTITY_REJECTED", "never", "reopen_runtime"],
  ["STORAGE_OPEN_FAILED", "never", "manual_storage_repair"],
  ["RUNTIME_FAILED", "never", "reopen_runtime"],
  ["RUNTIME_CANCELLED", "never", "reopen_runtime"],
  ["RUNTIME_STARTUP_TIMEOUT", "never", "reopen_runtime"],
  ["RUNTIME_CAPABILITY_UNAVAILABLE", "after_capability_change", "upgrade_host"],
  ["HOST_PROTOCOL_INCOMPATIBLE", "never", "upgrade_host"],
  ["HOST_MANIFEST_INVALID", "never", "upgrade_host"],
  ["HOST_CAPABILITY_MISSING", "after_capability_change", "upgrade_host"],
  ["HOST_COMMAND_MISSING", "after_capability_change", "upgrade_host"],
  ["HOST_TRANSPORT_UNAVAILABLE", "after_restart", "reopen_runtime"],
  ["HOST_RESPONSE_INVALID", "after_restart", "reopen_runtime"],
  ["NOT_FOUND", "never", "retry_with_current_state"],
  ["REVISION_CONFLICT", "never", "retry_with_current_state"],
  ["CURSOR_INVALID", "never", "fix_input"],
  ["STORAGE_CORRUPT", "never", "manual_storage_repair"],
  ["STORAGE_UNAVAILABLE", "after_restart", "reopen_runtime"],
  ["SEQUENCE_CONFLICT", "never", "retry_with_current_state"],
  ["LEASE_HELD", "same_input", "retry_with_current_state"],
  ["LEASE_LOST", "never", "retry_with_current_state"],
  ["CLOCK_UNSAFE", "after_restart", "reopen_runtime"],
  ["SECURE_CONTENT_UNAVAILABLE", "after_capability_change", "upgrade_host"],
  ["AAD_MISMATCH", "never", "fix_input"],
  ["KEY_NOT_FOUND", "never", "retry_with_current_state"],
  ["PURGE_UNCERTAIN", "never", "reconcile_purge"],
  ["IDEMPOTENCY_CONFLICT", "never", "fix_input"],
  ["SHUTDOWN_TIMEOUT", "never", "reopen_runtime"],
  ["SHUTDOWN_INCOMPLETE", "after_restart", "reopen_runtime"],
  ["RUNTIME_NOT_READY", "same_input", "retry_with_current_state"],
  ["SCHEMA_NEWER_THAN_RUNTIME", "never", "upgrade_runtime"],
  ["SCHEMA_PATH_UNAVAILABLE", "never", "upgrade_runtime"],
  ["MIGRATION_LEASE_LOST", "never", "retry_with_current_state"],
  ["MIGRATION_STEP_FAILED", "never", "manual_storage_repair"],
] as const;

async function loadFixture(): Promise<Fixture> {
  return JSON.parse(await readFile(FIXTURE, "utf8")) as Fixture;
}

function clone<T>(input: T): T {
  return structuredClone(input);
}

function makeInput(fixture: Fixture): HandshakeInputFixture {
  return clone({
    request: fixture.validCase.request,
    receipt: fixture.validCase.receipt,
  });
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function hashOracle(preimage: string): string {
  return `sha256:${createHash("sha256").update(preimage, "utf8").digest("hex")}`;
}

function capabilityRowOracle(capability: ManifestCapabilityFixture): string {
  const commandIds = [...capability.commandIds].sort(compareCodeUnits);
  return `{"id":${JSON.stringify(capability.id)},"major":${capability.major},"minor":${capability.minor},"commandIds":[${commandIds.map((command) => JSON.stringify(command)).join(",")}]}`;
}

function manifestPreimageOracle(manifest: ReceiptFixture["manifest"]): string {
  const capabilities = [...manifest.capabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id))
    .map(capabilityRowOracle)
    .join(",");
  return "prologue-host-manifest-v1\0" +
    `{"schemaVersion":${manifest.schemaVersion},"protocol":{"major":${manifest.protocol.major},"minor":${manifest.protocol.minor}},` +
    `"hostInstanceId":${JSON.stringify(manifest.hostInstanceId)},` +
    `"platform":${JSON.stringify(manifest.platform)},` +
    `"capabilities":[${capabilities}],` +
    `"attestationRef":${JSON.stringify(manifest.attestationRef)}}`;
}

function capabilityRequestOracle(capability: CapabilityRequestFixture): string {
  return `{"id":${JSON.stringify(capability.id)},"minMajor":${capability.minMajor},"minMinor":${capability.minMinor},"required":${capability.required ? "true" : "false"}}`;
}

function negotiatedPreimageOracle(input: HandshakeInputFixture): string {
  const requiredCapabilities = [...input.request.requiredCapabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id))
    .map(capabilityRequestOracle)
    .join(",");
  const optionalCapabilities = [...input.request.optionalCapabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id))
    .map(capabilityRequestOracle)
    .join(",");
  const proof = input.receipt.identityProof;
  const manifest = input.receipt.manifest;
  return "prologue-host-negotiation-v1\0" +
    `{"clientProtocol":{"min":{"major":${input.request.clientProtocol.min.major},"minor":${input.request.clientProtocol.min.minor}},"max":{"major":${input.request.clientProtocol.max.major},"minor":${input.request.clientProtocol.max.minor}}},` +
    `"app":{"appId":${JSON.stringify(input.request.app.appId)},"appVersion":${JSON.stringify(input.request.app.appVersion)},"dataCompatibilityVersion":${input.request.app.dataCompatibilityVersion}},` +
    `"requiredCapabilities":[${requiredCapabilities}],` +
    `"optionalCapabilities":[${optionalCapabilities}],` +
    `"identityProof":{"clientHandshakeNonce":${JSON.stringify(proof.clientHandshakeNonce)},"ownerSubjectId":${JSON.stringify(proof.ownerSubjectId)},"runtimeInstanceId":${JSON.stringify(proof.runtimeInstanceId)},"proofRef":${JSON.stringify(proof.proofRef)}},` +
    `"hostInstanceId":${JSON.stringify(manifest.hostInstanceId)},` +
    `"attestationRef":${JSON.stringify(manifest.attestationRef)},` +
    `"manifestDigest":${JSON.stringify(manifest.manifestDigest)}}`;
}

function synchronizeManifestDigest(input: HandshakeInputFixture): void {
  input.receipt.manifest.manifestDigest = hashOracle(manifestPreimageOracle(input.receipt.manifest));
}

function synchronizeNegotiatedDigest(input: HandshakeInputFixture): void {
  input.receipt.negotiatedDigest = hashOracle(negotiatedPreimageOracle(input));
}

function fixtureCode(fixture: Fixture, mutation: Mutation): ErrorCode {
  const row = fixture.negativeCases.find((candidate) => candidate.mutation === mutation);
  if (!row) {
    throw new Error(`missing fixture mutation ${mutation}`);
  }
  return row.expectedCode;
}

function buildMutation(fixture: Fixture, mutation: Mutation): HandshakeInputFixture {
  const input = makeInput(fixture);
  switch (mutation) {
    case "protocol_major_mismatch":
      input.receipt.manifest.protocol.major = 0;
      return input;
    case "host_minor_too_new":
      input.receipt.manifest.protocol.minor = input.request.clientProtocol.max.minor + 1;
      synchronizeManifestDigest(input);
      return input;
    case "duplicate_capability_or_command":
      input.receipt.manifest.capabilities.push(clone(input.receipt.manifest.capabilities[0]!));
      return input;
    case "unknown_manifest_capability":
      input.receipt.manifest.capabilities[0]!.id = "unknown.host@1";
      return input;
    case "extra_or_bootstrap_command":
      input.receipt.manifest.capabilities[0]!.commandIds.push("plugin:prologue-host|handshake_v1");
      return input;
    case "reused_command":
      input.receipt.manifest.capabilities.push({
        id: "storage.journal@1",
        major: 1,
        minor: 1,
        commandIds: [
          "plugin:prologue-host|journal_append_v1",
          "plugin:prologue-host|journal_read_v1",
          "plugin:prologue-host|atomic_get_v1",
        ],
      });
      return input;
    case "missing_known_command":
      input.receipt.manifest.capabilities[1]!.commandIds.pop();
      return input;
    case "required_capability_absent":
      input.receipt.manifest.capabilities = input.receipt.manifest.capabilities.filter(
        (capability) => capability.id !== "storage.atomic@1",
      );
      synchronizeManifestDigest(input);
      return input;
    case "unknown_required_capability":
      input.request.requiredCapabilities[0]!.id = "unknown.required@1";
      return input;
    case "required_version_insufficient":
      input.request.requiredCapabilities[0]!.minMinor += 1;
      return input;
    case "invalid_request_flag_or_duplicate":
      input.request.requiredCapabilities[0]!.required = false;
      return input;
    case "identity_binding_mismatch":
      input.receipt.identityProof.ownerSubjectId = "owner:mutated";
      return input;
    case "manifest_digest_mismatch":
      input.receipt.manifest.manifestDigest = `sha256:${"0".repeat(64)}`;
      return input;
    case "negotiated_digest_mismatch":
      input.receipt.negotiatedDigest = `sha256:${"0".repeat(64)}`;
      return input;
    case "invalid_nonce":
      input.receipt.identityProof.clientHandshakeNonce += "=";
      return input;
    case "unsafe_clock":
      input.receipt.clockBaseline.wallTimeMs = -1;
      return input;
    case "closed_shape_attack":
      (input.receipt as ReceiptFixture & { unexpected?: string }).unexpected = "injected";
      return input;
    case "unsafe_error_context":
      return input;
  }
}

function capture(action: () => unknown): SafeRuntimeHostError {
  try {
    action();
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected an error");
}

function expectStableError(action: () => unknown, code: string): SafeRuntimeHostError {
  const error = capture(action);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe(code);
  expect(error.code).toBe(code);
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  expect(error.stack).toBeUndefined();
  expect("cause" in error).toBe(false);
  return error;
}

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) {
    return;
  }
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      expectDeepFrozen(descriptor.value);
    }
  }
}

describe("CTR-ITEM-02-002 Host protocol, manifest, and handshake validator", () => {
  it("[CASE-01] validates the hand-written oracle, exact identity, normalized output, and deep freeze", async () => {
    const fixture = await loadFixture();
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "validCase", "negativeCases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-02-001");
    expect(Object.keys(fixture.validCase)).toEqual([
      "request",
      "receipt",
      "manifestPreimage",
      "manifestDigest",
      "negotiatedPreimage",
      "negotiatedDigest",
      "verifiedHostIdentity",
    ]);
    expect(fixture.negativeCases.map((row) => row.caseId)).toEqual(
      [...fixture.negativeCases.map((row) => row.caseId)].sort(compareCodeUnits),
    );
    for (const row of fixture.negativeCases) {
      expect(Object.keys(row)).toEqual(["caseId", "mutation", "expectedCode"]);
    }
    expect(manifestPreimageOracle(fixture.validCase.receipt.manifest)).toBe(fixture.validCase.manifestPreimage);
    expect(negotiatedPreimageOracle(makeInput(fixture))).toBe(fixture.validCase.negotiatedPreimage);
    expect(Array.from(new TextEncoder().encode(manifestPreimageOracle(fixture.validCase.receipt.manifest)))).toEqual(
      Array.from(new TextEncoder().encode(fixture.validCase.manifestPreimage)),
    );
    expect(Array.from(new TextEncoder().encode(negotiatedPreimageOracle(makeInput(fixture))))).toEqual(
      Array.from(new TextEncoder().encode(fixture.validCase.negotiatedPreimage)),
    );
    expect(hashOracle(fixture.validCase.manifestPreimage)).toBe(fixture.validCase.manifestDigest);
    expect(hashOracle(fixture.validCase.negotiatedPreimage)).toBe(fixture.validCase.negotiatedDigest);

    const manifestPreimage = clone(fixture.validCase.receipt.manifest);
    const ignoredDigest = manifestPreimage.manifestDigest;
    delete (manifestPreimage as Partial<typeof manifestPreimage>).manifestDigest;
    void ignoredDigest;
    expect(deriveHostManifestDigest(manifestPreimage)).toBe(fixture.validCase.manifestDigest);
    expect(deriveHostNegotiatedDigest({
      request: fixture.validCase.request,
      identityProof: fixture.validCase.receipt.identityProof,
      hostInstanceId: fixture.validCase.receipt.manifest.hostInstanceId,
      attestationRef: fixture.validCase.receipt.manifest.attestationRef,
      manifestDigest: fixture.validCase.manifestDigest,
    })).toBe(fixture.validCase.negotiatedDigest);

    const runtimeRequest = createRuntimeHostHandshakeRequest({
      app: fixture.validCase.request.app,
      requiredCapabilities: fixture.validCase.request.requiredCapabilities,
      optionalCapabilities: fixture.validCase.request.optionalCapabilities,
    });
    expect(runtimeRequest.clientProtocol).toEqual({
      min: { major: 1, minor: 0 },
      max: { major: 1, minor: 0 },
    });
    expectDeepFrozen(runtimeRequest);

    const output = validateHostHandshakeReceipt(makeInput(fixture));
    expect(output.verifiedHostIdentity).toEqual(fixture.validCase.verifiedHostIdentity);
    expect(output.manifest).toEqual(fixture.validCase.receipt.manifest);
    expect(output.clockBaseline).toEqual(fixture.validCase.receipt.clockBaseline);
    const directClockBaseline = validateClockReading(fixture.validCase.receipt.clockBaseline);
    expect(JSON.stringify(output.clockBaseline)).toBe(JSON.stringify(directClockBaseline));
    expect(output.negotiatedDigest).toBe(fixture.validCase.negotiatedDigest);
    expectDeepFrozen(output);
  });

  it("[CASE-02] canonicalizes capability, command, and request input order", async () => {
    const fixture = await loadFixture();
    const input = makeInput(fixture);
    input.receipt.manifest.capabilities.reverse();
    for (const capability of input.receipt.manifest.capabilities) {
      capability.commandIds.reverse();
    }
    input.request.optionalCapabilities.reverse();

    const output = validateHostHandshakeReceipt(input);
    expect(output.manifest.manifestDigest).toBe(fixture.validCase.manifestDigest);
    expect(output.negotiatedDigest).toBe(fixture.validCase.negotiatedDigest);
    expect(output.manifest.capabilities.map((capability) => capability.id)).toEqual([
      "clock.monotonic@1",
      "storage.atomic@1",
    ]);
    expect(output.manifest.capabilities[1]?.commandIds).toEqual([
      "plugin:prologue-host|atomic_commit_v1",
      "plugin:prologue-host|atomic_get_v1",
      "plugin:prologue-host|atomic_list_v1",
    ]);
  });

  it("[CASE-03] rejects both incompatible Host protocol majors", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "protocol_major_mismatch")),
      fixtureCode(fixture, "protocol_major_mismatch"),
    );
    const futureMajor = makeInput(fixture);
    futureMajor.receipt.manifest.protocol.major = 2;
    expectStableError(
      () => validateHostHandshakeReceipt(futureMajor),
      fixtureCode(fixture, "protocol_major_mismatch"),
    );
  });

  it("[CASE-04] rejects a Host minor beyond the client range", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "host_minor_too_new")),
      fixtureCode(fixture, "host_minor_too_new"),
    );
  });

  it("[CASE-05] rejects duplicate capability rows and duplicate commands", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "duplicate_capability_or_command")),
      fixtureCode(fixture, "duplicate_capability_or_command"),
    );
    const duplicateCommand = makeInput(fixture);
    duplicateCommand.receipt.manifest.capabilities[1]!.commandIds.push(
      duplicateCommand.receipt.manifest.capabilities[1]!.commandIds[0]!,
    );
    expectStableError(
      () => validateHostHandshakeReceipt(duplicateCommand),
      fixtureCode(fixture, "duplicate_capability_or_command"),
    );
  });

  it("[CASE-06] rejects an unknown manifest capability", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "unknown_manifest_capability")),
      fixtureCode(fixture, "unknown_manifest_capability"),
    );
  });

  it("[CASE-07] rejects an extra known command and bootstrap command", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "extra_or_bootstrap_command")),
      fixtureCode(fixture, "extra_or_bootstrap_command"),
    );
    const extraKnownCommand = makeInput(fixture);
    extraKnownCommand.receipt.manifest.capabilities[1]!.commandIds.push(
      "plugin:prologue-host|secure_write_v1",
    );
    expectStableError(
      () => validateHostHandshakeReceipt(extraKnownCommand),
      fixtureCode(fixture, "extra_or_bootstrap_command"),
    );
  });

  it("[CASE-08] rejects a command reused across capability rows", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "reused_command")),
      fixtureCode(fixture, "reused_command"),
    );
  });

  it("[CASE-09] distinguishes a missing exact known command", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "missing_known_command")),
      fixtureCode(fixture, "missing_known_command"),
    );
  });

  it("[CASE-10] rejects an absent required capability", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "required_capability_absent")),
      fixtureCode(fixture, "required_capability_absent"),
    );
  });

  it("[CASE-11] rejects an unknown required capability", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "unknown_required_capability")),
      fixtureCode(fixture, "unknown_required_capability"),
    );
  });

  it("[CASE-12] rejects a required capability whose version is insufficient", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "required_version_insufficient")),
      fixtureCode(fixture, "required_version_insufficient"),
    );
  });

  it("[CASE-13] leaves unknown, absent, and insufficient optional capabilities unavailable", async () => {
    const fixture = await loadFixture();
    const input = makeInput(fixture);
    input.request.optionalCapabilities[0]!.minMajor = 2;
    synchronizeNegotiatedDigest(input);
    const output = validateHostHandshakeReceipt(input);
    const actualIds = output.manifest.capabilities.map((capability) => capability.id);
    expect(actualIds).not.toContain("secure-content@1");
    expect(actualIds).not.toContain("unknown.optional@1");
    expect(output.manifest.capabilities).toHaveLength(2);
  });

  it("[CASE-14] rejects wrong request flags, group duplicates, and cross-group duplicates", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "invalid_request_flag_or_duplicate")),
      fixtureCode(fixture, "invalid_request_flag_or_duplicate"),
    );
    const duplicate = makeInput(fixture);
    duplicate.request.requiredCapabilities.push(clone(duplicate.request.requiredCapabilities[0]!));
    expectStableError(
      () => validateHostHandshakeReceipt(duplicate),
      fixtureCode(fixture, "invalid_request_flag_or_duplicate"),
    );
    const crossGroup = makeInput(fixture);
    crossGroup.request.optionalCapabilities.push({
      ...clone(crossGroup.request.requiredCapabilities[0]!),
      required: false,
    });
    expectStableError(
      () => validateHostHandshakeReceipt(crossGroup),
      fixtureCode(fixture, "invalid_request_flag_or_duplicate"),
    );
  });

  it("[CASE-15] binds owner, runtime, proof, Host, and attestation to negotiated truth", async () => {
    const fixture = await loadFixture();
    for (const field of ["ownerSubjectId", "runtimeInstanceId", "proofRef"] as const) {
      const input = makeInput(fixture);
      input.receipt.identityProof[field] = `${input.receipt.identityProof[field]}-mutated`;
      expectStableError(
        () => validateHostHandshakeReceipt(input),
        fixtureCode(fixture, "identity_binding_mismatch"),
      );
    }
    for (const field of ["hostInstanceId", "attestationRef"] as const) {
      const input = makeInput(fixture);
      input.receipt.manifest[field] = `${input.receipt.manifest[field]}-mutated`;
      synchronizeManifestDigest(input);
      expectStableError(
        () => validateHostHandshakeReceipt(input),
        fixtureCode(fixture, "identity_binding_mismatch"),
      );
    }
  });

  it("[CASE-16] rejects a manifest digest mismatch", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "manifest_digest_mismatch")),
      fixtureCode(fixture, "manifest_digest_mismatch"),
    );
  });

  it("[CASE-17] rejects a negotiated digest mismatch", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "negotiated_digest_mismatch")),
      fixtureCode(fixture, "negotiated_digest_mismatch"),
    );
  });

  it("[CASE-18] rejects nonce padding, alphabet changes, noncanonical length, and decoded-size variants", async () => {
    const fixture = await loadFixture();
    const candidates = [
      buildMutation(fixture, "invalid_nonce"),
      makeInput(fixture),
      makeInput(fixture),
      makeInput(fixture),
    ];
    candidates[1]!.receipt.identityProof.clientHandshakeNonce = "+" + candidates[1]!.receipt.identityProof.clientHandshakeNonce.slice(1);
    candidates[2]!.receipt.identityProof.clientHandshakeNonce = candidates[2]!.receipt.identityProof.clientHandshakeNonce.slice(0, 42);
    candidates[3]!.receipt.identityProof.clientHandshakeNonce += "A";
    for (const input of candidates) {
      expectStableError(
        () => validateHostHandshakeReceipt(input),
        fixtureCode(fixture, "invalid_nonce"),
      );
    }
  });

  it("[CASE-19] rejects negative, fractional, non-finite, unsafe clocks and unsafe fingerprints", async () => {
    const fixture = await loadFixture();
    const candidates = [
      buildMutation(fixture, "unsafe_clock"),
      makeInput(fixture),
      makeInput(fixture),
      makeInput(fixture),
      makeInput(fixture),
      makeInput(fixture),
      makeInput(fixture),
    ];
    candidates[1]!.receipt.clockBaseline.monotonicMs = 1.5;
    candidates[2]!.receipt.clockBaseline.wallTimeMs = Number.POSITIVE_INFINITY;
    candidates[3]!.receipt.clockBaseline.monotonicMs = Number.MAX_SAFE_INTEGER + 1;
    candidates[4]!.receipt.clockBaseline.clockFingerprint = "clock secret";
    candidates[5]!.receipt.clockBaseline.clockFingerprint = "clock\\path";
    candidates[6]!.receipt.clockBaseline.clockFingerprint = "clock:fixture\n";
    for (const input of candidates) {
      const directError = expectStableError(
        () => validateClockReading(input.receipt.clockBaseline),
        fixtureCode(fixture, "unsafe_clock"),
      );
      const handshakeError = expectStableError(
        () => validateHostHandshakeReceipt(input),
        fixtureCode(fixture, "unsafe_clock"),
      );
      expect(JSON.stringify(handshakeError)).toBe(JSON.stringify(directError));
    }
  });

  it("[CASE-20] rejects closed-shape attacks without executing accessors or exposing raw trap causes", async () => {
    const fixture = await loadFixture();
    expectStableError(
      () => validateHostHandshakeReceipt(buildMutation(fixture, "closed_shape_attack")),
      fixtureCode(fixture, "closed_shape_attack"),
    );

    const outerExtra = makeInput(fixture) as HandshakeInputFixture & { injected?: string };
    outerExtra.injected = "injected";
    expectStableError(() => validateHostHandshakeReceipt(outerExtra), "RUNTIME_OPTIONS_INVALID");
    const outerSymbol = makeInput(fixture);
    Object.defineProperty(outerSymbol, Symbol("injected"), { enumerable: true, value: "injected" });
    expectStableError(() => validateHostHandshakeReceipt(outerSymbol), "RUNTIME_OPTIONS_INVALID");
    const outerMissing = makeInput(fixture) as Partial<HandshakeInputFixture>;
    delete outerMissing.receipt;
    expectStableError(() => validateHostHandshakeReceipt(outerMissing), "RUNTIME_OPTIONS_INVALID");

    const receiptInherited = makeInput(fixture);
    receiptInherited.receipt = Object.create(receiptInherited.receipt) as ReceiptFixture;
    expectStableError(() => validateHostHandshakeReceipt(receiptInherited), "HOST_RESPONSE_INVALID");
    class ReceiptCandidate {
      identityProof = fixture.validCase.receipt.identityProof;
      manifest = fixture.validCase.receipt.manifest;
      clockBaseline = fixture.validCase.receipt.clockBaseline;
      negotiatedDigest = fixture.validCase.receipt.negotiatedDigest;
    }
    const receiptClass = makeInput(fixture);
    receiptClass.receipt = new ReceiptCandidate() as ReceiptFixture;
    expectStableError(() => validateHostHandshakeReceipt(receiptClass), "HOST_RESPONSE_INVALID");
    const receiptArray = makeInput(fixture);
    receiptArray.receipt = [] as unknown as ReceiptFixture;
    expectStableError(() => validateHostHandshakeReceipt(receiptArray), "HOST_RESPONSE_INVALID");

    const manifestMissing = makeInput(fixture);
    delete (manifestMissing.receipt.manifest.protocol as Partial<ReceiptFixture["manifest"]["protocol"]>).minor;
    expectStableError(() => validateHostHandshakeReceipt(manifestMissing), "HOST_MANIFEST_INVALID");
    const manifestSymbol = makeInput(fixture);
    Object.defineProperty(manifestSymbol.receipt.manifest, Symbol("injected"), { enumerable: true, value: "injected" });
    expectStableError(() => validateHostHandshakeReceipt(manifestSymbol), "HOST_MANIFEST_INVALID");
    const manifestInherited = makeInput(fixture);
    manifestInherited.receipt.manifest = Object.create(manifestInherited.receipt.manifest) as ReceiptFixture["manifest"];
    expectStableError(() => validateHostHandshakeReceipt(manifestInherited), "HOST_MANIFEST_INVALID");
    const manifestArray = makeInput(fixture);
    manifestArray.receipt.manifest = [] as unknown as ReceiptFixture["manifest"];
    expectStableError(() => validateHostHandshakeReceipt(manifestArray), "HOST_MANIFEST_INVALID");

    const accessor = makeInput(fixture);
    let accessorReads = 0;
    Object.defineProperty(accessor.receipt, "clockBaseline", {
      configurable: true,
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("raw-clock-secret");
      },
    });
    const accessorError = expectStableError(() => validateHostHandshakeReceipt(accessor), "HOST_RESPONSE_INVALID");
    expect(accessorReads).toBe(0);
    expect(accessorError.message).not.toContain("raw-clock-secret");

    const proxy = makeInput(fixture);
    proxy.receipt = new Proxy(proxy.receipt, {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    }) as ReceiptFixture;
    const proxyError = expectStableError(() => validateHostHandshakeReceipt(proxy), "HOST_RESPONSE_INVALID");
    expect(proxyError.message).not.toContain("raw-proxy-secret");

    const revokedArray = Proxy.revocable([], {});
    revokedArray.revoke();
    const revokedArrayInput = makeInput(fixture);
    revokedArrayInput.receipt.manifest.capabilities = revokedArray.proxy as unknown as ManifestCapabilityFixture[];
    expectStableError(() => validateHostHandshakeReceipt(revokedArrayInput), "HOST_MANIFEST_INVALID");
  });

  it("[CASE-21] returns copied output that does not alias mutable request or receipt sources", async () => {
    const fixture = await loadFixture();
    const source = makeInput(fixture);
    const output = validateHostHandshakeReceipt(source);
    const before = JSON.stringify(output);

    source.request.clientProtocol.min.major = 2;
    source.request.clientProtocol.max.minor = 0;
    source.request.app.appId = "com.prologue.mutated";
    source.request.requiredCapabilities[0]!.id = "unknown.required@1";
    source.request.requiredCapabilities[0]!.minMajor = 0;
    source.request.optionalCapabilities[0]!.id = "unknown.optional.mutated@1";
    source.request.optionalCapabilities.reverse();
    source.receipt.identityProof.ownerSubjectId = "owner:mutated";
    source.receipt.identityProof.runtimeInstanceId = "runtime:mutated";
    source.receipt.identityProof.proofRef = "proof:mutated";
    source.receipt.manifest.protocol.minor = 0;
    source.receipt.manifest.hostInstanceId = "host:mutated";
    source.receipt.manifest.attestationRef = "attest:mutated";
    source.receipt.manifest.capabilities[0]!.commandIds[0] = "plugin:prologue-host|mutated";
    source.receipt.manifest.capabilities.reverse();
    source.receipt.clockBaseline.wallTimeMs = 0;
    source.receipt.clockBaseline.clockFingerprint = "clock:mutated";
    source.receipt.negotiatedDigest = `sha256:${"f".repeat(64)}`;

    expect(JSON.stringify(output)).toBe(before);
    expect(output.manifest).not.toBe(source.receipt.manifest);
    expect(output.clockBaseline).not.toBe(source.receipt.clockBaseline);
    expect(output.verifiedHostIdentity).not.toBe(source.receipt.identityProof);
    expectDeepFrozen(output);
  });

  it("[CASE-22] maps every fixed error policy and redacts raw errors, paths, secrets, and invalid refs", async () => {
    const fixture = await loadFixture();
    for (const [code, retry, recovery] of ERROR_POLICIES) {
      const error = code === "REVISION_CONFLICT"
        ? createRuntimeHostError(code, { currentRevision: 0 })
        : createRuntimeHostError(code);
      expect(error.name).toBe("RuntimeHostError");
      expect(error.message).toBe(code);
      expect(error.code).toBe(code);
      expect(error.retry).toBe(retry);
      expect(error.recovery).toBe(recovery);
      expect(Object.isFrozen(error)).toBe(true);
      if (code === "REVISION_CONFLICT") {
        expect(Object.keys(error).sort()).toEqual(["code", "currentRevision", "recovery", "retry"]);
        expect(error.currentRevision).toBe(0);
      } else {
        expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
        expect("currentRevision" in error).toBe(false);
      }
      expect(error.stack).toBeUndefined();
      expect("cause" in error).toBe(false);
    }

    const validContext = { safeRef: "ref:fixture/1", causeRef: "cause:fixture/1" };
    const contextual = createRuntimeHostError("HOST_MANIFEST_INVALID", validContext);
    expect(Object.keys(contextual).sort()).toEqual(["causeRef", "code", "recovery", "retry", "safeRef"]);
    expect(contextual.safeRef).toBe(validContext.safeRef);
    expect(contextual.causeRef).toBe(validContext.causeRef);

    let contextAccessorReads = 0;
    const accessorContext = {};
    Object.defineProperty(accessorContext, "safeRef", {
      enumerable: true,
      get() {
        contextAccessorReads += 1;
        throw new Error("raw-context-secret");
      },
    });
    const invalidContexts: unknown[] = [
      new Error("/absolute/path/raw-secret"),
      { safeRef: "/absolute/path/raw-secret" },
      { causeRef: "secret token" },
      { safeRef: "ref:fixture\n" },
      { safeRef: "ref:ok", unexpected: "raw-secret" },
      accessorContext,
    ];
    for (const context of invalidContexts) {
      const error = createRuntimeHostError("HOST_MANIFEST_INVALID", context as never);
      expect(error.code).toBe(fixtureCode(fixture, "unsafe_error_context"));
      expect(error.message).toBe("HOST_RESPONSE_INVALID");
      expect(error.retry).toBe("after_restart");
      expect(error.recovery).toBe("reopen_runtime");
      expect(error.stack).toBeUndefined();
      expect("cause" in error).toBe(false);
      expect(JSON.stringify(error)).not.toContain("raw-secret");
      expect(JSON.stringify(error)).not.toContain("absolute/path");
    }
    expect(contextAccessorReads).toBe(0);
  });

  it("[CASE-23] fixes the protocol 1.0 known map at 15 business commands plus bootstrap", () => {
    const capabilities: ManifestCapabilityFixture[] = [
      {
        id: "clock.monotonic@1",
        major: 1,
        minor: 0,
        commandIds: ["plugin:prologue-host|clock_sample_v1"],
      },
      {
        id: "secure-content@1",
        major: 1,
        minor: 0,
        commandIds: [
          "plugin:prologue-host|secure_authorize_use_v1",
          "plugin:prologue-host|secure_destroy_v1",
          "plugin:prologue-host|secure_provision_key_scope_v1",
          "plugin:prologue-host|secure_write_v1",
        ],
      },
      {
        id: "storage.atomic@1",
        major: 1,
        minor: 0,
        commandIds: [
          "plugin:prologue-host|atomic_commit_v1",
          "plugin:prologue-host|atomic_get_v1",
          "plugin:prologue-host|atomic_list_v1",
        ],
      },
      {
        id: "storage.journal@1",
        major: 1,
        minor: 0,
        commandIds: [
          "plugin:prologue-host|journal_append_v1",
          "plugin:prologue-host|journal_read_v1",
        ],
      },
      {
        id: "storage.lease@1",
        major: 1,
        minor: 0,
        commandIds: [
          "plugin:prologue-host|lease_acquire_v1",
          "plugin:prologue-host|lease_release_v1",
          "plugin:prologue-host|lease_renew_v1",
        ],
      },
      {
        id: "storage.schema-migration@1",
        major: 1,
        minor: 0,
        commandIds: [
          "plugin:prologue-host|schema_apply_v1",
          "plugin:prologue-host|schema_inspect_v1",
        ],
      },
    ];
    const preimage = {
      schemaVersion: 1,
      protocol: { major: 1, minor: 0 },
      hostInstanceId: "host-fixture-map",
      platform: "macos",
      capabilities,
      attestationRef: "attestation-fixture-map",
    } as const;
    const manifest: ReceiptFixture["manifest"] = {
      ...clone(preimage),
      manifestDigest: hashOracle(manifestPreimageOracle({
        ...clone(preimage),
        manifestDigest: `sha256:${"0".repeat(64)}`,
      })),
    };

    const output = validateHostManifest(manifest);
    expect(output.protocol).toEqual({ major: 1, minor: 0 });
    const secureContent = output.capabilities.find(({ id }) => id === "secure-content@1");
    expect(secureContent?.commandIds).toEqual([
      "plugin:prologue-host|secure_authorize_use_v1",
      "plugin:prologue-host|secure_destroy_v1",
      "plugin:prologue-host|secure_provision_key_scope_v1",
      "plugin:prologue-host|secure_write_v1",
    ]);
    const businessCommands = output.capabilities.flatMap(({ commandIds }) => commandIds);
    expect(new Set(businessCommands).size).toBe(15);
    expect(businessCommands).toHaveLength(15);
    expect(businessCommands.length + 1).toBe(16);

    const missing = clone(manifest);
    missing.capabilities.find(({ id }) => id === "secure-content@1")!.commandIds.splice(2, 1);
    expectStableError(() => validateHostManifest(missing), "HOST_COMMAND_MISSING");
  });
});
