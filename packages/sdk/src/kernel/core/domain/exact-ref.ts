import type { ExactRef } from "../../identity.js";

export type DecodeExactRefResultV1<K extends string> =
  | Readonly<{ readonly status: "ok"; readonly value: ExactRef<K> }>
  | Readonly<{ readonly status: "invalid" }>;

export type EncodeCanonicalExactRefResultV1 =
  | Readonly<{ readonly status: "ok"; readonly bytes: Uint8Array }>
  | Readonly<{ readonly status: "invalid" }>;

type ExactRefValues = Readonly<{
  readonly kind: unknown;
  readonly id: unknown;
  readonly revision: unknown;
}>;

const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const PREIMAGE_TAG = "prologue-exact-ref-v1\0";
const PREIMAGE_TAG_BYTES = TEXT_ENCODER.encode(PREIMAGE_TAG);
const INVALID_RESULT = Object.freeze({ status: "invalid" as const });
const INTRINSIC_UINT8_ARRAY = Uint8Array;
const INTRINSIC_APPLY = Reflect.apply;
const INTRINSIC_GET_PROTOTYPE_OF = Object.getPrototypeOf;
const INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR = Object.getOwnPropertyDescriptor;
const TYPED_ARRAY_PROTOTYPE = INTRINSIC_GET_PROTOTYPE_OF(Uint8Array.prototype) as object;
const TYPED_ARRAY_BUFFER_GETTER = INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR(
  TYPED_ARRAY_PROTOTYPE,
  "buffer",
)?.get;
const TYPED_ARRAY_BYTE_LENGTH_GETTER = INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR(
  TYPED_ARRAY_PROTOTYPE,
  "byteLength",
)?.get;
const TYPED_ARRAY_SET = Uint8Array.prototype.set;
const ARRAY_BUFFER_PROTOTYPE = ArrayBuffer.prototype;
const ARRAY_BUFFER_BYTE_LENGTH_GETTER = INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR(
  ARRAY_BUFFER_PROTOTYPE,
  "byteLength",
)?.get;
const ARRAY_BUFFER_RESIZABLE_GETTER = INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR(
  ARRAY_BUFFER_PROTOTYPE,
  "resizable",
)?.get;

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isExactKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && KIND_PATTERN.test(value);
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && ID_PATTERN.test(value);
}

function isExactRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function readExactRefValues(input: unknown): ExactRefValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== REF_KEYS.length) {
      return undefined;
    }
    for (const key of keys) {
      if (
        typeof key !== "string" ||
        (key !== "kind" && key !== "id" && key !== "revision")
      ) {
        return undefined;
      }
    }

    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      !kind || !("value" in kind) || kind.enumerable !== true ||
      !id || !("value" in id) || id.enumerable !== true ||
      !revision || !("value" in revision) || revision.enumerable !== true
    ) {
      return undefined;
    }
    return Object.freeze({ kind: kind.value, id: id.value, revision: revision.value });
  } catch {
    return undefined;
  }
}

function copyBytes(input: unknown): Uint8Array | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (!TYPED_ARRAY_BUFFER_GETTER || !TYPED_ARRAY_BYTE_LENGTH_GETTER ||
      !ARRAY_BUFFER_BYTE_LENGTH_GETTER) {
      return undefined;
    }
    const buffer = INTRINSIC_APPLY(TYPED_ARRAY_BUFFER_GETTER, input, []) as unknown;
    const byteLength = INTRINSIC_APPLY(TYPED_ARRAY_BYTE_LENGTH_GETTER, input, []) as unknown;
    if (INTRINSIC_GET_PROTOTYPE_OF(input) !== Uint8Array.prototype ||
      INTRINSIC_GET_OWN_PROPERTY_DESCRIPTOR(input, "buffer") !== undefined ||
      typeof buffer !== "object" || buffer === null ||
      INTRINSIC_GET_PROTOTYPE_OF(buffer) !== ARRAY_BUFFER_PROTOTYPE ||
      typeof byteLength !== "number") {
      return undefined;
    }
    const bufferByteLength = INTRINSIC_APPLY(ARRAY_BUFFER_BYTE_LENGTH_GETTER, buffer, []) as unknown;
    const resizable = ARRAY_BUFFER_RESIZABLE_GETTER
      ? INTRINSIC_APPLY(ARRAY_BUFFER_RESIZABLE_GETTER, buffer, []) as unknown
      : false;
    if (typeof bufferByteLength !== "number" || resizable !== false) {
      return undefined;
    }
    // Constructing even a zero-length view performs the intrinsic detached-buffer check.
    new INTRINSIC_UINT8_ARRAY(buffer as ArrayBuffer, 0, 0);
    const output = new INTRINSIC_UINT8_ARRAY(byteLength);
    INTRINSIC_APPLY(TYPED_ARRAY_SET, output, [input]);
    return output;
  } catch {
    return undefined;
  }
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function startsWithBytes(source: Uint8Array, prefix: Uint8Array): boolean {
  if (source.byteLength < prefix.byteLength) {
    return false;
  }
  for (let index = 0; index < prefix.byteLength; index += 1) {
    if (source[index] !== prefix[index]) {
      return false;
    }
  }
  return true;
}

export function decodeExactRefV1<K extends string>(
  input: unknown,
  expectedKind: K,
): DecodeExactRefResultV1<K> {
  if (!isExactKind(expectedKind)) {
    return INVALID_RESULT;
  }

  const values = readExactRefValues(input);
  if (
    !values ||
    values.kind !== expectedKind ||
    !isExactId(values.id) ||
    !isExactRevision(values.revision)
  ) {
    return INVALID_RESULT;
  }

  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ kind: expectedKind, id: values.id, revision: values.revision }),
  });
}

export function encodeCanonicalExactRefV1<K extends string>(
  input: unknown,
  expectedKind: K,
): EncodeCanonicalExactRefResultV1 {
  const decoded = decodeExactRefV1(input, expectedKind);
  if (decoded.status !== "ok") {
    return INVALID_RESULT;
  }
  const ref = decoded.value;
  const preimage = PREIMAGE_TAG +
    `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`;
  return Object.freeze({ status: "ok" as const, bytes: TEXT_ENCODER.encode(preimage) });
}

export function decodeCanonicalExactRefBytesV1<K extends string>(
  input: unknown,
  expectedKind: K,
): DecodeExactRefResultV1<K> {
  const bytes = copyBytes(input);
  if (!bytes || !startsWithBytes(bytes, PREIMAGE_TAG_BYTES)) {
    return INVALID_RESULT;
  }

  let parsed: unknown;
  try {
    const json = TEXT_DECODER.decode(bytes.subarray(PREIMAGE_TAG_BYTES.byteLength));
    parsed = JSON.parse(json) as unknown;
  } catch {
    return INVALID_RESULT;
  }

  const decoded = decodeExactRefV1(parsed, expectedKind);
  if (decoded.status !== "ok") {
    return INVALID_RESULT;
  }
  const encoded = encodeCanonicalExactRefV1(decoded.value, expectedKind);
  if (encoded.status !== "ok" || !bytesEqual(bytes, encoded.bytes)) {
    return INVALID_RESULT;
  }
  return decoded;
}
