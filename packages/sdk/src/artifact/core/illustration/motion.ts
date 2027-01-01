import { parameter } from "./parameters.js";
import type { Parameter } from "./types.js";

// A drawing is data, never markup. Numeric tracks have either two endpoints
// or one value per stop. Text switches at the nearest stop.
export type Track = number | number[];
type Shape = "line" | "circle" | "rect" | "path" | "text";
export type Mark = {
  type: Shape;
  x?: Track;
  y?: Track;
  x2?: Track;
  y2?: Track;
  width?: Track;
  height?: Track;
  r?: Track;
  d?: string;
  text?: string | string[];
  size?: number;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  fill?: string;
  stroke?: string;
  thickness?: number;
  dashed?: boolean;
  draw?: Track;
  opacity?: Track;
};
export type Motion = { width: number; height: number; items: Mark[]; notes?: string[] };

const number = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const label = (v: unknown) => typeof v === "string" && v.length <= 100 && !/[<>\u0000-\u001f]/.test(v);
const color = (v: unknown) => typeof v === "string" && /^(ink|paper|accent|dim|soft|warm|none)$/.test(v);
const fields: Record<Shape, string[]> = {
  line: ["x", "y", "x2", "y2"],
  circle: ["x", "y", "r"],
  rect: ["x", "y", "width", "height"],
  path: ["d"],
  text: ["x", "y", "text"],
};

function validMark(item: Mark, count: number) {
  if (!item || !Object.hasOwn(fields, item.type)) return false;
  const required = fields[item.type];
  if (!required.every((key) => Object.hasOwn(item, key))) return false;
  function track(value: unknown, min: number, max: number) {
    return Array.isArray(value)
      ? (value.length === 2 || value.length === count) && value.every((v) => number(v, min, max))
      : number(value, min, max);
  }
  return Object.entries(item).every(([key, v]) => {
    switch (key) {
      case "type":
        return typeof v === "string";
      case "x":
      case "y":
        return track(v, -2048, 2048);
      case "x2":
      case "y2":
        return item.type === "line" && track(v, -2048, 2048);
      case "width":
      case "height":
        return item.type === "rect" && track(v, 0, 2048);
      case "r":
        return (item.type === "circle" || item.type === "rect") && track(v, 0, 1024);
      case "opacity":
        return track(v, 0, 1);
      case "draw":
        return item.type === "path" && !item.dashed && track(v, 0, 1);
      case "fill":
      case "stroke":
        return color(v);
      case "thickness":
        return number(v, 0, 30);
      case "dashed":
        return typeof v === "boolean";
      case "d":
        return (
          item.type === "path" &&
          typeof v === "string" &&
          v.length <= 2048 &&
          /^[mM][mMlLhHvVcCsSqQtTaAzZ0-9., +\-]*$/.test(v)
        );
      case "size":
        return item.type === "text" && number(v, 8, 80);
      case "weight":
        return item.type === "text" && number(v, 100, 900);
      case "anchor":
        return item.type === "text" && typeof v === "string" && ["start", "middle", "end"].includes(v);
      case "text":
        return item.type === "text" && (Array.isArray(v) ? v.length === count && v.every(label) : label(v));
      default:
        return false;
    }
  });
}

export function motion(source: string, parameters: Parameter[]) {
  // Stored figures can reach the player independently of the model decoder.
  if (
    !Array.isArray(parameters) ||
    parameters.length !== 1 ||
    typeof source !== "string" ||
    source.length > 32768
  )
    return;
  const [param] = parameters;
  if (!parameter(param) || param.type === "boolean") return;
  const count = param.type === "number" ? param.max - param.min + 1 : param.options.length;
  if (
    count < 2 ||
    count > 61 ||
    (param.type === "number" && ![param.min, param.max, param.initial].every(Number.isSafeInteger))
  )
    return;
  try {
    const scene: Motion = JSON.parse(source);
    if (
      scene &&
      Object.keys(scene).every((k) => ["width", "height", "items", "notes"].includes(k)) &&
      number(scene.width, 160, 1024) &&
      number(scene.height, scene.width / 8, scene.width * 1.25) &&
      Array.isArray(scene.items) &&
      scene.items.length > 0 &&
      scene.items.length <= 96 &&
      scene.items.every((item) => validMark(item, count)) &&
      (scene.notes === undefined ||
        (Array.isArray(scene.notes) && scene.notes.length === count && scene.notes.every(label)))
    )
      return { scene, param, count };
  } catch {
    // Invalid figures leave the accompanying text intact.
  }
}

export function at(v: Track, frame: number, count: number) {
  if (typeof v === "number") return v;
  // Multiply before dividing so an integral step lands on its exact coordinate.
  if (v.length === 2) return v[0]! + ((v[1]! - v[0]!) * frame) / (count - 1);
  const i = Math.floor(frame);
  const from = v[i];
  if (from === undefined) throw new RangeError("Frame outside the track");
  return from + ((v[i + 1] ?? from) - from) * (frame - i);
}
