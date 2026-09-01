import {
  parseInspectRootInputV1,
  parseReauthorizeRootInputV1,
  parseRequestRootGrantInputV1,
  parseRevokeRootInputV1,
} from "../agent/core/ports/authorized-root-input.js";
import type {
  AuthorizedRootOperation,
  AuthorizedRootPort,
  InspectRootInputV1,
  ReauthorizeRootInputV1,
  RequestRootGrantInputV1,
  RevokeRootInputV1,
  RootCapability,
  RootGrantV1,
  RootPurpose,
  RootRevocationReceiptV1,
  RootSelectionOutcomeV1,
  RootSnapshotV1,
} from "../agent/core/ports/authorized-root-port.js";
import type { ExactRef } from "../kernel/identity.js";

export type MockAuthorizedRootV1 = AuthorizedRootPort & Readonly<{
  readonly restart: () => void;
}>;

export type BindMockAuthorizedRootResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockAuthorizedRootV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

export type MockAuthorizedRootErrorV1 = Readonly<{
  readonly code:
    | "ROOT_INPUT_INVALID"
    | "ROOT_GRANT_REQUIRED"
    | "ROOT_REVISION_CONFLICT"
    | "ROOT_IDEMPOTENCY_CONFLICT"
    | "ROOT_PROTOCOL_INVALID";
  readonly retry: "never" | "same_input" | "after_restart";
  readonly recovery: "fix_input" | "reauthorize" | "inspect_root" | "reopen_runtime";
  readonly operation: AuthorizedRootOperation;
}>;

type ChooserFn = () => unknown;

type GrantRow = {
  id: string;
  revision: number;
  purpose: RootPurpose;
  capabilities: readonly RootCapability[];
  safeDisplayName: string;
  revoked: boolean;
};

type RequestReplay = Readonly<{
  readonly fingerprint: string;
  readonly outcome: RootSelectionOutcomeV1;
}>;

type RevokeReplay = Readonly<{
  readonly fingerprint: string;
  readonly receipt: RootRevocationReceiptV1;
}>;

type ChooserOutcome =
  | Readonly<{ readonly kind: "cancelled" }>
  | Readonly<{ readonly kind: "selected"; readonly safeDisplayName: string }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "chooser"] as const);
const FORBIDDEN = Object.freeze(["origin", "path", "list", "title", "Date", "host"] as const);
const ROOT_POLICY = Object.freeze({
  ROOT_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_GRANT_REQUIRED: Object.freeze({ retry: "same_input", recovery: "reauthorize" }),
  ROOT_REVISION_CONFLICT: Object.freeze({ retry: "never", recovery: "inspect_root" }),
  ROOT_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  ROOT_PROTOCOL_INVALID: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
} as const);
const UNSAFE_DISPLAY = /[\0-\x1f\x7f/\\]/;
const UNPAIRED_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function fail(): BindMockAuthorizedRootResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function createRootError(
  code: MockAuthorizedRootErrorV1["code"],
  operation: AuthorizedRootOperation,
): MockAuthorizedRootErrorV1 {
  const policy = ROOT_POLICY[code];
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

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isSafeDisplayName(input: unknown): input is string {
  return (
    typeof input === "string" &&
    hasUtf8Length(input, 1, 256) &&
    !UNSAFE_DISPLAY.test(input) &&
    !UNPAIRED_SURROGATE.test(input)
  );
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

function captureChooser(input: object, value: unknown): ChooserFn | undefined {
  if (typeof value !== "function") return undefined;
  try {
    return Function.prototype.bind.call(value, input) as ChooserFn;
  } catch {
    return undefined;
  }
}

function readChooserOutcome(input: unknown): ChooserOutcome | undefined {
  const cancelled = readExact(input, ["kind"]);
  if (cancelled && cancelled[0] === "cancelled") {
    return Object.freeze({ kind: "cancelled" as const });
  }
  const selected = readExact(input, ["kind", "safeDisplayName"]);
  if (selected && selected[0] === "selected" && isSafeDisplayName(selected[1])) {
    return Object.freeze({
      kind: "selected" as const,
      safeDisplayName: selected[1],
    });
  }
  return undefined;
}

function requestFingerprint(
  purpose: RootPurpose,
  capabilities: readonly RootCapability[],
): string {
  return purpose + "\0" + capabilities.join("\0");
}

function refFingerprint(ref: ExactRef<"authorized-root">): string {
  return ref.id + "\0" + String(ref.revision);
}

function copyCapabilities(values: readonly RootCapability[]): readonly RootCapability[] {
  return Object.freeze(values.slice());
}

function copyRootRef(id: string, revision: number): ExactRef<"authorized-root"> {
  return Object.freeze({
    kind: "authorized-root" as const,
    id,
    revision,
  });
}

function copyGrant(row: GrantRow): RootGrantV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: copyRootRef(row.id, row.revision),
    purpose: row.purpose,
    capabilities: copyCapabilities(row.capabilities),
    safeDisplayName: row.safeDisplayName,
  });
}

function copyOutcome(outcome: RootSelectionOutcomeV1): RootSelectionOutcomeV1 {
  if (outcome.kind === "cancelled") {
    return Object.freeze({ kind: "cancelled" as const });
  }
  const grant = outcome.grant;
  return Object.freeze({
    kind: "selected" as const,
    grant: Object.freeze({
      schemaVersion: 1 as const,
      rootRef: copyRootRef(grant.rootRef.id, grant.rootRef.revision),
      purpose: grant.purpose,
      capabilities: copyCapabilities(grant.capabilities),
      safeDisplayName: grant.safeDisplayName,
    }),
  });
}

function copyReceipt(receipt: RootRevocationReceiptV1): RootRevocationReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    rootRef: copyRootRef(receipt.rootRef.id, receipt.rootRef.revision),
    revokedRevision: receipt.revokedRevision,
    state: "revoked" as const,
  });
}

function findRow(
  rows: ReadonlyMap<string, GrantRow>,
  ref: ExactRef<"authorized-root">,
): GrantRow | undefined {
  return rows.get(ref.id);
}

function bindPort(chooseRaw: ChooserFn): MockAuthorizedRootV1 {
  const rows = new Map<string, GrantRow>();
  const requestReplays = new Map<string, RequestReplay>();
  const revokeReplays = new Map<string, RevokeReplay>();
  let nextSeq = 1;

  function mintId(): string {
    const id = "root:" + String(nextSeq);
    nextSeq += 1;
    return id;
  }

  function choose(operation: "request" | "reauthorize"): ChooserOutcome {
    let raw: unknown;
    try {
      raw = chooseRaw();
    } catch {
      throw createRootError("ROOT_PROTOCOL_INVALID", operation);
    }
    const outcome = readChooserOutcome(raw);
    if (!outcome) throw createRootError("ROOT_PROTOCOL_INVALID", operation);
    return outcome;
  }

  function selectedGrant(
    operation: "request" | "reauthorize",
    purpose: RootPurpose,
    capabilities: readonly RootCapability[],
    existing: GrantRow | undefined,
  ): RootSelectionOutcomeV1 {
    const picked = choose(operation);
    if (picked.kind === "cancelled") {
      return Object.freeze({ kind: "cancelled" as const });
    }
    const row: GrantRow = existing
      ? existing
      : {
          id: mintId(),
          revision: 1,
          purpose,
          capabilities: copyCapabilities(capabilities),
          safeDisplayName: picked.safeDisplayName,
          revoked: false,
        };
    if (existing) {
      row.revision += 1;
      row.purpose = purpose;
      row.capabilities = copyCapabilities(capabilities);
      row.safeDisplayName = picked.safeDisplayName;
    }
    rows.set(row.id, row);
    return Object.freeze({
      kind: "selected" as const,
      grant: copyGrant(row),
    });
  }

  async function requestGrant(raw: RequestRootGrantInputV1): Promise<RootSelectionOutcomeV1> {
    const parsed = parseRequestRootGrantInputV1(raw);
    if (!parsed) throw createRootError("ROOT_INPUT_INVALID", "request");
    const fingerprint = requestFingerprint(parsed.purpose, parsed.capabilities);
    const replayed = requestReplays.get(parsed.idempotencyKey);
    if (replayed) {
      if (replayed.fingerprint !== fingerprint) {
        throw createRootError("ROOT_IDEMPOTENCY_CONFLICT", "request");
      }
      return copyOutcome(replayed.outcome);
    }
    const outcome = selectedGrant("request", parsed.purpose, parsed.capabilities, undefined);
    requestReplays.set(parsed.idempotencyKey, Object.freeze({ fingerprint, outcome }));
    return copyOutcome(outcome);
  }

  async function reauthorize(raw: ReauthorizeRootInputV1): Promise<RootSelectionOutcomeV1> {
    const parsed = parseReauthorizeRootInputV1(raw);
    if (!parsed) throw createRootError("ROOT_INPUT_INVALID", "reauthorize");
    const existing = findRow(rows, parsed.rootRef);
    if (existing && existing.revision !== parsed.expectedRevision) {
      throw createRootError("ROOT_REVISION_CONFLICT", "reauthorize");
    }
    if (existing?.revoked) {
      throw createRootError("ROOT_GRANT_REQUIRED", "reauthorize");
    }
    const active = existing && !existing.revoked ? existing : undefined;
    return selectedGrant("reauthorize", parsed.purpose, parsed.capabilities, active);
  }

  async function inspect(raw: InspectRootInputV1): Promise<RootSnapshotV1> {
    const parsed = parseInspectRootInputV1(raw);
    if (!parsed) throw createRootError("ROOT_INPUT_INVALID", "inspect");
    const existing = findRow(rows, parsed.rootRef);
    if (!existing) {
      return Object.freeze({
        kind: "reauthorization-required" as const,
        rootRef: copyRootRef(parsed.rootRef.id, parsed.rootRef.revision),
        reason: "host-restarted-or-unknown" as const,
      });
    }
    if (existing.revision !== parsed.rootRef.revision) {
      throw createRootError("ROOT_REVISION_CONFLICT", "inspect");
    }
    if (existing.revoked) {
      return Object.freeze({
        kind: "reauthorization-required" as const,
        rootRef: copyRootRef(existing.id, existing.revision),
        reason: "revoked" as const,
      });
    }
    return Object.freeze({
      kind: "active" as const,
      grant: copyGrant(existing),
    });
  }

  async function revoke(raw: RevokeRootInputV1): Promise<RootRevocationReceiptV1> {
    const parsed = parseRevokeRootInputV1(raw);
    if (!parsed) throw createRootError("ROOT_INPUT_INVALID", "revoke");
    const fingerprint = refFingerprint(parsed.rootRef);
    const replayed = revokeReplays.get(parsed.idempotencyKey);
    if (replayed) {
      if (replayed.fingerprint !== fingerprint) {
        throw createRootError("ROOT_IDEMPOTENCY_CONFLICT", "revoke");
      }
      return copyReceipt(replayed.receipt);
    }
    const existing = findRow(rows, parsed.rootRef);
    if (!existing || existing.revoked) {
      throw createRootError("ROOT_GRANT_REQUIRED", "revoke");
    }
    if (existing.revision !== parsed.expectedRevision) {
      throw createRootError("ROOT_REVISION_CONFLICT", "revoke");
    }
    existing.revoked = true;
    const receipt = Object.freeze({
      schemaVersion: 1 as const,
      rootRef: copyRootRef(existing.id, existing.revision),
      revokedRevision: existing.revision,
      state: "revoked" as const,
    });
    revokeReplays.set(parsed.idempotencyKey, Object.freeze({ fingerprint, receipt }));
    return copyReceipt(receipt);
  }

  function restart(): void {
    rows.clear();
    requestReplays.clear();
    revokeReplays.clear();
  }

  return Object.freeze({
    requestGrant,
    reauthorize,
    inspect,
    revoke,
    restart,
  });
}

export function bindMockAuthorizedRootV1(input: unknown): BindMockAuthorizedRootResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    if (!isPlainObject(input)) return fail();
    const captured = captureChooser(input, root.get("chooser"));
    if (!captured) return fail();
    return Object.freeze({
      status: "ok" as const,
      value: bindPort(captured),
    });
  } catch {
    return fail();
  }
}
