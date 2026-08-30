import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const PRIVATE_ROOT = fileURLToPath(new URL("../../src/composition/m2-runtime.ts", import.meta.url));
const MODEL_SOURCE = fileURLToPath(new URL("../../src/model/", import.meta.url));

function formatDiagnostic(diagnostic: ts.Diagnostic): string {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
  if (!diagnostic.file || diagnostic.start === undefined) return `TS${diagnostic.code} ${message}`;
  const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  return `${path.relative(process.cwd(), diagnostic.file.fileName)}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${message}`;
}

describe("ITEM-03 M2 private-root strict ownership gate", () => {
  it("keeps every diagnostic owned by packages/sdk/src/model at zero", () => {
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2024,
      lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      useUnknownInCatchVariables: true,
      verbatimModuleSyntax: true,
      isolatedModules: true,
      types: [],
      skipLibCheck: false,
      noEmit: true,
    };
    const program = ts.createProgram({ rootNames: [PRIVATE_ROOT], options });
    const diagnostics = [
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ];
    const modelDiagnostics = diagnostics.filter((diagnostic) =>
      diagnostic.file !== undefined && path.resolve(diagnostic.file.fileName).startsWith(MODEL_SOURCE),
    );
    expect(modelDiagnostics.map(formatDiagnostic)).toEqual([]);
  }, 15_000);
});
