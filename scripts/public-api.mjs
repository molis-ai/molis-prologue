import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

function defaultEntryNames() {
  const pkg = JSON.parse(readFileSync(resolve('packages/sdk/package.json'), 'utf8'));
  return Object.values(pkg.exports).map(target => target.types.replace(/^\.\/dist\//, ''));
}

// Read the declarations consumers receive, following only types reachable from public exports.
// The single public API authority: full emitted .d.ts type shapes across every subpath in
// packages/sdk/package.json#exports, compared against public-api.snapshot.txt.
export function publicApi(root = resolve('packages/sdk/dist'), entryNames = defaultEntryNames()) {
  const program = ts.createProgram(entryNames.map(name => resolve(root, name)), { moduleResolution: ts.ModuleResolutionKind.NodeNext, module: ts.ModuleKind.NodeNext, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const normalizedRoot = root.replaceAll('\\', '/').replace(/\/+$/, '') + '/';
  const seen = new Set(); const declarations = new Map(); const exports = [];
  function visitSymbol(symbol) {
    if (!symbol) return;
    if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    if (seen.has(symbol)) return;
    seen.add(symbol);
    for (const node of symbol.declarations ?? []) {
      const file = node.getSourceFile();
      if (!file.fileName.replaceAll('\\', '/').startsWith(normalizedRoot) || !file.isDeclarationFile) continue;
      if (!(ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node) || ts.isEnumDeclaration(node))) continue;
      const rel = relative(root, file.fileName).replaceAll('\\', '/');
      const key = `${rel}:${node.pos}`;
      declarations.set(key, { name: `${rel} :: ${symbol.name}`, text: printer.printNode(ts.EmitHint.Unspecified, node, file) });
      function walk(child) {
        if (ts.isIdentifier(child)) visitSymbol(checker.getSymbolAtLocation(child));
        ts.forEachChild(child, walk);
      }
      ts.forEachChild(node, walk);
    }
  }
  for (const entry of entryNames) {
    const file = program.getSourceFile(resolve(root, entry));
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) throw new Error(`Missing built entry ${entry}; run pnpm build first.`);
    const symbols = checker.getExportsOfModule(module).sort((a, b) => a.name.localeCompare(b.name));
    exports.push(`[${entry}]\n${symbols.map(s => s.name).join('\n')}`);
    symbols.forEach(visitSymbol);
  }
  return exports.join('\n\n') + '\n\n' + [...declarations.values()].sort((a, b) => a.name.localeCompare(b.name) || a.text.localeCompare(b.text)).map(d => `${d.name}\n${d.text}`).join('\n\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const target = 'packages/sdk/test/public-api.snapshot.txt';
  const current = publicApi();
  if (process.argv.includes('--update')) writeFileSync(target, current);
  else if (readFileSync(target, 'utf8') !== current) throw new Error('Public API declaration shape changed. Review the diff, then run pnpm quality:api:update.');
}
