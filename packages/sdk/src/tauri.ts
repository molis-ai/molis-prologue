/**
 * Tauri Host 子入口。
 *
 * 桌面 WebView 里用这个。它只依赖 `@tauri-apps/api` 的 `invoke`，
 * **不碰任何 Node 内建模块**——所以浏览器侧打包是干净的。
 */
export { createTauriHost } from "./host/plugin/tauri.js";
/** `createTauriHost()` 交回的就是这份 Host 合同；桌面端在同一子入口拿到它的类型。 */
export type { HostCapability, HostCapabilityManifest, ModelAuthScheme, PrologueHost } from "./host/api/index.js";
