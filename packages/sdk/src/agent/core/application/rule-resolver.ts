import { classifyContextRuleModeV1 } from "../domain/rule-mode.js";
import { requireExactRef, requireCanonicalExactRefBytes } from "../domain/exact-ref.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ContextRuleExactRefV1 = Readonly<{
  readonly kind: "context-rule";
  readonly id: string;
  readonly revision: number;
}>;

export type ContextRuleModeV1 = "always" | "auto" | "glob" | "manual";

export type ContextRuleSnapshotV1 = Readonly<{
  readonly ref: ContextRuleExactRefV1;
  readonly identity: string;
  readonly scopeDisplayPath: string;
  readonly mode: ContextRuleModeV1;
  readonly globMatches?: boolean;
  readonly autoApplies?: boolean;
}>;

export type ResolvedContextRuleV1 = Readonly<{
  readonly ref: ContextRuleExactRefV1;
  readonly identity: string;
  readonly scopeDisplayPath: string;
  readonly mode: ContextRuleModeV1;
}>;

export type ResolvedContextRulesV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly rules: readonly ResolvedContextRuleV1[];
  readonly inputFingerprint: `sha256:${string}`;
  readonly resolvedFingerprint: `sha256:${string}`;
}>;

export type ResolveContextRulesErrorCodeV1 =
  | "RULE_SYNTAX_INVALID"
  | "RULE_SCOPE_OUTSIDE_ROOT"
  | "RULE_IDENTITY_CONFLICT";

export type ResolveContextRulesResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ResolvedContextRulesV1 }>
  | Readonly<{ readonly status: "error"; readonly code: ResolveContextRulesErrorCodeV1 }>;

type ResolveContextRulesErrorV1 = Extract<ResolveContextRulesResultV1, { status: "error" }>;
type ClosedValues = ReadonlyMap<string, unknown>;
type DisplayPathDecode =
  | Readonly<{ readonly status: "ok"; readonly value: string }>
  | ResolveContextRulesErrorV1;
type DecodedSnapshot = Readonly<{
  readonly ref: ContextRuleExactRefV1;
  readonly identity: string;
  readonly scopeDisplayPath: string;
  readonly mode: ContextRuleModeV1;
  readonly globMatches: boolean | undefined;
  readonly autoApplies: boolean | undefined;
  readonly ruleBytes: Uint8Array;
}>;
type SnapshotDecode = DecodedSnapshot | ResolveContextRulesErrorV1;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "rules",
  "targetDisplayPath",
  "explicitlyRequestedRuleRefs",
] as const);
const BASE_SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "identity",
  "scopeDisplayPath",
  "mode",
] as const);
const GLOB_SNAPSHOT_KEYS = Object.freeze([...BASE_SNAPSHOT_KEYS, "globMatches"] as const);
const AUTO_SNAPSHOT_KEYS = Object.freeze([...BASE_SNAPSHOT_KEYS, "autoApplies"] as const);
const MAX_RULES = 256;
const IDENTITY_MAX_UTF8 = 256;
const DISPLAY_PATH_MAX_UTF8 = 4351;
const MAX_FRAME_BYTES = 0xffff_ffff;
const TEXT_ENCODER = new TextEncoder();
const SNAPSHOT_TAG = TEXT_ENCODER.encode("prologue-context-rule-snapshot-v1\0");
const INPUT_TAG = TEXT_ENCODER.encode("prologue-context-rule-resolver-input-v1\0");
const OUTPUT_TAG = TEXT_ENCODER.encode("prologue-context-rule-resolver-output-v1\0");

function error(code: ResolveContextRulesErrorCodeV1): ResolveContextRulesErrorV1 {
  return Object.freeze({ status: "error" as const, code });
}

function invalid(): ResolveContextRulesErrorV1 {
  return error("RULE_SYNTAX_INVALID");
}

function outsideRoot(): ResolveContextRulesErrorV1 {
  return error("RULE_SCOPE_OUTSIDE_ROOT");
}

function identityConflict(): ResolveContextRulesErrorV1 {
  return error("RULE_IDENTITY_CONFLICT");
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isBoolean(value: unknown): value is boolean {
  return value === true || value === false;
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

function readClosedObject(input: unknown, keys: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length) return undefined;
    const allowed = new Set(keys);
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !isDataDescriptor(descriptor)
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of keys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readObjectDataProperties(input: unknown): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !isDataDescriptor(descriptor)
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

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      lengthDescriptor === undefined ||
      !isDataDescriptor(lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0 ||
      lengthDescriptor.value > MAX_RULES
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !isDataDescriptor(descriptor)
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    for (const key of ownKeys) {
      if (key === "length") continue;
      if (typeof key !== "string") return undefined;
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== key) {
        return undefined;
      }
    }
    return values;
  } catch {
    return undefined;
  }
}

function isIdentity(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0") || hasUnpairedSurrogate(value)) {
    return false;
  }
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= 1 && length <= IDENTITY_MAX_UTF8;
}

function decodeDisplayPath(input: unknown): DisplayPathDecode {
  if (typeof input !== "string") return invalid();
  if (input.includes("\0") || input.includes("\\") || hasUnpairedSurrogate(input)) {
    return outsideRoot();
  }
  const length = TEXT_ENCODER.encode(input).byteLength;
  if (length > DISPLAY_PATH_MAX_UTF8) return outsideRoot();
  if (input === "") {
    return Object.freeze({ status: "ok" as const, value: "" });
  }
  if (input.startsWith("/") || input.endsWith("/")) return outsideRoot();
  const segments = input.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return outsideRoot();
  }
  return Object.freeze({ status: "ok" as const, value: input });
}

function bytes(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    if (length > Number.MAX_SAFE_INTEGER - part.byteLength) throw new RangeError("byte overflow");
    length += part.byteLength;
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function frame(value: string | Uint8Array): Uint8Array {
  const payload = typeof value === "string" ? bytes(value) : value;
  if (payload.byteLength > MAX_FRAME_BYTES) throw new RangeError("frame overflow");
  const prefix = new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0, payload.byteLength, false);
  return concatenate([prefix, payload]);
}

function compareBytes(left: Uint8Array, right: Uint8Array): number {
  const limit = Math.min(left.byteLength, right.byteLength);
  for (let index = 0; index < limit; index += 1) {
    const leftByte = left[index] ?? 0;
    const rightByte = right[index] ?? 0;
    if (leftByte !== rightByte) return leftByte - rightByte;
  }
  return left.byteLength - right.byteLength;
}

function compareIdRevision(
  left: ContextRuleExactRefV1,
  right: ContextRuleExactRefV1,
): number {
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return left.revision - right.revision;
}

function refKey(ref: ContextRuleExactRefV1): string {
  return `${ref.id}\0${String(ref.revision)}`;
}

function presence(value: boolean | undefined): "true" | "false" | "absent" {
  if (value === true) return "true";
  if (value === false) return "false";
  return "absent";
}

function snapshotKeysFor(mode: ContextRuleModeV1): readonly string[] {
  if (mode === "glob") return GLOB_SNAPSHOT_KEYS;
  if (mode === "auto") return AUTO_SNAPSHOT_KEYS;
  return BASE_SNAPSHOT_KEYS;
}

function keysMatch(values: ClosedValues, required: readonly string[]): boolean {
  if (values.size !== required.length) return false;
  for (const key of required) {
    if (!values.has(key)) return false;
  }
  return true;
}

function segmentCount(path: string): number {
  return path === "" ? 0 : path.split("/").length;
}

function inScope(scope: string, target: string): boolean {
  return scope === "" || target === scope || target.startsWith(`${scope}/`);
}

function canonicalSnapshotBytes(snapshot: {
  readonly ref: ContextRuleExactRefV1;
  readonly identity: string;
  readonly scopeDisplayPath: string;
  readonly mode: ContextRuleModeV1;
  readonly globMatches: boolean | undefined;
  readonly autoApplies: boolean | undefined;
}): Uint8Array {
  return concatenate([
    SNAPSHOT_TAG,
    frame(requireCanonicalExactRefBytes(snapshot.ref, "context-rule")),
    frame(snapshot.identity),
    frame(snapshot.scopeDisplayPath),
    frame(snapshot.mode),
    frame(presence(snapshot.globMatches)),
    frame(presence(snapshot.autoApplies)),
  ]);
}

function decodeExactRef(input: unknown): ContextRuleExactRefV1 | ResolveContextRulesErrorV1 {
  try {
    return requireExactRef(input, "context-rule");
  } catch {
    return invalid();
  }
}

function isResolveError(
  value:
    | ContextRuleExactRefV1
    | DecodedSnapshot
    | readonly DecodedSnapshot[]
    | ResolveContextRulesErrorV1,
): value is ResolveContextRulesErrorV1 {
  return Object.prototype.hasOwnProperty.call(value, "status");
}

function decodeSnapshot(input: unknown): SnapshotDecode {
  const values = readObjectDataProperties(input);
  if (!values) return invalid();
  const ref = decodeExactRef(values.get("ref"));
  if (isResolveError(ref)) return ref;
  const classified = classifyContextRuleModeV1({ mode: values.get("mode") });
  if (classified.status === "error") return error(classified.code);
  const mode = classified.value.mode;
  if (!keysMatch(values, snapshotKeysFor(mode))) return invalid();
  const identity = values.get("identity");
  if (!isIdentity(identity)) return invalid();
  const scope = decodeDisplayPath(values.get("scopeDisplayPath"));
  if (scope.status === "error") return scope;
  let globMatches: boolean | undefined;
  let autoApplies: boolean | undefined;
  if (mode === "glob") {
    const matched = values.get("globMatches");
    if (!isBoolean(matched)) return invalid();
    globMatches = matched;
  }
  if (mode === "auto") {
    const applies = values.get("autoApplies");
    if (!isBoolean(applies)) return invalid();
    autoApplies = applies;
  }
  const snapshot = Object.freeze({
    ref,
    identity,
    scopeDisplayPath: scope.value,
    mode,
    globMatches,
    autoApplies,
  });
  return Object.freeze({
    ...snapshot,
    ruleBytes: canonicalSnapshotBytes(snapshot),
  });
}

function freezeRule(snapshot: DecodedSnapshot): ResolvedContextRuleV1 {
  return Object.freeze({
    ref: Object.freeze({
      kind: "context-rule" as const,
      id: snapshot.ref.id,
      revision: snapshot.ref.revision,
    }),
    identity: snapshot.identity,
    scopeDisplayPath: snapshot.scopeDisplayPath,
    mode: snapshot.mode,
  });
}

function inputFingerprint(
  targetDisplayPath: string,
  explicitRefs: readonly ContextRuleExactRefV1[],
  snapshots: readonly DecodedSnapshot[],
): `sha256:${string}` {
  const explicitOrdered = explicitRefs.slice().sort(compareIdRevision);
  const snapshotOrdered = snapshots.slice().sort((left, right) => compareIdRevision(left.ref, right.ref));
  return sha256Digest(
    concatenate([
      INPUT_TAG,
      frame(targetDisplayPath),
      ...explicitOrdered.map((ref) => frame(requireCanonicalExactRefBytes(ref, "context-rule"))),
      ...snapshotOrdered.map((snapshot) => frame(snapshot.ruleBytes)),
    ]),
  );
}

function outputFingerprint(
  fingerprint: `sha256:${string}`,
  rules: readonly ResolvedContextRuleV1[],
): `sha256:${string}` {
  return sha256Digest(
    concatenate([
      OUTPUT_TAG,
      frame(fingerprint),
      ...rules.map((rule) => frame(requireCanonicalExactRefBytes(rule.ref, "context-rule"))),
    ]),
  );
}

function applyModeFilter(
  snapshot: DecodedSnapshot,
  targetDisplayPath: string,
  explicitKeys: ReadonlySet<string>,
): boolean {
  if (!inScope(snapshot.scopeDisplayPath, targetDisplayPath)) return false;
  if (snapshot.mode === "always") return true;
  if (snapshot.mode === "glob") return snapshot.globMatches === true;
  if (snapshot.mode === "auto") return snapshot.autoApplies === true;
  return explicitKeys.has(refKey(snapshot.ref));
}

function selectWinners(
  snapshots: readonly DecodedSnapshot[],
): readonly DecodedSnapshot[] | ResolveContextRulesErrorV1 {
  const byIdentity = new Map<string, DecodedSnapshot>();
  for (const snapshot of snapshots) {
    const current = byIdentity.get(snapshot.identity);
    if (current === undefined) {
      byIdentity.set(snapshot.identity, snapshot);
      continue;
    }
    if (current.scopeDisplayPath === snapshot.scopeDisplayPath) return identityConflict();
    if (segmentCount(snapshot.scopeDisplayPath) > segmentCount(current.scopeDisplayPath)) {
      byIdentity.set(snapshot.identity, snapshot);
    }
  }
  return [...byIdentity.values()];
}

function sortWinners(left: DecodedSnapshot, right: DecodedSnapshot): number {
  const depth = segmentCount(left.scopeDisplayPath) - segmentCount(right.scopeDisplayPath);
  if (depth !== 0) return depth;
  const identityOrder = compareBytes(bytes(left.identity), bytes(right.identity));
  if (identityOrder !== 0) return identityOrder;
  return compareBytes(
    requireCanonicalExactRefBytes(left.ref, "context-rule"),
    requireCanonicalExactRefBytes(right.ref, "context-rule"),
  );
}

export function resolveContextRulesV1(input: unknown): ResolveContextRulesResultV1 {
  try {
    const root = readClosedObject(input, ROOT_KEYS);
    if (!root || root.get("schemaVersion") !== 1) return invalid();
    const rules = readDenseArray(root.get("rules"));
    const explicitInputs = readDenseArray(root.get("explicitlyRequestedRuleRefs"));
    if (!rules || !explicitInputs) return invalid();
    const target = decodeDisplayPath(root.get("targetDisplayPath"));
    if (target.status === "error") return target;

    const explicitRefs: ContextRuleExactRefV1[] = [];
    const explicitKeys = new Set<string>();
    for (const item of explicitInputs) {
      const ref = decodeExactRef(item);
      if (isResolveError(ref)) return ref;
      const key = refKey(ref);
      if (explicitKeys.has(key)) return invalid();
      explicitKeys.add(key);
      explicitRefs.push(ref);
    }

    const snapshots: DecodedSnapshot[] = [];
    const seenRefs = new Set<string>();
    for (const item of rules) {
      const snapshot = decodeSnapshot(item);
      if (isResolveError(snapshot)) return snapshot;
      const key = refKey(snapshot.ref);
      if (seenRefs.has(key)) return invalid();
      seenRefs.add(key);
      snapshots.push(snapshot);
    }

    const filtered = snapshots.filter((snapshot) =>
      applyModeFilter(snapshot, target.value, explicitKeys),
    );
    const selected = selectWinners(filtered);
    if (isResolveError(selected)) return selected;
    const ordered = selected.slice().sort(sortWinners);
    const frozenRules = Object.freeze(ordered.map(freezeRule));
    const inputDigest = inputFingerprint(target.value, explicitRefs, snapshots);
    const resolvedDigest = outputFingerprint(inputDigest, frozenRules);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        rules: frozenRules,
        inputFingerprint: inputDigest,
        resolvedFingerprint: resolvedDigest,
      }),
    });
  } catch {
    return invalid();
  }
}
