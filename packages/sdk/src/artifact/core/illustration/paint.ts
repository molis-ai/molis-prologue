import { round, scan, type Point } from "./geometry.js";
import type { Mark, Medium } from "./drawing.js";

// The author supplies the silhouette. A finish changes its edge, not its geometry.
function layer(brush: "ink" | "paper", fill: string, d: string) {
  const path = (extra: string) => `<path d="${d}" ${extra}/>`;
  if (brush === "ink")
    return (
      path(
        `fill="${fill}" fill-opacity=".75" stroke="${fill}" stroke-width="5" stroke-opacity=".18" stroke-linejoin="round"`,
      ) +
      path(
        `fill="none" stroke="${fill}" stroke-width="8" stroke-opacity=".21" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="22 2 1 3 10 3 33 1"`,
      ) +
      path(
        'fill="none" stroke="#392b1c" stroke-width="1.4" stroke-opacity=".75" stroke-linejoin="round" stroke-dasharray="15 1 4 1 1 2 25 3"',
      ) +
      path(
        'fill="none" stroke="#412c21" stroke-width=".75" stroke-opacity=".42" stroke-dasharray="34 8 7 12" transform="translate(-1 1.7)"',
      ) +
      path(
        'fill="none" stroke="#fff4cc" stroke-width="1" stroke-opacity=".68" stroke-dasharray="6 6 1 3 21 7" transform="translate(1 -1)"',
      )
    );
  return (
    path('fill="#37271e" opacity=".12" transform="translate(4 8)"') +
    path('fill="#37271e" opacity=".18" transform="translate(3 6)"') +
    path(`fill="${fill}" transform="translate(1 4)"`) +
    path('fill="#34211c" opacity=".46" transform="translate(1 4)"') +
    path(`fill="${fill}" stroke="#fff8df" stroke-width="1.4" stroke-opacity=".88" stroke-linejoin="round"`)
  );
}

// Only unadorned solid silhouettes opt into a finish. Labels, lines and
// shapes with their own strokes or other attributes retain their exact form.
export function paint(source: string, brush: "ink" | "paper") {
  return source.replace(/<path(\s[^<>]{1,760})\/>/g, (tag, attrs: string) => {
    const fields = [...attrs.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gs)];
    if (fields.length !== 2) return tag;
    const fill = fields.find((m) => m[1] === "fill")?.[3];
    const d = fields.find((m) => m[1] === "d")?.[3];
    if (!fill || !/^#[0-9a-f]{6}$/i.test(fill) || !d || !/^[Mm].{2,600}[Zz]$/s.test(d)) return tag;
    return layer(brush, fill, d);
  });
}

function shade(paths: Point[][], stroke: string, opacity: number) {
  const ts = paths.flat().map((p) => p.x + p.y);
  const start = Math.min(...ts),
    end = Math.max(...ts);
  const step = Math.max(5, (end - start) / 52);
  let d = "";
  scan(paths, 1, start + step / 2, end, step, (t, x, y) => {
    if (y - x < 0.4 || d.length > 2200) return;
    d += "M" + round(x) + " " + round(t - x) + "L" + round(y) + " " + round(t - y);
  });
  return d
    ? '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width=".85" opacity="' + opacity + '"/>'
    : "";
}

export function hatch(points: string, stroke: string) {
  if (!/^#[0-9a-f]{6}$/i.test(stroke)) return;
  const tokens = points.trim().split(/\s*,\s*|\s+/);
  if (tokens.some((n) => !/^-?\d+(?:\.\d+)?$/.test(n))) return;
  const coords = tokens.map(Number);
  if (
    coords.length < 6 ||
    coords.length > 40 ||
    coords.length % 2 ||
    !coords.every((n) => Number.isFinite(n) && Math.abs(n) <= 4096)
  )
    return;

  const vertices = [];
  for (let i = 0; i < coords.length; i += 2) vertices.push({ x: coords[i]!, y: coords[i + 1]! });
  return shade([vertices], stroke, 0.48);
}

export function finish(mark: Mark, medium: Medium) {
  const { d, color, paths } = mark;
  if (medium === "ink" || medium === "paper") return layer(medium, color, d);
  if (medium === "etch") {
    const dark = [1, 3, 5].reduce((n, i) => n + parseInt(color.slice(i, i + 2), 16), 0) < 330;
    return (
      '<path d="' +
      d +
      '" fill="' +
      color +
      '" fill-opacity=".88" stroke="#38332b" stroke-width="1.25"/>' +
      shade(paths, dark ? "#fff0be" : "#382d24", 0.48)
    );
  }
  // Hard light from above left. Keep technical drawings crisp at small sizes.
  return (
    '<path d="' +
    d +
    '" fill="#0c1624" opacity=".42" transform="translate(2 3)"/>' +
    '<path d="' +
    d +
    '" fill="' +
    color +
    '" stroke="#0c1624" stroke-width="1.6"/>' +
    '<path d="' +
    d +
    '" fill="none" stroke="#effbff" stroke-width="1.1" opacity=".78" transform="translate(-.4 -.8)"/>'
  );
}
