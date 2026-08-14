import type {
  ModelMessageInputPartV1,
  ModelMessageInputV1,
  StructuredMode,
} from "../../src/kernel/model-input.js";

// TYPE-01: every frozen role/part combination is assignable.
const TYPE_01_SYSTEM_TEXT: ModelMessageInputV1 = {
  role: "system",
  parts: [{ kind: "text", text: "Follow the system instruction." }],
};

const TYPE_01_USER_TEXT_AND_RESOURCE: ModelMessageInputV1 = {
  role: "user",
  parts: [
    { kind: "text", text: "Please inspect this resource." },
    {
      kind: "resource",
      ref: { kind: "result-resource", id: "resource-1", revision: 1 },
    },
  ],
};

const TYPE_01_ASSISTANT_TEXT_AND_TOOL_CALL: ModelMessageInputV1 = {
  role: "assistant",
  parts: [
    { kind: "text", text: "I will call the tool." },
    {
      kind: "tool_call",
      toolCallId: "call-1",
      name: "inspect_resource",
      argumentsText: "{\"id\":\"resource-1\"}",
    },
  ],
};

const TYPE_01_TOOL_TEXT: ModelMessageInputV1 = {
  role: "tool",
  parts: [{ kind: "tool_result", toolCallId: "call-1", text: "done" }],
};

const TYPE_01_TOOL_RESOURCE: ModelMessageInputV1 = {
  role: "tool",
  parts: [
    {
      kind: "tool_result",
      toolCallId: "call-2",
      resourceRef: { kind: "result-resource", id: "resource-2", revision: 1 },
    },
  ],
};

const TYPE_01_TOOL_TEXT_AND_RESOURCE: ModelMessageInputV1 = {
  role: "tool",
  parts: [
    {
      kind: "tool_result",
      toolCallId: "call-3",
      text: "Attached output.",
      resourceRef: { kind: "result-resource", id: "resource-3", revision: 1 },
    },
  ],
};

const TYPE_01_PARTS: readonly ModelMessageInputPartV1[] = [
  { kind: "text", text: "text" },
  {
    kind: "resource",
    ref: { kind: "result-resource", id: "resource-4", revision: 1 },
  },
  {
    kind: "tool_call",
    toolCallId: "call-4",
    name: "read",
    argumentsText: "{}",
  },
  { kind: "tool_result", toolCallId: "call-4", text: "result" },
];

// TYPE-02: resource refs are exact result-resource refs.
// @ts-expect-error TYPE-02 rejects a non-result-resource ref kind.
const TYPE_02_WRONG_RESOURCE_REF: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "session", id: "session-1", revision: 1 } };

// TYPE-03: each role rejects parts outside its frozen vocabulary.
// @ts-expect-error TYPE-03 system messages only permit text parts.
const TYPE_03_SYSTEM_RESOURCE: ModelMessageInputV1 = { role: "system", parts: [{ kind: "resource", ref: { kind: "result-resource", id: "resource-5", revision: 1 } }] };
// @ts-expect-error TYPE-03 user messages do not permit tool calls.
const TYPE_03_USER_TOOL_CALL: ModelMessageInputV1 = { role: "user", parts: [{ kind: "tool_call", toolCallId: "call-5", name: "read", argumentsText: "{}" }] };
// @ts-expect-error TYPE-03 assistant messages do not permit tool results.
const TYPE_03_ASSISTANT_TOOL_RESULT: ModelMessageInputV1 = { role: "assistant", parts: [{ kind: "tool_result", toolCallId: "call-5", text: "result" }] };
// @ts-expect-error TYPE-03 tool messages only permit tool results.
const TYPE_03_TOOL_TEXT: ModelMessageInputV1 = { role: "tool", parts: [{ kind: "text", text: "not a tool result" }] };

// TYPE-04: resource metadata and extra message/part fields are rejected.
// @ts-expect-error TYPE-04 resource input has no caller-owned media metadata.
const TYPE_04_RESOURCE_MEDIA_TYPE: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "result-resource", id: "resource-6", revision: 1 }, mediaType: "text/plain" };
// @ts-expect-error TYPE-04 resource input has no caller-owned bytes.
const TYPE_04_RESOURCE_BYTES: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "result-resource", id: "resource-7", revision: 1 }, bytes: "bytes" };
// @ts-expect-error TYPE-04 resource input has no caller-owned path.
const TYPE_04_RESOURCE_PATH: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "result-resource", id: "resource-8", revision: 1 }, path: "/tmp/input" };
// @ts-expect-error TYPE-04 resource input has no caller-owned base64 payload.
const TYPE_04_RESOURCE_BASE64: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "result-resource", id: "resource-9", revision: 1 }, base64: "YWJj" };
// @ts-expect-error TYPE-04 resource input has no caller-owned URL.
const TYPE_04_RESOURCE_URL: ModelMessageInputPartV1 = { kind: "resource", ref: { kind: "result-resource", id: "resource-10", revision: 1 }, url: "https://example.invalid/resource" };
// @ts-expect-error TYPE-04 text parts reject extra fields.
const TYPE_04_EXTRA_PART_FIELD: ModelMessageInputPartV1 = { kind: "text", text: "text", extra: true };
// @ts-expect-error TYPE-04 messages reject extra fields.
const TYPE_04_EXTRA_MESSAGE_FIELD: ModelMessageInputV1 = { role: "system", parts: [{ kind: "text", text: "text" }], extra: true };

// TYPE-05: a tool result needs text, resourceRef, or both.
// @ts-expect-error TYPE-05 rejects a tool result without a payload.
const TYPE_05_EMPTY_TOOL_RESULT: ModelMessageInputPartV1 = { kind: "tool_result", toolCallId: "call-6" };
const TYPE_05_TOOL_RESULT_WITH_BOTH: ModelMessageInputPartV1 = {
  kind: "tool_result",
  toolCallId: "call-7",
  text: "result",
  resourceRef: { kind: "result-resource", id: "resource-11", revision: 1 },
};

// TYPE-06: the future ITEM-05 consumer can keep a readonly messages array via type-only import.
const TYPE_06_READONLY_MESSAGES: readonly ModelMessageInputV1[] = [
  TYPE_01_SYSTEM_TEXT,
  TYPE_01_USER_TEXT_AND_RESOURCE,
  TYPE_01_ASSISTANT_TEXT_AND_TOOL_CALL,
  TYPE_01_TOOL_TEXT,
  TYPE_01_TOOL_RESOURCE,
  TYPE_01_TOOL_TEXT_AND_RESOURCE,
];

// SMODE-TYPE-01: every frozen structured-output mode is assignable.
const SMODE_TYPE_01_NONE: StructuredMode = { kind: "none" };
const SMODE_TYPE_01_NATIVE_REQUIRED: StructuredMode = {
  kind: "native_required",
  outputContract: { kind: "contract", id: "contract-1", revision: 1 },
};
const SMODE_TYPE_01_VALIDATED_JSON: StructuredMode = {
  kind: "validated_json",
  outputContract: { kind: "contract", id: "contract-2", revision: 1 },
};

// SMODE-TYPE-02: structured modes only accept exact contract refs.
// @ts-expect-error SMODE-TYPE-02 rejects a non-contract native-required ref.
const SMODE_TYPE_02_NATIVE_REQUIRED_WRONG_REF: StructuredMode = { kind: "native_required", outputContract: { kind: "model", id: "model-1", revision: 1 } };
// @ts-expect-error SMODE-TYPE-02 rejects a non-contract validated-json ref.
const SMODE_TYPE_02_VALIDATED_JSON_WRONG_REF: StructuredMode = { kind: "validated_json", outputContract: { kind: "product-function", id: "function-1", revision: 1 } };

// SMODE-TYPE-03: none cannot carry an output Contract.
// @ts-expect-error SMODE-TYPE-03 rejects outputContract for none.
const SMODE_TYPE_03_NONE_OUTPUT_CONTRACT: StructuredMode = { kind: "none", outputContract: { kind: "contract", id: "contract-3", revision: 1 } };

// SMODE-TYPE-04: both structured modes require an output Contract.
// @ts-expect-error SMODE-TYPE-04 rejects native-required without outputContract.
const SMODE_TYPE_04_NATIVE_REQUIRED_MISSING_OUTPUT_CONTRACT: StructuredMode = { kind: "native_required" };
// @ts-expect-error SMODE-TYPE-04 rejects validated-json without outputContract.
const SMODE_TYPE_04_VALIDATED_JSON_MISSING_OUTPUT_CONTRACT: StructuredMode = { kind: "validated_json" };

// SMODE-TYPE-05: the union is closed to known kinds and fields.
// @ts-expect-error SMODE-TYPE-05 rejects an unknown mode kind.
const SMODE_TYPE_05_UNKNOWN_KIND: StructuredMode = { kind: "fallback" };
// @ts-expect-error SMODE-TYPE-05 rejects extra mode fields.
const SMODE_TYPE_05_EXTRA_FIELD: StructuredMode = { kind: "native_required", outputContract: { kind: "contract", id: "contract-4", revision: 1 }, extra: true };

// SMODE-TYPE-06: a Product Function-shaped readonly field consumes the type-only export.
type ProductFunctionStructuredModeField = Readonly<{
  structuredMode: StructuredMode;
}>;

const SMODE_TYPE_06_READONLY_PRODUCT_FUNCTION_FIELD: ProductFunctionStructuredModeField = {
  structuredMode: SMODE_TYPE_01_VALIDATED_JSON,
};

void TYPE_01_PARTS;
void TYPE_05_TOOL_RESULT_WITH_BOTH;
void TYPE_06_READONLY_MESSAGES;
void SMODE_TYPE_01_NONE;
void SMODE_TYPE_01_NATIVE_REQUIRED;
void SMODE_TYPE_06_READONLY_PRODUCT_FUNCTION_FIELD;
