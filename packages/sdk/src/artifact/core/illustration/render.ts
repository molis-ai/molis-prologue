import { readVisual } from "./visual.js";
import { drawing, type Mark } from "./drawing.js";
import { width } from "./geometry.js";
import { review } from "./layout.js";
import { finish } from "./paint.js";

function place(mark: Mark, body: string) {
  if (!mark.x && !mark.y) return body;
  return `<g transform="translate(${mark.x} ${mark.y})">${body}</g>`;
}
function base(mark: Mark) {
  const { d, stroke, color } = mark;
  return place(
    mark,
    stroke
      ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke}"/>`
      : `<path d="${d}" fill="${color}"/>`,
  );
}

type Header = { kind: unknown; height?: unknown; paper?: unknown; medium?: unknown };
export function renderDrawing({ height, paper, medium, ...rest }: Header, source: string) {
  const art = drawing(source, height, paper, medium);
  const meta = { parameters: [], refs: [], ...rest, kind: "svg" };
  const start = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${art.height}" stroke-linejoin="round" stroke-linecap="round"><rect width="${width}" height="${art.height}" fill="${art.paper}"/>`;
  const { marks, labelsSvg } = review(art);
  const end = labelsSvg + "</svg>";
  const parts = marks.map(base);
  const plain = readVisual(meta, start + parts.join("") + end, "svg");
  if (!plain) return;
  // Reserve the whole composition and its labels first. Decoration spends only
  // remaining room and cannot crowd out a later mark or strand a partial layer.
  let room = 32768 - new TextEncoder().encode(plain.source).length;
  for (const [i, mark] of marks.entries()) {
    if (!mark.finish || room < 100) continue;
    const styled = place(mark, finish(mark, art.medium));
    const extra = styled.length - parts[i]!.length;
    if (extra > room) continue;
    room -= extra;
    parts[i] = styled;
  }
  return readVisual(meta, start + parts.join("") + end, "svg") ?? plain;
}
