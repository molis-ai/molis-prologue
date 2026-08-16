export type ToolSiblingFailurePolicyV1 = "continue" | "cancel-siblings";

export type ToolSiblingFactV1 = Readonly<{
  readonly ref: string;
  readonly dispatched: boolean;
}>;

export type ToolSiblingCancelValueV1 = Readonly<{
  readonly cancelRefs: readonly string[];
}>;

export type ToolSiblingCancelResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ToolSiblingCancelValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "TOOL_SCHEDULE_INPUT_INVALID" }>;

const POLICIES = Object.freeze(["continue", "cancel-siblings"] as const);
const ROOT_KEYS = Object.freeze(["siblingFailurePolicy", "siblings"] as const);
const SIBLING_KEYS = Object.freeze(["ref", "dispatched"] as const);
const FORBIDDEN = Object.freeze([
  "path",
  "fingerprint",
  "callback",
  "execute",
  "occurredAt",
  "grant",
] as const);

function invalid(): ToolSiblingCancelResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_SCHEDULE_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPolicy(value: unknown): value is ToolSiblingFailurePolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
}

function isRef(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && !value.includes("\0");
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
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

function decodeSibling(input: unknown): ToolSiblingFactV1 | undefined {
  const values = readClosed(input, SIBLING_KEYS);
  if (!values) return undefined;
  const ref = values.get("ref");
  const dispatched = values.get("dispatched");
  if (!isRef(ref) || typeof dispatched !== "boolean") return undefined;
  return Object.freeze({ ref, dispatched });
}

function decodeSiblings(input: unknown): ToolSiblingFactV1[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const siblings: ToolSiblingFactV1[] = [];
  const refs = new Set<string>();
  for (let index = 0; index < input.length; index += 1) {
    const sibling = decodeSibling(input[index]);
    if (!sibling) return undefined;
    if (refs.has(sibling.ref)) return undefined;
    refs.add(sibling.ref);
    siblings.push(sibling);
  }
  return siblings;
}

export function classifyToolSiblingCancelV1(input: unknown): ToolSiblingCancelResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const policy = root.get("siblingFailurePolicy");
    const siblings = decodeSiblings(root.get("siblings"));
    if (!isPolicy(policy) || !siblings) return invalid();
    const cancelRefs =
      policy === "continue"
        ? []
        : siblings.filter((sibling) => sibling.dispatched === false).map((sibling) => sibling.ref);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        cancelRefs: Object.freeze(cancelRefs),
      }),
    });
  } catch {
    return invalid();
  }
}
