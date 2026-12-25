/**
 * Node Host 子入口。
 *
 * **单独一个入口，不进根入口。** 它 `import "node:fs"`——放在根入口里，
 * 任何一个 WebView 消费者的包都会被拖进 Node 内建模块：既是死重量，
 * 也会在打包时冒出一堆「已 externalize」的警告，让人以为哪里配错了。
 *
 * 这正是 §3.7 那一刀里「插件可装配」的意思：换 Host 是换实现，
 * 而不是让每个消费者都替所有 Host 付代价。
 */
export {
  createNodeHost,
  type CommandDispatchContext,
  type CommandDispatchGuard,
  type NodeHost,
  type NodeHostOptions,
} from "./host/plugin/node.js";

/**
 * MCP OAuth 在 Node 上的口：回环回调、换 / 刷令牌直接进 Host 凭证入口。令牌明文不出这一层。
 * 交给 `createMcpAuthStore` 用。
 */
import { nodeCredentialPairs, type NodeHost } from "./host/plugin/node.js";
import { nodeMcpAuth, type NodeMcpAuthOptions } from "./mcp/plugin/oauth-node.js";
import type { McpAuthPort } from "./mcp/api/index.js";
export type { NodeMcpAuthOptions };

export function createNodeMcpAuthPort(host: NodeHost, now: () => number, options: NodeMcpAuthOptions = {}): McpAuthPort {
  return nodeMcpAuth(nodeCredentialPairs(host), host, now, options);
}

/**
 * The App's own local programs (Git, a language server) end with this process too when it is killed outright, as this Host's
 * commands do: the same one watcher. Name a group once it runs, and forget it once it has ended.
 */
export { endGroupWithHost as endWithHost, forgetGroup } from "./host/plugin/node-orphans.js";

export { DEVELOPMENT_PACKAGE_HOSTS } from "./host/plugin/node-command-network.js";
