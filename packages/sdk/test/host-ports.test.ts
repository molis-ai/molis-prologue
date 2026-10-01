import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CONTRACT = fileURLToPath(new URL("../src/host/core/contract.ts", import.meta.url));
const SRC = new URL("../src/", import.meta.url);

function methodsOf(name: string): readonly string[] {
  const text = readFileSync(CONTRACT, "utf8");
  const start = text.indexOf(`export interface ${name}`);
  let depth = 0;
  let end = start;
  for (let i = text.indexOf("{", start); i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  return [...text.slice(start, end).matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1] as string);
}

/**
 * **一个二十来个方法的 Host 不是 Port。**
 *
 * 域模块拿着整个 `PrologueHost`，就等于 Agent 循环手里摸得到
 * `writeCredential`、`applyPatch`、`runCommand`——它一个都不该碰。
 * §3.6 说跨模块只能加 Port，这几条断言就是那句话的落点。
 */
describe("域模块只拿得到自己那一段窄口", () => {
  const cases = [
    // Agent 循环：合同里声明 `host: ModelNetworkPort`，退避判断那一步也只收这一段。
    { file: "agent/core/loop-contract.ts", port: "ModelNetworkPort" },
    { file: "agent/core/loop-model-call.ts", port: "ModelNetworkPort" },
    { file: "session/core/run.ts", port: "ModelNetworkPort" },
    { file: "workspace/core/root.ts", port: "WorkspaceReadPort" },
  ] as const;

  it("这几处不许再出现整个 `PrologueHost`", () => {
    for (const { file } of cases) {
      const text = readFileSync(fileURLToPath(new URL(file, SRC)), "utf8");
      // 注释里提它可以（解释为什么不用），类型位置上不行。
      expect(
        /:\s*PrologueHost\b/.test(text),
        `${file} 又拿回了整个 PrologueHost；只要它那一段窄口`,
      ).toBe(false);
    }
  });

  it("窄口真的窄——每个都远小于整个 Host", () => {
    const whole = methodsOf("PrologueHost").length;
    expect(whole).toBeGreaterThan(20);
    for (const port of ["ModelNetworkPort", "WorkspaceReadPort", "ClockPort"]) {
      const size = methodsOf(port).length;
      expect(size).toBeGreaterThan(0);
      // 窄口一旦长到 Host 的一半，它就不再是窄口了。
      expect(size, `${port} 有 ${size} 个方法，太宽了`).toBeLessThan(whole / 2);
    }
  });

  it("窄口里的每个方法都真的在 Host 上——**不是另一套合同**", () => {
    const whole = new Set(methodsOf("PrologueHost"));
    for (const port of ["ModelNetworkPort", "WorkspaceReadPort", "ClockPort"]) {
      for (const method of methodsOf(port)) {
        expect(whole.has(method), `${port}.${method} 不在 PrologueHost 上`).toBe(true);
      }
    }
  });

  it("出网那一段不含任何改动或凭证方法", () => {
    const banned = [
      "writeCredential",
      "replaceCredential",
      "deleteCredential",
      "applyPatch",
      "runCommand",
      "rewindToCheckpoint",
      "openDispatch",
      "storage",
    ];
    const port = methodsOf("ModelNetworkPort");
    for (const one of banned) {
      expect(port, `出网窄口里出现了 ${one}`).not.toContain(one);
    }
  });

  it("工作区读那一段不含任何改动方法", () => {
    const port = methodsOf("WorkspaceReadPort");
    for (const one of ["applyPatch", "runCommand", "rewindToCheckpoint"]) {
      expect(port, `只读窄口里出现了 ${one}`).not.toContain(one);
    }
  });
});
