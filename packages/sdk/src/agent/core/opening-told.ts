/**
 * **开场时说过、留在会话里的。** App 点了名的资料（`mount.textResources[].stays`）、说要留的记忆（`memory.stays`），和 SDK 自己说的
 * 「这一跑在哪块板上、拿着哪一步」。它们排在任务之后、第一步之前；以前每一跑都换一份、下一跑又拿掉，后面的步骤因此全读不到缓存。
 *
 * 事件账只记是哪一份（`opening-told`），这里按引用重读：资料撤了、记忆删了改了，那一行就没有了，账、导出和审计里也没有它的正文可撤。
 * 这一跑挂着的（前几跑说过、这一跑又挂的也算），到这一跑结束压缩都拿不走，和没起名字的固定资料一样；前几跑说过、这一跑没挂的，压缩可以
 * 写进摘要。拿走了、或者内容变了，才再说一次。压过之后还在的，检查点记着名字，下一跑照样在原处。
 */
import { contextItem, contextItemMessageText, toldAgain, toldName, toldNameOf as nameOf, type ToldRow, type TrackedHistoryMessage } from "../../context/core/index.js";
import type { OpeningTold, ResourceBinding } from "../../model/core/index.js";
import type { ResourceStore } from "../../resource/core/index.js";
import { readFrozenTextMaterials, revalidateTextResourceBindings, type FrozenTextMaterial } from "./agent-materials.js";
import type { AgentOpeningMessage } from "./compaction-history.js";
import type { MountedText } from "./start-input.js";
import type { StandingMemory } from "./agent-memory-context.js";

type Entry = { readonly kind: string; readonly items?: readonly OpeningTold[]; readonly name?: string; readonly input?: Readonly<Record<string, unknown>>;
  readonly resourceRef?: { readonly id: string }; readonly skillBound?: true };
type Turns = readonly { readonly runRef: { readonly id: string }; readonly entries: readonly Entry[] }[];
type ToldText = Extract<OpeningTold, { kind: "text" }>;
const BOARD = toldName.board;
/** 这一次调用里可能换过手上的步骤：直接调的，写在脚本里的；配方里有哪几步这里看不见，也算。多说一次不会错，少说一次会。 */
const mayTakeUpStep = (one: { readonly name?: unknown; readonly input?: Entry["input"] }): boolean => one.name === "board-open" || one.name === "invoke-skill" ||
  (one.name === "run-script" && Array.isArray(one.input?.steps) && one.input.steps.some((step: { readonly call?: unknown } | null) => mayTakeUpStep({ name: step?.call })));
const bindingOf = (one: ToldText): ResourceBinding => ({ ref: { kind: "resource", id: one.resource, revision: one.revision }, as: one.as });

/** 送出去的就是这几个字：打包那一侧写出来的也是它。 */
const toldText = ({ text, origin, stays }: FrozenTextMaterial, maxChars: number | undefined): string =>
  contextItemMessageText(contextItem({ source: "source-hit", text, origin, ...(stays && { stays }), ...(maxChars !== undefined && { maxChars }) }));

export type OpeningsTold = ReturnType<typeof openingsTold>;

/**
 * Attached by composition to `canUseObservation`: whether an id is a text the App gave the conversation by name, or a resource its own
 * tool read from. Taken back as a request is about to go out, such a text costs that request only: it is written again without it.
 */
export const isToldText = Symbol("isToldText");

/** 前几跑的开场说过、现在还能看的。 */
export function openingsTold(turns: Turns, store: ResourceStore) {
  const itemsOf = (turn: Turns[number]): readonly OpeningTold[] => turn.entries.flatMap(entry => entry.kind === "told" ? entry.items ?? [] : []);
  /** 哪几份资料替这一行说话。同一段字换了一份资料再给，两份有一份在就还在。 */
  const behind = new Map<string, ResourceBinding[]>();
  const stand = (id: string, binding: ResourceBinding): void => { behind.set(id, [...behind.get(id) ?? [], binding]); };
  for (const one of turns.flatMap(itemsOf)) if (one.kind === "text" && !behind.has(one.resource)) stand(one.resource, bindingOf(one));
  /** 存下的长结果，各是哪个工具给的。借着方法读到的不算：账上没写是哪个方法。 */
  const outputs = new Map(turns.flatMap(turn => turn.entries.flatMap(one =>
    one.kind === "tool-result" && one.resourceRef && one.name !== undefined && !one.skillBound ? [[one.resourceRef.id, one.name] as const] : [])));
  const texts = new Map<OpeningTold, readonly FrozenTextMaterial[]>();
  /** 摘要盖过的那几跑，只读压缩留下的、和重新放开的那几样（`toldAgain`）：别的已经在摘要里了。排回去的正好是这几样。 */
  const uncovered = (covered: Parameters<typeof toldAgain>[1]): readonly OpeningTold[] => {
    const left = new Map(covered?.map(one => [one.runId, one.told])), again = toldAgain(turns, covered);
    return turns.flatMap(turn => itemsOf(turn).filter(item => again.has(item) || left.get(turn.runRef.id)?.some(name => name === nameOf(item) || name.startsWith(`${nameOf(item)}/`))));
  };
  const said = turns.flatMap(turn => turn.entries);
  return {
    stand,
    /** 任务板那一行说过之后，手上的步骤有没有可能又换过：换过，那一行就不再作数，字一样也要重说。 */
    boardMoved: said.slice(said.findLastIndex(entry => entry.kind === "told" && entry.items?.some(item => item.kind === "runtime")) + 1)
      .some(entry => entry.kind === "tool-call" && mayTakeUpStep(entry)),
    /** 说过的资料现在还在不在；不是说过的资料就不归这里答。 */
    usable(id: string, nowMs: number): boolean | undefined {
      return behind.get(id)?.some(binding => {
        try { revalidateTextResourceBindings(store, [binding], nowMs); return true; } catch { return false; }
      });
    },
    /** 重启之后只有账上还说得出一份长结果是哪个工具给的。 */
    toolOf: (id: string): string | undefined => outputs.get(id),
    async read(covered: Parameters<typeof uncovered>[0], limits: Omit<Parameters<typeof readFrozenTextMaterials>[0], "store" | "bindings" | "maxItems">): Promise<void> {
      for (const one of uncovered(covered)) {
        if (one.kind !== "text" || texts.has(one)) continue;
        texts.set(one, await readFrozenTextMaterials({ ...limits, store, maxItems: 1, bindings: [{ ...bindingOf(one), stays: one.name }] }).catch(() => []));
      }
    },
    /** 同一条记忆只算一次，后说的那一版算数。 */
    memories(covered: Parameters<typeof uncovered>[0]) {
      return [...new Map(uncovered(covered).flatMap(one => one.kind === "memory" ? [[one.memory, one] as const] : [])).values()];
    },
    rows(memories: readonly StandingMemory["item"][], maxChars: number | undefined): (item: OpeningTold) => readonly ToldRow[] {
      return item => {
        const told = { name: nameOf(item), telling: item };
        if (item.kind === "runtime") return [{ text: item.text, origin: BOARD, source: "runtime", told }];
        if (item.kind === "memory") {
          return memories.filter(({ memory }) => memory!.ref.id === item.memory && memory!.version === item.version && memory!.receiptId === item.receiptId)
            .map(one => ({ text: contextItemMessageText(one), origin: one.origin, source: "context-data", told, memory: { form: "entry", sources: [one.memory!] } }));
        }
        // Not read, because a compaction took it: an empty row says where it stood, and is taken out again there.
        if (!texts.has(item)) return [{ text: "", origin: BOARD, source: "context-data", told }];
        return texts.get(item)!.map((one, part) => ({ text: toldText(one, maxChars), origin: one.origin, source: "context-data", told: { ...told, part }, observationIds: [item.resource] }));
      };
    },
  };
}

/** 写一段摘要时，那一段里 App 起了名字给的资料当时写着什么。撤了的没有。 */
export async function textsTold(turns: Turns, store: ResourceStore, limits: Parameters<OpeningsTold["read"]>[1]): Promise<(item: OpeningTold) => string | undefined> {
  const told = openingsTold(turns, store), rows = told.rows([], limits.maxUntrustedChars);
  await told.read(undefined, limits);
  return item => item.kind === "text" ? rows(item).map(one => one.text).join("\n") || undefined : undefined;
}

/** 每个名字下面，会话里最后说的那一份：一份资料切成几段就是几行。 */
function newestTold(history: readonly TrackedHistoryMessage[]): ReadonlyMap<string, readonly TrackedHistoryMessage[]> {
  const newest = new Map<string, TrackedHistoryMessage[]>();
  for (const row of history) {
    if (row.told === undefined) continue;
    const held = newest.get(row.told.name);
    if (held?.[0]!.told!.telling === row.told.telling) held.push(row);
    else newest.set(row.told.name, [row]);
  }
  return newest;
}

/** 挂上的这几份里，会话里最后说的已经就是这几个字的。整个这一跑它们都要在，所以标成压缩拿不走。 */
export function heldByMounts(input: Pick<Parameters<typeof tellOpening>[0], "texts" | "bindings" | "maxChars"> & { readonly history: readonly TrackedHistoryMessage[] }) {
  const newest = newestTold(input.history), held = new Map<string, readonly TrackedHistoryMessage[]>();
  for (const { stays: name } of input.bindings) {
    if (name === undefined) continue;
    const rows = newest.get(toldName.text(name)), own = input.texts.filter(one => one.stays?.name === name);
    if (rows?.length === own.length && own.every((one, at) => rows[at]!.text === toldText(one, input.maxChars))) held.set(name, rows);
  }
  const pinned = new Set([...held.values()].flat());
  return { held, history: pinned.size < 1 ? input.history : input.history.map(row => pinned.has(row) ? { ...row, preserve: true as const } : row) };
}

/**
 * 这一跑开场时要说什么：会话里最后说的就是这几个字的，不再说一次。
 *
 * 任务板那一行（在哪块板上、拿着哪一步）是 SDK 自己说的。以前在系统提示里，换一步就把整段对话前面的字换掉了；现在说在开场，
 * 没变就不再说。写明是运行时说的、不是人写的，也不套外来资料那层包装。只有编号，怎么用是 App 的提示词的事；跑中再变，
 * `board-open` 的结果会说，下一跑开场照当时的再说一次。最后说的那一行压缩拿不走。
 *
 * **说过的撤不回来，不作数了就在后面补一行。** 前面一个字不动，想过的也就还能带。App 自己起名字的资料不归这里管：同名的最后一份算数，
 * 哪一跑没给就什么也不说。
 */
export function tellOpening(input: {
  readonly told: OpeningsTold;
  readonly history: readonly TrackedHistoryMessage[] | undefined;
  readonly board: { readonly board: string; readonly node?: string } | undefined;
  readonly texts: readonly FrozenTextMaterial[];
  readonly bindings: readonly MountedText[];
  readonly maxChars: number | undefined;
}) {
  const { told, history, board, bindings, maxChars } = input;
  const newest = newestTold(history ?? []);
  const items: OpeningTold[] = [];
  const notice: AgentOpeningMessage[] = [];
  const said = newest.get(BOARD)?.[0]?.text;
  const line = `[Runtime notice, not written by the person. It holds until the next notice like it.]\n${board === undefined ? "No task board; you hold no step."
    : `Task board ${JSON.stringify(board.board)}; ${board.node === undefined ? "you hold no step" : `you hold step ${JSON.stringify(board.node)}`}.`}`;
  // Without a board there is only something to say when an earlier line would still be read as true.
  if (board === undefined ? said !== undefined && said !== line : said !== line || told.boardMoved) {
    notice.push({ role: "user", source: "runtime", origin: BOARD, preserve: true, told: { name: BOARD }, text: line });
    items.push({ kind: "runtime", text: line });
  }
  const { held, history: opened } = heldByMounts({ texts: input.texts, bindings, maxChars, history: history ?? [] });
  for (const { ref, as, stays: name } of bindings) {
    if (name === undefined) continue;
    const rows = held.get(name);
    if (rows !== undefined) told.stand(rows[0]!.observationIds![0]!, { ref, as });
    else {
      told.stand(ref.id, { ref, as });
      items.push({ kind: "text", name, resource: ref.id, revision: ref.revision, as });
    }
  }
  return { notice, items, history: history && opened, texts: input.texts.filter(one => one.stays === undefined || !held.has(one.stays.name)) };
}
