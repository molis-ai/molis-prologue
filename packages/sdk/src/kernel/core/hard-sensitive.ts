/**
 * 硬敏感路径的判据。住在 kernel：`context` 的忽略规则、`effect-policy` 的硬拒绝表、Host 按真实路径的复核
 * （`C-03`）用同一份，不各抄一份名单。Tauri Host 在 `crates/prologue-host-tauri/src/workspace.rs` 有同一条规则的
 * Rust 版，两边对账。
 */

/**
 * 硬敏感路径。**即使被误写进允许名单也不进默认集合**——
 * 一份写错的配置不该让真实 `.env` 或私钥进模型上下文。
 *
 * **只收真东西**：真实 `.env`、`.env.<环境>` 与任何以 `.env` 结尾的文件
 * （`prod.env`）、SSH 和云服务凭据目录、`.npmrc`（按路径分不出里面有没有
 * `_authToken`，按带凭据处理）、私钥文件（`id_rsa` / `id_ed25519` /
 * `id_ecdsa` / `id_dsa` 本体）、登录凭据文件（`.netrc`、`.git-credentials`、
 * `.pypirc`、`.pgpass`）、`.pem`（按路径分不出是不是私钥，默认按私钥处理）、
 * `.p12` / `.pfx` 证书包。
 * 模板（`.env.example` / `.env.sample` / `.env.template`）、`.pub` 公钥、
 * 公认的公开证书名（`cert.pem`、`ca.pem`、`*cacert.pem`、`chain.pem`、`fullchain.pem`、
 * 名字带 `pub` 的）、名字里带 `credentials` 的源码目录都是项目正常要读要改的
 * 文件，不在此列。
 */
export const HARD_SENSITIVE = [
  ".env",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  ".pypirc",
  ".pgpass",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  ".pem",
  ".p12",
  ".pfx",
  ".aws",
  ".ssh",
  ".config/gcloud",
  ".azure",
  ".gnupg",
  ".vault-token",
  ".terraform.d",
  ".config/git/credentials",
  ".cargo/credentials",
  ".cargo/credentials.toml",
] as const;

// 多段路径只匹配连续的完整路径段，不能把所有 gcloud 或 credentials 源码目录都藏起来。
const NESTED_PATHS = HARD_SENSITIVE.filter((name) => name.includes("/")).map((name) => `/${name}/`);
const EXACT_NAMES = new Set<string>(HARD_SENSITIVE);

/** `.env` 的模板后缀。它们是写给人看的样例，不带真值。 */
const ENV_TEMPLATE_SUFFIXES = [".example", ".sample", ".template"] as const;

/** 公认只装公开证书的 `.pem` 名字。其余 `.pem` 一律按私钥处理。 */
const PUBLIC_PEM_NAMES = ["cert.pem", "ca.pem", "chain.pem", "fullchain.pem"] as const;

function pathSegments(relativePath: string): readonly string[] {
  return relativePath
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
}

function sensitiveName(part: string): boolean {
  if (part.startsWith(".env.")) {
    return !ENV_TEMPLATE_SUFFIXES.some((suffix) => part.endsWith(suffix));
  }
  if (part.endsWith(".pem")) {
    // `cacert.pem` 是公开 CA 证书包（Python certifi、curl）；解到临时目录时前面会带随机字符。
    return !PUBLIC_PEM_NAMES.some((name) => part === name) && !part.includes("pub") && !part.endsWith("cacert.pem");
  }
  return EXACT_NAMES.has(part) || part.endsWith(".env") || part.endsWith(".p12") || part.endsWith(".pfx");
}

/** 这条路径有没有一段撞在硬敏感名单上。 */
export function hitsHardSensitive(relativePath: string): boolean {
  const lower = relativePath.toLowerCase();
  if (!lower.includes("/") && !lower.includes("\\")) return sensitiveName(lower.trim());
  const parts = pathSegments(lower);
  const path = `/${parts.join("/")}/`;
  return NESTED_PATHS.some((name) => path.includes(name)) || parts.some(sensitiveName);
}
