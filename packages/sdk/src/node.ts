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
export { verifyNodeStorageContents, type NodeStorageVerificationOptions } from "./host/plugin/node-storage-verification.js";
export {
  createHeadlessHost,
  type HeadlessHost,
  type HeadlessHostOptions,
} from "./host/plugin/node-headless.js";

export { openNodeRecoveryInspection, type NodeRecoveryInspection, type NodeRecoveryInspectionInput, type SessionWaitInspectionInput, type SessionWaitPage } from "./composition/plugin/node-recovery-inspection.js";
export type { NodeRecoveryCloseFailure } from "./host/plugin/node-indexed-records.js";
export { openNodeRecoveryMaintenance, type NodeRecoveryMaintenance, type NodeRecoveryMaintenanceInput } from "./composition/plugin/node-recovery-maintenance.js";
