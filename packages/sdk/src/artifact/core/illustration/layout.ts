import { DrawingError } from "./error.js";
import { round, scan, width, xy, type Point } from "./geometry.js";
import { route, type Drawing, type Label, type Part } from "./drawing.js";

// Four drawing units per pixel. Area fills cover earlier marks. Edges and thin
// lines cost more than uniform areas when finding quiet space for annotations.
const unit = 4,
  cols = width / unit;
type Scene = Pick<Drawing, "height" | "paper" | "marks">;
function proof({ height, marks, paper }: Scene) {
  const rows = Math.ceil(height / unit),
    pixels = new Uint8Array(cols * rows);
  const owners = new Uint8Array(cols * rows);
  for (const [index, mark] of marks.entries()) {
    const { paths, x, y, stroke } = mark;
    const tone = mark.color === paper ? 0 : contrast(mark.color) === contrast(paper) ? 1 : 2;
    if (!stroke)
      scan(paths, 0, unit / 2 - y, height - y, unit, (t, a, b) => {
        const left = Math.max(0, Math.round((a + x) / unit));
        const right = Math.min(cols, Math.round((b + x) / unit));
        const offset = Math.floor((t + y) / unit) * cols;
        if (left < right) {
          pixels.fill(tone, offset + left, offset + right);
          owners.fill(tone === 0 ? 0 : index + 1, offset + left, offset + right);
        }
      });
    if (mark.color === paper) continue;
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / unit);
        for (let k = 0; k < steps; k++) {
          const u = Math.floor((x + a.x + (dx * k) / steps) / unit),
            v = Math.floor((y + a.y + (dy * k) / steps) / unit);
          if (u >= 0 && u < cols && v >= 0 && v < rows) {
            const cell = v * cols + u;
            pixels[cell] = 8;
            owners[cell] = index + 1;
          }
        }
      }
    }
  }
  if (!pixels.some(Boolean)) throw new DrawingError("Nothing on the page");
  return { pixels, owners };
}

// Project the center of mass onto a painted pixel. A ring's center or
// a crescent's bounding-box center can land entirely outside the object.
function partAnchor(owners: Uint8Array, pixels: Uint8Array, part: Part, height: number) {
  // The last writer owns a cell. A foreground object may hide an earlier part.
  const mask = owners.map((id, i) => (part.start < id && id <= part.stop ? pixels[i]! : 0));
  let sx = 0,
    sy = 0,
    n = 0;
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      n++;
      sx += i % cols;
      sy += Math.floor(i / cols);
    }
  if (!n) throw new DrawingError("Invisible part");
  let best = Infinity,
    at = 0;
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      // Prefer interior cells over a boundary sample that may straddle a cutout.
      let cost = ((i % cols) - sx / n) ** 2 + (Math.floor(i / cols) - sy / n) ** 2 + (mask[i] === 8 ? 9 : 0);
      for (let r = 1; r <= 2; r++)
        if (
          i % cols < r ||
          i % cols >= cols - r ||
          !mask[i - r] ||
          !mask[i + r] ||
          !mask[i - r * cols] ||
          !mask[i + r * cols]
        )
          cost += cols;
      if (cost < best) {
        best = cost;
        at = i;
      }
    }
  return {
    text: part.text,
    x: ((at % cols) + 0.5) * unit,
    y: Math.min(height, (Math.floor(at / cols) + 0.5) * unit),
  };
}

type Box = Point & { w: number; halo: boolean; anchor: Point };

// A leader goes from its anchor toward the center of its label. Test the two
// box axes and the normal of that segment for separation, with room for ink.
function crosses(a: Box, b: Box) {
  const p = a.anchor;
  const left = Math.min(a.x, p.x),
    right = Math.max(a.x, p.x);
  const top = Math.min(a.y, p.y),
    bottom = Math.max(a.y, p.y);
  if (right < b.x - b.w || left > b.x + b.w || bottom < b.y - 14 || top > b.y + 14) return false;
  const dx = a.x - p.x,
    dy = a.y - p.y;
  return Math.abs(dx * (b.y - p.y) - dy * (b.x - p.x)) < Math.abs(dx) * 14 + Math.abs(dy) * b.w;
}
const within = (p: Point, box: Box, gap = 0) =>
  Math.abs(box.x - p.x) < box.w + gap && Math.abs(box.y - p.y) < 14 + gap;

function position(label: Label, { height, labels }: Drawing, pixels: Uint8Array, placed: Box[]) {
  const w = Array.from(label.text).reduce((sum, c) => sum + (c.charCodeAt(0) < 128 ? 6 : 9), 6);
  let best: Box | undefined,
    cost = Infinity;
  const consider = (x: number, y: number) => {
    const box = { x, y, w, halo: false, anchor: label };
    if (x - w < 5 || x + w > width - 5 || y < 18 || y > height - 18) return;
    if (
      labels.some((p) => within(p, box, 3)) ||
      placed.some((p) => Math.abs(x - p.x) < p.w + w + 3 && Math.abs(y - p.y) < 30)
    )
      return;
    const dx = Math.abs(label.x - x),
      dy = Math.abs(label.y - y);
    let value = Math.hypot(Math.max(0, dx - w), dy) + 0.24 * dy;
    if (value >= cost) return;
    if (placed.some((p) => crosses(box, p) || crosses(p, box))) value += 1000;
    for (let j = Math.floor((y - 12) / unit); j <= (y + 12) / unit; j++) {
      for (let i = Math.floor((x - w) / unit); i <= (x + w) / unit; i++) {
        const tone = pixels[j * cols + i]!;
        value += tone * 0.68;
        if (tone > 1) box.halo = true;
      }
    }
    if (value < cost) {
      cost = value;
      best = box;
    }
  };
  for (const side of [-1, 1]) {
    for (let shift = 0; shift < width; shift += 20) {
      const x = label.x + side * (w + 14 + shift);
      for (let dy = -96; dy <= 96; dy += 12) consider(x, label.y + dy);
    }
    for (let distance = 32; distance <= 112; distance += 16) consider(label.x, label.y + side * distance);
  }
  // A tightly clustered group may need a separate strip of space.
  if (!best)
    for (let y = 20; y <= height - 18; y += 12)
      for (let x = 6 + w; x <= width - 5 - w; x += 20) consider(x, y);
  if (!best) throw new DrawingError("No space for annotations");
  placed.push(best);
  return best;
}

const contrast = (paper: string) => {
  const linear = (i: number) => {
    const x = parseInt(paper.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5) > 0.18 ? "#211e1a" : "#fffdf1";
};
export function review(scene: Drawing) {
  const { pixels, owners } = proof(scene);
  // An explicit point can already label the same painted object. Keep its
  // precise location; identical names on separate objects remain distinct.
  const labels = [...scene.labels];
  for (const part of scene.parts) {
    const anchor = partAnchor(owners, pixels, part, scene.height);
    const marked = scene.labels.some(({ text, x, y }) => {
      if (text !== part.text || x >= width || y >= scene.height) return false;
      const owner = owners[Math.floor(y / unit) * cols + Math.floor(x / unit)]!;
      return part.start < owner && owner <= part.stop;
    });
    if (!marked) labels.push(anchor);
  }
  if (labels.length > 8) throw new DrawingError("Too many labels");
  const marks = [...scene.marks, ...scene.routes.map((args) => route(args, labels))];
  const drawing = { ...scene, labels, marks };
  const backdrop = scene.routes.length ? proof(drawing).pixels : pixels;
  return { marks, labelsSvg: annotations(drawing, backdrop) };
}

function annotations(drawing: Drawing, pixels: Uint8Array) {
  const placed: Box[] = [];
  const { medium, paper } = drawing,
    ink = contrast(paper);
  let leaders = "",
    type = "";
  for (const label of drawing.labels) {
    const { x, y, w, halo } = position(label, drawing, pixels, placed);
    const dx = label.x - x,
      dy = label.y - y;
    const scale = Math.max(Math.abs(dx) / w, Math.abs(dy) / 14);
    const path = "M" + xy(label) + "L" + xy({ x: x + dx / scale, y: y + dy / scale });

    leaders += `<path stroke="${paper}" stroke-width="3" d="${path}"/><path stroke="${ink}" d="${path}"/>`;
    leaders += `<circle fill="${ink}" stroke="${paper}" cx="${label.x}" cy="${label.y}" r="2.5"/>`;
    const word = `<text x="${x}" y="${round(y + 6)}">${label.text}</text>`;
    if (halo) type += `<g stroke="${paper}" stroke-width="4">${word}</g>`;
    type += word;
  }
  if (!type) return "";
  const font = medium === "draft" ? "sans-serif" : "serif";
  return `<g fill="none" opacity=".82">${leaders}</g><g font-family="${font}" font-size="17" fill="${ink}" text-anchor="middle">${type}</g>`;
}
