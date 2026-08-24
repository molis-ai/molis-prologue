import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../kernel/core/index.js";
import type { ExactRef } from "../kernel/identity.js";
import { createRuntimeHostError } from "../kernel/runtime-error.js";
import { sha256Digest } from "../kernel/sha256.js";

export type HostPhysicalCapabilityBindingV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sourceVersion: "host-physical-capability-v1";
  readonly sourceRef: ExactRef<"authorized-root">;
  readonly contentDigest: `sha256:${string}`;
}>;

export interface HostPhysicalCapabilitySourceV1 {
  current(): HostPhysicalCapabilityBindingV1;
}

const INPUT_KEYS = Object.freeze(["schemaVersion", "selectedAuthorizedRoot"] as const);
const SOURCE_VERSION = "host-physical-capability-v1" as const;
const TAG = "prologue-host-physical-capability-v1\0";
const FILE_READ = "proven";
const FILE_WRITE = "closed";
const SANDBOX_OS_ADAPTER = "none";
const NETWORK_SEND = "closed";
const PROCESS_EXEC = "none";
const TEXT_ENCODER = new TextEncoder();

function rejectInput(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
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
      if (
        descriptor === undefined ||
        !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
        typeof descriptor.get === "function" ||
        typeof descriptor.set === "function" ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isSchemaVersion1(value: unknown): value is 1 {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value === 1;
}

function copyAuthorizedRoot(ref: ExactRef<"authorized-root">): ExactRef<"authorized-root"> {
  return Object.freeze({
    kind: "authorized-root" as const,
    id: ref.id,
    revision: ref.revision,
  });
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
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

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

function frame(bytes: Uint8Array): Uint8Array {
  return concat([u32(bytes.byteLength), bytes]);
}

function text(value: string): Uint8Array {
  return frame(TEXT_ENCODER.encode(value));
}

function encodePreimage(root: ExactRef<"authorized-root">): Uint8Array {
  const encodedRoot = encodeCanonicalExactRefV1(root, "authorized-root");
  if (encodedRoot.status !== "ok") {
    return rejectInput();
  }
  return concat([
    TEXT_ENCODER.encode(TAG),
    u32(1),
    text(SOURCE_VERSION),
    frame(encodedRoot.bytes),
    text(FILE_READ),
    text(FILE_WRITE),
    text(SANDBOX_OS_ADAPTER),
    u32(0),
    text(NETWORK_SEND),
    text(PROCESS_EXEC),
  ]);
}

export function createHostPhysicalCapabilitySourceV1(input: unknown): HostPhysicalCapabilitySourceV1 {
  const values = readExactDataValues(input, INPUT_KEYS);
  if (!values) {
    return rejectInput();
  }
  const schemaVersion = values[0];
  const selectedAuthorizedRoot = values[1];
  if (!isSchemaVersion1(schemaVersion)) {
    return rejectInput();
  }
  const decoded = decodeExactRefV1(selectedAuthorizedRoot, "authorized-root");
  if (decoded.status !== "ok") {
    return rejectInput();
  }
  const selected = copyAuthorizedRoot(decoded.value);
  let contentDigest: `sha256:${string}`;
  try {
    contentDigest = sha256Digest(encodePreimage(selected));
  } catch {
    return rejectInput();
  }
  const source: HostPhysicalCapabilitySourceV1 = {
    current() {
      return Object.freeze({
        schemaVersion: 1,
        sourceVersion: SOURCE_VERSION,
        sourceRef: copyAuthorizedRoot(selected),
        contentDigest,
      });
    },
  };
  return Object.freeze(source);
}
