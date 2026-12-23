import { expect, it } from "vitest";
import type { DynamicTool } from "../src/index.js";
import { lab, type Step } from "./keep-going-lab.js";

/** 目标认的进展：同一件事跑出同样的结果不算；参数不同、结果里的数变了都算；只有用时不同不算。 */
async function checksUntilStalled(calls: readonly Step[], run: (args: Readonly<Record<string, unknown>>) => string): Promise<number> {
  let checks = 0;
  const tools: DynamicTool[] = [{ registration: { name: "remote-exec", description: "Run it there", effectKind: "exec", timeoutMs: 5_000,
    parameters: { type: "object", properties: { n: { type: "integer" } } } }, run: ({ args }) => Promise.resolve(run(args)) }];
  await lab(async ({ round, session }) => {
    await session().setObjective({ description: "Migrate every host", conditions: [{ kind: "checks-passed", executable: "never" }], maxStalledTurns: 1 });
    const seen = await round("one", "Migrate.", calls.flatMap((call): Step[] => [call, []]), { window: 1_000_000, above: 900_000, agent: { mode: "build" } });
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: { code: "SESSION_OBJECTIVE_STALLED" } });
    checks = seen.filter((event) => event.type === "objective-checked").length;
  }, { tools, toolNames: ["remote-exec"], runtime: { posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "allow", kinds: ["exec"] }] } });
  return checks;
}
const call = (args: object): Step => [{ name: "remote-exec", args }];

it.each([
  ["参数每次不同", [0, 1, 2].map((n) => call({ n })), () => () => "done", 4],
  ["参数一样，结果里的数在变", [call({}), call({}), call({})], () => { let left = 6; return () => `${String(left -= 1)} hosts left`; }, 4],
  ["结果一样", [call({}), call({}), call({})], () => () => "6 hosts left", 2],
  ["只有用时和时刻不同", [call({}), call({}), call({})], () => { let n = 0; return () => `6 hosts left at 2026-12-23T10:0${String(n += 1)}:00Z, took ${String(n * 13)} ms`; }, 2],
] as const)("%s", async (_what, calls, tool, checks) => {
  // A check that saw progress goes on. The first one that did not is the last.
  expect(await checksUntilStalled(calls, tool())).toBe(checks);
});
