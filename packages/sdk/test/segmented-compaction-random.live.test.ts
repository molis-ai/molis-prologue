import { expect, it, vi } from "vitest";
import { createSameModelCompactor, type ExactRef } from "../src/index.js";
import { projectEntries } from "../src/session/core/index.js";
import { pendingTools } from "./support/history-rows.js";
import { bench, PROTOCOLS, type Reply } from "./support/scripted-provider.js";
import { segmentWriter } from "./support/segment-writer.js";
vi.setConfig({ testTimeout: 120_000 });

const rng = (seed: number) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
/** More of them: `SEEDS=200 FROM=1`. */
const SEEDS = Number(process.env.SEEDS ?? 12), FROM = Number(process.env.FROM ?? 1), WIDE = 1_000_000;

/**
 * Rounds of reads and writes with compactions, withdrawals, restarts and summaries that fail, in any order. Whatever happened, every
 * later request is one a provider takes, says each thing the person said and each write that was made, and every step is told of:
 * itself, in the one part whose stretch it is in, or by the note that content was let go.
 */
it.each(PROTOCOLS)("随机的几轮（%s）：每一步都有人提，请求都合规", async (protocol) => {
  let behind = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed += 1) {
    const rand = rng(seed), pick = (n: number) => Math.floor(rand() * n), chance = (p: number) => rand() < p, thinks = chance(0.7), tight = chance(0.4), asked = chance(0.5);
    await bench(protocol, async (one) => {
      const refs = new Map<string, ExactRef<"resource">>(), writes: string[] = [], said: string[] = [];
      const writer = segmentWriter({ limits: tight ? { shortest: 0.03, longest: 0.3, total: 0.05 + rand() * 0.1 }
        : { shortest: chance(0.5) ? 0.0001 : 0.002, longest: chance(0.5) ? 0.003 : 0.2, total: chance(0.6) ? 0.0002 + rand() * 0.0004 : 0.1 },
        stretch: () => { if (chance(tight ? 0.3 : 0.12)) throw new Error("no answer"); return chance(0.02) ? " " : undefined; }, page: () => { if (chance(tight ? 0.4 : 0.05)) throw new Error("no answer"); return undefined; } });
      const isSummary = (text: string) => /<(?:snapshot-task|records|said-before|already-kept)-[0-9a-f]/u.test(text) && text.includes("Return plain text only");
      // Half of them by a model that is asked, behind the last request where that still holds the stretch.
      const compactor = asked ? createSameModelCompactor({ sessions: () => one.runtime.sessions, target: () => ({ protocol, model: "m", ...one.at }), segments: { limits: writer.compactor.segments!.limits } }) : writer.compactor;
      const window = tight ? 14_000 + pick(6_000) : WIDE, context = { windowTokens: window, compactAboveTokens: Math.floor(window * 0.8), ...(!tight && { keepTailRatio: 0.001 }) }, toolNames = ["read", "write", "read-resource"];
      const revoke = async () => { const [id, ref] = [...refs][pick(refs.size)] ?? []; if (!ref) return; refs.delete(id!); await one.runtime.resources.revoke(ref); };
      let saved = false;
      for (let round = 0, rounds = 3 + pick(6); round < rounds; round += 1) {
        const steps: Reply[] = Array.from({ length: 1 + pick(3) }, (_, at) => ({ ...(thinks && { thinking: `THOUGHT ${round}.${at}` }), ...(chance(0.5) && { text: `Doing ${round}.${at}.` }),
          calls: Array.from({ length: 1 + pick(3) }, () => { if (!chance(0.3)) return ["read", { path: `${"abcd"[pick(4)]!}.txt` }] as const; writes.push(`w${seed}x${writes.length}.txt`); return ["write", { path: writes.at(-1)!, text: "hello" }] as const; }) }));
        const total = steps.reduce((sum, step) => sum + step.calls!.length, 0), compactAt = chance(0.6) ? 1 + pick(total) : 0, revokeAt = chance(0.35) ? 1 + pick(total) : 0, from = one.bodies.length;
        said.push(`TASK-${seed}-${round}`);
        let results = 0;
        await one.run(said.at(-1)!, steps, { params: !thinks ? {} : protocol === "openai-compatible" ? { reasoningReplay: true } : { thinking: "adaptive" }, compactor, context, agent: { toolNames } }, (event, control) => {
          if (event.type !== "tool-result") return;
          if (event.resourceRef) refs.set(event.resourceRef.id, event.resourceRef);
          if (++results === revokeAt) { control.pause(); void revoke().then(() => { control.resume(); }); }
          if (results === compactAt) control.compact();
        });
        const where = `seed ${seed}, round ${round}`;
        for (const body of one.bodies.slice(from)) {
          const text = JSON.stringify(body);
          expect(pendingTools(text), where).toBe(false);
          if (isSummary(text)) { if (text.includes("snapshot-task-")) behind += text.includes("Write of one stretch only") ? 1 : 0; continue; }
          for (const words of said) expect(text.includes(words), `${where}: ${words}`).toBe(true);
        }
        const texts = one.bodies.at(-1)!.messages.map(({ content }) => typeof content === "string" ? content : JSON.stringify(content)), last = JSON.stringify(one.bodies.at(-1)!.messages);
        for (const path of writes) expect(last.includes(path), `${where}: ${path} was written`).toBe(true);
        const pages = texts.flatMap((text, at) => text.includes("[where things stand.") ? [at] : []), part = texts.findLastIndex((text) => text.includes("open under entry") || text.includes("by title only"));
        expect(pages.length, where).toBeLessThan(2);
        if (pages.length > 0) expect(pages[0]!, where).toBeGreaterThan(part);
        const runs = (await one.session.terminalRuns()).map((run) => run.id);
        const spot = (name: string) => { const at = name.lastIndexOf(":"), end = name.slice(at + 1); return runs.indexOf(name.slice(0, at)) * 1e6 + (end === "end" ? 1e6 - 1 : Number(end)); };
        const stretches = [...last.matchAll(/entry \\+"([^"\\]+)/gu)].map((match) => match[1]!.split("..").map(spot) as [number, number]);
        for (const [at, stretch] of stretches.entries()) if (at > 0) expect(stretch[0], `${where}: two parts tell of the same rows`).toBeGreaterThanOrEqual(stretches[at - 1]![1]);
        for (const [run, id] of runs.entries()) {
          const ref = { kind: "run", id, revision: 1 } as ExactRef<"run">;
          for (const [at, entry] of projectEntries(ref, await one.session.replay(ref)).entries.entries()) {
            if (entry.kind !== "tool-result" || new RegExp(`\\b${entry.callId}\\b`, "u").test(last) || last.includes("earlier-content-released")) continue;
            expect(stretches.some(([after, through]) => run * 1e6 + at + 1 > after && run * 1e6 + at + 1 <= through), `${where}: nothing tells of ${entry.callId}, round ${run + 1}`).toBe(true);
          }
        }
        // What was saved is what the next round opened from.
        if (saved) expect(one.bodies.slice(from).map((body) => JSON.stringify(body)).find((text) => !isSummary(text)), where).toContain("[where things stand.");
        saved = chance(0.25) && await one.runtime.compactSession({ session: one.session, rootRef: (await one.runtime.workspace.authorize({ path: `${one.dir}/project` })).ref, compactor, context, agent: { toolNames, idempotencyKey: `idle-${round}` }, start: { protocol, model: "m", ...one.at } } as Parameters<typeof one.runtime.compactSession>[0]).then(({ status }) => status === "compacted", () => false);
        if (chance(0.3)) { saved = false; await revoke(); }
        if (chance(0.2)) { refs.clear(); await one.restart(); }
      }
      expect(one.refused).toEqual([]);
    }, { lines: 9_000, binds: protocol === "anthropic-compatible" && thinks, replays: protocol === "openai-compatible" && thinks,
      answers: (body) => !body.includes("Return plain text only") ? undefined : chance(tight ? 0.2 : 0.08) ? { status: 400 } : { text: body.includes("The first line is a title") ? "Title\nWhat it held." : "PAGE" } });
  }
  expect(behind).toBeGreaterThan(0);
});
