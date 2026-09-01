export type TokenCountQualityV1 = "exact" | "estimated";

export type TokenCountResultValueV1 = Readonly<{
  readonly tokens: number;
  readonly quality: TokenCountQualityV1;
  readonly tokenizerFingerprint: string;
}>;

export type TokenCountResultErrorCodeV1 =
  | "CONTEXT_PACK_INPUT_INVALID"
  | "TOKEN_COUNT_OVERFLOW";

export type TokenCountResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: TokenCountResultValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: TokenCountResultErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["tokens", "quality", "tokenizerFingerprint"] as const);
const QUALITIES = Object.freeze(["exact", "estimated"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "path",
  "callback",
  "execute",
  "grant",
  "messages",
  "toolDefinitions",
  "modelResolutionRef",
  "count",
] as const);
const MAX_SAFE = 9007199254740991;
const TEXT_ENCODER = new TextEncoder();

function invalid(): TokenCountResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTEXT_PACK_INPUT_INVALID" as const,
  });
}

function overflow(): TokenCountResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "TOKEN_COUNT_OVERFLOW" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isTokenCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_SAFE
  );
}

function isQuality(value: unknown): value is TokenCountQualityV1 {
  return typeof value === "string" && (QUALITIES as readonly string[]).includes(value);
}

function isFingerprint(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

export function validateTokenCountResultV1(input: unknown): TokenCountResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    const tokens = root.get("tokens");
    if (!isTokenCount(tokens)) return overflow();
    const quality = root.get("quality");
    if (!isQuality(quality)) return invalid();
    const tokenizerFingerprint = root.get("tokenizerFingerprint");
    if (!isFingerprint(tokenizerFingerprint)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ tokens, quality, tokenizerFingerprint }),
    });
  } catch {
    return invalid();
  }
}
