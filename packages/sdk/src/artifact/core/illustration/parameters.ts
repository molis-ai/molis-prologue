import type { Parameter } from "./types.js";

export const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const only = (o: object, fields: string[]) => Object.keys(o).every((k) => fields.includes(k));
export const str = (v: unknown, max = 64): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f<>]/.test(v);
export const numeric = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export function parameter(x: unknown): x is Parameter {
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

export function parameters(value: unknown): value is Parameter[] {
  if (!Array.isArray(value) || value.length > 12) return false;
  const keys = new Set<string>();
  for (const item of value) {
    if (!parameter(item) || keys.has(item.key)) return false;
    keys.add(item.key);
  }
  return true;
}
