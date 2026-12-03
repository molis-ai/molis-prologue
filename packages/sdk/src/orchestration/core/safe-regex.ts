/**
 * `L5` ReDoS guard for model-supplied regular expressions in orchestration waits and background output matching.
 *
 * Parses the regex structure (respecting character classes and escapes) and rejects constructs known to cause
 * catastrophic backtracking:
 * - nested quantifiers (star-height >= 2, e.g. `(a+)+`, `((a*)b)+`, `(a{1,10})+`)
 * - quantified groups containing alternation (e.g. `(a|aa)+`, `(\w|\d)*`)
 * - quantified lookarounds or backreferences (`\1`..`\9`, `\k<...>`)
 * - adjacent unbounded repeating wildcards (e.g. `.*.*`, `.+.+`, `\s+\s+`)
 * - excessive pattern length or huge explicit repetition bounds (`{m,n}` > 1000)
 */

const MAX_REGEX_CHARS = 512;
const MAX_QUANTIFIER_BOUND = 1_000;

interface GroupFrame {
  hasRepeat: boolean;
  hasAlternation: boolean;
  readonly lookaround: boolean;
}

interface ParsedQuantifier {
  readonly isRepeat: boolean;
  readonly endIndex: number;
  readonly invalidBound: boolean;
}

function readQuantifier(source: string, index: number): ParsedQuantifier | undefined {
  const ch = source[index];
  if (ch === "*" || ch === "+") {
    const end = source[index + 1] === "?" ? index + 2 : index + 1;
    return { isRepeat: true, endIndex: end, invalidBound: false };
  }
  if (ch === "?") {
    const end = source[index + 1] === "?" ? index + 2 : index + 1;
    return { isRepeat: false, endIndex: end, invalidBound: false };
  }
  if (ch === "{") {
    const match = /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(index));
    if (match === null) return undefined;
    const min = Number(match[1]);
    const hasComma = match[0].includes(",");
    const maxText = match[2];
    const max = maxText === undefined || maxText === "" ? undefined : Number(maxText);
    const invalidBound =
      !Number.isSafeInteger(min) ||
      min > MAX_QUANTIFIER_BOUND ||
      (max !== undefined && (!Number.isSafeInteger(max) || max > MAX_QUANTIFIER_BOUND));
    const isRepeat = hasComma ? max === undefined || max > 1 : min > 1;
    let end = index + match[0].length;
    if (source[end] === "?") end += 1;
    return { isRepeat, endIndex: end, invalidBound };
  }
  return undefined;
}

function tokenWildcardKind(source: string, index: number): { readonly kind: string | undefined; readonly next: number } {
  const ch = source[index];
  if (ch === ".") return { kind: ".", next: index + 1 };
  if (ch === "\\") {
    const esc = source[index + 1];
    if (esc === undefined) return { kind: undefined, next: index + 1 };
    if (esc === "w" || esc === "W" || esc === "d" || esc === "D" || esc === "s" || esc === "S") {
      return { kind: `\\${esc}`, next: index + 2 };
    }
    return { kind: undefined, next: index + 2 };
  }
  return { kind: undefined, next: index + 1 };
}

export function isSafeRegexSource(source: string): boolean {
  if (source.length > MAX_REGEX_CHARS) return false;
  const stack: GroupFrame[] = [{ hasRepeat: false, hasAlternation: false, lookaround: false }];
  let inClass = false;
  let lastWildcardRepeat: string | undefined;

  for (let i = 0; i < source.length; ) {
    const ch = source[i]!;
    if (inClass) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "]") {
        inClass = false;
        const q = readQuantifier(source, i + 1);
        if (q !== undefined) {
          if (q.invalidBound) return false;
          if (q.isRepeat) {
            stack[stack.length - 1]!.hasRepeat = true;
            if (lastWildcardRepeat === "[") return false;
            lastWildcardRepeat = "[";
          } else {
            lastWildcardRepeat = undefined;
          }
          i = q.endIndex;
          continue;
        }
        lastWildcardRepeat = undefined;
      }
      i += 1;
      continue;
    }

    if (ch === "\\") {
      const next = source[i + 1];
      if (next === undefined) return false;
      // Reject numeric backreferences (\1..\9) and named backreferences (\k<...>).
      if ((next >= "1" && next <= "9") || next === "k") return false;
      const { kind, next: afterToken } = tokenWildcardKind(source, i);
      const q = readQuantifier(source, afterToken);
      if (q !== undefined) {
        if (q.invalidBound) return false;
        if (q.isRepeat) {
          stack[stack.length - 1]!.hasRepeat = true;
          if (kind !== undefined && (lastWildcardRepeat === kind || lastWildcardRepeat === ".")) return false;
          lastWildcardRepeat = kind;
        } else {
          lastWildcardRepeat = undefined;
        }
        i = q.endIndex;
        continue;
      }
      lastWildcardRepeat = undefined;
      i = afterToken;
      continue;
    }

    if (ch === "[") {
      inClass = true;
      i += 1;
      continue;
    }

    if (ch === "(") {
      lastWildcardRepeat = undefined;
      let lookaround = false;
      if (source[i + 1] === "?") {
        const prefix = source.slice(i + 2, i + 4);
        if (prefix.startsWith("=") || prefix.startsWith("!") || prefix === "<=" || prefix === "<!") {
          lookaround = true;
        }
      }
      stack.push({ hasRepeat: false, hasAlternation: false, lookaround });
      i += 1;
      continue;
    }

    if (ch === "|") {
      stack[stack.length - 1]!.hasAlternation = true;
      lastWildcardRepeat = undefined;
      i += 1;
      continue;
    }

    if (ch === ")") {
      if (stack.length <= 1) return false;
      const frame = stack.pop()!;
      const parent = stack[stack.length - 1]!;
      const q = readQuantifier(source, i + 1);
      if (q !== undefined) {
        if (q.invalidBound) return false;
        if (q.isRepeat) {
          // Nested quantifier, repeated alternation, or repeated lookaround -> ReDoS risk.
          if (frame.hasRepeat || frame.hasAlternation || frame.lookaround) return false;
          parent.hasRepeat = true;
        }
        lastWildcardRepeat = undefined;
        i = q.endIndex;
        continue;
      }
      if (frame.hasRepeat) parent.hasRepeat = true;
      lastWildcardRepeat = undefined;
      i += 1;
      continue;
    }

    const { kind, next: afterToken } = tokenWildcardKind(source, i);
    const q = readQuantifier(source, afterToken);
    if (q !== undefined) {
      if (q.invalidBound) return false;
      if (q.isRepeat) {
        stack[stack.length - 1]!.hasRepeat = true;
        if (kind === "." && lastWildcardRepeat !== undefined) return false;
        if (kind !== undefined && lastWildcardRepeat === kind) return false;
        lastWildcardRepeat = kind;
      } else {
        lastWildcardRepeat = undefined;
      }
      i = q.endIndex;
      continue;
    }
    lastWildcardRepeat = undefined;
    i = afterToken;
  }

  return !inClass && stack.length === 1;
}
