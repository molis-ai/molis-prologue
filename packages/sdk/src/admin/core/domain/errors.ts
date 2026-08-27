import type { ExactRef } from "../../../kernel/identity.js";

export type AdminErrorCode =
  | "ADMIN_INPUT_INVALID" | "RESOURCE_ALREADY_EXISTS" | "RESOURCE_NOT_FOUND"
  | "REVISION_CONFLICT" | "RESOURCE_TOMBSTONED" | "RESOURCE_IN_USE"
  | "DELETE_NOT_ALLOWED" | "RESOURCE_REVOKED" | "QUERY_INVALID"
  | "CURSOR_INVALID" | "REF_STALE" | "FINGERPRINT_MISMATCH"
  | "RESOURCE_DISABLED" | "RESOLUTION_DENIED" | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH" | "ATTACHMENT_DUPLICATE" | "IDEMPOTENCY_CONFLICT"
  | "CONFORMANCE_SETUP_INVALID" | "CONTRACT_MISMATCH" | "SECURITY_CLAIM_INVALID";

export interface AdminError extends Error {
  readonly code: AdminErrorCode;
  readonly kind?: string;
  readonly ref?: ExactRef<string>;
  readonly currentRevision?: number;
  readonly retry: "never" | "same_input" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "remove_references" | "contract_review";
  readonly causeRef?: string;
}

type ErrorPolicy = Readonly<{
  readonly retry: AdminError["retry"];
  readonly recovery: AdminError["recovery"];
}>;

type SafeErrorRef = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
}>;

type ErrorInputValues = Readonly<{
  readonly code: unknown;
  readonly hasKind: boolean;
  readonly kind: unknown;
  readonly hasRef: boolean;
  readonly ref: unknown;
  readonly hasCurrentRevision: boolean;
  readonly currentRevision: unknown;
  readonly hasCauseRef: boolean;
  readonly causeRef: unknown;
}>;

const ERROR_POLICY = Object.freeze({
  ADMIN_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RESOURCE_ALREADY_EXISTS: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RESOURCE_NOT_FOUND: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  REVISION_CONFLICT: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  RESOURCE_TOMBSTONED: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  RESOURCE_IN_USE: Object.freeze({ retry: "after_refresh", recovery: "remove_references" }),
  DELETE_NOT_ALLOWED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  RESOURCE_REVOKED: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  QUERY_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CURSOR_INVALID: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  REF_STALE: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  FINGERPRINT_MISMATCH: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  RESOURCE_DISABLED: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  RESOLUTION_DENIED: Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" }),
  ATTACHMENT_MISSING: Object.freeze({ retry: "after_refresh", recovery: "reattach" }),
  ATTACHMENT_MISMATCH: Object.freeze({ retry: "after_refresh", recovery: "reattach" }),
  ATTACHMENT_DUPLICATE: Object.freeze({ retry: "never", recovery: "reattach" }),
  IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CONFORMANCE_SETUP_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  CONTRACT_MISMATCH: Object.freeze({ retry: "never", recovery: "contract_review" }),
  SECURITY_CLAIM_INVALID: Object.freeze({ retry: "never", recovery: "contract_review" }),
} satisfies Readonly<{ [Code in AdminErrorCode]: ErrorPolicy }>);

const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CAUSE_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const INPUT_KEYS = Object.freeze(["code", "kind", "ref", "currentRevision", "causeRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = new TextEncoder().encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isSafeKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && KIND_PATTERN.test(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && ID_PATTERN.test(value);
}

function isSafeRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function isSafeCauseRef(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && CAUSE_REF_PATTERN.test(value);
}

function hasOnlyExpectedStringKeys(keys: readonly PropertyKey[], expected: readonly string[]): boolean {
  for (const key of keys) {
    if (typeof key !== "string" || !expected.includes(key)) {
      return false;
    }
  }
  return true;
}

function readErrorInput(input: unknown): ErrorInputValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length < 1 || keys.length > INPUT_KEYS.length || !hasOnlyExpectedStringKeys(keys, INPUT_KEYS)) {
      return undefined;
    }

    const codeDescriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (!codeDescriptor || !("value" in codeDescriptor) || codeDescriptor.enumerable !== true) {
      return undefined;
    }

    const readOptional = (key: "kind" | "ref" | "currentRevision" | "causeRef"): readonly [boolean, unknown] | undefined => {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor) {
        return [false, undefined];
      }
      if (!("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      return [true, descriptor.value];
    };

    const kind = readOptional("kind");
    const ref = readOptional("ref");
    const currentRevision = readOptional("currentRevision");
    const causeRef = readOptional("causeRef");
    if (!kind || !ref || !currentRevision || !causeRef) {
      return undefined;
    }

    return Object.freeze({
      code: codeDescriptor.value,
      hasKind: kind[0],
      kind: kind[1],
      hasRef: ref[0],
      ref: ref[1],
      hasCurrentRevision: currentRevision[0],
      currentRevision: currentRevision[1],
      hasCauseRef: causeRef[0],
      causeRef: causeRef[1],
    });
  } catch {
    return undefined;
  }
}

function readSafeErrorRef(input: unknown): SafeErrorRef | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== REF_KEYS.length || !hasOnlyExpectedStringKeys(keys, REF_KEYS)) {
      return undefined;
    }

    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      !kind || !("value" in kind) || kind.enumerable !== true ||
      !id || !("value" in id) || id.enumerable !== true ||
      !revision || !("value" in revision) || revision.enumerable !== true ||
      !isSafeKind(kind.value) || !isSafeId(id.value) || !isSafeRevision(revision.value)
    ) {
      return undefined;
    }
    return Object.freeze({ kind: kind.value, id: id.value, revision: revision.value });
  } catch {
    return undefined;
  }
}

function isAdminErrorCode(value: unknown): value is AdminErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_POLICY, value);
}

function makeError(
  code: AdminErrorCode,
  context: Readonly<{
    kind?: string;
    ref?: ExactRef<string>;
    currentRevision?: number;
    causeRef?: string;
  }> = {},
): AdminError {
  const policy = ERROR_POLICY[code];
  const error = new Error(code) as AdminError;
  Object.defineProperty(error, "code", {
    configurable: false,
    enumerable: true,
    value: code,
    writable: false,
  });
  Object.defineProperty(error, "retry", {
    configurable: false,
    enumerable: true,
    value: policy.retry,
    writable: false,
  });
  Object.defineProperty(error, "recovery", {
    configurable: false,
    enumerable: true,
    value: policy.recovery,
    writable: false,
  });
  if (context.kind !== undefined) {
    Object.defineProperty(error, "kind", {
      configurable: false,
      enumerable: true,
      value: context.kind,
      writable: false,
    });
  }
  if (context.ref !== undefined) {
    Object.defineProperty(error, "ref", {
      configurable: false,
      enumerable: true,
      value: context.ref,
      writable: false,
    });
  }
  if (context.currentRevision !== undefined) {
    Object.defineProperty(error, "currentRevision", {
      configurable: false,
      enumerable: true,
      value: context.currentRevision,
      writable: false,
    });
  }
  if (context.causeRef !== undefined) {
    Object.defineProperty(error, "causeRef", {
      configurable: false,
      enumerable: true,
      value: context.causeRef,
      writable: false,
    });
  }
  Object.defineProperty(error, "stack", {
    configurable: false,
    enumerable: false,
    value: undefined,
    writable: false,
  });
  return Object.freeze(error);
}

function rejectInput(): never {
  throw makeError("ADMIN_INPUT_INVALID");
}

export function createAdminError(input: Readonly<{
  code: AdminErrorCode;
  kind?: string;
  ref?: ExactRef<string>;
  currentRevision?: number;
  causeRef?: string;
}>): AdminError {
  const values = readErrorInput(input);
  if (!values || !isAdminErrorCode(values.code)) {
    return rejectInput();
  }

  const code = values.code;
  let kind: string | undefined;
  if (values.hasKind) {
    if (!isSafeKind(values.kind)) {
      return rejectInput();
    }
    kind = values.kind;
  }

  let ref: ExactRef<string> | undefined;
  if (values.hasRef) {
    const safeRef = readSafeErrorRef(values.ref);
    if (!safeRef || (kind !== undefined && kind !== safeRef.kind)) {
      return rejectInput();
    }
    ref = Object.freeze({ kind: safeRef.kind, id: safeRef.id, revision: safeRef.revision });
  }

  let currentRevision: number | undefined;
  if (values.hasCurrentRevision) {
    if (code !== "REVISION_CONFLICT" || !isSafeRevision(values.currentRevision)) {
      return rejectInput();
    }
    currentRevision = values.currentRevision;
  }

  let causeRef: string | undefined;
  if (values.hasCauseRef) {
    if (
      (code !== "CONTRACT_MISMATCH" && code !== "SECURITY_CLAIM_INVALID") ||
      !isSafeCauseRef(values.causeRef)
    ) {
      return rejectInput();
    }
    causeRef = values.causeRef;
  }

  const context: {
    kind?: string;
    ref?: ExactRef<string>;
    currentRevision?: number;
    causeRef?: string;
  } = {};
  if (kind !== undefined) {
    context.kind = kind;
  }
  if (ref !== undefined) {
    context.ref = ref;
  }
  if (currentRevision !== undefined) {
    context.currentRevision = currentRevision;
  }
  if (causeRef !== undefined) {
    context.causeRef = causeRef;
  }
  return makeError(code, context);
}
