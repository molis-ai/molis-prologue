import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NodeIntake, spliceAttachments } from "../src/host/plugin/node-intake.js";
import { NodeWorkspace } from "../src/host/plugin/node-workspace.js";
import { buildAnthropicCompatibleBody } from "../src/model/plugin/anthropic-compatible.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import { bindAttachments, createResourceStore } from "../src/resource/core/index.js";
import type { PrologueError } from "../src/index.js";

/**
 * 一次调用带很多张图：每个占位串在请求体里恰好出现一次。
 *
 * Host 替换前要求每个占位串**恰好一处**，多一处就整次拒发。序号不定宽又没有结尾时，
 * `…-1` 是 `…-10` 到 `…-19` 的开头——带第 11 张起，第 2 张的占位串就数出不止一处，
 * 一张都发不出去。这里用真的绑定、真的两种请求体和真的 Host 替换走一遍。
 * 两种请求体还要按绑定时的顺序排图：逐张插到正文最前面会把整组倒过来。
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** 每张图字节都不同、长度相同：一张的 base64 不会是另一张的一段。 */
const picture = (index: number) => Uint8Array.from([...SIGNATURE, index & 0xff, index >> 8, 7, 7]);
const COUNTS = [11, 21, 50] as const;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const occurrences = (text: string, needle: string) => text.split(needle).length - 1;

/** n 张图：Host 那边真的收下了字节，资源库里是一份份已发布的原件。 */
async function held(n: number) {
  const root = mkdtempSync(join(tmpdir(), "prologue-placeholders-"));
  roots.push(root);
  const intake = new NodeIntake(new NodeWorkspace(), root);
  let next = 0;
  const store = createResourceStore(() => `r${String(next++)}`);
  const bindings = [];
  for (let index = 0; index < n; index += 1) {
    const stageId = `stage-${String(index)}`;
    const bytes = picture(index);
    await intake.holdBytes({ stageId, bytes });
    const ref = store.adoptHostBytes(
      { stageId, byteLength: bytes.byteLength, digest: `d${String(index)}`, label: `${String(index)}.png`, mediaType: "image/png" },
      async () => ({ bytes: new Uint8Array(0), done: true }),
      async () => {},
    );
    store.publishHostBytes(ref);
    bindings.push({ ref, as: "original" as const });
  }
  const bound = bindAttachments({ store, bindings, nonce: "k3x9q", nowMs: 0 });
  return { intake, bound };
}

const BUILDERS = [
  ["openai-compatible", buildOpenAICompatibleBody],
  ["anthropic-compatible", buildAnthropicCompatibleBody],
] as const;

describe("一次调用带多张图，占位串互不为开头", () => {
  for (const n of COUNTS) {
    for (const [protocol, build] of BUILDERS) {
      it(`${String(n)} 张图走 ${protocol}：每个占位串恰好一处，Host 每张换一次，顺序不变`, async () => {
        const { intake, bound } = await held(n);
        expect(bound.wire).toHaveLength(n);
        expect(new Set(bound.wire.map((one) => one.placeholder)).size).toBe(n);
        for (const [i, one] of bound.wire.entries()) {
          for (const [j, other] of bound.wire.entries()) {
            if (i !== j) expect(other.placeholder.includes(one.placeholder)).toBe(false);
          }
        }

        const body = build({
          model: "m",
          messages: [{ role: "user", text: "what are these?" }],
          attachments: bound.wire,
        });
        const text = new TextDecoder().decode(body);
        for (const one of bound.wire) expect(occurrences(text, one.placeholder)).toBe(1);

        const spliced = new TextDecoder().decode(await spliceAttachments(body, bound.substitutions, intake));
        expect(spliced).not.toContain("PROLOGUE-ATTACHMENT-");
        for (let index = 0; index < n; index += 1) {
          expect(occurrences(spliced, Buffer.from(picture(index)).toString("base64"))).toBe(1);
        }
        // 顺序也不变：第 i 张排在第 i+1 张前面，模型看到的就是绑定时给的顺序。
        const positions = Array.from({ length: n }, (_, index) =>
          spliced.indexOf(Buffer.from(picture(index)).toString("base64")),
        );
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
        // 换完还是一份合法 JSON，正文还在。
        expect(JSON.stringify(JSON.parse(spliced))).toContain("what are these?");
      });
    }
  }
});

describe("占位串真的重复或缺了，照旧整次不发", () => {
  it("同一个占位串在体里出现两次：拒发，一张图都不换进去", async () => {
    const { intake, bound } = await held(11);
    const first = bound.wire[0]!;
    const body = buildOpenAICompatibleBody({
      model: "m",
      // 正文里抄了一遍第 1 张的占位串——不管从哪来的，都不能让 Host 挑一处换。
      messages: [{ role: "user", text: `look at ${first.placeholder}` }],
      attachments: bound.wire,
    });
    expect(occurrences(new TextDecoder().decode(body), first.placeholder)).toBe(2);
    const refused = await failure(() => spliceAttachments(body, bound.substitutions, intake));
    expect(refused.code).toBe("MODEL_NETWORK_FAILED");
    expect(refused.message).toMatch(/appeared more than once/);
  });

  it("体里少了一个占位串：拒发", async () => {
    const { intake, bound } = await held(11);
    const body = buildOpenAICompatibleBody({
      model: "m",
      messages: [{ role: "user", text: "what are these?" }],
      attachments: bound.wire.slice(1),
    });
    const refused = await failure(() => spliceAttachments(body, bound.substitutions, intake));
    expect(refused.code).toBe("MODEL_NETWORK_FAILED");
    expect(refused.message).toMatch(/was not found/);
  });
});
