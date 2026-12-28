/** How a stretch of an earlier conversation, and the page on where things stand, read to the model. The words around them are the SDK's. */

/** What stands for one stretch in every form: which rounds it was, and how to open them. */
export interface StretchLabel {
  /** The first and the last round, counted from one. */
  readonly rounds: readonly [number, number];
  readonly entry: string;
}
/** One stretch, by its title only. `of`: how many it stands for, when even the titles were too many. `title` goes once what it was made from does. */
export interface StretchTitle extends StretchLabel { readonly title?: string; readonly of?: number; readonly sources?: readonly string[] }

/** What a title was made from may no longer be used. Which rounds it was, and where they open, stays. */
export const withoutTitle = ({ title: _title, sources: _sources, ...line }: StretchTitle): StretchTitle => line;

const roundsOf = ([first, last]: StretchLabel["rounds"]): string => first === last ? `round ${String(first)}` : `rounds ${String(first)}-${String(last)}`;

export function wrapSegment(part: StretchLabel & { readonly title: string; readonly text: string }): string {
  return `[earlier in this conversation, ${roundsOf(part.rounds)}: what was so then. Its records open under entry ${JSON.stringify(part.entry)}.]\n${part.text.startsWith(part.title) ? "" : `${part.title}\n`}${part.text}`;
}

export function wrapTitles(titles: readonly StretchTitle[]): string {
  return ["[the beginning of this conversation, by title only: what was found there is not in view. Where a tool reads earlier records, open the entry with it before you answer anything about these rounds or say that you do not know.]", ...titles.map(one =>
    `${roundsOf(one.rounds)}: ${one.of !== undefined ? `${String(one.of)} parts` : one.title ?? "(the title was taken out with something it was made from)"} (entry ${JSON.stringify(one.entry)})`)].join("\n");
}

export function wrapPage(text: string): string {
  return `[where things stand. Where an earlier part says otherwise, this page holds; what the person has said since holds over both.]\n${text}`;
}
