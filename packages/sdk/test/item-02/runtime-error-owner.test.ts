import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import * as hostErrors from "../../src/host/errors.js";
import * as kernelErrors from "../../src/kernel/runtime-error.js";
import type {
  RuntimeHostError,
  RuntimeHostErrorCode,
  RuntimeHostErrorRecovery,
  RuntimeHostErrorRetry,
} from "../../src/kernel/runtime-error.js";

type ErrorPolicy = Readonly<{
  code: RuntimeHostErrorCode;
  retry: RuntimeHostErrorRetry;
  recovery: RuntimeHostErrorRecovery;
}>;

type ExpectedError = Readonly<{
  code: RuntimeHostErrorCode;
  retry: RuntimeHostErrorRetry;
  recovery: RuntimeHostErrorRecovery;
  safeRef?: string;
  causeRef?: string;
  currentRevision?: number;
}>;

type OwnedDeclaration = Readonly<{
  path: string;
  name: string;
  kind: string;
  exported: boolean;
}>;

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SDK_SOURCE_ROOT = join(ROOT, "packages/sdk/src");
const KERNEL_ERROR_PATH = join(SDK_SOURCE_ROOT, "kernel/runtime-error.ts");
const HOST_ERROR_PATH = join(SDK_SOURCE_ROOT, "host/errors.ts");
const CLOCK_PATH = join(SDK_SOURCE_ROOT, "kernel/clock.ts");
const PACKAGE_PATH = join(ROOT, "packages/sdk/package.json");
const OWNER_SYMBOLS = new Set([
  "RuntimeHostError",
  "RuntimeHostErrorCode",
  "RuntimeHostErrorRecovery",
  "RuntimeHostErrorRetry",
  "createRuntimeHostError",
]);

const EXPECTED_HOST_SOURCE = [
  "export { createRuntimeHostError } from \"../kernel/runtime-error.js\";",
  "export type {",
  "  RuntimeHostError,",
  "  RuntimeHostErrorCode,",
  "  RuntimeHostErrorRecovery,",
  "  RuntimeHostErrorRetry,",
  "} from \"../kernel/runtime-error.js\";",
  "",
].join("\n");

const ERROR_POLICY = [
  { code: "RUNTIME_OPTIONS_INVALID", retry: "never", recovery: "fix_input" },
  { code: "RUNTIME_IDENTITY_REJECTED", retry: "never", recovery: "reopen_runtime" },
  { code: "STORAGE_OPEN_FAILED", retry: "never", recovery: "manual_storage_repair" },
  { code: "RUNTIME_FAILED", retry: "never", recovery: "reopen_runtime" },
  { code: "RUNTIME_CANCELLED", retry: "never", recovery: "reopen_runtime" },
  { code: "RUNTIME_STARTUP_TIMEOUT", retry: "never", recovery: "reopen_runtime" },
  { code: "RUNTIME_CAPABILITY_UNAVAILABLE", retry: "after_capability_change", recovery: "upgrade_host" },
  { code: "HOST_PROTOCOL_INCOMPATIBLE", retry: "never", recovery: "upgrade_host" },
  { code: "HOST_MANIFEST_INVALID", retry: "never", recovery: "upgrade_host" },
  { code: "HOST_CAPABILITY_MISSING", retry: "after_capability_change", recovery: "upgrade_host" },
  { code: "HOST_COMMAND_MISSING", retry: "after_capability_change", recovery: "upgrade_host" },
  { code: "HOST_TRANSPORT_UNAVAILABLE", retry: "after_restart", recovery: "reopen_runtime" },
  { code: "HOST_RESPONSE_INVALID", retry: "after_restart", recovery: "reopen_runtime" },
  { code: "NOT_FOUND", retry: "never", recovery: "retry_with_current_state" },
  { code: "REVISION_CONFLICT", retry: "never", recovery: "retry_with_current_state" },
  { code: "CURSOR_INVALID", retry: "never", recovery: "fix_input" },
  { code: "STORAGE_CORRUPT", retry: "never", recovery: "manual_storage_repair" },
  { code: "STORAGE_UNAVAILABLE", retry: "after_restart", recovery: "reopen_runtime" },
  { code: "SEQUENCE_CONFLICT", retry: "never", recovery: "retry_with_current_state" },
  { code: "LEASE_HELD", retry: "same_input", recovery: "retry_with_current_state" },
  { code: "LEASE_LOST", retry: "never", recovery: "retry_with_current_state" },
  { code: "CLOCK_UNSAFE", retry: "after_restart", recovery: "reopen_runtime" },
  { code: "SECURE_CONTENT_UNAVAILABLE", retry: "after_capability_change", recovery: "upgrade_host" },
  { code: "AAD_MISMATCH", retry: "never", recovery: "fix_input" },
  { code: "KEY_NOT_FOUND", retry: "never", recovery: "retry_with_current_state" },
  { code: "PURGE_UNCERTAIN", retry: "never", recovery: "reconcile_purge" },
  { code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" },
  { code: "SHUTDOWN_TIMEOUT", retry: "never", recovery: "reopen_runtime" },
  { code: "SHUTDOWN_INCOMPLETE", retry: "after_restart", recovery: "reopen_runtime" },
  { code: "RUNTIME_NOT_READY", retry: "same_input", recovery: "retry_with_current_state" },
  { code: "SCHEMA_NEWER_THAN_RUNTIME", retry: "never", recovery: "upgrade_runtime" },
  { code: "SCHEMA_PATH_UNAVAILABLE", retry: "never", recovery: "upgrade_runtime" },
  { code: "MIGRATION_LEASE_LOST", retry: "never", recovery: "retry_with_current_state" },
  { code: "MIGRATION_STEP_FAILED", retry: "never", recovery: "manual_storage_repair" },
] as const satisfies readonly ErrorPolicy[];

function sourceFile(path: string): ts.SourceFile {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
}

function isExported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

function declarationName(statement: ts.Statement): string | undefined {
  if (
    ts.isTypeAliasDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isFunctionDeclaration(statement)
  ) {
    return statement.name?.text;
  }
  return undefined;
}

function declarationKind(statement: ts.Statement): string | undefined {
  if (ts.isTypeAliasDeclaration(statement)) {
    return "type";
  }
  if (ts.isInterfaceDeclaration(statement)) {
    return "interface";
  }
  if (ts.isFunctionDeclaration(statement)) {
    return "function";
  }
  return undefined;
}

function sourcePaths(directory: string): readonly string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      paths.push(...sourcePaths(path));
    } else if (entry.isFile() && path.endsWith(".ts")) {
      paths.push(path);
    }
  }
  return paths;
}

function ownerDeclarations(): readonly OwnedDeclaration[] {
  const declarations: OwnedDeclaration[] = [];
  for (const path of sourcePaths(SDK_SOURCE_ROOT)) {
    const parsed = sourceFile(path);
    for (const statement of parsed.statements) {
      const name = declarationName(statement);
      const kind = declarationKind(statement);
      if (name && kind && OWNER_SYMBOLS.has(name)) {
        declarations.push({
          path: relative(ROOT, path),
          name,
          kind,
          exported: isExported(statement),
        });
      }
    }
  }
  return declarations.sort(
    (left, right) => left.path < right.path
      ? -1
      : left.path > right.path
      ? 1
      : left.name < right.name
      ? -1
      : left.name > right.name
      ? 1
      : 0,
  );
}

function importProjection(path: string): readonly Readonly<{
  module: string;
  typeOnly: boolean;
  bindings: readonly string[];
}>[] {
  return sourceFile(path).statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      return [];
    }
    const bindings = statement.importClause?.namedBindings;
    const names = bindings && ts.isNamedImports(bindings)
      ? bindings.elements.map((element) => element.name.text)
      : [];
    return [{
      module: statement.moduleSpecifier.text,
      typeOnly: statement.importClause?.isTypeOnly ?? false,
      bindings: names,
    }];
  });
}

function errorPolicy(code: RuntimeHostErrorCode): ErrorPolicy {
  const policy = ERROR_POLICY.find((candidate) => candidate.code === code);
  if (!policy) {
    throw new Error("test-policy-missing:" + code);
  }
  return policy;
}

function dataDescriptor(value: unknown, enumerable: boolean): PropertyDescriptor {
  return {
    configurable: false,
    enumerable,
    value,
    writable: false,
  };
}

function expectedKeys(expected: ExpectedError): readonly string[] {
  const keys = ["code", "retry", "recovery"];
  if (expected.safeRef !== undefined) {
    keys.push("safeRef");
  }
  if (expected.causeRef !== undefined) {
    keys.push("causeRef");
  }
  if (expected.currentRevision !== undefined) {
    keys.push("currentRevision");
  }
  return keys;
}

function assertExactRuntimeHostError(error: RuntimeHostError, expected: ExpectedError): void {
  const keys = expectedKeys(expected);
  const propertyNames = ["code", "message", "name", "recovery", "retry", "stack", ...keys.slice(3)].sort();

  expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
  expect(Object.isFrozen(error)).toBe(true);
  expect(Object.isSealed(error)).toBe(true);
  expect(Object.isExtensible(error)).toBe(false);
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe(expected.code);
  expect(error.stack).toBeUndefined();
  expect(Object.keys(error)).toEqual(keys);
  expect(Object.getOwnPropertyNames(error).sort()).toEqual(propertyNames);
  expect(Reflect.ownKeys(error).filter((key): key is symbol => typeof key === "symbol")).toEqual([]);
  expect(Object.getOwnPropertyDescriptor(error, "name")).toEqual(dataDescriptor("RuntimeHostError", false));
  expect(Object.getOwnPropertyDescriptor(error, "message")).toEqual(dataDescriptor(expected.code, false));
  expect(Object.getOwnPropertyDescriptor(error, "stack")).toEqual(dataDescriptor(undefined, false));
  expect(Object.getOwnPropertyDescriptor(error, "code")).toEqual(dataDescriptor(expected.code, true));
  expect(Object.getOwnPropertyDescriptor(error, "retry")).toEqual(dataDescriptor(expected.retry, true));
  expect(Object.getOwnPropertyDescriptor(error, "recovery")).toEqual(dataDescriptor(expected.recovery, true));
  expect("cause" in error).toBe(false);
  expect(Object.hasOwn(error, "cause")).toBe(false);

  for (const optionalKey of ["safeRef", "causeRef", "currentRevision"] as const) {
    const value = expected[optionalKey];
    if (value === undefined) {
      expect(optionalKey in error).toBe(false);
      expect(Object.getOwnPropertyDescriptor(error, optionalKey)).toBeUndefined();
    } else {
      expect(error[optionalKey]).toBe(value);
      expect(Object.getOwnPropertyDescriptor(error, optionalKey)).toEqual(dataDescriptor(value, true));
    }
  }
}

function validContext(code: RuntimeHostErrorCode): Readonly<{
  safeRef?: string;
  causeRef?: string;
  currentRevision?: number;
}> {
  if (code === "REVISION_CONFLICT") {
    return Object.freeze({ currentRevision: 7 });
  }
  return Object.freeze({
    safeRef: "ref:" + code.toLowerCase(),
    causeRef: "cause:" + code.toLowerCase(),
  });
}

function expectedError(code: RuntimeHostErrorCode, context: Readonly<{
  safeRef?: string;
  causeRef?: string;
  currentRevision?: number;
}>): ExpectedError {
  const policy = errorPolicy(code);
  return {
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    ...(context.safeRef === undefined ? {} : { safeRef: context.safeRef }),
    ...(context.causeRef === undefined ? {} : { causeRef: context.causeRef }),
    ...(context.currentRevision === undefined ? {} : { currentRevision: context.currentRevision }),
  };
}

function assertInvalidContext(
  code: RuntimeHostErrorCode,
  context: unknown,
): void {
  const expected: ExpectedError = {
    code: "HOST_RESPONSE_INVALID",
    retry: "after_restart",
    recovery: "reopen_runtime",
  };
  const kernel = kernelErrors.createRuntimeHostError(code, context as never);
  const host = hostErrors.createRuntimeHostError(code, context as never);
  expect(kernel).not.toBe(host);
  expect(Object.getOwnPropertyDescriptors(kernel)).toEqual(Object.getOwnPropertyDescriptors(host));
  assertExactRuntimeHostError(kernel, expected);
  assertExactRuntimeHostError(host, expected);
}

describe("ITEM-02 shared kernel runtime-error owner", () => {
  it("has one AST declaration/implementation owner, an exact Host compatibility shape, and no public or reverse edge", () => {
    expect(ownerDeclarations()).toEqual([
      {
        path: "packages/sdk/src/kernel/runtime-error.ts",
        name: "RuntimeHostError",
        kind: "interface",
        exported: true,
      },
      {
        path: "packages/sdk/src/kernel/runtime-error.ts",
        name: "RuntimeHostErrorCode",
        kind: "type",
        exported: true,
      },
      {
        path: "packages/sdk/src/kernel/runtime-error.ts",
        name: "RuntimeHostErrorRecovery",
        kind: "type",
        exported: true,
      },
      {
        path: "packages/sdk/src/kernel/runtime-error.ts",
        name: "RuntimeHostErrorRetry",
        kind: "type",
        exported: true,
      },
      {
        path: "packages/sdk/src/kernel/runtime-error.ts",
        name: "createRuntimeHostError",
        kind: "function",
        exported: true,
      },
    ]);

    const kernelSource = readFileSync(KERNEL_ERROR_PATH, "utf8");
    const hostSource = readFileSync(HOST_ERROR_PATH, "utf8");
    expect(hostSource).toBe(EXPECTED_HOST_SOURCE);
    expect(kernelSource).not.toMatch(/\bexport\s+(?:default|\*)\b/);
    expect(kernelSource).not.toMatch(
      /\bfrom\s+["'](?:\.\.\/)?(?:host|storage|session|adapters|provider)\//,
    );
    expect(importProjection(KERNEL_ERROR_PATH)).toEqual([]);
    expect(importProjection(CLOCK_PATH)).toEqual([
      {
        module: "../host/contract.js",
        typeOnly: true,
        bindings: ["ClockReading"],
      },
      {
        module: "./runtime-error.js",
        typeOnly: false,
        bindings: ["createRuntimeHostError"],
      },
    ]);

    const packageJson = JSON.parse(readFileSync(PACKAGE_PATH, "utf8")) as Readonly<{
      exports: Readonly<Record<string, unknown>>;
    }>;
    expect(Object.keys(packageJson.exports)).not.toContain("./kernel/runtime-error");
    expect(JSON.stringify(packageJson.exports)).not.toContain("runtime-error");
  });

  it("preserves the exact runtime export set and Host factory identity", () => {
    expect(Object.keys(kernelErrors)).toEqual(["createRuntimeHostError"]);
    expect(Object.keys(hostErrors)).toEqual(["createRuntimeHostError"]);
    expect(Object.is(hostErrors.createRuntimeHostError, kernelErrors.createRuntimeHostError)).toBe(true);
  });

  it("preserves every closed code policy, valid context relation, fresh errors, and descriptors", () => {
    expect(ERROR_POLICY).toHaveLength(34);
    expect(new Set(ERROR_POLICY.map((policy) => policy.code)).size).toBe(34);

    for (const policy of ERROR_POLICY) {
      const context = validContext(policy.code);
      const expected = expectedError(policy.code, context);
      const kernel = kernelErrors.createRuntimeHostError(policy.code, context);
      const host = hostErrors.createRuntimeHostError(policy.code, context);

      expect(kernel).not.toBe(host);
      expect(Object.getOwnPropertyDescriptors(kernel)).toEqual(Object.getOwnPropertyDescriptors(host));
      assertExactRuntimeHostError(kernel, expected);
      assertExactRuntimeHostError(host, expected);
      expect(JSON.stringify(kernel)).not.toContain("raw-");
    }
  });

  it("fails closed for invalid code or context before exposing data, while retaining valid safe context", () => {
    let unknownCodeTrapCalls = 0;
    const unknownCodeContext = new Proxy({}, {
      getPrototypeOf() {
        unknownCodeTrapCalls += 1;
        throw new Error("raw-unknown-code-context");
      },
      ownKeys() {
        unknownCodeTrapCalls += 1;
        throw new Error("raw-unknown-code-context");
      },
      getOwnPropertyDescriptor() {
        unknownCodeTrapCalls += 1;
        throw new Error("raw-unknown-code-context");
      },
    });
    assertInvalidContext("UNKNOWN_CODE" as RuntimeHostErrorCode, unknownCodeContext);
    expect(unknownCodeTrapCalls).toBe(0);

    let accessorReads = 0;
    const accessorContext: Record<string, unknown> = {};
    Object.defineProperty(accessorContext, "safeRef", {
      enumerable: true,
      get() {
        accessorReads += 1;
        return "ref:accessor";
      },
    });
    let proxyTrapCalls = 0;
    const throwingContext = new Proxy({}, {
      getPrototypeOf() {
        proxyTrapCalls += 1;
        throw new Error("raw-invalid-context");
      },
    });
    const inheritedContext = Object.create({ safeRef: "ref:inherited" });
    const invalidContexts: readonly unknown[] = [
      undefined,
      { currentRevision: -1 },
      { safeRef: "unsafe ref" },
      { causeRef: "unsafe ref" },
      { safeRef: "ref:valid", unexpected: "raw-extra-secret" },
      accessorContext,
      inheritedContext,
      [],
      null,
      throwingContext,
    ];
    for (const context of invalidContexts) {
      assertInvalidContext("REVISION_CONFLICT", context);
    }
    assertInvalidContext("HOST_MANIFEST_INVALID", { currentRevision: 7 });
    expect(accessorReads).toBe(0);
    expect(proxyTrapCalls).toBe(2);

    const safe = kernelErrors.createRuntimeHostError("HOST_MANIFEST_INVALID", {
      safeRef: "ref:manifest/7",
      causeRef: "cause:manifest/7",
    });
    assertExactRuntimeHostError(safe, {
      code: "HOST_MANIFEST_INVALID",
      retry: "never",
      recovery: "upgrade_host",
      safeRef: "ref:manifest/7",
      causeRef: "cause:manifest/7",
    });
  });
});
