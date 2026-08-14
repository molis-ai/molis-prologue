import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  InspectRootInputV1,
  ReauthorizeRootInputV1,
  RequestRootGrantInputV1,
  RevokeRootInputV1,
  RootCapability,
  RootPurpose,
} from "./authorized-root-port.js";

const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const NUMERIC_INDEX = /^(?:0|[1-9][0-9]*)$/;

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= minimum && byteLength <= maximum;
}

function isIdempotencyKey(input: unknown): input is string {
  return typeof input === "string" && hasUtf8Length(input, 1, 256) && IDEMPOTENCY_PATTERN.test(input);
}

function isRevision(input: unknown): input is number {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 2_147_483_647;
}

function isCapability(input: unknown): input is RootCapability {
  return input === "read" || input === "write" || input === "execute";
}

function copyPurpose(input: unknown): RootPurpose | undefined {
  return input === "agent-workspace" || input === "read-context" ? input : undefined;
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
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
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

// Length and index values come only from own data descriptors. A legal Array
// Proxy whose get trap throws must still parse; do not perform a property get
// for length or an index.
function readExactArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      !Number.isInteger(lengthDescriptor.value) ||
      (lengthDescriptor.value as number) < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") return undefined;
      if (ownKey === "length") continue;
      if (!NUMERIC_INDEX.test(ownKey)) return undefined;
      const index = Number(ownKey);
      if (index < 0 || index >= length) return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function copyCapabilities(input: unknown, purpose: RootPurpose): readonly RootCapability[] | undefined {
  const values = readExactArray(input);
  if (!values || !values.every(isCapability)) return undefined;
  const joined = values.join("\0");
  const valid = purpose === "read-context"
    ? joined === "read"
    : joined === "read" || joined === "read\0write" || joined === "read\0write\0execute";
  return valid ? Object.freeze(values.slice() as RootCapability[]) : undefined;
}

function copyRootRef(input: unknown): ExactRef<"authorized-root"> | undefined {
  try {
    const ref = validateExactRef(input, "authorized-root");
    return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
  } catch {
    return undefined;
  }
}

function parseRequestFields(
  values: readonly unknown[] | undefined,
): Readonly<{
  purpose: RootPurpose;
  capabilities: readonly RootCapability[];
  idempotencyKey: string;
}> | undefined {
  const purpose = values ? copyPurpose(values[1]) : undefined;
  const capabilities = purpose && values ? copyCapabilities(values[2], purpose) : undefined;
  const idempotencyKey = values?.[3];
  if (!values || values[0] !== 1 || !purpose || !capabilities || !isIdempotencyKey(idempotencyKey)) {
    return undefined;
  }
  return Object.freeze({ purpose, capabilities, idempotencyKey });
}

export function parseRequestRootGrantInputV1(input: unknown): RequestRootGrantInputV1 | undefined {
  try {
    const fields = parseRequestFields(
      readExact(input, ["schemaVersion", "purpose", "capabilities", "idempotencyKey"]),
    );
    if (!fields) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      purpose: fields.purpose,
      capabilities: fields.capabilities,
      idempotencyKey: fields.idempotencyKey,
    });
  } catch {
    return undefined;
  }
}

export function parseReauthorizeRootInputV1(input: unknown): ReauthorizeRootInputV1 | undefined {
  try {
    const values = readExact(input, [
      "schemaVersion",
      "purpose",
      "capabilities",
      "idempotencyKey",
      "rootRef",
      "expectedRevision",
    ]);
    const fields = parseRequestFields(values);
    const rootRef = values ? copyRootRef(values[4]) : undefined;
    const expectedRevision = values?.[5];
    if (!fields || !rootRef || !isRevision(expectedRevision) || expectedRevision !== rootRef.revision) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      purpose: fields.purpose,
      capabilities: fields.capabilities,
      idempotencyKey: fields.idempotencyKey,
      rootRef,
      expectedRevision,
    });
  } catch {
    return undefined;
  }
}

export function parseInspectRootInputV1(input: unknown): InspectRootInputV1 | undefined {
  try {
    const values = readExact(input, ["schemaVersion", "rootRef"]);
    const rootRef = values ? copyRootRef(values[1]) : undefined;
    if (!values || values[0] !== 1 || !rootRef) return undefined;
    return Object.freeze({ schemaVersion: 1 as const, rootRef });
  } catch {
    return undefined;
  }
}

export function parseRevokeRootInputV1(input: unknown): RevokeRootInputV1 | undefined {
  try {
    const values = readExact(input, ["schemaVersion", "rootRef", "expectedRevision", "idempotencyKey"]);
    const rootRef = values ? copyRootRef(values[1]) : undefined;
    const expectedRevision = values?.[2];
    const idempotencyKey = values?.[3];
    if (
      !values || values[0] !== 1 || !rootRef || !isRevision(expectedRevision) ||
      expectedRevision !== rootRef.revision || !isIdempotencyKey(idempotencyKey)
    ) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      rootRef,
      expectedRevision,
      idempotencyKey,
    });
  } catch {
    return undefined;
  }
}
