import { DrawingError } from "./error.js";
import { contours, number, oval, round, width, xy, type Point } from "./geometry.js";

export type Medium = "ink" | "etch" | "paper" | "draft";
export type Mark = {
  color: string;
  d: string;
  stroke: number;
  finish: boolean;
  paths: Point[][];
  x: number;
  y: number;
};
export type Label = Point & { text: string };
export type Part = { start: number; stop: number; text: string };
export type Drawing = {
  height: number;
  paper: string;
  medium: Medium;
  marks: Mark[];
  labels: Label[];
  parts: Part[];
  routes: string[][];
};

function color(value: string | undefined) {
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) throw new DrawingError("Invalid pigment");
  return value.toLowerCase();
}
function integer(value: string | undefined, min: number, max: number) {
  const n = number(value, min, max);
  if (!Number.isInteger(n)) throw new DrawingError("Expected integer");
  return n;
}

// Reference existing anchors. Scene coordinates and the direction of travel
// then have a single source, even when type is moved during layout.
export function route(args: string[], labels: Label[]): Mark {
  const [pigment, ...names] = args;
  if (names.length < 2 || names.length > 8) throw new DrawingError("Invalid route length");
  const points = names.map((name) => {
    const matches = labels.filter((p) => p.text === name);
    if (matches.length !== 1) throw new DrawingError("Ambiguous route anchor");
    return matches[0]!;
  });
  for (const [i, p] of points.entries()) {
    const previous = points[i - 1];
    if (previous && Math.hypot(p.x - previous.x, p.y - previous.y) < 1)
      throw new DrawingError("Empty route segment");
  }
  const b = points.at(-1)!,
    a = points.at(-2)!;
  const theta = Math.atan2(b.y - a.y, b.x - a.x);
  const length = Math.min(14, Math.hypot(b.x - a.x, b.y - a.y) * 0.6);
  const tip = (angle: number) => xy({ x: b.x - length * Math.cos(angle), y: b.y - length * Math.sin(angle) });
  const d = "M" + points.map(xy).join("L") + "M" + tip(theta - 0.53) + "L" + xy(b) + "L" + tip(theta + 0.53);
  return { color: color(pigment), d, stroke: 3.5, finish: false, paths: contours(d), x: 0, y: 0 };
}

export function drawing(source: string, h: unknown, background: unknown, medium: unknown): Drawing {
  if (
    typeof h !== "number" ||
    typeof background !== "string" ||
    source.length > 14000 ||
    (medium !== "ink" && medium !== "etch" && medium !== "paper" && medium !== "draft")
  )
    throw new DrawingError("Invalid drawing");
  const height = integer(String(h), 220, 560);
  const paper = color(background);
  const labels: Label[] = [],
    marks: Mark[] = [];
  let budget = 16000;
  const routes: string[][] = [];
  const parts: Part[] = [];
  let part: { start: number; text: string } | undefined;
  function name(text: string) {
    if (!text || text.length > 10 || /[<>&\\\p{C}]/u.test(text)) throw new DrawingError("Invalid label");
    return text;
  }
  function closePart() {
    if (!part) return;
    if (part.start === marks.length) throw new DrawingError("Empty part");
    parts.push({ ...part, stop: marks.length });
    part = undefined;
  }
  for (const row of source.split("\n")) {
    if (!row.trim()) continue;
    let [op, ...args] = row.trim().split(/\s+/);
    if (op === "part") {
      closePart();
      part = { text: name(args.join(" ")), start: marks.length };
      continue;
    }
    if (op === "end") {
      if (!part || args.length) throw new DrawingError("Unexpected end of part");
      closePart();
      continue;
    }
    if (op === "route") {
      if (routes.length >= 4) throw new DrawingError("Too many routes");
      routes.push(args);
      continue;
    }
    if (op === "label") {
      labels.push({
        text: name(args.slice(2).join(" ")),
        x: number(args[0], 0, width),
        y: number(args[1], 0, height),
      });
      continue;
    }
    let count = 1,
      dx = 0,
      dy = 0;
    if (op === "repeat") {
      count = integer(args[0], 1, 16);
      dx = number(args[1]);
      dy = number(args[2]);
      [op, ...args] = args.slice(3);
    }
    if (marks.length + count > 150) throw new DrawingError("Too many marks");
    const pigment = color(args[0]);
    let d: string,
      stroke = 0;
    switch (op) {
      case "oval":
        if (args.length !== 5) throw new DrawingError("Invalid oval");
        d = oval(number(args[1]), number(args[2]), number(args[3], 0.1, 800), number(args[4], 0.1, 800));
        break;
      case "shape":
      case "flat":
        d = args.slice(1).join(" ");
        if (!/[zZ]$/.test(d)) d += "Z";
        break;
      case "line":
        stroke = number(args[1], 0.1, 60);
        d = args.slice(2).join(" ");
        break;
      default:
        throw new DrawingError("Unknown mark");
    }
    const paths = contours(d);
    budget -= count * paths.reduce((n, path) => n + path.length, 0);
    if (budget < 0) throw new DrawingError("Drawing too complex");
    for (let i = 0; i < count; i++) {
      marks.push({
        color: pigment,
        d,
        stroke,
        finish: op === "shape" || op === "oval",
        paths,
        x: round(i * dx),
        y: round(i * dy),
      });
    }
  }
  closePart();
  if (!marks.length) throw new DrawingError("Empty drawing");
  if (parts.length > 8 || labels.length > 8) throw new DrawingError("Too many labels");
  return { height, paper, medium, marks, labels, parts, routes };
}
