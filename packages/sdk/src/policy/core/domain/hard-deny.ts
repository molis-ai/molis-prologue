import { sha256Digest } from "../../../kernel/sha256.js";

export type HardDenyDomainV1 = "process" | "path" | "network";
export type HardDenyProcessClassificationV1 =
  | "filesystem-format"
  | "process-amplification"
  | "shell-eval-bypass";
export type HardDenyPathClassificationV1 =
  | "absolute-or-noncanonical"
  | "outside-authorized-root"
  | "sensitive-root"
  | "symlink-or-identity-escape"
  | "unsupported-device-or-special-file";
export type HardDenyNetworkClassificationV1 =
  | "dns-empty-mixed-or-rebound"
  | "plaintext-credential-transport"
  | "private-linklocal-metadata-or-reserved"
  | "redirect-unverified-or-downgraded";
export interface HardDenySemanticGuaranteeByClassificationV1 {
  readonly "filesystem-format": "The Host proves that the command intent creates, formats, or replaces a filesystem on a disk, volume, or device.";
  readonly "process-amplification": "The Host proves that the command intent recursively creates unbounded process amplification.";
  readonly "shell-eval-bypass": "The Host proves that free-form shell or interpreter evaluation bypasses the executable-plus-argv no-shell boundary; ordinary inline code, a bounded ScriptTool, or ordinary interpreter argv is not sufficient.";
  readonly "absolute-or-noncanonical": "The request cannot be represented as the current opaque authorized root plus canonical relative segments.";
  readonly "outside-authorized-root": "The Host proves that the target is not a strict component-wise descendant of the current authorized-root grant.";
  readonly "sensitive-root": "The ITEM-13 Host owner proves that the current root or target is in its protected system-or-credential location class.";
  readonly "symlink-or-identity-escape": "The ITEM-13 Host owner proves that symlink, canonicalization, rename, or identity drift makes the target escape or differ from the previously proven object.";
  readonly "unsupported-device-or-special-file": "The ITEM-13 Host owner proves that the target or an ancestor is in its prohibited device, special-file, or special-subtree class.";
  readonly "dns-empty-mixed-or-rebound": "The Host proves that DNS results are empty or mix allowed and disallowed address classes, or that the connect target no longer matches the verified resolution.";
  readonly "plaintext-credential-transport": "The Host proves that credential material would be sent over plaintext HTTP; URL userinfo or an ordinary plaintext public request alone is not sufficient.";
  readonly "private-linklocal-metadata-or-reserved": "The Host proves that an effective connect target is private, link-local, metadata, reserved, or a mapped equivalent.";
  readonly "redirect-unverified-or-downgraded": "The Host proves that a redirect lacks a fresh Policy and Host check or reduces verified transport or credential safety.";
}
type HardDenyEntryForV1<
  D extends HardDenyDomainV1,
  C extends keyof HardDenySemanticGuaranteeByClassificationV1 & string,
> = Readonly<{
  schemaVersion: 1;
  entryId: `hard-deny.${D}.${C}`;
  domain: D;
  classification: C;
  semanticGuarantee: HardDenySemanticGuaranteeByClassificationV1[C];
}>;
export type HardDenyCorpusEntryV1 =
  | { [C in HardDenyProcessClassificationV1]: HardDenyEntryForV1<"process", C> }[HardDenyProcessClassificationV1]
  | { [C in HardDenyPathClassificationV1]: HardDenyEntryForV1<"path", C> }[HardDenyPathClassificationV1]
  | { [C in HardDenyNetworkClassificationV1]: HardDenyEntryForV1<"network", C> }[HardDenyNetworkClassificationV1];
export interface HardDenyCorpusV1 {
  readonly schemaVersion: 1;
  readonly corpusVersion: "hard-deny-corpus-v1";
  readonly entries: readonly HardDenyCorpusEntryV1[];
}
export interface HardDenyCorpusSnapshotV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly sourceRef: null;
  readonly contentDigest: `sha256:${string}`;
  readonly value: HardDenyCorpusV1;
}
export interface HardDenyCorpusQueryV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly domain: HardDenyDomainV1;
  readonly classification: string;
}
export interface HardDenyCatalogHitV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly contentDigest: `sha256:${string}`;
  readonly entry: HardDenyCorpusEntryV1;
}

export type HardDenySourceErrorReason =
  | "invalid_shape"
  | "invalid_value"
  | "version_unavailable";
export interface HardDenySourceError extends Error {
  readonly name: "HardDenySourceError";
  readonly code: "HARD_DENY_INPUT_INVALID" | "HARD_DENY_VERSION_UNAVAILABLE";
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none" | "upgrade_runtime";
  readonly reasonCode: HardDenySourceErrorReason;
}

const CURRENT_SOURCE_VERSION = "hard-deny-corpus-v1" as const;
const CORPUS_PREFIX = "prologue-hard-deny-corpus-v1\0";
const TEXT_ENCODER = new TextEncoder();
const SOURCE_VERSION_GRAMMAR = /^hard-deny-corpus-v[1-9][0-9]*$/;
const CLASSIFICATION_GRAMMAR = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const QUERY_KEYS = ["schemaVersion", "sourceVersion", "domain", "classification"] as const;
const DOMAIN_RANK = Object.freeze({
  process: 0,
  path: 1,
  network: 2,
} as const);
const PROCESS_CLASSIFICATIONS = Object.freeze([
  "filesystem-format",
  "process-amplification",
  "shell-eval-bypass",
] as const satisfies readonly HardDenyProcessClassificationV1[]);
const PATH_CLASSIFICATIONS = Object.freeze([
  "absolute-or-noncanonical",
  "outside-authorized-root",
  "sensitive-root",
  "symlink-or-identity-escape",
  "unsupported-device-or-special-file",
] as const satisfies readonly HardDenyPathClassificationV1[]);
const NETWORK_CLASSIFICATIONS = Object.freeze([
  "dns-empty-mixed-or-rebound",
  "plaintext-credential-transport",
  "private-linklocal-metadata-or-reserved",
  "redirect-unverified-or-downgraded",
] as const satisfies readonly HardDenyNetworkClassificationV1[]);
const SEMANTIC_GUARANTEES: HardDenySemanticGuaranteeByClassificationV1 = Object.freeze({
  "filesystem-format": "The Host proves that the command intent creates, formats, or replaces a filesystem on a disk, volume, or device.",
  "process-amplification": "The Host proves that the command intent recursively creates unbounded process amplification.",
  "shell-eval-bypass": "The Host proves that free-form shell or interpreter evaluation bypasses the executable-plus-argv no-shell boundary; ordinary inline code, a bounded ScriptTool, or ordinary interpreter argv is not sufficient.",
  "absolute-or-noncanonical": "The request cannot be represented as the current opaque authorized root plus canonical relative segments.",
  "outside-authorized-root": "The Host proves that the target is not a strict component-wise descendant of the current authorized-root grant.",
  "sensitive-root": "The ITEM-13 Host owner proves that the current root or target is in its protected system-or-credential location class.",
  "symlink-or-identity-escape": "The ITEM-13 Host owner proves that symlink, canonicalization, rename, or identity drift makes the target escape or differ from the previously proven object.",
  "unsupported-device-or-special-file": "The ITEM-13 Host owner proves that the target or an ancestor is in its prohibited device, special-file, or special-subtree class.",
  "dns-empty-mixed-or-rebound": "The Host proves that DNS results are empty or mix allowed and disallowed address classes, or that the connect target no longer matches the verified resolution.",
  "plaintext-credential-transport": "The Host proves that credential material would be sent over plaintext HTTP; URL userinfo or an ordinary plaintext public request alone is not sufficient.",
  "private-linklocal-metadata-or-reserved": "The Host proves that an effective connect target is private, link-local, metadata, reserved, or a mapped equivalent.",
  "redirect-unverified-or-downgraded": "The Host proves that a redirect lacks a fresh Policy and Host check or reduces verified transport or credential safety.",
});

type ClassificationFor<D extends HardDenyDomainV1> = D extends "process"
  ? HardDenyProcessClassificationV1
  : D extends "path"
    ? HardDenyPathClassificationV1
    : HardDenyNetworkClassificationV1;

class HardDenySourceErrorValue extends Error implements HardDenySourceError {
  readonly code: HardDenySourceError["code"];
  readonly category: HardDenySourceError["category"];
  readonly retryable = false as const;
  readonly recovery: HardDenySourceError["recovery"];
  readonly reasonCode: HardDenySourceErrorReason;

  override get name(): "HardDenySourceError" {
    return "HardDenySourceError";
  }

  constructor(reasonCode: HardDenySourceErrorReason) {
    const unavailable = reasonCode === "version_unavailable";
    const code = unavailable ? "HARD_DENY_VERSION_UNAVAILABLE" as const : "HARD_DENY_INPUT_INVALID" as const;
    super(code);
    this.code = code;
    this.category = unavailable ? "unavailable" : "validation";
    this.recovery = unavailable ? "upgrade_runtime" : "none";
    this.reasonCode = reasonCode;
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function fail(reasonCode: HardDenySourceErrorReason): never {
  throw new HardDenySourceErrorValue(reasonCode);
}

function isAsciiBounded(value: unknown, minBytes: number, maxBytes: number): value is string {
  if (typeof value !== "string") return false;
  if (value.length < minBytes || value.length > maxBytes) return false;
  for (let index = 0; index < value.length; index += 1) {
    if ((value.charCodeAt(index) ?? 0) > 0x7f) return false;
  }
  return true;
}

function classificationsFor(domain: HardDenyDomainV1): readonly string[] {
  switch (domain) {
    case "process":
      return PROCESS_CLASSIFICATIONS;
    case "path":
      return PATH_CLASSIFICATIONS;
    case "network":
      return NETWORK_CLASSIFICATIONS;
  }
}

function makeEntry<D extends HardDenyDomainV1, C extends ClassificationFor<D>>(
  domain: D,
  classification: C,
): HardDenyEntryForV1<D, C> {
  return Object.freeze({
    schemaVersion: 1,
    entryId: `hard-deny.${domain}.${classification}`,
    domain,
    classification,
    semanticGuarantee: SEMANTIC_GUARANTEES[classification],
  });
}

function cloneEntry(entry: HardDenyCorpusEntryV1): HardDenyCorpusEntryV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    entryId: entry.entryId,
    domain: entry.domain,
    classification: entry.classification,
    semanticGuarantee: entry.semanticGuarantee,
  }) as HardDenyCorpusEntryV1;
}

function sameExact(left: HardDenyCorpusEntryV1, right: HardDenyCorpusEntryV1): boolean {
  return left.schemaVersion === right.schemaVersion
    && left.entryId === right.entryId
    && left.domain === right.domain
    && left.classification === right.classification
    && left.semanticGuarantee === right.semanticGuarantee;
}

function assertCoherent(entry: HardDenyCorpusEntryV1): void {
  if (entry.schemaVersion !== 1) return fail("invalid_value");
  if (entry.domain !== "process" && entry.domain !== "path" && entry.domain !== "network") {
    return fail("invalid_value");
  }
  if (!classificationsFor(entry.domain).some((item) => item === entry.classification)) {
    return fail("invalid_value");
  }
  if (entry.entryId !== `hard-deny.${entry.domain}.${entry.classification}`) {
    return fail("invalid_value");
  }
  if (entry.semanticGuarantee !== SEMANTIC_GUARANTEES[entry.classification]) {
    return fail("invalid_value");
  }
}

function compareEntries(left: HardDenyCorpusEntryV1, right: HardDenyCorpusEntryV1): number {
  const rankDelta = DOMAIN_RANK[left.domain] - DOMAIN_RANK[right.domain];
  if (rankDelta !== 0) return rankDelta;
  if (left.entryId < right.entryId) return -1;
  if (left.entryId > right.entryId) return 1;
  return 0;
}

function canonicalizeEntries(entries: readonly HardDenyCorpusEntryV1[]): readonly HardDenyCorpusEntryV1[] {
  const unique: HardDenyCorpusEntryV1[] = [];
  const seen = new Map<string, HardDenyCorpusEntryV1>();
  for (const candidate of entries) {
    assertCoherent(candidate);
    const previous = seen.get(candidate.entryId);
    if (previous) {
      if (!sameExact(previous, candidate)) return fail("invalid_value");
      continue;
    }
    const cloned = cloneEntry(candidate);
    seen.set(cloned.entryId, cloned);
    unique.push(cloned);
  }
  unique.sort(compareEntries);
  return Object.freeze(unique);
}

function materializeEntries(): readonly HardDenyCorpusEntryV1[] {
  return Object.freeze([
    makeEntry("process", "filesystem-format"),
    makeEntry("process", "process-amplification"),
    makeEntry("process", "shell-eval-bypass"),
    makeEntry("path", "absolute-or-noncanonical"),
    makeEntry("path", "outside-authorized-root"),
    makeEntry("path", "sensitive-root"),
    makeEntry("path", "symlink-or-identity-escape"),
    makeEntry("path", "unsupported-device-or-special-file"),
    makeEntry("network", "dns-empty-mixed-or-rebound"),
    makeEntry("network", "plaintext-credential-transport"),
    makeEntry("network", "private-linklocal-metadata-or-reserved"),
    makeEntry("network", "redirect-unverified-or-downgraded"),
  ]);
}

function canonicalEntryJson(entry: HardDenyCorpusEntryV1): string {
  return `{"schemaVersion":1,"entryId":${JSON.stringify(entry.entryId)},"domain":${JSON.stringify(entry.domain)},"classification":${JSON.stringify(entry.classification)},"semanticGuarantee":${JSON.stringify(entry.semanticGuarantee)}}`;
}

function canonicalCorpusBytes(value: HardDenyCorpusV1): Uint8Array {
  const entries = value.entries.map((entry) => canonicalEntryJson(entry)).join(",");
  return TEXT_ENCODER.encode(
    `${CORPUS_PREFIX}{"schemaVersion":1,"corpusVersion":${JSON.stringify(value.corpusVersion)},"entries":[${entries}]}`,
  );
}

function readQueryValues(input: unknown): readonly [unknown, unknown, unknown, unknown] {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return fail("invalid_shape");
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail("invalid_shape");
    const keys = Reflect.ownKeys(input);
    if (keys.length !== QUERY_KEYS.length) return fail("invalid_shape");
    for (const key of keys) {
      if (typeof key !== "string" || !(QUERY_KEYS as readonly string[]).includes(key)) {
        return fail("invalid_shape");
      }
    }
    const values: unknown[] = [];
    for (const key of QUERY_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return fail("invalid_shape");
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values) as readonly [unknown, unknown, unknown, unknown];
  } catch (error: unknown) {
    if (error instanceof HardDenySourceErrorValue) throw error;
    return fail("invalid_shape");
  }
}

export function getCurrentHardDenyCorpus(): HardDenyCorpusSnapshotV1 {
  const entries = canonicalizeEntries(materializeEntries());
  const value = Object.freeze({
    schemaVersion: 1 as const,
    corpusVersion: CURRENT_SOURCE_VERSION,
    entries: Object.freeze(entries.map((entry) => cloneEntry(entry))),
  });
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion: CURRENT_SOURCE_VERSION,
    sourceRef: null,
    contentDigest: sha256Digest(canonicalCorpusBytes(value)),
    value,
  });
}

export function queryHardDenyCorpus(input: unknown): HardDenyCatalogHitV1 | null {
  const values = readQueryValues(input);
  const schemaVersion = values[0];
  const sourceVersion = values[1];
  const domain = values[2];
  const classification = values[3];
  if (schemaVersion !== 1) return fail("invalid_value");
  if (domain !== "process" && domain !== "path" && domain !== "network") {
    return fail("invalid_value");
  }
  if (!isAsciiBounded(sourceVersion, 1, 64) || !SOURCE_VERSION_GRAMMAR.test(sourceVersion)) {
    return fail("invalid_value");
  }
  if (!isAsciiBounded(classification, 1, 96) || !CLASSIFICATION_GRAMMAR.test(classification)) {
    return fail("invalid_value");
  }
  if (sourceVersion !== CURRENT_SOURCE_VERSION) return fail("version_unavailable");
  const snapshot = getCurrentHardDenyCorpus();
  for (const entry of snapshot.value.entries) {
    if (entry.domain === domain && entry.classification === classification) {
      return Object.freeze({
        schemaVersion: 1 as const,
        sourceVersion: CURRENT_SOURCE_VERSION,
        contentDigest: snapshot.contentDigest,
        entry: cloneEntry(entry),
      });
    }
  }
  return null;
}
