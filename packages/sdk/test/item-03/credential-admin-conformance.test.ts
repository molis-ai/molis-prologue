import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS as CANONICAL_ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
} from "../../src/admin/core/domain/conformance-data.js";
import {
  credentialAdminConformanceFactory,
} from "../../src/model/testing/credential-admin-conformance.js";
import {
  ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
  runAdminConformanceKit,
} from "../../src/admin/testing/admin-conformance.js";

type RuntimeModuleReference = Readonly<{
  specifier: string;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "require";
}>;

type RuntimeTestingEdge = RuntimeModuleReference & Readonly<{
  fromFile: string;
  resolvedFile: string;
}>;

const ADMIN_REGISTRATION_FILE = fileURLToPath(
  new URL("../../src/model/adapters/credential-admin-registration.ts", import.meta.url),
);
const PRODUCTION_DEPENDENCY_FILE = fileURLToPath(
  new URL("../../src/model/core/domain/credential.ts", import.meta.url),
);
const SDK_SOURCE_DIRECTORY = fileURLToPath(new URL("../../src/", import.meta.url));
const SDK_TESTING_DIRECTORY = fileURLToPath(new URL("../../src/admin/testing/", import.meta.url));
const MODEL_TESTING_DIRECTORY = fileURLToPath(
  new URL("../../src/model/testing/", import.meta.url),
);
const MODULE_RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};

function isWithinDirectory(file: string, directory: string): boolean {
  const relative = path.relative(directory, file);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== "..");
}

function collectRuntimeModuleReferences(sourceFile: ts.SourceFile): readonly RuntimeModuleReference[] {
  const references: RuntimeModuleReference[] = [];

  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement)
      && ts.isStringLiteralLike(statement.moduleSpecifier)
      && (statement.importClause === undefined || !statement.importClause.isTypeOnly)
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "import" });
    }

    if (
      ts.isExportDeclaration(statement)
      && statement.moduleSpecifier !== undefined
      && ts.isStringLiteralLike(statement.moduleSpecifier)
      && !statement.isTypeOnly
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "export-from" });
    }

    if (
      ts.isImportEqualsDeclaration(statement)
      && !statement.isTypeOnly
      && ts.isExternalModuleReference(statement.moduleReference)
      && statement.moduleReference.expression !== undefined
      && ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      references.push({
        specifier: statement.moduleReference.expression.text,
        syntax: "import-equals",
      });
    }
  }

  function visit(node: ts.Node): void {
    const onlyArgument = ts.isCallExpression(node) && node.arguments.length === 1
      ? node.arguments[0]
      : undefined;
    if (
      ts.isCallExpression(node)
      && onlyArgument !== undefined
      && ts.isStringLiteralLike(onlyArgument)
    ) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        references.push({ specifier: onlyArgument.text, syntax: "dynamic-import" });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
        references.push({ specifier: onlyArgument.text, syntax: "require" });
      }
    }
    ts.forEachChild(node, visit);
  }

  ts.forEachChild(sourceFile, visit);
  return references;
}

function findProductionToTestingRuntimeEdges(
  sourceOverrides: ReadonlyMap<string, string> = new Map(),
): readonly RuntimeTestingEdge[] {
  const pending = [ADMIN_REGISTRATION_FILE];
  const visited = new Set<string>();
  const violations: RuntimeTestingEdge[] = [];

  while (pending.length > 0) {
    const fromFile = path.resolve(pending.pop()!);
    if (visited.has(fromFile)) {
      continue;
    }
    visited.add(fromFile);

    const sourceText = sourceOverrides.get(fromFile) ?? readFileSync(fromFile, "utf8");
    const sourceFile = ts.createSourceFile(
      fromFile,
      sourceText,
      ts.ScriptTarget.ES2024,
      true,
      ts.ScriptKind.TS,
    );

    for (const reference of collectRuntimeModuleReferences(sourceFile)) {
      const resolved = ts.resolveModuleName(
        reference.specifier,
        fromFile,
        MODULE_RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved === undefined) {
        continue;
      }

      const resolvedFile = path.resolve(resolved);
      if (
        isWithinDirectory(resolvedFile, SDK_TESTING_DIRECTORY) ||
        isWithinDirectory(resolvedFile, MODEL_TESTING_DIRECTORY)
      ) {
        violations.push({ ...reference, fromFile, resolvedFile });
        continue;
      }
      if (isWithinDirectory(resolvedFile, SDK_SOURCE_DIRECTORY)) {
        pending.push(resolvedFile);
      }
    }
  }

  return violations;
}

describe("WO-ITEM-03-023 production dependency correction", () => {
  it("keeps the production runtime graph below testing while preserving the canonical tuple", () => {
    expect(ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS).toBe(
      CANONICAL_ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    );
    expect(Object.isFrozen(CANONICAL_ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS)).toBe(true);
    expect(findProductionToTestingRuntimeEdges()).toEqual([]);
  });

  it.each([
    [
      "value import",
      ADMIN_REGISTRATION_FILE,
      `import { runAdminConformanceKit } from "../../admin/testing/admin-conformance.js";`,
      "import",
    ],
    [
      "export-from through a production dependency",
      PRODUCTION_DEPENDENCY_FILE,
      `export { runAdminConformanceKit } from "../../../admin/testing/admin-conformance.js";`,
      "export-from",
    ],
    [
      "import-equals",
      ADMIN_REGISTRATION_FILE,
      `import conformance = require("../../admin/testing/admin-conformance.js");`,
      "import-equals",
    ],
    [
      "dynamic import",
      ADMIN_REGISTRATION_FILE,
      `void import("../../admin/testing/admin-conformance.js");`,
      "dynamic-import",
    ],
    [
      "require",
      ADMIN_REGISTRATION_FILE,
      `const conformance = require("../../admin/testing/admin-conformance.js");`,
      "require",
    ],
  ] as const)("rejects a %s runtime-edge mutant", (_label, mutatedFile, source, syntax) => {
    const violations = findProductionToTestingRuntimeEdges(new Map([[mutatedFile, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      fromFile: mutatedFile,
      syntax,
    });
    expect(isWithinDirectory(violations[0]!.resolvedFile, SDK_TESTING_DIRECTORY)).toBe(true);
  });

  it("allows erased type-only import and export edges", () => {
    const typeOnlySources = [
      `import type { AdminConformanceAdapter } from "../../admin/testing/admin-conformance.js";`,
      `export type { AdminConformanceAdapter } from "../../admin/testing/admin-conformance.js";`,
    ];
    for (const source of typeOnlySources) {
      expect(findProductionToTestingRuntimeEdges(new Map([[ADMIN_REGISTRATION_FILE, source]]))).toEqual([]);
    }
  });
});

describe("WO-ITEM-03-005-A credential production conformance", () => {
  it("runs the accepted production runner against real Credential CRUD/freeze/use", async () => {
    const result = await runAdminConformanceKit(
      credentialAdminConformanceFactory,
      { suiteVersion: "1", seed: "item03-credential-admin-conformance-v1" },
    );

    expect(credentialAdminConformanceFactory.implementationKind).toBe("production_adapter");
    expect(credentialAdminConformanceFactory.descriptor).toMatchObject({
      suiteVersion: "1",
      kind: "credential",
      definitionSchemaVersion: "1",
      filterSchemaVersion: "1",
      summarySchemaVersion: "1",
      registrationVersion: 1,
      deleteCapability: "enabled",
      deletePolicy: "revoke_on_next_use",
    });
    expect(credentialAdminConformanceFactory.descriptor.capabilities).toEqual([
      "create", "update", "delete", "get", "list", "freeze",
    ]);
    expect(credentialAdminConformanceFactory.descriptor.stableSortFields).toEqual([
      "id", "revision",
    ]);
    expect(credentialAdminConformanceFactory.descriptor.excludedHostClaims).toEqual(
      ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS,
    );

    expect(result.evidenceKind).toBe("production_adapter");
    expect(result.domainMatrixEligible).toBe(true);
    expect(result.kind).toBe("credential");
    expect(result.scenarioDigests).toHaveLength(10);
    expect(result.passedContractIds).toEqual([
      "CTR-ITEM-06-001",
      "CTR-ITEM-06-002",
      "CTR-ITEM-06-003",
      "CTR-ITEM-06-004",
      "CTR-ITEM-06-005",
      "CTR-ITEM-06-007",
    ]);
    expect(result.passedContractIds).not.toContain("CTR-ITEM-06-006");
    expect(result.excludedHostClaims).toEqual(ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS);
  });
});
