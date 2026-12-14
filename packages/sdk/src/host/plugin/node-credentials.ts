/**
 * 钥匙串里那几把：只写、替换、销毁、查状态。**没有读回明文的口。**
 *
 * 拥有：凭据表和发号器。不拥有：怎么用——出网时由 `NodeNetwork` 在签发一次性许可的那一刻取走值
 * （`get` 只在 Host 内部给出网用，不经 `PrologueHost`）。
 *
 * 普通凭据留在进程内存中，OAuth 成对保存在 Host 私有加密库，不是系统钥匙串；它的安全等级照实写在握手能力表里。
 */

import type { NodeCredentialPairs } from "./node-credential-pairs.js";
import { createPrologueError, mintRef, takeSecretBytes, zeroize } from "../../kernel/core/index.js";
import type {
  CredentialReplaceInput,
  CredentialSnapshot,
  CredentialWriteInput,
  PrologueHost,
} from "../core/index.js";

/**
 * 判断一把凭据是否属于 MCP 通道（`HS-20` 通道隔离）。
 *
 * MCP OAuth 写出的凭据标签以 `mcp-oauth:` 开头；App 手动写入的 MCP 令牌使用 `mcp` / `mcp:` / `mcp-` / `mcp/` / `mcp_` 前缀。
 * 模型凭据与 MCP 凭据分槽，绝不跨通道混用。
 */
export function isMcpCredentialLabel(label: string): boolean {
  const lower = label.trim().toLowerCase();
  return (
    lower === "mcp" ||
    lower.startsWith("mcp:") ||
    lower.startsWith("mcp-") ||
    lower.startsWith("mcp/") ||
    lower.startsWith("mcp_")
  );
}

export class NodeCredentials {
  constructor(private readonly pairs?: NodeCredentialPairs) {}

  /**
   * 钥匙串里那几把。
   *
   * `version` 是给 CAS 用的：**没有版本就说不出「我要换的是我刚读到的
   * 那一份」**，两个并发的轮换会互相盖掉而且谁都不知道。
   */
  private readonly credentials = new Map<string, { secret: string; label: string; version: number }>();
  /**
   * 发号器。**不能用 `credentials.size + 1`**——删掉一把之后 size 会退回去，
   * 下一把新钥匙的 id 就会撞上一把还活着的钥匙，把它悄悄盖掉。
   */
  private nextCredential = 1;

  async write(input: CredentialWriteInput): Promise<CredentialSnapshot> {
    return this.writeNow(input);
  }

  /** The same write-only entry, synchronous for Host assembly (environment credentials). */
  writeNow(input: CredentialWriteInput): CredentialSnapshot {
    if (input.label.length < 1) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Credential label is required.");
    }
    const bytes = takeSecretBytes(input.secret);
    try {
      const key = new TextDecoder().decode(bytes);
      /*
       * 空字节在**写新的**这条路上是错误。
       *
       * 上一版这里当成「清除」：它 mint 一个全新的引用、删一个根本不
       * 存在的 id，然后回一个 `missing`——**原来那把钥匙一点没动**。
       * 测试只断言返回的 state 是 missing，所以一直是绿的。
       * 清除必须说清楚清哪一把，所以它归 `replaceCredential`。
       */
      if (key.length < 1) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "An empty secret cannot create a credential; clear an existing one with replaceCredential.",
        );
      }
      const id = `cred-${this.nextCredential}`;
      this.nextCredential += 1;
      this.credentials.set(id, { secret: key, label: input.label, version: 1 });
      return { ref: mintRef("credential", id), label: input.label, state: "ready", version: 1 };
    } finally {
      zeroize(bytes);
    }
  }

  async replace(input: CredentialReplaceInput): Promise<CredentialSnapshot> {
    const id = input.ref.id;
    /*
     * 「同一把钥匙的替换必须串行」在这里是**结构上成立**的，不靠队列。
     *
     * 下面这段读—校验—写中间**没有 await**，而 JavaScript 是单线程的，
     * 所以两次并发替换不可能交错。我一开始加了一个按引用排队的 Promise
     * 链，然后做变异测试发现：**把它整个删掉，测试照样全绿**——它一点
     * 作用都没有。按 §6.1「删掉也不影响当前用户结果，就不要加」，删了。
     *
     * 真正需要锁的是 Rust 那侧：那里的钥匙串写入是真的会让出去的，
     * 所以 `credential_replace` 拿的是 `credential_write` 那把互斥锁。
     * **谁在保证这条性质，要说得出来**，不能靠一段看起来像在排队的代码。
     */
    const run = (async () => {
      if (this.pairs && id.startsWith("oauth-")) {
        const bytes = takeSecretBytes(input.secret);
        try {
          if (bytes.length) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Rotate this pair through its OAuth connection.");
          const pair = await this.pairs.access(id);
          if (!pair) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Unknown credential.");
          await this.pairs.destroy(input.ref, input.expectedVersion ?? pair.version);
          return { ref: input.ref, state: "missing" as const, label: pair.label, version: pair.version + 1 };
        } finally { zeroize(bytes); }
      }
      const held = this.credentials.get(id);
      if (held === undefined) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Unknown credential.");
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== held.version) {
        // CAS 对不上：**一个字节都不换**，让调用方重新读了再来。
        throw createPrologueError(
          "STORAGE_CONFLICT",
          `That credential moved on: expected version ${input.expectedVersion}, found ${held.version}.`,
        );
      }
      const bytes = takeSecretBytes(input.secret);
      try {
        const key = new TextDecoder().decode(bytes);
        const version = held.version + 1;
        if (key.length < 1) {
          // 空字节就是清除这一把。**引用还在，状态变 missing。**
          this.credentials.delete(id);
          return { ref: input.ref, label: held.label, state: "missing" as const, version };
        }
        this.credentials.set(id, { secret: key, label: held.label, version });
        return { ref: input.ref, label: held.label, state: "ready" as const, version };
      } finally {
        zeroize(bytes);
      }
    })();
    return run;
  }

  async destroy(
    input: Parameters<PrologueHost["deleteCredential"]>[0],
  ): Promise<{ ref: typeof input.ref; destroyed: true }> {
    // 删掉就是删掉。**已经签发的许可不受影响**——它们握着自己那一份。
    if (input.ref.id.startsWith("oauth-")) await this.pairs?.destroy(input.ref);
    this.credentials.delete(input.ref.id);
    return { ref: input.ref, destroyed: true as const };
  }

  async list(): Promise<readonly CredentialSnapshot[]> {
    const rows: CredentialSnapshot[] = Array.from(this.credentials, ([id, { label, version }]) => ({
      ref: mintRef("credential", id), label, state: "ready" as const, version,
    }));
    if (this.pairs) for (const pair of await this.pairs.list()) rows.push(pair);
    return rows;
  }

  async inspect(
    input: Parameters<PrologueHost["inspectCredential"]>[0],
  ): Promise<CredentialSnapshot> {
    const held = await this.get(input.ref.id);
    return { ref: input.ref, label: input.label, state: held ? "ready" : "missing", version: held?.version ?? 0 };
  }

  /** Host-only access when issuing a network permit. */
  async get(id: string) {
    if (id.startsWith("oauth-")) return this.pairs?.access(id);
    return this.credentials.get(id);
  }
}
