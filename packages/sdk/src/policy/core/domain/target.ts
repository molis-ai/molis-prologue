import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createPolicyDomainError, type PolicyDomainErrorReason } from "./policy.js";

export type PolicyTarget =
  | Readonly<{
      readonly kind: "path";
      readonly rootRef: ExactRef<"authorized-root">;
      readonly relativeSegments: readonly string[];
    }>
  | Readonly<{
      readonly kind: "process";
      readonly executableBasename: string;
      readonly argv: readonly string[];
    }>
  | Readonly<{ readonly kind: "network"; readonly origin: string }>
  | Readonly<{ readonly kind: "tool"; readonly toolRef: ExactRef<"tool"> }>;

export type PolicyPatternAtom =
  | Readonly<{ readonly kind: "literal"; readonly value: string }>
  | Readonly<{ readonly kind: "one" }>
  | Readonly<{ readonly kind: "rest" }>;

export type PolicyRefSelector<K extends string> =
  | Readonly<{ readonly kind: "exact"; readonly ref: ExactRef<K> }>
  | Readonly<{ readonly kind: "any" }>;

export type PolicyTextSelector =
  | Readonly<{ readonly kind: "exact"; readonly value: string }>
  | Readonly<{ readonly kind: "any" }>;

export type PolicyTargetPattern =
  | Readonly<{
      readonly kind: "path";
      readonly root: PolicyRefSelector<"authorized-root">;
      readonly relativeSegments: readonly PolicyPatternAtom[];
    }>
  | Readonly<{
      readonly kind: "process";
      readonly executable: PolicyTextSelector;
      readonly argv: readonly PolicyPatternAtom[];
    }>
  | Readonly<{ readonly kind: "network"; readonly origin: PolicyTextSelector }>
  | Readonly<{ readonly kind: "tool"; readonly tool: PolicyRefSelector<"tool"> }>;

const TEXT_ENCODER = new TextEncoder();
const EXECUTABLE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const CONTROL_PATTERN = /\p{Cc}/u;
const TARGET_PREFIX = "prologue-policy-target-v1\0";
const PATTERN_PREFIX = "prologue-policy-target-pattern-v1\0";

function invalid(reasonCode: PolicyDomainErrorReason): never {
  throw createPolicyDomainError({ reasonCode });
}

function readDataRecord(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    const result = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      result.set(key, descriptor.value);
    }
    return result;
  } catch {
    return undefined;
  }
}

function hasExactKeys(record: ReadonlyMap<string, unknown>, keys: readonly string[]): boolean {
  if (record.size !== keys.length) return false;
  for (const key of keys) if (!record.has(key)) return false;
  return true;
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (!lengthDescriptor || !("value" in lengthDescriptor) || !Number.isSafeInteger(lengthDescriptor.value)) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1 || !keys.includes("length")) return undefined;
    const result: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      result.push(descriptor.value);
    }
    return result;
  } catch {
    return undefined;
  }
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function validUnicode(value: unknown, minimum: number, maximum: number): value is string {
  return typeof value === "string"
    && !hasUnpairedSurrogate(value)
    && utf8Length(value) >= minimum
    && utf8Length(value) <= maximum;
}

function validPathSegment(value: unknown): value is string {
  return validUnicode(value, 1, 255)
    && value !== "."
    && value !== ".."
    && !value.includes("/")
    && !value.includes("\\")
    && !CONTROL_PATTERN.test(value)
    && value.normalize("NFC") === value;
}

function validArg(value: unknown): value is string {
  return validUnicode(value, 0, 4096) && !CONTROL_PATTERN.test(value);
}

function validExecutable(value: unknown): value is string {
  return validUnicode(value, 1, 128) && EXECUTABLE_PATTERN.test(value);
}

function validOrigin(value: unknown): value is string {
  if (!validUnicode(value, 1, 512) || CONTROL_PATTERN.test(value)) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "http:" || parsed.protocol === "https:")
      && parsed.origin === value
      && parsed.username === ""
      && parsed.password === ""
      && parsed.pathname === "/"
      && parsed.search === ""
      && parsed.hash === ""
      && parsed.hostname !== "";
  } catch {
    return false;
  }
}

function exactRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid("invalid_value");
  return decoded.value;
}

function frozenStrings(
  input: unknown,
  maximumItems: number,
  maximumTotalBytes: number,
  validator: (value: unknown) => value is string,
): readonly string[] {
  const values = readDenseArray(input);
  if (!values) return invalid("invalid_shape");
  if (values.length > maximumItems) return invalid("invalid_value");
  let totalBytes = 0;
  const result: string[] = [];
  for (const value of values) {
    if (!validator(value)) return invalid("noncanonical_target");
    totalBytes += utf8Length(value);
    if (totalBytes > maximumTotalBytes) return invalid("invalid_value");
    result.push(value);
  }
  return Object.freeze(result);
}

function refSelector<K extends string>(input: unknown, refKind: K): PolicyRefSelector<K> {
  const record = readDataRecord(input);
  if (!record || !record.has("kind")) return invalid("invalid_shape");
  const kind = record.get("kind");
  if (kind === "any") {
    if (!hasExactKeys(record, ["kind"])) return invalid("invalid_shape");
    return Object.freeze({ kind });
  }
  if (kind === "exact") {
    if (!hasExactKeys(record, ["kind", "ref"])) return invalid("invalid_shape");
    return Object.freeze({ kind, ref: exactRef(record.get("ref"), refKind) });
  }
  return invalid("invalid_value");
}

function textSelector(
  input: unknown,
  validator: (value: unknown) => value is string,
): PolicyTextSelector {
  const record = readDataRecord(input);
  if (!record || !record.has("kind")) return invalid("invalid_shape");
  const kind = record.get("kind");
  if (kind === "any") {
    if (!hasExactKeys(record, ["kind"])) return invalid("invalid_shape");
    return Object.freeze({ kind });
  }
  if (kind === "exact") {
    if (!hasExactKeys(record, ["kind", "value"])) return invalid("invalid_shape");
    const value = record.get("value");
    if (!validator(value)) return invalid("noncanonical_target");
    return Object.freeze({ kind, value });
  }
  return invalid("invalid_value");
}

function patternAtoms(
  input: unknown,
  maximumItems: number,
  maximumTotalLiteralBytes: number,
  literalValidator: (value: unknown) => value is string,
): readonly PolicyPatternAtom[] {
  const values = readDenseArray(input);
  if (!values) return invalid("invalid_shape");
  if (values.length > maximumItems) return invalid("invalid_value");
  let restSeen = false;
  let totalBytes = 0;
  const result: PolicyPatternAtom[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const record = readDataRecord(values[index]);
    if (!record || !record.has("kind")) return invalid("invalid_shape");
    const kind = record.get("kind");
    if (kind === "literal") {
      if (!hasExactKeys(record, ["kind", "value"])) return invalid("invalid_shape");
      const value = record.get("value");
      if (!literalValidator(value)) return invalid("noncanonical_target");
      totalBytes += utf8Length(value);
      if (totalBytes > maximumTotalLiteralBytes) return invalid("invalid_value");
      result.push(Object.freeze({ kind, value }));
    } else if (kind === "one") {
      if (!hasExactKeys(record, ["kind"])) return invalid("invalid_shape");
      result.push(Object.freeze({ kind }));
    } else if (kind === "rest") {
      if (!hasExactKeys(record, ["kind"])) return invalid("invalid_shape");
      if (restSeen || index !== values.length - 1) return invalid("invalid_value");
      restSeen = true;
      result.push(Object.freeze({ kind }));
    } else {
      return invalid("invalid_value");
    }
  }
  return Object.freeze(result);
}

export function canonicalizePolicyTarget(input: unknown): PolicyTarget {
  const record = readDataRecord(input);
  if (!record || !record.has("kind")) return invalid("invalid_shape");
  const kind = record.get("kind");
  switch (kind) {
    case "path": {
      if (!hasExactKeys(record, ["kind", "rootRef", "relativeSegments"])) return invalid("invalid_shape");
      const rootRef = exactRef(record.get("rootRef"), "authorized-root");
      const relativeSegments = frozenStrings(record.get("relativeSegments"), 256, 4096, validPathSegment);
      return Object.freeze({ kind, rootRef, relativeSegments });
    }
    case "process": {
      if (!hasExactKeys(record, ["kind", "executableBasename", "argv"])) return invalid("invalid_shape");
      const executableBasename = record.get("executableBasename");
      if (!validExecutable(executableBasename)) return invalid("noncanonical_target");
      const argv = frozenStrings(record.get("argv"), 64, 32768, validArg);
      return Object.freeze({ kind, executableBasename, argv });
    }
    case "network": {
      if (!hasExactKeys(record, ["kind", "origin"])) return invalid("invalid_shape");
      const origin = record.get("origin");
      if (!validOrigin(origin)) return invalid("noncanonical_target");
      return Object.freeze({ kind, origin });
    }
    case "tool": {
      if (!hasExactKeys(record, ["kind", "toolRef"])) return invalid("invalid_shape");
      return Object.freeze({ kind, toolRef: exactRef(record.get("toolRef"), "tool") });
    }
    default:
      return invalid("invalid_value");
  }
}

export function canonicalizePolicyTargetPattern(input: unknown): PolicyTargetPattern {
  const record = readDataRecord(input);
  if (!record || !record.has("kind")) return invalid("invalid_shape");
  const kind = record.get("kind");
  switch (kind) {
    case "path": {
      if (!hasExactKeys(record, ["kind", "root", "relativeSegments"])) return invalid("invalid_shape");
      const root = refSelector(record.get("root"), "authorized-root");
      const relativeSegments = patternAtoms(record.get("relativeSegments"), 256, 4096, validPathSegment);
      return Object.freeze({ kind, root, relativeSegments });
    }
    case "process": {
      if (!hasExactKeys(record, ["kind", "executable", "argv"])) return invalid("invalid_shape");
      const executable = textSelector(record.get("executable"), validExecutable);
      const argv = patternAtoms(record.get("argv"), 64, 32768, validArg);
      return Object.freeze({ kind, executable, argv });
    }
    case "network": {
      if (!hasExactKeys(record, ["kind", "origin"])) return invalid("invalid_shape");
      return Object.freeze({ kind, origin: textSelector(record.get("origin"), validOrigin) });
    }
    case "tool": {
      if (!hasExactKeys(record, ["kind", "tool"])) return invalid("invalid_shape");
      return Object.freeze({ kind, tool: refSelector(record.get("tool"), "tool") });
    }
    default:
      return invalid("invalid_value");
  }
}

function refJson(ref: ExactRef<string>): string {
  return `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`;
}

function refSelectorJson(selector: PolicyRefSelector<string>): string {
  return selector.kind === "any"
    ? "{\"kind\":\"any\"}"
    : `{"kind":"exact","ref":${refJson(selector.ref)}}`;
}

function textSelectorJson(selector: PolicyTextSelector): string {
  return selector.kind === "any"
    ? "{\"kind\":\"any\"}"
    : `{"kind":"exact","value":${JSON.stringify(selector.value)}}`;
}

function atomJson(atom: PolicyPatternAtom): string {
  return atom.kind === "literal"
    ? `{"kind":"literal","value":${JSON.stringify(atom.value)}}`
    : `{"kind":${JSON.stringify(atom.kind)}}`;
}

function atomsJson(atoms: readonly PolicyPatternAtom[]): string {
  return `[${atoms.map(atomJson).join(",")}]`;
}

function targetJson(target: PolicyTarget): string {
  switch (target.kind) {
    case "path":
      return `{"kind":"path","rootRef":${refJson(target.rootRef)},"relativeSegments":${JSON.stringify(target.relativeSegments)}}`;
    case "process":
      return `{"kind":"process","executableBasename":${JSON.stringify(target.executableBasename)},"argv":${JSON.stringify(target.argv)}}`;
    case "network":
      return `{"kind":"network","origin":${JSON.stringify(target.origin)}}`;
    case "tool":
      return `{"kind":"tool","toolRef":${refJson(target.toolRef)}}`;
  }
}

function patternJson(pattern: PolicyTargetPattern): string {
  switch (pattern.kind) {
    case "path":
      return `{"kind":"path","root":${refSelectorJson(pattern.root)},"relativeSegments":${atomsJson(pattern.relativeSegments)}}`;
    case "process":
      return `{"kind":"process","executable":${textSelectorJson(pattern.executable)},"argv":${atomsJson(pattern.argv)}}`;
    case "network":
      return `{"kind":"network","origin":${textSelectorJson(pattern.origin)}}`;
    case "tool":
      return `{"kind":"tool","tool":${refSelectorJson(pattern.tool)}}`;
  }
}

export function canonicalPolicyTargetBytes(input: PolicyTarget): Uint8Array {
  const target = canonicalizePolicyTarget(input);
  return TEXT_ENCODER.encode(TARGET_PREFIX + targetJson(target));
}

export function canonicalPolicyTargetPatternBytes(input: PolicyTargetPattern): Uint8Array {
  const pattern = canonicalizePolicyTargetPattern(input);
  return TEXT_ENCODER.encode(PATTERN_PREFIX + patternJson(pattern));
}

export function fingerprintPolicyTarget(input: PolicyTarget): `sha256:${string}` {
  return sha256Digest(canonicalPolicyTargetBytes(input));
}
