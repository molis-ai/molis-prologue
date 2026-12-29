/** How a stretch of an earlier conversation, and the page on where things stand, read to the model. The words around them are the SDK's. */

/** What stands for one stretch in every form: which rounds it was, and where they are. */
export interface StretchLabel {
  /** The first and the last round, counted from one. */
  readonly rounds: readonly [number, number];
  /** Where it begins and ends in the ledger (`stretchName`). The model is shown the rounds to open instead (`roundEntry`). */
  readonly entry: string;
}
/**
 * One stretch, told short. `brief`: a few lines, as its writer put them in front of the rest. `point`: the first of them, once the others are gone.
 * `of`: how many it stands for, when even the titles were too many. What it says goes once what that was made from does.
 */
export interface StretchTitle extends StretchLabel { readonly title?: string; readonly brief?: string; readonly point?: string; readonly of?: number; readonly sources?: readonly string[] }

/** What a title was made from may no longer be used. Which rounds it was, and where they open, stays. */
export const withoutTitle = ({ title: _title, brief: _brief, point: _point, sources: _sources, ...line }: StretchTitle): StretchTitle => line;

/** What a round is opened with again (`readRecordedRound`), or the rest of it behind so many of its entries. One name for one round, with no second half to leave out. */
export const roundEntry = (round: number, behind = 0): string => `r${String(round)}${behind > 0 ? `.${String(behind)}` : ""}`;
export function entryOf(name: string): { readonly round: number; readonly behind: number } | undefined {
  const [, round, behind = "0"] = /^r(\d{1,9})(?:\.(\d{0,9}))?$/iu.exec(name.trim()) ?? [];
  // A full stop behind it is the sentence's.
  return Number(round) > 0 ? { round: Number(round), behind: Number(behind) } : undefined;
}
function opensUnder({ rounds: [first, last], entry }: StretchLabel): string {
  const from = roundEntry(first, Number(entry.split("..")[0]!.split(":").at(-1)));
  return first === last ? `entry ${from}` : `entries ${from} ${last - first > 1 ? "to" : "and"} ${roundEntry(last)}`;
}

const roundsOf = ([first, last]: StretchLabel["rounds"]): string => first === last ? `round ${String(first)}` : `rounds ${String(first)}-${String(last)}`;

export function wrapSegment(part: StretchLabel & { readonly title: string; readonly text: string }): string {
  return `[earlier in this conversation, ${roundsOf(part.rounds)}: what was so then. Its records open under ${opensUnder(part)}.]\n${part.text.split("\n", 1)[0]!.trim() === part.title ? "" : `${part.title}\n`}${part.text}`;
}

export function wrapTitles(titles: readonly StretchTitle[]): string {
  return ["[the beginning of this conversation, in short: what else was found there is not in view. Where something about these rounds matters and is not said here, look it up by its entry if a tool reads earlier records; do not go by these lines alone.]", ...titles.map(one =>
    `${roundsOf(one.rounds)}: ${one.of !== undefined ? `${String(one.of)} parts` : one.title ?? "(the title was taken out with something it was made from)"}${one.point ? ` — ${one.point}` : ""} (${opensUnder(one)})${one.brief ? `:\n  ${one.brief.replaceAll("\n", "\n  ")}` : ""}`)].join("\n");
}

export function wrapPage(text: string): string {
  return `[where things stand. Where an earlier part says otherwise, this page holds; what the person has said since holds over both.]\n${text}`;
}
