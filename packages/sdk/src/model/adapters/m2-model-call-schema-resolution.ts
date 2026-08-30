import type { AdminFreezeService } from "../../admin/core/index.js";
import { validateCompiledJsonSchemaOutputV1 } from "../../kernel/compiled-schema.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { CanonicalToolManifestV1 } from "../../tool/core/index.js";
import type {
  M2FrozenModelToolBundleInputV1,
  M2FrozenModelToolInputV1,
  M2FrozenToolSchemaResolutionResultV1,
  M2FrozenToolSchemaResolverPortV1,
  M2StructuredOutputContractResolutionResultV1,
  M2StructuredOutputContractResolverPortV1,
} from "../core/index.js";

type Digest = `sha256:${string}`;
type ToolUse = Pick<AdminFreezeService<"tool", CanonicalToolManifestV1>, "resolveForUse">;

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const TOOL_FACTORY_KEYS = Object.freeze(["schemaVersion", "toolUse"] as const);
const CONTRACT_FACTORY_KEYS = Object.freeze(["schemaVersion", "outputContractSchemas"] as const);
const FOREIGN_ERROR_KEYS = Object.freeze(["code", "retry", "recovery"] as const);

function isData(descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor & { value: unknown } {
  return descriptor !== undefined
    && Object.prototype.hasOwnProperty.call(descriptor, "value")
    && descriptor.enumerable === true
    && typeof descriptor.get !== "function"
    && typeof descriptor.set !== "function";
}

function readClosed(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Array.isArray(input) || Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowed.includes(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (!isData(descriptor) || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function captureMethod<T extends object>(input: unknown, name: string): Readonly<{
  receiver: T;
  method: (input: unknown) => unknown;
}> | undefined {
  const values = readClosed(input, [name]);
  const method = values?.get(name);
  if (!values || typeof method !== "function") return undefined;
  return Object.freeze({ receiver: input as T, method: method as (input: unknown) => unknown });
}

function readForeignErrorTriple(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (!descriptor) return undefined;
      if (descriptor.enumerable !== true) continue;
      if (typeof key !== "string" || !FOREIGN_ERROR_KEYS.includes(key as typeof FOREIGN_ERROR_KEYS[number])
        || !isData(descriptor) || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return FOREIGN_ERROR_KEYS.every((key) => values.has(key)) && values.size === FOREIGN_ERROR_KEYS.length
      ? values
      : undefined;
  } catch {
    return undefined;
  }
}

function schemaError(code: "MODEL_TOOL_DEFINITION_STALE" | "MODEL_INPUT_RESOURCE_STALE" | "M2_SCHEMA_OWNER_RELATION_MISMATCH"): Error {
  const error = new Error(code);
  Object.defineProperties(error, {
    name: { value: "ModelDomainError", enumerable: true },
    message: { value: code, enumerable: false },
    stack: { value: undefined, enumerable: false },
    code: { value: code, enumerable: true },
  });
  return Object.freeze(error);
}

function failTool(): never {
  throw schemaError("MODEL_TOOL_DEFINITION_STALE");
}

function failContractStale(): never {
  throw schemaError("MODEL_INPUT_RESOURCE_STALE");
}

function failContractRelation(): never {
  throw schemaError("M2_SCHEMA_OWNER_RELATION_MISMATCH");
}

function isDigest(input: unknown): input is Digest {
  return typeof input === "string" && DIGEST.test(input);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const values = readClosed(input, ["kind", "id", "revision"]);
  const id = values?.get("id");
  const revision = values?.get("revision");
  if (!values || values.get("kind") !== kind || typeof id !== "string" || id.length < 1
    || !Number.isSafeInteger(revision) || (revision as number) < 1) return undefined;
  return Object.freeze({ kind, id, revision: revision as number });
}

function sameRef(left: ExactRef<string> | undefined, right: ExactRef<string> | undefined): boolean {
  return left !== undefined && right !== undefined
    && left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function copyDense<T>(input: unknown, copy: (value: unknown) => T | undefined): readonly T[] | undefined {
  try {
    if (!Array.isArray(input)) return undefined;
    if (Object.getPrototypeOf(input) !== Array.prototype || Reflect.ownKeys(input).length !== input.length + 1) return undefined;
    const output: T[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, String(index));
      if (!isData(descriptor)) return undefined;
      const value = copy(descriptor.value);
      if (value === undefined) return undefined;
      output.push(value);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copyTool(input: unknown): M2FrozenModelToolInputV1 | undefined {
  const values = readClosed(input, [
    "ref", "name", "description", "inputSchemaFingerprint", "outputSchemaFingerprint",
  ]);
  const ref = copyRef(values?.get("ref"), "tool");
  if (!values || !ref || typeof values.get("name") !== "string" || typeof values.get("description") !== "string"
    || !isDigest(values.get("inputSchemaFingerprint")) || !isDigest(values.get("outputSchemaFingerprint"))) return undefined;
  return Object.freeze({
    ref,
    name: values.get("name") as string,
    description: values.get("description") as string,
    inputSchemaFingerprint: values.get("inputSchemaFingerprint") as Digest,
    outputSchemaFingerprint: values.get("outputSchemaFingerprint") as Digest,
  });
}

type BundleEntry = M2FrozenModelToolBundleInputV1["entries"][number];

function copyEntry(input: unknown): BundleEntry | undefined {
  const values = readClosed(input, [
    "ref", "revision", "name", "description", "inputSchemaFingerprint", "outputSchemaFingerprint",
    "snapshotDigest", "useDigest",
  ]);
  const ref = copyRef(values?.get("ref"), "tool");
  const revision = values?.get("revision");
  if (!values || !ref || revision !== ref.revision || typeof values.get("name") !== "string"
    || typeof values.get("description") !== "string" || !isDigest(values.get("inputSchemaFingerprint"))
    || !isDigest(values.get("outputSchemaFingerprint")) || !isDigest(values.get("snapshotDigest"))
    || !isDigest(values.get("useDigest"))) return undefined;
  return Object.freeze({
    ref,
    revision: revision as number,
    name: values.get("name") as string,
    description: values.get("description") as string,
    inputSchemaFingerprint: values.get("inputSchemaFingerprint") as Digest,
    outputSchemaFingerprint: values.get("outputSchemaFingerprint") as Digest,
    snapshotDigest: values.get("snapshotDigest") as Digest,
    useDigest: values.get("useDigest") as Digest,
  });
}

function copyBundle(input: unknown): M2FrozenModelToolBundleInputV1 | undefined {
  const values = readClosed(input, ["schemaVersion", "bundleRef", "receiptDigest", "capabilityContextDigest", "entries"]);
  const bundleRef = copyRef(values?.get("bundleRef"), "frozen-resource-bundle");
  const entries = copyDense(values?.get("entries"), copyEntry);
  if (!values || values.get("schemaVersion") !== 1 || !bundleRef || !isDigest(values.get("receiptDigest"))
    || !isDigest(values.get("capabilityContextDigest")) || !entries) return undefined;
  return Object.freeze({
    schemaVersion: 1,
    bundleRef,
    receiptDigest: values.get("receiptDigest") as Digest,
    capabilityContextDigest: values.get("capabilityContextDigest") as Digest,
    entries,
  });
}

function copyToolDefinition(
  rawLease: unknown,
  bundle: M2FrozenModelToolBundleInputV1,
  entry: BundleEntry,
  tool: M2FrozenModelToolInputV1,
): M2FrozenToolSchemaResolutionResultV1["toolDefinitions"][number] {
  const lease = readClosed(rawLease, [
    "bundleRef", "receiptDigest", "resourceRef", "snapshot", "observedRecord",
    "capabilityContextDigest", "useDigest", "attachment",
  ], [
    "bundleRef", "receiptDigest", "resourceRef", "snapshot", "observedRecord",
    "capabilityContextDigest", "useDigest",
  ]);
  if (!lease || lease.has("attachment")) return failTool();
  const resourceRef = copyRef(lease.get("resourceRef"), "tool");
  const snapshot = readClosed(lease.get("snapshot"), ["ref", "owner", "state", "fingerprint", "value", "createdAtMs", "updatedAtMs"]);
  const snapshotRef = copyRef(snapshot?.get("ref"), "tool");
  const observed = readClosed(lease.get("observedRecord"), ["ref", "valueDigest", "recordType"]);
  const observedRef = copyRef(observed?.get("ref"), "tool");
  const manifest = readClosed(snapshot?.get("value"), [
    "schemaVersion", "id", "semanticVersion", "title", "inputSchema", "outputSchema", "effectClass",
    "timeoutMs", "concurrency", "requiredCapabilities", "implementationKey", "implementationFingerprint",
  ]);
  const inputSchema = manifest ? validateCompiledJsonSchemaOutputV1(manifest.get("inputSchema")) : undefined;
  const outputSchema = manifest ? validateCompiledJsonSchemaOutputV1(manifest.get("outputSchema")) : undefined;
  if (!sameRef(copyRef(lease.get("bundleRef"), "frozen-resource-bundle"), bundle.bundleRef)
    || lease.get("receiptDigest") !== bundle.receiptDigest
    || lease.get("capabilityContextDigest") !== bundle.capabilityContextDigest
    || lease.get("useDigest") !== entry.useDigest
    || !sameRef(resourceRef, entry.ref) || !sameRef(resourceRef, tool.ref)
    || !snapshot || snapshot.get("state") !== "active" || !sameRef(snapshotRef, entry.ref)
    || snapshot.get("fingerprint") !== entry.snapshotDigest
    || !observed || observed.get("recordType") !== "live" || !sameRef(observedRef, entry.ref)
    || !isDigest(observed.get("valueDigest"))
    || !manifest || manifest.get("schemaVersion") !== 1 || manifest.get("id") !== entry.ref.id
    || manifest.get("id") !== entry.name || manifest.get("id") !== tool.name
    || manifest.get("title") !== entry.description || manifest.get("title") !== tool.description
    || inputSchema?.status !== "valid" || outputSchema?.status !== "valid"
    || inputSchema.schema.schemaFingerprint !== entry.inputSchemaFingerprint
    || inputSchema.schema.schemaFingerprint !== tool.inputSchemaFingerprint
    || outputSchema.schema.schemaFingerprint !== entry.outputSchemaFingerprint
    || outputSchema.schema.schemaFingerprint !== tool.outputSchemaFingerprint) return failTool();
  return Object.freeze({
    toolRef: entry.ref,
    name: entry.name,
    description: entry.description,
    inputSchema: inputSchema.schema,
    inputSchemaFingerprint: entry.inputSchemaFingerprint,
    outputSchemaFingerprint: entry.outputSchemaFingerprint,
    snapshotDigest: entry.snapshotDigest,
    useDigest: entry.useDigest,
  });
}

export function createM2FrozenToolSchemaResolverV1(input: unknown): M2FrozenToolSchemaResolverPortV1 {
  const root = readClosed(input, TOOL_FACTORY_KEYS);
  const captured = captureMethod<ToolUse>(root?.get("toolUse"), "resolveForUse");
  if (!root || root.get("schemaVersion") !== 1 || !captured) return failTool();
  return Object.freeze({
    async resolve(rawInput: unknown): Promise<M2FrozenToolSchemaResolutionResultV1> {
      const values = readClosed(rawInput, ["schemaVersion", "sessionRef", "bundle", "tools"]);
      const sessionRef = copyRef(values?.get("sessionRef"), "session");
      const bundle = copyBundle(values?.get("bundle"));
      const tools = copyDense(values?.get("tools"), copyTool);
      if (!values || values.get("schemaVersion") !== 1 || !sessionRef || !bundle || !tools
        || tools.length !== bundle.entries.length) return failTool();
      const definitions: M2FrozenToolSchemaResolutionResultV1["toolDefinitions"][number][] = [];
      for (let index = 0; index < tools.length; index += 1) {
        const tool = tools[index];
        const entry = bundle.entries[index];
        if (!tool || !entry || !sameRef(tool.ref, entry.ref) || tool.name !== entry.name
          || tool.description !== entry.description || tool.inputSchemaFingerprint !== entry.inputSchemaFingerprint
          || tool.outputSchemaFingerprint !== entry.outputSchemaFingerprint) return failTool();
        let lease: unknown;
        try {
          lease = await Reflect.apply(captured.method, captured.receiver, [Object.freeze({
            bundleRef: bundle.bundleRef,
            expectedReceiptDigest: bundle.receiptDigest,
            sessionRef,
            resourceRef: tool.ref,
            capabilityContextDigest: bundle.capabilityContextDigest,
          })]);
        } catch {
          return failTool();
        }
        definitions.push(copyToolDefinition(lease, bundle, entry, tool));
      }
      return Object.freeze({
        schemaVersion: 1,
        bundleRef: bundle.bundleRef,
        receiptDigest: bundle.receiptDigest,
        capabilityContextDigest: bundle.capabilityContextDigest,
        toolDefinitions: Object.freeze(definitions),
      });
    },
  });
}

export function createM2StructuredOutputContractResolverV1(input: unknown): M2StructuredOutputContractResolverPortV1 {
  const root = readClosed(input, CONTRACT_FACTORY_KEYS);
  const captured = captureMethod<object>(root?.get("outputContractSchemas"), "resolve");
  if (!root || root.get("schemaVersion") !== 1 || !captured) return failContractRelation();
  return Object.freeze({
    async resolve(rawInput: unknown): Promise<M2StructuredOutputContractResolutionResultV1> {
      const values = readClosed(rawInput, ["schemaVersion", "outputContract"]);
      const outputContract = copyRef(values?.get("outputContract"), "contract");
      if (!values || values.get("schemaVersion") !== 1 || !outputContract) return failContractRelation();
      let rawResult: unknown;
      try {
        rawResult = await Reflect.apply(captured.method, captured.receiver, [Object.freeze({
          schemaVersion: 1,
          outputContract,
        })]);
      } catch (error) {
        const foreign = readForeignErrorTriple(error);
        if (foreign?.get("code") === "OUTPUT_CONTRACT_STALE"
          && foreign.get("retry") === "never"
          && foreign.get("recovery") === "refresh_ref") return failContractStale();
        return failContractRelation();
      }
      const result = readClosed(rawResult, [
        "schemaVersion", "outputContract", "compiledSchema", "schemaFingerprint", "definitionFingerprint",
      ]);
      const resultRef = copyRef(result?.get("outputContract"), "contract");
      const validated = validateCompiledJsonSchemaOutputV1(result?.get("compiledSchema"));
      const schemaFingerprint = result?.get("schemaFingerprint");
      const definitionFingerprint = result?.get("definitionFingerprint");
      if (!result || result.get("schemaVersion") !== 1 || !resultRef || !sameRef(resultRef, outputContract)
        || validated.status !== "valid" || !isDigest(schemaFingerprint)
        || validated.schema.schemaFingerprint !== schemaFingerprint
        || !isDigest(definitionFingerprint)) return failContractRelation();
      return Object.freeze({
        schemaVersion: 1,
        outputContract: resultRef,
        compiledSchema: validated.schema,
        schemaFingerprint,
        definitionFingerprint,
      });
    },
  });
}
