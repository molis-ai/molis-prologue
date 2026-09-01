import type { ExactRef } from "./identity.js";

type ModelMessageTextInputPartV1 = Readonly<{
  kind: "text";
  text: string;
}>;

type ModelMessageResourceInputPartV1 = Readonly<{
  kind: "resource";
  ref: ExactRef<"result-resource">;
}>;

type ModelMessageToolCallInputPartV1 = Readonly<{
  kind: "tool_call";
  toolCallId: string;
  name: string;
  argumentsText: string;
}>;

type ModelMessageToolResultInputPartV1 =
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text: string;
      resourceRef?: ExactRef<"result-resource">;
    }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: never;
      resourceRef: ExactRef<"result-resource">;
    }>;

export type ModelMessageInputPartV1 =
  | ModelMessageTextInputPartV1
  | ModelMessageResourceInputPartV1
  | ModelMessageToolCallInputPartV1
  | ModelMessageToolResultInputPartV1;

export type ModelMessageInputV1 =
  | Readonly<{ role: "system"; parts: readonly ModelMessageTextInputPartV1[] }>
  | Readonly<{
      role: "user";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageResourceInputPartV1)[];
    }>
  | Readonly<{
      role: "assistant";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageToolCallInputPartV1)[];
    }>
  | Readonly<{ role: "tool"; parts: readonly ModelMessageToolResultInputPartV1[] }>;

export type StructuredMode =
  | { readonly kind: "none" }
  | {
      readonly kind: "native_required";
      readonly outputContract: ExactRef<"contract">;
    }
  | {
      readonly kind: "validated_json";
      readonly outputContract: ExactRef<"contract">;
    };
