/**
 * `L5` ReDoS guard for model-supplied regular expressions in orchestration waits and background output matching.
 *
 * Parses the regex structure (respecting character classes, character-set overlap, escapes including `\u{...}` / `\p{...}`,
 * and group headers) and rejects constructs known to cause catastrophic or polynomial backtracking while allowing
 * zero-backtracking everyday log patterns (`[0-9]+[a-z]+`, `[A-Z]+[0-9]+`, `(\d{2}:)+`, `(?:[0-9a-f]{2}:)+`, `\u{2000}`):
 * - nested variable quantifiers (e.g. `(a+)+`, `((a*)b)+`, `(a{1,10})+`, `(a?)+`, `(.*){2,5}`)
 * - quantified groups containing alternation (including unquantified nested groups like `((a|a))+b`)
 * - quantified lookarounds (including nested lookarounds like `((?=a)a)+`) or backreferences (`\1`..`\9`, `\k<...>`)
 * - adjacent overlapping variable repeats (including across nullable atoms/groups like `.*[a-z]+`, `\w+[a-z]+`,
 *   `a+a+a+a+b`, `.*a?.*a?.*a?x`, `(.*)(.*)(.*)x`, `.*(?:).*`)
 * - excessive pattern length, chained optional ambiguity, or huge explicit repetition bounds (`{m,n}` > 1000)
 */

const MAX_REGEX_CHARS = 512;
const MAX_QUANTIFIER_BOUND = 1_000;
const MAX_CONSECUTIVE_OPTIONALS = 12;

/** 128-bit ASCII bitset plus a conservative flag for non-ASCII code points (>= 128). */
interface CharSet {
  readonly w0: number;
  readonly w1: number;
  readonly w2: number;
  readonly w3: number;
  readonly nonAscii: boolean;
}

const EMPTY_SET: CharSet = { w0: 0, w1: 0, w2: 0, w3: 0, nonAscii: false };
const ALL_SET: CharSet = { w0: -1, w1: -1, w2: -1, w3: -1, nonAscii: true };

function charSetOfCode(code: number): CharSet {
  if (code < 0 || code >= 128) return { w0: 0, w1: 0, w2: 0, w3: 0, nonAscii: true };
  if (code < 32) return { w0: 1 << code, w1: 0, w2: 0, w3: 0, nonAscii: false };
  if (code < 64) return { w0: 0, w1: 1 << (code - 32), w2: 0, w3: 0, nonAscii: false };
  if (code < 96) return { w0: 0, w1: 0, w2: 1 << (code - 64), w3: 0, nonAscii: false };
  return { w0: 0, w1: 0, w2: 0, w3: 1 << (code - 96), nonAscii: false };
}

function charSetOfRange(from: number, to: number): CharSet {
  let w0 = 0;
  let w1 = 0;
  let w2 = 0;
  let w3 = 0;
  const asciiEnd = Math.min(to, 127);
  for (let code = Math.max(from, 0); code <= asciiEnd; code += 1) {
    if (code < 32) w0 |= 1 << code;
    else if (code < 64) w1 |= 1 << (code - 32);
    else if (code < 96) w2 |= 1 << (code - 64);
    else w3 |= 1 << (code - 96);
  }
  return { w0, w1, w2, w3, nonAscii: to >= 128 };
}

function unionCharSet(a: CharSet, b: CharSet): CharSet {
  return {
    w0: a.w0 | b.w0,
    w1: a.w1 | b.w1,
    w2: a.w2 | b.w2,
    w3: a.w3 | b.w3,
    nonAscii: a.nonAscii || b.nonAscii,
  };
}

function mergeCharSet(a: CharSet | undefined, b: CharSet | undefined): CharSet | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return unionCharSet(a, b);
}

function invertCharSet(a: CharSet): CharSet {
  return {
    w0: ~a.w0,
    w1: ~a.w1,
    w2: ~a.w2,
    w3: ~a.w3,
    nonAscii: !a.nonAscii,
  };
}

function charSetsOverlap(a: CharSet | undefined, b: CharSet | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  return (
    (a.nonAscii && b.nonAscii) ||
    ((a.w0 & b.w0) | (a.w1 & b.w1) | (a.w2 & b.w2) | (a.w3 & b.w3)) !== 0
  );
}

const DIGIT_SET = charSetOfRange(48, 57); // 0-9
const NOT_DIGIT_SET = invertCharSet(DIGIT_SET);
const WORD_SET = unionCharSet(
  unionCharSet(DIGIT_SET, charSetOfRange(65, 90)),
  unionCharSet(charSetOfRange(97, 122), charSetOfCode(95)),
);
const NOT_WORD_SET = invertCharSet(WORD_SET);
const SPACE_SET: CharSet = {
  ...unionCharSet(charSetOfRange(9, 13), charSetOfCode(32)),
  nonAscii: true,
};
const NOT_SPACE_SET = invertCharSet(SPACE_SET);
const DOT_SET: CharSet = {
  w0: ~( (1 << 10) | (1 << 13) ),
  w1: -1,
  w2: -1,
  w3: -1,
  nonAscii: true,
};

interface ParsedQuantifier {
  readonly min: number;
  readonly max: number | undefined;
  readonly endIndex: number;
  readonly invalidBound: boolean;
}

function readQuantifier(source: string, index: number): ParsedQuantifier | undefined {
  const ch = source[index];
  if (ch === "*") {
    const end = source[index + 1] === "?" ? index + 2 : index + 1;
    return { min: 0, max: undefined, endIndex: end, invalidBound: false };
  }
  if (ch === "+") {
    const end = source[index + 1] === "?" ? index + 2 : index + 1;
    return { min: 1, max: undefined, endIndex: end, invalidBound: false };
  }
  if (ch === "?") {
    const end = source[index + 1] === "?" ? index + 2 : index + 1;
    return { min: 0, max: 1, endIndex: end, invalidBound: false };
  }
  if (ch === "{") {
    const match = /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(index));
    if (match === null) return undefined;
    const min = Number(match[1]);
    const hasComma = match[0].includes(",");
    const maxText = match[2];
    const max = hasComma
      ? (maxText === undefined || maxText === "" ? undefined : Number(maxText))
      : min;
    const invalidBound =
      !Number.isSafeInteger(min) ||
      min > MAX_QUANTIFIER_BOUND ||
      (max !== undefined && (!Number.isSafeInteger(max) || max > MAX_QUANTIFIER_BOUND || max < min));
    let end = index + match[0].length;
    if (source[end] === "?") end += 1;
    return { min, max, endIndex: end, invalidBound };
  }
  return undefined;
}

function isVariableQuantifier(q: ParsedQuantifier): boolean {
  return q.max === undefined || q.min !== q.max;
}

function isMultiQuantifier(q: ParsedQuantifier): boolean {
  return q.max === undefined || q.max > 1;
}

function isWideVariableRepeat(q: ParsedQuantifier): boolean {
  return q.max === undefined || (q.min !== q.max && q.max > 1);
}

type ParsedEscape =
  | { readonly kind: "backref" }
  | { readonly kind: "assertion"; readonly next: number }
  | { readonly kind: "char"; readonly code: number; readonly charSet: CharSet; readonly next: number }
  | { readonly kind: "class"; readonly charSet: CharSet; readonly next: number };

function readEscape(source: string, index: number, inClass: boolean): ParsedEscape | undefined {
  const esc = source[index + 1];
  if (esc === undefined) return undefined;
  if (!inClass && ((esc >= "1" && esc <= "9") || esc === "k")) {
    return { kind: "backref" };
  }
  if (!inClass && (esc === "b" || esc === "B")) {
    return { kind: "assertion", next: index + 2 };
  }
  if (esc === "d") return { kind: "class", charSet: DIGIT_SET, next: index + 2 };
  if (esc === "D") return { kind: "class", charSet: NOT_DIGIT_SET, next: index + 2 };
  if (esc === "w") return { kind: "class", charSet: WORD_SET, next: index + 2 };
  if (esc === "W") return { kind: "class", charSet: NOT_WORD_SET, next: index + 2 };
  if (esc === "s") return { kind: "class", charSet: SPACE_SET, next: index + 2 };
  if (esc === "S") return { kind: "class", charSet: NOT_SPACE_SET, next: index + 2 };
  if (esc === "p" || esc === "P") {
    if (source[index + 2] === "{") {
      const close = source.indexOf("}", index + 3);
      if (close < 0) return undefined;
      return { kind: "class", charSet: ALL_SET, next: close + 1 };
    }
    return { kind: "char", code: esc.charCodeAt(0), charSet: charSetOfCode(esc.charCodeAt(0)), next: index + 2 };
  }
  if (esc === "u") {
    if (source[index + 2] === "{") {
      const close = source.indexOf("}", index + 3);
      if (close < 0) return undefined;
      const hex = source.slice(index + 3, close);
      if (!/^[0-9a-fA-F]+$/.test(hex)) return undefined;
      const code = Number.parseInt(hex, 16);
      if (!Number.isSafeInteger(code) || code > 0x10ffff) return undefined;
      return { kind: "char", code, charSet: charSetOfCode(code), next: close + 1 };
    }
    const hex4 = source.slice(index + 2, index + 6);
    if (/^[0-9a-fA-F]{4}$/.test(hex4)) {
      const code = Number.parseInt(hex4, 16);
      return { kind: "char", code, charSet: charSetOfCode(code), next: index + 6 };
    }
    return { kind: "char", code: esc.charCodeAt(0), charSet: charSetOfCode(esc.charCodeAt(0)), next: index + 2 };
  }
  if (esc === "x") {
    const hex2 = source.slice(index + 2, index + 4);
    if (/^[0-9a-fA-F]{2}$/.test(hex2)) {
      const code = Number.parseInt(hex2, 16);
      return { kind: "char", code, charSet: charSetOfCode(code), next: index + 4 };
    }
    return { kind: "char", code: esc.charCodeAt(0), charSet: charSetOfCode(esc.charCodeAt(0)), next: index + 2 };
  }
  if (esc === "c") {
    const ctrl = source[index + 2];
    if (ctrl !== undefined && /[A-Za-z]/.test(ctrl)) {
      const code = ctrl.charCodeAt(0) % 32;
      return { kind: "char", code, charSet: charSetOfCode(code), next: index + 3 };
    }
    return { kind: "char", code: esc.charCodeAt(0), charSet: charSetOfCode(esc.charCodeAt(0)), next: index + 2 };
  }
  const special: Readonly<Record<string, number>> = {
    b: 8,
    t: 9,
    n: 10,
    v: 11,
    f: 12,
    r: 13,
    "0": 0,
  };
  const code = Object.hasOwn(special, esc) ? special[esc]! : esc.charCodeAt(0);
  return { kind: "char", code, charSet: charSetOfCode(code), next: index + 2 };
}

function readCharClass(source: string, startIndex: number): { readonly charSet: CharSet; readonly next: number } | undefined {
  let i = startIndex + 1;
  let negated = false;
  if (source[i] === "^") {
    negated = true;
    i += 1;
  }
  let set = EMPTY_SET;
  let closed = false;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "]") {
      closed = true;
      i += 1;
      break;
    }
    let itemCode: number | undefined;
    let itemSet: CharSet;
    let nextIndex: number;
    if (ch === "\\") {
      const parsed = readEscape(source, i, true);
      if (parsed === undefined || parsed.kind === "backref" || parsed.kind === "assertion") return undefined;
      itemCode = parsed.kind === "char" ? parsed.code : undefined;
      itemSet = parsed.charSet;
      nextIndex = parsed.next;
    } else {
      itemCode = ch.charCodeAt(0);
      itemSet = charSetOfCode(itemCode);
      nextIndex = i + 1;
    }
    if (itemCode !== undefined && source[nextIndex] === "-" && nextIndex + 1 < source.length && source[nextIndex + 1] !== "]") {
      const endCh = source[nextIndex + 1]!;
      let endCode: number | undefined;
      let afterEnd: number;
      if (endCh === "\\") {
        const parsedEnd = readEscape(source, nextIndex + 1, true);
        if (parsedEnd === undefined || parsedEnd.kind === "backref" || parsedEnd.kind === "assertion") return undefined;
        endCode = parsedEnd.kind === "char" ? parsedEnd.code : undefined;
        afterEnd = parsedEnd.next;
        if (endCode === undefined) {
          set = unionCharSet(set, unionCharSet(itemSet, unionCharSet(charSetOfCode(45), parsedEnd.charSet)));
          i = afterEnd;
          continue;
        }
      } else {
        endCode = endCh.charCodeAt(0);
        afterEnd = nextIndex + 2;
      }
      if (endCode < itemCode) return undefined;
      set = unionCharSet(set, charSetOfRange(itemCode, endCode));
      i = afterEnd;
      continue;
    }
    set = unionCharSet(set, itemSet);
    i = nextIndex;
  }
  if (!closed) return undefined;
  return { charSet: negated ? invertCharSet(set) : set, next: i };
}

function readGroupHeader(source: string, openIndex: number): { readonly lookaround: boolean; readonly next: number } | undefined {
  if (source[openIndex + 1] !== "?") {
    return { lookaround: false, next: openIndex + 1 };
  }
  const rest = source.slice(openIndex + 2);
  if (rest.startsWith(":")) return { lookaround: false, next: openIndex + 3 };
  if (rest.startsWith("=") || rest.startsWith("!")) return { lookaround: true, next: openIndex + 3 };
  if (rest.startsWith("<=") || rest.startsWith("<!")) return { lookaround: true, next: openIndex + 4 };
  if (rest.startsWith("<")) {
    const close = source.indexOf(">", openIndex + 3);
    if (close < 0) return undefined;
    return { lookaround: false, next: close + 1 };
  }
  const modMatch = /^[ims]*-?[ims]*:/.exec(rest);
  if (modMatch !== null) {
    return { lookaround: false, next: openIndex + 2 + modMatch[0].length };
  }
  return undefined;
}

interface GroupFrame {
  hasVariableRepeat: boolean;
  hasAlternation: boolean;
  hasLookaround: boolean;
  readonly isLookaround: boolean;
  fixedFactor: number;
  branchCanMatchEmpty: boolean;
  anyBranchCanMatchEmpty: boolean;
  leadingRepeats: CharSet | undefined;
  branchTrailingRepeats: CharSet | undefined;
  altTrailingRepeats: CharSet | undefined;
  optionalChain: number;
  allChars: CharSet;
}

function makeFrame(isLookaround: boolean): GroupFrame {
  return {
    hasVariableRepeat: false,
    hasAlternation: false,
    hasLookaround: isLookaround,
    isLookaround,
    fixedFactor: 1,
    branchCanMatchEmpty: true,
    anyBranchCanMatchEmpty: false,
    leadingRepeats: undefined,
    branchTrailingRepeats: undefined,
    altTrailingRepeats: undefined,
    optionalChain: 0,
    allChars: EMPTY_SET,
  };
}

function applyAtom(frame: GroupFrame, charSet: CharSet, q: ParsedQuantifier | undefined): boolean {
  if (q !== undefined && q.invalidBound) return false;
  frame.allChars = unionCharSet(frame.allChars, charSet);
  if (q === undefined) {
    frame.branchCanMatchEmpty = false;
    frame.branchTrailingRepeats = undefined;
    frame.optionalChain = 0;
    return true;
  }
  if (isVariableQuantifier(q)) {
    frame.hasVariableRepeat = true;
  } else if (q.max !== undefined && q.max > 1) {
    frame.fixedFactor = Math.max(frame.fixedFactor, q.max);
  }
  if (isWideVariableRepeat(q)) {
    if (charSetsOverlap(frame.branchTrailingRepeats, charSet)) return false;
    if (frame.branchCanMatchEmpty) {
      frame.leadingRepeats = mergeCharSet(frame.leadingRepeats, charSet);
    }
    if (q.min === 0) {
      frame.branchTrailingRepeats = mergeCharSet(frame.branchTrailingRepeats, charSet);
    } else {
      frame.branchTrailingRepeats = charSet;
      frame.branchCanMatchEmpty = false;
    }
    frame.optionalChain = 0;
    return true;
  }
  if (q.min === 0) {
    // Optional atom (`?`, `{0,1}`, `{0}`): does not clear trailing repeats.
    if (q.max === 1) {
      frame.optionalChain += 1;
      if (frame.optionalChain > MAX_CONSECUTIVE_OPTIONALS) return false;
    }
    return true;
  }
  // Exact fixed positive count (`{1}`, `{2}`, `{4}`): mandatory barrier with zero backtracking.
  frame.branchCanMatchEmpty = false;
  frame.branchTrailingRepeats = undefined;
  frame.optionalChain = 0;
  return true;
}

export function isSafeRegexSource(source: string): boolean {
  if (source.length > MAX_REGEX_CHARS) return false;
  const stack: GroupFrame[] = [makeFrame(false)];

  for (let i = 0; i < source.length; ) {
    const ch = source[i]!;
    const current = stack[stack.length - 1]!;

    if (ch === "\\") {
      const parsed = readEscape(source, i, false);
      if (parsed === undefined || parsed.kind === "backref") return false;
      if (parsed.kind === "assertion") {
        const q = readQuantifier(source, parsed.next);
        if (q !== undefined) return false;
        i = parsed.next;
        continue;
      }
      const q = readQuantifier(source, parsed.next);
      if (!applyAtom(current, parsed.charSet, q)) return false;
      i = q === undefined ? parsed.next : q.endIndex;
      continue;
    }

    if (ch === "[") {
      const parsed = readCharClass(source, i);
      if (parsed === undefined) return false;
      const q = readQuantifier(source, parsed.next);
      if (!applyAtom(current, parsed.charSet, q)) return false;
      i = q === undefined ? parsed.next : q.endIndex;
      continue;
    }

    if (ch === "(") {
      const header = readGroupHeader(source, i);
      if (header === undefined) return false;
      stack.push(makeFrame(header.lookaround));
      i = header.next;
      continue;
    }

    if (ch === "|") {
      current.hasAlternation = true;
      current.anyBranchCanMatchEmpty = current.anyBranchCanMatchEmpty || current.branchCanMatchEmpty;
      current.altTrailingRepeats = mergeCharSet(current.altTrailingRepeats, current.branchTrailingRepeats);
      current.branchCanMatchEmpty = true;
      current.branchTrailingRepeats = undefined;
      current.optionalChain = 0;
      i += 1;
      continue;
    }

    if (ch === ")") {
      if (stack.length <= 1) return false;
      const frame = stack.pop()!;
      const parent = stack[stack.length - 1]!;
      const q = readQuantifier(source, i + 1);
      if (q !== undefined && q.invalidBound) return false;

      const frameCanMatchEmpty = frame.isLookaround || frame.anyBranchCanMatchEmpty || frame.branchCanMatchEmpty;
      const frameTrailing = frame.isLookaround ? undefined : mergeCharSet(frame.altTrailingRepeats, frame.branchTrailingRepeats);
      const frameLeading = frame.isLookaround ? undefined : frame.leadingRepeats;

      if (q !== undefined && isMultiQuantifier(q)) {
        // Quantified group (> 1 or unbounded): reject nested variable repeats, alternations, lookarounds, or nullable bodies.
        if (frame.hasVariableRepeat || frame.hasAlternation || frame.hasLookaround || frameCanMatchEmpty) {
          return false;
        }
        if (q.max !== undefined && frame.fixedFactor * q.max > MAX_QUANTIFIER_BOUND) {
          return false;
        }
        if (isWideVariableRepeat(q)) {
          if (charSetsOverlap(parent.branchTrailingRepeats, frame.allChars)) return false;
          parent.hasVariableRepeat = true;
          if (parent.branchCanMatchEmpty) {
            parent.leadingRepeats = mergeCharSet(parent.leadingRepeats, frame.allChars);
          }
          if (q.min === 0) {
            parent.branchTrailingRepeats = mergeCharSet(parent.branchTrailingRepeats, frame.allChars);
          } else {
            parent.branchTrailingRepeats = frame.allChars;
            parent.branchCanMatchEmpty = false;
          }
          parent.optionalChain = 0;
        } else {
          // Fixed exact count `{n}` over deterministic non-empty body (e.g. `(\d{2}:){3}`).
          parent.fixedFactor = Math.max(parent.fixedFactor, frame.fixedFactor * (q.max ?? 1));
          parent.branchCanMatchEmpty = false;
          parent.branchTrailingRepeats = undefined;
          parent.optionalChain = 0;
        }
        parent.allChars = unionCharSet(parent.allChars, frame.allChars);
        i = q.endIndex;
        continue;
      }

      // Unquantified group or optional/zero-or-one group (`?`, `{0,1}`, `{1}`, `{0}`).
      if (q !== undefined && frame.isLookaround && isVariableQuantifier(q)) return false;
      if (frame.hasVariableRepeat || (q !== undefined && isVariableQuantifier(q))) {
        parent.hasVariableRepeat = true;
      }
      if (frame.hasAlternation) parent.hasAlternation = true;
      if (frame.hasLookaround) parent.hasLookaround = true;
      if (!frame.isLookaround) {
        if (charSetsOverlap(parent.branchTrailingRepeats, frameLeading)) return false;
        if (parent.branchCanMatchEmpty) {
          parent.leadingRepeats = mergeCharSet(parent.leadingRepeats, frameLeading);
        }
        const effectiveNullable = frameCanMatchEmpty || (q !== undefined && q.min === 0);
        if (effectiveNullable) {
          parent.branchTrailingRepeats = mergeCharSet(parent.branchTrailingRepeats, frameTrailing);
          if (q !== undefined && q.max === 1) {
            parent.optionalChain += 1;
            if (parent.optionalChain > MAX_CONSECUTIVE_OPTIONALS) return false;
          }
        } else {
          parent.branchTrailingRepeats = frameTrailing;
          parent.branchCanMatchEmpty = false;
          parent.optionalChain = 0;
        }
        parent.fixedFactor = Math.max(parent.fixedFactor, frame.fixedFactor);
        parent.allChars = unionCharSet(parent.allChars, frame.allChars);
      }
      i = q === undefined ? i + 1 : q.endIndex;
      continue;
    }

    if (ch === "^" || ch === "$") {
      const q = readQuantifier(source, i + 1);
      if (q !== undefined) return false;
      i += 1;
      continue;
    }

    if (ch === "*" || ch === "+" || ch === "?") {
      // Bare quantifier without a preceding atom is invalid syntax.
      return false;
    }

    const atomSet = ch === "." ? DOT_SET : charSetOfCode(ch.charCodeAt(0));
    const q = readQuantifier(source, i + 1);
    if (!applyAtom(current, atomSet, q)) return false;
    i = q === undefined ? i + 1 : q.endIndex;
  }

  return stack.length === 1;
}
