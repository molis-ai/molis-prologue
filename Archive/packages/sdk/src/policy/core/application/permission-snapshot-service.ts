import type { ExactRef } from "../../../kernel/identity.js";
import { getCurrentHardDenyCorpus } from "../domain/hard-deny.js";
import type {
  PermissionSnapshotV1,
  PublishedPermissionSnapshotV1,
} from "../domain/permission-snapshot-content.js";
import { validateVerifiedPermissionSnapshotV1 } from "../domain/permission-snapshot-handoff.js";
import { computePermissionSnapshotContentHashV1 } from "../domain/permission-snapshot-hash.js";
import type { PermissionSourceBindingV1 } from "../domain/permission-snapshot-hash.js";
import { projectRootPermissionSnapshotValueV1 } from "../domain/permission-snapshot-project.js";
import type {
  PermissionSnapshotCandidatePersistResultV1,
  PermissionSnapshotCodecV1,
  PermissionSnapshotCurrentBindingViewV1,
  PermissionCompositionIssueViewV1,
} from "../ports/permission-snapshot-sources.js";

export type PermissionSnapshotErrorCode =
  | "PERMISSION_SNAPSHOT_INPUT_INVALID"
  | "PERMISSION_SNAPSHOT_NOT_FOUND"
  | "PERMISSION_SNAPSHOT_SOURCE_STALE"
  | "PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE"
  | "PERMISSION_SNAPSHOT_NOT_SUBSET"
  | "PERMISSION_SNAPSHOT_INTEGRITY_INVALID"
  | "PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE";

export type PermissionSnapshotErrorCategory = "validation" | "policy" | "unavailable";
export type PermissionSnapshotErrorRecovery = "fix_input" | "re_evaluate" | "reopen_runtime";
export type PermissionSnapshotOperation = "issue" | "get" | "revalidate";
export type PermissionSnapshotSlot =
  | "composition"
  | "hostPhysicalCapability"
  | "hardDeny"
  | "islands.character"
  | "islands.skill"
  | "islands.subagent"
  | "startInputOverride"
  | "ruleSets"
  | "parent"
  | "currentBinding";

export type PermissionSnapshotSafeContextV1 = Readonly<{
  readonly operation: PermissionSnapshotOperation;
  readonly slot: PermissionSnapshotSlot;
  readonly reasonCode: string;
}>;

export interface PermissionSnapshotError extends Error {
  readonly name: "PermissionSnapshotError";
  readonly code: PermissionSnapshotErrorCode;
  readonly category: PermissionSnapshotErrorCategory;
  readonly retryable: boolean;
  readonly recovery: PermissionSnapshotErrorRecovery;
  readonly safeContext: PermissionSnapshotSafeContextV1;
}

export type PermissionSnapshotServiceV1 = Readonly<{
  issue(input: unknown): Promise<PublishedPermissionSnapshotV1>;
  get(input: unknown): Promise<PermissionSnapshotV1>;
  revalidate(input: unknown): Promise<Readonly<{
    readonly schemaVersion: 1;
    readonly snapshotVersion: "permission-snapshot-v1";
    readonly ref: ExactRef<"permission-snapshot">;
    readonly hash: `sha256:${string}`;
  }>>;
}>;

export type BindPermissionSnapshotServiceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionSnapshotServiceV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RUNTIME_OPTIONS_INVALID" }>;

const FACTORY_KEYS = Object.freeze([
  "schemaVersion",
  "composition",
  "hostPhysical",
  "candidates",
  "currentBinding",
  "codec",
] as const);
const ISSUE_KEYS = Object.freeze(["schemaVersion", "compositionRef"] as const);
const GET_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REVALIDATE_KEYS = Object.freeze(["schemaVersion", "contextRef", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const BINDING_KEYS = Object.freeze([
  "schemaVersion",
  "sourceVersion",
  "sourceRef",
  "contentDigest",
] as const);
const VIEW_KEYS = Object.freeze([
  "schemaVersion",
  "compositionRef",
  "binding",
  "character",
  "skill",
  "start",
  "parent",
] as const);
const INSPECT_KEYS = Object.freeze([
  "schemaVersion",
  "contextRef",
  "currentRef",
  "relationRevision",
] as const);
const CODEC_KEYS = Object.freeze(["codecId", "codecVersion", "encode", "decode"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
  "latest",
  "owner",
] as const);
const COMPOSITION_KIND = "agent-resolution-receipt";
const CONTEXT_KIND = "agent-run";
const SNAPSHOT_KIND = "permission-snapshot";
const CHARACTER_KIND = "character";
const SKILL_KIND = "skill";
const START_KIND = "agent-start-permission-source";
const HOST_SOURCE_VERSION = "host-physical-capability-v1";
const HOST_KIND = "authorized-root";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

const ERROR_META: Readonly<Record<PermissionSnapshotErrorCode, Readonly<{
  category: PermissionSnapshotErrorCategory;
  retryable: boolean;
  recovery: PermissionSnapshotErrorRecovery;
}>>> = Object.freeze({
  PERMISSION_SNAPSHOT_INPUT_INVALID: Object.freeze({
    category: "validation" as const,
    retryable: false,
    recovery: "fix_input" as const,
  }),
  PERMISSION_SNAPSHOT_NOT_FOUND: Object.freeze({
    category: "policy" as const,
    retryable: false,
    recovery: "re_evaluate" as const,
  }),
  PERMISSION_SNAPSHOT_SOURCE_STALE: Object.freeze({
    category: "policy" as const,
    retryable: false,
    recovery: "re_evaluate" as const,
  }),
  PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE: Object.freeze({
    category: "unavailable" as const,
    retryable: true,
    recovery: "re_evaluate" as const,
  }),
  PERMISSION_SNAPSHOT_NOT_SUBSET: Object.freeze({
    category: "policy" as const,
    retryable: false,
    recovery: "fix_input" as const,
  }),
  PERMISSION_SNAPSHOT_INTEGRITY_INVALID: Object.freeze({
    category: "policy" as const,
    retryable: false,
    recovery: "reopen_runtime" as const,
  }),
  PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE: Object.freeze({
    category: "unavailable" as const,
    retryable: true,
    recovery: "reopen_runtime" as const,
  }),
});

class PermissionSnapshotErrorValue extends Error implements PermissionSnapshotError {
  readonly code: PermissionSnapshotErrorCode;
  readonly category: PermissionSnapshotErrorCategory;
  readonly retryable: boolean;
  readonly recovery: PermissionSnapshotErrorRecovery;
  readonly safeContext: PermissionSnapshotSafeContextV1;

  override get name(): "PermissionSnapshotError" {
    return "PermissionSnapshotError";
  }

  constructor(
    code: PermissionSnapshotErrorCode,
    operation: PermissionSnapshotOperation,
    slot: PermissionSnapshotSlot,
    reasonCode: string,
  ) {
    super(code);
    const meta = ERROR_META[code];
    this.code = code;
    this.category = meta.category;
    this.retryable = meta.retryable;
    this.recovery = meta.recovery;
    this.safeContext = Object.freeze({ operation, slot, reasonCode });
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function fail(
  code: PermissionSnapshotErrorCode,
  operation: PermissionSnapshotOperation,
  slot: PermissionSnapshotSlot,
  reasonCode: string,
): never {
  throw new PermissionSnapshotErrorValue(code, operation, slot, reasonCode);
}

function bindFail(): BindPermissionSnapshotServiceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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
    if (values.size !== allow.length) return undefined;
    return values;
  } catch {
    return undefined;
  }
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && utf8Len(value) >= 1 && utf8Len(value) <= 256 && ID_PATTERN.test(value);
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function decodeRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const values = readClosed(input, REF_KEYS);
  if (!values) return undefined;
  const actualKind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (actualKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({
    kind: ref.kind,
    id: ref.id,
    revision: ref.revision,
  });
}

function sameRef(
  left: ExactRef<string>,
  right: ExactRef<string>,
): boolean {
  return left.kind === right.kind && left.id === right.id && Object.is(left.revision, right.revision);
}

function decodeBinding(input: unknown): PermissionSourceBindingV1 | undefined {
  const values = readClosed(input, BINDING_KEYS);
  if (!values || !Object.is(values.get("schemaVersion"), 1)) return undefined;
  const sourceVersion = values.get("sourceVersion");
  const contentDigest = values.get("contentDigest");
  if (typeof sourceVersion !== "string" || !isDigest(contentDigest)) return undefined;
  const sourceRefRaw = values.get("sourceRef");
  if (Object.is(sourceRefRaw, null)) {
    return Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion,
      sourceRef: null,
      contentDigest,
    });
  }
  if (typeof sourceRefRaw !== "object" || sourceRefRaw === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(sourceRefRaw, "kind")?.value;
  if (typeof kind !== "string") return undefined;
  const sourceRef = decodeRef(sourceRefRaw, kind);
  if (!sourceRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion,
    sourceRef,
    contentDigest,
  });
}

function sameBinding(
  left: PermissionSourceBindingV1,
  right: PermissionSourceBindingV1,
): boolean {
  if (
    !Object.is(left.schemaVersion, right.schemaVersion) ||
    left.sourceVersion !== right.sourceVersion ||
    left.contentDigest !== right.contentDigest
  ) {
    return false;
  }
  if (left.sourceRef === null || right.sourceRef === null) {
    return left.sourceRef === right.sourceRef;
  }
  return sameRef(left.sourceRef, right.sourceRef);
}

function copyBinding(binding: PermissionSourceBindingV1): PermissionSourceBindingV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion: binding.sourceVersion,
    sourceRef: binding.sourceRef === null ? null : copyRef(binding.sourceRef),
    contentDigest: binding.contentDigest,
  });
}

function captureMethod(
  value: unknown,
  key: string,
): ((...args: readonly unknown[]) => unknown) | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "function"
    ) {
      return undefined;
    }
    return Function.prototype.bind.call(descriptor.value, value);
  } catch {
    return undefined;
  }
}

function captureCodec(value: unknown): PermissionSnapshotCodecV1 | undefined {
  const values = readClosed(value, CODEC_KEYS);
  if (!values) return undefined;
  const codecId = values.get("codecId");
  const codecVersion = values.get("codecVersion");
  const encode = values.get("encode");
  const decode = values.get("decode");
  if (typeof codecId !== "string" || !Object.is(codecVersion, 1)) return undefined;
  if (typeof encode !== "function" || typeof decode !== "function") return undefined;
  return Object.freeze({
    codecId,
    codecVersion: 1 as const,
    encode: Function.prototype.bind.call(encode, value),
    decode: Function.prototype.bind.call(decode, value),
  });
}

function ownCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
    return typeof descriptor.value === "string" ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function hardDenyBinding(): PermissionSourceBindingV1 {
  const current = getCurrentHardDenyCorpus();
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion: current.sourceVersion,
    sourceRef: null,
    contentDigest: current.contentDigest,
  });
}

function decodeHostBinding(input: unknown): PermissionSourceBindingV1 | undefined {
  const binding = decodeBinding(input);
  if (!binding || binding.sourceRef === null) return undefined;
  if (binding.sourceVersion !== HOST_SOURCE_VERSION || binding.sourceRef.kind !== HOST_KIND) {
    return undefined;
  }
  return binding;
}

function isPresentSkillList(value: unknown): boolean {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
    if (!Number.isInteger(value.length) || value.length < 1) return false;
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
      if (!decodeRef(value[index], SKILL_KIND)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function decodeIssueView(input: unknown): PermissionCompositionIssueViewV1 | undefined {
  const values = readClosed(input, VIEW_KEYS);
  if (!values || !Object.is(values.get("schemaVersion"), 1)) return undefined;
  const compositionRef = decodeRef(values.get("compositionRef"), COMPOSITION_KIND);
  const binding = decodeBinding(values.get("binding"));
  if (!compositionRef || !binding || binding.sourceRef === null) return undefined;
  if (!sameRef(binding.sourceRef, compositionRef)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef,
    binding: copyBinding(binding),
    character: values.get("character") as PermissionCompositionIssueViewV1["character"],
    skill: values.get("skill") as PermissionCompositionIssueViewV1["skill"],
    start: values.get("start") as PermissionCompositionIssueViewV1["start"],
    parent: values.get("parent") as null,
  });
}

function decodeInspectView(
  input: unknown,
): PermissionSnapshotCurrentBindingViewV1 | undefined {
  const values = readClosed(input, INSPECT_KEYS);
  if (!values || !Object.is(values.get("schemaVersion"), 1)) return undefined;
  const contextRef = decodeRef(values.get("contextRef"), CONTEXT_KIND);
  const currentRef = decodeRef(values.get("currentRef"), SNAPSHOT_KIND);
  const relationRevision = values.get("relationRevision");
  if (!contextRef || !currentRef || !isExactRevision(relationRevision)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    contextRef,
    currentRef,
    relationRevision,
  });
}

function decodePersistResult(
  input: unknown,
): Extract<PermissionSnapshotCandidatePersistResultV1, { status: "ok" }>["value"] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const status = Object.getOwnPropertyDescriptor(input, "status")?.value;
  if (status !== "ok") return undefined;
  const value = Object.getOwnPropertyDescriptor(input, "value")?.value;
  if (typeof value !== "object" || value === null) return undefined;
  const publication = Object.getOwnPropertyDescriptor(value, "publication")?.value;
  const storeReceipt = Object.getOwnPropertyDescriptor(value, "storeReceipt")?.value;
  if (typeof publication !== "object" || publication === null) return undefined;
  if (typeof storeReceipt !== "object" || storeReceipt === null) return undefined;
  const candidateRef = decodeRef(
    Object.getOwnPropertyDescriptor(publication, "candidateRef")?.value,
    SNAPSHOT_KIND,
  );
  const contentHash = Object.getOwnPropertyDescriptor(publication, "contentHash")?.value;
  const schemaVersion = Object.getOwnPropertyDescriptor(publication, "schemaVersion")?.value;
  const publicationVersion = Object.getOwnPropertyDescriptor(publication, "publicationVersion")?.value;
  if (
    !candidateRef ||
    !isDigest(contentHash) ||
    !Object.is(schemaVersion, 1) ||
    publicationVersion !== "permission-snapshot-publication-v1" ||
    candidateRef.id !== contentHash
  ) {
    return undefined;
  }
  return Object.freeze({
    publication: Object.freeze({
      schemaVersion: 1 as const,
      publicationVersion: "permission-snapshot-publication-v1" as const,
      candidateRef,
      contentHash,
    }),
    storeReceipt,
  });
}

function persistFailed(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return true;
  const status = Object.getOwnPropertyDescriptor(input, "status")?.value;
  const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
  return status === "error" && code === "SNAPSHOT_INVALID";
}

function decodeGetResult(input: unknown): PermissionSnapshotV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const status = Object.getOwnPropertyDescriptor(input, "status")?.value;
  if (status !== "ok") return undefined;
  const value = Object.getOwnPropertyDescriptor(input, "value")?.value;
  if (typeof value !== "object" || value === null) return undefined;
  const schemaVersion = Object.getOwnPropertyDescriptor(value, "schemaVersion")?.value;
  const snapshotVersion = Object.getOwnPropertyDescriptor(value, "snapshotVersion")?.value;
  const ref = decodeRef(Object.getOwnPropertyDescriptor(value, "ref")?.value, SNAPSHOT_KIND);
  const hash = Object.getOwnPropertyDescriptor(value, "hash")?.value;
  const snapshotValue = Object.getOwnPropertyDescriptor(value, "value")?.value;
  if (
    !Object.is(schemaVersion, 1) ||
    snapshotVersion !== "permission-snapshot-v1" ||
    !ref ||
    !isDigest(hash) ||
    ref.id !== hash ||
    typeof snapshotValue !== "object" ||
    snapshotValue === null
  ) {
    return undefined;
  }
  return value as PermissionSnapshotV1;
}

export function bindPermissionSnapshotServiceV1(
  input: unknown,
): BindPermissionSnapshotServiceResultV1 {
  try {
    const root = readClosed(input, FACTORY_KEYS);
    if (!root || !Object.is(root.get("schemaVersion"), 1)) return bindFail();
    const compositionGet = captureMethod(root.get("composition"), "get");
    const hostCurrent = captureMethod(root.get("hostPhysical"), "current");
    const persist = captureMethod(root.get("candidates"), "persist");
    const candidateGet = captureMethod(root.get("candidates"), "get");
    const inspect = captureMethod(root.get("currentBinding"), "inspect");
    const codec = captureCodec(root.get("codec"));
    if (!compositionGet || !hostCurrent || !persist || !candidateGet || !inspect || !codec) {
      return bindFail();
    }

    const readComposition = async (
      compositionRef: ExactRef<"agent-resolution-receipt">,
      operation: PermissionSnapshotOperation,
    ): Promise<PermissionCompositionIssueViewV1> => {
      let raw: unknown;
      try {
        raw = await compositionGet(Object.freeze({
          schemaVersion: 1,
          compositionRef,
        }));
      } catch {
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "composition", "unavailable");
      }
      if (typeof raw !== "object" || raw === null) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "composition", "stale");
      }
      const status = Object.getOwnPropertyDescriptor(raw, "status")?.value;
      if (status === "error") {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "composition", "stale");
      }
      if (status !== "ok") {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "composition", "stale");
      }
      const view = decodeIssueView(Object.getOwnPropertyDescriptor(raw, "value")?.value);
      if (!view || !sameRef(view.compositionRef, compositionRef) || !view.binding.sourceRef) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "composition", "stale");
      }
      if (!sameRef(view.binding.sourceRef, compositionRef)) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "composition", "stale");
      }
      return view;
    };

    const rejectPresentIslands = (
      view: PermissionCompositionIssueViewV1,
      operation: PermissionSnapshotOperation,
    ): void => {
      if (!Object.is(view.character, null)) {
        if (decodeRef(view.character, CHARACTER_KIND)) {
          fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "islands.character", "unavailable");
        }
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "islands.character", "stale");
      }
      if (!Object.is(view.skill, null)) {
        if (isPresentSkillList(view.skill)) {
          fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "islands.skill", "unavailable");
        }
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "islands.skill", "stale");
      }
      if (!Object.is(view.start, null)) {
        if (decodeRef(view.start, START_KIND)) {
          fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "startInputOverride", "unavailable");
        }
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", operation, "startInputOverride", "stale");
      }
      if (!Object.is(view.parent, null)) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", operation, "parent", "invalid_shape");
      }
    };

    const readHost = (operation: PermissionSnapshotOperation): PermissionSourceBindingV1 => {
      let raw: unknown;
      try {
        raw = hostCurrent();
      } catch {
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "hostPhysicalCapability", "unavailable");
      }
      const binding = decodeHostBinding(raw);
      if (!binding) {
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "hostPhysicalCapability", "unavailable");
      }
      return binding;
    };

    const readHardDeny = (operation: PermissionSnapshotOperation): PermissionSourceBindingV1 => {
      try {
        return hardDenyBinding();
      } catch {
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "hardDeny", "unavailable");
      }
    };

    const projectValue = (
      compositionBinding: PermissionSourceBindingV1,
      hostPhysicalCapability: PermissionSourceBindingV1,
      hardDeny: PermissionSourceBindingV1,
      operation: PermissionSnapshotOperation,
    ) => {
      const projected = projectRootPermissionSnapshotValueV1(Object.freeze({
        schemaVersion: 1,
        compositionBinding,
        character: null,
        skill: null,
        start: null,
        parent: null,
        hostPhysicalCapability,
        hardDeny,
      }));
      if (projected.status !== "ok") {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", operation, "composition", "invalid_shape");
      }
      return projected.value;
    };

    const readStored = async (
      ref: ExactRef<"permission-snapshot">,
      operation: PermissionSnapshotOperation,
      missCode: PermissionSnapshotErrorCode,
    ): Promise<PermissionSnapshotV1> => {
      let raw: unknown;
      try {
        raw = await candidateGet(Object.freeze({
          schemaVersion: 1,
          ref,
          codec,
        }));
      } catch {
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", operation, "composition", "unavailable");
      }
      const snapshot = decodeGetResult(raw);
      if (!snapshot) {
        fail(missCode, operation, "composition", missCode === "PERMISSION_SNAPSHOT_NOT_FOUND" ? "not_found" : "persistence");
      }
      return snapshot;
    };

    const inspectBinding = async (
      contextRef: ExactRef<"agent-run">,
    ): Promise<PermissionSnapshotCurrentBindingViewV1> => {
      let raw: unknown;
      try {
        raw = await inspect(Object.freeze({
          schemaVersion: 1,
          contextRef,
        }));
      } catch (error) {
        const code = ownCode(error);
        if (
          code === "PERMISSION_CURRENT_NOT_FOUND" ||
          code === "PERMISSION_CURRENT_CONFLICT" ||
          code === "PERMISSION_CURRENT_INVALID"
        ) {
          fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "currentBinding", "stale");
        }
        if (code === "AGENT_INPUT_INVALID") {
          fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "revalidate", "currentBinding", "invalid_shape");
        }
        fail("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE", "revalidate", "currentBinding", "unavailable");
      }
      const view = decodeInspectView(raw);
      if (!view) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "currentBinding", "stale");
      }
      return view;
    };

    const issue = async (raw: unknown): Promise<PublishedPermissionSnapshotV1> => {
      const closed = readClosed(raw, ISSUE_KEYS);
      if (!closed || !Object.is(closed.get("schemaVersion"), 1)) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "issue", "composition", "invalid_shape");
      }
      const compositionRef = decodeRef(closed.get("compositionRef"), COMPOSITION_KIND);
      if (!compositionRef) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "issue", "composition", "invalid_shape");
      }
      const firstView = await readComposition(compositionRef, "issue");
      rejectPresentIslands(firstView, "issue");
      const firstHost = readHost("issue");
      const firstHardDeny = readHardDeny("issue");
      const value = projectValue(firstView.binding, firstHost, firstHardDeny, "issue");
      const secondView = await readComposition(compositionRef, "issue");
      const secondHost = readHost("issue");
      const secondHardDeny = readHardDeny("issue");
      if (
        !sameBinding(firstView.binding, secondView.binding) ||
        !sameBinding(firstHost, secondHost) ||
        !sameBinding(firstHardDeny, secondHardDeny)
      ) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "issue", "composition", "stale");
      }
      let persisted: unknown;
      try {
        persisted = await persist(Object.freeze({
          schemaVersion: 1,
          value,
        }));
      } catch {
        fail("PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE", "issue", "composition", "persistence");
      }
      if (persistFailed(persisted)) {
        fail("PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE", "issue", "composition", "persistence");
      }
      const storedPersist = decodePersistResult(persisted);
      if (!storedPersist) {
        fail("PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE", "issue", "composition", "persistence");
      }
      const loaded = await readStored(
        storedPersist.publication.candidateRef,
        "issue",
        "PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE",
      );
      if (
        loaded.ref.id !== loaded.hash ||
        loaded.hash !== storedPersist.publication.contentHash ||
        !sameRef(loaded.ref, storedPersist.publication.candidateRef)
      ) {
        fail("PERMISSION_SNAPSHOT_INTEGRITY_INVALID", "issue", "composition", "integrity");
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        publicationVersion: "permission-snapshot-publication-v1" as const,
        candidateRef: copyRef(storedPersist.publication.candidateRef),
        contentHash: storedPersist.publication.contentHash,
      });
    };

    const get = async (raw: unknown): Promise<PermissionSnapshotV1> => {
      const closed = readClosed(raw, GET_KEYS);
      if (!closed || !Object.is(closed.get("schemaVersion"), 1)) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "get", "composition", "invalid_shape");
      }
      const ref = decodeRef(closed.get("ref"), SNAPSHOT_KIND);
      if (!ref) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "get", "composition", "invalid_shape");
      }
      return readStored(ref, "get", "PERMISSION_SNAPSHOT_NOT_FOUND");
    };

    const revalidate = async (raw: unknown) => {
      const closed = readClosed(raw, REVALIDATE_KEYS);
      if (!closed || !Object.is(closed.get("schemaVersion"), 1)) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "revalidate", "currentBinding", "invalid_shape");
      }
      const contextRef = decodeRef(closed.get("contextRef"), CONTEXT_KIND);
      const ref = decodeRef(closed.get("ref"), SNAPSHOT_KIND);
      if (!contextRef) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "revalidate", "currentBinding", "invalid_shape");
      }
      if (!ref) {
        fail("PERMISSION_SNAPSHOT_INPUT_INVALID", "revalidate", "composition", "invalid_shape");
      }
      const stored = await get(Object.freeze({
        schemaVersion: 1,
        ref,
      }));
      const firstInspect = await inspectBinding(contextRef);
      if (!sameRef(firstInspect.contextRef, contextRef) || !sameRef(firstInspect.currentRef, ref)) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "currentBinding", "stale");
      }
      if (!Object.is(stored.value.parent, null)) {
        fail("PERMISSION_SNAPSHOT_NOT_SUBSET", "revalidate", "parent", "not_subset");
      }
      const compositionSource = stored.value.composition.sourceRef;
      if (compositionSource === null || compositionSource.kind !== COMPOSITION_KIND) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "composition", "stale");
      }
      const liveRef = decodeRef(compositionSource, COMPOSITION_KIND);
      if (!liveRef) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "composition", "stale");
      }
      const liveView = await readComposition(liveRef, "revalidate");
      rejectPresentIslands(liveView, "revalidate");
      const liveHost = readHost("revalidate");
      const liveHardDeny = readHardDeny("revalidate");
      const projected = projectValue(liveView.binding, liveHost, liveHardDeny, "revalidate");
      const hashed = computePermissionSnapshotContentHashV1(Object.freeze({
        schemaVersion: 1,
        value: projected,
      }));
      if (hashed.status !== "ok" || hashed.value.hash !== stored.hash || hashed.value.ref.id !== stored.ref.id) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "composition", "stale");
      }
      const secondInspect = await inspectBinding(contextRef);
      if (
        !sameRef(secondInspect.contextRef, firstInspect.contextRef) ||
        !sameRef(secondInspect.currentRef, firstInspect.currentRef) ||
        !Object.is(secondInspect.relationRevision, firstInspect.relationRevision)
      ) {
        fail("PERMISSION_SNAPSHOT_SOURCE_STALE", "revalidate", "currentBinding", "stale");
      }
      const verified = validateVerifiedPermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: stored.ref,
        hash: stored.hash,
      }));
      if (verified.status !== "ok") {
        fail("PERMISSION_SNAPSHOT_INTEGRITY_INVALID", "revalidate", "composition", "integrity");
      }
      return verified.value;
    };

    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ issue, get, revalidate }),
    });
  } catch {
    return bindFail();
  }
}
