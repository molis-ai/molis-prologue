import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../../..");
const PACKAGES_ROOT = resolve(ROOT, "packages");
const TYPECHECK_CONFIG = resolve(ROOT, "tsconfig.typecheck.json");
const TYPECHECK_TARGET = "packages/sdk/test/item-03/model-input-declaration.typecheck.ts";

function walkFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(root, entry.name);
    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

type VitestRegistrations = Readonly<{
  cases: ReadonlySet<string>;
  suites: ReadonlySet<string>;
}>;

function importedVitestRegistrations(sourceFile: ts.SourceFile): VitestRegistrations {
  const cases = new Set<string>();
  const suites = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== "vitest" ||
      !statement.importClause?.namedBindings ||
      !ts.isNamedImports(statement.importClause.namedBindings)
    ) {
      continue;
    }
    for (const element of statement.importClause.namedBindings.elements) {
      const imported = element.propertyName?.text ?? element.name.text;
      if (imported === "it" || imported === "test") cases.add(element.name.text);
      if (imported === "describe") suites.add(element.name.text);
    }
  }
  return { cases, suites };
}

const REGISTRATION_MODIFIERS = new Set(["concurrent", "fails", "only", "sequential", "skip", "todo"]);
const REGISTRATION_BUILDERS = new Set(["each", "for"]);

function unwrapParentheses(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) ? unwrapParentheses(expression.expression) : expression;
}

function memberName(expression: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | undefined {
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  const argument = expression.argumentExpression;
  return argument && ts.isStringLiteral(argument) ? argument.text : undefined;
}

function isDirectRegistrationSubject(expression: ts.Expression, registrations: ReadonlySet<string>): boolean {
  const candidate = unwrapParentheses(expression);
  if (ts.isIdentifier(candidate)) return registrations.has(candidate.text);
  if (ts.isPropertyAccessExpression(candidate) || ts.isElementAccessExpression(candidate)) {
    return (
      REGISTRATION_MODIFIERS.has(memberName(candidate) ?? "") &&
      isDirectRegistrationSubject(candidate.expression, registrations)
    );
  }
  return false;
}

function isBuilderCall(call: ts.CallExpression, registrations: ReadonlySet<string>): boolean {
  const callee = unwrapParentheses(call.expression);
  return (
    call.arguments.length > 0 &&
    (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) &&
    REGISTRATION_BUILDERS.has(memberName(callee) ?? "") &&
    isDirectRegistrationSubject(callee.expression, registrations)
  );
}

function isBuilderResult(expression: ts.Expression, registrations: ReadonlySet<string>): boolean {
  const candidate = unwrapParentheses(expression);
  return ts.isCallExpression(candidate) && isBuilderCall(candidate, registrations);
}

function isRegistrationCall(call: ts.CallExpression, registrations: ReadonlySet<string>): boolean {
  if (call.arguments.length === 0) return false;
  return (
    isDirectRegistrationSubject(call.expression, registrations) ||
    isBuilderResult(call.expression, registrations)
  );
}

function isEagerlyRegistered(call: ts.CallExpression, suites: ReadonlySet<string>): boolean {
  let current: ts.Node = call;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isFunctionLike(parent)) {
      const suiteCall = parent.parent;
      if (
        !(ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) ||
        !ts.isCallExpression(suiteCall) ||
        !suiteCall.arguments.includes(parent as ts.Expression) ||
        !isRegistrationCall(suiteCall, suites)
      ) {
        return false;
      }
      current = suiteCall;
      continue;
    }
    current = parent;
  }
  return true;
}

function hasVitestCase(source: string, fileName = "candidate.test.ts"): boolean {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const registrations = importedVitestRegistrations(sourceFile);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      isRegistrationCall(node, registrations.cases) &&
      isEagerlyRegistered(node, registrations.suites)
    ) {
      found = true;
      return;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

describe("test file conventions", () => {
  it("distinguishes empty runtime files from direct, aliased, and table-driven Vitest cases", () => {
    expect(hasVitestCase('import { describe, expect } from "vitest"; void describe; void expect;')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; it("works", () => {});')).toBe(true);
    expect(hasVitestCase('import { test as check } from "vitest"; check("works", () => {});')).toBe(true);
    expect(hasVitestCase('import { it } from "vitest"; it.each([1])("works", () => {});')).toBe(true);
    expect(hasVitestCase('import { test as check } from "vitest"; check.each([1])("works", () => {});')).toBe(
      true,
    );
    expect(
      hasVitestCase('import { describe as suite, it } from "vitest"; suite("group", () => { it("works", () => {}); });'),
    ).toBe(true);
    expect(hasVitestCase('import { it } from "vitest"; it.each([1]);')).toBe(false);
    expect(hasVitestCase('import { test } from "vitest"; test.each([1]);')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; void it.skip;')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; it.skip();')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; void it.each([1]).skip;')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; it.each([1]).skip();')).toBe(false);
    expect(
      hasVitestCase('import { it } from "vitest"; it.each([1]).skip("not registered", () => {});'),
    ).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; it.extend({ value: 1 });')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; it.helper("not a case");')).toBe(false);
    expect(hasVitestCase('import { it } from "vitest"; function neverCalled() { it("hidden", () => {}); }')).toBe(
      false,
    );
  });

  it("keeps every file selected by the runtime suffix backed by a Vitest case", () => {
    const emptyRuntimeFiles = walkFiles(PACKAGES_ROOT)
      .filter((path) => /\/test\/.*\.test\.m?ts$/u.test(path))
      .filter((path) => !hasVitestCase(readFileSync(path, "utf8"), path))
      .map((path) => relative(ROOT, path));

    expect(emptyRuntimeFiles).toEqual([]);
  });

  it("compiles the dedicated typecheck set with the repository strict TypeScript config", () => {
    const config = JSON.parse(readFileSync(TYPECHECK_CONFIG, "utf8")) as {
      extends?: string;
      include?: string[];
    };
    expect(config.extends).toBe("./tsconfig.base.json");
    expect(config.include).toEqual(["packages/**/test/**/*.typecheck.ts"]);

    const typecheckFiles = walkFiles(PACKAGES_ROOT)
      .filter((path) => /\/test\/.*\.typecheck\.ts$/u.test(path))
      .map((path) => relative(ROOT, path));
    expect(typecheckFiles).toContain(TYPECHECK_TARGET);

    const result = spawnSync(
      process.execPath,
      [
        resolve(ROOT, "node_modules/typescript/bin/tsc"),
        "--project",
        TYPECHECK_CONFIG,
        "--pretty",
        "false",
        "--listFiles",
      ],
      { cwd: ROOT, encoding: "utf8" },
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
    expect(result.stdout.split(/\r?\n/u)).toContain(resolve(ROOT, TYPECHECK_TARGET));
  });
});
