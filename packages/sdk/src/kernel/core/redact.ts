/**
 * Shared secret and raw-filesystem-path redaction helpers for internal SDK modules.
 *
 * All regexes are statelessly applied (never calling `.test()` on a shared `/g` regex)
 * so concurrent or sequential calls cannot suffer `lastIndex` drift.
 */

const SECRET_REGEXES: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b(?:Bearer|Basic)\s+(?!\[redacted)[A-Za-z0-9._+/=-]{6,}/gi,
  /\b(?:sk-proj|sk-ant|sk|pk|rk|tvly)-[A-Za-z0-9._-]{8,}\b/g,
  /\b(?:github_pat_[A-Za-z0-9_]{20,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}|hf_[A-Za-z0-9]{16,}|xox[abprs]-[A-Za-z0-9-]{8,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,})\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

const URL_CREDENTIALS_RE = /\b([a-z][a-z0-9+.-]*:\/\/)(?!\[redacted)[^/\s:@]+:[^/\s@]+@/gi;
const GENERIC_SECRET_HINT_RE = /\b(?:api|key|token|bearer|secret)[-_][A-Za-z0-9_-]{8,}\b/gi;

const SYSTEM_RAW_PATH_RE =
  /file:\/\/\/[^\s"'`)\]>]*|(?:\/(?:Users|home|var|etc|private|tmp|opt|root|Volumes|Library|mnt|srv|proc|sys|Applications|System|usr|bin|sbin)\/[^\s"'`)\]>]*|(?:[A-Za-z]:\\|\\\\[A-Za-z0-9._-]+\\)[^\s"'`)\]>]*)/g;

/** Broad multi-segment Unix path match used by memory export to catch non-standard roots too. */
const BROAD_UNIX_PATH_RE = /(^|[\s"'`=(])(?:\/[A-Za-z0-9._-]+){2,}\/?/g;

export function redactSecrets(
  text: string,
  replacement = "[redacted]",
  options?: { readonly includeGenericHints?: boolean; readonly keepSchemePrefix?: boolean },
): { readonly text: string; readonly count: number } {
  let out = text;
  let count = 0;

  out = out.replace(URL_CREDENTIALS_RE, (_hit, scheme: string) => {
    count += 1;
    return `${scheme}${replacement}@`;
  });

  for (const source of SECRET_REGEXES) {
    const re = new RegExp(source.source, source.flags);
    out = out.replace(re, (hit) => {
      count += 1;
      if (options?.keepSchemePrefix === true && /^(?:Bearer|Basic)\s+/i.test(hit)) {
        const scheme = hit.split(/\s+/, 1)[0]!;
        return `${scheme} ${replacement}`;
      }
      return replacement;
    });
  }

  if (options?.includeGenericHints === true) {
    const re = new RegExp(GENERIC_SECRET_HINT_RE.source, GENERIC_SECRET_HINT_RE.flags);
    out = out.replace(re, () => {
      count += 1;
      return replacement;
    });
  }

  return { text: out, count };
}

export function redactRawPaths(
  text: string,
  replacement = "[redacted-path]",
  options?: { readonly includeAnyMultiSegmentUnix?: boolean },
): { readonly text: string; readonly count: number } {
  let count = 0;
  let out = text.replace(new RegExp(SYSTEM_RAW_PATH_RE.source, SYSTEM_RAW_PATH_RE.flags), () => {
    count += 1;
    return replacement;
  });
  if (options?.includeAnyMultiSegmentUnix === true) {
    out = out.replace(new RegExp(BROAD_UNIX_PATH_RE.source, BROAD_UNIX_PATH_RE.flags), (_hit, lead: string) => {
      count += 1;
      return `${lead}${replacement}`;
    });
  }
  return { text: out, count };
}

export function hasSecretLike(
  text: string,
  options?: { readonly includeGenericHints?: boolean },
): boolean {
  return redactSecrets(text, "[redacted]", options).count > 0;
}

export function hasRawPath(text: string): boolean {
  return redactRawPaths(text).count > 0;
}

export function redactPublicText(text: string): string {
  const withoutSecrets = redactSecrets(text, "[redacted]", { keepSchemePrefix: true }).text;
  return redactRawPaths(withoutSecrets, "[redacted-path]").text;
}
