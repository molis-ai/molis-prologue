import {
  validateAppIdentity,
} from "../kernel/identity.js";
import type {
  AppIdentity,
  VerifiedHostIdentity,
} from "../kernel/identity.js";
import { validateClockReading } from "../kernel/clock.js";
import { sha256Digest } from "../kernel/sha256.js";
import type {
  ClockReading,
  HostCapabilityManifest,
  HostCapabilityRequest,
  HostHandshakeRequest,
} from "./contract.js";
import { createRuntimeHostError } from "./errors.js";
import type { RuntimeHostErrorCode } from "./errors.js";

const KNOWN_CAPABILITY_COMMANDS = Object.freeze({
  "authorization-grant@1": Object.freeze([
    "plugin:prologue-host|authorization_grant_inspect_v1",
    "plugin:prologue-host|authorization_grant_issue_v1",
    "plugin:prologue-host|authorization_grant_revoke_v1",
  ]),
  "authorized-root@1": Object.freeze([
    "plugin:prologue-host|root_inspect_v1",
    "plugin:prologue-host|root_reauthorize_v1",
    "plugin:prologue-host|root_request_v1",
    "plugin:prologue-host|root_revoke_v1",
  ]),
  "clock.monotonic@1": Object.freeze([
    "plugin:prologue-host|clock_sample_v1",
  ]),
  "dispatch-fence@1": Object.freeze([
    "plugin:prologue-host|dispatch_fence_inspect_v1",
    "plugin:prologue-host|dispatch_fence_issue_v1",
    "plugin:prologue-host|dispatch_fence_revoke_v1",
  ]),
  "execute-program@1": Object.freeze([
    "plugin:prologue-host|cancel_program_v1",
    "plugin:prologue-host|execute_program_v1",
  ]),
  "file-read@1": Object.freeze([
    "plugin:prologue-host|file_find_v1",
    "plugin:prologue-host|file_grep_v1",
    "plugin:prologue-host|file_list_v1",
    "plugin:prologue-host|file_read_text_v1",
  ]),
  "file-write@1": Object.freeze([
    "plugin:prologue-host|file_commit_patch_v1",
    "plugin:prologue-host|file_prepare_patch_v1",
  ]),
  "host-sandbox@1": Object.freeze([
    "plugin:prologue-host|host_sandbox_apply_v1",
    "plugin:prologue-host|host_sandbox_assert_v1",
    "plugin:prologue-host|host_sandbox_capabilities_v1",
    "plugin:prologue-host|host_sandbox_revoke_v1",
  ]),
  "item04-result-resource@1": Object.freeze([
    "plugin:prologue-host|item04_result_resource_append_chunk_v1",
    "plugin:prologue-host|item04_result_resource_begin_stage_v1",
    "plugin:prologue-host|item04_result_resource_capabilities_v1",
    "plugin:prologue-host|item04_result_resource_finalize_index_v1",
    "plugin:prologue-host|item04_result_resource_get_control_v1",
    "plugin:prologue-host|item04_result_resource_get_published_v1",
    "plugin:prologue-host|item04_result_resource_inspect_write_v1",
    "plugin:prologue-host|item04_result_resource_list_published_v1",
    "plugin:prologue-host|item04_result_resource_publish_v1",
    "plugin:prologue-host|item04_result_resource_read_chunk_v1",
  ]),
  "item04-session@1": Object.freeze([
    "plugin:prologue-host|item04_session_commit_v1",
    "plugin:prologue-host|item04_session_get_v1",
  ]),
  "model.network@1": Object.freeze([
    "plugin:prologue-host|model_network_cancel_v1",
    "plugin:prologue-host|model_network_execute_v1",
    "plugin:prologue-host|model_network_inspect_v1",
    "plugin:prologue-host|model_network_prepare_v1",
  ]),
  "permission-snapshot-relation@1": Object.freeze([
    "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
    "plugin:prologue-host|permission_rule_set_tombstone_v1",
    "plugin:prologue-host|permission_snapshot_get_v1",
    "plugin:prologue-host|permission_snapshot_publish_v1",
  ]),
  "policy-receipt@1": Object.freeze([
    "plugin:prologue-host|policy_receipt_inspect_v1",
    "plugin:prologue-host|policy_receipt_issue_v1",
    "plugin:prologue-host|policy_receipt_revoke_v1",
  ]),
  "secure-content@1": Object.freeze([
    "plugin:prologue-host|secure_authorize_use_v1",
    "plugin:prologue-host|secure_destroy_v1",
    "plugin:prologue-host|secure_provision_key_scope_v1",
    "plugin:prologue-host|secure_write_v1",
  ]),
  "secure-content-stage@1": Object.freeze([
    "plugin:prologue-host|secure_begin_stage_v1",
    "plugin:prologue-host|secure_inspect_stage_v1",
    "plugin:prologue-host|secure_list_unpublished_v1",
    "plugin:prologue-host|secure_publish_v1",
  ]),
  "storage.atomic-batch@1": Object.freeze([
    "plugin:prologue-host|atomic_batch_v1",
  ]),
  "storage.atomic@1": Object.freeze([
    "plugin:prologue-host|atomic_commit_v1",
    "plugin:prologue-host|atomic_get_v1",
    "plugin:prologue-host|atomic_list_v1",
  ]),
  "storage.journal@1": Object.freeze([
    "plugin:prologue-host|journal_append_v1",
    "plugin:prologue-host|journal_read_v1",
  ]),
  "storage.lease@1": Object.freeze([
    "plugin:prologue-host|lease_acquire_v1",
    "plugin:prologue-host|lease_release_v1",
    "plugin:prologue-host|lease_renew_v1",
  ]),
  "storage.schema-migration@1": Object.freeze([
    "plugin:prologue-host|schema_apply_v1",
    "plugin:prologue-host|schema_inspect_v1",
  ]),
});

const BOOTSTRAP_COMMAND = "plugin:prologue-host|handshake_v1";
const SAFE_ASCII_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CAPABILITY_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const MANIFEST_PREIMAGE_KEYS = [
  "schemaVersion",
  "protocol",
  "hostInstanceId",
  "platform",
  "capabilities",
  "attestationRef",
] as const;
const MANIFEST_KEYS = [...MANIFEST_PREIMAGE_KEYS, "manifestDigest"] as const;
const MANIFEST_PROTOCOL_KEYS = ["major", "minor"] as const;
const MANIFEST_CAPABILITY_KEYS = ["id", "major", "minor", "commandIds"] as const;
const REQUEST_KEYS = ["clientProtocol", "app", "requiredCapabilities", "optionalCapabilities"] as const;
const RUNTIME_HANDSHAKE_REQUEST_INPUT_KEYS = ["app", "requiredCapabilities", "optionalCapabilities"] as const;
const CLIENT_PROTOCOL_KEYS = ["min", "max"] as const;
const PROTOCOL_VERSION_KEYS = ["major", "minor"] as const;
const CAPABILITY_REQUEST_KEYS = ["id", "minMajor", "minMinor", "required"] as const;
const RECEIPT_KEYS = ["identityProof", "manifest", "clockBaseline", "negotiatedDigest"] as const;
const IDENTITY_PROOF_KEYS = ["clientHandshakeNonce", "ownerSubjectId", "runtimeInstanceId", "proofRef"] as const;
const NEGOTIATION_KEYS = ["request", "identityProof", "hostInstanceId", "attestationRef", "manifestDigest"] as const;
const HANDSHAKE_INPUT_KEYS = ["request", "receipt"] as const;

type KnownCapabilityId = keyof typeof KNOWN_CAPABILITY_COMMANDS;

type NormalizedManifestCapability = Readonly<{
  id: KnownCapabilityId;
  major: 1;
  minor: number;
  commandIds: readonly string[];
}>;

type NormalizedManifestPreimage = Readonly<{
  schemaVersion: 1;
  protocol: Readonly<{ major: 1; minor: number }>;
  hostInstanceId: string;
  platform: "macos" | "windows" | "linux";
  capabilities: readonly NormalizedManifestCapability[];
  attestationRef: string;
}>;

type NormalizedCapabilityRequest = Readonly<HostCapabilityRequest>;

type NormalizedHandshakeRequest = Readonly<{
  clientProtocol: Readonly<{
    min: Readonly<{ major: 1; minor: 0 }>;
    max: Readonly<{ major: 1; minor: number }>;
  }>;
  app: Readonly<AppIdentity>;
  requiredCapabilities: readonly NormalizedCapabilityRequest[];
  optionalCapabilities: readonly NormalizedCapabilityRequest[];
}>;

type NormalizedIdentityProof = Readonly<{
  clientHandshakeNonce: string;
  ownerSubjectId: string;
  runtimeInstanceId: string;
  proofRef: string;
}>;

function reject(code: RuntimeHostErrorCode): never {
  throw createRuntimeHostError(code);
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

function readExactDataValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }

    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readArrayDataValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input)) {
      return undefined;
    }
    if (Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }

    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }

    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") {
        return undefined;
      }
      if (ownKey === "length") {
        continue;
      }
      const index = Number(ownKey);
      if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== ownKey) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function hasUtf8ByteLength(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function matchesExactly(pattern: RegExp, value: string): boolean {
  const match = pattern.exec(value);
  return match !== null && match[0] === value;
}

function isSafeAscii(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 256) &&
    matchesExactly(SAFE_ASCII_PATTERN, value);
}

function isCapabilityId(value: unknown): value is string {
  return typeof value === "string" &&
    hasUtf8ByteLength(value, 1, 128) &&
    matchesExactly(CAPABILITY_ID_PATTERN, value);
}

function isVersionNumber(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 65_535;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && matchesExactly(DIGEST_PATTERN, value);
}

export function getKnownCommands(id: string): readonly string[] | undefined {
  if (!Object.prototype.hasOwnProperty.call(KNOWN_CAPABILITY_COMMANDS, id)) {
    return undefined;
  }
  return KNOWN_CAPABILITY_COMMANDS[id as KnownCapabilityId];
}

function decodeBase64Url(value: string): Uint8Array | undefined {
  if (!matchesExactly(BASE64URL_PATTERN, value)) {
    return undefined;
  }

  const output: number[] = [];
  let accumulator = 0;
  let availableBits = 0;
  for (const character of value) {
    const encoded = BASE64URL_ALPHABET.indexOf(character);
    if (encoded < 0) {
      return undefined;
    }
    accumulator = ((accumulator << 6) | encoded) >>> 0;
    availableBits += 6;
    while (availableBits >= 8) {
      availableBits -= 8;
      output.push((accumulator >>> availableBits) & 0xff);
    }
  }

  if (availableBits !== 2 || (accumulator & ((1 << availableBits) - 1)) !== 0) {
    return undefined;
  }
  return Uint8Array.from(output);
}

function encodeBase64Url(value: Uint8Array): string {
  let output = "";
  for (let index = 0; index < value.byteLength; index += 3) {
    const first = value[index] ?? 0;
    const second = value[index + 1];
    const third = value[index + 2];
    output += BASE64URL_ALPHABET[first >>> 2] ?? "";
    output += BASE64URL_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >>> 4)] ?? "";
    if (second !== undefined) {
      output += BASE64URL_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)] ?? "";
    }
    if (third !== undefined) {
      output += BASE64URL_ALPHABET[third & 0x3f] ?? "";
    }
  }
  return output;
}

function isClientHandshakeNonce(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 43 || !matchesExactly(BASE64URL_PATTERN, value)) {
    return false;
  }
  const decoded = decodeBase64Url(value);
  return decoded !== undefined && decoded.byteLength === 32 && encodeBase64Url(decoded) === value;
}

function parseHostProtocol(input: unknown): Readonly<{ major: 1; minor: number }> {
  const values = readExactDataValues(input, MANIFEST_PROTOCOL_KEYS);
  if (!values) {
    return reject("HOST_MANIFEST_INVALID");
  }
  const major = values[0];
  const minor = values[1];
  if (major !== 1) {
    return reject("HOST_PROTOCOL_INCOMPATIBLE");
  }
  if (!isVersionNumber(minor)) {
    return reject("HOST_MANIFEST_INVALID");
  }
  return Object.freeze({ major: 1 as const, minor });
}

function parseManifestCapabilities(input: unknown): readonly NormalizedManifestCapability[] {
  const rows = readArrayDataValues(input);
  if (!rows) {
    return reject("HOST_MANIFEST_INVALID");
  }

  const seenCapabilityIds = new Set<string>();
  const seenCommands = new Set<string>();
  const parsed: NormalizedManifestCapability[] = [];
  for (const row of rows) {
    const values = readExactDataValues(row, MANIFEST_CAPABILITY_KEYS);
    if (!values) {
      return reject("HOST_MANIFEST_INVALID");
    }
    const id = values[0];
    const major = values[1];
    const minor = values[2];
    const commandValues = readArrayDataValues(values[3]);
    if (!isCapabilityId(id) || !getKnownCommands(id) || major !== 1 || !isVersionNumber(minor) || !commandValues) {
      return reject("HOST_MANIFEST_INVALID");
    }
    if (seenCapabilityIds.has(id)) {
      return reject("HOST_MANIFEST_INVALID");
    }
    seenCapabilityIds.add(id);

    const expectedCommands = getKnownCommands(id);
    if (!expectedCommands) {
      return reject("HOST_MANIFEST_INVALID");
    }
    const commandIds: string[] = [];
    const rowCommands = new Set<string>();
    for (const command of commandValues) {
      if (typeof command !== "string" || rowCommands.has(command) || seenCommands.has(command)) {
        return reject("HOST_MANIFEST_INVALID");
      }
      rowCommands.add(command);
      seenCommands.add(command);
      if (command === BOOTSTRAP_COMMAND || !expectedCommands.includes(command)) {
        return reject("HOST_MANIFEST_INVALID");
      }
      commandIds.push(command);
    }
    if (expectedCommands.some((command) => !rowCommands.has(command))) {
      return reject("HOST_COMMAND_MISSING");
    }

    commandIds.sort(compareCodeUnits);
    parsed.push(Object.freeze({
      id: id as KnownCapabilityId,
      major: 1 as const,
      minor,
      commandIds: Object.freeze(commandIds),
    }));
  }

  parsed.sort((left, right) => compareCodeUnits(left.id, right.id));
  return Object.freeze(parsed);
}

function parseManifestFields(values: readonly unknown[]): NormalizedManifestPreimage {
  const schemaVersion = values[0];
  const protocol = parseHostProtocol(values[1]);
  const hostInstanceId = values[2];
  const platform = values[3];
  const capabilities = parseManifestCapabilities(values[4]);
  const attestationRef = values[5];
  if (
    schemaVersion !== 1 ||
    !isSafeAscii(hostInstanceId) ||
    (platform !== "macos" && platform !== "windows" && platform !== "linux") ||
    !isSafeAscii(attestationRef)
  ) {
    return reject("HOST_MANIFEST_INVALID");
  }

  return Object.freeze({
    schemaVersion: 1 as const,
    protocol,
    hostInstanceId,
    platform,
    capabilities,
    attestationRef,
  });
}

function parseManifestPreimage(input: unknown): NormalizedManifestPreimage {
  const values = readExactDataValues(input, MANIFEST_PREIMAGE_KEYS);
  if (!values) {
    return reject("HOST_MANIFEST_INVALID");
  }
  return parseManifestFields(values);
}

function canonicalManifestPreimage(input: NormalizedManifestPreimage): string {
  const capabilityRows = input.capabilities.map((capability) => (
    `{"id":${JSON.stringify(capability.id)},"major":1,"minor":${capability.minor},"commandIds":[${capability.commandIds.map((command) => JSON.stringify(command)).join(",")}]}`
  )).join(",");
  return "prologue-host-manifest-v1\0" +
    `{"schemaVersion":1,"protocol":{"major":1,"minor":${input.protocol.minor}},` +
    `"hostInstanceId":${JSON.stringify(input.hostInstanceId)},` +
    `"platform":${JSON.stringify(input.platform)},` +
    `"capabilities":[${capabilityRows}],` +
    `"attestationRef":${JSON.stringify(input.attestationRef)}}`;
}

function deriveManifestDigest(input: NormalizedManifestPreimage): `sha256:${string}` {
  return sha256Digest(new TextEncoder().encode(canonicalManifestPreimage(input)));
}

function freezeManifest(
  input: NormalizedManifestPreimage,
  manifestDigest: `sha256:${string}`,
): Readonly<HostCapabilityManifest> {
  const capabilities = input.capabilities.map((capability) => Object.freeze({
    id: capability.id,
    major: 1 as const,
    minor: capability.minor,
    commandIds: Object.freeze([...capability.commandIds]),
  }));
  return Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: input.protocol.minor }),
    hostInstanceId: input.hostInstanceId,
    platform: input.platform,
    capabilities: Object.freeze(capabilities),
    attestationRef: input.attestationRef,
    manifestDigest,
  });
}

function parseCapabilityRequest(input: unknown, required: boolean): NormalizedCapabilityRequest {
  const values = readExactDataValues(input, CAPABILITY_REQUEST_KEYS);
  if (!values) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  const id = values[0];
  const minMajor = values[1];
  const minMinor = values[2];
  const requestedRequired = values[3];
  if (
    !isCapabilityId(id) ||
    !isVersionNumber(minMajor) ||
    !isVersionNumber(minMinor) ||
    typeof requestedRequired !== "boolean" ||
    requestedRequired !== required
  ) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  return Object.freeze({ id, minMajor, minMinor, required });
}

function parseCapabilityRequestList(input: unknown, required: boolean): readonly NormalizedCapabilityRequest[] {
  const values = readArrayDataValues(input);
  if (!values) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  const seenIds = new Set<string>();
  const requests: NormalizedCapabilityRequest[] = [];
  for (const value of values) {
    const request = parseCapabilityRequest(value, required);
    if (seenIds.has(request.id)) {
      return reject("RUNTIME_OPTIONS_INVALID");
    }
    seenIds.add(request.id);
    requests.push(request);
  }
  requests.sort((left, right) => compareCodeUnits(left.id, right.id));
  return Object.freeze(requests);
}

export function createRuntimeHostHandshakeRequest(input: Readonly<{
  app: AppIdentity;
  requiredCapabilities: readonly HostCapabilityRequest[];
  optionalCapabilities: readonly HostCapabilityRequest[];
}>): Readonly<HostHandshakeRequest> {
  const values = readExactDataValues(input, RUNTIME_HANDSHAKE_REQUEST_INPUT_KEYS);
  if (!values) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  let validatedApp: Readonly<AppIdentity>;
  try {
    validatedApp = validateAppIdentity(values[0]);
  } catch {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  const requiredCapabilities = parseCapabilityRequestList(values[1], true);
  const optionalCapabilities = parseCapabilityRequestList(values[2], false);
  const requiredIds = new Set(requiredCapabilities.map((request) => request.id));
  if (optionalCapabilities.some((request) => requiredIds.has(request.id))) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 as const }),
    }),
    app: Object.freeze({
      appId: validatedApp.appId,
      appVersion: validatedApp.appVersion,
      dataCompatibilityVersion: validatedApp.dataCompatibilityVersion,
    }),
    requiredCapabilities,
    optionalCapabilities,
  });
}

function parseHandshakeRequest(input: unknown): NormalizedHandshakeRequest {
  const values = readExactDataValues(input, REQUEST_KEYS);
  if (!values) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  const protocolValues = readExactDataValues(values[0], CLIENT_PROTOCOL_KEYS);
  if (!protocolValues) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  const minValues = readExactDataValues(protocolValues[0], PROTOCOL_VERSION_KEYS);
  const maxValues = readExactDataValues(protocolValues[1], PROTOCOL_VERSION_KEYS);
  if (!minValues || !maxValues || minValues[0] !== 1 || minValues[1] !== 0 || maxValues[0] !== 1 || !isVersionNumber(maxValues[1])) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  let app: Readonly<AppIdentity>;
  try {
    app = validateAppIdentity(values[1]);
  } catch {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  const requiredCapabilities = parseCapabilityRequestList(values[2], true);
  const optionalCapabilities = parseCapabilityRequestList(values[3], false);
  const requiredIds = new Set(requiredCapabilities.map((request) => request.id));
  if (optionalCapabilities.some((request) => requiredIds.has(request.id))) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }

  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: maxValues[1] }),
    }),
    app: Object.freeze({
      appId: app.appId,
      appVersion: app.appVersion,
      dataCompatibilityVersion: app.dataCompatibilityVersion,
    }),
    requiredCapabilities,
    optionalCapabilities,
  });
}

function parseIdentityProof(input: unknown): NormalizedIdentityProof {
  const values = readExactDataValues(input, IDENTITY_PROOF_KEYS);
  if (!values) {
    return reject("RUNTIME_IDENTITY_REJECTED");
  }
  const clientHandshakeNonce = values[0];
  const ownerSubjectId = values[1];
  const runtimeInstanceId = values[2];
  const proofRef = values[3];
  if (!isClientHandshakeNonce(clientHandshakeNonce)) {
    return reject("HOST_RESPONSE_INVALID");
  }
  if (!isSafeAscii(ownerSubjectId) || !isSafeAscii(runtimeInstanceId) || !isSafeAscii(proofRef)) {
    return reject("RUNTIME_IDENTITY_REJECTED");
  }
  return Object.freeze({ clientHandshakeNonce, ownerSubjectId, runtimeInstanceId, proofRef });
}

function validateCapabilityRequirements(
  request: NormalizedHandshakeRequest,
  manifest: Readonly<HostCapabilityManifest>,
): void {
  const manifestById = new Map(manifest.capabilities.map((capability) => [capability.id, capability]));
  for (const required of request.requiredCapabilities) {
    const knownCommands = getKnownCommands(required.id);
    const manifestCapability = manifestById.get(required.id);
    if (
      !knownCommands ||
      required.minMajor !== 1 ||
      !manifestCapability ||
      manifestCapability.major !== 1 ||
      manifestCapability.minor < required.minMinor
    ) {
      return reject("HOST_CAPABILITY_MISSING");
    }
  }
}

function canonicalCapabilityRequest(input: NormalizedCapabilityRequest): string {
  return `{"id":${JSON.stringify(input.id)},"minMajor":${input.minMajor},"minMinor":${input.minMinor},"required":${input.required ? "true" : "false"}}`;
}

function canonicalNegotiatedPreimage(
  request: NormalizedHandshakeRequest,
  identityProof: NormalizedIdentityProof,
  hostInstanceId: string,
  attestationRef: string,
  manifestDigest: `sha256:${string}`,
): string {
  const requiredCapabilities = request.requiredCapabilities.map(canonicalCapabilityRequest).join(",");
  const optionalCapabilities = request.optionalCapabilities.map(canonicalCapabilityRequest).join(",");
  return "prologue-host-negotiation-v1\0" +
    `{"clientProtocol":{"min":{"major":1,"minor":0},"max":{"major":1,"minor":${request.clientProtocol.max.minor}}},` +
    `"app":{"appId":${JSON.stringify(request.app.appId)},"appVersion":${JSON.stringify(request.app.appVersion)},"dataCompatibilityVersion":${request.app.dataCompatibilityVersion}},` +
    `"requiredCapabilities":[${requiredCapabilities}],` +
    `"optionalCapabilities":[${optionalCapabilities}],` +
    `"identityProof":{"clientHandshakeNonce":${JSON.stringify(identityProof.clientHandshakeNonce)},"ownerSubjectId":${JSON.stringify(identityProof.ownerSubjectId)},"runtimeInstanceId":${JSON.stringify(identityProof.runtimeInstanceId)},"proofRef":${JSON.stringify(identityProof.proofRef)}},` +
    `"hostInstanceId":${JSON.stringify(hostInstanceId)},` +
    `"attestationRef":${JSON.stringify(attestationRef)},` +
    `"manifestDigest":${JSON.stringify(manifestDigest)}}`;
}

function deriveNegotiatedDigest(
  request: NormalizedHandshakeRequest,
  identityProof: NormalizedIdentityProof,
  hostInstanceId: string,
  attestationRef: string,
  manifestDigest: `sha256:${string}`,
): `sha256:${string}` {
  return sha256Digest(new TextEncoder().encode(canonicalNegotiatedPreimage(
    request,
    identityProof,
    hostInstanceId,
    attestationRef,
    manifestDigest,
  )));
}

export function deriveHostManifestDigest(input: unknown): `sha256:${string}` {
  return deriveManifestDigest(parseManifestPreimage(input));
}

export function deriveHostNegotiatedDigest(input: unknown): `sha256:${string}` {
  const values = readExactDataValues(input, NEGOTIATION_KEYS);
  if (!values) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  const request = parseHandshakeRequest(values[0]);
  const identityProof = parseIdentityProof(values[1]);
  const hostInstanceId = values[2];
  const attestationRef = values[3];
  const manifestDigest = values[4];
  if (!isSafeAscii(hostInstanceId) || !isSafeAscii(attestationRef) || !isDigest(manifestDigest)) {
    return reject("RUNTIME_IDENTITY_REJECTED");
  }
  return deriveNegotiatedDigest(request, identityProof, hostInstanceId, attestationRef, manifestDigest);
}

export function validateHostManifest(input: unknown): Readonly<HostCapabilityManifest> {
  const values = readExactDataValues(input, MANIFEST_KEYS);
  if (!values) {
    return reject("HOST_MANIFEST_INVALID");
  }
  const preimage = parseManifestFields(values);
  const manifestDigest = values[6];
  if (!isDigest(manifestDigest) || deriveManifestDigest(preimage) !== manifestDigest) {
    return reject("HOST_MANIFEST_INVALID");
  }
  return freezeManifest(preimage, manifestDigest);
}

export function validateHostHandshakeReceipt(input: unknown): Readonly<{
  verifiedHostIdentity: VerifiedHostIdentity;
  manifest: HostCapabilityManifest;
  clockBaseline: ClockReading;
  negotiatedDigest: `sha256:${string}`;
}> {
  const outerValues = readExactDataValues(input, HANDSHAKE_INPUT_KEYS);
  if (!outerValues) {
    return reject("RUNTIME_OPTIONS_INVALID");
  }
  const request = parseHandshakeRequest(outerValues[0]);
  const receiptValues = readExactDataValues(outerValues[1], RECEIPT_KEYS);
  if (!receiptValues) {
    return reject("HOST_RESPONSE_INVALID");
  }
  const manifest = validateHostManifest(receiptValues[1]);
  if (manifest.protocol.minor > request.clientProtocol.max.minor) {
    return reject("HOST_PROTOCOL_INCOMPATIBLE");
  }
  validateCapabilityRequirements(request, manifest);

  const identityProof = parseIdentityProof(receiptValues[0]);
  const clockBaseline = validateClockReading(receiptValues[2]);
  const negotiatedDigest = receiptValues[3];
  if (!isDigest(negotiatedDigest)) {
    return reject("RUNTIME_IDENTITY_REJECTED");
  }
  const expectedNegotiatedDigest = deriveNegotiatedDigest(
    request,
    identityProof,
    manifest.hostInstanceId,
    manifest.attestationRef,
    manifest.manifestDigest as `sha256:${string}`,
  );
  if (expectedNegotiatedDigest !== negotiatedDigest) {
    return reject("RUNTIME_IDENTITY_REJECTED");
  }

  const verifiedHostIdentity: VerifiedHostIdentity = Object.freeze({
    ownerSubjectId: identityProof.ownerSubjectId,
    runtimeInstanceId: identityProof.runtimeInstanceId,
    hostInstanceId: manifest.hostInstanceId,
    proofRef: identityProof.proofRef,
  });
  return Object.freeze({
    verifiedHostIdentity,
    manifest,
    clockBaseline,
    negotiatedDigest: expectedNegotiatedDigest,
  });
}
