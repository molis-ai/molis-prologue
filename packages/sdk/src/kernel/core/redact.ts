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
  // Stripe live keys, Notion integration secrets, Mailgun API keys.
  /\b(?:[sr]k_live_[0-9A-Za-z]{20,}|secret_[A-Za-z0-9]{43}|key-[0-9a-f]{32})\b/g,
];

const URL_CREDENTIALS_RE = /\b([a-z][a-z0-9+.-]*:\/\/)(?!\[redacted)[^/\s:@]+:[^/\s@]+@/gi;

/**
 * The one definition of a "real local absolute path", shared by session export, memory export and audit.
 *
 * - `file:///…` and editor links that open a local file (`vscode://file/…`), anywhere.
 * - An absolute path under a home, system or workspace root (`/Users`, `/home`, `/root`, `/tmp`, `/var`,
 *   `/etc`, `/opt`, `/srv`, `/workspace`, `/usr`, …), a Windows drive path (`C:\…`) or a UNC path (`\\host\…`),
 *   but only where a path can start: the start of the text, after whitespace, a quote, `=`, `(`, `,`, `;`, `<`,
 *   `[`, `{`, or after `key:`.
 *
 * The leading boundary is what keeps URL paths alive: in `https://x.dev/home/feed` the `/home` follows a host
 * name, not a boundary. Relative paths (`src/app`, `CI/CD/release`) and API routes (`/api/v1/users`) are
 * ordinary text and survive.
 */
const SYSTEM_RAW_PATH_RE = new RegExp(
  String.raw`(?:file:\/\/|\b[a-z][a-z0-9+.-]*:\/\/file)\/[^\s"'` + "`" + String.raw`)\]>]*` +
  String.raw`|(?:^|(?<=[\s"'` + "`" + String.raw`=(,;<\[{])|(?<=[A-Za-z0-9_]:))` +
  String.raw`(?:\/(?:Users|home|var|etc|private|tmp|opt|root|Volumes|Library|mnt|srv|workspace|proc|sys|Applications|System|usr|bin|sbin)\/` +
  String.raw`|[A-Za-z]:\\|\\\\[A-Za-z0-9._-]+\\)[^\s"'` + "`" + String.raw`)\]>]*`,
  "g",
);

const SCHEME_PREFIX_RE = /^(?:Bearer|Basic)\s+/i;
const WHITESPACE_SPLIT_RE = /\s+/;

export function redactSecrets(
  text: string,
  replacement = "[redacted]",
  options?: {
    readonly keepSchemePrefix?: boolean;
  },
): { readonly text: string; readonly count: number } {
  let out = text;
  let count = 0;

  URL_CREDENTIALS_RE.lastIndex = 0;
  out = out.replace(URL_CREDENTIALS_RE, (_hit, scheme: string) => {
    count += 1;
    return `${scheme}${replacement}@`;
  });

  for (const re of SECRET_REGEXES) {
    re.lastIndex = 0;
    out = out.replace(re, (hit) => {
      count += 1;
      if (options?.keepSchemePrefix === true && SCHEME_PREFIX_RE.test(hit)) {
        const scheme = hit.split(WHITESPACE_SPLIT_RE, 1)[0]!;
        return `${scheme} ${replacement}`;
      }
      return replacement;
    });
  }

  return { text: out, count };
}

export function redactRawPaths(
  text: string,
  replacement = "[redacted-path]",
): { readonly text: string; readonly count: number } {
  let count = 0;
  SYSTEM_RAW_PATH_RE.lastIndex = 0;
  const out = text.replace(SYSTEM_RAW_PATH_RE, () => {
    count += 1;
    return replacement;
  });
  return { text: out, count };
}

export function hasSecretLike(text: string): boolean {
  return redactSecrets(text).count > 0;
}

export function hasRawPath(text: string): boolean {
  return redactRawPaths(text).count > 0;
}

export function redactPublicText(text: string): string {
  const withoutSecrets = redactSecrets(text, "[redacted]", { keepSchemePrefix: true }).text;
  return redactRawPaths(withoutSecrets, "[redacted-path]").text;
}
