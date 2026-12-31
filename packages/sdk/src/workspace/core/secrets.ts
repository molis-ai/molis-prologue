import { parsePattern, checkScan, createPrologueError, type PatternExecutor } from "../../kernel/core/index.js";

/**
 * 写前扫密钥：把 Key 写进仓库的那一笔，在提案之前就停。
 *
 * **只认高精度的形状**，不做 `password = …` 一类的泛匹配：泛匹配会把
 * `password = "changeme"` 和一份文档里的示例一起拦下来，误拦一次，
 * 模型下一次就学会绕。要泛匹配的 App 自己按项目加进
 * `config.workspace.secretPatterns`。
 *
 * 这份名单**配不掉、关不掉**——路径那一侧的硬敏感名单是同一条立场。
 */
export interface SecretPattern {
  /** 进错误消息的那个名字。**不进内容。** */
  readonly kind: string;
  readonly pattern: RegExp;
}

export const HARD_SECRET_PATTERNS: readonly SecretPattern[] = Object.freeze([
  // PEM 私钥块头：RSA / EC / OPENSSH / ENCRYPTED / PGP … PRIVATE KEY [BLOCK]。
  { kind: "private-key-block", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY[A-Z ]*-----/ },
  { kind: "aws-access-key-id", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: "github-token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/ },
  { kind: "slack-token", pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  // OpenAI / Anthropic 的真钥匙都带厂商前缀（`sk-proj-` / `sk-ant-` / `sk-svcacct-` / `sk-admin-`），
  // 旧版 OpenAI 钥匙中段带 `T3BlbkFJ`。**不认泛 `sk-…`**：`sk-1`、`sk-live-…` 一类标签、
  // 测试夹具和文档示例都长这样，误拦一次，模型下一次就学会绕。
  {
    kind: "openai-style-key",
    pattern: /\bsk-(?:(?:proj|ant|svcacct|admin)-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20})\b/,
  },
  // DeepSeek 一类的钥匙没有厂商前缀，但形状固定：`sk-` 后面正好 32 位小写字母和数字，两样都有，前后都不接着别的词。
  // 仍会错拦的：别的东西刚好叫 `sk-` 加 32 位摘要，比如斯洛伐克语资源的带摘要文件名。
  { kind: "sk-32-key", pattern: /(?<![\w-])sk-(?=[a-z]*[0-9])(?=[0-9]*[a-z])[0-9a-z]{32}(?![\w-])/ },
  { kind: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  // 只认生产钥匙 `sk_live_` / `rk_live_`；`sk_test_` / `rk_test_` 是 Stripe 公开发给开发的测试钥匙。
  { kind: "stripe-key", pattern: /\b[sr]k_live_[0-9A-Za-z]{20,}\b/ },
]);

/** 扫中的那一处。**只有种类和行号**，没有内容——错误里不能把密钥再抄一遍。 */
export interface SecretFinding {
  readonly kind: string;
  /** 目标正文里的行号，从 1 起。 */
  readonly line: number;
}

export interface SecretScanner {
  /** 这台 Runtime 会拦哪几类。内置的在前，App 配的在后。 */
  readonly signal?: AbortSignal;
  readonly kinds: readonly string[];
  /**
   * 只扫**这一笔新加的行**：基础里没有、目标里有的。
   *
   * 扫整份目标会让一份本来就带着占位密钥的文件改不了任何一行；判据是
   * 「这一笔把什么写进去了」。一行原封不动留着的旧密钥不是这一笔的事，
   * 把它改成另一把才是。
   */
  findInAddedLines(baseText: string, nextText: string, signal: AbortSignal): Promise<SecretFinding | undefined>;
}

/** Validate when assembled, start a worker only if a patch has new lines and extra rules. */
export function createSecretScanner(extraPatterns: readonly string[] = [], executor?: PatternExecutor): SecretScanner {
  const sources = [...extraPatterns];
  sources.forEach(source => parsePattern(source));
  const extra = sources.map((_, index) => `configured-${index + 1}`);
  return Object.freeze({
    ...(executor && { signal: executor.signal }),
    kinds: Object.freeze([...HARD_SECRET_PATTERNS.map(one => one.kind), ...extra]),
    async findInAddedLines(baseText: string, nextText: string, signal: AbortSignal): Promise<SecretFinding | undefined> {
      const active = signal;
      checkScan(active);
      const baseLines = new Set(baseText.split("\n"));
      const lines = nextText.split("\n");
      const added: number[] = [];
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? "";
        if (baseLines.has(line)) continue;
        for (const one of HARD_SECRET_PATTERNS) {
          if (one.pattern.test(line)) return { kind: one.kind, line: index + 1 };
        }
        if (sources.length) added.push(index);
      }
      if (!added.length) return undefined;
      if (!executor) throw createPrologueError("TOOL_UNAVAILABLE", "The configured workspace scan is unavailable.");
      const pattern = executor.open(sources, active);
      try {
        const [first] = await pattern.match(added.map(i => lines[i]).join("\n"), 1, 0);
        if (first) return { kind: extra[first.pattern]!, line: added[first.line - 1]! + 1 };
        return undefined;
      } finally {
        await pattern.close();
        checkScan(active);
      }
    },
  });
}
