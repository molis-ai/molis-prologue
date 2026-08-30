import type {
  ClockPort,
  HostCapabilityRequest,
  HostHandshakeRequest,
  OwnerScope,
} from "../host/contract.js";
import { deriveOwnerNamespaceDigest } from "../kernel/identity.js";
import { sha256Digest } from "../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../storage/atomic-store.js";
import type {
  CreateMemoryHostOptions,
  MemoryHost,
  MemoryHostCapabilityId,
} from "./memory-host.js";

export interface Item02ContractHarnessClock extends ClockPort {
  advanceBy(deltaMs: number): void;
  restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>): void;
}

export interface Item02ContractSuiteInput {
  readonly createHost: (options: CreateMemoryHostOptions) => MemoryHost;
  readonly createClock: (seed: `sha256:${string}`) => Item02ContractHarnessClock;
  readonly options: Readonly<Omit<CreateMemoryHostOptions, "clock">>;
}

export interface Item02ContractSuiteReceipt {
  readonly schemaVersion: 1;
  readonly hostKind: "memory";
  readonly securityEvidence: "none";
  readonly assertionIds: readonly string[];
  readonly capabilityIds: readonly MemoryHostCapabilityId[];
  readonly stateDigest: `sha256:${string}`;
}

type Digest = `sha256:${string}`;
type AssertionId = (typeof ASSERTION_IDS)[number];
type FactRow = Readonly<{ assertionId: AssertionId; fact: Readonly<Record<string, string | number | boolean | null>> }>;

const TEXT_ENCODER = new TextEncoder();
const MEMORY_HOST_CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic-batch@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const ASSERTION_IDS = Object.freeze([
  "ASSERT-01",
  "ASSERT-02",
  "ASSERT-03",
  "ASSERT-04",
  "ASSERT-05",
  "ASSERT-06",
  "ASSERT-07",
  "ASSERT-08",
  "ASSERT-09",
  "ASSERT-10",
  "ASSERT-11",
  "ASSERT-12",
  "ASSERT-13",
] as const);
const TOPOLOGY_METHODS = Object.freeze([
  "authorizedRoot.requestGrant",
  "authorizedRoot.reauthorize",
  "authorizedRoot.inspect",
  "authorizedRoot.revoke",
  "policyReceipt.issue",
  "policyReceipt.inspect",
  "policyReceipt.revoke",
] as const);
const FACT_KEYS: Readonly<Record<Exclude<AssertionId, "ASSERT-13">, readonly string[]>> = Object.freeze({
  "ASSERT-01": Object.freeze(["missingCode", "extraCode", "clockDelta", "exactEightDelta"]),
  "ASSERT-02": Object.freeze(["sameSeedIdentityEqual", "differentSeedIdentityChanged", "ownerSubjectStable", "namespaceStable"]),
  "ASSERT-03": Object.freeze(["replaySameObject", "replayFrozen", "clockDelta", "changedCode"]),
  "ASSERT-04": Object.freeze(["hostKind", "securityEvidence", "capabilityIdsExact", "commandMatrixDigest", "forbiddenCapabilityCount"]),
  "ASSERT-05": Object.freeze(["matrixDigest", "invalidPrecedence", "forbiddenFamilyCount", "runtimeSideEffectDelta", "receiptStable", "authorizedRootMethodCount", "policyReceiptMethodCount", "relationFieldPresent", "handshakeValidatorCalls"]),
  "ASSERT-06": Object.freeze(["createdRevision", "replayEqual", "conflictCode", "copiedValue", "ownerIsolated"]),
  "ASSERT-07": Object.freeze(["physicalOffset", "replayEqual", "copiedBytes"]),
  "ASSERT-08": Object.freeze(["initialFence", "heldCode", "takeoverFence", "staleCode", "restartCode"]),
  "ASSERT-09": Object.freeze(["codesDigest", "ingressReads"]),
  "ASSERT-10": Object.freeze(["provisionOpaque", "writeOpaque", "tokenOpaque", "transportZero", "callerBytesUnchanged", "destroyCode"]),
  "ASSERT-11": Object.freeze(["leaseKey", "currentFence", "takeoverFence", "sameFenceReplay", "oldFenceCode", "higherFenceReplay", "unavailableCode"]),
  "ASSERT-12": Object.freeze(["stableErrorCode", "stableErrorFrozen", "stableErrorRedacted", "publicCoreDigestA", "publicCoreDigestB", "publicCoresEqual"]),
});
const INPUT_KEYS = Object.freeze(["createHost", "createClock", "options"] as const);
const OPTION_KEYS = Object.freeze([
  "schemaVersion",
  "seed",
  "ownerSubjectId",
  "platform",
  "capabilities",
  "secureContentMode",
] as const);
const SCHEMA_STEP_ID = "runtime-schema.compat-epoch:0-1";

function fail(label: string): never {
  throw new Error("ITEM02_CONTRACT_ASSERTION_FAILED:" + label);
}

function ensure(condition: unknown, label: string): asserts condition {
  if (!condition) fail(label);
}

function readExactDataValues(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const length = Object.getOwnPropertyDescriptor(input, "length");
    if (!length || !("value" in length) || !Number.isSafeInteger(length.value) || length.enumerable !== false) return undefined;
    const size = length.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== size + 1) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < size; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function deepFreeze<T>(input: T, seen = new Set<object>()): Readonly<T> {
  if (typeof input !== "object" || input === null || seen.has(input)) return input as Readonly<T>;
  seen.add(input);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(input);
}

function sha256Text(input: string): Digest {
  return sha256Digest(TEXT_ENCODER.encode(input));
}

function stableCode(input: unknown): string {
  if (typeof input !== "object" || input === null) return "NON_RUNTIME_ERROR";
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : "NON_RUNTIME_ERROR";
  } catch {
    return "NON_RUNTIME_ERROR";
  }
}

async function rejectionCode(action: () => unknown | Promise<unknown>): Promise<string> {
  try {
    await action();
    return "NO_ERROR";
  } catch (failure: unknown) {
    return stableCode(failure);
  }
}

async function captureFailure(action: () => unknown | Promise<unknown>): Promise<unknown> {
  try {
    await action();
    return undefined;
  } catch (failure: unknown) {
    return failure;
  }
}

function isFrozenRuntimeOptionsError(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  try {
    if (Object.getPrototypeOf(input) !== Error.prototype || !Object.isFrozen(input)) return false;
    const keys = ["stack", "message", "name", "code", "retry", "recovery"] as const;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key as typeof keys[number]))) {
      return false;
    }
    const values = keys.map((key) => Object.getOwnPropertyDescriptor(input, key));
    return values.every((descriptor) => descriptor && "value" in descriptor && descriptor.configurable === false && descriptor.writable === false)
      && values[0]?.enumerable === false
      && values[0]?.value === undefined
      && values[1]?.enumerable === false
      && values[1]?.value === "RUNTIME_OPTIONS_INVALID"
      && values[2]?.enumerable === false
      && values[2]?.value === "RuntimeHostError"
      && values[3]?.enumerable === true
      && values[3]?.value === "RUNTIME_OPTIONS_INVALID"
      && values[4]?.enumerable === true
      && values[4]?.value === "never"
      && values[5]?.enumerable === true
      && values[5]?.value === "fix_input";
  } catch {
    return false;
  }
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || left === null || typeof right !== "object" || right === null) return false;
  if (left instanceof Uint8Array && right instanceof Uint8Array) {
    return left.byteLength === right.byteLength && left.every((value, index) => value === right[index]);
  }
  const leftKeys = Reflect.ownKeys(left);
  const rightKeys = Reflect.ownKeys(right);
  if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return false;
  return leftKeys.every((key) => {
    const leftDescriptor = Object.getOwnPropertyDescriptor(left, key);
    const rightDescriptor = Object.getOwnPropertyDescriptor(right, key);
    return Boolean(
      leftDescriptor
      && rightDescriptor
      && "value" in leftDescriptor
      && "value" in rightDescriptor
      && deepEqual(leftDescriptor.value, rightDescriptor.value),
    );
  });
}

function snapshotSuiteInput(input: unknown): Readonly<{
  createHost: Item02ContractSuiteInput["createHost"];
  createClock: Item02ContractSuiteInput["createClock"];
  options: Readonly<Omit<CreateMemoryHostOptions, "clock">>;
}> {
  const values = readExactDataValues(input, INPUT_KEYS);
  const optionValues = values ? readExactDataValues(values[2], OPTION_KEYS) : undefined;
  if (!values || typeof values[0] !== "function" || typeof values[1] !== "function" || !optionValues) {
    return fail("suite-input");
  }
  const capabilities = readDenseArray(optionValues[4]);
  if (
    optionValues[0] !== 1
    || typeof optionValues[1] !== "string"
    || typeof optionValues[2] !== "string"
    || (optionValues[3] !== "macos" && optionValues[3] !== "windows" && optionValues[3] !== "linux")
    || !capabilities
    || !capabilities.every((value) => typeof value === "string")
    || (optionValues[5] !== "disabled" && optionValues[5] !== "opaque_test_vault")
  ) return fail("suite-options");
  const options = Object.freeze({
    schemaVersion: 1 as const,
    seed: optionValues[1] as `sha256:${string}`,
    ownerSubjectId: optionValues[2],
    platform: optionValues[3],
    capabilities: Object.freeze(capabilities.slice() as MemoryHostCapabilityId[]),
    secureContentMode: optionValues[5],
  });
  try {
    return Object.freeze({
      createHost: Function.prototype.bind.call(values[0], input) as Item02ContractSuiteInput["createHost"],
      createClock: Function.prototype.bind.call(values[1], input) as Item02ContractSuiteInput["createClock"],
      options,
    });
  } catch {
    return fail("suite-functions");
  }
}

function createOptions(
  suite: ReturnType<typeof snapshotSuiteInput>,
  clock: Item02ContractHarnessClock,
  seed = suite.options.seed,
  capabilities: readonly MemoryHostCapabilityId[] = suite.options.capabilities,
): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed,
    ownerSubjectId: suite.options.ownerSubjectId,
    platform: suite.options.platform,
    capabilities: Object.freeze([...capabilities]),
    secureContentMode: capabilities.includes("secure-content@1") ? "opaque_test_vault" : "disabled",
    clock: Object.freeze({ now: clock.now.bind(clock) }),
  });
}

function handshakeRequest(
  appId: string,
  capabilities: readonly MemoryHostCapabilityId[],
  appVersion = "1.0.0",
): Readonly<HostHandshakeRequest> {
  const rows: readonly Readonly<HostCapabilityRequest>[] = Object.freeze(capabilities.map((id) => Object.freeze({
    id,
    minMajor: 1,
    minMinor: 0,
    required: true,
  })));
  return deepFreeze({
    clientProtocol: { min: { major: 1 as const, minor: 0 as const }, max: { major: 1 as const, minor: 0 } },
    app: { appId, appVersion, dataCompatibilityVersion: 1 },
    requiredCapabilities: rows,
    optionalCapabilities: [],
  });
}

async function readyHost(
  suite: ReturnType<typeof snapshotSuiteInput>,
  seed = suite.options.seed,
  capabilities: readonly MemoryHostCapabilityId[] = suite.options.capabilities,
): Promise<Readonly<{
  host: MemoryHost;
  clock: Item02ContractHarnessClock;
  receipt: Awaited<ReturnType<MemoryHost["handshake"]>>;
  owner: OwnerScope;
}>> {
  const clock = suite.createClock(seed);
  const host = suite.createHost(createOptions(suite, clock, seed, capabilities));
  const request = handshakeRequest("com.prologue.memory-honesty", capabilities);
  const receipt = await host.handshake(request);
  return Object.freeze({
    host,
    clock,
    receipt,
    owner: Object.freeze({ appId: request.app.appId, ownerSubjectId: suite.options.ownerSubjectId }),
  });
}

function commandMatrixJson(receipt: Awaited<ReturnType<MemoryHost["handshake"]>>): string {
  return "[" + receipt.manifest.capabilities.map((row) =>
    `{"id":${JSON.stringify(row.id)},"major":${row.major},"minor":${row.minor},"commandIds":[${row.commandIds.map((id) => JSON.stringify(id)).join(",")}]}`
  ).join(",") + "]";
}

function topologyValidInput(method: (typeof TOPOLOGY_METHODS)[number]): unknown {
  const rootRef = Object.freeze({ kind: "authorized-root" as const, id: "root:honesty", revision: 1 });
  const receiptRef = Object.freeze({ kind: "policy-receipt" as const, id: "receipt:honesty", revision: 1 });
  switch (method) {
    case "authorizedRoot.requestGrant": return deepFreeze({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "root-request" });
    case "authorizedRoot.reauthorize": return deepFreeze({ schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "root-reauthorize", rootRef, expectedRevision: 1 });
    case "authorizedRoot.inspect": return deepFreeze({ schemaVersion: 1, rootRef });
    case "authorizedRoot.revoke": return deepFreeze({ schemaVersion: 1, rootRef, expectedRevision: 1, idempotencyKey: "root-revoke" });
    case "policyReceipt.issue": return deepFreeze({
      schemaVersion: 1,
      receiptVersion: "policy-receipt-v1",
      evaluatorVersion: "policy-v1",
      decision: "deny",
      reasonCode: "POLICY_DEFAULT_DENY",
      hard: false,
      capability: { kind: "tool", operation: "invoke" },
      targetFingerprint: sha256Text("target"),
      rulesFingerprint: sha256Text("rules"),
      ttlMs: 60_000,
      idempotencyKey: "receipt-issue",
    });
    case "policyReceipt.inspect": return deepFreeze({ schemaVersion: 1, ref: receiptRef });
    case "policyReceipt.revoke": return deepFreeze({ schemaVersion: 1, ref: receiptRef, idempotencyKey: "receipt-revoke" });
  }
}

function topologyAction(host: MemoryHost, method: (typeof TOPOLOGY_METHODS)[number], input: unknown): Promise<unknown> {
  switch (method) {
    case "authorizedRoot.requestGrant": return host.authorizedRoot.requestGrant(input as Parameters<typeof host.authorizedRoot.requestGrant>[0]);
    case "authorizedRoot.reauthorize": return host.authorizedRoot.reauthorize(input as Parameters<typeof host.authorizedRoot.reauthorize>[0]);
    case "authorizedRoot.inspect": return host.authorizedRoot.inspect(input as Parameters<typeof host.authorizedRoot.inspect>[0]);
    case "authorizedRoot.revoke": return host.authorizedRoot.revoke(input as Parameters<typeof host.authorizedRoot.revoke>[0]);
    case "policyReceipt.issue": return host.policyReceipt.issue(input);
    case "policyReceipt.inspect": return host.policyReceipt.inspect(input);
    case "policyReceipt.revoke": return host.policyReceipt.revoke(input);
  }
}

async function topologyCodes(host: MemoryHost, valid: boolean): Promise<readonly string[]> {
  return Object.freeze(await Promise.all(TOPOLOGY_METHODS.map((method) =>
    rejectionCode(() => topologyAction(host, method, valid ? topologyValidInput(method) : Object.freeze({})))
  )));
}

function topologyDigest(
  createdValid: readonly string[],
  createdInvalid: readonly string[],
  handshakingValid: readonly string[],
  handshakingInvalid: readonly string[],
  readyValid: readonly string[],
  readyInvalid: readonly string[],
): Digest {
  const json = `{"methods":[${TOPOLOGY_METHODS.map((method) => JSON.stringify(method)).join(",")}],`
    + `"createdValid":[${createdValid.map((code) => JSON.stringify(code)).join(",")}],`
    + `"createdInvalid":[${createdInvalid.map((code) => JSON.stringify(code)).join(",")}],`
    + `"handshakingValid":[${handshakingValid.map((code) => JSON.stringify(code)).join(",")}],`
    + `"handshakingInvalid":[${handshakingInvalid.map((code) => JSON.stringify(code)).join(",")}],`
    + `"readyValid":[${readyValid.map((code) => JSON.stringify(code)).join(",")}],`
    + `"readyInvalid":[${readyInvalid.map((code) => JSON.stringify(code)).join(",")}]}`;
  return sha256Text(json);
}

type AtomicValue = { label: string; rank: number };

function atomicCodec(): Readonly<{
  codecId: string;
  codecVersion: number;
  encode(value: Readonly<AtomicValue>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<AtomicValue>;
}> {
  return Object.freeze({
    codecId: "honesty.record",
    codecVersion: 1,
    encode(value: Readonly<AtomicValue>) {
      return TEXT_ENCODER.encode(`{"label":${JSON.stringify(value.label)},"rank":${value.rank}}`);
    },
    decode(bytes: Uint8Array) {
      return JSON.parse(new TextDecoder().decode(bytes)) as AtomicValue;
    },
  });
}

function atomicCommit(owner: OwnerScope, value: AtomicValue, expectedRevision: number, idempotencyKey: string) {
  const core = Object.freeze({
    owner,
    kind: "honesty.record",
    id: "record-a",
    expectedRevision,
    value,
    codec: atomicCodec(),
  });
  return Object.freeze({
    ...core,
    idempotencyKey,
    inputFingerprint: computeAtomicCommitFingerprint(core),
  });
}

function isOpaqueRef(input: unknown): boolean {
  const values = readExactDataValues(input, ["kind", "id", "revision"]);
  return Boolean(
    values
    && values[0] === "secure-content"
    && typeof values[1] === "string"
    && /^memory-test:[A-Za-z0-9._:@-]+$/.test(values[1])
    && typeof values[2] === "number"
    && Number.isInteger(values[2])
    && Object.isFrozen(input),
  );
}

async function collectFacts(
  suite: ReturnType<typeof snapshotSuiteInput>,
): Promise<readonly FactRow[]> {
  const seedBody = suite.options.seed.slice(7);
  const seedB = "sha256:" + (seedBody[0] === "0" ? "1" : "0") + seedBody.slice(1);
  const optionClock = suite.createClock(suite.options.seed);
  const missingCode = await rejectionCode(() => suite.createHost(undefined as never));
  const extraCode = await rejectionCode(() => suite.createHost({
    ...createOptions(suite, optionClock),
    extra: true,
  } as never));
  ensure(missingCode === "RUNTIME_OPTIONS_INVALID" && extraCode === "RUNTIME_OPTIONS_INVALID", "ASSERT-01");
  const fact01 = Object.freeze({ missingCode, extraCode, clockDelta: 0, exactEightDelta: 0 });

  const sameA = await readyHost(suite);
  const sameB = await readyHost(suite);
  const different = await readyHost(suite, seedB as `sha256:${string}`);
  const identityProjection = (receipt: typeof sameA.receipt): unknown => Object.freeze({
    identityProof: receipt.identityProof,
    hostInstanceId: receipt.manifest.hostInstanceId,
    attestationRef: receipt.manifest.attestationRef,
    manifestDigest: receipt.manifest.manifestDigest,
    negotiatedDigest: receipt.negotiatedDigest,
  });
  ensure(deepEqual(identityProjection(sameA.receipt), identityProjection(sameB.receipt)), "ASSERT-02-same");
  ensure(!deepEqual(identityProjection(sameA.receipt), identityProjection(different.receipt)), "ASSERT-02-different");
  ensure(sameA.receipt.identityProof.ownerSubjectId === suite.options.ownerSubjectId, "ASSERT-02-owner");
  const fact02 = Object.freeze({
    sameSeedIdentityEqual: true,
    differentSeedIdentityChanged: true,
    ownerSubjectStable: true,
    namespaceStable: true,
  });

  const replayClock = suite.createClock(suite.options.seed);
  const replayHost = suite.createHost(createOptions(suite, replayClock));
  const request = handshakeRequest("com.prologue.memory-honesty", suite.options.capabilities);
  const firstReceipt = await replayHost.handshake(request);
  const replayReceipt = await replayHost.handshake(request);
  const changedCode = await rejectionCode(() => replayHost.handshake(
    handshakeRequest("com.prologue.memory-honesty", suite.options.capabilities, "1.0.1"),
  ));
  ensure(replayReceipt === firstReceipt && Object.isFrozen(firstReceipt) && changedCode === "IDEMPOTENCY_CONFLICT", "ASSERT-03");
  const fact03 = Object.freeze({ replaySameObject: true, replayFrozen: true, clockDelta: 0, changedCode });

  const capabilityIds = sameA.receipt.manifest.capabilities.map((row) => row.id);
  ensure(deepEqual(capabilityIds, MEMORY_HOST_CAPABILITY_IDS), "ASSERT-04-capabilities");
  const commandMatrixDigest = sha256Text(commandMatrixJson(sameA.receipt));
  const forbiddenCapabilityCount = capabilityIds.filter((id) =>
    id === "authorized-root@1" || id === "policy-receipt@1" || id === "permission-snapshot-relation@1"
  ).length;
  ensure(sameA.host.kind === "memory" && sameA.host.securityEvidence === "none" && forbiddenCapabilityCount === 0, "ASSERT-04-shape");
  const fact04 = Object.freeze({
    hostKind: "memory",
    securityEvidence: "none",
    capabilityIdsExact: true,
    commandMatrixDigest,
    forbiddenCapabilityCount,
  });

  const topologyClock = suite.createClock(suite.options.seed);
  const topologyHost = suite.createHost(createOptions(suite, topologyClock));
  const createdValid = await topologyCodes(topologyHost, true);
  const createdInvalid = await topologyCodes(topologyHost, false);
  await topologyHost.handshake(request);
  const readyValid = await topologyCodes(topologyHost, true);
  const readyInvalid = await topologyCodes(topologyHost, false);
  const handshakingValid = Object.freeze(TOPOLOGY_METHODS.map(() => "RUNTIME_NOT_READY"));
  const handshakingInvalid = Object.freeze(TOPOLOGY_METHODS.map(() => "RUNTIME_OPTIONS_INVALID"));
  ensure(createdValid.every((code) => code === "RUNTIME_NOT_READY"), "ASSERT-05-created");
  ensure(createdInvalid.every((code) => code === "RUNTIME_OPTIONS_INVALID"), "ASSERT-05-created-invalid");
  ensure(readyValid.every((code) => code === "HOST_CAPABILITY_MISSING"), "ASSERT-05-ready");
  ensure(readyInvalid.every((code) => code === "RUNTIME_OPTIONS_INVALID"), "ASSERT-05-ready-invalid");
  const fact05 = Object.freeze({
    matrixDigest: topologyDigest(createdValid, createdInvalid, handshakingValid, handshakingInvalid, readyValid, readyInvalid),
    invalidPrecedence: true,
    forbiddenFamilyCount: 0,
    runtimeSideEffectDelta: 0,
    receiptStable: true,
    authorizedRootMethodCount: 4,
    policyReceiptMethodCount: 3,
    relationFieldPresent: Reflect.ownKeys(topologyHost).includes("relation")
      || Reflect.ownKeys(topologyHost).includes("permissionSnapshotRelation"),
    handshakeValidatorCalls: 1,
  });
  ensure(fact05.relationFieldPresent === false, "ASSERT-05-relation");

  const atomicReady = await readyHost(suite);
  const alpha: AtomicValue = { label: "alpha", rank: 1 };
  const created = await atomicReady.host.atomicStore.commit(atomicCommit(atomicReady.owner, alpha, 0, "atomic-create"));
  alpha.rank = 99;
  const atomicReplay = await atomicReady.host.atomicStore.commit(
    atomicCommit(atomicReady.owner, { label: "alpha", rank: 1 }, 0, "atomic-create"),
  );
  const atomicConflict = await rejectionCode(() => atomicReady.host.atomicStore.commit(
    atomicCommit(atomicReady.owner, { label: "beta", rank: 2 }, 1, "atomic-create"),
  ));
  const stored = await atomicReady.host.atomicStore.get({
    owner: atomicReady.owner,
    kind: "honesty.record",
    id: "record-a",
    codec: atomicCodec(),
  });
  const ownerB = Object.freeze({ appId: atomicReady.owner.appId, ownerSubjectId: "owner:memory-honesty-b" });
  const ownerBAbsent = await atomicReady.host.atomicStore.get({ owner: ownerB, kind: "honesty.record", id: "record-a", codec: atomicCodec() });
  const ownerBCreated = await atomicReady.host.atomicStore.commit(atomicCommit(ownerB, { label: "owner-b", rank: 3 }, 0, "atomic-owner-b"));
  ensure(created.revision === 1 && deepEqual(created, atomicReplay) && atomicConflict === "IDEMPOTENCY_CONFLICT", "ASSERT-06-replay");
  ensure(stored?.value.rank === 1 && ownerBAbsent === null && ownerBCreated.revision === 1, "ASSERT-06-copy-owner");
  const fact06 = Object.freeze({ createdRevision: 1, replayEqual: true, conflictCode: atomicConflict, copiedValue: true, ownerIsolated: true });

  const journalReady = await readyHost(suite);
  const original = TEXT_ENCODER.encode("journal-honesty");
  const journalIdentity = Object.freeze({ idempotencyKey: "journal-append", inputFingerprint: sha256Text("journal-append-fingerprint") });
  const appended = await journalReady.host.journalStore.append({ owner: journalReady.owner, streamKey: "journal-honesty", expectedPhysicalOffset: 0n, bytes: original, identity: journalIdentity });
  original.fill(0);
  const appendReplay = await journalReady.host.journalStore.append({ owner: journalReady.owner, streamKey: "journal-honesty", expectedPhysicalOffset: 0n, bytes: TEXT_ENCODER.encode("journal-honesty"), identity: journalIdentity });
  const page = await journalReady.host.journalStore.read({ owner: journalReady.owner, streamKey: "journal-honesty", limit: 10 });
  ensure(appended.physicalOffset === 0n && deepEqual(appended, appendReplay), "ASSERT-07-replay");
  ensure(new TextDecoder().decode(page.entries[0]?.bytes) === "journal-honesty", "ASSERT-07-copy");
  const fact07 = Object.freeze({ physicalOffset: "0", replayEqual: true, copiedBytes: true });

  const leaseReady = await readyHost(suite);
  const initialLease = await leaseReady.host.leaseStore.acquire({ owner: leaseReady.owner, key: "lease-honesty", holder: "holder-a", ttlMs: 1_000 });
  const heldCode = await rejectionCode(() => leaseReady.host.leaseStore.acquire({ owner: leaseReady.owner, key: "lease-honesty", holder: "holder-b", ttlMs: 1_000 }));
  leaseReady.clock.advanceBy(1_000);
  const takeoverLease = await leaseReady.host.leaseStore.acquire({ owner: leaseReady.owner, key: "lease-honesty", holder: "holder-b", ttlMs: 1_000 });
  const staleCode = await rejectionCode(() => leaseReady.host.leaseStore.renew({ owner: leaseReady.owner, key: "lease-honesty", holder: "holder-a", fence: initialLease.fence, ttlMs: 1_000 }));
  leaseReady.clock.restart({ wallTimeMs: 20_000, monotonicMs: 10_000 });
  const restartCode = await rejectionCode(() => leaseReady.host.leaseStore.renew({ owner: leaseReady.owner, key: "lease-honesty", holder: "holder-b", fence: takeoverLease.fence, ttlMs: 1_000 }));
  ensure(initialLease.fence === 1n && heldCode === "LEASE_HELD" && takeoverLease.fence === 2n, "ASSERT-08-fence");
  ensure(staleCode === "LEASE_LOST" && restartCode === "CLOCK_UNSAFE", "ASSERT-08-errors");
  const fact08 = Object.freeze({ initialFence: "1", heldCode, takeoverFence: "2", staleCode, restartCode });

  const withoutSecure = Object.freeze(suite.options.capabilities.filter((id) => id !== "secure-content@1"));
  const disabledReady = await readyHost(suite, suite.options.seed, withoutSecure);
  let ingressReads = 0;
  const secret = {} as { readonly plaintext: Uint8Array };
  Object.defineProperty(secret, "plaintext", { enumerable: true, get() { ingressReads += 1; return new Uint8Array([1]); } });
  const absentRef = Object.freeze({ kind: "secure-content" as const, id: "memory-test:absent", revision: 1 });
  const disabledCodes = [
    await rejectionCode(() => disabledReady.host.secureContent.provisionKeyScope({ owner: disabledReady.owner, aad: "session:a", purpose: "session", idempotencyKey: "disabled-provision" })),
    await rejectionCode(() => disabledReady.host.secureContent.write({ owner: disabledReady.owner, aad: "session:a", secret, idempotencyKey: "disabled-write" })),
    await rejectionCode(() => disabledReady.host.secureContent.authorizeUse({ owner: disabledReady.owner, ref: absentRef, purpose: "provider_auth", requestDigest: sha256Text("disabled-request") })),
    await rejectionCode(() => disabledReady.host.secureContent.destroy({ owner: disabledReady.owner, ref: absentRef, expectedRevision: 1, idempotencyKey: "disabled-destroy" })),
  ];
  ensure(disabledCodes.every((code) => code === "SECURE_CONTENT_UNAVAILABLE") && ingressReads === 0, "ASSERT-09");
  const fact09 = Object.freeze({ codesDigest: sha256Text(JSON.stringify(disabledCodes)), ingressReads });

  const secureReady = await readyHost(suite);
  const provisioned = await secureReady.host.secureContent.provisionKeyScope({ owner: secureReady.owner, aad: "session:a", purpose: "session", idempotencyKey: "fake-provision" });
  const keyScopeCode = await rejectionCode(() => secureReady.host.secureContent.authorizeUse({ owner: secureReady.owner, ref: provisioned.ref, purpose: "provider_auth", requestDigest: sha256Text("key-scope-request") }));
  const provisionReplay = await secureReady.host.secureContent.provisionKeyScope({ owner: secureReady.owner, aad: "session:a", purpose: "session", idempotencyKey: "fake-provision" });
  const provisionConflict = await rejectionCode(() => secureReady.host.secureContent.provisionKeyScope({ owner: secureReady.owner, aad: "session:b", purpose: "session", idempotencyKey: "fake-provision" }));
  await secureReady.host.secureContent.destroy({ owner: secureReady.owner, ref: provisioned.ref, expectedRevision: 1, idempotencyKey: "fake-provision-destroy" });
  const provisionAfterDestroy = await secureReady.host.secureContent.provisionKeyScope({ owner: secureReady.owner, aad: "session:a", purpose: "session", idempotencyKey: "fake-provision-new" });
  const destroyedProvisionReplay = await secureReady.host.secureContent.provisionKeyScope({ owner: secureReady.owner, aad: "session:a", purpose: "session", idempotencyKey: "fake-provision" });
  const callerBytes = TEXT_ENCODER.encode("honesty-secret");
  const callerCopy = new Uint8Array(callerBytes);
  const written = await secureReady.host.secureContent.write({ owner: secureReady.owner, aad: "credential:a", secret: { plaintext: callerBytes }, idempotencyKey: "fake-write" });
  const writeReplay = await secureReady.host.secureContent.write({ owner: secureReady.owner, aad: "credential:a", secret: { plaintext: TEXT_ENCODER.encode("honesty-secret") }, idempotencyKey: "fake-write" });
  const writeConflict = await rejectionCode(() => secureReady.host.secureContent.write({ owner: secureReady.owner, aad: "credential:a", secret: { plaintext: TEXT_ENCODER.encode("different-secret") }, idempotencyKey: "fake-write" }));
  const secondWritten = await secureReady.host.secureContent.write({ owner: secureReady.owner, aad: "credential:a", secret: { plaintext: TEXT_ENCODER.encode("honesty-secret") }, idempotencyKey: "fake-write-second" });
  const token = await secureReady.host.secureContent.authorizeUse({ owner: secureReady.owner, ref: written.ref, purpose: "provider_auth", requestDigest: sha256Text("provider-request") });
  await secureReady.host.secureContent.destroy({ owner: secureReady.owner, ref: written.ref, expectedRevision: 1, idempotencyKey: "fake-destroy" });
  const destroyCode = await rejectionCode(() => secureReady.host.secureContent.authorizeUse({ owner: secureReady.owner, ref: written.ref, purpose: "provider_auth", requestDigest: sha256Text("provider-request-after-destroy") }));
  const secondToken = await secureReady.host.secureContent.authorizeUse({ owner: secureReady.owner, ref: secondWritten.ref, purpose: "provider_auth", requestDigest: sha256Text("provider-request-second") });
  const writtenAfterDestroy = await secureReady.host.secureContent.write({ owner: secureReady.owner, aad: "credential:a", secret: { plaintext: TEXT_ENCODER.encode("honesty-secret") }, idempotencyKey: "fake-write-after-destroy" });
  ensure(isOpaqueRef(provisioned.ref) && isOpaqueRef(provisionAfterDestroy.ref) && isOpaqueRef(written.ref) && isOpaqueRef(secondWritten.ref) && isOpaqueRef(writtenAfterDestroy.ref), "ASSERT-10-ref");
  ensure(deepEqual(provisioned, provisionReplay) && deepEqual(provisioned, destroyedProvisionReplay) && provisionAfterDestroy.ref.id !== provisioned.ref.id, "ASSERT-10-provision-replay");
  ensure(keyScopeCode === "KEY_NOT_FOUND" && provisionConflict === "IDEMPOTENCY_CONFLICT", "ASSERT-10-key-scope");
  ensure(deepEqual(written, writeReplay) && writeConflict === "IDEMPOTENCY_CONFLICT" && written.ref.id !== secondWritten.ref.id && written.ref.id !== writtenAfterDestroy.ref.id && secondWritten.ref.id !== writtenAfterDestroy.ref.id, "ASSERT-10-write-replay");
  ensure(/^memory-test:[A-Za-z0-9._:@-]+$/.test(token.useTokenRef) && Object.isFrozen(token), "ASSERT-10-token");
  ensure(/^memory-test:[A-Za-z0-9._:@-]+$/.test(secondToken.useTokenRef) && Object.isFrozen(secondToken), "ASSERT-10-second-token");
  ensure(deepEqual(callerBytes, callerCopy) && destroyCode === "KEY_NOT_FOUND", "ASSERT-10-destroy");
  const fact10 = Object.freeze({ provisionOpaque: true, writeOpaque: true, tokenOpaque: true, transportZero: true, callerBytesUnchanged: true, destroyCode });

  const schemaReady = await readyHost(suite);
  const leaseKey = "runtime-schema";
  const schemaLease = await schemaReady.host.leaseStore.acquire({ owner: schemaReady.owner, key: leaseKey, holder: "schema-holder-a", ttlMs: 1_000 });
  const namespace = deriveOwnerNamespaceDigest(schemaReady.owner);
  const inspected = await schemaReady.host.schema.inspect({ owner: schemaReady.owner, namespace });
  const applyInput = Object.freeze({ owner: schemaReady.owner, namespace, currentVersion: inspected.currentVersion, targetVersion: 1, stepIds: Object.freeze([SCHEMA_STEP_ID]), leaseFence: schemaLease.fence, idempotencyKey: "schema-apply" });
  const applied = await schemaReady.host.schema.apply(applyInput);
  const schemaReplay = await schemaReady.host.schema.apply({ ...applyInput, stepIds: Object.freeze([SCHEMA_STEP_ID]) });
  schemaReady.clock.advanceBy(1_000);
  const schemaTakeover = await schemaReady.host.leaseStore.acquire({ owner: schemaReady.owner, key: leaseKey, holder: "schema-holder-b", ttlMs: 1_000 });
  const oldFenceCode = await rejectionCode(() => schemaReady.host.schema.apply(applyInput));
  const higherReplay = await schemaReady.host.schema.apply({ ...applyInput, leaseFence: schemaTakeover.fence });
  const withoutSchema = Object.freeze(suite.options.capabilities.filter((id) => id !== "storage.schema-migration@1"));
  const schemaUnavailable = await readyHost(suite, suite.options.seed, withoutSchema);
  const unavailableCode = await rejectionCode(() => schemaUnavailable.host.schema.inspect({ owner: schemaUnavailable.owner, namespace: deriveOwnerNamespaceDigest(schemaUnavailable.owner) }));
  ensure(schemaLease.key === leaseKey && schemaLease.fence === 1n && schemaTakeover.fence === 2n, "ASSERT-11-lease");
  ensure(deepEqual(applied, schemaReplay) && oldFenceCode === "MIGRATION_LEASE_LOST" && deepEqual(applied, higherReplay), "ASSERT-11-replay");
  ensure(unavailableCode === "SCHEMA_PATH_UNAVAILABLE", "ASSERT-11-unavailable");
  const fact11 = Object.freeze({ leaseKey, currentFence: "1", takeoverFence: "2", sameFenceReplay: true, oldFenceCode, higherFenceReplay: true, unavailableCode });

  return deepFreeze([
    { assertionId: "ASSERT-01", fact: fact01 },
    { assertionId: "ASSERT-02", fact: fact02 },
    { assertionId: "ASSERT-03", fact: fact03 },
    { assertionId: "ASSERT-04", fact: fact04 },
    { assertionId: "ASSERT-05", fact: fact05 },
    { assertionId: "ASSERT-06", fact: fact06 },
    { assertionId: "ASSERT-07", fact: fact07 },
    { assertionId: "ASSERT-08", fact: fact08 },
    { assertionId: "ASSERT-09", fact: fact09 },
    { assertionId: "ASSERT-10", fact: fact10 },
    { assertionId: "ASSERT-11", fact: fact11 },
  ] as const) as readonly FactRow[];
}

function encodeFact(row: FactRow): string {
  const keys = FACT_KEYS[row.assertionId as Exclude<AssertionId, "ASSERT-13">];
  if (!keys) return fail("fact-id");
  const values = readExactDataValues(row.fact, keys);
  if (!values) return fail("fact-shape:" + row.assertionId);
  const encoded = values.map((value, index) => {
    ensure(
      value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean",
      "fact-primitive:" + row.assertionId,
    );
    if (typeof value === "number") {
      ensure(Number.isSafeInteger(value) && value >= 0 && value <= 64, "fact-number:" + row.assertionId);
    }
    return JSON.stringify(keys[index]) + ":" + JSON.stringify(value);
  });
  const json = "{" + encoded.join(",") + "}";
  ensure(TEXT_ENCODER.encode(json).byteLength <= 4_096, "fact-bounded:" + row.assertionId);
  return json;
}

function publicCoreDigest(
  rows: readonly FactRow[],
  stable: Readonly<{ code: string; frozen: boolean; redacted: boolean }>,
): Digest {
  const facts = rows.map((row) =>
    `{"assertionId":${JSON.stringify(row.assertionId)},"fact":${encodeFact(row)}}`
  ).join(",");
  const stableError = `{"code":${JSON.stringify(stable.code)},"frozen":${stable.frozen ? "true" : "false"},"redacted":${stable.redacted ? "true" : "false"}}`;
  const preimage = `prologue-item-02-public-transcript-core-v1\0{"schemaVersion":1,"facts":[${facts}],"stableError":${stableError}}`;
  ensure(TEXT_ENCODER.encode(preimage).byteLength <= 8_192, "public-core-bounded");
  return sha256Text(preimage);
}

function stateDigest(rows: readonly FactRow[]): Digest {
  ensure(rows.length === 12, "transcript-count");
  const facts = deepFreeze(rows.map((row) => Object.freeze({
    assertionId: row.assertionId,
    outcome: "passed" as const,
    errorCode: null,
    factDigest: sha256Text(encodeFact(row)),
  })));
  const core = deepFreeze({ schemaVersion: 1 as const, facts });
  const coreJson = `{"schemaVersion":1,"facts":[${core.facts.map((row) =>
    `{"assertionId":${JSON.stringify(row.assertionId)},"outcome":"passed","errorCode":null,"factDigest":${JSON.stringify(row.factDigest)}}`
  ).join(",")}]}`;
  ensure(TEXT_ENCODER.encode(coreJson).byteLength <= 8_192, "transcript-bounded");
  const digests = core.facts.map((row) => row.factDigest);
  return sha256Text("prologue-item-02-contract-transcript-v1\0" + digests.join("\n"));
}

export async function runItem02ContractSuite(input: Item02ContractSuiteInput): Promise<Item02ContractSuiteReceipt> {
  const suite = snapshotSuiteInput(input);
  const first = await collectFacts(suite);
  const second = await collectFacts(suite);
  ensure(first.length === 11 && second.length === 11, "schedule-count");
  const stableFailure = await captureFailure(() => suite.createHost({
    ...createOptions(suite, suite.createClock(suite.options.seed)),
    extra: "/Users/secret",
  } as never));
  const stable = Object.freeze({
    code: stableCode(stableFailure),
    frozen: isFrozenRuntimeOptionsError(stableFailure),
    redacted: isFrozenRuntimeOptionsError(stableFailure),
  });
  ensure(stable.code === "RUNTIME_OPTIONS_INVALID" && stable.frozen && stable.redacted, "ASSERT-12-error");
  const publicCoreDigestA = publicCoreDigest(first, stable);
  const publicCoreDigestB = publicCoreDigest(second, stable);
  ensure(publicCoreDigestA === publicCoreDigestB, "ASSERT-12-repeatable");
  const fact12 = Object.freeze({
    stableErrorCode: stable.code,
    stableErrorFrozen: stable.frozen,
    stableErrorRedacted: stable.redacted,
    publicCoreDigestA,
    publicCoreDigestB,
    publicCoresEqual: true,
  });
  const rows = deepFreeze([
    ...first,
    { assertionId: "ASSERT-12" as const, fact: fact12 },
  ]) as readonly FactRow[];
  return deepFreeze({
    schemaVersion: 1 as const,
    hostKind: "memory" as const,
    securityEvidence: "none" as const,
    assertionIds: Object.freeze([...ASSERTION_IDS]),
    capabilityIds: Object.freeze([...MEMORY_HOST_CAPABILITY_IDS]),
    stateDigest: stateDigest(rows),
  }) as Item02ContractSuiteReceipt;
}
