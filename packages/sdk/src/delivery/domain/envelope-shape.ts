export type DeliveryKindV1 =
  | "notify"
  | "request"
  | "response"
  | "handoff"
  | "status"
  | "cancel_request"
  | "inject_items";

export type DeliveryInlineMediaTypeV1 = "text/plain" | "application/json";

export type DeliveryBodyV1 =
  | Readonly<{ readonly kind: "inline"; readonly mediaType: DeliveryInlineMediaTypeV1; readonly text: string }>
  | Readonly<{ readonly kind: "resource" }>;

export type DeliveryInjectionItemV1 =
  | Readonly<{
      readonly kind: "text";
      readonly text: string;
      readonly provenanceCode: string;
      readonly instructionRole: "data";
    }>
  | Readonly<{
      readonly kind: "resource";
      readonly provenanceCode: string;
      readonly instructionRole: "data";
    }>;

export type DeliveryEnvelopeShapeV1 = Readonly<{
  readonly kind: DeliveryKindV1;
  readonly body?: DeliveryBodyV1;
  readonly injectedItems?: readonly DeliveryInjectionItemV1[];
  readonly labels?: Readonly<Record<string, string>>;
}>;

export type DeliveryEnvelopeShapeErrorCodeV1 =
  | "DELIVERY_INVALID"
  | "DELIVERY_PAYLOAD_TOO_LARGE"
  | "DELIVERY_INJECTION_INVALID"
  | "DELIVERY_INJECTION_TOO_LARGE";

export type DeliveryEnvelopeShapeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeShapeV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEnvelopeShapeErrorCodeV1 }>;

export const DELIVERY_INLINE_TEXT_LIMIT_BYTES = 16384;
const MAX_INJECT_ITEMS = 64;
const MAX_LABELS = 16;
const MAX_LABEL_KEY = 64;
const MAX_LABEL_VALUE = 256;

const KINDS = Object.freeze([
  "notify",
  "request",
  "response",
  "handoff",
  "status",
  "cancel_request",
  "inject_items",
] as const);
const MEDIA_TYPES = Object.freeze(["text/plain", "application/json"] as const);
const ROOT_REQUIRED = Object.freeze(["kind"] as const);
const ROOT_OPTIONAL = Object.freeze(["body", "injectedItems", "labels"] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "appId",
  "principalId",
  "hopCount",
  "createdAt",
  "expiresAt",
  "fingerprint",
] as const);
const INLINE_KEYS = Object.freeze(["kind", "mediaType", "text"] as const);
const RESOURCE_BODY_KEYS = Object.freeze(["kind"] as const);
const TEXT_ITEM_KEYS = Object.freeze(["kind", "text", "provenanceCode", "instructionRole"] as const);
const RESOURCE_ITEM_KEYS = Object.freeze(["kind", "provenanceCode", "instructionRole"] as const);

const TEXT_ENCODER = new TextEncoder();

function invalid(): DeliveryEnvelopeShapeResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function tooLarge(): DeliveryEnvelopeShapeResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_PAYLOAD_TOO_LARGE" as const });
}

function injectInvalid(): DeliveryEnvelopeShapeResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INJECTION_INVALID" as const });
}

function injectTooLarge(): DeliveryEnvelopeShapeResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INJECTION_TOO_LARGE" as const });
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

function isNoNulString(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0");
}

function isProvenance(value: unknown): value is string {
  return isNoNulString(value) && value.length >= 1;
}

function isKind(value: unknown): value is DeliveryKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isMediaType(value: unknown): value is DeliveryInlineMediaTypeV1 {
  return typeof value === "string" && (MEDIA_TYPES as readonly string[]).includes(value);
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

function decodeLabels(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const labels: Record<string, string> = {};
    let count = 0;
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      if ((FORBIDDEN as readonly string[]).includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      const value = descriptor.value;
      if (!isNoNulString(key) || utf8Length(key) < 1 || utf8Length(key) > MAX_LABEL_KEY) return undefined;
      if (!isNoNulString(value) || utf8Length(value) > MAX_LABEL_VALUE) return undefined;
      count += 1;
      if (count > MAX_LABELS) return undefined;
      labels[key] = value;
    }
    return Object.freeze(labels);
  } catch {
    return undefined;
  }
}

function decodeBody(input: unknown): DeliveryBodyV1 | "payload" | undefined {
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
    if (kindDescriptor.value === "resource") {
      const values = readClosed(input, RESOURCE_BODY_KEYS);
      return values ? Object.freeze({ kind: "resource" as const }) : undefined;
    }
    if (kindDescriptor.value !== "inline") return undefined;
    const values = readClosed(input, INLINE_KEYS);
    if (!values) return undefined;
    const mediaType = values.get("mediaType");
    const text = values.get("text");
    if (!isMediaType(mediaType) || !isNoNulString(text)) return undefined;
    if (utf8Length(text) > DELIVERY_INLINE_TEXT_LIMIT_BYTES) return "payload";
    return Object.freeze({ kind: "inline" as const, mediaType, text });
  } catch {
    return undefined;
  }
}

function decodeInjectItem(input: unknown): DeliveryInjectionItemV1 | "payload" | undefined {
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
    if (kindDescriptor.value === "resource") {
      const values = readClosed(input, RESOURCE_ITEM_KEYS);
      if (!values) return undefined;
      const provenanceCode = values.get("provenanceCode");
      const instructionRole = values.get("instructionRole");
      if (!isProvenance(provenanceCode) || instructionRole !== "data") return undefined;
      return Object.freeze({ kind: "resource" as const, provenanceCode, instructionRole: "data" as const });
    }
    if (kindDescriptor.value !== "text") return undefined;
    const values = readClosed(input, TEXT_ITEM_KEYS);
    if (!values) return undefined;
    const text = values.get("text");
    const provenanceCode = values.get("provenanceCode");
    const instructionRole = values.get("instructionRole");
    if (!isNoNulString(text) || !isProvenance(provenanceCode) || instructionRole !== "data") return undefined;
    if (utf8Length(text) > DELIVERY_INLINE_TEXT_LIMIT_BYTES) return "payload";
    return Object.freeze({ kind: "text" as const, text, provenanceCode, instructionRole: "data" as const });
  } catch {
    return undefined;
  }
}

function decodeInjectItems(
  input: unknown,
): readonly DeliveryInjectionItemV1[] | "too-large" | "invalid" | "payload" {
  if (!Array.isArray(input)) return "invalid";
  if (input.length < 1 || input.length > MAX_INJECT_ITEMS) return "too-large";
  const items: DeliveryInjectionItemV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const item = decodeInjectItem(input[index]);
    if (item === "payload") return "payload";
    if (!item) return "invalid";
    items.push(item);
  }
  return Object.freeze(items);
}

export function validateDeliveryEnvelopeShapeV1(input: unknown): DeliveryEnvelopeShapeResultV1 {
  try {
    const root = readClosed(input, ROOT_REQUIRED, ROOT_OPTIONAL);
    if (!root) return invalid();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalid();
    const hasBody = root.has("body");
    const hasItems = root.has("injectedItems");
    if (kind === "inject_items") {
      if (hasBody || !hasItems) return invalid();
      const items = decodeInjectItems(root.get("injectedItems"));
      if (items === "too-large") return injectTooLarge();
      if (items === "payload") return tooLarge();
      if (items === "invalid") return injectInvalid();
      const value: {
        kind: "inject_items";
        injectedItems: readonly DeliveryInjectionItemV1[];
        labels?: Readonly<Record<string, string>>;
      } = { kind, injectedItems: items };
      if (root.has("labels")) {
        const labels = decodeLabels(root.get("labels"));
        if (!labels) return invalid();
        value.labels = labels;
      }
      return Object.freeze({ status: "ok" as const, value: Object.freeze(value) });
    }
    if (!hasBody || hasItems) return invalid();
    const body = decodeBody(root.get("body"));
    if (body === "payload") return tooLarge();
    if (!body) return invalid();
    const value: {
      kind: Exclude<DeliveryKindV1, "inject_items">;
      body: DeliveryBodyV1;
      labels?: Readonly<Record<string, string>>;
    } = { kind, body };
    if (root.has("labels")) {
      const labels = decodeLabels(root.get("labels"));
      if (!labels) return invalid();
      value.labels = labels;
    }
    return Object.freeze({ status: "ok" as const, value: Object.freeze(value) });
  } catch {
    return invalid();
  }
}
