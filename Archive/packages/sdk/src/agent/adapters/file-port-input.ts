import { requireExactRef } from "../core/domain/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { fingerprintPolicyTarget } from "../../policy/core/index.js";
import type {
  FileGrepQuery,
  FileNameQuery,
  FilePageCursor,
  FindFilesInput,
  GrepFilesInput,
  ListFilesInput,
  ReadTextInput,
} from "../core/ports/file-port.js";

const NUMERIC_INDEX = /^(?:0|[1-9][0-9]*)$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const CURSOR_TOKEN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,511}$/;
const CONTROL_PATTERN = /\p{Cc}/u;
const TEXT_ENCODER = new TextEncoder();

const LIST_REQUIRED = Object.freeze([
  "schemaVersion",
  "rootRef",
  "relativeSegments",
  "targetFingerprint",
  "policyReceiptRef",
  "sandboxLeaseRef",
  "limit",
  "byteBudget",
  "cursor",
] as const);
const FIND_REQUIRED = Object.freeze([
  "schemaVersion",
  "rootRef",
  "relativeSegments",
  "targetFingerprint",
  "policyReceiptRef",
  "sandboxLeaseRef",
  "query",
  "limit",
  "byteBudget",
  "cursor",
] as const);
const READ_REQUIRED = Object.freeze([
  "schemaVersion",
  "rootRef",
  "relativeSegments",
  "targetFingerprint",
  "policyReceiptRef",
  "sandboxLeaseRef",
  "byteBudget",
] as const);

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const byteLength = utf8Length(value);
  return byteLength >= minimum && byteLength <= maximum;
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isBoundInteger(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "string"
    ? false
    : typeof input === "number"
    && Number.isInteger(input)
    && !Object.is(input, -0)
    && input >= minimum
    && input <= maximum;
}

function validSegment(value: unknown): value is string {
  return typeof value === "string"
    && !hasUnpairedSurrogate(value)
    && hasUtf8Length(value, 1, 255)
    && value !== "."
    && value !== ".."
    && !value.includes("/")
    && !value.includes("\\")
    && !CONTROL_PATTERN.test(value)
    && value.normalize("NFC") === value;
}

function validQueryPattern(value: unknown): value is string {
  return typeof value === "string"
    && !hasUnpairedSurrogate(value)
    && hasUtf8Length(value, 1, 256)
    && !CONTROL_PATTERN.test(value)
    && value.normalize("NFC") === value;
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

function readExactOrOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): Readonly<{ values: ReadonlyMap<string, unknown> }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    const allowed = [...required, ...optional];
    if (
      ownKeys.length < required.length ||
      ownKeys.length > allowed.length ||
      ownKeys.some((key) => typeof key !== "string" || !allowed.includes(key)) ||
      required.some((key) => !ownKeys.includes(key))
    ) {
      return undefined;
    }
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return Object.freeze({ values });
  } catch {
    return undefined;
  }
}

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

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  try {
    const ref = requireExactRef(input, kind);
    return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
  } catch {
    return undefined;
  }
}

function copySegments(input: unknown, minimum: number): readonly string[] | undefined {
  const values = readExactArray(input);
  if (!values || values.length < minimum || values.length > 256) return undefined;
  let total = 0;
  const segments: string[] = [];
  for (const value of values) {
    if (!validSegment(value)) return undefined;
    total += utf8Length(value);
    if (total > 4096) return undefined;
    segments.push(value);
  }
  return Object.freeze(segments);
}

function copyCursor(input: unknown): FilePageCursor | null | undefined {
  if (input === null) return null;
  const values = readExact(input, ["schemaVersion", "token"]);
  const token = values?.[1];
  if (
    !values ||
    values[0] !== 1 ||
    typeof token !== "string" ||
    hasUnpairedSurrogate(token) ||
    !hasUtf8Length(token, 1, 512) ||
    !CURSOR_TOKEN_PATTERN.test(token)
  ) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1 as const, token });
}

function copyQuery(input: unknown): FileNameQuery | undefined {
  const values = readExact(input, ["grammar", "pattern"]);
  if (!values || values[0] !== "literal-utf8-v1" || !validQueryPattern(values[1])) {
    return undefined;
  }
  return Object.freeze({ grammar: "literal-utf8-v1" as const, pattern: values[1] });
}

function copyExpectedFingerprint(
  segments: readonly string[],
  value: unknown,
  present: boolean,
): `sha256:${string}` | undefined | false {
  if (!present) return undefined;
  if (segments.length < 1 || !isDigest(value)) return false;
  return value;
}

function matchingTargetFingerprint(
  rootRef: ExactRef<"authorized-root">,
  relativeSegments: readonly string[],
  claimed: unknown,
): `sha256:${string}` | undefined {
  if (!isDigest(claimed)) return undefined;
  try {
    const computed = fingerprintPolicyTarget({
      kind: "path",
      rootRef,
      relativeSegments,
    });
    return computed === claimed ? computed : undefined;
  } catch {
    return undefined;
  }
}

function parsePagedInput(
  input: unknown,
  required: readonly string[],
  withQuery: boolean,
  limitMax: number,
  budgetMax: number,
  minimumSegments: number,
): ListFilesInput | FindFilesInput | undefined {
  try {
    const parsed = readExactOrOptional(input, required, ["expectedFingerprint"]);
    if (!parsed) return undefined;
    const schemaVersion = parsed.values.get("schemaVersion");
    const rootRef = copyExactRef(parsed.values.get("rootRef"), "authorized-root");
    const relativeSegments = copySegments(parsed.values.get("relativeSegments"), minimumSegments);
    const policyReceiptRef = copyExactRef(parsed.values.get("policyReceiptRef"), "policy-receipt");
    const sandboxLeaseRef = copyExactRef(parsed.values.get("sandboxLeaseRef"), "sandbox-lease");
    const limit = parsed.values.get("limit");
    const byteBudget = parsed.values.get("byteBudget");
    const cursor = copyCursor(parsed.values.get("cursor"));
    const query = withQuery ? copyQuery(parsed.values.get("query")) : undefined;
    if (
      schemaVersion !== 1 ||
      !rootRef ||
      !relativeSegments ||
      !policyReceiptRef ||
      !sandboxLeaseRef ||
      !isBoundInteger(limit, 1, limitMax) ||
      !isBoundInteger(byteBudget, 1, budgetMax) ||
      cursor === undefined ||
      (withQuery && !query)
    ) {
      return undefined;
    }
    const targetFingerprint = matchingTargetFingerprint(
      rootRef,
      relativeSegments,
      parsed.values.get("targetFingerprint"),
    );
    if (!targetFingerprint) return undefined;
    const expected = copyExpectedFingerprint(
      relativeSegments,
      parsed.values.get("expectedFingerprint"),
      parsed.values.has("expectedFingerprint"),
    );
    if (expected === false) return undefined;
    const base = Object.freeze({
      schemaVersion: 1 as const,
      rootRef,
      relativeSegments,
      targetFingerprint,
      policyReceiptRef,
      sandboxLeaseRef,
      limit,
      byteBudget,
      cursor,
      ...(expected ? { expectedFingerprint: expected } : {}),
    });
    return withQuery && query ? Object.freeze({ ...base, query }) : base;
  } catch {
    return undefined;
  }
}

export function parseListFilesInput(input: unknown): ListFilesInput | undefined {
  return parsePagedInput(input, LIST_REQUIRED, false, 256, 65_536, 0) as ListFilesInput | undefined;
}

export function parseFindFilesInput(input: unknown): FindFilesInput | undefined {
  return parsePagedInput(input, FIND_REQUIRED, true, 200, 8_388_608, 0) as FindFilesInput | undefined;
}

export function parseGrepFilesInput(input: unknown): GrepFilesInput | undefined {
  return parsePagedInput(input, FIND_REQUIRED, true, 200, 8_388_608, 0) as GrepFilesInput | undefined;
}

export function parseReadTextInput(input: unknown): ReadTextInput | undefined {
  try {
    const parsed = readExactOrOptional(input, READ_REQUIRED, ["expectedFingerprint"]);
    if (!parsed) return undefined;
    const rootRef = copyExactRef(parsed.values.get("rootRef"), "authorized-root");
    const relativeSegments = copySegments(parsed.values.get("relativeSegments"), 1);
    const policyReceiptRef = copyExactRef(parsed.values.get("policyReceiptRef"), "policy-receipt");
    const sandboxLeaseRef = copyExactRef(parsed.values.get("sandboxLeaseRef"), "sandbox-lease");
    const byteBudget = parsed.values.get("byteBudget");
    if (
      parsed.values.get("schemaVersion") !== 1 ||
      !rootRef ||
      !relativeSegments ||
      !policyReceiptRef ||
      !sandboxLeaseRef ||
      !isBoundInteger(byteBudget, 1, 1_048_576)
    ) {
      return undefined;
    }
    const targetFingerprint = matchingTargetFingerprint(
      rootRef,
      relativeSegments,
      parsed.values.get("targetFingerprint"),
    );
    if (!targetFingerprint) return undefined;
    const expected = copyExpectedFingerprint(
      relativeSegments,
      parsed.values.get("expectedFingerprint"),
      parsed.values.has("expectedFingerprint"),
    );
    if (expected === false) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      rootRef,
      relativeSegments,
      targetFingerprint,
      policyReceiptRef,
      sandboxLeaseRef,
      byteBudget,
      ...(expected ? { expectedFingerprint: expected } : {}),
    });
  } catch {
    return undefined;
  }
}

export type { FileGrepQuery };
