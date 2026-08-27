import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import { createAdminError } from "./errors.js";

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

export function validateExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> {
  const result = decodeExactRefV1(input, expectedKind);
  if (result.status !== "ok") {
    return rejectInput();
  }
  return result.value;
}

export function canonicalExactRefBytes<K extends string>(ref: ExactRef<K>, expectedKind: K): Uint8Array {
  const result = encodeCanonicalExactRefV1(ref, expectedKind);
  if (result.status !== "ok") {
    return rejectInput();
  }
  return result.bytes;
}
