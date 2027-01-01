import { DrawingError } from "./error.js";
// Flatten a bounded subset for intersection tests, pen work and label placement.
// The actual curve is kept intact for SVG output. No browser or DOM is needed.
export type Point = { x: number; y: number };
export const width = 480;
export const round = (n: number) => Math.round(n * 10) / 10;
export const xy = (p: Point) => round(p.x) + " " + round(p.y);
export function number(value: string | undefined, min = -2048, max = 2048) {
  const n = Number(value);
  if (!value || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !(min <= n && n <= max))
    throw new DrawingError("Invalid drawing coordinate");
  return n;
}

// SVG 2, Implementation Notes B.2.4–5. Work in the ellipse's local unit
// circle, then map sample points back. Keep the exact arc for final display.
function arc(
  add: (q: Point) => void,
  a: Point,
  b: Point,
  rx: number,
  ry: number,
  angle: number,
  large: boolean,
  sweep: boolean,
) {
  if (a.x === b.x && a.y === b.y) return;
  if (!rx || !ry) return add(b);
  const rot = (angle * Math.PI) / 180,
    c = Math.cos(rot),
    s = Math.sin(rot);
  const dx = (a.x - b.x) / 2,
    dy = (a.y - b.y) / 2;
  const x = (dx * c + dy * s) / rx,
    y = (dy * c - dx * s) / ry;
  const factor = Math.max(1, Math.hypot(x, y));
  rx *= factor;
  ry *= factor;
  const u = x / factor,
    v = y / factor,
    r2 = u * u + v * v;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / r2 - 1));
  const cx = v * k,
    cy = -u * k;
  const start = Math.atan2(v - cy, u - cx);
  let delta = Math.atan2(-v - cy, -u - cx) - start;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  const steps = Math.ceil(Math.abs(delta) * 8);
  for (let i = 1; i < steps; i++) {
    const t = start + (delta * i) / steps;
    const xx = rx * (cx + Math.cos(t)),
      yy = ry * (cy + Math.sin(t));
    add({ x: (a.x + b.x) / 2 + c * xx - s * yy, y: (a.y + b.y) / 2 + s * xx + c * yy });
  }
  add(b);
}

export function contours(d: string) {
  if (
    d.length > 1200 ||
    /(?:[A-Za-z,]\s*,|,\s*(?:[A-Za-z,]|$)|[+.-](?!\d))/.test(d) ||
    !/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., +\t-]+$/.test(d)
  )
    throw new DrawingError("Invalid path");
  const tokens = d.match(/[a-z]|[+-]?(?:\d+\.?\d*|\.\d+)/gi)!;
  const paths: Point[][] = [];
  let i = 0,
    command = "",
    p = { x: 0, y: 0 },
    control = p,
    previous = "";
  const next = () => number(tokens[i++]);
  const add = (q: Point) => {
    if (!(Math.abs(q.x) <= 2048 && Math.abs(q.y) <= 2048)) throw new DrawingError("Path too large");
    const path = paths.at(-1);
    if (!path) throw new DrawingError("Expected starting point");
    path.push(q);
    p = q;
  };
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (/^[a-z]$/i.test(token)) {
      command = token;
      i++;
    }
    const k = command.toUpperCase();
    const relative = command !== k;
    const a = p;
    const point = () => ({ x: next() + (relative ? a.x : 0), y: next() + (relative ? a.y : 0) });
    const reflection = () => ({ x: 2 * a.x - control.x, y: 2 * a.y - control.y });
    switch (k) {
      case "M":
        paths.push([]);
        add(point());
        command = relative ? "l" : "L";
        break;
      case "L":
        add(point());
        break;
      case "H":
        add({ x: next() + (relative ? a.x : 0), y: a.y });
        break;
      case "V":
        add({ x: a.x, y: next() + (relative ? a.y : 0) });
        break;
      case "Z": {
        const first = paths.at(-1)?.[0];
        if (!first) throw new DrawingError("Empty contour");
        add(first);
        command = "";
        break;
      }
      case "A": {
        const rx = number(tokens[i++], 0),
          ry = number(tokens[i++], 0),
          rot = next();
        const large = tokens[i++],
          sweep = tokens[i++];
        if (!large || !sweep || !/^[01]$/.test(large) || !/^[01]$/.test(sweep))
          throw new DrawingError("Invalid arc flags");
        arc(add, a, point(), rx, ry, rot, large === "1", sweep === "1");
        break;
      }
      case "C":
      case "S":
      case "T":
      case "Q": {
        const cubic = k === "C" || k === "S";
        const b =
          k === "S" || k === "T"
            ? previous && (cubic ? "CS" : "QT").includes(previous)
              ? reflection()
              : a
            : point();
        const c = cubic ? point() : b;
        const end = point();
        control = c;
        for (let j = 1; j <= 12; j++) {
          const t = j / 12,
            u = 1 - t;
          const at = (x: "x" | "y") =>
            cubic
              ? u ** 3 * a[x] + 3 * u * u * t * b[x] + 3 * u * t * t * c[x] + t ** 3 * end[x]
              : u * u * a[x] + 2 * u * t * b[x] + t * t * end[x];
          add({ x: at("x"), y: at("y") });
        }
        break;
      }
      default:
        throw new DrawingError("Unknown path command");
    }
    previous = k;
  }
  if (!paths.length || paths.some((path) => path.length < 2)) throw new DrawingError("Empty contour");
  return paths;
}

export function oval(x: number, y: number, rx: number, ry: number) {
  const left = round(x - rx),
    right = round(x + rx);
  const half = "A" + rx + " " + ry + " 0 1 1 ";
  return "M" + left + " " + y + half + right + " " + y + half + left + " " + y + "Z";
}

// Pair edge crossings of y + slope * x = t. A shared vertex belongs to just one
// edge. The same scan converter clips pen strokes and builds the layout preview.
export function scan(
  paths: Point[][],
  slope: number,
  start: number,
  end: number,
  step: number,
  span: (t: number, left: number, right: number) => void,
) {
  for (let t = start; t < end; t += step) {
    const xs: number[] = [];
    for (const row of paths) {
      let a = row.at(-1);
      if (!a) continue;
      for (const b of row) {
        const ta = a.y + a.x * slope,
          tb = b.y + b.x * slope;
        if (ta <= t !== tb <= t) xs.push(a.x + (b.x - a.x) * ((t - ta) / (tb - ta)));
        a = b;
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i += 2) span(t, xs[i - 1]!, xs[i]!);
  }
}
