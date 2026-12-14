import { createPrologueError } from "../../kernel/core/index.js";
import type { SkillManifest } from "./definition.js";

/** Declarations only. The App assigns an installation identity, grants and resources. */
export type SkillMetadata = Partial<Pick<SkillManifest,
  "id" | "summary" | "description" | "tools" | "humanInvocable" | "whenToUse" | "whenNotToUse" |
  "appliesTo" | "argumentHint" | "nativeOnlyReason" | "connectorCategories"
>>;

const fields = new Map<string, keyof SkillMetadata>([
  ["name", "id"], ["summary", "summary"], ["description", "description"],
  ["when_to_use", "whenToUse"], ["when_not_to_use", "whenNotToUse"], ["applies_to", "appliesTo"],
  ["tools", "tools"], ["user_invocable", "humanInvocable"], ["argument_hint", "argumentHint"],
  ["native_only_reason", "nativeOnlyReason"], ["connector_categories", "connectorCategories"],
]);

function invalid(): never {
  throw createPrologueError("SKILL_MANIFEST_INVALID", "That SKILL.md header has a duplicate, malformed or unsupported declaration.");
}

/** Plain prose is literal, including inline '#'. Identifiers and flags can have comments. */
function scalar(source: string, prose: boolean): string {
  const text = source.trim();
  if (!text || /^[|>{&*!#[\]]/.test(text)) invalid();
  if (text.startsWith('"')) {
    const quoted = /^"(?:[^"\\]|\\.)*"(?=\s*(?:#.*)?$)/u.exec(text)?.[0];
    if (!quoted) invalid();
    try { return JSON.parse(quoted); } catch { invalid(); }
  }
  if (text.startsWith("'")) {
    const quoted = /^'((?:[^']|'')*)'\s*(?:#.*)?$/u.exec(text)?.[1];
    if (quoted === undefined) invalid();
    return quoted.replaceAll("''", "'");
  }
  return prose ? text : text.replace(/\s+#.*$/u, "").trim();
}

function list(source: string, prose: boolean): string[] {
  if (!source.startsWith("[")) return [scalar(source, prose)];
  const result: string[] = [];
  // Match one complete item at a time. Commas inside quotes are data.
  const item = /\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^'",[\]\s][^,[\]]*)\s*([,\]])/uy;
  let offset = 1;
  if (/^\[\s*\]\s*(?:#.*)?$/.test(source)) return result;
  for (;;) {
    item.lastIndex = offset;
    const found = item.exec(source);
    if (!found) invalid();
    result.push(scalar(found[1]!, prose));
    offset = item.lastIndex;
    if (found[2] === "]") {
      if (!/^\s*(?:#.*)?$/u.test(source.slice(offset))) invalid();
      return result;
    }
  }
}

/**
 * Read only the flat declaration vocabulary. No tags, aliases, includes or execution.
 * Nested extensions stay opaque. Keep everything after the closing line byte-for-byte.
 */
export function parseSkillMarkdown(markdown: string): { readonly metadata: SkillMetadata; readonly body: string } {
  const opening = /^\uFEFF?---[ \t]*\r?\n/u.exec(markdown);
  if (!opening) return { metadata: {}, body: markdown };
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gmu;
  closing.lastIndex = opening[0].length;
  const end = closing.exec(markdown);
  if (!end) invalid();
  const header = markdown.slice(opening[0].length, end.index).split(/\r?\n/u);
  const metadata: { -readonly [K in keyof SkillMetadata]: SkillMetadata[K] } = {};
  let extension = false;
  for (const line of header) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (/^\s/u.test(line)) {
      if (extension) continue;
      invalid();
    }
    const pair = /^([\w-]+):(?:[ \t]+(.*))?$/u.exec(line);
    if (!pair) invalid();
    const key = pair[1]!;
    const field = fields.get(key);
    extension = !field && !pair[2]?.trim();
    if (!field) {
      if (fields.has(key.replaceAll("-", "_"))) invalid();
      continue;
    }
    if (Object.hasOwn(metadata, field)) invalid();
    const raw = pair[2]?.trim() ?? "";
    switch (field) {
      case "tools": case "connectorCategories": case "appliesTo": case "whenToUse": case "whenNotToUse": {
        const values = list(raw, field === "whenToUse" || field === "whenNotToUse");
        if (values.some(value => !value.trim())) invalid();
        metadata[field] = values;
        break;
      }
      case "humanInvocable": {
        const flag = raw.replace(/\s+#.*$/u, "").trim();
        if (flag !== "true" && flag !== "false") invalid();
        metadata[field] = flag === "true";
        break;
      }
      default: {
        const value = scalar(raw, field !== "id");
        if (!value.trim()) invalid();
        metadata[field] = value;
      }
    }
  }
  return { metadata, body: markdown.slice(closing.lastIndex) };
}
