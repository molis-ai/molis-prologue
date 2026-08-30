import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const PRIVATE_ROOT = fileURLToPath(new URL("../../src/composition/m2-runtime.ts", import.meta.url));
const TARGET_SOURCE = fileURLToPath(new URL(
  "../../src/checkpoint/core/application/persist-rewind.ts",
  import.meta.url,
));
const CHECKPOINT_SOURCE = fileURLToPath(new URL("../../src/checkpoint/", import.meta.url));

function formatDiagnostic(diagnostic: ts.Diagnostic): string {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
  if (!diagnostic.file || diagnostic.start === undefined) return `TS${diagnostic.code} ${message}`;
  const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
  return `${path.relative(process.cwd(), diagnostic.file.fileName)}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${message}`;
}

function isCheckpointSource(fileName: string): boolean {
  const relative = path.relative(CHECKPOINT_SOURCE, path.resolve(fileName));
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

describe("ITEM-16 M2 private-root strict ownership gate", () => {
  it("keeps every diagnostic owned by packages/sdk/src/checkpoint at zero", () => {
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
    const sourcePaths = program.getSourceFiles().map((source) => path.resolve(source.fileName));
    expect(sourcePaths).toContain(path.resolve(TARGET_SOURCE));

    const diagnostics = [
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ];
    const checkpointDiagnostics = diagnostics.filter((diagnostic) =>
      diagnostic.file !== undefined && isCheckpointSource(diagnostic.file.fileName),
    );
    expect(checkpointDiagnostics.map(formatDiagnostic)).toEqual([]);
  }, 15_000);
});
