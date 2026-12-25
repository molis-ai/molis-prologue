/**
 * What a secret token of a known vendor looks like: the one list, for this SDK and for an App that redacts text of its own.
 *
 * `body` is a regular expression without anchors or flags. Match it between word boundaries (`\\b(?:body)\\b`), one shape at a time
 * and in this order. Shapes only: a private key block, a `Bearer` header, a JWT or a `password=` pair is told by its surroundings, not by this list.
 *
 * Wide on purpose: it hides text, and hiding a word too many costs less than showing a key. What stops a write is
 * `HARD_SECRET_PATTERNS` (workspace), narrower because a false hit there blocks real work.
 */
export interface SecretTokenShape {
  readonly label: string;
  readonly body: string;
}

const shape = (label: string, body: string): SecretTokenShape => Object.freeze({ label, body });

export const SECRET_TOKEN_SHAPES: readonly SecretTokenShape[] = Object.freeze([
  // First: it takes in more characters than the ones it may be joined to.
  shape("API_TOKEN", String.raw`(?:sk|pk|rk|tvly)-[A-Za-z0-9._-]{8,}`),
  shape("GITHUB_PAT", String.raw`github_pat_[A-Za-z0-9_]{20,}`),
  shape("GITHUB_TOKEN", String.raw`gh[opusr]_[A-Za-z0-9_]{16,}`),
  shape("HUGGINGFACE_TOKEN", String.raw`hf_[A-Za-z0-9]{16,}`),
  shape("SLACK_TOKEN", String.raw`xox[abprs]-[A-Za-z0-9-]{8,}`),
  shape("GOOGLE_OAUTH_TOKEN", String.raw`ya29\.[A-Za-z0-9._-]{20,}`),
  shape("GOOGLE_API_KEY", String.raw`AIza[0-9A-Za-z_-]{20,}`),
  shape("AWS_ACCESS_KEY_ID", String.raw`(?:AKIA|ASIA)[0-9A-Z]{16}`),
  shape("STRIPE_LIVE_KEY", String.raw`[srp]k_live_[0-9A-Za-z]{20,}`),
  shape("NPM_TOKEN", String.raw`npm_[A-Za-z0-9]{20,}`),
  shape("NOTION_SECRET", String.raw`secret_[A-Za-z0-9]{43}`),
  shape("API_KEY_HEX", String.raw`key-[0-9a-f]{32}`),
]);
