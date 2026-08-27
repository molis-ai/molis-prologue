import type { ExactRef } from "../../../kernel/identity.js";

import {
  validateFiniteSkillBindingV1,
  type FiniteSkillBindingV1,
} from "./binding.js";
import {
  validateFiniteStepCapabilityRefV1,
  type FiniteStepCapabilityRefV1,
} from "./capability-ref.js";
import {
  FINITE_SKILL_CAPABILITY_CALLS_MAX,
  FINITE_SKILL_TOTAL_STEPS_MAX,
} from "./finite-limits.js";
import {
  classifyFiniteStepOnErrorV1,
  type FiniteStepOnErrorV1,
} from "./on-error.js";
import { validateFiniteStepDeadlineV1 } from "./step-deadline.js";

export type FiniteSkillStepV1 = Readonly<{
  readonly id: string;
  readonly capabilityRef: FiniteStepCapabilityRefV1;
  readonly dependsOn: readonly string[];
  readonly inputBindings: readonly FiniteSkillBindingV1[];
  readonly outputContractRef: ExactRef<"app-contract">;
  readonly onError: FiniteStepOnErrorV1;
  readonly deadlineMs: number;
  readonly compensationStepId?: string;
}>;

export type FiniteSkillStepErrorCodeV1 = "SKILL_INVALID_MANIFEST" | "SKILL_LIMIT_EXCEEDED";

export type FiniteSkillStepResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteSkillStepV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FiniteSkillStepErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["step"] as const);
const STEP_REQUIRED = Object.freeze([
  "id",
  "capabilityRef",
  "dependsOn",
  "inputBindings",
  "outputContractRef",
  "onError",
  "deadlineMs",
] as const);
const STEP_KEYS = Object.freeze([...STEP_REQUIRED, "compensationStepId"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "steps",
  "limits",
  "execution",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CONTRACT_KIND = "app-contract";

function invalid(): FiniteSkillStepResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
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

function readClosedOwn(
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
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function readOutputContractRef(input: unknown): ExactRef<"app-contract"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const kind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (kind !== CONTRACT_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: CONTRACT_KIND, id, revision });
}

function freezeStep(value: FiniteSkillStepV1): FiniteSkillStepV1 {
  return Object.freeze(value);
}

export function validateFiniteSkillStepV1(input: unknown): FiniteSkillStepResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("step")) return invalid();
    const step = readClosedOwn(root.get("step"), STEP_KEYS);
    if (!step) return invalid();
    for (const key of STEP_REQUIRED) {
      if (!step.has(key)) return invalid();
    }
    if (step.size !== STEP_REQUIRED.length && step.size !== STEP_KEYS.length) {
      return invalid();
    }
    const onErrorResult = classifyFiniteStepOnErrorV1(
      Object.freeze({ onError: step.get("onError") }),
    );
    if (onErrorResult.status === "error") return onErrorResult;
    const deadlineResult = validateFiniteStepDeadlineV1(
      Object.freeze({ deadlineMs: step.get("deadlineMs") }),
    );
    if (deadlineResult.status === "error") return deadlineResult;
    const capabilityResult = validateFiniteStepCapabilityRefV1(
      Object.freeze({ capabilityRef: step.get("capabilityRef") }),
    );
    if (capabilityResult.status === "error") return capabilityResult;
    const id = step.get("id");
    if (!isIdentityString(id)) return invalid();
    const outputContractRef = readOutputContractRef(step.get("outputContractRef"));
    if (!outputContractRef) return invalid();
    const rawDepends = readDenseArray(step.get("dependsOn"), FINITE_SKILL_TOTAL_STEPS_MAX);
    if (rawDepends === undefined) return invalid();
    const dependsOn: string[] = [];
    const seen = new Set<string>();
    for (const item of rawDepends) {
      if (!isIdentityString(item) || seen.has(item)) return invalid();
      seen.add(item);
      dependsOn.push(item);
    }
    const rawBindings = readDenseArray(
      step.get("inputBindings"),
      FINITE_SKILL_CAPABILITY_CALLS_MAX,
    );
    if (rawBindings === undefined) return invalid();
    const inputBindings: FiniteSkillBindingV1[] = [];
    for (const item of rawBindings) {
      const bound = validateFiniteSkillBindingV1(Object.freeze({ binding: item }));
      if (bound.status === "error") return bound;
      inputBindings.push(bound.value);
    }
    const shared = {
      id,
      capabilityRef: capabilityResult.value.capabilityRef,
      dependsOn: Object.freeze(dependsOn),
      inputBindings: Object.freeze(inputBindings),
      outputContractRef,
      onError: onErrorResult.value.onError,
      deadlineMs: deadlineResult.value.deadlineMs,
    };
    if (!step.has("compensationStepId")) {
      return Object.freeze({
        status: "ok" as const,
        value: freezeStep(shared),
      });
    }
    const compensationStepId = step.get("compensationStepId");
    if (!isIdentityString(compensationStepId)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: freezeStep({
        ...shared,
        compensationStepId,
      }),
    });
  } catch {
    return invalid();
  }
}
