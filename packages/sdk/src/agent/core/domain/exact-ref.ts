import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";

function rejectExactRefInput(): never {
  const error = new Error("ADMIN_INPUT_INVALID") as Error & {
    readonly code: "ADMIN_INPUT_INVALID";
    readonly retry: "never";
    readonly recovery: "fix_input";
  };
  Object.defineProperty(error, "code", {
    configurable: false,
    enumerable: true,
    value: "ADMIN_INPUT_INVALID",
    writable: false,
  });
  Object.defineProperty(error, "retry", {
    configurable: false,
    enumerable: true,
    value: "never",
    writable: false,
  });
  Object.defineProperty(error, "recovery", {
    configurable: false,
    enumerable: true,
    value: "fix_input",
    writable: false,
  });
  Object.defineProperty(error, "stack", {
    configurable: false,
    enumerable: false,
    value: undefined,
    writable: false,
  });
  throw Object.freeze(error);
}

export function requireExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, expectedKind);
  if (decoded.status !== "ok") return rejectExactRefInput();
  return decoded.value;
}

export function requireCanonicalExactRefBytes<K extends string>(
  ref: ExactRef<K>,
  expectedKind: K,
): Uint8Array {
  const encoded = encodeCanonicalExactRefV1(ref, expectedKind);
  if (encoded.status !== "ok") return rejectExactRefInput();
  return encoded.bytes;
}
