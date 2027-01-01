import { motion } from "./motion.js";
import type { Parameter, Visual, VisualKind, Values } from "./types.js";

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const only = (o: object, fields: string[]) => Object.keys(o).every((k) => fields.includes(k));
const str = (v: unknown, max = 64): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f<>]/.test(v);
const numeric = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
function parameter(x: unknown): x is Parameter {
  if (
    !obj(x) ||
    !str(x.key, 32) ||
    !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(x.key) ||
    x.key === "prototype" ||
    x.key in Object.prototype ||
    !str(x.label)
  )
    return false;
  const fields = ["key", "type", "label", "initial"];
  switch (x.type) {
    case "boolean":
      return only(x, fields) && typeof x.initial === "boolean";
    case "number":
      return (
        only(x, [...fields, "min", "max", "unit"]) &&
        (x.unit === undefined || str(x.unit)) &&
        numeric(x.min) &&
        numeric(x.max) &&
        numeric(x.initial) &&
        x.min <= x.initial &&
        x.initial <= x.max
      );
    case "option":
      return (
        only(x, [...fields, "options"]) &&
        Array.isArray(x.options) &&
        x.options.length <= 16 &&
        new Set(x.options).size === x.options.length &&
        x.options.every((v) => str(v)) &&
        str(x.initial) &&
        x.options.includes(x.initial)
      );
    default:
      return false;
  }
}

const encoder = new TextEncoder();
const bytes = (s: string) => encoder.encode(s).byteLength;

// A deliberately small SVG dialect, displayed as an image only. No CSS, entities,
// foreign content, references, animation or external resources.
const shapes = new Set(
  "svg g line circle ellipse rect path polyline polygon text tspan title desc".split(" "),
);
const attributes = new Set(
  (
    "viewBox width height x y dx dy x1 y1 x2 y2 rx ry cx cy r d points transform " +
    "fill fill-opacity stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray opacity " +
    "font-size font-weight font-family text-anchor dominant-baseline alignment-baseline"
  ).split(" "),
);
function validBox(w = 0, h = 0) {
  return w > 0 && h > 0 && h / w <= 3 && w / h <= 10;
}
export function staticImage(svg: string) {
  const tags: string[] = [];
  const tag = /<(\/?)([a-z]+)((?:\s+[\w-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>/y;
  if (bytes(svg) > 32768 || /[&\\\0\ud800-\udfff]/u.test(svg)) return false;
  let i = 0,
    count = 0;
  while (i < svg.length) {
    if (svg[i] !== "<") {
      if (!tags.length && !/\s/.test(svg.charAt(i))) return false;
      i++;
      continue;
    }
    tag.lastIndex = i;
    const m = tag.exec(svg);
    if (!m?.[2] || !shapes.has(m[2]) || ++count > 600 || tags.length > 16) return false;
    i = tag.lastIndex;
    const [, close, name, attrs = "", empty] = m;
    if (close) {
      if (empty || attrs || tags.pop() !== name) return false;
      continue;
    }
    if ((count === 1) !== (name === "svg") || (count > 1 && !tags.length)) return false;
    const seen = new Set<string>();
    for (const [, key = "", , value = ""] of attrs.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gs)) {
      if (seen.has(key)) return false;
      seen.add(key);
      if (key === "xmlns" && name === "svg" && value === "http://www.w3.org/2000/svg") continue;
      if (!attributes.has(key) || !/^[\w\s#.,%+()\-]+$/.test(value) || /url\s*\(/i.test(value)) return false;
      if (key === "viewBox") {
        const box = value.trim().split(/[ ,]+/).map(Number);
        if (box.length !== 4 || !box.every(Number.isFinite) || !validBox(box[2], box[3])) return false;
      }
    }
    if (name === "svg" && (!seen.has("xmlns") || !seen.has("viewBox"))) return false;
    if (!empty) tags.push(name);
  }
  return count > 2 && !tags.length;
}

export function readVisual(meta: unknown, source: string, offer?: VisualKind): Visual | undefined {
  if (
    (offer !== "svg" && offer !== "motion" && offer !== "web") ||
    !obj(meta) ||
    !only(meta, ["v", "kind", "after", "alt", "parameters", "refs"]) ||
    meta.v !== 1 ||
    !str(meta.alt, 300) ||
    (meta.after !== undefined && !str(meta.after, 300)) ||
    !Array.isArray(meta.refs) ||
    meta.refs.length ||
    !Array.isArray(meta.parameters) ||
    meta.parameters.length > 12 ||
    !meta.parameters.every(parameter) ||
    new Set(meta.parameters.map((p) => p.key)).size !== meta.parameters.length ||
    typeof source !== "string" ||
    !source.trim()
  )
    return;
  if (meta.kind === "svg") {
    if (meta.parameters.length || !staticImage(source)) return;
  } else {
    if (offer === "svg" || bytes(source) > 32768) return;
    if (meta.kind === "motion") {
      if (!motion(source, meta.parameters)) return;
    } else if (meta.kind !== "web" || offer !== "web") return;
  }
  return {
    v: 1,
    kind: meta.kind,
    alt: meta.alt,
    ...(meta.after ? { after: meta.after } : {}),
    parameters: meta.parameters,
    refs: [],
    source,
  };
}

export function validValues(visual: Visual, values: unknown): values is Values {
  return (
    obj(values) &&
    Object.keys(values).length === visual.parameters.length &&
    visual.parameters.every((p) => {
      if (!Object.hasOwn(values, p.key)) return false;
      const v = values[p.key];
      if (p.type === "boolean") return typeof v === "boolean";
      if (p.type === "option") return typeof v === "string" && p.options.includes(v);
      return numeric(v) && v >= p.min && v <= p.max && (visual.kind !== "motion" || Number.isInteger(v));
    })
  );
}

/** Restore a complete validated snapshot or the declared initial values. Never
 * blend part of another figure's state into this one. */
export function restoreValues(visual: Visual, snapshot: unknown): Values {
  if (validValues(visual, snapshot)) return { ...snapshot };
  return Object.fromEntries(visual.parameters.map((p) => [p.key, p.initial]));
}
