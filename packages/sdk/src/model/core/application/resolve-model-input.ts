import type { ExactRef } from "../../../kernel/identity.js";
import type { ModelMessageInputV1 } from "../../../kernel/model-input.js";
import {
  buildResolvedModelInput,
  copyModelInputRequest,
  createModelInputError,
  projectResourceUseFault,
  type ModelInputService,
  type ResolvedModelInputV1,
} from "../domain/resolved-model-input.js";
import type { ResultResourceUseBindingPort } from "../ports/result-resource-model-input.js";

const FACTORY_KEYS = Object.freeze(["resourceUse"] as const);
const PORT_KEYS = Object.freeze(["bindForUse"] as const);

function invalid(): never {
  throw createModelInputError("MODEL_INPUT_INVALID");
}

function copyClosed(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): Readonly<Record<string, unknown>> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.includes(key)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined || descriptor.enumerable !== true ||
        !("value" in descriptor) || descriptor.get !== undefined ||
        descriptor.set !== undefined || descriptor.value === undefined
      ) return invalid();
    }
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) return invalid();
    }
    const copy: Record<string, unknown> = {};
    for (const key of allowed) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (descriptor && "value" in descriptor) copy[key] = descriptor.value;
    }
    return Object.freeze(copy);
  } catch {
    return invalid();
  }
}

function captureBind(input: unknown): ResultResourceUseBindingPort["bindForUse"] {
  const values = copyClosed(input, FACTORY_KEYS, FACTORY_KEYS);
  const portValues = copyClosed(values.resourceUse, PORT_KEYS, PORT_KEYS);
  const bindForUse = portValues.bindForUse;
  if (typeof bindForUse !== "function") return invalid();
  return (bindForUse as ResultResourceUseBindingPort["bindForUse"]).bind(
    values.resourceUse,
  );
}

function freezePortInput(copied: ReturnType<typeof copyModelInputRequest>): Readonly<{
  sessionRef: ExactRef<"session">;
  refs: readonly ExactRef<"result-resource">[];
  purpose: "model-input";
}> {
  return Object.freeze({
    sessionRef: Object.freeze({
      kind: copied.sessionRef.kind,
      id: copied.sessionRef.id,
      revision: copied.sessionRef.revision,
    }),
    refs: Object.freeze(copied.uniqueRefs.map((ref) => Object.freeze({
      kind: ref.kind,
      id: ref.id,
      revision: ref.revision,
    }))),
    purpose: "model-input",
  });
}

export function createModelInputService(input: unknown): ModelInputService {
  const bindForUse = captureBind(input);
  return Object.freeze({
    async resolve(raw: Readonly<{
      sessionRef: ExactRef<"session">;
      messages: readonly ModelMessageInputV1[];
    }>): Promise<ResolvedModelInputV1> {
      const copied = copyModelInputRequest(raw);
      if (copied.uniqueRefs.length === 0) {
        return buildResolvedModelInput(copied, null);
      }
      let portResult: unknown;
      try {
        portResult = await bindForUse(freezePortInput(copied));
      } catch (fault) {
        return projectResourceUseFault(fault);
      }
      return buildResolvedModelInput(copied, portResult);
    },
  });
}
