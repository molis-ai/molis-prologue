export type HookP0EventTypeV1 =
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "SessionStart"
  | "SessionEnd"
  | "Stop"
  | "StopFailure";

export type HookOutcomeKindV1 = "continue" | "block" | "rewrite";

export type HookAnnotationV1 = Readonly<{
  readonly key: string;
  readonly value: string;
}>;

export type HookOutcomeV1 =
  | Readonly<{ readonly kind: "continue"; readonly annotations?: readonly HookAnnotationV1[] }>
  | Readonly<{ readonly kind: "block"; readonly reasonCode: string }>
  | Readonly<{
      readonly kind: "rewrite";
      readonly canonicalInput: Readonly<Record<string, unknown>>;
      readonly annotations?: readonly HookAnnotationV1[];
    }>;

export type HookOutcomeErrorCodeV1 = "HOOK_OUTPUT_INVALID" | "HOOK_EVENT_UNSUPPORTED";

export type HookOutcomeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<{ readonly outcome: HookOutcomeV1 }> }>
  | Readonly<{ readonly status: "error"; readonly code: HookOutcomeErrorCodeV1 }>;

const P0_EVENTS = Object.freeze([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "SessionStart",
  "SessionEnd",
  "Stop",
  "StopFailure",
] as const);
const P1_EVENTS = Object.freeze([
  "UserPromptSubmit",
  "PreCompact",
  "PostCompact",
  "SubagentStart",
  "SubagentFinalize",
  "SubagentStop",
  "TaskCreated",
  "TaskCompleted",
  "SubagentEnd",
  "TaskAssigned",
] as const);
const ROOT_KEYS = Object.freeze(["eventType", "outcome"] as const);
const ANNOTATION_KEYS = Object.freeze(["key", "value"] as const);
const CONTINUE_OPTIONAL = Object.freeze(["annotations"] as const);
const REWRITE_REQUIRED = Object.freeze(["kind", "canonicalInput"] as const);
const REWRITE_OPTIONAL = Object.freeze(["annotations"] as const);
const BLOCK_KEYS = Object.freeze(["kind", "reasonCode"] as const);
const FORBIDDEN = Object.freeze(["owner", "callback", "execute", "grant", "fingerprint", "latest"] as const);
const MAX_ANNOTATIONS = 64;
const MAX_UTF8 = 256;

const TEXT_ENCODER = new TextEncoder();

function invalid(): HookOutcomeResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function unsupported(): HookOutcomeResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_EVENT_UNSUPPORTED" as const });
}

function ok(outcome: HookOutcomeV1): HookOutcomeResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ outcome }),
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isBoundedString(value: unknown, min: number, max: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    utf8Length(value) >= min &&
    utf8Length(value) <= max
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeAnnotations(input: unknown): readonly HookAnnotationV1[] | undefined {
  if (!Array.isArray(input) || input.length > MAX_ANNOTATIONS) return undefined;
  const items: HookAnnotationV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const values = readClosed(input[index], ANNOTATION_KEYS);
    if (!values) return undefined;
    const key = values.get("key");
    const value = values.get("value");
    if (!isBoundedString(key, 1, MAX_UTF8) || !isBoundedString(value, 0, MAX_UTF8)) return undefined;
    items.push(Object.freeze({ key, value }));
  }
  return Object.freeze(items);
}

function freezePlainObject(input: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const copy: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      copy[key] = descriptor.value;
    }
    return Object.freeze(copy);
  } catch {
    return undefined;
  }
}

function decodeOutcome(input: unknown): HookOutcomeV1 | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return undefined;
    }
    const kind = kindDescriptor.value;
    if (kind === "continue") {
      const values = readClosed(input, ["kind"], CONTINUE_OPTIONAL);
      if (!values) return undefined;
      if (!values.has("annotations")) return Object.freeze({ kind: "continue" as const });
      const annotations = decodeAnnotations(values.get("annotations"));
      if (!annotations) return undefined;
      return Object.freeze({ kind: "continue" as const, annotations });
    }
    if (kind === "block") {
      const values = readClosed(input, BLOCK_KEYS);
      if (!values) return undefined;
      const reasonCode = values.get("reasonCode");
      if (!isBoundedString(reasonCode, 1, MAX_UTF8)) return undefined;
      return Object.freeze({ kind: "block" as const, reasonCode });
    }
    if (kind === "rewrite") {
      const values = readClosed(input, REWRITE_REQUIRED, REWRITE_OPTIONAL);
      if (!values) return undefined;
      const canonicalInput = freezePlainObject(values.get("canonicalInput"));
      if (!canonicalInput) return undefined;
      if (!values.has("annotations")) {
        return Object.freeze({ kind: "rewrite" as const, canonicalInput });
      }
      const annotations = decodeAnnotations(values.get("annotations"));
      if (!annotations) return undefined;
      return Object.freeze({ kind: "rewrite" as const, canonicalInput, annotations });
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function allowedKind(eventType: HookP0EventTypeV1, kind: HookOutcomeKindV1): boolean {
  if (eventType === "PreToolUse") return true;
  if (eventType === "SessionStart") return kind === "continue" || kind === "block";
  return kind === "continue";
}

export function classifyHookOutcomeV1(input: unknown): HookOutcomeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const eventType = root.get("eventType");
    if (typeof eventType === "string" && (P1_EVENTS as readonly string[]).includes(eventType)) {
      return unsupported();
    }
    if (typeof eventType !== "string" || !(P0_EVENTS as readonly string[]).includes(eventType)) {
      return unsupported();
    }
    const outcome = decodeOutcome(root.get("outcome"));
    if (!outcome) return invalid();
    if (!allowedKind(eventType as HookP0EventTypeV1, outcome.kind)) return invalid();
    return ok(outcome);
  } catch {
    return invalid();
  }
}
