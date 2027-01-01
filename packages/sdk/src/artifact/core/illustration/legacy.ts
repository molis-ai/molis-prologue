import { readVisual } from "./visual.js";
import { motifs } from "./motifs.js";
import { hatch, paint } from "./paint.js";

function expand(kind: string, raw: string) {
  const args = new Map<string, string>();
  const fields = /\s+([a-z]+)\s*=\s*(["'])([^"'<>&]*)\2/y;
  raw = raw.trimEnd();
  let i = 0;
  while (i < raw.length) {
    fields.lastIndex = i;
    const m = fields.exec(raw);
    if (!m?.[1] || !m[3] || args.has(m[1])) return;
    args.set(m[1], m[3]);
    i = fields.lastIndex;
  }
  const get = (key: string) => args.get(key) ?? "";
  if (kind === "hatch" && args.size === 2) return hatch(get("points"), get("stroke"));
  if (kind !== "stamp" || args.size !== 4) return;
  const motif = motifs.get(get("name"));
  const coord = (key: string) => (/^-?\d{1,4}(?:\.\d{1,3})?$/.test(get(key)) ? Number(get(key)) : NaN);
  const x = coord("x"),
    y = coord("y"),
    width = coord("width");
  if (!motif || ![x, y, width].every((n) => Math.abs(n) <= 4096) || width <= 0) return;
  return `<g transform="translate(${x} ${y}) scale(${width / 120})">${motif.svg}</g>`;
}

// These are authoring shortcuts, not additional SVG elements. Expand before
// readVisual validates the whole drawing. Stored images never depend on the kit.
function expandIllustration(source: string) {
  const tags = /<(stamp|hatch)\b([^<>]{0,760})\/>/g;
  let count = 0,
    end = 0,
    svg = "";
  for (const match of source.matchAll(tags)) {
    if (++count > 24) return "";
    const drawing = expand(match[1]!, match[2]!);
    if (!drawing) return "";
    svg += source.slice(end, match.index) + drawing;
    if (svg.length > 32768) return "";
    end = match.index + match[0].length;
  }
  return svg + source.slice(end);
}

// Validate the plain drawing first. A finish is optional and must not turn a
// broken drawing into a valid one or cost the reader a valid but large one.
export function readIllustration({ brush, ...meta }: { kind: unknown; brush?: unknown }, source: string) {
  if (brush !== undefined && brush !== "ink" && brush !== "paper") return;
  const original = readVisual(meta, expandIllustration(source), "svg");
  if (!original || !brush) return original;
  const painted = paint(source, brush);
  if (painted === source) return original;
  // Apply the finish before placing detailed motifs, so their existing ink is left alone.
  return readVisual(meta, expandIllustration(painted), "svg") ?? original;
}
