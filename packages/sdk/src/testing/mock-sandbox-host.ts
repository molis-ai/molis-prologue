import { validateExactRef } from "../kernel/admin/exact-ref.js";
import type { ExactRef } from "../kernel/identity.js";
import { compileApplySandboxIntentV1 } from "../policy/domain/apply-sandbox-intent.js";
import { compileRevokeSandboxLeaseInputV1 } from "../policy/domain/sandbox-lease-intent.js";
import { classifySandboxModeV1, type SandboxModeV1 } from "../policy/domain/sandbox-mode.js";
import type {
  HostSandboxCapabilitiesSnapshotV1,
  HostSandboxOperationV1,
  HostSandboxPort,
  SandboxLeaseAssertFactV1,
  SandboxLeaseSnapshotV1,
} from "../policy/ports/host-sandbox-port.js";

export type MockSandboxHostV1 = HostSandboxPort & Readonly<{
  readonly loseCapability: () => void;
}>;

export type BindMockSandboxHostResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockSandboxHostV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

export type MockSandboxHostErrorV1 = Readonly<{
  readonly code:
    | "SANDBOX_INPUT_INVALID"
    | "SANDBOX_LEASE_NOT_FOUND"
    | "SANDBOX_LEASE_EXPIRED"
    | "SANDBOX_LEASE_REVOKED"
    | "SANDBOX_ASSERT_MISMATCH"
    | "SANDBOX_IDEMPOTENCY_CONFLICT"
    | "SANDBOX_UNAVAILABLE";
  readonly retry: "never" | "after_restart";
  readonly recovery: "fix_input" | "reopen_runtime";
  readonly operation: HostSandboxOperationV1;
}>;

type SampleClock = () => number | undefined;

type LeaseRow = {
  ref: ExactRef<"sandbox-lease">;
  rootRef: ExactRef<"authorized-root">;
  mode: SandboxModeV1;
  expectedCapabilityDigest: `sha256:${string}`;
  ttlMs: number;
  issuedAtMonotonicMs: number;
  expiresAtMonotonicMs: number;
  status: "active" | "expired" | "revoked";
};

type AssertInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"sandbox-lease">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mode: SandboxModeV1;
  readonly expectedCapabilityDigest: `sha256:${string}`;
}>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "clock"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date"] as const);
const ASSERT_INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
] as const);
const SANDBOX_POLICY = Object.freeze({
  SANDBOX_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_EXPIRED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_LEASE_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_ASSERT_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  SANDBOX_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
} as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function fail(): BindMockSandboxHostResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function createSandboxError(
  code: MockSandboxHostErrorV1["code"],
  operation: HostSandboxOperationV1,
): MockSandboxHostErrorV1 {
  const policy = SANDBOX_POLICY[code];
  return Object.freeze({
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    operation,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function isMonotonicMs(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length ||
      ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function readMonotonicMs(reading: unknown): number | undefined {
  if (!isPlainObject(reading)) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(reading, "monotonicMs");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      !isMonotonicMs(descriptor.value)
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function captureClock(clock: unknown): SampleClock | undefined {
  if (!isPlainObject(clock)) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(clock, "sample");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "function"
    ) {
      return undefined;
    }
    const sample = descriptor.value as (...args: never[]) => unknown;
    const read: SampleClock = () => {
      try {
        return readMonotonicMs(Reflect.apply(sample, clock, []));
      } catch {
        return undefined;
      }
    };
    if (read() === undefined) return undefined;
    return read;
  } catch {
    return undefined;
  }
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, kind);
  } catch {
    return undefined;
  }
}

function compileCapabilitiesInput(input: unknown): unknown {
  const values = readExact(input, ["schemaVersion"]);
  if (!values || values[0] !== 1) return undefined;
  return Object.freeze({ schemaVersion: 1 as const });
}

function compileAssertInput(input: unknown): AssertInputV1 | undefined {
  const values = readExact(input, ASSERT_INPUT_KEYS);
  const ref = values ? copyRef(values[1], "sandbox-lease") : undefined;
  const rootRef = values ? copyRef(values[2], "authorized-root") : undefined;
  const mode = values
    ? classifySandboxModeV1(Object.freeze({ sandboxMode: values[3] }))
    : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    !ref ||
    !rootRef ||
    !mode ||
    mode.status !== "ok" ||
    !isDigest(values[4])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef,
    mode: mode.value.sandboxMode,
    expectedCapabilityDigest: values[4],
  });
}

function sameFingerprint(
  row: LeaseRow,
  intent: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly mode: SandboxModeV1;
    readonly expectedCapabilityDigest: `sha256:${string}`;
    readonly ttlMs: number;
  },
): boolean {
  return (
    row.rootRef.id === intent.rootRef.id &&
    row.rootRef.revision === intent.rootRef.revision &&
    row.mode === intent.mode &&
    row.expectedCapabilityDigest === intent.expectedCapabilityDigest &&
    row.ttlMs === intent.ttlMs
  );
}

function promote(row: LeaseRow, nowMs: number): void {
  if (row.status === "active" && nowMs >= row.expiresAtMonotonicMs) {
    row.status = "expired";
  }
}

function copyLeaseRef(ref: ExactRef<"sandbox-lease">): ExactRef<"sandbox-lease"> {
  return Object.freeze({
    kind: "sandbox-lease" as const,
    id: ref.id,
    revision: ref.revision,
  });
}

function copyRootRef(ref: ExactRef<"authorized-root">): ExactRef<"authorized-root"> {
  return Object.freeze({
    kind: "authorized-root" as const,
    id: ref.id,
    revision: ref.revision,
  });
}

function copySnapshot(row: LeaseRow): SandboxLeaseSnapshotV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    leaseVersion: "sandbox-lease-v1" as const,
    ref: copyLeaseRef(row.ref),
    rootRef: copyRootRef(row.rootRef),
    mode: row.mode,
    expectedCapabilityDigest: row.expectedCapabilityDigest,
    issuedAtMonotonicMs: row.issuedAtMonotonicMs,
    expiresAtMonotonicMs: row.expiresAtMonotonicMs,
    status: row.status,
  });
}

function copyFact(ref: ExactRef<"sandbox-lease">): SandboxLeaseAssertFactV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    leaseVersion: "sandbox-lease-v1" as const,
    ref: copyLeaseRef(ref),
    status: "active" as const,
  });
}

function capabilitiesSnapshot(): HostSandboxCapabilitiesSnapshotV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    hostSandboxVersion: "host-sandbox-v1" as const,
    osAdapter: "none" as const,
    provenBoundaries: Object.freeze([]) as readonly [],
  });
}

function findRow(
  rows: ReadonlyMap<string, LeaseRow>,
  ref: ExactRef<"sandbox-lease">,
): LeaseRow | undefined {
  for (const row of rows.values()) {
    if (row.ref.id === ref.id && row.ref.revision === ref.revision) return row;
  }
  return undefined;
}

function bindHost(sampleClock: SampleClock): MockSandboxHostV1 {
  const rows = new Map<string, LeaseRow>();
  let available = true;

  function requireAvailable(operation: HostSandboxOperationV1): void {
    if (!available) throw createSandboxError("SANDBOX_UNAVAILABLE", operation);
  }

  function now(operation: HostSandboxOperationV1): number {
    const value = sampleClock();
    if (value === undefined) throw createSandboxError("SANDBOX_UNAVAILABLE", operation);
    return value;
  }

  async function capabilities(raw: unknown): Promise<HostSandboxCapabilitiesSnapshotV1> {
    requireAvailable("capabilities");
    if (!compileCapabilitiesInput(raw)) {
      throw createSandboxError("SANDBOX_INPUT_INVALID", "capabilities");
    }
    return capabilitiesSnapshot();
  }

  async function apply(raw: unknown): Promise<SandboxLeaseSnapshotV1> {
    requireAvailable("apply");
    const compiled = compileApplySandboxIntentV1(raw);
    if (compiled.status !== "ok") throw createSandboxError("SANDBOX_INPUT_INVALID", "apply");
    const intent = compiled.value;
    const existing = rows.get(intent.idempotencyKey);
    if (existing) {
      if (!sameFingerprint(existing, intent)) {
        throw createSandboxError("SANDBOX_IDEMPOTENCY_CONFLICT", "apply");
      }
      promote(existing, now("apply"));
      return copySnapshot(existing);
    }
    const issuedAtMonotonicMs = now("apply");
    if (intent.ttlMs > Number.MAX_SAFE_INTEGER - issuedAtMonotonicMs) {
      throw createSandboxError("SANDBOX_INPUT_INVALID", "apply");
    }
    const row: LeaseRow = {
      ref: Object.freeze({
        kind: "sandbox-lease" as const,
        id: "lease:" + intent.idempotencyKey,
        revision: 1,
      }),
      rootRef: intent.rootRef,
      mode: intent.mode,
      expectedCapabilityDigest: intent.expectedCapabilityDigest,
      ttlMs: intent.ttlMs,
      issuedAtMonotonicMs,
      expiresAtMonotonicMs: issuedAtMonotonicMs + intent.ttlMs,
      status: "active",
    };
    rows.set(intent.idempotencyKey, row);
    return copySnapshot(row);
  }

  async function assert(raw: unknown): Promise<SandboxLeaseAssertFactV1> {
    requireAvailable("assert");
    const compiled = compileAssertInput(raw);
    if (!compiled) throw createSandboxError("SANDBOX_INPUT_INVALID", "assert");
    const row = findRow(rows, compiled.ref);
    if (!row) throw createSandboxError("SANDBOX_LEASE_NOT_FOUND", "assert");
    if (row.status === "revoked") throw createSandboxError("SANDBOX_LEASE_REVOKED", "assert");
    promote(row, now("assert"));
    if (row.status === "expired") throw createSandboxError("SANDBOX_LEASE_EXPIRED", "assert");
    if (
      row.rootRef.id !== compiled.rootRef.id ||
      row.rootRef.revision !== compiled.rootRef.revision ||
      row.mode !== compiled.mode ||
      row.expectedCapabilityDigest !== compiled.expectedCapabilityDigest
    ) {
      throw createSandboxError("SANDBOX_ASSERT_MISMATCH", "assert");
    }
    return copyFact(row.ref);
  }

  async function revoke(raw: unknown): Promise<SandboxLeaseSnapshotV1> {
    requireAvailable("revoke");
    const compiled = compileRevokeSandboxLeaseInputV1(raw);
    if (compiled.status !== "ok") throw createSandboxError("SANDBOX_INPUT_INVALID", "revoke");
    const row = findRow(rows, compiled.value.ref);
    if (!row) throw createSandboxError("SANDBOX_LEASE_NOT_FOUND", "revoke");
    promote(row, now("revoke"));
    if (row.status === "active") row.status = "revoked";
    return copySnapshot(row);
  }

  function loseCapability(): void {
    available = false;
  }

  return Object.freeze({
    capabilities,
    apply,
    assert,
    revoke,
    loseCapability,
  });
}

export function bindMockSandboxHostV1(input: unknown): BindMockSandboxHostResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const sampleClock = captureClock(root.get("clock"));
    if (!sampleClock) return fail();
    return Object.freeze({
      status: "ok" as const,
      value: bindHost(sampleClock),
    });
  } catch {
    return fail();
  }
}
