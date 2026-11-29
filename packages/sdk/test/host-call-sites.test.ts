import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(fileURLToPath(new URL("../src", import.meta.url)));
const ts = createRequire(import.meta.url)("typescript") as typeof import("typescript");

/*
 * 副作用单链守卫（G3）。AGENTS.md §5：外部副作用统一走「准备 → 策略 / 审批 → 执行 → 回执」，
 * Host 是最终执行者。这条规矩原来只是人记着的——现在把「谁可以调用 Host 上会改外界的那几个
 * 方法」写成一张表，新增调用点要在这里加一行，并说清它过哪道门。
 *
 * 只收**会改外界**的：派出栅栏、写盘、跑命令与交互进程、出网、凭据。取消 / 关闭只会让副作用
 * 变少，租约是协调状态，读类方法没有副作用——这些不在表里。
 *
 * 按**文件**而不是按接收者：工作区的变更口上有同名方法（`mutatorOf().applyPatch` 不是 Host
 * 调用），没有类型就分不清。所以表里个别文件是同名方法造成的，已在 `why` 里点明；这一档
 * 守的是「新文件里冒出一个调用」，不是逐个接收者。
 *
 * Host 的实现（`host/plugin/`）和测试替身（`testing/`）本身就是这些方法的落地，不在检查范围。
 */
interface Gate {
  readonly methods: readonly string[];
  readonly files: readonly string[];
  readonly why: string;
}

const GATES: readonly Gate[] = [
  {
    methods: ["openDispatch", "closeDispatch", "settleDispatch"],
    files: ["effect-policy/core/dispatch.ts"],
    why: "派出栅栏就是副作用链自己：只有链能开、关、结算。",
  },
  {
    methods: ["applyPatch", "changePath", "rewindToCheckpoint", "startBackgroundCommand"],
    files: [
      // 补丁与路径、后台命令各在变更口的一簇里；回退在检查点那一簇。
      "workspace/core/mutate-patch.ts",
      "workspace/core/mutate-command.ts",
      "workspace/core/checkpoint.ts",
      // 同名的是 `mutatorOf().applyPatch`，不是 Host。
      "agent/core/system-tools-workspace.ts",
    ],
    why: "写盘和起后台命令都在工作区的变更口里，由它把每一笔送进链。",
  },
  {
    methods: ["runCommand", "openInteractive", "writeInteractive"],
    files: [
      "workspace/core/mutate-command.ts",
      // 同名的是 `mutatorOf()` 上的方法，不是 Host。
      "agent/core/system-tools-workspace.ts",
      "agent/core/system-tools.ts",
      // 写后检查：执行器交回的命令也经 `mutatorOf().runCommand` 进链。
      "agent/core/after-write-check.ts",
      // 下面几处**不过 effect 链**：App 登记 / 传入的传输，由 Host 的沙箱档位与硬拒绝兜底，
      // 不经审批与回执（hooks / MCP 分册、architecture-hygiene.md K2 / K3 写明）。
      "hooks/plugin/transport.ts",
      "mcp/plugin/stdio.ts",
      // `connectMcp` 把 Host 的交互进程口交给 MCP 的 stdio 传输（连接是 App 开的，不是模型发起的）。
      "composition/core/runtime-mcp.ts",
      "skill/plugin/git.ts",
    ],
    why: "模型驱动的命令和进程都经变更口进链；其余是 App 驱动、由 Host 档位把关的传输。",
  },
  {
    methods: ["executeModelNetwork"],
    files: [
      "agent/core/loop-model-call.ts",
      // 本 Run 的网络窄口只放 model 通道、自己的句柄，取消/终态关口；工具出网仍走工具链。
      "agent/core/agent-network-boundary.ts",
      "session/core/run.ts",
      "model/core/model-response.ts",
      // 模型探测（`probeModel`）和 MCP 的 HTTP 传输（`connectMcp`）。
      "composition/core/runtime-facades.ts",
      "composition/core/runtime-mcp.ts",
      // 抓一页公开网页（`fetchPageHere`）：`web` 通道，不带钥匙，地址闸在 Host 那一侧。
      "composition/core/assemble-storage.ts",
      "source/core/search-surface.ts",
      "model/core/speech-surface.ts",
      "hooks/plugin/transport.ts",
      "mcp/plugin/http.ts",
    ],
    why: "出网由 Host 按 channel 分类放行；联网搜索、抓网页、语音在工具层过审批。",
  },
  {
    methods: ["writeCredential", "replaceCredential", "deleteCredential"],
    files: ["composition/core/runtime-facades.ts", "mcp/plugin/oauth-node.ts"],
    why: "凭据由 App 经 `runtime.credentials` 驱动，明文进 Host、不回 JavaScript。",
  },
];

const EXEMPT = ["host/plugin/", "testing/"];
const WATCHED = new Set(GATES.flatMap((gate) => gate.methods));

function sources(at: string, acc: string[] = []): string[] {
  for (const name of readdirSync(at)) {
    const target = join(at, name);
    if (statSync(target).isDirectory()) sources(target, acc);
    else if (target.endsWith(".ts") && !target.endsWith(".d.ts")) acc.push(target);
  }
  return acc;
}

/** 每个被盯的方法名 → 调用它的文件（相对 src）。 */
function callSites(): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  for (const file of sources(SRC)) {
    const rel = relative(SRC, file).replaceAll("\\", "/");
    if (EXEMPT.some((prefix) => rel.startsWith(prefix))) continue;
    const text = readFileSync(file, "utf8");
    if (![...WATCHED].some((name) => text.includes(name))) continue;
    const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    const visit = (node: import("typescript").Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        const name = ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : ts.isElementAccessExpression(callee) && ts.isStringLiteral(callee.argumentExpression)
            ? callee.argumentExpression.text
            : undefined;
        if (name !== undefined && WATCHED.has(name)) {
          if (!found.has(name)) found.set(name, new Set());
          found.get(name)?.add(rel);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

describe("副作用单链：谁可以调用 Host 上会改外界的方法", () => {
  const sites = callSites();

  it("每个调用点所在的文件都在表里——新增调用点要先说清它过哪道门", () => {
    const offenders: string[] = [];
    for (const gate of GATES) {
      for (const method of gate.methods) {
        for (const file of sites.get(method) ?? []) {
          if (!gate.files.includes(file)) offenders.push(`${file} 调用了 ${method}（${gate.why}）`);
        }
      }
    }
    expect(offenders, "Host 的副作用方法只能由表里的文件调用；要加就在 GATES 里加一行并写明过哪道门").toEqual([]);
  }, 30_000);

  it("表里的文件都还在调用它们——搬走了就把这一行删掉，别让例外只增不减", () => {
    const stale: string[] = [];
    for (const gate of GATES) {
      for (const file of gate.files) {
        if (!gate.methods.some((method) => sites.get(method)?.has(file))) stale.push(`${file}（${gate.methods.join(" / ")}）`);
      }
    }
    expect(stale).toEqual([]);
  }, 30_000);
});

/*
 * 窄口守卫（§3.6「跨模块只走 Port」）：这几处只拿自己那一段窄口，类型位置上不许出现整个
 * `PrologueHost`；出网与工作区读两段窄口里不许长出存储、凭据或写方法。
 */
describe("域模块只拿得到自己那一段窄口", () => {
  const parse = (rel: string) =>
    ts.createSourceFile(rel, readFileSync(join(SRC, rel), "utf8"), ts.ScriptTarget.Latest, true);

  it("Agent 循环、Run、工作区根不把值标成整个 PrologueHost", () => {
    const offenders: string[] = [];
    for (const rel of ["agent/core/loop-contract.ts", "agent/core/loop-model-call.ts", "session/core/run.ts", "workspace/core/root.ts"]) {
      const visit = (node: import("typescript").Node): void => {
        if (ts.isTypeReferenceNode(node) && node.typeName.getText() === "PrologueHost") offenders.push(rel);
        ts.forEachChild(node, visit);
      };
      visit(parse(rel));
    }
    expect(offenders, "只要那一段窄口，不拿整个 Host").toEqual([]);
  });

  it("ModelNetworkPort / WorkspaceReadPort 不含存储、凭据或写方法", () => {
    const members = new Map<string, string[]>();
    ts.forEachChild(parse("host/core/contract.ts"), (node) => {
      if (ts.isInterfaceDeclaration(node) && ["ModelNetworkPort", "WorkspaceReadPort"].includes(node.name.text)) {
        expect(node.heritageClauses, `${node.name.text} 不经 extends 继承别的口`).toBeUndefined();
        members.set(node.name.text, node.members.map((member) => member.name?.getText() ?? ""));
      }
    });
    expect([...members.keys()].sort()).toEqual(["ModelNetworkPort", "WorkspaceReadPort"]);
    const banned = /^(storage|write|delete|replace|apply|run|rewind|change|openDispatch)|credential/i;
    const offenders = [...members].flatMap(([port, names]) => names.filter((name) => banned.test(name)).map((name) => `${port}.${name}`));
    expect(offenders).toEqual([]);
  });
});
