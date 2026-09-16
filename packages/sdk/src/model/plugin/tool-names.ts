/**
 * 内置协议线上的工具名。
 *
 * OpenAI / Anthropic 兼容线都要求 `[A-Za-z0-9_-]{1,64}`。MCP 规范名带
 * 冒号和斜杠，不能原样发出去。这里按**这一次的名称集合**做确定性翻译：
 * 原本合法的名字保持并预留，其余改成唯一合法名。不 hash、不落盘、不
 * 用全局计数，截断后也不当成同一把工具。
 */

const WIRE_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const ILLEGAL_CHAR = /[^A-Za-z0-9_-]/g;
const WIRE_NAME_LIMIT = 64;

export function mapBuiltInToolNames(names: readonly string[]): ReadonlyMap<string, string> {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    unique.push(name);
  }
  const taken = new Set<string>();
  const mapped = new Map<string, string>();
  for (const name of unique) {
    if (WIRE_NAME.test(name)) {
      mapped.set(name, name);
      taken.add(name);
    }
  }
  const illegal = unique.filter((name) => !mapped.has(name)).sort();
  for (const name of illegal) {
    const wire = allocateWireName(encodeWireStem(name), taken);
    taken.add(wire);
    mapped.set(name, wire);
  }
  return mapped;
}

function encodeWireStem(name: string): string {
  return name.replace(ILLEGAL_CHAR, "_");
}

function allocateWireName(preferred: string, taken: ReadonlySet<string>): string {
  const first = clipWireName(preferred, "");
  if (!taken.has(first)) {
    return first;
  }
  for (let n = 2; ; n += 1) {
    const candidate = clipWireName(preferred, `_${n}`);
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}

function clipWireName(stem: string, extra: string): string {
  const base = stem.length > 0 ? stem : "tool";
  const room = Math.max(1, WIRE_NAME_LIMIT - extra.length);
  return `${base.slice(0, room)}${extra}`;
}
