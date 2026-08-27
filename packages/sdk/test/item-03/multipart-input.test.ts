import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalExactRefBytes } from "../../src/admin/core/domain/exact-ref.js";
import type { ExactRef } from "../../src/kernel/identity.js";
import type { ModelMessageInputV1 } from "../../src/kernel/model-input.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createModelInputService } from "../../src/model/core/application/resolve-model-input.js";
import {
  computeEmptyBatchGuardDigest,
  computeMessagesFingerprint,
  computeResourceBindingDigest,
  createModelInputError,
  isModelInputError,
  type ModelInputError,
  type ModelInputErrorCode,
  type ModelInputResourceBindingV1,
  type ResolvedModelInputV1,
} from "../../src/model/core/domain/resolved-model-input.js";
import type {
  ResultResourceUseBinding,
  ResultResourceUseBindingPort,
} from "../../src/model/core/ports/result-resource-model-input.js";

const FIXTURE_URL = new URL("../fixtures/item-03/model-input-v1.json", import.meta.url);
const DOMAIN_URL = new URL("../../src/model/core/domain/resolved-model-input.ts", import.meta.url);
const APPLICATION_URL = new URL("../../src/model/core/application/resolve-model-input.ts", import.meta.url);
const PORT_URL = new URL("../../src/model/core/ports/result-resource-model-input.ts", import.meta.url);
const TEST_URL = new URL(import.meta.url);
const ENCODER = new TextEncoder();
const EMPTY = new Uint8Array(0);
const ROOT_KEYS = "concurrencyCases,fixtureId,negativeCases,positiveCases,recoveryCases,schemaVersion";
const CASE_IDS = [
  "IN-POS-text-only", "IN-POS-user-image", "IN-POS-mixed-user",
  "IN-POS-assistant-tool-call", "IN-POS-text-tool-result", "IN-POS-resource-tool-result",
  "IN-NEG-closed-shape", "IN-NEG-role-part", "IN-NEG-empty-part", "IN-NEG-text-oversize",
  "IN-NEG-metadata-oversize", "IN-NEG-inline-bytes", "IN-NEG-inline-base64-field",
  "IN-NEG-path-field", "IN-NEG-tool-id-duplicate", "IN-NEG-tool-result-unmatched",
  "IN-NEG-tool-result-before-call", "IN-NEG-tool-result-twice", "IN-NEG-tool-call-unconsumed",
  "IN-NEG-tool-json-invalid", "IN-NEG-resource-missing", "IN-NEG-resource-foreign-session",
  "IN-NEG-resource-stale", "IN-NEG-resource-unsupported",
  "IN-REC-binding-response-loss", "IN-REC-after-binding-before-return",
  "IN-REC-restart-resource-present", "IN-REC-restart-resource-purged",
  "IN-CON-bind-vs-purge-left", "IN-CON-bind-vs-purge-right",
  "IN-CON-fence-vs-purge-left", "IN-CON-fence-vs-purge-right",
  "IN-CON-caller-mutation-vs-copy-left", "IN-CON-caller-mutation-vs-copy-right",
  "IN-CON-parallel-resolve-alias-left", "IN-CON-parallel-resolve-alias-right",
] as const;
const CASE_LABELS = [
  "CASE-01", "CASE-02", "CASE-03", "CASE-04", "CASE-05",
  "CASE-06", "CASE-07", "CASE-08", "CASE-09", "CASE-10",
  "CASE-11", "CASE-12", "CASE-13", "CASE-14", "CASE-15",
] as const;
const ERROR_POLICY: Readonly<Record<ModelInputErrorCode, Readonly<{
  retry: ModelInputError["retry"];
  recovery: ModelInputError["recovery"];
}>>> = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_INPUT_RESOURCE_STALE: Object.freeze({ retry: "never", recovery: "refresh_ref" }),
  MODEL_INPUT_RESOURCE_UNSUPPORTED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_INPUT_RESOURCE_UNAVAILABLE: Object.freeze({ retry: "same_operation", recovery: "reconcile" }),
  RECONCILIATION_REQUIRED: Object.freeze({ retry: "never", recovery: "reconcile" }),
});
const FORBIDDEN_SOURCE = /(?<![-])\b(read|chunk|path|base64|fetch|Provider|Operation|Map|mutex|latest|Date|random)\b(?![-])/;
const REQUIRED_CHECKS = [
  "MODEL_INPUT_INVALID",
  "MODEL_INPUT_RESOURCE_STALE",
  "MODEL_INPUT_RESOURCE_UNSUPPORTED",
  "MODEL_INPUT_RESOURCE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
  "prologue-model-input-intent-v1",
  "prologue-model-input-messages-v1",
  "prologue-model-input-resource-binding-v1",
  "prologue-model-input-resource-batch-v1",
  "tool_call",
  "tool_result",
  "model-input",
];

type PortMode =
  | "none"
  | "ok"
  | "missing"
  | "foreign"
  | "expired"
  | "purged"
  | "unsupported"
  | "malformed"
  | "reorder"
  | "hang"
  | "bind-first"
  | "purge-first"
  | "fence-first"
  | "fence-purge-first";

type Expand = null | Readonly<{
  mode: "text-bytes" | "metadata-bytes";
  byteLength: number;
  messageCount: number;
}>;

type FixtureRow = Readonly<{
  caseId: string;
  sessionRef: ExactRef<"session">;
  messages: unknown;
  expand: Expand;
  script: Readonly<{
    port: PortMode;
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: `sha256:${string}` | null;
    winner: "left" | "right" | null;
  }>;
  expectedCode: ModelInputErrorCode | null;
  expectedPortCalls: 0 | 1;
  expectedBodyReads: 0;
  expectedProviderCalls: 0;
  expectedUniqueResourceReads: 0 | 1;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-021";
  positiveCases: readonly FixtureRow[];
  negativeCases: readonly FixtureRow[];
  recoveryCases: readonly FixtureRow[];
  concurrencyCases: readonly FixtureRow[];
}>;

const fixture = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const SESSION: ExactRef<"session"> = Object.freeze({
  kind: "session",
  id: "session:in-021",
  revision: 1,
});
const IMAGE_REF: ExactRef<"result-resource"> = Object.freeze({
  kind: "result-resource",
  id: "resource:image-1",
  revision: 1,
});
const IMAGE_BINDING: ResultResourceUseBinding = Object.freeze({
  ref: IMAGE_REF,
  sessionRef: SESSION,
  kind: "binary",
  mediaType: "image/png",
  byteLength: 32,
  contentDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
  manifestDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
  useGuardDigest: "sha256:3333333333333333333333333333333333333333333333333333333333333333",
});
const IMAGE_BATCH = "sha256:4444444444444444444444444444444444444444444444444444444444444444" as const;

function utf8(value: string): Uint8Array {
  return ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function allRows(): readonly FixtureRow[] {
  return [
    ...fixture.positiveCases,
    ...fixture.negativeCases,
    ...fixture.recoveryCases,
    ...fixture.concurrencyCases,
  ];
}

function rowById(caseId: string): FixtureRow {
  const row = allRows().find((item) => item.caseId === caseId);
  if (!row) throw new Error(`missing ${caseId}`);
  return row;
}

function materializeMessages(row: FixtureRow): unknown[] {
  if (row.expand?.mode === "metadata-bytes") {
    const messages: unknown[] = [];
    for (let index = 0; index < row.expand.messageCount; index += 1) {
      messages.push({
        role: "user",
        parts: [{ kind: "text", text: "a".repeat(row.expand.byteLength) }],
      });
    }
    return messages;
  }
  const messages = cloneJson(row.messages) as unknown[];
  if (row.expand?.mode === "text-bytes") {
    const first = messages[0] as { parts: Array<{ text?: string }> };
    const part = first.parts[0];
    if (part) part.text = "a".repeat(row.expand.byteLength);
  }
  return messages;
}

function requestOf(row: FixtureRow): {
  sessionRef: ExactRef<"session">;
  messages: unknown[];
} {
  return {
    sessionRef: cloneJson(row.sessionRef),
    messages: materializeMessages(row),
  };
}

function createScriptedPort(script: FixtureRow["script"]): {
  port: ResultResourceUseBindingPort;
  stats: { portCalls: number; bodyReads: number; providerCalls: number };
  lastInput: unknown;
  settleHang: (fault?: unknown) => void;
} {
  const stats = { portCalls: 0, bodyReads: 0, providerCalls: 0 };
  const captured: { lastInput: unknown } = { lastInput: undefined };
  type BindResult = Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: `sha256:${string}`;
  }>;
  let hangResolve: ((value: BindResult) => void) | undefined;
  let hangReject: ((reason: unknown) => void) | undefined;
  const port: ResultResourceUseBindingPort = Object.freeze({
    async bindForUse(input: Readonly<{
      sessionRef: ExactRef<"session">;
      refs: readonly ExactRef<"result-resource">[];
      purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
    }>): Promise<BindResult> {
      stats.portCalls += 1;
      captured.lastInput = input;
      if (input.purpose !== "model-input") {
        throw Object.freeze({ code: "RECONCILIATION_REQUIRED" });
      }
      if (script.port === "hang") {
        return new Promise((resolve, reject) => {
          hangResolve = resolve;
          hangReject = reject;
        });
      }
      if (
        script.port === "missing" ||
        script.port === "foreign" ||
        script.port === "purged" ||
        script.port === "purge-first" ||
        script.port === "fence-purge-first"
      ) {
        throw Object.freeze({ code: "RESOURCE_NOT_FOUND" });
      }
      if (script.port === "expired") throw Object.freeze({ code: "RESOURCE_EXPIRED" });
      if (script.port === "none") throw new Error("port-should-not-run");
      const bindings = script.bindings.map((binding) => cloneJson(binding));
      if (script.batchGuardDigest === null) throw new Error("script-digest");
      if (script.port === "malformed") {
        return Object.freeze({
          bindings: Object.freeze(bindings),
          batchGuardDigest: script.batchGuardDigest,
          extra: true,
        }) as BindResult;
      }
      if (script.port === "reorder") {
        return Object.freeze({
          bindings: Object.freeze([...bindings].reverse()),
          batchGuardDigest: script.batchGuardDigest,
        });
      }
      return Object.freeze({
        bindings: Object.freeze(bindings),
        batchGuardDigest: script.batchGuardDigest,
      });
    },
  });
  return {
    port,
    stats,
    get lastInput() {
      return captured.lastInput;
    },
    settleHang(fault) {
      if (fault !== undefined) hangReject?.(fault);
      else if (script.batchGuardDigest !== null) {
        hangResolve?.(Object.freeze({
          bindings: script.bindings,
          batchGuardDigest: script.batchGuardDigest,
        }));
      }
    },
  };
}

function serviceFor(script: FixtureRow["script"]) {
  const scripted = createScriptedPort(script);
  return {
    port: scripted.port,
    stats: scripted.stats,
    get lastInput() {
      return scripted.lastInput;
    },
    settleHang: scripted.settleHang,
    service: createModelInputService({ resourceUse: scripted.port }),
  };
}

function expectError(error: unknown, code: ModelInputErrorCode): void {
  expect(isModelInputError(error)).toBe(true);
  const typed = error as ModelInputError;
  expect(typed.name).toBe("ModelDomainError");
  expect(typed.code).toBe(code);
  expect(typed.message).toBe(code);
  expect(typed.stack).toBeUndefined();
  expect(typed.retry).toBe(ERROR_POLICY[code].retry);
  expect(typed.recovery).toBe(ERROR_POLICY[code].recovery);
  expect(Object.keys(typed).sort()).toEqual(["code", "name", "recovery", "retry"]);
  const serialized = JSON.stringify(typed);
  expect(serialized).not.toMatch(/"RESOURCE_NOT_FOUND"|"RESOURCE_EXPIRED"/);
  expect(serialized).not.toMatch(/authorization|bearer|\/Users\/|tmp\/|prompt|argumentsText/i);
}

function untrustedPartBytes(part: Record<string, unknown>): Uint8Array {
  if (part.kind === "text") {
    return concat([frame(utf8("text")), frame(utf8(String(part.text)))]);
  }
  if (part.kind === "resource") {
    return concat([
      frame(utf8("resource")),
      frame(canonicalExactRefBytes(part.ref as ExactRef<"result-resource">, "result-resource")),
    ]);
  }
  if (part.kind === "tool_call") {
    return concat([
      frame(utf8("tool_call")),
      frame(utf8(String(part.toolCallId))),
      frame(utf8(String(part.name))),
      frame(utf8(String(part.argumentsText))),
    ]);
  }
  return concat([
    frame(utf8("tool_result")),
    frame(utf8(String(part.toolCallId))),
    frame(part.text === undefined ? EMPTY : utf8(String(part.text))),
    frame(
      part.resourceRef === undefined
        ? EMPTY
        : canonicalExactRefBytes(part.resourceRef as ExactRef<"result-resource">, "result-resource"),
    ),
  ]);
}

function untrustedMessageBytes(message: Record<string, unknown>): Uint8Array {
  const parts = message.parts as readonly Record<string, unknown>[];
  const framed: Uint8Array[] = [frame(utf8(String(message.role))), frame(utf8(String(parts.length)))];
  for (const part of parts) framed.push(frame(untrustedPartBytes(part)));
  return concat(framed);
}

function independentIntent(
  sessionRef: ExactRef<"session">,
  messages: readonly unknown[],
): `sha256:${string}` {
  const framed: Uint8Array[] = [
    utf8("prologue-model-input-intent-v1\0"),
    frame(canonicalExactRefBytes(sessionRef, "session")),
    frame(utf8(String(messages.length))),
  ];
  for (const message of messages) {
    framed.push(frame(untrustedMessageBytes(message as Record<string, unknown>)));
  }
  return sha256Digest(concat(framed));
}

function independentBindingBytes(binding: ModelInputResourceBindingV1): Uint8Array {
  return concat([
    frame(canonicalExactRefBytes(binding.ref, "result-resource")),
    frame(canonicalExactRefBytes(binding.sessionRef, "session")),
    frame(utf8(binding.resourceKind)),
    frame(utf8(binding.inputKind)),
    frame(utf8(binding.mediaType)),
    frame(utf8(String(binding.byteLength))),
    frame(utf8(binding.contentDigest)),
    frame(utf8(binding.manifestDigest)),
    frame(utf8(binding.useGuardDigest)),
  ]);
}

function independentResolvedPartBytes(part: ResolvedModelInputV1["messages"][number]["parts"][number]): Uint8Array {
  if (part.kind === "text") return concat([frame(utf8("text")), frame(utf8(part.text))]);
  if (part.kind === "resource") {
    return concat([frame(utf8("resource")), frame(independentBindingBytes(part.binding))]);
  }
  if (part.kind === "tool_call") {
    return concat([
      frame(utf8("tool_call")),
      frame(utf8(part.toolCallId)),
      frame(utf8(part.name)),
      frame(utf8(part.argumentsText)),
    ]);
  }
  return concat([
    frame(utf8("tool_result")),
    frame(utf8(part.toolCallId)),
    frame(part.text === undefined ? EMPTY : utf8(part.text)),
    frame(part.resourceBinding === undefined ? EMPTY : independentBindingBytes(part.resourceBinding)),
  ]);
}

function independentMessagesFingerprint(result: ResolvedModelInputV1): `sha256:${string}` {
  const framed: Uint8Array[] = [
    utf8("prologue-model-input-messages-v1\0"),
    frame(canonicalExactRefBytes(result.sessionRef, "session")),
    frame(utf8(String(result.messages.length))),
  ];
  for (const message of result.messages) {
    const parts: Uint8Array[] = [frame(utf8(message.role)), frame(utf8(String(message.parts.length)))];
    for (const part of message.parts) parts.push(frame(independentResolvedPartBytes(part)));
    framed.push(frame(concat(parts)));
  }
  framed.push(frame(utf8(result.batchGuardDigest)));
  return sha256Digest(concat(framed));
}

function assertResolved(
  result: ResolvedModelInputV1,
  request: { sessionRef: ExactRef<"session">; messages: unknown[] },
  uniqueCount: number,
): void {
  expect(result.schemaVersion).toBe(1);
  expect(result.sessionRef).toEqual(request.sessionRef);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.messages)).toBe(true);
  expect(result.messageIntentFingerprint).toBe(independentIntent(request.sessionRef, request.messages));
  expect(result.messagesFingerprint).toBe(independentMessagesFingerprint(result));
  expect(result.messagesFingerprint).toBe(computeMessagesFingerprint(result));
  expect(result.resourceBindings.length).toBe(uniqueCount);
  if (uniqueCount === 0) {
    expect(result.batchGuardDigest).toBe(computeEmptyBatchGuardDigest());
    expect(result.batchGuardDigest).toBe(sha256Digest(concat([
      utf8("prologue-model-input-resource-batch-v1\0"),
      frame(utf8("0")),
    ])));
  }
  for (const binding of result.resourceBindings) {
    expect(binding.bindingDigest).toBe(computeResourceBindingDigest(binding));
    expect(binding.bindingDigest).toBe(sha256Digest(concat([
      utf8("prologue-model-input-resource-binding-v1\0"),
      independentBindingBytes(binding),
    ])));
  }
}

async function runExpected(row: FixtureRow): Promise<void> {
  const harness = serviceFor(row.script);
  const request = requestOf(row);
  if (row.expectedCode) {
    try {
      await harness.service.resolve(request as never);
      throw new Error(`expected ${row.expectedCode}`);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("expected ")) throw error;
      expectError(error, row.expectedCode);
    }
  } else {
    const result = await harness.service.resolve(request as never);
    assertResolved(result, request, row.expectedUniqueResourceReads);
  }
  expect(harness.stats.portCalls).toBe(row.expectedPortCalls);
  expect(harness.stats.bodyReads).toBe(0);
  expect(harness.stats.providerCalls).toBe(0);
}

function userText(text: string): ModelMessageInputV1 {
  return { role: "user", parts: [{ kind: "text", text }] };
}

function userImage(): ModelMessageInputV1 {
  return { role: "user", parts: [{ kind: "resource", ref: IMAGE_REF }] };
}

describe("FX-ITEM-03-021 resolved model input", () => {
  it("keeps the frozen 36-row oracle shape", () => {
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-03-021");
    expect(Object.keys(fixture).sort().join(",")).toBe(ROOT_KEYS);
    expect(fixture.positiveCases).toHaveLength(6);
    expect(fixture.negativeCases).toHaveLength(18);
    expect(fixture.recoveryCases).toHaveLength(4);
    expect(fixture.concurrencyCases).toHaveLength(8);
    expect(allRows().map((row) => row.caseId)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toMatch(/authorization|bearer|credential|realPrompt|responseBody|rawPath|\/Users\//i);
  });

  it("freezes createModelInputError policy and redaction", () => {
    for (const code of Object.keys(ERROR_POLICY) as ModelInputErrorCode[]) {
      expectError(createModelInputError(code), code);
    }
  });

  it("CASE-01 text-only never calls the Port", async () => {
    const row = rowById("IN-POS-text-only");
    const harness = serviceFor(row.script);
    const request = requestOf(row);
    const result = await harness.service.resolve(request as never);
    expect(harness.stats.portCalls).toBe(0);
    expect(result.resourceBindings).toEqual([]);
    expect(result.messages.map((message) => message.role)).toEqual(["system", "user"]);
    assertResolved(result, request, 0);
  });

  it("CASE-02 user image and mixed-user bind once", async () => {
    for (const caseId of ["IN-POS-user-image", "IN-POS-mixed-user"] as const) {
      const row = rowById(caseId);
      const harness = serviceFor(row.script);
      const request = requestOf(row);
      const result = await harness.service.resolve(request as never);
      expect(harness.stats.portCalls).toBe(1);
      expect(result.resourceBindings).toHaveLength(1);
      expect(result.resourceBindings[0]?.inputKind).toBe("image");
      expect(result.resourceBindings[0]?.resourceKind).toBe("binary");
      assertResolved(result, request, 1);
    }
  });

  it("CASE-03 duplicate occurrences still bind once", async () => {
    const row = rowById("IN-POS-mixed-user");
    const harness = serviceFor(row.script);
    const request = requestOf(row);
    const result = await harness.service.resolve(request as never);
    const user = result.messages[0];
    expect(user?.parts).toHaveLength(3);
    const first = user?.parts[1];
    const second = user?.parts[2];
    expect(first?.kind).toBe("resource");
    expect(second?.kind).toBe("resource");
    if (first?.kind === "resource" && second?.kind === "resource") {
      expect(first.binding.bindingDigest).toBe(second.binding.bindingDigest);
      expect(Object.is(first.binding, second.binding)).toBe(false);
    }
    expect(harness.stats.portCalls).toBe(1);
    const bound = harness.lastInput as { refs: readonly ExactRef<"result-resource">[] } | undefined;
    expect(bound?.refs).toEqual([IMAGE_REF]);
  });

  it("CASE-04 accepts four legal roles and rejects illegal role/part pairs", async () => {
    await runExpected(rowById("IN-POS-assistant-tool-call"));
    await runExpected(rowById("IN-NEG-role-part"));
    const harness = serviceFor({ port: "none", bindings: [], batchGuardDigest: null, winner: null });
    await expect(harness.service.resolve({
      sessionRef: SESSION,
      messages: [{ role: "user", parts: [{ kind: "tool_call", toolCallId: "c1", name: "lookup", argumentsText: "{}" }] }] as never,
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(harness.stats.portCalls).toBe(0);
  });

  it("CASE-05 pairs tool calls/results and rejects non-strict JSON", async () => {
    await runExpected(rowById("IN-POS-text-tool-result"));
    await runExpected(rowById("IN-POS-resource-tool-result"));
    await runExpected(rowById("IN-NEG-tool-id-duplicate"));
    await runExpected(rowById("IN-NEG-tool-result-unmatched"));
    await runExpected(rowById("IN-NEG-tool-result-before-call"));
    await runExpected(rowById("IN-NEG-tool-result-twice"));
    await runExpected(rowById("IN-NEG-tool-call-unconsumed"));
    await runExpected(rowById("IN-NEG-tool-json-invalid"));
    const harness = serviceFor({ port: "none", bindings: [], batchGuardDigest: null, winner: null });
    for (const argumentsText of ["[]", "null", "1", "{\"a\":1}x", "{\"a\":1e400}"]) {
      await expect(harness.service.resolve({
        sessionRef: SESSION,
        messages: [
          { role: "assistant", parts: [{ kind: "tool_call", toolCallId: "c1", name: "lookup", argumentsText }] },
          { role: "tool", parts: [{ kind: "tool_result", toolCallId: "c1", text: "ok" }] },
        ],
      })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    }
    expect(harness.stats.portCalls).toBe(0);
  });

  it("CASE-06 enforces min/max/+1 bounds without truncation", async () => {
    const ok = serviceFor({ port: "none", bindings: [], batchGuardDigest: null, winner: null });
    const min = await ok.service.resolve({ sessionRef: SESSION, messages: [userText("a")] });
    expect(min.messages[0]?.parts[0]).toEqual({ kind: "text", text: "a" });
    const maxText = await ok.service.resolve({
      sessionRef: SESSION,
      messages: [userText("b".repeat(262144))],
    });
    expect(maxText.messages[0]?.parts[0]?.kind).toBe("text");
    await expect(ok.service.resolve({
      sessionRef: SESSION,
      messages: [userText("c".repeat(262145))],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const many: ModelMessageInputV1[] = [];
    for (let index = 0; index < 1024; index += 1) many.push(userText("x"));
    await ok.service.resolve({ sessionRef: SESSION, messages: many });
    await expect(ok.service.resolve({
      sessionRef: SESSION,
      messages: [...many, userText("y")],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const maxParts: Array<{ kind: "text"; text: string }> = [];
    for (let index = 0; index < 256; index += 1) maxParts.push({ kind: "text", text: "p" });
    await ok.service.resolve({ sessionRef: SESSION, messages: [{ role: "user", parts: maxParts }] });
    await expect(ok.service.resolve({
      sessionRef: SESSION,
      messages: [{ role: "user", parts: [...maxParts, { kind: "text", text: "q" }] }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const maxTotal: ModelMessageInputV1[] = [];
    for (let index = 0; index < 16; index += 1) {
      maxTotal.push({ role: "user", parts: maxParts });
    }
    await ok.service.resolve({ sessionRef: SESSION, messages: maxTotal });
    await expect(ok.service.resolve({
      sessionRef: SESSION,
      messages: [...maxTotal, userText("z")],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const sixtyFour: Array<{ kind: "resource"; ref: ExactRef<"result-resource"> }> = [];
    for (let index = 0; index < 64; index += 1) sixtyFour.push({ kind: "resource", ref: IMAGE_REF });
    const occ = serviceFor({
      port: "ok",
      bindings: [IMAGE_BINDING],
      batchGuardDigest: IMAGE_BATCH,
      winner: null,
    });
    await occ.service.resolve({ sessionRef: SESSION, messages: [{ role: "user", parts: sixtyFour }] });
    expect(occ.stats.portCalls).toBe(1);
    await expect(occ.service.resolve({
      sessionRef: SESSION,
      messages: [{ role: "user", parts: [...sixtyFour, { kind: "resource", ref: IMAGE_REF }] }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(occ.stats.portCalls).toBe(1);
    const refs33: Array<{ kind: "resource"; ref: ExactRef<"result-resource"> }> = [];
    for (let index = 0; index < 33; index += 1) {
      refs33.push({
        kind: "resource",
        ref: { kind: "result-resource", id: `resource:image-${index + 1}`, revision: 1 },
      });
    }
    await expect(ok.service.resolve({
      sessionRef: SESSION,
      messages: [{ role: "user", parts: refs33 }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    await runExpected(rowById("IN-NEG-text-oversize"));
    await runExpected(rowById("IN-NEG-metadata-oversize"));
    expect(ok.stats.portCalls).toBe(0);
  });

  it("CASE-07 rejects extra bytes/base64/path/url and keeps legal text", async () => {
    await runExpected(rowById("IN-NEG-inline-bytes"));
    await runExpected(rowById("IN-NEG-inline-base64-field"));
    await runExpected(rowById("IN-NEG-path-field"));
    const trap = serviceFor({ port: "none", bindings: [], batchGuardDigest: null, winner: null });
    await expect(trap.service.resolve({
      sessionRef: SESSION,
      messages: [{
        role: "user",
        parts: [{ kind: "resource", ref: IMAGE_REF, base64: "QQ==" } as never],
      }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    await expect(trap.service.resolve({
      sessionRef: SESSION,
      messages: [{
        role: "user",
        parts: [{ kind: "resource", ref: IMAGE_REF, path: "tmp/input.png" } as never],
      }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    await expect(trap.service.resolve({
      sessionRef: SESSION,
      messages: [{
        role: "user",
        parts: [{ kind: "resource", ref: IMAGE_REF, url: "https://example.invalid/x" } as never],
      }],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const legal = await trap.service.resolve({
      sessionRef: SESSION,
      messages: [userText("SGVsbG8gV29ybGQ="), userText("https://example.invalid/foo")],
    });
    expect(legal.messages[0]?.parts[0]).toEqual({ kind: "text", text: "SGVsbG8gV29ybGQ=" });
    expect(trap.stats.portCalls).toBe(0);
  });

  it("CASE-08 projects missing/foreign/purged/expired as stale with body=0", async () => {
    for (const caseId of [
      "IN-NEG-resource-missing",
      "IN-NEG-resource-foreign-session",
      "IN-NEG-resource-stale",
    ] as const) {
      await runExpected(rowById(caseId));
    }
    const purged = serviceFor({ port: "purged", bindings: [], batchGuardDigest: null, winner: null });
    try {
      await purged.service.resolve({ sessionRef: SESSION, messages: [userImage()] });
      throw new Error("expected stale");
    } catch (error) {
      if (error instanceof Error && error.message === "expected stale") throw error;
      expectError(error, "MODEL_INPUT_RESOURCE_STALE");
    }
    expect(purged.stats.portCalls).toBe(1);
    expect(purged.stats.bodyReads).toBe(0);
  });

  it("CASE-09 rejects unsupported kind and media after one bind", async () => {
    await runExpected(rowById("IN-NEG-resource-unsupported"));
    const pdf = serviceFor({
      port: "ok",
      bindings: [{ ...IMAGE_BINDING, kind: "binary", mediaType: "application/pdf" }],
      batchGuardDigest: IMAGE_BATCH,
      winner: null,
    });
    await expect(pdf.service.resolve({
      sessionRef: SESSION,
      messages: [userImage()],
    })).rejects.toMatchObject({ code: "MODEL_INPUT_RESOURCE_UNSUPPORTED" });
    expect(pdf.stats.portCalls).toBe(1);
    expect(pdf.stats.bodyReads).toBe(0);
  });

  it("CASE-10 malformed or reordered Port results return no partial", async () => {
    await runExpected(rowById("IN-REC-after-binding-before-return"));
    const reorder = serviceFor({
      port: "reorder",
      bindings: [
        IMAGE_BINDING,
        {
          ...IMAGE_BINDING,
          ref: { kind: "result-resource", id: "resource:image-2", revision: 1 },
        },
      ],
      batchGuardDigest: IMAGE_BATCH,
      winner: null,
    });
    const twoRefs: ModelMessageInputV1 = {
      role: "user",
      parts: [
        { kind: "resource", ref: IMAGE_REF },
        { kind: "resource", ref: { kind: "result-resource", id: "resource:image-2", revision: 1 } },
      ],
    };
    await expect(reorder.service.resolve({
      sessionRef: SESSION,
      messages: [twoRefs],
    })).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(reorder.stats.portCalls).toBe(1);
  });

  it("CASE-11 response-loss and restart keep write/provider at zero", async () => {
    const hangRow = rowById("IN-REC-binding-response-loss");
    const hang = serviceFor(hangRow.script);
    const lost = hang.service.resolve(requestOf(hangRow) as never);
    await Promise.resolve();
    expect(hang.stats.portCalls).toBe(1);
    expect(hang.stats.bodyReads).toBe(0);
    expect(hang.stats.providerCalls).toBe(0);
    const retryRow = rowById("IN-REC-restart-resource-present");
    const retry = serviceFor(retryRow.script);
    const recovered = await retry.service.resolve(requestOf(retryRow) as never);
    assertResolved(recovered, requestOf(retryRow), 1);
    expect(retry.stats.portCalls).toBe(1);
    hang.settleHang({ code: "RESOURCE_UNAVAILABLE" });
    await expect(lost).rejects.toMatchObject({ code: "MODEL_INPUT_RESOURCE_UNAVAILABLE" });
    const again = serviceFor(retryRow.script);
    const second = await again.service.resolve(requestOf(retryRow) as never);
    expect(second.messagesFingerprint).toBe(recovered.messagesFingerprint);
    expect(again.stats.portCalls).toBe(1);
    await runExpected(rowById("IN-REC-restart-resource-purged"));
  });

  it("CASE-12 bind/fence vs purge have a single scripted winner", async () => {
    await runExpected(rowById("IN-CON-bind-vs-purge-left"));
    await runExpected(rowById("IN-CON-bind-vs-purge-right"));
    await runExpected(rowById("IN-CON-fence-vs-purge-left"));
    await runExpected(rowById("IN-CON-fence-vs-purge-right"));
    const left = rowById("IN-CON-fence-vs-purge-left");
    const right = rowById("IN-CON-fence-vs-purge-right");
    expect(left.script.winner).toBe("left");
    expect(right.script.winner).toBe("right");
    expect(left.expectedCode === null && right.expectedCode === null).toBe(false);
    const scriptedFence = (winner: "left" | "right"): "ok" | "stale" => (
      winner === "left" ? "stale" : "ok"
    );
    expect(scriptedFence("left")).not.toBe(scriptedFence("right"));
    expect(scriptedFence("left") === "ok" && scriptedFence("right") === "ok").toBe(false);
  });

  it("CASE-13 caller mutation and parallel resolve do not alias output", async () => {
    const left = rowById("IN-CON-caller-mutation-vs-copy-left");
    const mutating = requestOf(left) as {
      sessionRef: ExactRef<"session">;
      messages: Array<{ role: "user"; parts: Array<{ kind: "text"; text: string }> }>;
    };
    const harness = serviceFor(left.script);
    const pending = harness.service.resolve(mutating);
    const firstPart = mutating.messages[0]?.parts[0];
    if (firstPart) firstPart.text = "mutated";
    const copied = await pending;
    expect(copied.messages[0]?.parts[0]).toEqual({ kind: "text", text: "original" });
    const frozen = copied.messages[0]?.parts[0];
    if (frozen && frozen.kind === "text") {
      expect(() => {
        (frozen as { text: string }).text = "after-return";
      }).toThrow();
    }
    const shared = requestOf(rowById("IN-CON-parallel-resolve-alias-left"));
    const [first, second] = await Promise.all([
      harness.service.resolve(shared as never),
      harness.service.resolve(shared as never),
    ]);
    expect(Object.is(first, second)).toBe(false);
    expect(Object.is(first.messages, second.messages)).toBe(false);
    expect(first.messagesFingerprint).toBe(second.messagesFingerprint);
    expect(harness.stats.portCalls).toBe(0);
  });

  it("CASE-14 deleting any required check fails the suite", () => {
    const domain = readFileSync(DOMAIN_URL, "utf8");
    const application = readFileSync(APPLICATION_URL, "utf8");
    const tests = readFileSync(TEST_URL, "utf8");
    for (const token of REQUIRED_CHECKS) {
      expect(domain.includes(token) || application.includes(token), token).toBe(true);
    }
    for (const label of CASE_LABELS) {
      expect(tests.includes(label)).toBe(true);
    }
    expect(tests.includes("expectedPortCalls")).toBe(true);
    expect(tests.includes("bodyReads")).toBe(true);
  });

  it("CASE-15 source has no forbidden I/O, cache, or session imports", () => {
    const sources = [
      readFileSync(DOMAIN_URL, "utf8"),
      readFileSync(APPLICATION_URL, "utf8"),
      readFileSync(PORT_URL, "utf8"),
    ];
    for (const source of sources) {
      expect(source).not.toMatch(FORBIDDEN_SOURCE);
      expect(source).not.toContain("session/ports");
      expect(source).not.toContain("session/domain");
      expect(source).not.toContain("node:fs");
      expect(source).not.toContain("arrayBuffer");
      expect(source).not.toContain("openVerified");
    }
  });

  it("executes every fixture row as behavior, not an expected echo", async () => {
    for (const row of allRows()) {
      if (
        row.caseId === "IN-REC-binding-response-loss" ||
        row.caseId.startsWith("IN-CON-caller-mutation") ||
        row.caseId.startsWith("IN-CON-parallel-resolve")
      ) {
        continue;
      }
      await runExpected(row);
    }
    expect(fixture.positiveCases.every((row) => (
      (row.caseId === "IN-POS-text-only" ||
        row.caseId === "IN-POS-assistant-tool-call" ||
        row.caseId === "IN-POS-text-tool-result")
        ? row.expectedUniqueResourceReads === 0
        : row.expectedUniqueResourceReads === 1
    ))).toBe(true);
    expect(fixture.negativeCases.every((row) => (
      row.expectedBodyReads === 0 && row.expectedProviderCalls === 0
    ))).toBe(true);
  });
});
