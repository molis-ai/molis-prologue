import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { InterfaceDeclaration } from "typescript";
import { describe, expect, it } from "vitest";

const SDK = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ts = createRequire(import.meta.url)("typescript") as typeof import("typescript");

/*
 * 公开面守卫（G4）。App 能碰到的只有 `package.json` 的 `exports` 列的那几个入口，
 * 入口里导出的每个名字都是对消费者的一句承诺——加一个、删一个、改个名、从值变成
 * 类型，都不该是顺手的事。所以这里把「名字 + 种类」写成快照，变了就红，要有意更新：
 *
 *   pnpm exec vitest run packages/sdk/test/public-surface.test.ts -u
 *
 * 只看入口文件里**显式写出来的** `export { … } from`。`export *` 或在入口里直接
 * 声明导出，会让名字藏到快照看不见的地方，所以一律不许（根入口本来就只许从各模块的
 * `api/index.ts` 转出，live-tree 已经守着）。`verbatimModuleSyntax` 要求纯类型的转出
 * 必须带 `type`，所以这里读到的种类就是真种类。
 */
const words = (text: string): string[] => text.trim().split(/\s+/);

type EntryExports = { readonly subpath: string; readonly source: string; readonly names: readonly string[] };

function entries(): EntryExports[] {
  const pkg = JSON.parse(readFileSync(join(SDK, "package.json"), "utf8")) as {
    exports: Record<string, { types: string }>;
  };
  return Object.entries(pkg.exports).map(([subpath, target]) => {
    // ./dist/testing/api/index.d.ts → src/testing/api/index.ts
    const source = target.types.replace(/^\.\/dist\//, "src/").replace(/\.d\.ts$/, ".ts");
    return { subpath, source, names: explicitExports(source) };
  });
}

function explicitExports(source: string): string[] {
  const file = ts.createSourceFile(source, readFileSync(join(SDK, source), "utf8"), ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause === undefined || !ts.isNamedExports(statement.exportClause)) {
        throw new Error(`${source}: 入口不许 \`export *\`，要把名字一个个写出来。`);
      }
      for (const element of statement.exportClause.elements) {
        const kind = statement.isTypeOnly || element.isTypeOnly ? "type" : "value";
        names.push(`${kind} ${element.name.text}`);
      }
    } else if (
      ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) &&
        ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
    ) {
      throw new Error(`${source}: 入口不许直接声明导出，要从模块的 api/index.ts 转出。`);
    }
  }
  return names.sort();
}

/*
 * **experimental**（`@prologue/sdk/experimental`）：「已实现、已测试，但还没有真实消费者、或没接到
 * Runtime 上」的值，单独放在 `./experimental` 子路径，不占根入口。**可以用，但不承诺稳定**——有第二家
 * App 真去用之前，它的形状可以改，不走主版本。
 *
 * 名单要**诚实**：名字一旦被生产代码用上，或有了真实消费者，就晋升到根入口并从这里摘掉——
 * 下面有一条测试守着。
 */
const EXPERIMENTAL = words(`
  DATA_SOURCE_DEFAULT_RULES OFFICIAL_RESEARCH_PACK acceptAction addCounts
  assertAnchorUsable assertFixtureUsable assertIndexFrozen assertMayElicit assertNotSelfAccepted
  assertSinkTyped callOverStdio checkReplay commandHook compact conversationToMessages
  createClaimRegistry createDataSourceRegistry createEventLog createInterventionStore
  createMcpAuthStore createPluginCatalog createPluginInstaller createProviderCounter
  createRefineEngine createUiControl dryRun emitCard exportCollection exportMemories filterHistory goalInputsFrom
  holderOf httpHandshake httpHook importCollection importMemories isPlanPosture isPublicErrorClean
  permissionUnion planGoals planTasks prepareMcpCall prepareMutation promptHook proposeRepair
  readCard readQueryBlock resolvePackConfig runMutation shouldCompact startAuthorization
  stdioHandshake verifyAcceptance weave
  BUILT_IN_CHARACTERS DEFAULT_CALLBACK_TIMEOUT_MS DEFAULT_CATALOG_LIMITS DEFAULT_DANGER_PATTERNS
  DEFAULT_GUARDRAIL_TIMEOUT_MS DEFAULT_HOOK_TIMEOUT_MS DEFAULT_MCP_HTTP_TIMEOUT_MS
  DEFAULT_REFINE_BUDGET DEFAULT_RESOURCE_READ_LIMITS DEFAULT_SCHEDULE_LIMITS DEFAULT_SKILL_DIRS
  EXPORT_FORMAT_VERSION EXPORT_SCHEMA_VERSION HUNK_CONTEXT MAX_CARD_PAYLOAD_CHARS
  MAX_EXPORT_ROWS MAX_HOOK_OUTPUT_CHARS MAX_HUNKS MAX_HUNK_LINES MAX_OBJECTIVE_CONDITIONS
  MAX_TODO_CHARS OBSERVE_ONLY_EVENTS REDACTED_PATH ROW_DATA_SOURCE_LABEL
  SESSION_SEARCH_MAX_HITS SESSION_SEARCH_MAX_SESSIONS assertSnapshotLive
  isContextCompactionExcerptResult wrapHistoricalData
`);

describe("公开面：入口导出的名字与种类", () => {
  it("每个入口导出的名字和种类都写在快照里，增删改名要有意更新", async () => {
    const label = (subpath: string, name: string): string =>
      subpath === "./experimental" && name.startsWith("value ") && EXPERIMENTAL.includes(name.slice("value ".length))
        ? `${name}  [experimental]`
        : name;
    const text = entries()
      .map(
        ({ subpath, source, names }) =>
          `== ${subpath}  (${source}, ${names.length} 个) ==\n${names.map((name) => label(subpath, name)).join("\n")}\n`,
      )
      .join("\n");
    const header =
      "# 公开入口导出的名字与种类（packages/sdk/test/public-surface.test.ts 生成）。\n" +
      "# 变了要有意更新：pnpm exec vitest run packages/sdk/test/public-surface.test.ts -u\n\n";
    await expect(header + text).toMatchFileSnapshot("./__snapshots__/public-surface.txt");
  }, 30_000);

  it("experimental 名单是诚实的：全部位于 ./experimental 子路径、不污染根入口，且没有被生产代码接上", () => {
    const allEntries = entries();
    const root = allEntries.find((entry) => entry.subpath === ".");
    const expEntry = allEntries.find((entry) => entry.subpath === "./experimental");
    const rootValues = new Set((root?.names ?? []).filter((n) => n.startsWith("value ")).map((n) => n.slice("value ".length)));
    const expValues = new Set((expEntry?.names ?? []).filter((n) => n.startsWith("value ")).map((n) => n.slice("value ".length)));
    expect(EXPERIMENTAL.filter((name) => !expValues.has(name)), "名单里有不在 ./experimental 的值").toEqual([]);
    expect([...expValues].filter((name) => !EXPERIMENTAL.includes(name)), "./experimental 有未登记在 EXPERIMENTAL 的值").toEqual([]);
    expect(EXPERIMENTAL.filter((name) => rootValues.has(name)), "experimental 值不得同时挂在根入口").toEqual([]);
    expect(EXPERIMENTAL.filter((name, i, all) => all.indexOf(name) !== i), "名单里有重复").toEqual([]);

    const SRC = join(SDK, "src");
    const walk = (at: string, acc: string[] = []): string[] => {
      for (const entry of readdirSync(at)) {
        const target = join(at, entry);
        if (statSync(target).isDirectory()) walk(target, acc);
        else if (target.endsWith(".ts") && !target.endsWith(".d.ts") && !/(^|\/)(index|experimental|node|tauri)\.ts$/.test(target)) acc.push(target);
      }
      return acc;
    };
    const files = walk(SRC).map((file) => ({ file, text: readFileSync(file, "utf8") }));
    const wired: string[] = [];
    for (const name of EXPERIMENTAL) {
      const word = new RegExp(`(?<![A-Za-z0-9_$])${name}(?![A-Za-z0-9_$])`);
      const declared = new RegExp(`export\\s+(?:declare\\s+)?(?:async\\s+)?(?:const|let|function\\*?|class|enum)\\s+${name}\\b`);
      const users = files.filter((f) => word.test(f.text) && !declared.test(f.text));
      if (users.length > 0) wired.push(`${name}（被 ${users.map((u) => u.file.slice(SRC.length + 1)).slice(0, 2).join("、")} 用了）`);
    }
    expect(wired, "这些名字已经被生产代码用上了，晋升到根入口并从 EXPERIMENTAL 里摘掉").toEqual([]);
  }, 30_000);
});

/*
 * `Runtime` 句柄的成员分三档。**档位是人写的**——快照只能记下发生了什么，没法替人判断
 * 一个新成员该归哪一档；所以新增成员必须在这里表态，漏了就红。
 *
 * - A：真实消费者在用。
 * - B：公开能力，暂无消费者。要么是需求分册点名的能力，要么是那类能力的原语；
 *   保留，都有测试。
 * - C：基础设施 / 诊断回显，不是稳定的 App 合同。成员上必须有 `@internal`。
 *
 * A 和 B 之间的移动是自由的（来了消费者就从 B 挪到 A）；进出 C 要同时改 `@internal`。
 */

const TIER_A = words(`
  identity state ledgerFailures capabilityReport assembly store resources hooks skills mcp
  connectMcp refreshMcp disconnectMcp boards delivery background waits characters subagents memory
  bindMemory memoryCandidates adoptMcpTools discoverSkillsIn beginIntake effects queue images typesafe
  surfaces acceptInjection findAgentStart idempotent
  listOpenWork parseResource tools createToolInvoker createSystemToolRunner createMutator
  startAgentRun readClock credentials sessions workspace inspectIdempotent shutdown
`);

const TIER_B = words(`
  capabilities usage usageEntries models probeModel goals artifacts sources
  extractFromSource ingestWebPage ingestSourceFrom readMcpResource readMcpPrompt collections
  migrate functions runFunction replayFunction inspectFunction heartbeats webSearch speech
  parseDocument collectResources restorePendings posture systemTools
  harnesses loadPolicySnapshot resourceLeases
`);

const TIER_C = words(`random assembled defaults`);

interface RuntimeMember {
  readonly name: string;
  readonly internal: boolean;
}

function runtimeMembers(): RuntimeMember[] {
  const source = "src/composition/core/runtime.ts";
  const file = ts.createSourceFile(source, readFileSync(join(SDK, source), "utf8"), ts.ScriptTarget.Latest, true);
  const found = file.statements.find(
    (statement): statement is InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === "Runtime",
  );
  if (found === undefined) {
    throw new Error(`${source}: 找不到 interface Runtime。`);
  }
  return found.members.map((member) => {
    if (member.name === undefined) {
      throw new Error(`${source}: Runtime 上有一个没有名字的成员（${member.getText(file).slice(0, 40)}）。`);
    }
    return {
      name: member.name.getText(file),
      internal: ts.getJSDocTags(member).some((tag) => tag.tagName.text === "internal"),
    };
  });
}

describe("公开面：Runtime 句柄的成员分档", () => {
  const members = runtimeMembers();
  const names = members.map((member) => member.name);

  it("三档互不相交，并且正好覆盖 Runtime 的每一个成员——新增成员要先表态归哪一档", () => {
    const tiered = [...TIER_A, ...TIER_B, ...TIER_C];
    expect(tiered.filter((name, index) => tiered.indexOf(name) !== index), "同一个成员出现在了两档里").toEqual([]);
    expect(names.filter((name) => !tiered.includes(name)), "Runtime 新增了成员，要在这里归档").toEqual([]);
    expect(tiered.filter((name) => !names.includes(name)), "档位里的成员已经不在 Runtime 上了").toEqual([]);
  });

  it("C 档的成员标 @internal，A / B 档的不标", () => {
    const internal = members.filter((member) => member.internal).map((member) => member.name);
    expect([...internal].sort()).toEqual([...TIER_C].sort());
  });
});
