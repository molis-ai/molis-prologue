/**
 * **这台 Runtime 认得的凭据名。** 只有标签（名字）和引用，**没有一个字节的密钥**（底线 #1）。
 *
 * Skill 的 `needsCredentials` 写的是名字（`github`、`jira`……）。凭据的明文只在 Host 里；JS 这一侧经
 * `runtime.credentials` 写、换、查、毁的每一把，Host 都回一份快照（引用、标签、状态），这里按引用记下标签。
 * 要用的时候**再问 Host 一次**（`inspectCredential`）：名字对得上、Host 说 `ready` 的才算配好了——记的是旧状态，
 * 答的是 Host 现在的状态。
 *
 * 标签以写、换时 Host 回的快照为准。`inspect` 回的标签是调用方自己传进去的那个（Host 照回），所以它**只补认不得的**
 * 引用、不改已经记下的标签——否则随手一次 `inspect(ref, "github")` 就能把别的一把钥匙改名成 `github`。
 *
 * 不拥有：明文、钥匙串本身、出网时取值（那在 Host）。重启之后 App 对自己存着的引用调一次
 * `runtime.credentials.inspect`（或再写一次），这里就又认得它们。
 */

import type { ExactRef } from "../../kernel/core/index.js";
import type { CredentialSnapshot, PrologueHost } from "../../host/core/index.js";

export interface CredentialNames {
  /** 写、换时 Host 回的快照：记下（或更新）这把的标签。 */
  note(snapshot: CredentialSnapshot): void;
  /** `inspect` 回的快照：这把还不认得才记下；已经记下的标签不改。 */
  learn(snapshot: CredentialSnapshot): void;
  /** 这把毁了：不再认得它。 */
  forget(ref: ExactRef<"credential">): void;
  /** 这几个名字里，Host 现在说 `ready` 的那几个。问不到的（Host 报错）按没配好算。 */
  ready(names: readonly string[]): Promise<readonly string[]>;
}

export function createCredentialNames(host: Pick<PrologueHost, "inspectCredential">): CredentialNames {
  const byRef = new Map<string, { readonly ref: ExactRef<"credential">; readonly label: string }>();
  return {
    note(snapshot) {
      byRef.set(snapshot.ref.id, { ref: snapshot.ref, label: snapshot.label });
    },
    learn(snapshot) {
      if (!byRef.has(snapshot.ref.id)) byRef.set(snapshot.ref.id, { ref: snapshot.ref, label: snapshot.label });
    },
    forget(ref) {
      byRef.delete(ref.id);
    },
    async ready(names) {
      const wanted = new Set(names);
      const ok = new Set<string>();
      for (const held of [...byRef.values()].filter((one) => wanted.has(one.label))) {
        if (ok.has(held.label)) continue;
        try {
          const now = await host.inspectCredential({ ref: held.ref, label: held.label });
          if (now.state === "ready") ok.add(held.label);
        } catch {
          // Host 答不上这一把：按没配好算，交给准备阶段照实说「先配好」。
        }
      }
      return [...ok];
    },
  };
}
