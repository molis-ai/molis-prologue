import { describe, expect, it } from "vitest";
import type { ExactRef } from "../../src/kernel/identity.js";
import { createContractAdminServiceV1 } from "../../src/function/core/application/contract-admin.js";
import type { ContractAdminServiceV1 } from "../../src/function/core/application/contract-admin.js";
import {
  createOutputContractSchemaResolverV1,
  type OutputContractSchemaResolutionErrorV1,
  type OutputContractSchemaResolutionInputV1,
  type OutputContractSchemaResolutionV1,
  type OutputContractSchemaResolverV1,
} from "../../src/function/core/application/resolve-output-contract-schema.js";
import {
  compileContractDefinitionV1,
  type CompiledContractDefinitionV1,
  type ContractDefinition,
  type ContractSnapshot,
} from "../../src/function/core/domain/contract.js";
import type {
  ContractRepositoryPortV1,
  ContractRepositoryWriteResultV1,
} from "../../src/function/core/ports/contract-repository.js";

type AssertNever<T extends never> = T;
type InvalidErrorPair = Extract<
  OutputContractSchemaResolutionErrorV1,
  Readonly<{
    code: "OUTPUT_CONTRACT_RESOLVER_INVALID";
    recovery: "reconcile";
  }>
>;
type StaleErrorWithWrongRecovery = Extract<
  OutputContractSchemaResolutionErrorV1,
  Readonly<{
    code: "OUTPUT_CONTRACT_STALE";
    recovery: "fix_input";
  }>
>;
const ERROR_UNION_IS_CLOSED: Readonly<{
  invalid: AssertNever<InvalidErrorPair> extends never ? true : false;
  stale: AssertNever<StaleErrorWithWrongRecovery> extends never ? true : false;
}> = Object.freeze({ invalid: true, stale: true });

const DIGEST_A = `sha256:${"a".repeat(64)}` as const;
const DIGEST_B = `sha256:${"b".repeat(64)}` as const;
const FACTORY_INPUT = Object.freeze({ schemaVersion: 1 as const });

function definition(
  contractId: string,
  direction: "input" | "output" = "output",
): ContractDefinition {
  return {
    contractId,
    direction,
    schemaDialect: "prologue-json-schema-2020-12@1",
    schema: {
      type: "object",
      properties: {
        answer: { type: "string", minLength: 1, maxLength: 64 },
      },
      required: ["answer"],
      additionalProperties: false,
    },
    limits: {
      maxSchemaBytes: 32_768,
      maxSchemaDepth: 16,
      maxSchemaNodes: 256,
      maxSchemaProperties: 128,
      maxValueBytes: 65_536,
      maxDepth: 16,
      maxNodes: 2_048,
      maxObjectProperties: 256,
      maxArrayItems: 256,
      maxStringUtf8Bytes: 16_384,
      maxIssues: 16,
    },
  };
}

function snapshotFromCompiled<T>(
  compiled: CompiledContractDefinitionV1,
  revision = 1,
): ContractSnapshot<T> {
  return Object.freeze({
    ref: Object.freeze({
      kind: "contract" as const,
      id: compiled.definition.contractId,
      revision,
    }),
    definition: compiled.definition,
    schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
    limitsFingerprint: compiled.limitsFingerprint,
    definitionFingerprint: compiled.definitionFingerprint,
    state: "active" as const,
  });
}

function snapshotFromDefinition<T>(
  contractDefinition: ContractDefinition,
  revision = 1,
): ContractSnapshot<T> {
  return snapshotFromCompiled<T>(compileContractDefinitionV1(contractDefinition), revision);
}

function createServiceDouble(
  get: ContractAdminServiceV1["get"],
): ContractAdminServiceV1 {
  const unexpected = (): never => {
    throw new Error("unexpected Contract Admin method");
  };
  return {
    async create<T>(): Promise<ContractSnapshot<T>> {
      return unexpected();
    },
    async update<T>(): Promise<ContractSnapshot<T>> {
      return unexpected();
    },
    async delete(): Promise<never> {
      return unexpected();
    },
    get,
    async list(): Promise<never> {
      return unexpected();
    },
  };
}

function createResolverFromUnknown(input: unknown): OutputContractSchemaResolverV1 {
  return createOutputContractSchemaResolverV1(input as Readonly<{
    schemaVersion: 1;
    contracts: ContractAdminServiceV1;
  }>);
}

function resolveUnknown(
  resolver: OutputContractSchemaResolverV1,
  input: unknown,
): Promise<OutputContractSchemaResolutionV1> {
  return resolver.resolve(input as OutputContractSchemaResolutionInputV1);
}

function createResolver(contracts: ContractAdminServiceV1): OutputContractSchemaResolverV1 {
  return createOutputContractSchemaResolverV1(Object.freeze({
    ...FACTORY_INPUT,
    contracts,
  }));
}

function codedDependencyError(code: string, marker = "PRIVATE_DEPENDENCY_BODY"): Error {
  const error = new Error(marker);
  Object.defineProperty(error, "code", { enumerable: true, value: code });
  return error;
}

async function captureRejected(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

function captureThrown(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("expected throw");
}

function assertSafeError(
  error: unknown,
  expected: Readonly<{
    code: OutputContractSchemaResolutionErrorV1["code"];
    recovery: OutputContractSchemaResolutionErrorV1["recovery"];
  }>,
): void {
  expect(error).toBeInstanceOf(Error);
  expect(Object.isFrozen(error)).toBe(true);
  const typed = error as OutputContractSchemaResolutionErrorV1;
  expect(typed.message).toBe(expected.code);
  expect(typed.code).toBe(expected.code);
  expect(typed.retry).toBe("never");
  expect(typed.recovery).toBe(expected.recovery);
  expect(typed.stack).toBeUndefined();
  expect(Object.keys(typed).sort()).toEqual(["code", "recovery", "retry"]);
  expect(Object.prototype.hasOwnProperty.call(typed, "cause")).toBe(false);
  expect(JSON.stringify(typed)).not.toMatch(/PRIVATE|secret|schema|definition|\/Users\//i);
}

function createMemoryRepository(): Readonly<{
  repository: ContractRepositoryPortV1;
  counts: { create: number; get: number };
}> {
  const rows = new Map<string, ContractSnapshot<unknown>>();
  const counts = { create: 0, get: 0 };
  const repository: ContractRepositoryPortV1 = Object.freeze({
    async create(
      input: Parameters<ContractRepositoryPortV1["create"]>[0],
    ): Promise<ContractRepositoryWriteResultV1> {
      counts.create += 1;
      const snapshot = snapshotFromCompiled<unknown>(input.compiled);
      rows.set(input.resourceId, snapshot);
      return Object.freeze({
        snapshot,
        commandFingerprint: DIGEST_A,
        changedFieldsDigest: DIGEST_B,
        mutationReceiptRef: Object.freeze({
          kind: "admin-mutation-receipt" as const,
          id: DIGEST_A,
          revision: 2,
        }),
      });
    },
    async update(): Promise<never> {
      throw new Error("unused update");
    },
    async delete(): Promise<never> {
      throw new Error("unused delete");
    },
    async get(
      ref: Parameters<ContractRepositoryPortV1["get"]>[0],
    ): Promise<ContractSnapshot<unknown>> {
      counts.get += 1;
      const row = rows.get(ref.id);
      if (row === undefined || row.ref.revision !== ref.revision) {
        throw codedDependencyError("RESOURCE_NOT_FOUND");
      }
      return row;
    },
    async list() {
      return Object.freeze({
        items: Object.freeze([...rows.values()]),
        snapshotDigest: DIGEST_A,
      });
    },
  });
  return Object.freeze({ repository, counts });
}

function exactInput(ref: ExactRef<"contract">): OutputContractSchemaResolutionInputV1 {
  return Object.freeze({ schemaVersion: 1 as const, outputContract: ref });
}

describe("ITEM-05 Output Contract schema owner use case", () => {
  it("uses the actual Contract Admin service and returns the owner compiler result", async () => {
    const memory = createMemoryRepository();
    const contracts = createContractAdminServiceV1({ repository: memory.repository });
    const created = await contracts.create({
      definition: definition("resolver-actual-output"),
      idempotencyKey: "resolver-actual-create",
    });
    const resolver = createResolver(contracts);
    const callerRef = Object.freeze({ ...created.ref });
    const result = await resolver.resolve(exactInput(callerRef));
    const expected = compileContractDefinitionV1(created.definition);

    expect(memory.counts).toEqual({ create: 1, get: 1 });
    expect(result).toEqual({
      schemaVersion: 1,
      outputContract: created.ref,
      compiledSchema: expected.compiledSchema,
      schemaFingerprint: expected.compiledSchema.schemaFingerprint,
      definitionFingerprint: expected.definitionFingerprint,
    });
    expect(Object.keys(result)).toEqual([
      "schemaVersion",
      "outputContract",
      "compiledSchema",
      "schemaFingerprint",
      "definitionFingerprint",
    ]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.outputContract)).toBe(true);
    expect(Object.isFrozen(result.compiledSchema)).toBe(true);
    expect(result.outputContract).not.toBe(callerRef);
  });

  it("captures the original get method and receiver before external replacement", async () => {
    const snapshot = snapshotFromDefinition<unknown>(definition("resolver-receiver"));
    let calls = 0;
    let replacementCalls = 0;
    let expectedReceiver: ContractAdminServiceV1 | undefined;
    const get: ContractAdminServiceV1["get"] = async function <T>(
      this: ContractAdminServiceV1,
    ): Promise<ContractSnapshot<T>> {
      calls += 1;
      expect(this).toBe(expectedReceiver);
      return snapshotFromDefinition<T>(snapshot.definition);
    };
    const service = createServiceDouble(get);
    expectedReceiver = service;
    const mutableFactoryInput: {
      schemaVersion: 1;
      contracts: ContractAdminServiceV1;
    } = { schemaVersion: 1, contracts: service };
    const resolver = createOutputContractSchemaResolverV1(mutableFactoryInput);
    service.get = async <T>(): Promise<ContractSnapshot<T>> => {
      replacementCalls += 1;
      return snapshotFromDefinition<T>(snapshot.definition);
    };
    mutableFactoryInput.contracts = createServiceDouble(service.get);

    await expect(resolver.resolve(exactInput(snapshot.ref))).resolves.toMatchObject({
      outputContract: snapshot.ref,
    });
    expect(calls).toBe(1);
    expect(replacementCalls).toBe(0);
  });

  it("rejects hostile factory roots and full-service shapes without invoking getters", () => {
    const snapshot = snapshotFromDefinition<unknown>(definition("resolver-factory-hostile"));
    const validService = createServiceDouble(async <T>() =>
      snapshotFromDefinition<T>(snapshot.definition));
    let getterCalls = 0;
    const accessorRoot = { schemaVersion: 1 };
    Object.defineProperty(accessorRoot, "contracts", {
      enumerable: true,
      get(): ContractAdminServiceV1 {
        getterCalls += 1;
        return validService;
      },
    });
    const symbolRoot = { schemaVersion: 1, contracts: validService };
    Object.defineProperty(symbolRoot, Symbol("extra"), { enumerable: true, value: true });
    const throwingRoot = new Proxy({ schemaVersion: 1, contracts: validService }, {
      ownKeys(): never {
        throw new Error("PRIVATE_ROOT_TRAP");
      },
    });
    const revokedRoot = Proxy.revocable({ schemaVersion: 1, contracts: validService }, {});
    revokedRoot.revoke();
    const closedRoot = Object.preventExtensions({ schemaVersion: 1, contracts: validService });
    const descriptorViolatingRoot = new Proxy(closedRoot, {
      ownKeys: () => ["schemaVersion", "contracts", "extra"],
    });

    const accessorService = createServiceDouble(async <T>() =>
      snapshotFromDefinition<T>(snapshot.definition));
    Object.defineProperty(accessorService, "get", {
      enumerable: true,
      get(): ContractAdminServiceV1["get"] {
        getterCalls += 1;
        return validService.get;
      },
    });
    const symbolService = createServiceDouble(validService.get);
    Object.defineProperty(symbolService, Symbol("extra"), { enumerable: true, value: true });
    const extraService = Object.assign(createServiceDouble(validService.get), { extra: true });
    const nonFunctionService = { ...createServiceDouble(validService.get), get: 1 };
    const inheritedService = Object.assign(Object.create({ create: validService.create }), {
      update: validService.update,
      delete: validService.delete,
      get: validService.get,
      list: validService.list,
    });
    const throwingService = new Proxy(createServiceDouble(validService.get), {
      getOwnPropertyDescriptor(): never {
        throw new Error("PRIVATE_SERVICE_TRAP");
      },
    });
    const revokedService = Proxy.revocable(createServiceDouble(validService.get), {});
    revokedService.revoke();
    const closedService = Object.preventExtensions(createServiceDouble(validService.get));
    const descriptorViolatingService = new Proxy(closedService, {
      ownKeys: () => [...Reflect.ownKeys(closedService), "extra"],
    });

    const invalidRoots: readonly unknown[] = [
      {},
      { schemaVersion: 2, contracts: validService },
      { schemaVersion: 1, contracts: validService, extra: true },
      symbolRoot,
      accessorRoot,
      Object.assign(Object.create({ schemaVersion: 1 }), { contracts: validService }),
      throwingRoot,
      revokedRoot.proxy,
      descriptorViolatingRoot,
      { schemaVersion: 1, contracts: { get: validService.get } },
      { schemaVersion: 1, contracts: accessorService },
      { schemaVersion: 1, contracts: symbolService },
      { schemaVersion: 1, contracts: extraService },
      { schemaVersion: 1, contracts: nonFunctionService },
      { schemaVersion: 1, contracts: inheritedService },
      { schemaVersion: 1, contracts: throwingService },
      { schemaVersion: 1, contracts: revokedService.proxy },
      { schemaVersion: 1, contracts: descriptorViolatingService },
    ];

    for (const invalid of invalidRoots) {
      assertSafeError(captureThrown(() => createResolverFromUnknown(invalid)), {
        code: "OUTPUT_CONTRACT_RESOLVER_INVALID",
        recovery: "recompose_runtime",
      });
    }
    expect(getterCalls).toBe(0);
  });

  it("rejects hostile resolve wrappers and refs before the accepted get", async () => {
    let getCalls = 0;
    let getterCalls = 0;
    const snapshot = snapshotFromDefinition<unknown>(definition("resolver-input-hostile"));
    const resolver = createResolver(createServiceDouble(async <T>() => {
      getCalls += 1;
      return snapshotFromDefinition<T>(snapshot.definition);
    }));
    const accessorWrapper = { schemaVersion: 1 };
    Object.defineProperty(accessorWrapper, "outputContract", {
      enumerable: true,
      get(): ExactRef<"contract"> {
        getterCalls += 1;
        return snapshot.ref;
      },
    });
    const symbolWrapper = { schemaVersion: 1, outputContract: snapshot.ref };
    Object.defineProperty(symbolWrapper, Symbol("extra"), { enumerable: true, value: true });
    const throwingWrapper = new Proxy({ schemaVersion: 1, outputContract: snapshot.ref }, {
      ownKeys(): never {
        throw new Error("PRIVATE_INPUT_TRAP");
      },
    });
    const revokedWrapper = Proxy.revocable({ schemaVersion: 1, outputContract: snapshot.ref }, {});
    revokedWrapper.revoke();
    const closedWrapper = Object.preventExtensions({ schemaVersion: 1, outputContract: snapshot.ref });
    const descriptorViolatingWrapper = new Proxy(closedWrapper, {
      ownKeys: () => ["schemaVersion", "outputContract", "extra"],
    });
    const accessorRef = { kind: "contract", revision: 1 };
    Object.defineProperty(accessorRef, "id", {
      enumerable: true,
      get(): string {
        getterCalls += 1;
        return snapshot.ref.id;
      },
    });
    const invalidInputs: readonly unknown[] = [
      {},
      { schemaVersion: 2, outputContract: snapshot.ref },
      { schemaVersion: 1, outputContract: snapshot.ref, extra: true },
      symbolWrapper,
      accessorWrapper,
      Object.assign(Object.create({ schemaVersion: 1 }), { outputContract: snapshot.ref }),
      throwingWrapper,
      revokedWrapper.proxy,
      descriptorViolatingWrapper,
      { schemaVersion: 1, outputContract: { ...snapshot.ref, kind: "model" } },
      { schemaVersion: 1, outputContract: { ...snapshot.ref, revision: 0 } },
      { schemaVersion: 1, outputContract: { ...snapshot.ref, extra: true } },
      { schemaVersion: 1, outputContract: accessorRef },
    ];

    for (const invalid of invalidInputs) {
      assertSafeError(await captureRejected(() => resolveUnknown(resolver, invalid)), {
        code: "OUTPUT_CONTRACT_INPUT_INVALID",
        recovery: "fix_input",
      });
    }
    expect(getCalls).toBe(0);
    expect(getterCalls).toBe(0);
  });

  it("gates input direction before touching compiler-only definition fields", async () => {
    const compiled = compileContractDefinitionV1(definition("resolver-input-direction", "input"));
    let schemaReads = 0;
    let getCalls = 0;
    const observedDefinition: ContractDefinition = { ...compiled.definition };
    Object.defineProperty(observedDefinition, "schema", {
      enumerable: true,
      get() {
        schemaReads += 1;
        return compiled.definition.schema;
      },
    });
    const snapshot: ContractSnapshot<unknown> = Object.freeze({
      ...snapshotFromCompiled<unknown>(compiled),
      definition: observedDefinition,
    });
    const resolver = createResolver(createServiceDouble(async <T>() => {
      getCalls += 1;
      return Object.freeze({ ...snapshot }) as ContractSnapshot<T>;
    }));

    assertSafeError(await captureRejected(() => resolver.resolve(exactInput(snapshot.ref))), {
      code: "OUTPUT_CONTRACT_RELATION_MISMATCH",
      recovery: "reconcile",
    });
    expect(getCalls).toBe(1);
    expect(schemaReads).toBe(0);
  });

  it("maps accepted coded stale errors and unknown dependency failures without leakage", async () => {
    const ref = snapshotFromDefinition<unknown>(definition("resolver-dependency-errors")).ref;
    for (const code of ["CONTRACT_NOT_FOUND", "CONTRACT_REVISION_CONFLICT"] as const) {
      let calls = 0;
      const resolver = createResolver(createServiceDouble(async () => {
        calls += 1;
        throw codedDependencyError(code);
      }));
      assertSafeError(await captureRejected(() => resolver.resolve(exactInput(ref))), {
        code: "OUTPUT_CONTRACT_STALE",
        recovery: "refresh_ref",
      });
      expect(calls).toBe(1);
    }

    for (const dependencyError of [
      codedDependencyError("CONTRACT_ADMIN_UNAVAILABLE"),
      new Error("PRIVATE_UNKNOWN_DEPENDENCY_CAUSE"),
      new Proxy(new Error("PRIVATE_PROXY_CAUSE"), {
        getOwnPropertyDescriptor(): never {
          throw new Error("PRIVATE_ERROR_TRAP");
        },
      }),
    ]) {
      let calls = 0;
      const resolver = createResolver(createServiceDouble(async () => {
        calls += 1;
        throw dependencyError;
      }));
      assertSafeError(await captureRejected(() => resolver.resolve(exactInput(ref))), {
        code: "OUTPUT_CONTRACT_RELATION_MISMATCH",
        recovery: "reconcile",
      });
      expect(calls).toBe(1);
    }
  });

  it("rejects same-ref, active, compile, and fingerprint relation drift without retry", async () => {
    const base = snapshotFromDefinition<unknown>(definition("resolver-relation-drift"));
    const wrongId = snapshotFromDefinition<unknown>(definition("resolver-other-contract"));
    const invalidDefinition = {
      ...definition(base.ref.id),
      schema: { type: "string", unknownKeyword: true },
    } as ContractDefinition;
    const cases: readonly ContractSnapshot<unknown>[] = [
      Object.freeze({ ...base, ref: wrongId.ref }),
      Object.freeze({ ...base, state: "tombstoned" as "active" }),
      Object.freeze({ ...base, definition: definition("resolver-wrong-definition-id") }),
      Object.freeze({ ...base, definition: invalidDefinition }),
      Object.freeze({ ...base, schemaFingerprint: DIGEST_A }),
      Object.freeze({ ...base, limitsFingerprint: DIGEST_A }),
      Object.freeze({ ...base, definitionFingerprint: DIGEST_A }),
    ];

    for (const snapshot of cases) {
      let getCalls = 0;
      const resolver = createResolver(createServiceDouble(async <T>() => {
        getCalls += 1;
        return Object.freeze({ ...snapshot }) as ContractSnapshot<T>;
      }));
      assertSafeError(await captureRejected(() => resolver.resolve(exactInput(base.ref))), {
        code: "OUTPUT_CONTRACT_RELATION_MISMATCH",
        recovery: "reconcile",
      });
      expect(getCalls).toBe(1);
    }
  });

  it("recomputes fresh byte-equivalent results across repeat, concurrency, and new instances", async () => {
    const memory = createMemoryRepository();
    const firstService = createContractAdminServiceV1({ repository: memory.repository });
    const created = await firstService.create({
      definition: definition("resolver-repeat-concurrent"),
      idempotencyKey: "resolver-repeat-create",
    });
    const firstResolver = createResolver(firstService);
    const first = await firstResolver.resolve(exactInput(created.ref));
    const second = await firstResolver.resolve(exactInput(created.ref));
    const concurrent = await Promise.all([
      firstResolver.resolve(exactInput(created.ref)),
      firstResolver.resolve(exactInput(created.ref)),
      firstResolver.resolve(exactInput(created.ref)),
    ]);
    const restartedService = createContractAdminServiceV1({ repository: memory.repository });
    const restarted = await createResolver(restartedService).resolve(exactInput(created.ref));
    const results = [first, second, ...concurrent, restarted];

    expect(memory.counts.get).toBe(results.length);
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    expect(new Set(results).size).toBe(results.length);
    expect(new Set(results.map((result) => result.outputContract)).size).toBe(results.length);
    expect(new Set(results.map((result) => result.compiledSchema)).size).toBe(results.length);
    expect(results.every(Object.isFrozen)).toBe(true);
    expect(results.every((result) => Object.isFrozen(result.outputContract))).toBe(true);
    expect(results.every((result) => Object.isFrozen(result.compiledSchema))).toBe(true);
  });

  it("keeps the four error variants as a closed discriminated union", async () => {
    expect(ERROR_UNION_IS_CLOSED).toEqual({ invalid: true, stale: true });
    const snapshot = snapshotFromDefinition<unknown>(definition("resolver-error-union"));
    const relationResolver = createResolver(createServiceDouble(async <T>() =>
      snapshotFromDefinition<T>(definition(snapshot.ref.id, "input"))));
    const staleResolver = createResolver(createServiceDouble(async () => {
      throw codedDependencyError("CONTRACT_NOT_FOUND");
    }));

    const errors = [
      captureThrown(() => createResolverFromUnknown({})),
      await captureRejected(() => resolveUnknown(relationResolver, {})),
      await captureRejected(() => staleResolver.resolve(exactInput(snapshot.ref))),
      await captureRejected(() => relationResolver.resolve(exactInput(snapshot.ref))),
    ];
    const expected = [
      ["OUTPUT_CONTRACT_RESOLVER_INVALID", "recompose_runtime"],
      ["OUTPUT_CONTRACT_INPUT_INVALID", "fix_input"],
      ["OUTPUT_CONTRACT_STALE", "refresh_ref"],
      ["OUTPUT_CONTRACT_RELATION_MISMATCH", "reconcile"],
    ] as const;
    errors.forEach((error, index) => {
      const pair = expected[index];
      if (pair === undefined) throw new Error("missing expected error pair");
      assertSafeError(error, { code: pair[0], recovery: pair[1] });
    });
  });
});
