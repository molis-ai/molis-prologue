const TEXT_ENCODER = new TextEncoder();
const MAX_SAFE_INTEGER = 9007199254740991;

export function canonicalSafeIntegerDecimalBytes(
  value: unknown,
): Uint8Array | undefined {
  if (typeof value !== "number") return undefined;
  if (!Number.isInteger(value) || !Number.isSafeInteger(value)) return undefined;
  if (Object.is(value, -0) || value < 0 || value > MAX_SAFE_INTEGER) return undefined;
  return TEXT_ENCODER.encode(String(value));
}
